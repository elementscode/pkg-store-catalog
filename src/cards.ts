import { Sql, db, sql } from "@elements/app";
import { storeCatalogOptions } from "./configure";
import { COLOR_FACET, FacetCoverage, FacetRow, coherentFacets } from "./facets";
import {
  CARD_SORTS,
  CardFacets,
  CardFilter,
  CardPage,
  CardPhoto,
  CardSort,
  ProductCard,
  ProductStatus,
  Swatch,
  VariantSummary,
  photoUrl,
} from "./models";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* How many cards a call returns when it names no limit. */
const PAGE = 48;

function uuids(ids: string[]): string[] {
  return ids.filter((id) => UUID.test(id));
}

/* A product matches a search when its search text matches the words as
   English, or as they are written, which is how a SKU is found. */
function matches(query: string): Sql {
  return sql`(
    p.search @@ websearch_to_tsquery('english', ${query})
    or p.search @@ websearch_to_tsquery('simple', ${query})
  )`;
}

/* The products a shopper is looking at, before the filters of the panel:
   active products of the collection, the search and the list of ids. */
function baseConditions(filter: CardFilter): Sql {
  const conditions: Sql[] = [sql`p.status = ${ProductStatus.Active}::storeCatalog.productStatus`];
  const query = (filter.query ?? "").trim();

  if (filter.collectionHandle) {
    conditions.push(sql`exists (
      select 1
      from storeCatalog.collectionProducts cp
      join storeCatalog.collections c on c.id = cp.collectionId
      where
        cp.productId = p.id
        and c.handle = ${filter.collectionHandle}
    )`);
  }

  if (query !== "") {
    conditions.push(matches(query));
  }

  if (filter.productIds) {
    conditions.push(sql`p.id = any(${uuids(filter.productIds)}::uuid[])`);
  }

  return sql.join(conditions, sql` and `);
}

/* Whether the option `o` draws its values as color swatches. */
const COLOR_LIKE = sql`exists (
  select 1
  from storeCatalog.optionValues colored
  where
    colored.optionId = o.id
    and colored.swatch is not null
)`;

/* The options a ticked facet names. The Color facet holds every color-like
   option, whatever its product calls it. */
function optionNamed(name: string): Sql {
  if (name === COLOR_FACET) {
    return sql`(o.name = ${name} or ${COLOR_LIKE})`;
  }

  return sql`o.name = ${name}`;
}

/* The filters of the panel: the product has one variant with a ticked value
   of every filtered option and a price in the range. */
function panelCondition(filter: CardFilter): Sql {
  const conditions: Sql[] = [sql`v.productId = p.id`];

  if (filter.minPriceCents !== undefined) {
    conditions.push(sql`v.priceCents >= ${filter.minPriceCents}`);
  }

  if (filter.maxPriceCents !== undefined) {
    conditions.push(sql`v.priceCents <= ${filter.maxPriceCents}`);
  }

  for (const [name, values] of Object.entries(filter.optionValues ?? {})) {
    if (values.length > 0) {
      conditions.push(sql`exists (
        select 1
        from storeCatalog.variantOptionValues vov
        join storeCatalog.optionValues ov on ov.id = vov.optionValueId
        join storeCatalog.options o on o.id = ov.optionId
        where
          vov.variantId = v.id
          and ${optionNamed(name)}
          and ov.value = any(${values}::text[])
      )`);
    }
  }

  return sql`exists (
    select 1
    from storeCatalog.variants v
    where ${sql.join(conditions, sql` and `)}
  )`;
}

function orderOf(filter: CardFilter): Sql {
  const query = (filter.query ?? "").trim();

  switch (filter.sort ?? CardSort.Featured) {
    case CardSort.PriceAsc:
      return sql`price.priceFromCents, p.title, p.id`;

    case CardSort.PriceDesc:
      return sql`price.priceFromCents desc, p.title, p.id`;

    case CardSort.Newest:
      return sql`p.publishedAt desc, p.id desc`;
  }

  // Featured is the merchant's order in a collection, and the best match
  // first in a search.
  if (filter.collectionHandle) {
    return sql`(
      select cp.position
      from storeCatalog.collectionProducts cp
      join storeCatalog.collections c on c.id = cp.collectionId
      where
        cp.productId = p.id
        and c.handle = ${filter.collectionHandle}
    ), p.title, p.id`;
  }

  if (query !== "") {
    return sql`ts_rank(p.search, websearch_to_tsquery('english', ${query})) desc, p.title, p.id`;
  }

  return sql`p.publishedAt desc, p.id desc`;
}

