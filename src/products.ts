import { NotFoundError, Sql, ValidationError, db, sql } from "@elements/app";
import {
  CardPhoto,
  OptionInput,
  OptionValue,
  OptionsSave,
  PRODUCT_STATUSES,
  Product,
  ProductDetail,
  ProductFilter,
  ProductInput,
  ProductOption,
  ProductRow,
  ProductStatus,
  Spec,
  SpecInput,
  Variant,
  VariantInput,
  slugify,
  versionOf,
} from "./models";
import { listPhotos } from "./photos";

const HANDLE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const SWATCH = /^#[0-9a-f]{6}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* The columns of a product, for every query that returns one. */
function productColumns(): Sql {
  return sql`
    p.id,
    p.title,
    p.handle,
    p.description,
    p.vendor,
    p.productType,
    p.status,
    p.publishedAt,
    p.createdAt
  `;
}

/* The columns of a variant, with its title and its option values in the
   order of the product's options. */
function variantColumns(): Sql {
  return sql`
    v.id,
    v.productId,
    v.sku,
    v.priceCents,
    v.compareAtCents,
    v.weightGrams,
    v.position,
    coalesce((
      select string_agg(ov.value, ' / ' order by o.position)
      from storeCatalog.variantOptionValues vov
      join storeCatalog.optionValues ov on ov.id = vov.optionValueId
      join storeCatalog.options o on o.id = ov.optionId
      where vov.variantId = v.id
    ), '') as title,
    coalesce((
      select array_agg(ov.id order by o.position)
      from storeCatalog.variantOptionValues vov
      join storeCatalog.optionValues ov on ov.id = vov.optionValueId
      join storeCatalog.options o on o.id = ov.optionId
      where vov.variantId = v.id
    ), '{}') as optionValueIds
  `;
}

/* Empty text is no text, and is stored as null. */
function textOrNull(text: string | null | undefined): string | null {
  const trimmed = (text ?? "").trim();

  return trimmed === "" ? null : trimmed;
}

function checkCents(cents: number, name: string): void {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new ValidationError(`${name} is a whole number of cents, zero or more.`);
  }
}

function checkStatus(status: ProductStatus): void {
  if (!PRODUCT_STATUSES.includes(status)) {
    throw new ValidationError("A product is draft, active or archived.");
  }
}

function checkHandle(handle: string): void {
  if (!HANDLE.test(handle)) {
    throw new ValidationError("A handle is lower case letters and digits with dashes between words.");
  }
}

/* A SKU from a product's handle and a variant's values: "ENAMEL-POT-5-5-QT-MOSS". */
function skuFor(handle: string, values: string[]): string {
  return [handle, ...values].map(slugify).filter((part) => part !== "").join("-").toUpperCase();
}

/* The SKU itself when no other variant has it, or the SKU with the first
   number after it that is not taken: "POT-MOSS-2". */
function freeSku(base: string, variantId: string | null): string {
  const taken = db.query<{ sku: string }>`
    select sku
    from storeCatalog.variants
    where
      (sku = ${base} or sku like ${base + "-%"})
      and id is distinct from ${variantId}::uuid
  `.all().map((row) => row.sku);

  if (!taken.includes(base)) {
    return base;
  }

  let number = 2;

  while (taken.includes(`${base}-${number}`)) {
    number++;
  }

  return `${base}-${number}`;
}

/** @server */
export function findProduct(id: string): Product {
  // Text that is not an id, such as a mistyped address, names no product.
  if (!UUID.test(id)) {
    throw new NotFoundError("No product has that id.");
  }

  return db.query<Product>`
    select ${productColumns()}
    from storeCatalog.products p
    where p.id = ${id}
  `.firstOrThrow("No product has that id.");
}

/** @server */
export function findProductByHandle(handle: string): Product {
  return db.query<Product>`
    select ${productColumns()}
    from storeCatalog.products p
    where p.handle = ${handle}
  `.firstOrThrow(`No product has the handle ${handle}.`);
}

/* How many products listProducts returns when it is given no limit. */
const LIST_LIMIT = 50;

