import { NotFoundError, Request, Response, test, assert, equal, throws } from "@elements/app";
import { productCards } from "./cards";
import { saveCollection, setCollectionProducts } from "./collections";
import { configure } from "./configure";
import { CardSort, PhotoType, ProductStatus, ValueStock, formatMoney, priceRange, slugify } from "./models";
import collectionLoad from "./pages/collection";
import { Collection } from "./pages/collection/template";
import productLoad from "./pages/product";
import { Product } from "./pages/product/template";
import searchLoad from "./pages/search";
import { Search } from "./pages/search/template";
import { addPhoto } from "./photos";
import type { AddDetail } from "./models";
import { ADD_EVENT } from "./models";
import {
  Pickable,
  dispatchAdd,
  firstSelection,
  photosFor,
  selectionOf,
  stockMessage,
  stockOf,
  valueStocks,
  variantOf,
} from "./product-pick";
import { findProduct, listOptions, listVariants, saveProduct, saveVariant, setProductStatus, setSpecs } from "./products";
import { filterFromQuery, filterToQuery } from "./shop-filter";
import { Gallery } from "./templates/gallery";
import { OptionPicker } from "./templates/option-picker";
import { Price } from "./templates/price";
import { ProductCard } from "./templates/product-card";
import { ProductGrid, eagerIds } from "./templates/product-grid";
import { SpecsTable } from "./templates/specs-table";
import {
  SHOP_LINKS,
  allowAll,
  makePhoto,
  makePot,
  makeProduct,
  png,
  strayAddresses,
  unique,
} from "./test-catalog";

const RESPONSE = {} as unknown as Response;

function request(params: Record<string, string>, query: Record<string, string> = {}): Request {
  return { params, query, headers: {} } as unknown as Request;
}

/* A pot in a collection with a mug, with specs, a photo of the Moss color
   and a photo tied to nothing. */
function makeShop() {
  const collection = saveCollection({ title: `Kitchen ${unique()}`, description: "Pots, pans and mugs." });
  const pot = makePot(`Enamel Pot ${unique()}`);
  const mug = makeProduct(`Stoneware Mug ${unique()}`, 2400);
  const moss = listOptions(pot.product.id)[1].values[0];

  saveProduct({ id: pot.product.id, vendor: "Hearthside", description: "Cast iron.\n\nMade to last." });
  setSpecs(pot.product.id, [{ name: "Material", value: "Enameled cast iron" }]);
  setCollectionProducts(collection.id, [pot.product.id, mug.id]);
  makePhoto(pot.product.id, "The pot on a shelf");

  addPhoto({
    productId: pot.product.id,
    optionValueId: moss.id,
    contentType: PhotoType.Png,
    data: png(640, 800),
    alt: "The pot in Moss",
  });

  return { collection, pot, mug };
}

/* A product of one option with three values: plenty, two left and none. */
function pickable(): Pickable {
  const value = (id: string) => {
    return { id, optionId: "size", value: id, swatch: null, position: 0 };
  };

  const variant = (id: string) => {
    return {
      id: `v-${id}`,
      productId: "p",
      sku: id,
      priceCents: 100,
      compareAtCents: null,
      weightGrams: 0,
      position: 0,
      title: id,
      optionValueIds: [id],
    };
  };

  return {
    options: [{ id: "size", name: "Size", position: 0, values: [value("none"), value("few"), value("many")] }],
    variants: [variant("none"), variant("few"), variant("many")],
    availability: { "v-none": 0, "v-few": 2, "v-many": 40 },
    lowStockAt: 5,
  };
}