interface CardRow {
  id: string;
  handle: string;
  title: string;
  vendor: string | null;
  priceFromCents: number;
  priceToCents: number;
  compareAtFromCents: number | null;
  total: number;
}

function cardRows(filter: CardFilter): CardRow[] {
  return db.query<CardRow>`
    select
      p.id,
      p.handle,
      p.title,
      p.vendor,
      price.priceFromCents,
      price.priceToCents,
      price.compareAtFromCents,
      count(*) over () as total
    from storeCatalog.products p
    join lateral (
      select
        min(v.priceCents) as priceFromCents,
        max(v.priceCents) as priceToCents,
        (array_agg(v.compareAtCents order by v.priceCents, v.position))[1] as compareAtFromCents
      from storeCatalog.variants v
      where v.productId = p.id
      having count(*) > 0
    ) price on true
    where
      ${baseConditions(filter)}
      and ${panelCondition(filter)}
    order by ${orderOf(filter)}
    limit ${filter.limit ?? PAGE}
    offset ${filter.offset ?? 0}
  `.all();
}

/* How many products match, for a page past the last one, whose rows carry
   no count. */
function countCards(filter: CardFilter): number {
  return db.query<{ total: number }>`
    select count(*) as total
    from storeCatalog.products p
    where
      ${baseConditions(filter)}
      and ${panelCondition(filter)}
  `.firstOrThrow().total;
}

interface CardPhotoRow extends Omit<CardPhoto, "url"> {
  productId: string;
  hash: string;
}

/* The first two photos of each product. */
function cardPhotos(productIds: string[]): Map<string, CardPhoto[]> {
  const photoPath = storeCatalogOptions().photoPath;
  const byProduct = new Map<string, CardPhoto[]>();

  const rows = db.query<CardPhotoRow>`
    select
      f.productId,
      f.id,
      f.width,
      f.height,
      f.alt,
      d.hash
    from (
      select
        photo.*,
        row_number() over (partition by photo.productId order by photo.position, photo.id) as place
      from storeCatalog.photos photo
      where photo.productId = any(${productIds}::uuid[])
    ) f
    join storeCatalog.photoData d on d.photoId = f.id
    where f.place <= 2
    order by
      f.productId,
      f.place
  `.all();

  for (const row of rows) {
    const photos = byProduct.get(row.productId) ?? [];

    photos.push({
      id: row.id,
      width: row.width,
      height: row.height,
      alt: row.alt,
      url: photoUrl(photoPath, row.id, row.hash),
    });

    byProduct.set(row.productId, photos);
  }

  return byProduct;
}

/* The colors of each product: the values that have a swatch, of the first
   of its options that has any. */
function cardSwatches(productIds: string[]): Map<string, Swatch[]> {
  const byProduct = new Map<string, Swatch[]>();

  const rows = db.query<Swatch & { productId: string }>`
    select
      o.productId,
      ov.value,
      ov.swatch
    from storeCatalog.optionValues ov
    join storeCatalog.options o on o.id = ov.optionId
    where
      o.productId = any(${productIds}::uuid[])
      and ov.swatch is not null
      and o.position = (
        select min(first.position)
        from storeCatalog.options first
        join storeCatalog.optionValues colored on colored.optionId = first.id
        where
          first.productId = o.productId
          and colored.swatch is not null
      )
    order by
      o.productId,
      ov.position
  `.all();

  for (const row of rows) {
    const swatches = byProduct.get(row.productId) ?? [];

    swatches.push({ value: row.value, swatch: row.swatch });
    byProduct.set(row.productId, swatches);
  }

  return byProduct;
}

/* The options of the products before the panel's own filters, each with
   whether it is color-like. */