/* The products a merchant's filter matches: a status, and a search that
   matches like the store's or finds part of a title. */
function productConditions(filter: ProductFilter): Sql {
  const conditions: Sql[] = [sql`true`];
  const query = (filter.query ?? "").trim();

  if (filter.status) {
    checkStatus(filter.status);
    conditions.push(sql`p.status = ${filter.status}::storeCatalog.productStatus`);
  }

  if (query !== "") {
    conditions.push(sql`(
      p.search @@ websearch_to_tsquery('english', ${query})
      or p.search @@ websearch_to_tsquery('simple', ${query})
      or p.title ilike ${"%" + query + "%"}
    )`);
  }

  return sql.join(conditions, sql` and `);
}

/**
 * The merchant's list of products, newest first: one page of them, 50
 * unless a limit is given, each with its number of variants, its price
 * range and its first photo. query matches like the store's search.
 *
 * @server
 */
export function listProducts(filter: ProductFilter = {}): ProductRow[] {
  const rows = db.query<ProductRow & PhotoColumns>`
    select
      ${productColumns()},
      (
        select count(*)
        from storeCatalog.variants v
        where v.productId = p.id
      ) as variantCount,
      coalesce((
        select min(v.priceCents)
        from storeCatalog.variants v
        where v.productId = p.id
      ), 0) as priceFromCents,
      coalesce((
        select max(v.priceCents)
        from storeCatalog.variants v
        where v.productId = p.id
      ), 0) as priceToCents,
      ph.id as photoId,
      ph.width as photoWidth,
      ph.height as photoHeight,
      ph.alt as photoAlt,
      ph.hash as photoHash
    from storeCatalog.products p
    left join lateral (
      select
        f.id,
        f.width,
        f.height,
        f.alt,
        d.hash
      from storeCatalog.photos f
      join storeCatalog.photoData d on d.photoId = f.id
      where f.productId = p.id
      order by
        f.position,
        f.id
      limit 1
    ) ph on true
    where ${productConditions(filter)}
    order by
      p.createdAt desc,
      p.id desc
    limit ${filter.limit ?? LIST_LIMIT}
    offset ${filter.offset ?? 0}
  `.all();

  return rows.map(productRowOf);
}

/**
 * How many products a filter matches, whatever its limit and offset.
 *
 * @server
 */
export function countProducts(filter: ProductFilter = {}): number {
  return db.query<{ total: number }>`
    select count(*)::integer as total
    from storeCatalog.products p
    where ${productConditions(filter)}
  `.firstOrThrow().total;
}

interface PhotoColumns {
  photoId: string | null;
  photoWidth: number | null;
  photoHeight: number | null;
  photoAlt: string | null;
  photoHash: string | null;
}

function productRowOf(row: ProductRow & PhotoColumns): ProductRow {
  let photo: CardPhoto | null = null;

  if (row.photoId !== null) {
    photo = {
      id: row.photoId,
      width: row.photoWidth ?? 0,
      height: row.photoHeight ?? 0,
      alt: row.photoAlt ?? "",
      version: versionOf(row.photoHash ?? ""),
    };
  }

  return {
    id: row.id,
    title: row.title,
    handle: row.handle,
    description: row.description,
    vendor: row.vendor,
    productType: row.productType,
    status: row.status,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    variantCount: row.variantCount,
    priceFromCents: row.priceFromCents,
    priceToCents: row.priceToCents,
    photo,
  };
}

/* Refuses a handle another product has. */
function checkHandleFree(handle: string, productId: string | null): void {
  const other = db.query<{ id: string }>`
    select id
    from storeCatalog.products
    where
      handle = ${handle}
      and id is distinct from ${productId}::uuid
  `.first();

  if (other) {
    throw new ValidationError(`Another product has the handle ${handle}.`);
  }
}

