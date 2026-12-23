import { Sql, ValidationError, db, sql } from "@elements/app";
import { Collection, CollectionInput, slugify } from "./models";

const HANDLE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function collectionColumns(): Sql {
  return sql`
    c.id,
    c.handle,
    c.title,
    c.description,
    c.position,
    (
      select count(*)
      from storeCatalog.collectionProducts cp
      where cp.collectionId = c.id
    ) as productCount
  `;
}

/**
 * Every collection, in the merchant's order.
 *
 * @server
 */
export function listCollections(): Collection[] {
  return db.query<Collection>`
    select ${collectionColumns()}
    from storeCatalog.collections c
    order by
      c.position,
      c.title
  `.all();
}

/** @server */
export function findCollection(id: string): Collection {
  return db.query<Collection>`
    select ${collectionColumns()}
    from storeCatalog.collections c
    where c.id = ${id}
  `.firstOrThrow("No collection has that id.");
}

/** @server */
export function findCollectionByHandle(handle: string): Collection {
  return db.query<Collection>`
    select ${collectionColumns()}
    from storeCatalog.collections c
    where c.handle = ${handle}
  `.firstOrThrow(`No collection has the handle ${handle}.`);
}

/**
 * The first collection a product is in, by the merchant's order of
 * collections, or undefined for a product in none.
 *
 * @server
 */
export function firstCollectionOf(productId: string): Collection | undefined {
  return db.query<Collection>`
    select ${collectionColumns()}
    from storeCatalog.collections c
    join storeCatalog.collectionProducts member on member.collectionId = c.id
    where member.productId = ${productId}
    order by
      c.position,
      c.title
    limit 1
  `.first();
}

function checkCollection(id: string | null, handle: string, title: string): void {
  if (title === "") {
    throw new ValidationError("A collection has a title.");
  }

  if (!HANDLE.test(handle)) {
    throw new ValidationError("A handle is lower case letters and digits with dashes between words.");
  }

  const other = db.query<{ id: string }>`
    select id
    from storeCatalog.collections
    where
      handle = ${handle}
      and id is distinct from ${id}::uuid
  `.first();

  if (other) {
    throw new ValidationError(`Another collection has the handle ${handle}.`);
  }
}

/**
 * Adds a collection, or with an id, changes one, and returns it. A field
 * left out of a change keeps its value. A new collection goes after the
 * others unless a position is given.
 *
 * @server
 */
export function saveCollection(input: CollectionInput): Collection {
  return db.tx(() => {
    if (input.id) {
      const before = findCollection(input.id);
      const title = (input.title ?? before.title).trim();
      const handle = (input.handle ?? before.handle).trim();

      checkCollection(input.id, handle, title);

      db.query`
        update storeCatalog.collections
        set
          handle = ${handle},
          title = ${title},
          description = ${input.description ?? before.description},
          position = ${input.position ?? before.position}
        where id = ${input.id}
      `;

      return findCollection(input.id);
    }

    const title = (input.title ?? "").trim();
    const handle = (input.handle ?? "").trim() || slugify(title);

    checkCollection(null, handle, title);

    const created = db.query<{ id: string }>`
      insert into storeCatalog.collections (
        handle,
        title,
        description,
        position
      ) values (
        ${handle},
        ${title},
        ${input.description ?? ""},
        coalesce(${input.position ?? null}::integer, (
          select coalesce(max(position) + 1, 0)
          from storeCatalog.collections
        ))
      )
      returning id
    `.firstOrThrow();

    return findCollection(created.id);
  });
}

/** @server */
export function removeCollection(id: string): void {
  db.query`
    delete from storeCatalog.collections
    where id = ${id}
  `;
}

/**
 * The ids of a collection's products, in the merchant's order.
 *
 * @server
 */
export function collectionProductIds(collectionId: string): string[] {
  return db.query<{ productId: string }>`
    select productId
    from storeCatalog.collectionProducts
    where collectionId = ${collectionId}
    order by
      position,
      productId
  `.all().map((row) => row.productId);
}

/**
 * Makes the products of a collection exactly the ones given, in their
 * order. A product named twice is in the collection once, at its first
 * place.
 *
 * @server
 */
export function setCollectionProducts(collectionId: string, productIds: string[]): void {
  const ordered = [...new Set(productIds)];

  db.tx(() => {
    findCollection(collectionId);

    db.query`
      delete from storeCatalog.collectionProducts
      where collectionId = ${collectionId}
    `;

    for (const [position, productId] of ordered.entries()) {
      db.query`
        insert into storeCatalog.collectionProducts (
          collectionId,
          productId,
          position
        ) values (
          ${collectionId},
          ${productId},
          ${position}
        )
      `;
    }
  });
}