test("store pages", () => {
  test("money, a price range and a handle are written the same way everywhere", () => {
    equal(formatMoney(14800), "$148");
    equal(formatMoney(14850), "$148.50");
    equal(formatMoney(14800, "EUR"), "€148");
    equal(priceRange(14800, 14800), "$148");
    equal(priceRange(14800, 19800), "From $148");
    equal(slugify("Enamel Pot, 5.5 qt"), "enamel-pot-5-5-qt");
    equal(slugify("  Crème Brûlée Dish "), "creme-brulee-dish");
  });

  test("a filter is read from an address and written back to the same address", () => {
    const filter = filterFromQuery({
      q: " pot ",
      sort: "priceAsc",
      min: "20",
      max: "148.50",
      "opt.Color": "Moss,Clay",
      "opt.Size": ["5.5 qt"],
      page: "2",
    });

    equal(filter, {
      query: "pot",
      sort: CardSort.PriceAsc,
      minPriceCents: 2000,
      maxPriceCents: 14850,
      optionValues: { Color: ["Moss", "Clay"], Size: ["5.5 qt"] },
    });
    equal(filterToQuery(filter), "?q=pot&sort=priceAsc&min=20&max=148.5&opt.Color=Moss%2CClay&opt.Size=5.5+qt");
    equal(filterFromQuery({ sort: "random", min: "cheap", max: "-4", "opt.": "x", "opt.Color": "" }), {});
    equal(filterToQuery({ sort: CardSort.Featured, optionValues: { Color: [] } }), "");
  });

  test("the add event carries the variant and waits for what its listeners pass", async () => {
    const outer = new EventTarget();
    const seen: string[] = [];
    let release: () => void = () => {};

    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    equal(await dispatchAdd(outer, "v-1", 2), 0, "with no listener it returns at once");

    outer.addEventListener(ADD_EVENT, (event) => {
      const detail = (event as CustomEvent<AddDetail>).detail;

      seen.push(`${detail.variantId} x${detail.quantity}`);
      detail.waitUntil(held.then(() => seen.push("cart answered")));
    });

    const adding = dispatchAdd(outer, "v-1", 2).then((heard) => seen.push(`done ${heard}`));

    await Promise.resolve();
    equal(seen, ["v-1 x2"], "the add is not done while the listener's promise is pending");

    release();
    await adding;
    equal(seen, ["v-1 x2", "cart answered", "done 1"]);

    const refusing = new EventTarget();
    const order: string[] = [];

    refusing.addEventListener(ADD_EVENT, (event) => {
      const detail = (event as CustomEvent<AddDetail>).detail;

      detail.waitUntil(Promise.reject(new Error("Only 2 left.")));
      detail.waitUntil(Promise.resolve().then(() => order.push("second settled")));
    });

    let reason = "";

    try {
      await dispatchAdd(refusing, "v-1", 3);
    } catch (e) {
      reason = (e as Error).message;
    }

    equal(reason, "Only 2 left.", "a rejection is thrown on");
    equal(order, ["second settled"], "after every promise has settled");
  });

  test("the picked variant, its stock and each value's stock come from the selection", () => {
    const product = pickable();
    const selected = firstSelection(product);

    equal(selected, { size: "few" });
    equal(variantOf(product, selected)?.id, "v-few");
    equal(variantOf(product, { size: "gone" }), undefined);
    equal(stockOf(product, variantOf(product, selected)), ValueStock.Low);
    equal(stockMessage(product, variantOf(product, selected)), "Only 2 left");
    equal(stockMessage(product, variantOf(product, { size: "none" })), "Sold out");
    equal(stockMessage(product, variantOf(product, { size: "many" })), "In stock");
    equal(stockMessage(product, undefined), "Sold out");
    equal(valueStocks(product, selected), {
      none: ValueStock.SoldOut,
      few: ValueStock.Low,
      many: ValueStock.InStock,
    });

    product.availability = {};

    equal(stockOf(product, product.variants[0]), ValueStock.InStock);
    equal(firstSelection(product), { size: "none" });
  });

  test("a gallery shows a variant's own photos first and leaves out another color's", () => {
    allowAll();

    const { pot } = makeShop();
    const detail = productLoad(request({ handle: pot.product.handle }), RESPONSE);
    const moss = detail.variants[0];
    const clay = detail.variants[1];

    equal(photosFor(detail.photos, moss).map((photo) => photo.alt), ["The pot in Moss", "The pot on a shelf"]);
    equal(photosFor(detail.photos, clay).map((photo) => photo.alt), ["The pot on a shelf"]);
    equal(photosFor(detail.photos.slice(1), clay).map((photo) => photo.alt), ["The pot in Moss"]);
  });

  test("the product page loads an active product with its stock, collection and related products", () => {
    const { pot, mug, collection } = makeShop();
    const variants = listVariants(pot.product.id);

    configure({ currency: "USD", lowStockAt: 3 }, {
      authorize: () => true,
      availability: (ids) => {
        return { [ids[0]]: 0, [ids[1]]: 2, [ids[2]]: 4137 };
      },
    });

    const data = productLoad(request({ handle: pot.product.handle }), RESPONSE);

    equal(data.title, pot.product.title);
    equal(data.lowStockAt, 3);
    equal(data.variants.length, 4);

    // The page carries a count only for a variant that is sold out or low.
    // A variant with 4,137 left is in stock, and its count is not sent.
    equal(data.availability, {
      [variants[0].id]: 0,
      [variants[1].id]: 2,
      [variants[2].id]: null,
      [variants[3].id]: null,
    });
    assert(!JSON.stringify(data).includes("4137"), "the count of a variant in stock is not in the page's data");
    equal(stockOf(data, data.variants[2]), ValueStock.InStock);
    equal(data.collection?.id, collection.id);
    equal(data.related.map((card) => card.id), [mug.id]);
    equal(data.specs.map((spec) => spec.name), ["Material"]);
    equal(data.photos.length, 2);
  });

  test("the product page starts on the variant its address names", () => {
    allowAll();

    const { pot } = makeShop();
    const variants = listVariants(pot.product.id);
    const named = productLoad(request({ handle: pot.product.handle }, { variant: variants[2].id }), RESPONSE);
    const unknown = productLoad(request({ handle: pot.product.handle }, { variant: "no-such-variant" }), RESPONSE);

    equal(named.variantId, variants[2].id);
    equal(variantOf(named, selectionOf(named, named.variantId))?.id, variants[2].id);
    equal(productLoad(request({ handle: pot.product.handle }), RESPONSE).variantId, null);
    equal(unknown.variantId, null);
    equal(selectionOf(unknown, unknown.variantId), firstSelection(unknown));
  });

  test("the product page awaits an async availability hook", async () => {
    const { pot } = makeShop();

    configure({}, {
      authorize: () => true,
      availability: async (ids) => {
        await Promise.resolve();

        return { [ids[3]]: 4 };
      },
    });

    const data = await productLoad(request({ handle: pot.product.handle }), RESPONSE);

    equal(data.availability[data.variants[3].id], 4);
    equal(data.availability[data.variants[0].id], null);
  });

  test("a product that is not active, or that no handle names, is not found", () => {
    allowAll();

    const { pot } = makeShop();

    setProductStatus(pot.product.id, ProductStatus.Archived);

    assert(throws(() => productLoad(request({ handle: pot.product.handle }), RESPONSE)) instanceof NotFoundError);
    assert(throws(() => productLoad(request({ handle: "no-such-product" }), RESPONSE)) instanceof NotFoundError);
    assert(throws(() => findProduct("not-an-id")) instanceof NotFoundError);
  });

  test("the product page shows the first variant in stock, its price, options, stock, specs and related", () => {
    const { pot, mug } = makeShop();
    const variants = listVariants(pot.product.id);

    saveVariant({ id: variants[1].id, priceCents: 12800, compareAtCents: 14800 });

    configure({}, {
      authorize: () => true,
      availability: (ids) => {
        return { [ids[0]]: 0, [ids[1]]: 2 };
      },
    });

    const data = productLoad(request({ handle: pot.product.handle }), RESPONSE);
    const page = new Product({ data, links: SHOP_LINKS }).toHtml();

    assert(page.includes(`${pot.product.title}</h1>`), "the title is the heading");
    assert(page.includes("Hearthside"), "the vendor is above the title");
    assert(page.includes("$128"), "the picked variant's price");
    assert(page.includes("$148</s>"), "its compare-at price is struck through");
    assert(page.includes("Only 2 left"), "the stock of the picked variant");
    assert(page.includes("Moss, sold out"), "a sold out value says so");
    assert(page.includes("Add to cart"), "the add button");
    assert(page.includes("alt='The pot on a shelf'"), "the first photo that is not another color's");
    assert(page.includes("width='800'") && page.includes("height='1000'"), "the photo states its size");
    assert(page.includes("<p>Cast iron.</p>") && page.includes("<p>Made to last.</p>"), "the description");
    assert(page.includes("Enameled cast iron"), "the specs");
    assert(page.includes(`href='/t-shop/p/${mug.handle}'`), "a related product links where the app says");
    assert(page.includes(`href='/t-shop/c/${data.collection?.handle}'`), "the trail links to the collection");
    assert(page.includes(`src='/t-img/${data.photos[0].id}/${data.photos[0].version}'`), "a photo's address is the app's");
    equal(strayAddresses(page), []);

    // An app with no collection page passes null: the trail names the collection with no link.
    const bare = new Product({ data, links: { ...SHOP_LINKS, collection: null } }).toHtml();

    assert(bare.includes(`>${data.collection?.title}</a>`), "the trail names the collection");
    assert(!bare.includes("/t-shop/c/"), "the trail links to a collection");
    assert(!bare.includes("href=''"), "the page has an empty link");
    assert(bare.includes(`href='/t-shop/p/${mug.handle}'`), "a related product still links");
  });

  test("a product whose every variant is sold out says so on its button", () => {
    const mug = makeProduct(`Mug ${unique()}`, 2400);

    configure({}, {
      authorize: () => true,
      availability: (ids) => {
        return { [ids[0]]: 0 };
      },
    });

    const page = new Product({ data: productLoad(request({ handle: mug.handle }), RESPONSE), links: SHOP_LINKS }).toHtml();

    assert(page.includes("Sold out"), "the button and the stock line say sold out");
    assert(!page.includes("Add to cart"), "the add label is not shown");
    assert(!page.includes("store-catalog-option-values"), "a product with no options has no picker");
  });

  test("the collection page loads its cards with the filters and the order of the address", () => {
    allowAll();

    const { collection, pot, mug } = makeShop();
    const all = collectionLoad(request({ handle: collection.handle }), RESPONSE);

    const filtered = collectionLoad(
      request({ handle: collection.handle }, { sort: "priceAsc", max: "100", "opt.Color": "Moss", q: "ignored" }),
      RESPONSE,
    );

    equal(all.title, collection.title);
    equal(all.page.cards.map((card) => card.id), [pot.product.id, mug.id]);
    equal(all.filter, { query: undefined, collectionHandle: collection.handle });
    equal(filtered.filter.sort, CardSort.PriceAsc);
    equal(filtered.filter.maxPriceCents, 10000);
    equal(filtered.filter.query, undefined);
    equal(filtered.page.total, 0);
    equal(filtered.page.facets.options.map((option) => option.name), ["Color"]);
    assert(throws(() => collectionLoad(request({ handle: "no-such-collection" }), RESPONSE)) instanceof NotFoundError);
  });

  test("the collection page shows its title, the filters it offers and a card for each product", () => {
    allowAll();

    const { collection, pot } = makeShop();
    const data = collectionLoad(request({ handle: collection.handle }, { "opt.Color": "Clay" }), RESPONSE);
    const page = new Collection({ data, links: SHOP_LINKS }).toHtml();

    assert(page.includes(`${collection.title}</h1>`), "the title is the heading");
    assert(page.includes("Pots, pans and mugs."), "the description");
    assert(page.includes("1 product"), "how many products match");
    assert(page.includes(`href='/t-shop/p/${pot.product.handle}'`), "the card links to the product");
    assert(page.includes("src='/t-img/"), "a card's photo has the app's address");
    equal(strayAddresses(page), []);
    assert(page.includes("From $148") || page.includes("$148"), "the card has its price");
    assert(page.includes("Color Clay, 1 products, shown"), "the ticked value is marked");
    assert(page.includes("Color Moss, 1 products, not shown"), "the other value is offered");
    assert(page.includes("Price, low to high"), "the orders are offered");
    assert(page.includes("loading='eager'"), "the first row of photos loads at once");
  });

  test("the search page finds products for q, and asks for a search without one", () => {
    allowAll();

    const { pot } = makeShop();
    const word = pot.product.handle.split("-").at(-1) ?? "";
    const found = searchLoad(request({}, { q: pot.variants[0].sku }), RESPONSE);
    const none = searchLoad(request({}, { q: `zzz${word}` }), RESPONSE);
    const blank = searchLoad(request({}), RESPONSE);

    equal(found.page.cards.map((card) => card.id), [pot.product.id]);
    equal(found.title, `Search: ${pot.variants[0].sku}`);
    equal(none.page.total, 0);
    equal(blank.query, "");
    equal(blank.page.cards, []);
    equal(found.collections, [], "a search with products offers no collections");
    assert(none.collections.length > 0 && none.collections.length <= 8, "no match offers collections");
    equal(blank.collections, none.collections);

    const page = new Search({ data: found, links: SHOP_LINKS }).toHtml();
    const empty = new Search({ data: none, links: SHOP_LINKS }).toHtml();

    assert(!page.includes("action="), "the form searches the page it is on");
    equal(page.split(">1 product<").length - 1, 1, "the count of matches is said once");
    assert(page.includes(`href='/t-shop/p/${pot.product.handle}'`), "the match is a card");
    equal(strayAddresses(page), []);
    assert(empty.includes("No products match"), "no match says so");
    assert(empty.includes(`href='/t-shop/c/${none.collections[0].handle}'`), "and links to a collection");
    equal(strayAddresses(empty), []);
    assert(new Search({ data: blank, links: SHOP_LINKS }).toHtml().includes("Search by a product"), "a blank search asks for one");

    // An app with no collection page passes null: no collection is listed.
    const bare = new Search({ data: none, links: { ...SHOP_LINKS, collection: null } }).toHtml();

    assert(bare.includes("No products match"), "no match says so");
    assert(!bare.includes("Browse a collection"), "the collections are listed");
    assert(!bare.includes("href="), "the page has a link");
  });

  test("a card that stays in a grid after its cards change keeps the attributes of its photo", () => {
    allowAll();

    const names = ["One", "Two", "Three", "Four", "Five", "Six"];

    const ids = names.map((name) => {
      const product = makeProduct(`${name} ${unique()}`);

      makePhoto(product.id);
      setProductStatus(product.id, ProductStatus.Active);

      return product.id;
    });

    const cards = productCards({ productIds: ids }).cards;

    equal(cards.length, 6);

    /* The <img> tags of each card in a grid's html, by the card's handle. */
    const photosOf = (html: string): Record<string, string[]> => {
      const byHandle: Record<string, string[]> = {};

      for (const item of html.split("<li").slice(1)) {
        const handle = cards.find((card) => item.includes(`/t-shop/p/${card.handle}'`))?.handle ?? "";

        byHandle[handle] = item.match(/<img[^>]*>/g) ?? [];
      }

      return byHandle;
    };

    const shown = [...cards];
    const grid = new ProductGrid({ cards: shown, links: SHOP_LINKS });
    const before = photosOf(grid.toHtml());

    // A filter that drops the first two cards and a sort that turns the
    // rest around, as new objects with the same ids.
    shown.splice(0, shown.length, ...cards.slice(2).reverse().map((card) => ({ ...card })));

    const after = photosOf(grid.toHtml());

    equal(Object.keys(after).length, 4);
    equal(eagerIds(cards), cards.slice(0, 4).map((card) => card.id));
    assert(after[shown[0].handle][0].includes("loading='lazy'"), "a card that moved to the front stays lazy");
    assert(after[shown[3].handle][0].includes("loading='eager'"), "a card that moved back stays eager");

    for (const card of shown) {
      equal(after[card.handle], before[card.handle], `${card.title} keeps its photo as it was`);
    }
  });

  test("the exported templates render a card, a grid, a price, a gallery, a picker and a specs table", () => {
    allowAll();

    const { collection, pot } = makeShop();
    const data = productLoad(request({ handle: pot.product.handle }), RESPONSE);
    const cards = collectionLoad(request({ handle: collection.handle }), RESPONSE).page.cards;
    const card = new ProductCard({ card: cards[0], href: "/p/pot", photo: SHOP_LINKS.photo }).toHtml();
    const picker = new OptionPicker({
      options: data.options,
      selected: firstSelection(data),
      states: { [data.options[0].values[1].id]: ValueStock.SoldOut },
    }).toHtml();

    assert(card.includes("href='/p/pot'"), "the card links where it is told");
    assert(card.includes("loading='lazy'"), "a card's photo loads when it is near");
    assert(card.includes("width='800'") && card.includes("height='1000'"), "the photo states its size");
    assert(card.includes("Moss") && card.includes("Clay"), "the colors are named");
    assert(card.includes("src='/t-img/"), "the card's photo has the address it is told");
    assert(new ProductGrid({ cards, links: SHOP_LINKS }).toHtml().includes("/t-shop/p/"), "the grid links");
    assert(new Price({ cents: 12800, compareAtCents: 14800 }).toHtml().includes("$148</s>"), "the old price");
    assert(!new Price({ cents: 12800, compareAtCents: 12800 }).toHtml().includes("</s>"), "no markdown, no old price");
    assert(new Price({ cents: 12800, from: true }).toHtml().includes("From $128"), "a range says from");
    assert(new Gallery({ photos: data.photos, photo: SHOP_LINKS.photo }).toHtml().includes("Show photo 2 of 2"), "the strip of photos");

    const alone = new Gallery({ photos: data.photos.slice(0, 1), photo: SHOP_LINKS.photo }).toHtml();

    assert(alone.includes("store-catalog-gallery-photo"), "one photo is still the large photo");
    assert(!alone.includes("store-catalog-gallery-strip"), "one photo has no strip to choose from");
    assert(picker.includes("5.5 qt, sold out"), "the picker marks a sold out value");
    assert(picker.includes("aria-pressed='true'"), "the picker marks the picked value");
    assert(new SpecsTable({ specs: data.specs }).toHtml().includes("<th scope='row'>Material</th>"), "the specs");
  });
});