function createProduct(input: ProductInput): Product {
  const title = (input.title ?? "").trim();

  if (title === "") {
    throw new ValidationError("A product has a title.");
  }

  const handle = (input.handle ?? "").trim() || slugify(title);
  const status = input.status ?? ProductStatus.Draft;
  const at = input.at ?? new Date();
  const priceCents = input.priceCents ?? 0;
  const compareAtCents = input.compareAtCents ?? null;

  checkHandle(handle);
  checkStatus(status);
  checkHandleFree(handle, null);
  checkCents(priceCents, "A price");
  checkCompareAt(priceCents, compareAtCents);
  checkCents(input.weightGrams ?? 0, "A weight");

  const created = db.query<{ id: string }>`
    insert into storeCatalog.products (
      createdAt,
      title,
      handle,
      description,
      vendor,
      productType,
      status,
      publishedAt
    ) values (
      ${at},
      ${title},
      ${handle},
      ${input.description ?? ""},
      ${textOrNull(input.vendor)},
      ${textOrNull(input.productType)},
      ${status}::storeCatalog.productStatus,
      ${status === ProductStatus.Active ? at : null}
    )
    returning id
  `.firstOrThrow();

  // A product always has a variant to buy. setOptions turns this one into
  // the first combination of the product's options.
  db.query`
    insert into storeCatalog.variants (
      createdAt,
      productId,
      sku,
      priceCents,
      compareAtCents,
      weightGrams
    ) values (
      ${at},
      ${created.id},
      ${freeSku(textOrNull(input.sku) ?? skuFor(handle, []), null)},
      ${priceCents},
      ${compareAtCents},
      ${input.weightGrams ?? 0}
    )
  `;

  return findProduct(created.id);
}

function changeProduct(id: string, input: ProductInput): Product {
  const before = findProduct(id);
  const title = (input.title ?? before.title).trim();
  const handle = (input.handle ?? before.handle).trim();
  const status = input.status ?? before.status;

  if (title === "") {
    throw new ValidationError("A product has a title.");
  }

  checkHandle(handle);
  checkStatus(status);
  checkHandleFree(handle, id);

  let publishedAt = before.publishedAt;

  if (status === ProductStatus.Active && publishedAt === null) {
    publishedAt = input.at ?? new Date();
  }

  db.query`
    update storeCatalog.products
    set
      title = ${title},
      handle = ${handle},
      description = ${input.description ?? before.description},
      vendor = ${input.vendor === undefined ? before.vendor : textOrNull(input.vendor)},
      productType = ${input.productType === undefined ? before.productType : textOrNull(input.productType)},
      status = ${status}::storeCatalog.productStatus,
      publishedAt = ${publishedAt}
    where id = ${id}
  `;

  return findProduct(id);
}

/**
 * Adds a product, or with an id, changes one, and returns it. A new product
 * starts with one variant at the input's price, so it can be bought before
 * it has options. priceCents, compareAtCents, weightGrams and sku are read
 * for a new product only: saveVariant changes a variant.
 *
 * @server
 */
export function saveProduct(input: ProductInput): Product {
  return db.tx(() => {
    if (input.id) {
      return changeProduct(input.id, input);
    }

    return createProduct(input);
  });
}

/**
 * Sets a product's status and returns the product. A product that becomes
 * active for the first time is published at `at`, or now.
 *
 * @server
 */
export function setProductStatus(id: string, status: ProductStatus, at?: Date): Product {
  return saveProduct({ id, status, at });
}

/** @server */
export function listOptions(productId: string): ProductOption[] {
  const options = db.query<ProductOption>`
    select
      id,
      name,
      position
    from storeCatalog.options
    where productId = ${productId}
    order by position
  `.all();

  const values = db.query<OptionValue>`
    select
      ov.id,
      ov.optionId,
      ov.value,
      ov.swatch,
      ov.position
    from storeCatalog.optionValues ov
    join storeCatalog.options o on o.id = ov.optionId
    where o.productId = ${productId}
    order by
      ov.position,
      ov.id
  `.all();

  return options.map((option) => {
    return { ...option, values: values.filter((value) => value.optionId === option.id) };
  });
}

/**
 * The variants of a product, in the order of its options' values.
 *
 * @server
 */
export function listVariants(productId: string): Variant[] {
  return db.query<Variant>`
    select ${variantColumns()}
    from storeCatalog.variants v
    where v.productId = ${productId}
    order by
      v.position,
      v.id
  `.all();
}

