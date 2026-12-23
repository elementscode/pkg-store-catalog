# @elements/store-catalog

The products a store sells. The package adds products with options, variants,
specs, photos and collections, a search over them, the store's collection,
product and search pages, the merchant's pages that edit them, and a route
that serves the photos.

It imports only `@elements/app` and `@elements/ui`. It reads stock through the
`availability` hook and announces a pressed add button with the event
`store-catalog:add`, so an app connects it to an inventory and a cart package.

## Tables

All tables are in the Postgres schema `storeCatalog`. Money is whole cents in
`bigint`.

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

## Configure

Call `configure` in the app's `setup/packages.ts`.

```ts
import { session } from "@elements/app";
import * as storeCatalog from "@elements/store-catalog";
import { StoreCatalogAction } from "@elements/store-catalog/models";
import config from "#config";

storeCatalog.configure(config.storeCatalog, {
  authorize: (action) => {
    if (action === StoreCatalogAction.Shop) {
      return true;
    }

    return session.isLoggedIn() && isMerchant(session.userId());
  },

  availability: (variantIds) => inventory.available(variantIds),
});
```

Options, each a plain value:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `path` | `string` | `"/products"` | The path the app routes the merchant's pages under. |
| `collectionsPath` | `string` | `${path}/collections` | The path the app routes the collections page at. The products page links to it. |
| `shopPath` | `string` | `""` | The path the app routes the store's pages under. |
| `photoPath` | `string` | `"/photos"` | The path the app routes the photo route under. A photo's URL is `${photoPath}/${photoId}?v=` followed by the first 12 characters of its hash. |
| `currency` | `string` | `"USD"` | The currency every price is written in. |
| `lowStockAt` | `number` | `5` | A variant with this many or fewer left is shown as low in stock. |

Hooks:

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

## Actions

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

## Server Functions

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
| `addPhoto(input: PhotoInput): Photo` | Stores a file as uploaded. Reads `width` and `height` from the file's header when they are not given. Refuses a file whose bytes are not the stated content type. |
| `reorderPhotos(productId, photoIds): Photo[]`, `setPhotoAlt(photoId, alt): Photo`, `setPhotoOptionValue(photoId, optionValueId \| null): Photo`, `removePhoto(photoId): void` | Changes to a product's photos. |
| `listPhotos(productId): Photo[]`, `findPhoto(photoId): Photo` | Photos without bytes. |
| `photoBytes(photoId): PhotoBytes` | `{ contentType, data, hash }` of one photo. |
| `productCards(filter?: CardFilter): CardPage` | The cards of active products, with `total` and `facets`. |
| `relatedCards(productId, limit = 4): ProductCard[]` | Other active products of the product's first collection. |
| `variantsById(variantIds): VariantSummary[]` | Each variant with its product title, variant title, SKU, price, weight, a photo and `active`. |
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
  Quarts beside inches, or `S` beside `10 in`, make no facet.
- Values are in the order of their scale: by amount, `S` before `M` before
  `L`, and words in the merchant's order.
- A facet with one value is left out.

`@elements/store-catalog/models` exports the types, the enums and the browser
functions `formatMoney`, `priceRange`, `slugify`, `photoUrl`, `productUrl`,
`collectionUrl` and `statusName`.

## Photo Route

```ts
import { router as catalogRouter } from "@elements/store-catalog/router";

app.route("/photos/*", catalogRouter);
```

The router has one route, `GET /:id`. Mount it at `${photoPath}/*`. The
route sends the stored bytes with `Content-Type`, `Content-Length`,
`Cache-Control: public, max-age=31536000, immutable` and an `ETag` made from
the hash. It answers `304` to a matching `If-None-Match` without reading the
bytes. An SVG is sent with a `Content-Security-Policy` that stops a script in
the file from running. The package resizes no image.

## Pages

Each page is a `load` function and a template with one attribute, `data`.

| Folder | Tag | Data type | Route | `load` reads | Menu label | Icon |
|---|---|---|---|---|---|---|
| `collection` | `<Collection>` | `CollectionData` | `${shopPath}/collections/:handle` | `params.handle`; query `sort`, `min`, `max`, `opt.<Name>=a,b` | | |
| `product` | `<Product>` | `ProductData` | `${shopPath}/products/:handle` | `params.handle` | | |
| `search` | `<Search>` | `SearchData` | `${shopPath}/search` | query `q`, `sort`, `min`, `max`, `opt.<Name>=a,b` | Search | `search` |
| `products` | `<Products>` | `ProductsData` | `${path}` | query `q`, `status`, `page` | Products | `list` |
| `product-editor` | `<ProductEditor>` | `ProductEditorData` | `${path}/:id` and `${path}/new` | `params.id`, a product id or `new` | | |
| `collections` | `<Collections>` | `CollectionsData` | `${collectionsPath}` | query `page` | Collections | `folder` |

`min` and `max` are prices in whole currency units, such as `min=20`. The
products page reads one page of 25 products and their count, and its search,
status and page are in the address. It links to `collectionsPath`. An app
that leaves that option out routes the collections page at
`${path}/collections`, before `${path}/:id`.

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

```ts
// app/pages/shop/product/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/store-catalog/pages/product";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml
// app/pages/shop/product/template.ehtml
import type { ProductData } from "@elements/store-catalog/pages/product";
import { Product } from "@elements/store-catalog/pages/product/template";
import type { AddDetail } from "@elements/store-catalog/models";
import { addToCart } from "#app/shared/cart";

function onAdd(event: CustomEvent<AddDetail>): void {
  event.detail.waitUntil(addToCart(event.detail.variantId, event.detail.quantity));
}

<html lang="en" (data: ProductData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <main class="page-shell is-wide" onstore-catalog:add={onAdd}>
      <Product {data} />
    </main>
  </body>
</html>
```

### The Add Button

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
| `product-card` | `<ProductCard>` | `card: ProductCard`, `href: string`, `currency = "USD"`, `eager = false` |
| `product-grid` | `<ProductGrid>` | `cards: ProductCard[]`, `shopPath = ""`, `currency = "USD"`, `columns: 3 \| 4 = 4` |
| `price` | `<Price>` | `cents: number`, `compareAtCents: number \| null = null`, `currency = "USD"`, `from = false`, `class = ""` |
| `gallery` | `<Gallery>` | `photos: CardPhoto[]` (a `Photo` is accepted) |
| `option-picker` | `<OptionPicker>` | `options: ProductOption[]`, `selected: Record<optionId, valueId>` (the template writes to it), `states: Record<valueId, ValueStock> = {}` |
| `specs-table` | `<SpecsTable>` | `specs: Spec[]`, `label = "Specifications"` |
| `card-browser` | `<CardBrowser>` | `filter: CardFilter`, `page: CardPage`, `shopPath = ""`, `currency = "USD"`, `pageSize = 24` |

A photo is drawn in a 4 by 5 box with `object-fit: cover`, with its `width`
and `height` attributes, and with `loading="lazy"` except in the first row of
a grid and the large photo of a gallery. `<CardBrowser>` is the grid with the
filter panel and the sort select that the collection and search pages use. A
facet with more than eight values lists the first eight and every ticked
one, with a "Show all" button for the rest. A change of filter calls the rpc
`shopCards` and writes the filter to the page
address with `history.replaceState`. The grid stays fully drawn while the
request runs. A card is known by its `id`, so a card in both the old and the
new list keeps its elements, and a grid decides which photos load at once
from the cards it is first drawn with, so no photo already in the page is
loaded again.
