import { NotFoundError, Request, Response, test, assert, equal, throws } from "@elements/app";
import { saveCollection, setCollectionProducts } from "./collections";
import { configure } from "./configure";
import { ProductStatus } from "./models";
import collectionsLoad from "./pages/collections";
import { Collections } from "./pages/collections/template";
import productEditorLoad from "./pages/product-editor";
import { ProductEditor } from "./pages/product-editor/template";
import productsLoad from "./pages/products";
import { Products } from "./pages/products/template";
import { saveProduct, saveVariant, setSpecs } from "./products";
import {
  MERCHANT_LINKS,
  NO_ID,
  allowAll,
  makePhoto,
  makePot,
  makeProduct,
  strayAddresses,
  unique,
} from "./test-catalog";

const RESPONSE = {} as unknown as Response;

/* A request with the params and the query string a load function reads. */
function request(params: Record<string, string>, query: Record<string, string> = {}): Request {
  return { params, query, headers: {} } as unknown as Request;
}

/* How many times a piece of text is in a page. */
function count(page: string, text: string): number {
  return page.split(text).length - 1;
}

test("merchant pages", () => {
  test("the products page lists a product with its status, variants and price", () => {
    allowAll();

    const title = `Stock Pot ${unique()}`;
    const pot = makePot(title);

    saveVariant({ id: pot.variants[0].id, priceCents: 9900 });

    const data = productsLoad(request({}, { q: title }), RESPONSE);
    const row = data.products.find((each) => each.id === pot.product.id);
    const page = new Products({ data, links: MERCHANT_LINKS }).toHtml();

    equal(data.title, "Products");
    equal(data.query, title);
    equal(data.status, "");
    equal(row?.variantCount, 4);
    equal(data.total, 1);
    equal(data.page, 1);
    assert(page.includes(">Products</h1>"), "the page has its heading");
    assert(page.includes(title), "the product is not named");
    assert(page.includes(`href='/t-admin/edit/${pot.product.id}'`), "the title links to the editor");
    assert(page.includes("href='/t-admin/add'"), "the page links to a new product");
    assert(page.includes("href='/t-admin/groups'"), "the page links to the collections");
    assert(page.includes("Active"), "the status is not shown");
    assert(page.includes("From $99"), "the price range is not shown");

    // An app with no collections page passes null, and the button is not drawn.
    const bare = new Products({ data, links: { ...MERCHANT_LINKS, collections: null } }).toHtml();

    assert(bare.includes("href='/t-admin/add'"), "the page still links to a new product");
    assert(!bare.includes("/t-admin/groups"), "the collections link is drawn");
    assert(!bare.includes("Collections"), "the Collections button is drawn");
    assert(!bare.includes("href=''"), "the page has an empty link");
  });

  test("every link of the products page comes from links, or is a query on its own address", () => {
    allowAll();

    const title = `Skillet ${unique()}`;

    for (let made = 0; made < 26; made++) {
      makeProduct(title);
    }

    const product = makeProduct(title);
    const photo = makePhoto(product.id, "The skillet");
    const data = productsLoad(request({}, { q: title, status: "active" }), RESPONSE);
    const page = new Products({ data, links: MERCHANT_LINKS }).toHtml();

    assert(page.includes(`src='/t-img/${photo.id}/${photo.version}'`), "the photo's address is the app's");
    assert(page.includes("status=active&amp;page=2'"), "the next page is a query string");
    assert(page.includes("href='?q="), "a page link has no path");
    equal(strayAddresses(page), []);

    const none = productsLoad(request({}, { q: `nothing-${unique()}-${unique()}` }), RESPONSE);
    const empty = new Products({ data: none, links: MERCHANT_LINKS }).toHtml();

    assert(empty.includes("href='?'"), "the filters are cleared with an empty query");
    equal(strayAddresses(empty), []);
  });

  test("the products page filters by the status in the query string", () => {
    allowAll();

    const title = `Kettle ${unique()}`;
    const active = makeProduct(title);
    const draft = saveProduct({ title, handle: `kettle-draft-${unique()}`, priceCents: 5000 });

    const data = productsLoad(request({}, { q: title, status: "draft" }), RESPONSE);
    const ids = data.products.map((each) => each.id);

    equal(data.status, ProductStatus.Draft);
    assert(ids.includes(draft.id), "the draft is not listed");
    assert(!ids.includes(active.id), "an active product is listed under draft");

    const other = productsLoad(request({}, { q: title, status: "sold" }), RESPONSE);

    equal(other.status, "");
    equal(other.products.length, 2);
  });

  test("the products page shows a photo with its size, and says when nothing matches", () => {
    allowAll();

    const title = `Ladle ${unique()}`;
    const product = makeProduct(title);

    makePhoto(product.id, "The ladle on a hook", 640);

    const data = productsLoad(request({}, { q: title }), RESPONSE);
    const page = new Products({ data, links: MERCHANT_LINKS }).toHtml();

    equal(data.products[0].photo?.width, 640);
    assert(page.includes("width='640'"), "the photo has no width");
    assert(page.includes("height='1000'"), "the photo has no height");
    assert(page.includes("loading='lazy'"), "the photo is not lazy");
    assert(page.includes("The ladle on a hook"), "the photo has no alt text");

    const none = productsLoad(request({}, { q: `nothing-${unique()}-${unique()}` }), RESPONSE);
    const empty = new Products({ data: none, links: MERCHANT_LINKS }).toHtml();

    equal(none.products.length, 0);
    equal(none.total, 0);
    assert(empty.includes("No products match"), "the empty list says nothing");
  });

  test("the products page reads one page of 25, counts every match and stays on a page that exists", () => {
    allowAll();

    const title = `Ramekin ${unique()}`;

    for (let made = 0; made < 27; made++) {
      makeProduct(title);
    }

    const first = productsLoad(request({}, { q: title }), RESPONSE);
    const second = productsLoad(request({}, { q: title, page: "2" }), RESPONSE);
    const past = productsLoad(request({}, { q: title, page: "9" }), RESPONSE);
    const odd = productsLoad(request({}, { q: title, page: "-3" }), RESPONSE);
    const ids = [...first.products, ...second.products].map((each) => each.id);

    equal(first.pageSize, 25);
    equal(first.total, 27);
    equal(first.products.length, 25);
    equal(second.page, 2);
    equal(second.products.length, 2);
    equal(new Set(ids).size, 27, "no product is on both pages");
    equal(past.page, 2, "a page past the last is the last");
    equal(past.products.map((each) => each.id), second.products.map((each) => each.id));
    equal(odd.page, 1);

    const html = new Products({ data: first, links: MERCHANT_LINKS }).toHtml();

    assert(html.includes(`page=2`), "the next page is linked");
    assert(html.includes(`q=${title.replace(" ", "+")}`), "the link keeps the search");
  });

  test("the editor of a new product shows only its details", () => {
    allowAll();

    const data = productEditorLoad(request({ id: "new" }), RESPONSE);
    const page = new ProductEditor({ data, links: MERCHANT_LINKS }).toHtml();

    equal(data.detail, null);
    equal(data.title, "Add a Product");
    assert(page.includes(">Add a Product</h1>"), "the page has its heading");
    assert(page.includes("Details"), "the details are missing");
    assert(page.includes("Add product"), "the save button is missing");
    assert(!page.includes("Save options"), "a new product has options");
    assert(!page.includes("Save variants"), "a new product has variants");
    assert(!page.includes("Save specs"), "a new product has specs");
    assert(!page.includes("Upload"), "a new product has photos");
    assert(!page.includes("View in store"), "a new product links to the store");
  });

  test("the editor shows a product's options, variants, specs and photos", () => {
    allowAll();

    const title = `Dutch Oven ${unique()}`;
    const pot = makePot(title);
    const sku = `POT-${unique()}`;

    saveVariant({ id: pot.variants[0].id, sku, priceCents: 12350, compareAtCents: 15000 });
    setSpecs(pot.product.id, [{ name: "Material", value: "Enameled cast iron" }]);

    const photo = makePhoto(pot.product.id, "The oven on a stove", 720);

    const data = productEditorLoad(request({ id: pot.product.id }), RESPONSE);
    const page = new ProductEditor({ data, links: MERCHANT_LINKS }).toHtml();

    equal(data.title, title);
    equal(data.detail?.variants.length, 4);
    assert(page.includes(`>${title}</h1>`), "the heading is not the product's title");
    assert(page.includes("href='/t-admin/list'"), "the page does not link back to the list");
    assert(page.includes(`href='/t-shop/p/${pot.product.handle}'`), "no link to the store");
    assert(page.includes(`src='/t-img/${photo.id}/${photo.version}'`), "the photo's address is the app's");
    equal(strayAddresses(page), []);
    assert(page.includes(`value='${sku}'`), "the SKU is not in an input");
    assert(page.includes("value='123.50'"), "the price is not in dollars");
    assert(page.includes("value='150.00'"), "the compare-at price is not in dollars");
    assert(page.includes("3.5 qt / Moss"), "a variant is not named");
    assert(page.includes("value='#5f7a52'"), "a swatch color is not in an input");
    assert(page.includes("value='Enameled cast iron'"), "a spec is not in an input");
    assert(page.includes("Color: Moss"), "a photo cannot be given an option value");
    assert(page.includes("width='720'"), "the photo has no width");
    assert(page.includes("height='1000'"), "the photo has no height");
    assert(page.includes("loading='lazy'"), "the photo is not lazy");
    assert(page.includes("The oven on a stove"), "the photo has no alt text");
    assert(page.includes("View in store"), "an active product has no link to the store");

    // An app with no store page of a product passes null, and the button is not drawn.
    const bare = new ProductEditor({ data, links: { ...MERCHANT_LINKS, storeProduct: null } }).toHtml();

    assert(bare.includes(`>${title}</h1>`), "the heading is not the product's title");
    assert(!bare.includes("View in store"), "the link to the store is drawn");
    assert(!bare.includes("/t-shop/p/"), "the page links to the store");
    assert(!bare.includes("href=''"), "the page has an empty link");
  });

  test("the editor names the one variant of a product with no options, and hides a draft", () => {
    allowAll();

    const draft = saveProduct({
      title: "Trivet",
      handle: `trivet-${unique()}`,
      priceCents: 2400,
    });

    const data = productEditorLoad(request({ id: draft.id }), RESPONSE);
    const page = new ProductEditor({ data, links: MERCHANT_LINKS }).toHtml();

    equal(data.detail?.variants.length, 1);
    assert(page.includes("Default"), "the variant has no name");
    assert(page.includes("value='24.00'"), "the price is not in dollars");
    assert(page.includes("No photos yet."), "the page says nothing about photos");
    assert(!page.includes("View in store"), "a draft links to the store");
  });

  test("the editor refuses an id no product has", () => {
    allowAll();

    const refused = throws(() => productEditorLoad(request({ id: NO_ID }), RESPONSE));

    assert(refused instanceof NotFoundError, "an unknown id is not a not-found error");
  });

  test("the collections page lists a collection and the products it can hold", () => {
    allowAll();

    const first = makeProduct(`Whisk ${unique()}`);
    const second = makeProduct(`Spatula ${unique()}`);
    const handle = `utensils-${unique()}`;
    const collection = saveCollection({ title: "Utensils", handle });

    setCollectionProducts(collection.id, [second.id, first.id]);

    // The newest collection is on the last page, and a page past the last
    // one is the last page.
    const data = collectionsLoad(request({}, { page: "100000" }), RESPONSE);
    const page = new Collections({ data, links: MERCHANT_LINKS }).toHtml();
    const listed = data.state.collections.find((each) => each.id === collection.id);

    equal(data.title, "Collections");
    equal(listed?.productCount, 2);
    equal(data.state.members[collection.id].join(","), `${second.id},${first.id}`);
    assert(data.products.some((each) => each.id === first.id), "a product is not offered");
    assert(page.includes(">Collections</h1>"), "the page has its heading");
    assert(page.includes(handle), "the collection's handle is not shown");
    assert(page.includes("href='/t-admin/list'"), "the page does not link to the products");
    assert(page.includes(`href='/t-shop/c/${handle}'`), "the collection links to its page in the store");
    assert(page.includes(`>/t-shop/c/${handle}<`) || page.includes(`/t-shop/c/${handle}\n`), "the address is shown");
    equal(strayAddresses(page), []);
    assert(page.includes("Save collection"), "the form is not on the page");
    assert(page.includes(first.title), "a product cannot be added");
    assert(count(page, "Add a collection") > 0, "the form does not say what it does");

    // An app with no store page of a collection passes null: the handle is text with no link.
    const bare = new Collections({ data, links: { ...MERCHANT_LINKS, storeCollection: null } }).toHtml();

    assert(bare.includes(handle), "the collection's handle is not shown");
    assert(!bare.includes("/t-shop/c/"), "the page links to the store");
    assert(!bare.includes("href=''"), "the page has an empty link");
    equal(strayAddresses(bare), []);
  });

  test("the collections page offers a draft product and says it is a draft", () => {
    allowAll();

    const title = `Colander ${unique()}`;

    saveProduct({ title, handle: `colander-${unique()}`, priceCents: 3200 });

    const data = collectionsLoad(request({}), RESPONSE);
    const page = new Collections({ data, links: MERCHANT_LINKS }).toHtml();
    const offered = data.products.find((each) => each.title === title);

    equal(offered?.status, ProductStatus.Draft);
    assert(page.includes(`${title} (Draft)`), "the draft is not marked");
  });
});