/** @server */
export function findVariant(id: string): Variant {
  return db.query<Variant>`
    select ${variantColumns()}
    from storeCatalog.variants v
    where v.id = ${id}
  `.firstOrThrow("No variant has that id.");
}

/** @server */
export function listSpecs(productId: string): Spec[] {
  return db.query<Spec>`
    select
      id,
      name,
      value,
      position
    from storeCatalog.specs
    where productId = ${productId}
    order by
      position,
      id
  `.all();
}

/**
 * A product with its options, variants, specs and photos.
 *
 * @server
 */
export function productDetail(productId: string): ProductDetail {
  return {
    product: findProduct(productId),
    options: listOptions(productId),
    variants: listVariants(productId),
    specs: listSpecs(productId),
    photos: listPhotos(productId),
  };
}

/* The options as they will be stored: trimmed, with lower case swatches. */
function cleanOptions(options: OptionInput[]): OptionInput[] {
  if (options.length > 3) {
    throw new ValidationError("A product has at most three options.");
  }

  const cleaned = options.map((option) => {
    return {
      name: option.name.trim(),
      values: option.values.map((each) => {
        return { value: each.value.trim(), swatch: textOrNull(each.swatch)?.toLowerCase() ?? null };
      }),
    };
  });

  const names = cleaned.map((option) => option.name.toLowerCase());

  for (const option of cleaned) {
    const values = option.values.map((each) => each.value.toLowerCase());

    if (option.name === "") {
      throw new ValidationError("An option has a name.");
    }

    if (option.values.length === 0 || values.includes("")) {
      throw new ValidationError(`The option ${option.name} needs at least one value, and no empty value.`);
    }

    if (new Set(values).size !== values.length) {
      throw new ValidationError(`The option ${option.name} names a value twice.`);
    }

    for (const each of option.values) {
      if (each.swatch !== null && !SWATCH.test(each.swatch)) {
        throw new ValidationError(`The swatch of ${each.value} is a color such as #5f7a52.`);
      }
    }
  }

  if (new Set(names).size !== names.length) {
    throw new ValidationError("Two options of a product cannot have the same name.");
  }

  return cleaned;
}

/* The stored row each new name takes. A name keeps the row that has it. A
   new name at the place of a row whose name is gone renames that row, so
   correcting the spelling of an option or a value keeps its variants. */
function matchRows<Row>(before: Row[], nameOf: (row: Row) => string, names: string[]): (Row | undefined)[] {
  return names.map((name, position) => {
    const same = before.find((row) => nameOf(row) === name);
    const renamed = before.at(position);

    if (same) {
      return same;
    }

    if (renamed && !names.includes(nameOf(renamed))) {
      return renamed;
    }

    return undefined;
  });
}

interface WrittenOptions {
  valueIds: string[][];
  values: string[][];
  dropped: string[];
}

/* Writes the options and their values, keeping the row of each option and
   value that is still listed. Returns the stored value ids of each option,
   in order, and the ids of the values a kept option no longer lists. Those
   rows are deleted by the caller, after the variants that have them. */
function writeOptions(productId: string, before: ProductOption[], options: OptionInput[]): WrittenOptions {
  const written: WrittenOptions = { valueIds: [], values: [], dropped: [] };
  const matched = matchRows(before, (option) => option.name, options.map((option) => option.name));

  for (const old of before) {
    // The values of a removed option go with it. Its variants stay, and
    // those left with the same values are merged by fitVariants.
    if (!matched.includes(old)) {
      db.query`
        delete from storeCatalog.options
        where id = ${old.id}
      `;
    }
  }

  for (const [position, option] of options.entries()) {
    const old = matched[position];
    let optionId = old?.id ?? "";

    if (old) {
      db.query`
        update storeCatalog.options
        set
          name = ${option.name},
          position = ${position}
        where id = ${old.id}
      `;
    } else {
      optionId = db.query<{ id: string }>`
        insert into storeCatalog.options (
          productId,
          name,
          position
        ) values (
          ${productId},
          ${option.name},
          ${position}
        )
        returning id
      `.firstOrThrow().id;
    }

    const ids = writeValues(optionId, old?.values ?? [], option, written.dropped);

    written.valueIds.push(ids);
    written.values.push(option.values.map((each) => each.value));
  }

  return written;
}

