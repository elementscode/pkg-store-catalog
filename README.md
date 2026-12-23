# @elements/store-catalog

The products a store sells. The package adds products with options, variants,
specs, photos and collections, a search over them, the store's collection,
product and search pages, the merchant's pages that edit them, and a route
that serves the photos.

It imports only `@elements/app` and `@elements/ui`. It reads stock through the
`availability` hook and announces a pressed add button with the event
`store-catalog:add`, so an app connects it to an inventory and a cart package.

## Integration

Each example below is copied from the store scaffold, which builds with
this package. Names that start with `#app/` are that scaffold's own files.

### Install

```bash Terminal
elements install @elements/store-catalog
```

The build applies the package's migration, which creates the `storeCatalog`
schema.

### Config Keys

```jsoc config.jsoc
storeCatalog: {
  currency: "USD",
  lowStockAt: 5,
},
```

No key is a secret and each has a default, listed under Configuration, so the
same block serves development and production. No key holds a path: the app's
`index.ts` routes each page, and each wrapper page gives the package's
template its links.

### Setup

```ts setup/packages.ts
import config from "#config";
import * as storeCatalog from "@elements/store-catalog";
import * as storeInventory from "@elements/store-inventory";
import { authorizeCatalog } from "#app/shared/store-guard";

// The catalog shows what can be bought, and asks inventory how many.
storeCatalog.configure(config.storeCatalog, {
  authorize: authorizeCatalog,
  availability: (variantIds) => storeInventory.available(variantIds),
});
```

The `authorize` hook returns `true` to allow an action. The store scaffold keeps
one row of roles for each action, so a new action is a type error until it
has a row:

```ts app/shared/store-guard.ts
import * as auth from "@elements/auth";
import { StoreCatalogAction } from "@elements/store-catalog/models";
import { STAFF } from "./access";

const ANYONE = "anyone";
const SIGNED_IN = "signed in";

type Rule = string[] | typeof ANYONE | typeof SIGNED_IN;

const CATALOG: Record<StoreCatalogAction, Rule> = {
  [StoreCatalogAction.Shop]: ANYONE,
  [StoreCatalogAction.Read]: STAFF,
  [StoreCatalogAction.ManageProducts]: STAFF,
  [StoreCatalogAction.ManageCollections]: STAFF,
};

/* True when the current session passes a rule. It throws when it does not. */
function passes(rule: Rule): boolean {
  if (rule === ANYONE) {
    return true;
  }

  if (rule === SIGNED_IN) {
    auth.requireUser();

    return true;
  }

  auth.requireRoles(rule);

  return true;
}

/** @server */
export function authorizeCatalog(action: StoreCatalogAction): boolean {
  return passes(CATALOG[action]);
}
```

`STAFF` is `["staff"]`, exported from the app's `app/shared/access.ts`.
`auth.requireUser` and `auth.requireRoles` are functions of `@elements/auth`.
They throw `AuthError` when nobody is signed in and `ForbiddenError` when a
role is missing.

### Routes

The app's `index.ts` decides every path. The store scaffold routes the
store's pages at the root of the site and the merchant's pages under `/b`,
and mounts the photo router at `/photos/*`. The router's one route is
relative, `/:id`, so a photo is at `/photos/<photo id>`.

```ts index.ts
import { router as catalogRouter } from "@elements/store-catalog/router";
import collection from "#app/pages/shop/collection";
import product from "#app/pages/shop/product";
import search from "#app/pages/shop/search";
import products from "#app/pages/b/products";
import productEditor from "#app/pages/b/product-editor";
import collections from "#app/pages/b/collections";

app.route("/collections/:handle", collection);
app.route("/products/:handle", product);
app.route("/search", search);
app.route("/photos/*", catalogRouter);
app.route("/b/products", products);
app.route("/b/products/:id", productEditor);
app.route("/b/collections", collections);
```

`/b/products/new` opens the editor for a new product through the
`/b/products/:id` route.

The app writes each address once, in a file of its own that a template can
import, with the same paths as the routes above:

```ts app/shared/links.ts
/** The address of a photo, at the route the catalog's router is mounted at. */
export function photo(id: string, version: string): string {
  return `/photos/${id}?v=${version}`;
}

/** The store's page of a product. */
export function product(handle: string): string {
  return `/products/${handle}`;
}

/** The store's page of a collection. */
export function collection(handle: string): string {
  return `/collections/${handle}`;
}

/** The merchant's editor of a product. */
export function editProduct(id: string): string {
  return `/b/products/${id}`;
}
```

