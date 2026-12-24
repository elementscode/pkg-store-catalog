# @elements/store-catalog

The products a store sells: products with options, variants, specs, photos
and collections, a search over them, the store's product, collection and
search pages, the merchant's pages that edit them, and a route that serves
the photos.

The package needs no other package. With `@elements/store-inventory` a
product page shows what is sold out, and with `@elements/store-cart` its add
button fills a cart. Both connections are under Hooks below.

## Integration

### Install

```bash Terminal
elements install @elements/store-catalog
```

### Config Keys

No key has to be set. Each key has a working default, listed under
Configuration.

### Setup

```ts setup/packages.ts
import * as storeCatalog from "@elements/store-catalog";

storeCatalog.configure({}, {
  authorize: () => true,
});
```

`authorize` returns `true` to allow an action, and `() => true` allows every
visitor. An app with sign-in keeps `StoreCatalogAction.Shop` open to
signed-out shoppers and checks the merchant's actions:
`(action) => action === StoreCatalogAction.Shop || session.isLoggedIn()`,
with `session` of `@elements/app`.

### Routes

These two pages work by themselves, with the photo router: the merchant's
`products` list and the `product-editor`.

```ts index.ts
import { router as catalogRouter } from "@elements/store-catalog/router";
import products from "#app/pages/products";
import productEditor from "#app/pages/product-editor";

app.route("/photos/*", catalogRouter);
app.route("/b/products", products);
app.route("/b/products/:id", productEditor);
```

`/b/products/new` opens the editor for a new product. Each page is a wrapper
of two files:

```ts app/pages/products/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/store-catalog/pages/products";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/products/template.ehtml
import "#app/shared/styles/page.css";
import type { ProductsData } from "@elements/store-catalog/pages/products";
import { Products } from "@elements/store-catalog/pages/products/template";

<html lang="en" (data: ProductsData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Products
      {data}
      links={{
        product: (id) => `/b/products/${id}`,
        newProduct: "/b/products/new",
        collections: null,
        photo: (id, version) => `/photos/${id}?v=${version}`,
      }}
    />
  </body>
</html>
```

```ts app/pages/product-editor/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/store-catalog/pages/product-editor";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/product-editor/template.ehtml
import "#app/shared/styles/page.css";
import type { ProductEditorData } from "@elements/store-catalog/pages/product-editor";
import { ProductEditor } from "@elements/store-catalog/pages/product-editor/template";

<html lang="en" (data: ProductEditorData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <ProductEditor
      {data}
      links={{
        products: "/b/products",
        product: (id) => `/b/products/${id}`,
        storeProduct: null,
        photo: (id, version) => `/photos/${id}?v=${version}`,
      }}
    />
  </body>
</html>
```

The other four pages have the same two files, and `product`, `collections`
and `collection` each replace a `null` above. A new product is a draft, and
the store's `product` page shows it once its status in the editor is Active.

| Page | Route line | `links` | Replaces |
|---|---|---|---|
| `product` | `app.route("/products/:handle", product);` | `product`, `collection`, `photo` | `storeProduct: null` of `product-editor` |
| `collections` | `app.route("/b/collections", collections);` | `products`, `storeCollection` | `collections: null` of `products` |
| `collection` | `app.route("/collections/:handle", collection);` | `product`, `photo` | `collection: null` of `product` and `search`, `storeCollection: null` of `collections` |
| `search` | `app.route("/search", search);` | `product`, `collection`, `photo` | no `null` |

### Menu

| Path | Label | Icon |
|---|---|---|
| `/b/products` | Products | `square` |

The products page links to the editor of each product.

### Hooks

**`@elements/store-inventory`, through `availability`.** Add this hook to
the hooks of `storeCatalog.configure`, with
`import * as storeInventory from "@elements/store-inventory";`, and a
product page shows a sold out variant as sold out:

```ts setup/packages.ts
  availability: (variantIds) => storeInventory.available(variantIds),
```

With no inventory package, leave the hook out: every variant is in stock.
With the hook, a new variant is sold out until the app receives stock for
it, and the README of `@elements/store-inventory` has a program that
receives stock.