/* Writes the values of one option and returns their ids in order. The id of
   a value that is no longer listed is added to dropped. */
function writeValues(optionId: string, before: OptionValue[], option: OptionInput, dropped: string[]): string[] {
  const ids: string[] = [];
  const matched = matchRows(before, (value) => value.value, option.values.map((each) => each.value));

  for (const old of before) {
    if (!matched.includes(old)) {
      dropped.push(old.id);
    }
  }

  for (const [position, each] of option.values.entries()) {
    const old = matched[position];

    if (old) {
      db.query`
        update storeCatalog.optionValues
        set
          value = ${each.value},
          swatch = ${each.swatch ?? null},
          position = ${position}
        where id = ${old.id}
      `;

      ids.push(old.id);
    } else {
      const created = db.query<{ id: string }>`
        insert into storeCatalog.optionValues (
          optionId,
          value,
          swatch,
          position
        ) values (
          ${optionId},
          ${each.value},
          ${each.swatch ?? null},
          ${position}
        )
        returning id
      `.firstOrThrow();

      ids.push(created.id);
    }
  }

  return ids;
}

/* Every combination of one index from each list: [[0, 0], [0, 1], ...]. An
   empty list of lists has the one empty combination. */
function combinations(lists: string[][]): number[][] {
  let result: number[][] = [[]];

  for (const list of lists) {
    const next: number[][] = [];

    for (const combination of result) {
      for (let index = 0; index < list.length; index++) {
        next.push([...combination, index]);
      }
    }

    result = next;
  }

  return result;
}

/* Fits the variants a product already has to its new options. A variant
   with a dropped value is deleted. A variant with no value of a new option
   takes that option's first value. Of two variants left with the same
   values, as when an option is removed, the later one is deleted. Returns each kept variant by its
   combination, written as the indexes of its values: "0,2". */
function fitVariants(variants: Variant[], written: WrittenOptions): Map<string, Variant> {
  const kept = new Map<string, Variant>();

  for (const variant of variants) {
    const indexes: number[] = [];
    let doomed = variant.optionValueIds.some((id) => written.dropped.includes(id));

    for (const ids of written.valueIds) {
      const index = ids.findIndex((id) => variant.optionValueIds.includes(id));

      indexes.push(Math.max(index, 0));

      if (index === -1 && !doomed) {
        db.query`
          insert into storeCatalog.variantOptionValues (
            variantId,
            optionValueId
          ) values (
            ${variant.id},
            ${ids[0]}
          )
        `;
      }
    }

    const key = indexes.join(",");

    doomed = doomed || kept.has(key);

    if (doomed) {
      db.query`
        delete from storeCatalog.variants
        where id = ${variant.id}
      `;
    } else {
      kept.set(key, variant);
    }
  }

  return kept;
}

/**
 * Writes the options of a product and their values, in the order given, and
 * returns the product's variants. It makes one variant for every combination
 * of values that has none yet, with a SKU made from the handle and the
 * values and the price of the product's first variant. A variant whose
 * value was removed is deleted. A variant that had no value of a new option
 * takes its first value. Options and values are matched by name, so their
 * rows, and the photos tied to a value, are kept across a call.
 *
 * @server
 */
