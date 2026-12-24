import { test, assert, equal, throws, db } from "@elements/app";
import { PHOTO_TYPES, PRODUCT_STATUSES, PhotoType, ProductStatus } from "./models";
import { listOptions, saveProduct, setSpecs } from "./products";
import { allowAll, makePhoto, makePot, makeProduct, png, unique } from "./test-catalog";

/* Whether a search for the words finds the product. */
function found(productId: string, words: string): boolean {
  const row = db.query<{ id: string }>`
    select id
    from storeCatalog.products
    where
      id = ${productId}
      and (
        search @@ websearch_to_tsquery('english', ${words})
        or search @@ websearch_to_tsquery('simple', ${words})
      )
  `.first();

  return row !== undefined;
}

/* The message of the error a query is refused with. */
function refusal(run: () => unknown): string {
  return throws(run).message;
}

/*
 * Each column that holds one of a list of values: the column, its check
 * constraint under the name Postgres stores, which is the migration's name
 * in snake_case, and the TypeScript enum that is the list.
 */
const VALUE_COLUMNS = [
  {
    column: "storeCatalog.products.status",
    constraint: "products_status_check",
    values: Object.values(ProductStatus) as string[],
  },
  {
    column: "storeCatalog.photos.contentType",
    constraint: "photos_content_type_check",
    values: Object.values(PhotoType) as string[],
  },
];

/*
 * The values each check constraint of the package's tables allows, by the
 * constraint's stored name, in the order the migration lists them. The
 * tables are named in the query, because Elements converts a name written
 * in the SQL and passes a ${} value as it is.
 */
function allowedValues(): Record<string, string[]> {
  const rows = db.query<{ name: string; definition: string }>`
    select
      held.conname as name,
      pg_get_constraintdef(held.oid) as definition
    from pg_constraint as held
    where
      held.contype = 'c'
      and held.conrelid in (
        'storeCatalog.products'::regclass,
        'storeCatalog.photos'::regclass
      )
  `.all();

  const allowed: Record<string, string[]> = {};

  for (const row of rows) {
    allowed[row.name] = [...row.definition.matchAll(/'((?:[^']|'')*)'::text/g)].map((found) => found[1]);
  }

  return allowed;
}