The route reads the photo's id alone. `version` is the first 12 characters
of the hash of the photo's bytes, so a changed photo has a new address and a
browser keeps each address for a year.

Each route is a wrapper page of two files. The wrapper calls the package's
`load`, puts the package's template in the app's layout and gives the
template its `links`:

```ts app/pages/b/products/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/store-catalog/pages/products";
import { shellFor } from "#app/shared/shell";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    shell: shellFor(req),
    // The heading is the page's name in the sidebar.
    data: { ...load(req, res), title: "Products" },
  });
}
```

```ehtml app/pages/b/products/template.ehtml
import "./style.css";
import favicon from "#app/shared/assets/favicons/favicon.svg";
import type { ProductsData } from "@elements/store-catalog/pages/products";
import { Products } from "@elements/store-catalog/pages/products/template";
import { editProduct, photo } from "#app/shared/links";
import { Shell } from "#app/shared/site";
import { SiteLayout } from "#app/shared/templates/site-layout";

<html lang="en" class="page-b-products" (
  shell: Shell = { sidebarOpen: true, userName: "", owner: false },
  data: ProductsData,
)>
  <head>
    <title>{data.title} | Store</title>
    <link rel="icon" type="image/svg+xml" href={favicon} />
  </head>
  <body>
    <SiteLayout {shell} active="products">
      <Products
        {data}
        links={{
          product: editProduct,
          newProduct: "/b/products/new",
          collections: "/b/collections",
          photo,
        }}
      />
    </SiteLayout>
  </body>
</html>
```

`links` is required, so a wrapper that leaves a link out does not compile.
The other five wrappers have the same two files with the folder, tag, data
type and links type of their row in the Pages table.

### Menu

The menu is the `AREAS` list of the app's
`app/shared/templates/site-layout/index.ehtml`. The catalog's two entries:

```ts app/shared/templates/site-layout/index.ehtml
{ page: "products", label: "Products", href: "/b/products", icon: "square" },
{ page: "collections", label: "Collections", href: "/b/collections", icon: "folder" },
```

The product editor has no entry: the products page links to it. The store's
pages have no sidebar entry either. The header of the store scaffold's public
layout links to each collection (`/collections/cast-iron`) and to `/search`
with the `search` icon.

### Hooks

**`@elements/store-inventory`, through the `availability` hook.** The call
above passes `storeInventory.available`, so a product page shows a sold out
variant as sold out. With no hook every variant is in stock.

**`@elements/store-cart`, through the add button's event.** The product
page's add button dispatches `store-catalog:add`. The store scaffold's product
wrapper hears the event and sends its detail on to the cart, whose drawer
adds the line:

```ehtml app/pages/shop/product/template.ehtml
import "./style.css";
import favicon from "#app/shared/assets/favicons/favicon.svg";
import type { AddDetail } from "@elements/store-catalog/models";
import type { ProductData } from "@elements/store-catalog/pages/product";
import { Product } from "@elements/store-catalog/pages/product/template";
import { EMPTY_FRAME, StoreFrame } from "#app/shared/frame";
import { collection, photo, product } from "#app/shared/links";
import { PublicLayout } from "#app/shared/templates/public-layout";

function onAdd(event: CustomEvent<AddDetail>): void {
  window.dispatchEvent(new CustomEvent("store-cart:add", { detail: event.detail }));
}

<html lang="en" class="page-shop-product" (
  frame: StoreFrame = EMPTY_FRAME,
  data: ProductData,
)>
  <head>
    <title>{data.title} | Store</title>
    <link rel="icon" type="image/svg+xml" href={favicon} />
  </head>
  <body>
    <PublicLayout {frame}>
      <div class="page-shell shop-page" onstore-catalog:add={onAdd}>
        <Product {data} links={{ product, collection, photo }} />
      </div>
    </PublicLayout>
  </body>
</html>
```

`StoreFrame` holds the signed-in person and their cart, and `PublicLayout`
is the store's header and footer with the cart drawer. Both are the app's
own, and the README of `@elements/store-cart` shows them.

