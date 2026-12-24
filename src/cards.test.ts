import { test, assert, equal } from "@elements/app";
import { allVariants, findVariantIds, productCards, relatedCards, variantsById } from "./cards";
import { saveCollection, setCollectionProducts } from "./collections";
import { CardSort, PhotoType, ProductStatus } from "./models";
import { addPhoto } from "./photos";
import {
  listOptions,
  listVariants,
  saveProduct,
  saveVariant,
  setOptions,
  setProductStatus,
  setSpecs,
} from "./products";
import { shopCards } from "./rpc";
import {
  MOST_CARDS,
  MOST_NAME,
  MOST_OPTIONS,
  MOST_QUERY,
  MOST_VALUES,
  boundedFilter,
  filterFromQuery,
  filterToQuery,
} from "./shop-filter";
import { NO_ID, allowAll, makePhoto, makePot, makeProduct, png, unique } from "./test-catalog";

/* A collection of a pot in two sizes and two colors at $148 to $198, a
   $48 linen apron in one color, and a $24 mug with no options. */
function makeShop() {
  const collection = saveCollection({ title: `Kitchen ${unique()}` });
  const pot = makePot(`Enamel Pot ${unique()}`);
  const apron = makeProduct(`Linen Apron ${unique()}`, 4800);
  const mug = makeProduct(`Stoneware Mug ${unique()}`, 2400);

  setOptions(apron.id, [{ name: "Color", values: [{ value: "Moss", swatch: "#5f7a52" }] }]);
  saveVariant({ id: pot.variants[2].id, priceCents: 19800 });
  saveVariant({ id: pot.variants[3].id, priceCents: 19800 });
  setCollectionProducts(collection.id, [mug.id, pot.product.id, apron.id]);

  return { collection, pot, apron, mug, ids: [pot.product.id, apron.id, mug.id] };
}

function titles(cards: { title: string }[]): string[] {
  return cards.map((card) => card.title.split(" ")[0]);
}

