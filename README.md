![A collection page of a cookware store: product photos with their names, prices and colors, and filters by color, glaze and material.](.github/store-catalog.png)

# @elements/store-catalog

The products a store sells: products with options, variants, specs, photos
and collections, a search over them, the store's product, collection and
search pages, the merchant's pages that edit them, and a route that serves
the photos.

Install [Elements](https://elements.dev), then add this package to your app:

```bash Terminal
elements install @elements/store-catalog
```

Or tell your agent to add `@elements/store-catalog` to your app.

## Integration

### Install

```bash Terminal
elements install @elements/store-catalog
```

### Config Keys

No key has to be set. Configuration lists the two optional keys.

### Setup

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as storeCatalog from "@elements/store-catalog";
import { StoreCatalogAction } from "@elements/store-catalog/models";

storeCatalog.configure({}, {
  authorize: (action) => {
    switch (action) {
      case StoreCatalogAction.Shop:
        return true;

      case StoreCatalogAction.Read:
      case StoreCatalogAction.ManageProducts:
      case StoreCatalogAction.ManageCollections:
        auth.requireRoles(["staff"]);

        return true;

      default:
        return false;
    }
  },
});
```

`authorize` is required. `Shop` is the store's pages, cards and photos,
which this hook opens to a shopper with no account. The other three actions
need a user who holds the `staff` role, and the package refuses them for a
person who is not signed in before it asks the hook.

### Routes

```ts index.ts
import { router as catalogRouter } from "@elements/store-catalog/router";
import products from "#app/pages/products";
import productEditor from "#app/pages/product-editor";

app.route("/photos/*", catalogRouter);
app.route("/b/products", products);
app.route("/b/products/:id", productEditor);
```

```ts app/pages/products/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/store-catalog/pages/products";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/products/template.ehtml
import "./style.css";
import type { ProductsData } from "@elements/store-catalog/pages/products";
import { Products } from "@elements/store-catalog/pages/products/template";

<html lang="en" (data: ProductsData)>
  <head><title>{data.title}</title></head>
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

```css app/pages/products/style.css
@import "#app/shared/styles/page.css";
```

Every page has the same three files. `load` is the default export of
`@elements/store-catalog/pages/<folder>`, which also exports the data type,
and `<folder>/template` exports the tag. The tag is the folder's name in
Pascal case and the data type adds `Data`: `<ProductEditor>` and
`ProductEditorData`.

| Folder | Route | `links` |
|---|---|---|
| `products` | `/b/products` | `product: (id) => string` (the editor), `newProduct: string`, `collections: string \| null`, `photo` |
| `product-editor` | `/b/products/:id` | `products: string`, `product: (id) => string` (the editor), `storeProduct: ((handle) => string) \| null`, `photo` |
| `collections` | `/b/collections` | `products: string`, `storeCollection: ((handle) => string) \| null` |
| `product` | `/products/:handle` | `product: (handle) => string`, `collection: ((handle) => string) \| null`, `photo` |
| `collection` | `/collections/:handle` | `product: (handle) => string`, `photo` |
| `search` | `/search` | `product: (handle) => string`, `collection: ((handle) => string) \| null`, `photo` |

Each member of `links` is required. `photo` is
`(id: string, version: string) => string`, the path the router is mounted
at. With `null` the page draws no link to that page.
`/b/products/new` opens the editor for a new product. A new product is a
draft, and the store's `product` page shows it once its status is Active.
An app that routes the collections page under `/b/products/` routes it
before `/b/products/:id`.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/b/products` | Products | `square` |

### Hooks

No other hook is required. **`@elements/store-inventory`:** add this hook
and a product page shows a sold out variant as sold out. With the hook, a
new variant is sold out until the app receives stock for it.

```ts setup/packages.ts
  availability: (variantIds) => storeInventory.available(variantIds),
```

**`@elements/store-cart`:** the product page's add button dispatches
`store-catalog:add`, described under Events. The README of
`@elements/store-cart` has the `product` page of the app that shows this page
and sends the event to the cart. With no listener the button adds nothing.

**Other packages** read the catalog with `variantsById(variantIds)` for the
title, price and photo of a cart line or an inventory row,
`findVariantIds(query)` for the inventory page's search, and
`allVariants()`.

`elements scaffold show store` describes an app with
`@elements/store-catalog`.

## Exports

Server functions of `@elements/store-catalog`, which an app or a seed
program calls directly.

| Function | What it does | Access |
|---|---|---|
| `saveProduct(input: ProductInput): Product` | Adds a product, or with `id` changes one. A new product gets one variant at `priceCents`. It is a draft, which no store page and no card shows, unless `status` says active. | the caller authorizes |
| `findProduct(id): Product`, `findProductByHandle(handle): Product` | One product in any status, or `NotFoundError`. The caller checks `status` before it shows a shopper the product. | the caller authorizes |
| `listProducts(filter?: ProductFilter): ProductRow[]` | One page of the merchant's list, newest first, by `status` and `query`. `limit` is 50 when left out. A `ProductRow` is a `Product` with `variantCount`, `priceFromCents`, `priceToCents` and `photo: CardPhoto \| null`. | the caller authorizes |
| `countProducts(filter?: ProductFilter): number` | How many products the filter matches. | the caller authorizes |
| `setProductStatus(id, status, at?): Product` | Sets the status. A product that becomes active for the first time is published at `at`. No function deletes a product: `ProductStatus.Archived` takes it out of the store. | the caller authorizes |
| `productDetail(productId): ProductDetail` | `{ product, options, variants, specs, photos }` of one product. | the caller authorizes |
| `setOptions(productId, options: OptionInput[]): Variant[]` | Writes the options and values, matched by name, and makes one variant for each combination that has none. Removing a value deletes the variants that have it. Adding an option gives every existing variant the new option's first value. Removing an option keeps one variant for each remaining combination. | the caller authorizes |
| `saveOptionsAndVariants(productId, options, pending?: VariantInput[], discard = false): OptionsSave` | Writes the options and the pending variant edits, all or none, and returns `{ detail: ProductDetail \| null, lost: string[] }`. Writes nothing and names the variants in `lost` when the options would remove a variant that has a pending edit, unless `discard` is true. | the caller authorizes |
| `saveVariant(input: VariantInput): Variant` | Sets a variant's SKU, price, compare-at price and weight. | the caller authorizes |
| `listOptions(productId)`, `listVariants(productId)`, `findVariant(id)`, `listSpecs(productId)` | The options, variants and specs of one product, and one variant. | the caller authorizes |
| `setSpecs(productId, specs: SpecInput[]): Spec[]` | Replaces a product's specs, in the order given. | the caller authorizes |
| `saveCollection(input: CollectionInput): Collection` | Adds a collection, or with `id` changes one. | the caller authorizes |
| `setCollectionProducts(collectionId, productIds): void` | Makes the collection's products the ones given, in their order. | the caller authorizes |
| `listCollections()`, `findCollection(id)`, `findCollectionByHandle(handle)`, `firstCollectionOf(productId)` | Every collection, and one collection: by id, by `handle`, and the first a product is in. | the caller authorizes |
| `collectionProductIds(collectionId)`, `collectionsPage(page, pageSize)` | The ids of a collection's products, and `{ collections, members, total, page, pageSize }`. | the caller authorizes |
| `removeCollection(id): void` | Deletes the collection and keeps its products. | the caller authorizes |
| `addPhoto(input: PhotoInput): Photo` | Stores a file as uploaded, with no resize. The maximum size of a file is 25 MB. Reads `width` and `height` from the file's header when they are not given. Refuses a file whose bytes are not the stated content type. | the caller authorizes |
| `reorderPhotos(productId, photoIds)`, `setPhotoAlt(photoId, alt)`, `setPhotoOptionValue(photoId, optionValueId \| null)`, `removePhoto(photoId)` | Changes to a product's photos. | the caller authorizes |
| `listPhotos(productId): Photo[]`, `findPhoto(photoId): Photo` | Photos without bytes. | the caller authorizes |
| `photoBytes(photoId): PhotoBytes` | `{ contentType, data, hash }`. | the caller authorizes |
| `productCards(filter?: CardFilter): CardPage` | `{ cards, total, facets }`: the cards of active products, how many match, and the filters to offer. A product matches when one of its variants has a chosen value of every option in `optionValues` and a price from `minPriceCents` to `maxPriceCents`. | the caller authorizes |
| `relatedCards(productId, limit = 4): ProductCard[]` | Other active products of the product's first collection. | the caller authorizes |
| `variantsById(variantIds): VariantSummary[]` | Each variant with `variantId`, `productId`, `productTitle`, `handle`, `variantTitle`, `sku`, `priceCents`, `compareAtCents`, `weightGrams`, `active`, and `photoId`, `photoVersion`, `photoWidth`, `photoHeight` and `photoAlt`, each null with no photo. It returns variants of products in any status, so a cart checks `active`, and it leaves out an id that is no variant. | the caller authorizes |
| `allVariants(): VariantSummary[]` | Every variant of every product, in any status. | the caller authorizes |
| `findVariantIds(query: string, limit = 200): string[]` | The ids of the variants whose product title, SKU or option values hold every word of the query, in any status. Never more than 1000 ids. An empty query finds none. | the caller authorizes |
| `filterFromQuery(query): CardFilter`, `filterToQuery(filter): string` | Read a filter from a page's query string and write it back. | reads no stored data |
| `imageSize(type, data)`, `sniffPhotoType(data)` | The size and kind of a picture file, read from its header. | reads no stored data |

Each field of an input is optional unless the table says it is required.
A field left out keeps its value.

| Input | Fields |
|---|---|
| `ProductInput` | `id`, `title`, `handle` (made from the title of a new product), `description`, `vendor`, `productType`, `status: ProductStatus`, `priceCents`, `compareAtCents`, `weightGrams` and `sku` (of a new product's one variant), `at: Date` (when a past product was added and published, for a seed) |
| `ProductFilter` | `status: ProductStatus`, `query`, `limit`, `offset` |
| `OptionInput` | Required `name: string` and `values: { value: string; swatch?: string \| null }[]`. A swatch is a color such as `#5f7a52`. |
| `VariantInput` | Required `id`. `sku`, `priceCents`, `compareAtCents`, `weightGrams`. |
| `SpecInput` | Required `name: string` and `value: string`. |
| `CollectionInput` | `id`, `handle` (made from the title of a new collection), `title`, `description`, `position` |
| `PhotoInput` | Required `productId`, `contentType: string` and `data: Uint8Array`. `variantId`, `optionValueId`, `alt`, `width`, `height`. |
| `CardFilter` | `collectionHandle`, `query`, `optionValues: Record<string, string[]>` (the chosen values of each option name), `minPriceCents`, `maxPriceCents`, `sort: CardSort`, `limit`, `offset`, `productIds` |

A `Product`, a `Variant`, a `Collection` and a `Photo` have `id` and the
columns of their table. A `Variant` also has `title`, its option values such
as "5.5 qt / Moss", and `optionValueIds`. A `Photo` also has `byteSize`,
`hash` and `version`, and the app's `photo` link takes its `id` and
`version`. A `ProductCard` has `id`, `handle`, `title`, `vendor`,
`priceFromCents`, `priceToCents`, `compareAtFromCents`,
`photos: CardPhoto[]` and `swatches`.

`@elements/store-catalog/models` exports the types, the enums, the browser
functions `formatMoney`, `priceRange`, `slugify`, `versionOf` and
`statusName`, and the link types `PhotoLink` and `CardLinks`.

## Hooks

The package awaits each hook.

| Hook | Type | Meaning |
|---|---|---|
| `authorize` | `(action: StoreCatalogAction) => boolean \| Promise<boolean>` | Only `true` allows the action. No hook and any other return value throw `ForbiddenError`. An error the hook throws is thrown on unchanged. |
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
`waitUntil`. The button reads "Adding" until every promise has settled. The
page then shows the message of an error a promise rejected with.

## Pages

The store pages read their filter from the query string of the address:
`q`, `sort`, `min`, `max` and `opt.<Name>=a,b`. `min` and `max` are prices
in units of the currency, such as `max=148.50`. The product page reads and
writes the picked variant's id as `?variant=`.

The maximum length of a search is 200 characters, and a longer search is
cut. The maximum length of an option's name, of a value and of a handle is
100 characters. A filter names at most 10 options with 50 values each, and
the `@rpc` function `shopCards` returns at most 96 cards. `filterFromQuery`
and `shopCards` leave out a member of a filter that is outside those.

Templates for an app's own pages, imported from
`@elements/store-catalog/templates/<name>`:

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
is the grid, filter panel and sort select of the collection and search
pages.

## Configuration

`configure(opts?: StoreCatalogOptions, hooks?: StoreCatalogHooks): void`. An
app that sets an option adds a `storeCatalog` section to its `config.jsoc`
and passes `config.storeCatalog` as `opts`.

| Option | Default | Meaning |
|---|---|---|
| `currency` | `"USD"` | The currency every price is written in. The package converts no price. |
| `lowStockAt` | `5` | A variant with this many or fewer left is shown as low in stock, with its count: "Only 2 left". The product page's data holds the count of such a variant and of no other, so `0` shows no count. |

## Photos

`@elements/store-catalog/router` exports `router`, which has one relative
route, `GET /:id`. The app mounts it at a path and writes the same path in
the `photo` link of each page. `version` in the link is the first 12
characters of the hash of the photo's bytes, so a changed photo has a new
address and the route lets a browser cache the bytes for a year.

The route serves the photo of an active product to every session the hook
allows `Shop`. It serves the photo of a draft or archived product to a
session the hook allows `Read` or `ManageProducts`, with a private cache
header, and answers 404 to any other. A photo's content type is one of the
five of `PhotoType`, which `addPhoto` checks against the file's bytes. An
uploaded file's name becomes the first 300 characters of the photo's
description and nothing else.

## Permissions

| `StoreCatalogAction` | Guards |
|---|---|
| `Shop` | The `collection`, `product` and `search` pages, the photo route and the `@rpc` function `shopCards`. |
| `Read` | The `products` page. |
| `ManageProducts` | The `product-editor` page and the `@rpc` functions `editProduct`, `editOptions`, `editVariants`, `editSpecs`, `uploadPhotos`, `orderPhotos`, `editPhoto`, `deletePhoto`. |
| `ManageCollections` | The `collections` page and the `@rpc` functions `editCollection` and `deleteCollection`. |

## Tables

Schema `storeCatalog`. Money is an integer count of cents in `bigint`.

| Table | Columns |
|---|---|
| `products` | `title`, `handle` (unique), `description`, `vendor`, `productType`, `status`, `publishedAt` (set on an active product), `search` (a `tsvector` that triggers rebuild) |
| `options` | `productId`, `name`, `position` (0 to 2, so a product has at most three options) |
| `optionValues` | `optionId`, `value`, `swatch` (a color or null), `position` |
| `variants` | `productId`, `sku` (unique), `priceCents`, `compareAtCents` (null, or above the price), `weightGrams`, `position` |
| `variantOptionValues` | `variantId`, `optionValueId`. A trigger refuses a value of another product, and a second value of one option. |
| `specs` | `productId`, `name`, `value`, `position` |
| `collections` | `handle` (unique), `title`, `description`, `position` |
| `collectionProducts` | `collectionId`, `productId`, `position` |
| `photos` | `productId`, `variantId` (null), `optionValueId` (null), `contentType`, `width`, `height`, `alt`, `position`. A trigger refuses a variant or an option value of another product. |
| `photoData` | `photoId`, `data`, and `byteSize` and `hash` (SHA-256), which Postgres computes from `data` |

## Values

| Column | TypeScript enum | Values |
|---|---|---|
| `products.status` | `ProductStatus` | `draft`, `active`, `archived` |
| `photos.contentType` | `PhotoType` | `image/svg+xml`, `image/png`, `image/jpeg`, `image/webp`, `image/gif` |

`CardSort` (`featured`, `newest`, `priceAsc`, `priceDesc`) and `ValueStock`
(`inStock`, `low`, `soldOut`) are TypeScript enums with no column.