**`@elements/store-cart`, through the add button's event.** The product
page's add button dispatches `store-catalog:add`, described under Events.
The README of `@elements/store-cart` has the `product` wrapper that sends
the event to the cart's drawer. With no cart package no code listens for the
event, and the button adds nothing.

**Other packages read the catalog through three functions.** An app's hooks
call `variantsById(variantIds)` for the title, price and photo of a cart
line or an inventory row, `findVariantIds(query)` for the inventory page's
search, and `allVariants()` for every variant.

`elements scaffold show store` describes the store scaffold, which uses this
package in `setup/packages.ts` and `app/pages/b/products`.

## Exports

Server functions of `@elements/store-catalog`. Every id is a UUID.

| Function | What it does |
|---|---|
| `saveProduct(input: ProductInput): Product` | Adds a product, or with `id` changes one. A new product gets one variant at `priceCents`. It is a draft, which no store page and no card shows, unless `status` says active. |
| `findProduct(id): Product`, `findProductByHandle(handle): Product` | One product in any status, or `NotFoundError`. The caller checks `status` before it shows a shopper the product. |
| `listProducts(filter?: ProductFilter): ProductRow[]` | One page of the merchant's list, newest first, by `status` and `query`. `limit` is 50 when left out. A `ProductRow` is a `Product` with `variantCount`, `priceFromCents`, `priceToCents` and `photo: CardPhoto \| null`. |
| `countProducts(filter?: ProductFilter): number` | How many products the filter matches on every page together. |
| `setProductStatus(id, status, at?): Product` | Sets the status. A product that becomes active for the first time is published at `at`. No function deletes a product: `ProductStatus.Archived` takes it out of the store. |
| `productDetail(productId): ProductDetail` | `{ product, options, variants, specs, photos }` of one product. |
| `setOptions(productId, options: OptionInput[]): Variant[]` | Writes the options and values and makes one variant for each combination that has none. Returns every variant of the product. |
| `saveOptionsAndVariants(productId, options, pending?: VariantInput[], discard = false): OptionsSave` | Writes the options and the pending variant edits, all or none, and returns `{ detail: ProductDetail \| null, lost: string[] }`. Writes nothing and names the variants in `lost` when the options would remove a variant that has a pending edit, unless `discard` is true. |
| `saveVariant(input: VariantInput): Variant` | Sets a variant's SKU, price, compare-at price and weight. |
| `listOptions(productId)`, `listVariants(productId)`, `findVariant(id)`, `listSpecs(productId)` | The options, variants and specs of one product, and one variant. |
| `setSpecs(productId, specs: SpecInput[]): Spec[]` | Replaces a product's specs, in the order given. |
| `saveCollection(input: CollectionInput): Collection` | Adds a collection, or with `id` changes one. |
| `setCollectionProducts(collectionId, productIds): void` | Makes the collection's products the ones given, in their order. |
| `listCollections()`, `findCollection(id)`, `findCollectionByHandle(handle)`, `firstCollectionOf(productId)`, `collectionProductIds(collectionId)`, `collectionsPage(page, pageSize)` | `listCollections` returns every collection. `findCollection`, `findCollectionByHandle` and `firstCollectionOf` return one collection: by id, by `handle`, and the first collection a product is in. `collectionProductIds` returns the ids of a collection's products. `collectionsPage` returns `{ collections, members, total, page, pageSize }`. |
| `removeCollection(id): void` | Deletes the collection and its list of products, and keeps the products. |
| `addPhoto(input: PhotoInput): Photo` | Stores a file as uploaded: it resizes nothing and sets no limit on the file's size. Reads `width` and `height` from the file's header when they are not given. Refuses a file whose bytes are not the stated content type. |
| `reorderPhotos(productId, photoIds)`, `setPhotoAlt(photoId, alt)`, `setPhotoOptionValue(photoId, optionValueId \| null)`, `removePhoto(photoId)` | Changes to a product's photos. |
| `listPhotos(productId): Photo[]`, `findPhoto(photoId): Photo` | Photos without bytes. |
| `photoBytes(photoId): PhotoBytes` | `{ contentType, data, hash }` of one photo. |
| `productCards(filter?: CardFilter): CardPage` | `{ cards, total, facets }`: the cards of active products, how many match, and the filters to offer. A `ProductCard` has `id`, `handle`, `title`, `vendor`, `priceFromCents`, `priceToCents`, `compareAtFromCents`, `photos: CardPhoto[]` and `swatches`. |
| `relatedCards(productId, limit = 4): ProductCard[]` | Other active products of the product's first collection. |
| `variantsById(variantIds): VariantSummary[]` | Each variant with `variantId`, `productId`, `productTitle`, `handle`, `variantTitle`, `sku`, `priceCents`, `compareAtCents`, `weightGrams`, `active`, and its photo as `photoId`, `photoVersion`, `photoWidth`, `photoHeight` and `photoAlt`, each null with no photo. It returns variants of products in any status, so a cart checks `active`, and it leaves out an id that is no variant. |
| `allVariants(): VariantSummary[]` | Every variant of every product, in any status. |
| `findVariantIds(query: string, limit = 200): string[]` | The ids of the variants whose product title, SKU or option values hold every word of the query, for products in any status. At most `limit` ids, and never more than 1000. An empty query finds none. |
| `filterFromQuery(query): CardFilter`, `filterToQuery(filter): string` | Read a filter from a page's query string and write it back. |
| `imageSize(type, data)`, `sniffPhotoType(data)` | The size and kind of a picture file, read from its header. |