test("cards", () => {
  test("a collection's cards are in the merchant's order, with a price range and the total", () => {
    allowAll();

    const shop = makeShop();
    const page = productCards({ collectionHandle: shop.collection.handle });
    const pot = page.cards[1];

    equal(titles(page.cards), ["Stoneware", "Enamel", "Linen"]);
    equal(page.total, 3);
    equal(pot.id, shop.pot.product.id);
    equal(pot.handle, shop.pot.product.handle);
    equal(pot.priceFromCents, 14800);
    equal(pot.priceToCents, 19800);
    equal(pot.compareAtFromCents, null);
    equal(pot.vendor, null);
    equal(productCards({ collectionHandle: "no-such-collection" }).total, 0);
  });

  test("shopCards reads only a filter's own members, each within its bounds", () => {
    allowAll();

    const shop = makeShop();
    const names: Record<string, string[]> = {};

    for (let at = 0; at < 500; at++) {
      names[`Option ${at}`] = ["a"];
    }

    // What a browser can send in place of a filter: every member the wrong
    // kind of value, or far past any page's use of it.
    const hostile = {
      collectionHandle: shop.collection.handle,
      query: 7,
      optionValues: "Color",
      minPriceCents: "1; drop table",
      maxPriceCents: -5,
      sort: "title; drop table",
      limit: 1e12,
      offset: -5,
      productIds: "every",
      extra: { deep: true },
    } as unknown as Parameters<typeof shopCards>[0];

    const page = shopCards(hostile);

    equal(titles(page.cards), ["Stoneware", "Enamel", "Linen"]);
    equal(shopCards(null as unknown as Parameters<typeof shopCards>[0]).cards.length <= MOST_CARDS, true);

    const bounded = boundedFilter({
      query: "a".repeat(200000),
      collectionHandle: "h".repeat(MOST_NAME + 1),
      optionValues: { ...names, Color: ["Moss", "x".repeat(MOST_NAME + 1), 7] },
      limit: 5000,
      offset: 2.5,
      productIds: [shop.mug.id, "../../etc", 7, ...new Array(500).fill(shop.mug.id)],
    });

    equal(bounded.query?.length, MOST_QUERY);
    equal(bounded.collectionHandle, undefined);
    equal(Object.keys(bounded.optionValues ?? {}).length, MOST_OPTIONS);
    equal(bounded.limit, MOST_CARDS);
    equal(bounded.offset, undefined);
    equal(bounded.productIds?.length, MOST_CARDS - 2);
    equal(boundedFilter({ optionValues: { Color: ["Moss", "x".repeat(MOST_NAME + 1), 7] } }).optionValues, {
      Color: ["Moss"],
    });
    equal(boundedFilter({ optionValues: { Color: new Array(500).fill("Moss") } }).optionValues?.Color.length, MOST_VALUES);
  });

  test("an option named __proto__ is a filter's member like any other", () => {
    allowAll();

    const product = makeProduct(`Proto Mug ${unique()}`, 2400);

    setOptions(product.id, [{ name: "__proto__", values: [{ value: "Moss" }, { value: "Sand" }] }]);
    setProductStatus(product.id, ProductStatus.Active);

    const fromAddress = filterFromQuery({ "opt.__proto__": "Moss", "opt.constructor": "x" });
    const fromBrowser = boundedFilter(JSON.parse(`{"optionValues":{"__proto__":["Moss"]}}`));

    equal(Object.keys(fromAddress.optionValues ?? {}), ["__proto__", "constructor"]);
    equal(Object.getPrototypeOf(fromAddress.optionValues), Object.prototype);
    equal(Object.keys(fromBrowser.optionValues ?? {}), ["__proto__"]);
    equal(({} as Record<string, unknown>).Moss, undefined);

    const found = productCards({ ...fromBrowser, productIds: [product.id] });
    const none = productCards({ optionValues: fromBrowser.optionValues, productIds: [NO_ID] });

    equal(found.cards.map((card) => card.id), [product.id]);
    equal(none.cards, []);
    equal(filterToQuery(fromBrowser), "?opt.__proto__=Moss");
  });

  test("a card has the product's first two photos and the colors of its color option", () => {
    allowAll();

    const shop = makeShop();
    const productId = shop.pot.product.id;
    const third = makePhoto(productId, "Third");
    const first = makePhoto(productId, "First");
    const second = makePhoto(productId, "Second", 640);

    makePhoto(shop.mug.id, "The mug");

    const cards = productCards({ productIds: shop.ids, sort: CardSort.PriceDesc }).cards;
    const pot = cards[0];

    equal(pot.photos.map((photo) => photo.alt), ["Third", "First"]);
    equal(pot.photos[0].id, third.id);
    equal(pot.photos[0].version, third.version);
    equal(pot.photos[0].width, 800);
    equal(pot.photos[0].height, 1000);
    equal(pot.swatches, [
      { value: "Moss", swatch: "#5f7a52" },
      { value: "Clay", swatch: "#b5651d" },
    ]);
    equal(cards[2].photos.length, 1);
    equal(cards[2].swatches, []);
    equal(cards[1].photos, []);
    equal(pot.photos.some((photo) => photo.id === second.id), false);
    equal(pot.photos[1].id, first.id);
  });

  test("the compare-at price of a card is that of its lowest priced variant", () => {
    allowAll();

    const shop = makeShop();

    saveVariant({ id: shop.pot.variants[2].id, compareAtCents: 24800 });

    equal(productCards({ productIds: [shop.pot.product.id] }).cards[0].compareAtFromCents, null);

    saveVariant({ id: shop.pot.variants[0].id, priceCents: 11800, compareAtCents: 14800 });

    const card = productCards({ productIds: [shop.pot.product.id] }).cards[0];

    equal(card.priceFromCents, 11800);
    equal(card.compareAtFromCents, 14800);
  });

  test("only active products have cards", () => {
    allowAll();

    const shop = makeShop();

    setProductStatus(shop.mug.id, ProductStatus.Archived);
    setProductStatus(shop.apron.id, ProductStatus.Draft);

    equal(titles(productCards({ productIds: shop.ids }).cards), ["Enamel"]);
  });

  test("cards sort by price, either way, and by newest", () => {
    allowAll();

    const shop = makeShop();
    const old = saveProduct({
      title: `Kettle ${unique()}`,
      status: ProductStatus.Active,
      priceCents: 9800,
      at: new Date("2025-01-01T00:00:00Z"),
    });
    const ids = [...shop.ids, old.id];

    equal(titles(productCards({ productIds: ids, sort: CardSort.PriceAsc }).cards), [
      "Stoneware",
      "Linen",
      "Kettle",
      "Enamel",
    ]);
    equal(titles(productCards({ productIds: ids, sort: CardSort.PriceDesc }).cards)[0], "Enamel");
    equal(titles(productCards({ productIds: ids, sort: CardSort.Newest }).cards)[3], "Kettle");
    equal(titles(productCards({ productIds: ids }).cards)[3], "Kettle");
    equal(productCards({ productIds: ids, sort: "random" as CardSort }).total, 4);
  });

  test("a limit and an offset page the cards, and the total counts every match", () => {
    allowAll();

    const shop = makeShop();
    const filter = { collectionHandle: shop.collection.handle };

    const first = productCards({ ...filter, limit: 2 });
    const second = productCards({ ...filter, limit: 2, offset: 2 });
    const past = productCards({ ...filter, limit: 2, offset: 4 });

    equal(titles(first.cards), ["Stoneware", "Enamel"]);
    equal(first.total, 3);
    equal(titles(second.cards), ["Linen"]);
    equal(second.total, 3);
    equal(past.cards, []);
    equal(past.total, 3);
  });

  test("a search finds a product by its title, vendor, description, a SKU and a spec", () => {
    allowAll();

    const shop = makeShop();
    const sku = `ZX-${unique().toUpperCase()}`;

    saveProduct({ id: shop.apron.id, vendor: "Hearthside", description: "Washed flax with deep pockets." });
    saveVariant({ id: shop.pot.variants[1].id, sku });
    setSpecs(shop.mug.id, [{ name: "Glaze", value: "Speckled oatmeal" }]);

    const search = (query: string) => titles(productCards({ productIds: shop.ids, query }).cards);

    equal(search("apron"), ["Linen"]);
    equal(search("aprons"), ["Linen"]);
    equal(search("hearthside"), ["Linen"]);
    equal(search("pockets"), ["Linen"]);
    equal(search(sku), ["Enamel"]);
    equal(search(sku.toLowerCase()), ["Enamel"]);
    equal(search("speckled glaze"), ["Stoneware"]);
    equal(search("enamel or mug").sort(), ["Enamel", "Stoneware"]);
    equal(search("porcelain"), []);
    equal(search("   ").length, 3);
  });

  test("a search puts a match in the title before a match in the description", () => {
    allowAll();

    const shop = makeShop();

    saveProduct({ id: shop.mug.id, description: "Goes with the linen apron." });

    equal(titles(productCards({ productIds: shop.ids, query: "apron" }).cards), ["Linen", "Stoneware"]);
  });

  test("option filters keep a product with one variant that has a ticked value of every option", () => {
    allowAll();

    const shop = makeShop();
    const filter = { collectionHandle: shop.collection.handle };

    const cards = (optionValues: Record<string, string[]>) => {
      return titles(productCards({ ...filter, optionValues }).cards);
    };

    equal(cards({ Color: ["Moss"] }), ["Enamel", "Linen"]);
    equal(cards({ Color: ["Clay"] }), ["Enamel"]);
    equal(cards({ Color: ["Clay", "Moss"], Size: ["5.5 qt"] }), ["Enamel"]);
    equal(cards({ Size: ["7 qt"] }), []);
    equal(cards({ Color: [] }), ["Stoneware", "Enamel", "Linen"]);

    // The pot comes in Clay and in 3.5 qt, but once that variant is gone no
    // one variant is both.
    setOptions(shop.pot.product.id, [
      { name: "Size", values: [{ value: "3.5 qt" }, { value: "5.5 qt" }] },
      { name: "Color", values: [{ value: "Moss", swatch: "#5f7a52" }, { value: "Clay", swatch: "#b5651d" }] },
    ]);

    equal(cards({ Color: ["Clay"], Size: ["3.5 qt"] }), ["Enamel"]);
  });

  test("price filters keep a product with a variant in the range, and combine with an option", () => {
    allowAll();

    const shop = makeShop();
    const filter = { collectionHandle: shop.collection.handle };

    equal(titles(productCards({ ...filter, maxPriceCents: 4800 }).cards), ["Stoneware", "Linen"]);
    equal(titles(productCards({ ...filter, minPriceCents: 4800, maxPriceCents: 14800 }).cards), ["Enamel", "Linen"]);
    equal(titles(productCards({ ...filter, minPriceCents: 15000 }).cards), ["Enamel"]);
    equal(productCards({ ...filter, minPriceCents: 15000, optionValues: { Size: ["3.5 qt"] } }).total, 0);
    equal(productCards({ ...filter, minPriceCents: 15000, optionValues: { Size: ["5.5 qt"] } }).total, 1);
  });

  test("the facets are the option values and the price range before the panel's own filters", () => {
    // Which options make a facet is tested in facets.test.ts.
    allowAll();

    const shop = makeShop();

    const page = productCards({
      collectionHandle: shop.collection.handle,
      optionValues: { Size: ["5.5 qt"] },
      maxPriceCents: 20000,
    });

    equal(page.total, 1);
    equal(page.facets.minPriceCents, 2400);
    equal(page.facets.maxPriceCents, 19800);
    // The pot is the only product with sizes, so Size is no facet.
    equal(page.facets.options, [
      {
        name: "Color",
        values: [
          { value: "Moss", swatch: "#5f7a52", count: 2 },
          { value: "Clay", swatch: "#b5651d", count: 1 },
        ],
      },
    ]);
    equal(productCards({ productIds: [] }).facets, { options: [], minPriceCents: 0, maxPriceCents: 0 });
  });

  test("findVariantIds finds variants by product title, option value and SKU, every word of the query", () => {
    allowAll();

    const mark = unique();
    const pot = makePot(`Braiser ${mark}`);
    const draft = saveProduct({ title: `Griddle ${mark}`, priceCents: 9000 });
    const sku = `ZQ-${unique().toUpperCase()}`;
    const ids = pot.variants.map((each) => each.id);
    const griddle = listVariants(draft.id)[0].id;

    saveVariant({ id: ids[3], sku });

    equal(findVariantIds(`braiser ${mark}`), ids, "the title finds every variant, in their order");
    equal(findVariantIds(`${mark} MOSS`), [ids[0], ids[2]], "an option value, whatever its case");
    equal(findVariantIds(`moss 5.5 ${mark}`), [ids[2]], "every word must match");
    equal(findVariantIds(sku.toLowerCase()), [ids[3]], "a SKU");
    equal(findVariantIds(sku.slice(0, 6)), [ids[3]], "part of a SKU");
    equal(findVariantIds(`griddle ${mark}`), [griddle], "a draft product's variant is found");
    equal(findVariantIds(mark).length, 5);
    equal(findVariantIds(mark, 2), [ids[0], ids[1]], "the limit bounds the answer");
    equal(findVariantIds(`${mark} porcelain`), []);
    equal(findVariantIds("   "), []);
    equal(findVariantIds(`100% ${mark}`), [], "a percent sign is a character, not a wildcard");
  });

  test("variantsById names each variant as a cart shows it, and leaves out an unknown id", () => {
    allowAll();

    const { product, variants } = makePot();
    const mug = makeProduct("Mug", 2400);
    const saved = saveVariant({ id: variants[3].id, priceCents: 17800, compareAtCents: 19800, weightGrams: 4200 });
    const plain = variantsById([mug.id, NO_ID, "not-an-id"]);
    const found = variantsById([saved.id, NO_ID, variants[0].id]);

    equal(plain, []);
    equal(found.map((each) => each.variantTitle), ["3.5 qt / Moss", "5.5 qt / Clay"]);
    equal(found[1], {
      variantId: saved.id,
      productId: product.id,
      productTitle: "Enamel Pot",
      handle: product.handle,
      variantTitle: "5.5 qt / Clay",
      sku: saved.sku,
      priceCents: 17800,
      compareAtCents: 19800,
      weightGrams: 4200,
      photoWidth: null,
      photoHeight: null,
      photoAlt: null,
      active: true,
      photoId: null,
      photoVersion: null,
    });
  });

  test("a variant of a product with no options has an empty title, and says whether it is on sale", () => {
    allowAll();

    const mug = makeProduct("Mug", 2400);
    const variantId = allVariants().find((each) => each.productId === mug.id)?.variantId ?? "";

    equal(variantsById([variantId])[0].variantTitle, "");
    equal(variantsById([variantId])[0].active, true);

    setProductStatus(mug.id, ProductStatus.Archived);

    equal(variantsById([variantId])[0].active, false);
  });

  test("a variant's photo is its own, then its color's, then one tied to nothing, then the first", () => {
    allowAll();

    const { product, variants } = makePot();
    const colors = listOptions(product.id)[1].values;
    const data = png(800, 1000);
    const photoOf = (variantId: string) => variantsById([variantId])[0].photoAlt;

    addPhoto({ productId: product.id, optionValueId: colors[0].id, contentType: PhotoType.Png, data, alt: "Moss" });

    equal(photoOf(variants[1].id), "Moss");

    const plain = addPhoto({ productId: product.id, contentType: PhotoType.Png, data, alt: "Plain" });

    equal(photoOf(variants[1].id), "Plain");
    equal(photoOf(variants[0].id), "Moss");

    addPhoto({ productId: product.id, variantId: variants[0].id, contentType: PhotoType.Png, data, alt: "Own" });

    const own = variantsById([variants[0].id])[0];

    equal(own.photoAlt, "Own");
    equal(own.photoWidth, 800);
    equal(own.photoHeight, 1000);
    equal(own.photoVersion?.length, 12, "the photo has a version");
    equal(variantsById([variants[3].id])[0].photoId, plain.id);
    equal(variantsById([variants[3].id])[0].photoVersion, plain.version);
  });

  test("allVariants has every variant of every product, in any status", () => {
    allowAll();

    const { product } = makePot();
    const draft = saveProduct({ title: `Draft ${unique()}` });
    const all = allVariants();

    equal(all.filter((each) => each.productId === product.id).length, 4);
    equal(all.filter((each) => each.productId === draft.id).map((each) => each.active), [false]);
  });

  test("related cards are the other active products of the product's collection", () => {
    allowAll();

    const shop = makeShop();

    equal(titles(relatedCards(shop.pot.product.id)), ["Stoneware", "Linen"]);
    equal(titles(relatedCards(shop.pot.product.id, 1)), ["Stoneware"]);
    equal(relatedCards(makeProduct("Alone").id), []);
  });
});
