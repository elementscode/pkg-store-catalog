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

/**
 * Deletes a collection. Its list of products goes with it, and the products
 * themselves stay. An id no collection has is a not-found error.
 *
 * @server
 */
export function removeCollection(id: string): void {
  db.query`
    delete from storeCatalog.collections
    where id = ${id}
    returning id
  `.firstOrThrow("No collection has that id.");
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

    // One statement for every product: unnest numbers the ids in order
    // from 1, and a position counts from 0. The rows are written in the
    // order of the product ids, so two calls with the same products in
    // opposite orders do not each hold a row the other waits for.
    db.query`
      insert into storeCatalog.collectionProducts (
        collectionId,
        productId,
        position
      )
      select
        ${collectionId},
        listed.productId,
        listed.place - 1
      from unnest(${ordered}::uuid[]) with ordinality as listed (productId, place)
      order by listed.productId
    `;
  });
}

/** How many collections one page of the merchant's list shows. */
export const COLLECTIONS_PAGE_SIZE = 50;

/**
 * One page of the collections, in the merchant's order, and the ids of each
 * one's products in order, by collection id. total is how many collections
 * there are on every page together, and page is counted from 1.
 */
export interface CollectionsState {
  collections: Collection[];
  members: Record<string, string[]>;
  total: number;
  page: number;
  pageSize: number;
}

/**
 * One page of the collections with the ids of their products, in three
 * queries. A page past the last one is the last page.
 *
 * @server
 */
export function collectionsPage(page: number, pageSize: number): CollectionsState {
  const counted = db.query<{ total: number }>`
    select count(*)::integer as total
    from storeCatalog.collections
  `.firstOrThrow();

  const last = Math.max(1, Math.ceil(counted.total / pageSize));
  const shown = Math.min(Math.max(1, page), last);

  const collections = db.query<Collection>`
    select ${collectionColumns()}
    from storeCatalog.collections c
    order by
      c.position,
      c.title,
      c.id
    limit ${pageSize}
    offset ${(shown - 1) * pageSize}
  `.all();

  const members: Record<string, string[]> = {};

  const rows = db.query<{ collectionId: string; productId: string }>`
    select
      collectionId,
      productId
    from storeCatalog.collectionProducts
    where collectionId = any(${collections.map((each) => each.id)}::uuid[])
    order by
      collectionId,
      position,
      productId
  `.all();

  for (const collection of collections) {
    members[collection.id] = [];
  }

  for (const row of rows) {
    members[row.collectionId]?.push(row.productId);
  }

  return { collections, members, total: counted.total, page: shown, pageSize };
}