**Other packages read the catalog through three functions.** An app's hooks
call `variantsById(variantIds)` for the title, price and photo of a cart
line or an inventory row (the hook builds the photo's address from
`photoId` and `photoVersion` with the app's `photo` function, and the
product's address from `handle`), `findVariantIds(query)` for the inventory page's
search, and `allVariants()` for the product of each line in the store
metrics. The READMEs of `@elements/store-inventory`, `@elements/store-cart`
and `@elements/metrics-store` show each hook.

## Tables

All tables are in the Postgres schema `storeCatalog`. Money is an integer
count of cents in `bigint`.

| Table | Columns |
|---|---|
| `products` | `title`, `handle` (unique), `description`, `vendor`, `productType`, `status`, `publishedAt`, `search` |
| `options` | `productId`, `name`, `position` (0 to 2, unique per product, so a product has at most three) |
| `optionValues` | `optionId`, `value`, `swatch` (a color such as `#5f7a52`, or null), `position` |
| `variants` | `productId`, `sku` (unique), `priceCents`, `compareAtCents` (null, or above the price), `weightGrams`, `position` |
| `variantOptionValues` | `variantId`, `optionValueId` |
| `specs` | `productId`, `name`, `value`, `position` |
| `collections` | `handle` (unique), `title`, `description`, `position` |
| `collectionProducts` | `collectionId`, `productId`, `position` |
| `photos` | `productId`, `variantId` (null), `optionValueId` (null), `contentType`, `width`, `height`, `alt`, `position` |
| `photoData` | `photoId`, `data`, and `byteSize` and `hash`, which Postgres computes from `data` |

The database enforces these rules:

- A trigger on `variantOptionValues` refuses an option value of another
  product, and a second value of the same option for one variant.
- A trigger on `photos` refuses a variant or an option value of another
  product.
- An active product has a `publishedAt`.
- Triggers keep `products.search`, a `tsvector` with a GIN index, from the
  product's title, description, vendor and type, every SKU of its variants
  and every one of its specs.

A photo's bytes are in `photoData`, so a query that lists photos reads no
bytes. `hash` is the SHA-256 of the bytes.

## Enums

| Postgres type | TypeScript enum | Values |
|---|---|---|
| `storeCatalog.productStatus` | `ProductStatus` | `draft`, `active`, `archived` |
| `storeCatalog.photoType` | `PhotoType` | `image/svg+xml`, `image/png`, `image/jpeg`, `image/webp`, `image/gif` |

`CardSort` (`featured`, `newest`, `priceAsc`, `priceDesc`) and `ValueStock`
(`inStock`, `low`, `soldOut`) are TypeScript enums with no column.

## Configuration

`configure(opts?: StoreCatalogOptions, hooks?: StoreCatalogHooks): void` is
called in the app's `setup/packages.ts`. "Integration" above shows the
call.

Options, each a plain value:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `currency` | `string` | `"USD"` | The currency every price is written in. |
| `lowStockAt` | `number` | `5` | A variant with this many or fewer left is shown as low in stock. |

## Hooks

| Hook | Type | Meaning |
|---|---|---|
| `authorize` | `(action: StoreCatalogAction) => boolean \| Promise<boolean>` | Allows an action only by returning `true`. With no hook, with any other return value and with a throw, the action is refused with `ForbiddenError`. A hook may throw `AuthError` to send a signed-out person to sign in. |
| `availability` | `(variantIds: string[]) => Record<string, number> \| Promise<Record<string, number>>` | How many of each variant can be bought now. A variant the answer leaves out is in stock. With no hook every variant is in stock. |

The package awaits both hooks, so a hook may be `async` and query the
database. A page or an rpc writes `authorize(StoreCatalogAction.Read)`. That
function has the `@redirect to=authorizeAsync` build tag, so the build calls
`authorizeAsync`, which awaits the hook and throws `ForbiddenError` unless
the answer is exactly `true`. The `availability` hook is awaited the same
way, in `availabilityOfAsync`.

## Permissions

Every page's `load`, every `@rpc` function and the photo route call
`authorize` first with one member of `StoreCatalogAction`.

| Action | Guards |
|---|---|
| `Shop` | The `collection`, `product` and `search` pages, the photo route and the rpc `shopCards`. An app that lets signed-out visitors shop returns `true` for it. |
| `Read` | The `products` page. |
| `ManageProducts` | The `product-editor` page and the rpcs `editProduct`, `editOptions`, `editVariants`, `editSpecs`, `uploadPhotos`, `orderPhotos`, `editPhoto`, `deletePhoto`. |
| `ManageCollections` | The `collections` page and the rpcs `editCollection` and `deleteCollection`. |

The rpc `editOptions(productId, options, pending = [], discard = false):
OptionsSave` saves a product's options together with the variant edits a
person typed and has not saved, in one transaction, so a save of the options
never replaces a typed price. `pending` holds only the edited variants. When
the options would remove a variant that has a pending edit, nothing is
written and the answer is `{ detail: null, lost: [titles] }`. The editor then
names those variants and asks. A second call with `discard` set to `true`
writes the options and drops those edits.

The server functions below call no hook. They carry the `@server` build tag,
so browser code cannot call them, and an app or a seed program calls them
directly.

## Exports

Imported from `@elements/store-catalog`.

| Function | What it does |
|---|---|
| `saveProduct(input: ProductInput): Product` | Adds a product, or with `id` changes one. A new product gets one variant at `priceCents`. `at` dates a product a seed writes. |
| `findProduct(id): Product`, `findProductByHandle(handle): Product` | One product, or `NotFoundError`. |
| `listProducts(filter?: ProductFilter): ProductRow[]` | One page of the merchant's list, newest first, by `status` and `query`. `limit` is 50 when left out. |
| `countProducts(filter?: ProductFilter): number` | How many products the filter matches on every page together. |
| `setProductStatus(id, status, at?): Product` | Sets the status. A product that becomes active for the first time is published at `at`. |
| `productDetail(productId): ProductDetail` | A product with its options, variants, specs and photos. |
| `setOptions(productId, options: OptionInput[]): Variant[]` | Writes the options and values and makes one variant for each combination that has none. Returns every variant of the product. |
| `saveOptionsAndVariants(productId, options, pending?: VariantInput[], discard = false): OptionsSave` | Writes the options and the pending variant edits, all or none. Writes nothing and names the variants in `lost` when the options would remove a variant that has a pending edit, unless `discard` is true. |
| `saveVariant(input: VariantInput): Variant` | Sets a variant's SKU, price, compare-at price and weight. |
| `listOptions(productId)`, `listVariants(productId)`, `findVariant(id)`, `listSpecs(productId)` | Reads of one product's parts. |
| `setSpecs(productId, specs: SpecInput[]): Spec[]` | Replaces a product's specs, in the order given. |
| `saveCollection(input: CollectionInput): Collection` | Adds a collection, or with `id` changes one. |
| `setCollectionProducts(collectionId, productIds): void` | Makes the collection's products the ones given, in their order. |
| `listCollections(): Collection[]`, `findCollection(id)`, `findCollectionByHandle(handle)`, `firstCollectionOf(productId)`, `collectionProductIds(collectionId)`, `collectionsPage(page, pageSize): CollectionsState`, `removeCollection(id)` | Reads and the removal of a collection. `collectionsPage` is one page of collections with `members`, `total`, `page` and `pageSize`. `removeCollection` deletes the collection and its list of products, keeps the products, and throws for an id no collection has. |
| `addPhoto(input: PhotoInput): Photo` | Stores a file as uploaded. A `Photo` has no address: it has `id` and `version`, which the app's `photo` link takes. Reads `width` and `height` from the file's header when they are not given. Refuses a file whose bytes are not the stated content type. |
| `reorderPhotos(productId, photoIds): Photo[]`, `setPhotoAlt(photoId, alt): Photo`, `setPhotoOptionValue(photoId, optionValueId \| null): Photo`, `removePhoto(photoId): void` | Changes to a product's photos. |
| `listPhotos(productId): Photo[]`, `findPhoto(photoId): Photo` | Photos without bytes. |
| `photoBytes(photoId): PhotoBytes` | `{ contentType, data, hash }` of one photo. |
| `productCards(filter?: CardFilter): CardPage` | The cards of active products, with `total` and `facets`. |
| `relatedCards(productId, limit = 4): ProductCard[]` | Other active products of the product's first collection. |
| `variantsById(variantIds): VariantSummary[]` | Each variant with its product title, `handle`, variant title, SKU, price, weight, a photo (`photoId`, `photoVersion`, `photoWidth`, `photoHeight`, `photoAlt`, each null with no photo) and `active`. |
| `allVariants(): VariantSummary[]` | Every variant of every product. |
| `findVariantIds(query: string, limit = 200): string[]` | The ids of the variants whose product title, SKU or option values hold every word of the query, in any case, for products in any status. In the order of product title, then the variant's place. At most `limit` ids, and never more than 1000. An empty query finds none. |
| `filterFromQuery(query): CardFilter`, `filterToQuery(filter): string` | Read a filter from a page address and write it back. |
| `imageSize(type, data)`, `sniffPhotoType(data)` | The size and kind of a picture file, read from its header. |

`setOptions` matches options and values by name. A value that is removed
deletes its variants. A new option gives each existing variant its first
value. Removing an option keeps one variant for each remaining combination.
A name changed at the same position renames the row and keeps its variants.

`productCards` matches a product when one of its variants has a chosen value
of every option in `optionValues` and a price from `minPriceCents` to
`maxPriceCents`. The facets count the products of the collection, search or
`productIds` before those two filters.

A facet is offered only when its values read as one list for the products
shown. `coherentFacets` in `src/facets.ts` decides:

- A facet has the name of its option. An option with color swatches is a
  facet under its own name, with the value most products come in first, so
  `Color`, `Glaze` and `Material` are three facets.
  `optionValues: { Color: ["Moss"] }` matches a variant with that value of
  an option named `Color`.
- Any other option is a facet only when two or more products have an option
  without swatches, every one of them has this one, and its values are on
  one scale: numbers of
  one unit (`3.5 qt`, `5.5 qt`), letter sizes (`S`, `M`, `XL`), or words.
  Quarts and inches in one option, or `S` and `10 in`, make no facet.
- Values are in the order of their scale: by amount, `S` before `M` before
  `L`, and words in the merchant's order.
- A facet with one value is left out.

`@elements/store-catalog/models` exports the types, the enums and the browser
functions `formatMoney`, `priceRange`, `slugify`, `versionOf` and
`statusName`. It also exports the two link types the templates share:

```ts
type PhotoLink = (id: string, version: string) => string;

interface CardLinks {
  product: (handle: string) => string;
  photo: PhotoLink;
}
```

## Photos

`@elements/store-catalog/router` exports `router`, which has one route,
`GET /:id`. The route is relative, so the app mounts the router at the path
it wants, as "Integration" shows, and writes the same path in the `photo`
link it gives each page and template. The
route sends the stored bytes with `Content-Type`, `Content-Length`,
`Cache-Control: public, max-age=31536000, immutable` and an `ETag` made from
the hash. It answers `304` to a matching `If-None-Match` without reading the
bytes. An SVG is sent with a `Content-Security-Policy` that stops a script in
the file from running. The package resizes no image.

## Pages

Each page is a `load` function and a template with two attributes: `data`,
which is what `load` returns, and `links`, which the app's wrapper page
writes. Both are required. The Route column is where the store scaffold
routes the page. An app routes each page where it wants, with the same
params.

| Folder | Tag | Data type | Links type | Route | `load` reads |
|---|---|---|---|---|---|
| `collection` | `<Collection>` | `CollectionData` | `CollectionLinks` | `/collections/:handle` | `params.handle`; query `sort`, `min`, `max`, `opt.<Name>=a,b` |
| `product` | `<Product>` | `ProductData` | `ProductLinks` | `/products/:handle` | `params.handle`; query `variant` |
| `search` | `<Search>` | `SearchData` | `SearchLinks` | `/search` | query `q`, `sort`, `min`, `max`, `opt.<Name>=a,b` |
| `products` | `<Products>` | `ProductsData` | `ProductsLinks` | `/b/products` | query `q`, `status`, `page` |
| `product-editor` | `<ProductEditor>` | `ProductEditorData` | `ProductEditorLinks` | `/b/products/:id`, where `:id` is a product id or `new` | `params.id` |
| `collections` | `<Collections>` | `CollectionsData` | `CollectionsLinks` | `/b/collections` | query `page` |

The page's `index.ts` exports its links type and its data type:

| Links type | Members |
|---|---|
| `CollectionLinks` | `product: (handle: string) => string`, `photo: PhotoLink` |
| `ProductLinks` | `product: (handle: string) => string`, `collection: (handle: string) => string`, `photo: PhotoLink` |
| `SearchLinks` | `product: (handle: string) => string`, `collection: (handle: string) => string`, `photo: PhotoLink` |
| `ProductsLinks` | `product: (id: string) => string` (the editor of a product), `newProduct: string`, `collections: string`, `photo: PhotoLink` |
| `ProductEditorLinks` | `products: string`, `product: (id: string) => string` (the editor of a product), `storeProduct: (handle: string) => string`, `photo: PhotoLink` |
| `CollectionsLinks` | `products: string`, `storeCollection: (handle: string) => string` |

A page writes no other address. A filter, a sort, a search and the number of
a page are a query string on the address the page is at (`?q=pot&page=2`),
which the browser resolves, so none of them needs a link. The search form
has no `action` and loads the page it is on with `?q=`. Saving a new product
in the editor returns the product, and the template then opens
`links.product` of its id.

The menu entries and a wrapper page are under "Integration".

`min` and `max` are prices in units of the currency with no cents, such as `min=20`. The
products page reads one page of 25 products and their count, and its search,
status and page are in the address. An app that routes the collections page
under the products page's path, such as `/b/products/collections`, routes it
before `/b/products/:id`.

The product page writes the picked variant's id to the address
(`?variant=`) each time a shopper picks an option value, replacing the
entry in the browser's history, and starts on the variant the address names
(`ProductData.variantId`). A reload or a shared link opens on that variant.

The search page with no products to show, before a search and when nothing
matches, links to up to eight collections that hold a product
(`SearchData.collections`).

The collections page lists 50 collections a page, in the merchant's order,
with the page in the address (`?page=`), and offers up to 2000 products to
add to one. A save and a delete answer with the page being shown, as it is
after the change. Deleting a collection
asks first in a dialog that names it and says how many products it holds.

In the product editor each section has its own save, and a save of one
section keeps what is typed in the others. "Save options" also saves the
edited rows of the variants grid. Deleting a photo asks first.

## Events

The add button of `<Product>` dispatches a `CustomEvent` named
`store-catalog:add` from the button. The event bubbles, so an app listens on
any element around the template, or on `document`. The name is also the
constant `ADD_EVENT` of `@elements/store-catalog/models`. The event's
`detail` is an `AddDetail`:

```ts
interface AddDetail {
  variantId: string;
  quantity: number;
  waitUntil(promise: Promise<unknown>): void;
}
```

A listener that adds the variant to a cart passes its promise to
`waitUntil`, in the same turn as the event. The button reads "Adding" and
keeps its size until every promise passed has settled. When all of them
succeed, the page writes "Added 2 of Enamel Pot, 5.5 qt / Moss to your bag."
under the button. When one rejects, the page writes that error's message
there, or "This could not be added to your bag. Try again." for an error with
no message. When no listener calls `waitUntil`, the button returns to "Add to
bag" at once and the page writes nothing.

## Templates

Imported from `@elements/store-catalog/templates/<name>`.

| Name | Tag | Attributes |
|---|---|---|
| `product-card` | `<ProductCard>` | `card: ProductCard`, `href: string`, `photo: PhotoLink`, `currency = "USD"`, `eager = false` |
| `product-grid` | `<ProductGrid>` | `cards: ProductCard[]`, `links: CardLinks`, `currency = "USD"`, `columns: 3 \| 4 = 4` |
| `price` | `<Price>` | `cents: number`, `compareAtCents: number \| null = null`, `currency = "USD"`, `from = false`, `class = ""` |
| `gallery` | `<Gallery>` | `photos: CardPhoto[]` (a `Photo` is accepted), `photo: PhotoLink` |
| `option-picker` | `<OptionPicker>` | `options: ProductOption[]`, `selected: Record<optionId, valueId>` (the template writes to it), `states: Record<valueId, ValueStock> = {}` |
| `specs-table` | `<SpecsTable>` | `specs: Spec[]`, `label = "Specifications"` |
| `card-browser` | `<CardBrowser>` | `filter: CardFilter`, `page: CardPage`, `links: CardLinks`, `currency = "USD"`, `pageSize = 24` |

`href`, `photo` and `links` are required and have no default: the app gives
them where it uses the template. A home page that shows a grid writes
`<ProductGrid {cards} links={{ product, photo }} />` with the two functions
of its `app/shared/links.ts`.

A photo is drawn in a 4 by 5 box with `object-fit: cover`, with its `width`
and `height` attributes, and with `loading="lazy"` except in the first row of
a grid and the large photo of a gallery. `<CardBrowser>` is the grid with the
filter panel and the sort select that the collection and search pages use. A
facet with more than eight values lists the first eight and every ticked
one, with a "Show all" button for the rest. A change of filter calls the rpc
`shopCards` and writes the filter to the query string of the address the
page is at, with `history.replaceState`. The grid stays fully drawn while the
request runs. A card is known by its `id`, so a card in both the old and the
new list keeps its elements, and a grid decides which photos load at once
from the cards it is first drawn with, so no photo already in the page is
loaded again.