test("schema", () => {
  test("each check constraint allows exactly the values of its TypeScript enum", () => {
    const constraints = allowedValues();

    for (const each of VALUE_COLUMNS) {
      const allowed = constraints[each.constraint] ?? [];
      const where = `${each.column} (${each.constraint})`;

      for (const value of each.values) {
        equal(allowed.includes(value), true, `${where} does not allow "${value}", a value of the enum`);
      }

      for (const value of allowed) {
        equal(each.values.includes(value), true, `${where} allows "${value}", which the enum does not have`);
      }

      equal(allowed, each.values, `${where} lists its values in another order than the enum`);
    }
  });

  test("every product status is stored and read back as its label", () => {
    allowAll();

    for (const status of PRODUCT_STATUSES) {
      const product = saveProduct({ title: `Pot ${unique()}`, status });

      equal(product.status, status);
    }

    throws(() => db.query`
      insert into storeCatalog.products (
        title,
        handle,
        status
      ) values (
        'Pot',
        ${unique()},
        'sold'
      )
    `);
  });

  test("every photo type is stored and read back as its content type", () => {
    allowAll();

    const product = makeProduct();

    for (const type of PHOTO_TYPES) {
      const row = db.query<{ contentType: PhotoType }>`
        insert into storeCatalog.photos (
          productId,
          contentType,
          width,
          height
        ) values (
          ${product.id},
          ${type},
          10,
          10
        )
        returning contentType
      `.firstOrThrow();

      equal(row.contentType, type);
    }

    throws(() => db.query`
      insert into storeCatalog.photos (
        productId,
        contentType,
        width,
        height
      ) values (
        ${product.id},
        'image/bmp',
        10,
        10
      )
    `);
  });

  test("a product needs a title and a well formed handle, and an active one a publish time", () => {
    allowAll();

    const product = makeProduct();

    throws(() => db.query`insert into storeCatalog.products (title, handle) values ('', ${unique()})`);
    throws(() => db.query`insert into storeCatalog.products (title, handle) values ('Pot', 'Two Words')`);
    throws(() => db.query`insert into storeCatalog.products (title, handle) values ('Pot', ${product.handle})`);
    throws(() => db.query`insert into storeCatalog.products (title, handle, vendor) values ('Pot', ${unique()}, '')`);
    throws(() => db.query`
      update storeCatalog.products
      set publishedAt = null
      where id = ${product.id}
    `);
  });

  test("a product has at most three options, each at its own place", () => {
    allowAll();

    const product = makeProduct();

    for (const position of [0, 1, 2]) {
      db.query`
        insert into storeCatalog.options (
          productId,
          name,
          position
        ) values (
          ${product.id},
          ${"Option " + position},
          ${position}
        )
      `;
    }

    const fourth = refusal(() => db.query`
      insert into storeCatalog.options (
        productId,
        name,
        position
      ) values (
        ${product.id},
        'Lid',
        3
      )
    `);

    assert(fourth.includes("options_at_most_three"), fourth);

    // The place of an option is checked at commit, so a test asks for the
    // check now.
    const same = refusal(() => {
      db.query`
        insert into storeCatalog.options (
          productId,
          name,
          position
        ) values (
          ${product.id},
          'Lid',
          2
        )
      `;

      db.query`set constraints all immediate`;
    });

    assert(same.includes("options_position"), same);
    throws(() => db.query`insert into storeCatalog.options (productId, name, position) values (${product.id}, '', 0)`);
  });

  test("an option value is named once in its option, and a swatch is a six digit color", () => {
    allowAll();

    const { product } = makePot();
    const size = listOptions(product.id)[0];

    throws(() => db.query`insert into storeCatalog.optionValues (optionId, value) values (${size.id}, '3.5 qt')`);
    throws(() => db.query`insert into storeCatalog.optionValues (optionId, value) values (${size.id}, '')`);
    throws(() => db.query`
      insert into storeCatalog.optionValues (
        optionId,
        value,
        swatch
      ) values (
        ${size.id},
        '7 qt',
        'green'
      )
    `);
  });

  test("a variant has a SKU no other has, a price of zero or more and a compare-at price above it", () => {
    allowAll();

    const { product, variants } = makePot();

    throws(() => db.query`
      insert into storeCatalog.variants (
        productId,
        sku
      ) values (
        ${product.id},
        ${variants[0].sku}
      )
    `);
    throws(() => db.query`insert into storeCatalog.variants (productId, sku) values (${product.id}, '')`);
    throws(() => db.query`
      update storeCatalog.variants
      set priceCents = -1
      where id = ${variants[0].id}
    `);
    throws(() => db.query`
      update storeCatalog.variants
      set weightGrams = -1
      where id = ${variants[0].id}
    `);

    const message = refusal(() => db.query`
      update storeCatalog.variants
      set compareAtCents = priceCents
      where id = ${variants[0].id}
    `);

    assert(message.includes("variants_compare_at_above_price"), message);
  });

  test("a variant takes only values of its own product's options, and one value of each", () => {
    allowAll();

    const pot = makePot();
    const pan = makePot("Frying Pan");
    const size = listOptions(pot.product.id)[0];
    const otherSize = listOptions(pan.product.id)[0];
    const variant = pot.variants[0];

    const foreign = refusal(() => db.query`
      insert into storeCatalog.variantOptionValues (
        variantId,
        optionValueId
      ) values (
        ${variant.id},
        ${otherSize.values[1].id}
      )
    `);

    const second = refusal(() => db.query`
      insert into storeCatalog.variantOptionValues (
        variantId,
        optionValueId
      ) values (
        ${variant.id},
        ${size.values[1].id}
      )
    `);

    assert(foreign.includes("own product"), foreign);
    assert(second.includes("one value of each option"), second);
    throws(() => db.query`
      update storeCatalog.variantOptionValues
      set optionValueId = ${otherSize.values[0].id}
      where variantId = ${variant.id}
    `);
  });

  test("a spec has a name and a value, and a product names a spec once", () => {
    allowAll();

    const product = makeProduct();

    setSpecs(product.id, [{ name: "Material", value: "Cast iron" }]);

    throws(() => db.query`
      insert into storeCatalog.specs (
        productId,
        name,
        value
      ) values (
        ${product.id},
        'Material',
        'Steel'
      )
    `);
    throws(() => db.query`insert into storeCatalog.specs (productId, name, value) values (${product.id}, 'Lid', '')`);
    throws(() => db.query`insert into storeCatalog.specs (productId, name, value) values (${product.id}, '', 'x')`);
  });

  test("a collection has a title and its own handle, and holds a product once", () => {
    allowAll();

    const product = makeProduct();
    const handle = `kitchen-${unique()}`;

    const collection = db.query<{ id: string }>`
      insert into storeCatalog.collections (
        handle,
        title
      ) values (
        ${handle},
        'Kitchen'
      )
      returning id
    `.firstOrThrow();

    db.query`
      insert into storeCatalog.collectionProducts (
        collectionId,
        productId
      ) values (
        ${collection.id},
        ${product.id}
      )
    `;

    throws(() => db.query`
      insert into storeCatalog.collectionProducts (
        collectionId,
        productId
      ) values (
        ${collection.id},
        ${product.id}
      )
    `);
    throws(() => db.query`insert into storeCatalog.collections (handle, title) values (${handle}, 'Again')`);
    throws(() => db.query`insert into storeCatalog.collections (handle, title) values (${unique()}, '')`);
    throws(() => db.query`insert into storeCatalog.collections (handle, title) values ('Bad Handle', 'Kitchen')`);
  });

  test("a photo's variant and option value are of the photo's own product, and its size is above zero", () => {
    allowAll();

    const pot = makePot();
    const pan = makePot("Frying Pan");
    const photo = makePhoto(pot.product.id);
    const otherColor = listOptions(pan.product.id)[1].values[0];

    const variant = refusal(() => db.query`
      update storeCatalog.photos
      set variantId = ${pan.variants[0].id}
      where id = ${photo.id}
    `);

    const value = refusal(() => db.query`
      update storeCatalog.photos
      set optionValueId = ${otherColor.id}
      where id = ${photo.id}
    `);

    assert(variant.includes("own product"), variant);
    assert(value.includes("own product"), value);
    throws(() => db.query`
      update storeCatalog.photos
      set width = 0
      where id = ${photo.id}
    `);
    throws(() => db.query`
      update storeCatalog.photos
      set height = 0
      where id = ${photo.id}
    `);
  });

  test("the database works out the size and the hash of a photo's bytes, and refuses none", () => {
    allowAll();

    const product = makeProduct();
    const photo = makePhoto(product.id);
    const data = png(800, 1000);

    const hash = db.query<{ hash: string }>`
      select encode(sha256(${data}::bytea), 'hex') as hash
    `.firstOrThrow().hash;

    equal(photo.byteSize, data.length);
    equal(photo.hash, hash);
    throws(() => db.query`
      update storeCatalog.photoData
      set data = ''::bytea
      where photoId = ${photo.id}
    `);
    throws(() => db.query`
      update storeCatalog.photoData
      set byteSize = 1
      where photoId = ${photo.id}
    `);
  });

  test("a search finds a product by its title, a SKU and a spec, and stops when they go", () => {
    allowAll();

    const { product, variants } = makePot(`Enamel Pot ${unique()}`);
    const sku = `ZX${unique().toUpperCase()}`;

    equal(found(product.id, "enamel"), true);
    equal(found(product.id, variants[0].sku), true);
    equal(found(product.id, sku), false);

    db.query`
      update storeCatalog.variants
      set sku = ${sku}
      where id = ${variants[0].id}
    `;

    setSpecs(product.id, [{ name: "Material", value: "Borosilicate" }]);

    equal(found(product.id, sku), true);
    equal(found(product.id, "borosilicate"), true);

    db.query`
      delete from storeCatalog.variants
      where id = ${variants[0].id}
    `;

    setSpecs(product.id, []);

    equal(found(product.id, sku), false);
    equal(found(product.id, "borosilicate"), false);

    saveProduct({ id: product.id, description: "A speckled glaze.", vendor: "Hearthside" });

    equal(found(product.id, "speckled"), true);
    equal(found(product.id, "hearthside"), true);

    saveProduct({ id: product.id, description: "", vendor: null });

    equal(found(product.id, "speckled"), false);
    equal(found(product.id, "hearthside"), false);
  });
});