function facetOptions(filter: CardFilter): Sql {
  return sql`
    select
      o.id,
      o.name,
      o.productId,
      o.position,
      ${COLOR_LIKE} as colorLike
    from storeCatalog.options o
    join storeCatalog.products p on p.id = o.productId
    where ${baseConditions(filter)}
  `;
}

/* What the filter panel offers: the option values of the products before
   the panel's own filters that read as one list, with how many products
   have each, and the lowest and highest price. coherentFacets decides
   which options make a facet. */
function facetsOf(filter: CardFilter): CardFacets {
  const rows = db.query<FacetRow>`
    with opt as (${facetOptions(filter)})
    select
      opt.name,
      opt.colorLike,
      ov.value,
      max(ov.swatch) as swatch,
      count(distinct opt.productId)::integer as count,
      min(ov.position) as position
    from opt
    join storeCatalog.optionValues ov on ov.optionId = opt.id
    group by
      opt.name,
      opt.colorLike,
      ov.value
    order by
      opt.name,
      ov.value
  `.all();

  const coverage = db.query<FacetCoverage & { sized: number }>`
    with opt as (${facetOptions(filter)})
    select
      opt.name,
      count(distinct opt.productId)::integer as products,
      (
        select count(distinct each.productId)::integer
        from opt each
        where not each.colorLike
      ) as sized
    from opt
    where not opt.colorLike
    group by opt.name
    order by
      avg(opt.position),
      opt.name
  `.all();

  const options = coherentFacets(rows, coverage, coverage.at(0)?.sized ?? 0);

  const range = db.query<{ minPriceCents: number; maxPriceCents: number }>`
    select
      coalesce(min(v.priceCents), 0) as minPriceCents,
      coalesce(max(v.priceCents), 0) as maxPriceCents
    from storeCatalog.products p
    join storeCatalog.variants v on v.productId = p.id
    where ${baseConditions(filter)}
  `.firstOrThrow();

  return { options, minPriceCents: range.minPriceCents, maxPriceCents: range.maxPriceCents };
}

/**
 * The cards of the active products that match a filter, one page of them,
 * with how many match in all and what a filter panel offers. With no sort,
 * a collection is in the merchant's order, a search has its best match
 * first, and anything else is newest first.
 *
 * @server
 */
export function productCards(filter: CardFilter = {}): CardPage {
  const cleaned = { ...filter };

  if (!CARD_SORTS.includes(cleaned.sort ?? CardSort.Featured)) {
    cleaned.sort = CardSort.Featured;
  }

  const rows = cardRows(cleaned);
  const ids = rows.map((row) => row.id);
  const photos = cardPhotos(ids);
  const swatches = cardSwatches(ids);

  const cards: ProductCard[] = rows.map((row) => {
    return {
      id: row.id,
      handle: row.handle,
      title: row.title,
      vendor: row.vendor,
      priceFromCents: row.priceFromCents,
      priceToCents: row.priceToCents,
      compareAtFromCents: row.compareAtFromCents,
      photos: photos.get(row.id) ?? [],
      swatches: swatches.get(row.id) ?? [],
    };
  });

  let total = rows.at(0)?.total ?? 0;

  if (rows.length === 0 && (cleaned.offset ?? 0) > 0) {
    total = countCards(cleaned);
  }

  return { cards, total, facets: facetsOf(cleaned) };
}

/**
 * Cards of other active products from the first collection a product is
 * in, in the collection's order.
 *
 * @server
 */
export function relatedCards(productId: string, limit: number = 4): ProductCard[] {
  const collection = db.query<{ handle: string }>`
    select c.handle
    from storeCatalog.collectionProducts cp
    join storeCatalog.collections c on c.id = cp.collectionId
    where cp.productId = ${productId}
    order by
      c.position,
      c.title
    limit 1
  `.first();

  if (!collection) {
    return [];
  }

  const page = productCards({ collectionHandle: collection.handle, limit: limit + 1 });

  return page.cards.filter((card) => card.id !== productId).slice(0, limit);
}

interface SummaryRow extends Omit<VariantSummary, "photoUrl"> {
  photoId: string | null;
  photoHash: string | null;
}

/* Every variant that passes a condition, with its product, its title and
   one photo: a photo of the variant itself, or of one of its option values,
   or one tied to nothing, or the product's first. */