Each field of an input is optional unless the table says it is required.
A field left out of a change keeps its value.

| Input | Fields |
|---|---|
| `ProductInput` | `id`, `title`, `handle` (made from the title of a new product), `description`, `vendor`, `productType`, `status: ProductStatus`, `priceCents`, `compareAtCents`, `weightGrams` and `sku` (of a new product's one variant), `at: Date` (when the product was added and, for an active product, published, for a seed that writes past products) |
| `ProductFilter` | `status: ProductStatus`, `query`, `limit`, `offset` |
| `OptionInput` | Required `name: string` and `values: { value: string; swatch?: string \| null }[]`. A swatch is a color such as `#5f7a52`. |
| `VariantInput` | Required `id`. `sku`, `priceCents`, `compareAtCents`, `weightGrams`. |
| `SpecInput` | Required `name: string` and `value: string`. |
| `CollectionInput` | `id`, `handle` (made from the title of a new collection), `title`, `description`, `position` |
| `PhotoInput` | Required `productId`, `contentType: string` and `data: Uint8Array`. `variantId`, `optionValueId`, `alt`, `width`, `height`. |
| `CardFilter` | `collectionHandle`, `query`, `optionValues: Record<string, string[]>` (the chosen values of each option name), `minPriceCents`, `maxPriceCents`, `sort: CardSort`, `limit`, `offset`, `productIds` |

A `Product`, a `Variant`, a `Collection` and a `Photo` have `id` and the
columns of their table under Tables, a `Product` without `search` and with
`createdAt`. A `Variant` also has `title`, its option values such as
"5.5 qt / Moss", and `optionValueIds`. A `Collection` also has
`productCount`. A `Photo` also has `byteSize`, `hash` and `version`, and the
app's `photo` link takes its `id` and `version`. A `Spec` has `id`, `name`,
`value` and `position`.

`setOptions` matches options and values by name. Removing a value deletes
the variants that have it. Adding an option gives every existing variant the
new option's first value. Removing an option keeps one variant for each
remaining combination.

`productCards` matches a product when one of its variants has a chosen value
of every option in `optionValues` and a price from `minPriceCents` to
`maxPriceCents`. An option with color swatches is a facet under its own
name. Any other option is a facet only when two or more of the products
shown have an option without swatches, every one of those products has this
option, and its values are on one scale: numbers of one unit (`3.5 qt`,
`5.5 qt`), letter sizes (`S`, `M`, `XL`), or words. A facet with one value
is left out.

`@elements/store-catalog/models` exports the types, the enums, the browser
functions `formatMoney`, `priceRange`, `slugify`, `versionOf` and
`statusName`, and the link types `PhotoLink` and `CardLinks`.

## Hooks

Each hook may return a promise, and the package waits for it.

| Hook | Type | Meaning |
|---|---|---|
| `authorize` | `(action: StoreCatalogAction) => boolean \| Promise<boolean>` | Returns `true` to allow the action. No hook and any other return value refuse with `ForbiddenError`. An `AuthError` the hook throws is thrown on unchanged. |
| `availability` | `(variantIds: string[]) => Record<string, number> \| Promise<Record<string, number>>` | How many of each variant can be bought now, by variant id. A variant the answer leaves out is in stock. The product page shows a variant with 0 as sold out and turns its add button off. The package refuses no order: the code that takes the order checks the stock. |

## Events

The add button of `<Product>` dispatches a bubbling `CustomEvent` named
`store-catalog:add`, the constant `ADD_EVENT` of
`@elements/store-catalog/models`. An app listens on an element around the
template with `onstore-catalog:add={...}`. The event's `detail` is an
`AddDetail`:

```ts
interface AddDetail {
  variantId: string;
  quantity: number;
  waitUntil(promise: Promise<unknown>): void;
}
```

A listener that adds the variant to a cart passes its promise to
`waitUntil`. The button reads "Adding" until every promise passed has
settled, and then the page writes "Added 2 of Enamel Pot, 5.5 qt / Moss to
your cart." or the message of the error a promise rejected with.

## Pages

`load(req, res)` is imported from `@elements/store-catalog/pages/<folder>`
and the template from `@elements/store-catalog/pages/<folder>/template`.
The template takes `data`, which `load` returns, and `links`.

| Folder | Tag | Data type | Links type | `load` reads |
|---|---|---|---|---|
| `products` | `<Products>` | `ProductsData` | `ProductsLinks` | query `q`, `status`, `page` |
| `product-editor` | `<ProductEditor>` | `ProductEditorData` | `ProductEditorLinks` | `params.id`: a product id, or `new` |
| `product` | `<Product>` | `ProductData` | `ProductLinks` | `params.handle`; query `variant` |
| `collections` | `<Collections>` | `CollectionsData` | `CollectionsLinks` | query `page` |
| `collection` | `<Collection>` | `CollectionData` | `CollectionLinks` | `params.handle`; query `sort`, `min`, `max`, `opt.<Name>=a,b` |
| `search` | `<Search>` | `SearchData` | `SearchLinks` | query `q`, `sort`, `min`, `max`, `opt.<Name>=a,b` |

Each member of a links type is required. A member that accepts `null` is a
link to a page the app may not have. With `collections: null` the products
page draws no Collections button, and with `storeProduct: null` the editor
draws no "View in store" button. With `collection: null` the product page
names the collection with no link, and a search with no products lists no
collections. With `storeCollection: null` each row of the collections page
shows the collection's `handle` with no link.

| Links type | Members |
|---|---|
| `ProductsLinks` | `product: (id: string) => string` (the editor of a product), `newProduct: string`, `collections: string \| null`, `photo: PhotoLink` |
| `ProductEditorLinks` | `products: string`, `product: (id: string) => string` (the editor, which a new product opens in once it is saved), `storeProduct: ((handle: string) => string) \| null`, `photo: PhotoLink` |
| `ProductLinks` | `product: (handle: string) => string`, `collection: ((handle: string) => string) \| null`, `photo: PhotoLink` |
| `CollectionsLinks` | `products: string`, `storeCollection: ((handle: string) => string) \| null` |
| `CollectionLinks` | `product: (handle: string) => string`, `photo: PhotoLink` |
| `SearchLinks` | `product: (handle: string) => string`, `collection: ((handle: string) => string) \| null`, `photo: PhotoLink` |

`PhotoLink` is `(id: string, version: string) => string`. A filter, a sort,
a search and the number of a page are a query string on the page's own
address. `min` and `max` are prices in units of the currency, such as
`min=20` or `max=148.50`. An app that routes the collections page under the
products page's path, such as `/b/products/collections`, routes it before
`/b/products/:id`.

The product page writes the picked variant's id to the address
(`?variant=`) and starts on the variant the address names. In the product
editor each section has its own save, and a save of one section keeps what
is typed in the others.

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

`CardLinks` is `{ product: (handle: string) => string; photo: PhotoLink }`,
and a `CardPhoto` is `{ id, width, height, alt, version }`. `<CardBrowser>`
is the grid with the filter panel and the sort select that the collection
and search pages use. A change of filter calls the `@rpc` function
`shopCards` and writes the filter to the query string of the page's address.

## Configuration

`configure(opts?: StoreCatalogOptions, hooks?: StoreCatalogHooks): void`. An
app that sets an option adds a `storeCatalog` section to its `config.jsoc`
and passes `config.storeCatalog` as `opts`.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `currency` | `string` | `"USD"` | The currency every price is written in. The package converts no price. |
| `lowStockAt` | `number` | `5` | A variant with this many or fewer left is shown as low in stock. |

## Photos

`@elements/store-catalog/router` exports `router`, which has one relative
route, `GET /:id`. The app mounts it at the path it wants and writes the
same path in the `photo` link it gives each page. The route sends the stored
bytes with `Cache-Control: public, max-age=31536000, immutable` and an
`ETag` made from the hash, and answers `304` to a matching `If-None-Match`.
`version` in the link is the first 12 characters of the hash of the photo's
bytes, so a changed photo has a new address. An SVG is sent with a
`Content-Security-Policy` that stops a script in the file from running.

## Permissions

| `StoreCatalogAction` | Guards |
|---|---|
| `Shop` | The `collection`, `product` and `search` pages, the photo route and the `@rpc` function `shopCards`. |
| `Read` | The `products` page. |
| `ManageProducts` | The `product-editor` page and the `@rpc` functions `editProduct`, `editOptions`, `editVariants`, `editSpecs`, `uploadPhotos`, `orderPhotos`, `editPhoto`, `deletePhoto`. |
| `ManageCollections` | The `collections` page and the `@rpc` functions `editCollection` and `deleteCollection`. |

The functions under Exports call no hook. An app or a seed program calls
them directly.

## Tables

Schema `storeCatalog`, one migration. Money is an integer count of cents in
`bigint`.

| Table | Columns |
|---|---|
| `products` | `title`, `handle` (unique), `description`, `vendor`, `productType`, `status`, `publishedAt`, `search` |
| `options` | `productId`, `name`, `position` (0 to 2, unique in a product, so a product has at most three) |
| `optionValues` | `optionId`, `value`, `swatch` (a color such as `#5f7a52`, or null), `position` |
| `variants` | `productId`, `sku` (unique), `priceCents`, `compareAtCents` (null, or above the price), `weightGrams`, `position` |
| `variantOptionValues` | `variantId`, `optionValueId` |
| `specs` | `productId`, `name`, `value`, `position` |
| `collections` | `handle` (unique), `title`, `description`, `position` |
| `collectionProducts` | `collectionId`, `productId`, `position` |
| `photos` | `productId`, `variantId` (null), `optionValueId` (null), `contentType`, `width`, `height`, `alt`, `position` |
| `photoData` | `photoId`, `data`, and `byteSize` and `hash` (SHA-256), which Postgres computes from `data` |

The database enforces these rules:

- A trigger on `variantOptionValues` refuses an option value of another
  product, and a second value of the same option for one variant.
- A trigger on `photos` refuses a variant or an option value of another
  product.
- An active product has a `publishedAt`.
- Triggers rebuild `products.search`, a `tsvector` with a GIN index, from
  the product's title, description, vendor and type, the SKU of each of its
  variants and each of its specs.

## Enums

| Postgres type | TypeScript enum | Values |
|---|---|---|
| `storeCatalog.productStatus` | `ProductStatus` | `draft`, `active`, `archived` |
| `storeCatalog.photoType` | `PhotoType` | `image/svg+xml`, `image/png`, `image/jpeg`, `image/webp`, `image/gif` |

`CardSort` (`featured`, `newest`, `priceAsc`, `priceDesc`) and `ValueStock`
(`inStock`, `low`, `soldOut`) are TypeScript enums with no column.
