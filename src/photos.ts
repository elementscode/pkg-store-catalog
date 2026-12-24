import { NotFoundError, Sql, ValidationError, db, sql } from "@elements/app";
import { imageSize, sniffPhotoType } from "./image-size";
import {
  MOST_PHOTO_BYTES,
  PHOTO_TYPES,
  Photo,
  PhotoBytes,
  PhotoInput,
  PhotoType,
  ProductStatus,
  versionOf,
} from "./models";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PhotoRow = Omit<Photo, "version">;

/* The columns of a photo. The size and hash come from its bytes' row, and
   the bytes themselves are not read. */
function photoColumns(): Sql {
  return sql`
    f.id,
    f.productId,
    f.variantId,
    f.optionValueId,
    f.contentType,
    f.width,
    f.height,
    f.alt,
    f.position,
    d.byteSize,
    d.hash
  `;
}

function photoOf(row: PhotoRow): Photo {
  return { ...row, version: versionOf(row.hash) };
}

/**
 * The photos of a product, in order, without their bytes.
 *
 * @server
 */
export function listPhotos(productId: string): Photo[] {
  return db.query<PhotoRow>`
    select ${photoColumns()}
    from storeCatalog.photos f
    join storeCatalog.photoData d on d.photoId = f.id
    where f.productId = ${productId}
    order by
      f.position,
      f.id
  `.all().map(photoOf);
}

/** @server */
export function findPhoto(photoId: string): Photo {
  const row = db.query<PhotoRow>`
    select ${photoColumns()}
    from storeCatalog.photos f
    join storeCatalog.photoData d on d.photoId = f.id
    where f.id = ${photoId}
  `.firstOrThrow("No photo has that id.");

  return photoOf(row);
}

/* The kind of picture the file is. The stated content type must be one of
   the five kinds and must be what the bytes are. */
function checkedType(input: PhotoInput): PhotoType {
  const stated = PHOTO_TYPES.find((type) => type === input.contentType);
  const actual = sniffPhotoType(input.data);

  if (!stated) {
    throw new ValidationError("A photo is an SVG, PNG, JPEG, WebP or GIF file.");
  }

  if (actual !== stated) {
    throw new ValidationError(`The file is not the ${stated} picture it says it is.`);
  }

  return stated;
}

/**
 * Adds a photo to the end of a product's photos and returns it. The file is
 * stored as it was uploaded. Its width and height are read from the file's
 * header when they are not given. variantId ties the photo to one variant,
 * and optionValueId to one option value, such as a color.
 *
 * @server
 */
export function addPhoto(input: PhotoInput): Photo {
  if (input.data.length === 0) {
    throw new ValidationError("The file is empty.");
  }

  if (input.data.length > MOST_PHOTO_BYTES) {
    throw new ValidationError("A photo is at most 25 MB.");
  }

  const contentType = checkedType(input);
  let size = imageSize(contentType, input.data);

  if (input.width && input.height) {
    size = { width: input.width, height: input.height };
  }

  if (size === null) {
    throw new ValidationError("The file does not state its width and height. Pass them with the photo.");
  }

  const stored = size;

  return db.tx(() => {
    const created = db.query<{ id: string }>`
      insert into storeCatalog.photos (
        productId,
        variantId,
        optionValueId,
        contentType,
        width,
        height,
        alt,
        position
      ) values (
        ${input.productId},
        ${input.variantId ?? null},
        ${input.optionValueId ?? null},
        ${contentType},
        ${stored.width},
        ${stored.height},
        ${(input.alt ?? "").trim()},
        (
          select coalesce(max(position) + 1, 0)
          from storeCatalog.photos
          where productId = ${input.productId}
        )
      )
      returning id
    `.firstOrThrow();

    db.query`
      insert into storeCatalog.photoData (
        photoId,
        data
      ) values (
        ${created.id},
        ${input.data}
      )
    `;

    return findPhoto(created.id);
  });
}

/**
 * Puts a product's photos in the order of the ids given and returns them. A
 * photo of the product that is not named keeps its place after the named
 * ones.
 *
 * @server
 */
export function reorderPhotos(productId: string, photoIds: string[]): Photo[] {
  return db.tx(() => {
    const rest = listPhotos(productId).filter((photo) => !photoIds.includes(photo.id));
    const ordered = [...photoIds, ...rest.map((photo) => photo.id)];
    const places = ordered.map((photoId, position) => ({ photoId, position }));

    // The rows are written in the order of their ids, not of their places:
    // two calls that put the same photos in opposite orders would otherwise
    // each hold a row the other waits for.
    places.sort((a, b) => (a.photoId < b.photoId ? -1 : a.photoId > b.photoId ? 1 : 0));

    for (const place of places) {
      db.query`
        update storeCatalog.photos
        set position = ${place.position}
        where
          id = ${place.photoId}
          and productId = ${productId}
      `;
    }

    return listPhotos(productId);
  });
}

/** @server */
export function setPhotoAlt(photoId: string, alt: string): Photo {
  db.query`
    update storeCatalog.photos
    set alt = ${alt.trim()}
    where id = ${photoId}
  `;

  return findPhoto(photoId);
}

/**
 * Ties a photo to one option value of its product, such as a color, or with
 * null, to none.
 *
 * @server
 */
export function setPhotoOptionValue(photoId: string, optionValueId: string | null): Photo {
  db.query`
    update storeCatalog.photos
    set optionValueId = ${optionValueId}
    where id = ${photoId}
  `;

  return findPhoto(photoId);
}

/** @server */
export function removePhoto(photoId: string): void {
  db.query`
    delete from storeCatalog.photos
    where id = ${photoId}
  `;
}

/** What the photo route reads about a photo before it reads the bytes. */
export interface PhotoVersion {
  contentType: PhotoType;
  hash: string;

  /** Whether the photo's product is active, so the store shows it. */
  active: boolean;
}

/**
 * The content type and hash of a photo, without its bytes, and whether its
 * product is active. The photo route answers a browser that already has
 * the photo from these, and serves the photo of a product that is not
 * active to the merchant only.
 *
 * @server
 */
export function photoVersion(photoId: string): PhotoVersion {
  if (!UUID.test(photoId)) {
    throw new NotFoundError("No photo has that id.");
  }

  return db.query<PhotoVersion>`
    select
      f.contentType,
      d.hash,
      p.status = ${ProductStatus.Active} as active
    from storeCatalog.photos f
    join storeCatalog.photoData d on d.photoId = f.id
    join storeCatalog.products p on p.id = f.productId
    where f.id = ${photoId}
  `.firstOrThrow("No photo has that id.");
}

/**
 * The bytes of a photo as they were uploaded, with its content type and the
 * hash of the bytes.
 *
 * @server
 */
export function photoBytes(photoId: string): PhotoBytes {
  if (!UUID.test(photoId)) {
    throw new NotFoundError("No photo has that id.");
  }

  return db.query<PhotoBytes>`
    select
      f.contentType,
      d.data,
      d.hash
    from storeCatalog.photos f
    join storeCatalog.photoData d on d.photoId = f.id
    where f.id = ${photoId}
  `.firstOrThrow("No photo has that id.");
}
