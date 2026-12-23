import { ValidationError, test, assert, equal, throws } from "@elements/app";
import { ProductStatus } from "./models";
import {
  findProduct,
  findProductByHandle,
  listOptions,
  listProducts,
  listSpecs,
  listVariants,
  productDetail,
  saveProduct,
  saveVariant,
  setOptions,
  setProductStatus,
  setSpecs,
} from "./products";
import { NO_ID, SIZE_AND_COLOR, allowAll, makePhoto, makePot, makeProduct, unique } from "./test-catalog";

test("products", () => {
  test("a new product has a handle from its title, a draft status and one variant to buy", () => {
    allowAll();

    const title = `Linen Apron ${unique()}`;
    const product = saveProduct({ title, priceCents: 6800, vendor: "  ", productType: "Apron" });
    const variants = listVariants(product.id);

    equal(product.handle, title.toLowerCase().replace(/ /g, "-"));
    equal(product.status, ProductStatus.Draft);
    equal(product.publishedAt, null);
    equal(product.vendor, null);
    equal(product.productType, "Apron");
    equal(variants.length, 1);
    equal(variants[0].title, "");
    equal(variants[0].priceCents, 6800);
    equal(variants[0].sku, product.handle.toUpperCase());
    equal(findProductByHandle(product.handle).id, product.id);
  });

  test("a product needs a title, a well formed handle and a handle no other product has", () => {
    allowAll();

    const product = makeProduct();

    assert(throws(() => saveProduct({ title: "  " })) instanceof ValidationError);
    assert(throws(() => saveProduct({ title: "Pot", handle: "Not A Handle" })) instanceof ValidationError);
    assert(throws(() => saveProduct({ title: "Pot", handle: product.handle })) instanceof ValidationError);
    assert(throws(() => saveProduct({ title: "Pot", handle: unique(), priceCents: 1.5 })) instanceof ValidationError);
    throws(() => findProduct(NO_ID));
  });

  test("a change keeps the fields it leaves out", () => {
    allowAll();

    const product = saveProduct({ title: `Pot ${unique()}`, description: "Cast iron.", vendor: "Hearth" });
    const changed = saveProduct({ id: product.id, title: "Dutch Oven" });

    equal(changed.title, "Dutch Oven");
    equal(changed.handle, product.handle);
    equal(changed.description, "Cast iron.");
    equal(changed.vendor, "Hearth");
    equal(saveProduct({ id: product.id, vendor: null }).vendor, null);
  });

  test("a product is published when it first becomes active, at the time given", () => {
    allowAll();

    const draft = saveProduct({ title: `Pot ${unique()}` });
    const at = new Date("2026-01-15T12:00:00Z");
    const active = setProductStatus(draft.id, ProductStatus.Active, at);
    const archived = setProductStatus(draft.id, ProductStatus.Archived);
    const again = setProductStatus(draft.id, ProductStatus.Active, new Date("2026-06-01T00:00:00Z"));

    equal(active.status, ProductStatus.Active);
    equal(active.publishedAt, at);
    equal(archived.status, ProductStatus.Archived);
    equal(again.publishedAt, at);
    throws(() => setProductStatus(draft.id, "sold" as ProductStatus));
  });

  test("a seed can add a product that was active on a past day", () => {
    allowAll();

    const at = new Date("2025-11-02T09:00:00Z");
    const product = saveProduct({ title: `Pot ${unique()}`, status: ProductStatus.Active, at });

    equal(product.createdAt, at);
    equal(product.publishedAt, at);
  });

  test("setOptions makes one variant for every combination, in the order of the values", () => {
    allowAll();

    const { product, variants } = makePot();
    const handle = product.handle.toUpperCase();

    equal(variants.map((variant) => variant.title), [
      "3.5 qt / Moss",
      "3.5 qt / Clay",
      "5.5 qt / Moss",
      "5.5 qt / Clay",
    ]);
    equal(variants.map((variant) => variant.position), [0, 1, 2, 3]);
    equal(variants[3].sku, `${handle}-5-5-QT-CLAY`);
    equal(variants.every((variant) => variant.priceCents === 14800), true);
    equal(variants[0].optionValueIds.length, 2);

    const options = listOptions(product.id);

    equal(options.map((option) => option.name), ["Size", "Color"]);
    equal(options[1].values.map((value) => value.swatch), ["#5f7a52", "#b5651d"]);
  });

  test("the variant a product started with becomes its first combination and keeps its id", () => {
    allowAll();

    const product = makeProduct();
    const first = listVariants(product.id)[0];
    const variants = setOptions(product.id, SIZE_AND_COLOR);

    equal(variants[0].id, first.id);
    equal(variants[0].sku, `${product.handle.toUpperCase()}-3-5-QT-MOSS`);
  });

  test("calling setOptions again keeps every variant, and a new value adds only its own", () => {
    allowAll();

    const { product, variants } = makePot();

    saveVariant({ id: variants[1].id, sku: `CUSTOM-${unique()}`, priceCents: 17800 });

    const same = setOptions(product.id, SIZE_AND_COLOR);

    equal(same.map((variant) => variant.id), variants.map((variant) => variant.id));
    equal(same[1].priceCents, 17800);
    assert(same[1].sku.startsWith("CUSTOM-"), "a SKU a person wrote is kept");

    const more = setOptions(product.id, [
      SIZE_AND_COLOR[0],
      { name: "Color", values: [...SIZE_AND_COLOR[1].values, { value: "Ink", swatch: "#1F2A44" }] },
    ]);

    equal(more.length, 6);
    equal(more.filter((variant) => variants.some((old) => old.id === variant.id)).length, 4);
    equal(more[2].title, "3.5 qt / Ink");
    equal(listOptions(product.id)[1].values[2].swatch, "#1f2a44");
  });

  test("removing a value deletes its variants and keeps the others", () => {
    allowAll();

    const { product, variants } = makePot();

    const fewer = setOptions(product.id, [
      { name: "Size", values: [{ value: "5.5 qt" }] },
      SIZE_AND_COLOR[1],
    ]);

    equal(fewer.map((variant) => variant.title), ["5.5 qt / Moss", "5.5 qt / Clay"]);
    equal(fewer.map((variant) => variant.id), [variants[2].id, variants[3].id]);
  });

  test("a new option gives each variant its first value, and a removed option merges them", () => {
    allowAll();

    const product = makeProduct();
    const sized = setOptions(product.id, [SIZE_AND_COLOR[0]]);
    const colored = setOptions(product.id, SIZE_AND_COLOR);

    equal(colored.length, 4);
    equal(colored[0].id, sized[0].id);
    equal(colored[0].title, "3.5 qt / Moss");
    equal(colored[2].id, sized[1].id);

    const merged = setOptions(product.id, [SIZE_AND_COLOR[1]]);

    equal(merged.map((variant) => variant.title), ["Moss", "Clay"]);
    equal(merged[0].id, colored[0].id);
    equal(merged[0].sku, `${product.handle.toUpperCase()}-MOSS`);

    const none = setOptions(product.id, []);

    equal(none.length, 1);
    equal(none[0].title, "");
    equal(none[0].id, colored[0].id);
  });

  test("correcting the name of an option or a value keeps its variants", () => {
    allowAll();

    const { product, variants } = makePot();

    const renamed = setOptions(product.id, [
      SIZE_AND_COLOR[0],
      {
        name: "Colour",
        values: [
          { value: "Moss Green", swatch: "#5f7a52" },
          { value: "Clay", swatch: "#b5651d" },
        ],
      },
    ]);

    equal(renamed.map((variant) => variant.id), variants.map((variant) => variant.id));
    equal(renamed[0].title, "3.5 qt / Moss Green");
  });

  test("setOptions refuses a fourth option, a repeated name, an empty value and a bad swatch", () => {
    allowAll();

    const product = makeProduct();
    const one = [{ value: "A" }];

    const four = ["Size", "Color", "Finish", "Lid"].map((name) => {
      return { name, values: one };
    });

    assert(throws(() => setOptions(product.id, four)) instanceof ValidationError);
    assert(throws(() => setOptions(product.id, [four[0], { name: "size", values: one }])) instanceof ValidationError);
    assert(throws(() => setOptions(product.id, [{ name: "Size", values: [] }])) instanceof ValidationError);
    assert(throws(() => setOptions(product.id, [{ name: "Size", values: [...one, ...one] }])) instanceof ValidationError);
    assert(
      throws(() => setOptions(product.id, [{ name: "Color", values: [{ value: "Moss", swatch: "green" }] }]))
        instanceof ValidationError,
    );
    throws(() => setOptions(NO_ID, []));
    equal(listVariants(product.id).length, 1);
  });

  test("saveVariant sets the SKU, price, compare-at price and weight, and keeps what it is not given", () => {
    allowAll();

    const { variants } = makePot();
    const sku = `POT-${unique()}`;
    const saved = saveVariant({ id: variants[0].id, sku, priceCents: 12000, compareAtCents: 14800, weightGrams: 4200 });
    const kept = saveVariant({ id: variants[0].id, priceCents: 11000 });

    equal(saved.sku, sku);
    equal(saved.compareAtCents, 14800);
    equal(kept.sku, sku);
    equal(kept.priceCents, 11000);
    equal(kept.compareAtCents, 14800);
    equal(kept.weightGrams, 4200);
    equal(kept.title, "3.5 qt / Moss");
    equal(saveVariant({ id: variants[0].id, compareAtCents: null }).compareAtCents, null);
  });

  test("saveVariant refuses a taken SKU, a compare-at price at or under the price and a negative amount", () => {
    allowAll();

    const { variants } = makePot();
    const id = variants[0].id;

    assert(throws(() => saveVariant({ id, sku: variants[1].sku })) instanceof ValidationError);
    assert(throws(() => saveVariant({ id, sku: " " })) instanceof ValidationError);
    assert(throws(() => saveVariant({ id, compareAtCents: 14800 })) instanceof ValidationError);
    assert(throws(() => saveVariant({ id, priceCents: -1 })) instanceof ValidationError);
    assert(throws(() => saveVariant({ id, weightGrams: 0.5 })) instanceof ValidationError);
    throws(() => saveVariant({ id: NO_ID, priceCents: 1 }));
    equal(listVariants(variants[0].productId)[0].sku, variants[0].sku);
  });

  test("setSpecs replaces the specs of a product, in the order given", () => {
    allowAll();

    const product = makeProduct();

    setSpecs(product.id, [{ name: "Material", value: "Cast iron" }]);

    const specs = setSpecs(product.id, [
      { name: "Capacity", value: "5.5 qt" },
      { name: " Material ", value: " Enameled cast iron " },
    ]);

    equal(specs.map((spec) => `${spec.name}: ${spec.value}`), ["Capacity: 5.5 qt", "Material: Enameled cast iron"]);
    equal(listSpecs(product.id).length, 2);
    assert(throws(() => setSpecs(product.id, [{ name: "Capacity", value: "" }])) instanceof ValidationError);
    assert(
      throws(() => setSpecs(product.id, [{ name: "Size", value: "S" }, { name: "size", value: "M" }]))
        instanceof ValidationError,
    );
    throws(() => setSpecs(NO_ID, []));
    equal(setSpecs(product.id, []).length, 0);
  });

  test("the merchant's list has each product's variants, price range and first photo, by status and by search", () => {
    allowAll();

    const { product, variants } = makePot(`Stoneware ${unique()}`);
    const draft = saveProduct({ title: `Stoneware Draft ${unique()}` });

    saveVariant({ id: variants[3].id, priceCents: 19800 });
    makePhoto(product.id, "Second", 640);

    const first = makePhoto(product.id, "First");
    const rows = listProducts({ query: "stoneware" });
    const row = rows.find((each) => each.id === product.id);
    const drafts = listProducts({ status: ProductStatus.Draft, query: "stoneware" });

    assert(row !== undefined, "the product is listed");
    equal(row?.variantCount, 4);
    equal(row?.priceFromCents, 14800);
    equal(row?.priceToCents, 19800);
    equal(row?.photo?.alt, "Second");
    equal(row?.photo?.width, 640);
    assert(first.url.startsWith(`/photos/${first.id}?v=`), "a photo's address has its id and version");
    equal(drafts.some((each) => each.id === draft.id), true);
    equal(drafts.some((each) => each.id === product.id), false);
    equal(listProducts({ query: variants[0].sku }).map((each) => each.id), [product.id]);
  });

  test("productDetail has the product with its options, variants, specs and photos", () => {
    allowAll();

    const { product } = makePot();

    setSpecs(product.id, [{ name: "Material", value: "Cast iron" }]);
    makePhoto(product.id);

    const detail = productDetail(product.id);

    equal(detail.product.id, product.id);
    equal(detail.options.length, 2);
    equal(detail.variants.length, 4);
    equal(detail.specs.length, 1);
    equal(detail.photos.length, 1);
  });
});