export function setOptions(productId: string, options: OptionInput[]): Variant[] {
  const cleaned = cleanOptions(options);

  return db.tx(() => {
    // The product's row is locked, so two calls for one product run in turn.
    const product = db.query<{ handle: string }>`
      select handle
      from storeCatalog.products
      where id = ${productId}
      for update
    `.firstOrThrow("No product has that id.");

    const before = listOptions(productId);
    const variants = listVariants(productId);
    const template = variants.at(0);
    const written = writeOptions(productId, before, cleaned);
    const kept = fitVariants(variants, written);

    if (written.dropped.length > 0) {
      db.query`
        delete from storeCatalog.optionValues
        where id = any(${written.dropped}::uuid[])
      `;
    }

    for (const [position, indexes] of combinations(written.valueIds).entries()) {
      const existing = kept.get(indexes.join(","));
      const values = indexes.map((index, option) => written.values[option][index]);
      const sku = skuFor(product.handle, values);

      if (existing) {
        placeVariant(existing, position, product.handle, sku);
      } else {
        addVariant(productId, position, sku, indexes.map((index, option) => written.valueIds[option][index]), template);
      }
    }

    return listVariants(productId);
  });
}

/**
 * The variants setOptions would delete for these options, worked out from
 * the stored options and variants without writing anything. It follows the
 * same rules as writeOptions and fitVariants: a variant with a value that a
 * kept option no longer lists goes, and of two variants left with the same
 * values, as when an option is removed, the later one goes. `options` are
 * as cleanOptions returns them.
 */
export function doomedVariants(before: ProductOption[], variants: Variant[], options: OptionInput[]): Variant[] {
  const matched = matchRows(before, (option) => option.name, options.map((option) => option.name));
  const dropped: string[] = [];
  const valueIds: (string | undefined)[][] = [];

  for (const [position, option] of options.entries()) {
    const old = matched[position]?.values ?? [];
    const kept = matchRows(old, (value) => value.value, option.values.map((each) => each.value));

    dropped.push(...old.filter((value) => !kept.includes(value)).map((value) => value.id));
    valueIds.push(kept.map((value) => value?.id));
  }

  const taken = new Set<string>();

  return variants.filter((variant) => {
    const indexes = valueIds.map((ids) => {
      return Math.max(ids.findIndex((id) => id !== undefined && variant.optionValueIds.includes(id)), 0);
    });

    const key = indexes.join(",");
    const doomed = variant.optionValueIds.some((id) => dropped.includes(id)) || taken.has(key);

    if (!doomed) {
      taken.add(key);
    }

    return doomed;
  });
}

/**
 * Writes a product's options and the edits a person has typed into its
 * variants, all or none, and returns the product as it is then. `pending`
 * holds only the variants that were edited and not saved.
 *
 * New options can remove a variant. When a pending edit belongs to a variant
 * the options would remove, nothing is written, `detail` is null and `lost` names
 * those variants by title, so a page can ask before the edits are dropped.
 * With `discard` the options are written and those edits are dropped.
 *
 * @server
 */
export function saveOptionsAndVariants(
  productId: string,
  options: OptionInput[],
  pending: VariantInput[] = [],
  discard: boolean = false,
): OptionsSave {
  const cleaned = cleanOptions(options);

  return db.tx(() => {
    // The product's row is locked, so the variants read here are the ones
    // setOptions fits a moment later.
    db.query`
      select id
      from storeCatalog.products
      where id = ${productId}
      for update
    `.firstOrThrow("No product has that id.");

    const variants = listVariants(productId);
    const doomed = doomedVariants(listOptions(productId), variants, cleaned);

    if (pending.some((input) => !variants.some((variant) => variant.id === input.id))) {
      throw new ValidationError("A variant in the grid belongs to another product.");
    }

    // Nothing has been written yet, so asking first costs no undo.
    const lost = doomed.filter((variant) => pending.some((input) => input.id === variant.id));

    if (lost.length > 0 && !discard) {
      return { detail: null, lost: lost.map((variant) => variant.title || "Default") };
    }

    setOptions(productId, options);

    for (const input of pending) {
      if (!doomed.some((variant) => variant.id === input.id)) {
        saveVariant(input);
      }
    }

    return { detail: productDetail(productId), lost: [] };
  });
}

/* Puts a kept variant at its place. A SKU that was made from the variant's
   old values, and never changed by a person, is made again from the new. */