function summaries(condition: Sql): VariantSummary[] {
  const photoPath = storeCatalogOptions().photoPath;

  const rows = db.query<SummaryRow>`
    select
      v.id as variantId,
      v.productId,
      p.title as productTitle,
      p.handle,
      coalesce((
        select string_agg(ov.value, ' / ' order by o.position)
        from storeCatalog.variantOptionValues vov
        join storeCatalog.optionValues ov on ov.id = vov.optionValueId
        join storeCatalog.options o on o.id = ov.optionId
        where vov.variantId = v.id
      ), '') as variantTitle,
      v.sku,
      v.priceCents,
      v.compareAtCents,
      v.weightGrams,
      photo.id as photoId,
      photo.hash as photoHash,
      photo.width as photoWidth,
      photo.height as photoHeight,
      photo.alt as photoAlt,
      p.status = 'active' as active
    from storeCatalog.variants v
    join storeCatalog.products p on p.id = v.productId
    left join lateral (
      select
        f.id,
        f.width,
        f.height,
        f.alt,
        d.hash
      from storeCatalog.photos f
      join storeCatalog.photoData d on d.photoId = f.id
      where f.productId = v.productId
      order by
        coalesce(f.variantId = v.id, false) desc,
        coalesce(f.optionValueId in (
          select vov.optionValueId
          from storeCatalog.variantOptionValues vov
          where vov.variantId = v.id
        ), false) desc,
        (f.variantId is null and f.optionValueId is null) desc,
        f.position,
        f.id
      limit 1
    ) photo on true
    where ${condition}
    order by
      p.title,
      p.id,
      v.position,
      v.id
  `.all();

  return rows.map((row) => {
    const { photoId, photoHash, ...rest } = row;

    return {
      ...rest,
      photoUrl: photoId === null ? null : photoUrl(photoPath, photoId, photoHash ?? ""),
    };
  });
}

/**
 * The variants with the ids given, each as a cart, an order or a stock list
 * names it. An id that is no variant's is left out.
 *
 * @server
 */
export function variantsById(variantIds: string[]): VariantSummary[] {
  const ids = uuids(variantIds);

  if (ids.length === 0) {
    return [];
  }

  return summaries(sql`v.id = any(${ids}::uuid[])`);
}

/* How many ids findVariantIds returns when it is given no limit, and the
   most it returns whatever limit it is given. */
const FIND_LIMIT = 200;

const FIND_MOST = 1000;

/**
 * The ids of the variants a search names, of products in any status: every
 * word of the query is part of the product's title, of the variant's SKU or
 * of one of the variant's option values, whatever its case. "moss 5.5"
 * finds the 5.5 qt Moss variant of each pot. They are in the order of
 * product title, then the variant's place. An empty query finds nothing.
 * At most `limit` ids are returned, 200 when it is left out and never more
 * than 1000.
 *
 * @server
 */
export function findVariantIds(query: string, limit: number = FIND_LIMIT): string[] {
  const words = query.trim().split(/\s+/).filter((word) => word !== "");
  const most = Math.min(Math.max(1, Math.floor(limit)), FIND_MOST);

  if (words.length === 0) {
    return [];
  }

  // A word is matched as it is typed: % and _ find themselves.
  const patterns = words.map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);

  return db.query<{ id: string }>`
    select v.id
    from storeCatalog.variants v
    join storeCatalog.products p on p.id = v.productId
    where not exists (
      select 1
      from unnest(${patterns}::text[]) as word (pattern)
      where not (
        p.title ilike word.pattern
        or v.sku ilike word.pattern
        or exists (
          select 1
          from storeCatalog.variantOptionValues vov
          join storeCatalog.optionValues ov on ov.id = vov.optionValueId
          where
            vov.variantId = v.id
            and ov.value ilike word.pattern
        )
      )
    )
    order by
      p.title,
      p.id,
      v.position,
      v.id
    limit ${most}
  `.all().map((row) => row.id);
}

/**
 * Every variant of every product, in any status, by product title.
 *
 * @server
 */
export function allVariants(): VariantSummary[] {
  return summaries(sql`true`);
}