function placeVariant(variant: Variant, position: number, handle: string, sku: string): void {
  const oldValues = variant.title === "" ? [] : variant.title.split(" / ");
  const generated = variant.sku === skuFor(handle, oldValues);
  const next = generated && variant.sku !== sku ? freeSku(sku, variant.id) : variant.sku;

  db.query`
    update storeCatalog.variants
    set
      position = ${position},
      sku = ${next}
    where id = ${variant.id}
  `;
}

function addVariant(
  productId: string,
  position: number,
  sku: string,
  valueIds: string[],
  template: Variant | undefined,
): void {
  const created = db.query<{ id: string }>`
    insert into storeCatalog.variants (
      productId,
      sku,
      priceCents,
      compareAtCents,
      weightGrams,
      position
    ) values (
      ${productId},
      ${freeSku(sku, null)},
      ${template?.priceCents ?? 0},
      ${template?.compareAtCents ?? null},
      ${template?.weightGrams ?? 0},
      ${position}
    )
    returning id
  `.firstOrThrow();

  for (const valueId of valueIds) {
    db.query`
      insert into storeCatalog.variantOptionValues (
        variantId,
        optionValueId
      ) values (
        ${created.id},
        ${valueId}
      )
    `;
  }
}

function checkCompareAt(priceCents: number, compareAtCents: number | null): void {
  if (compareAtCents === null) {
    return;
  }

  checkCents(compareAtCents, "A compare-at price");

  if (compareAtCents <= priceCents) {
    throw new ValidationError("A compare-at price is above the price. Leave it empty for no markdown.");
  }
}

/**
 * Sets the SKU, price, compare-at price and weight of a variant and returns
 * it. A field left out keeps its value. A compare-at price of null removes
 * the markdown.
 *
 * @server
 */
export function saveVariant(input: VariantInput): Variant {
  return db.tx(() => {
    const before = findVariant(input.id);

    // Writing a variant's SKU writes its product's row too, for the search
    // text. The product's row is locked first, as setOptions locks it, so
    // every writer of a product's variants takes the product and then the
    // variants. With the variant first, two saves of the variants grid of
    // one product would each wait for the other.
    db.query`
      select id
      from storeCatalog.products
      where id = ${before.productId}
      for no key update
    `;

    const sku = (input.sku ?? before.sku).trim();
    const priceCents = input.priceCents ?? before.priceCents;
    const weightGrams = input.weightGrams ?? before.weightGrams;
    const compareAtCents = input.compareAtCents === undefined ? before.compareAtCents : input.compareAtCents;

    if (sku === "") {
      throw new ValidationError("A variant has a SKU.");
    }

    if (freeSku(sku, input.id) !== sku) {
      throw new ValidationError(`Another variant has the SKU ${sku}.`);
    }

    checkCents(priceCents, "A price");
    checkCents(weightGrams, "A weight");
    checkCompareAt(priceCents, compareAtCents);

    db.query`
      update storeCatalog.variants
      set
        sku = ${sku},
        priceCents = ${priceCents},
        compareAtCents = ${compareAtCents},
        weightGrams = ${weightGrams}
      where id = ${input.id}
    `;

    return findVariant(input.id);
  });
}

/**
 * Replaces the specs of a product with the ones given, in their order, and
 * returns them.
 *
 * @server
 */
export function setSpecs(productId: string, specs: SpecInput[]): Spec[] {
  const cleaned = specs.map((spec) => {
    return { name: spec.name.trim(), value: spec.value.trim() };
  });

  const names = cleaned.map((spec) => spec.name.toLowerCase());

  if (cleaned.some((spec) => spec.name === "" || spec.value === "")) {
    throw new ValidationError("A spec has a name and a value.");
  }

  if (new Set(names).size !== names.length) {
    throw new ValidationError("Two specs of a product cannot have the same name.");
  }

  return db.tx(() => {
    findProduct(productId);

    db.query`
      delete from storeCatalog.specs
      where productId = ${productId}
    `;

    for (const [position, spec] of cleaned.entries()) {
      db.query`
        insert into storeCatalog.specs (
          productId,
          name,
          value,
          position
        ) values (
          ${productId},
          ${spec.name},
          ${spec.value},
          ${position}
        )
      `;
    }

    return listSpecs(productId);
  });
}
