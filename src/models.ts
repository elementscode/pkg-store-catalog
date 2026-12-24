/** What a person can do in the catalog. The app's authorize hook is given one. */
export enum StoreCatalogAction {
  /** Read what the store shows a shopper: collections, products, search and photos. */
  Shop,

  /** Read the merchant's pages: every product in any status, and the collections. */
  Read,

  /** Add and change products, their options, variants, specs and photos. */
  ManageProducts,

  /** Add and change collections and the products in them. */
  ManageCollections,
}

/**
 * Where a product is in its life. A draft is still being written, an active
 * product is on sale and shown in the store, and an archived product is no
 * longer sold.
 */
export enum ProductStatus {
  Draft = "draft",
  Active = "active",
  Archived = "archived",
}

/** Every status, in the order a product moves through them. */
export const PRODUCT_STATUSES: ProductStatus[] = [
  ProductStatus.Draft,
  ProductStatus.Active,
  ProductStatus.Archived,
];

/** The kinds of picture file a photo can be. The value is its content type. */
export enum PhotoType {
  Svg = "image/svg+xml",
  Png = "image/png",
  Jpeg = "image/jpeg",
  Webp = "image/webp",
  Gif = "image/gif",
}

/** The most bytes a photo's file has: 25 MB. addPhoto refuses a larger file before it reads it. */
export const MOST_PHOTO_BYTES = 25 * 1024 * 1024;

/** The most characters of a photo's description. */
export const MOST_ALT = 300;

/** Every kind of picture file a photo can be. */
export const PHOTO_TYPES: PhotoType[] = [
  PhotoType.Svg,
  PhotoType.Png,
  PhotoType.Jpeg,
  PhotoType.Webp,
  PhotoType.Gif,
];

/**
 * The order of a list of product cards. Featured is the order a merchant
 * gave the products of a collection, and the best match first for a search.
 */
export enum CardSort {
  Featured = "featured",
  Newest = "newest",
  PriceAsc = "priceAsc",
  PriceDesc = "priceDesc",
}

/** Every order of a list of cards, as a sort select lists them. */
export const CARD_SORTS: CardSort[] = [
  CardSort.Featured,
  CardSort.Newest,
  CardSort.PriceAsc,
  CardSort.PriceDesc,
];

export interface Product {
  id: string;
  title: string;
  handle: string;
  description: string;
  vendor: string | null;
  productType: string | null;
  status: ProductStatus;
  publishedAt: Date | null;
  createdAt: Date;
}

/**
 * A product to add, or with an id, the product to change. A field left out
 * of a change keeps its value. Left out of a new product, the handle is made
 * from the title and the status is draft. priceCents is the price of the one
 * variant a new product starts with. at is when the product was added and,
 * when it is active, when it went on sale, for a seed that writes history.
 */
export interface ProductInput {
  id?: string;
  title?: string;
  handle?: string;
  description?: string;
  vendor?: string | null;
  productType?: string | null;
  status?: ProductStatus;
  priceCents?: number;
  compareAtCents?: number | null;
  weightGrams?: number;
  sku?: string;
  at?: Date;
}

/** Which products a merchant's list shows. */
export interface ProductFilter {
  status?: ProductStatus;
  query?: string;
  limit?: number;
  offset?: number;
}

/** One row of the merchant's list of products. */
export interface ProductRow extends Product {
  variantCount: number;
  priceFromCents: number;
  priceToCents: number;
  photo: CardPhoto | null;
}

export interface OptionValue {
  id: string;
  optionId: string;
  value: string;
  swatch: string | null;
  position: number;
}

/** Something a shopper chooses, such as Size, with its values in order. */
export interface ProductOption {
  id: string;
  name: string;
  position: number;
  values: OptionValue[];
}

/** An option to write with setOptions. swatch is a color such as "#5f7a52". */
export interface OptionInput {
  name: string;
  values: OptionValueInput[];
}

export interface OptionValueInput {
  value: string;
  swatch?: string | null;
}

/**
 * One thing that can be bought. title is its option values in the order of
 * the product's options, such as "5.5 qt / Moss", and "" for a product with
 * no options. optionValueIds are those values' ids in the same order.
 */
export interface Variant {
  id: string;
  productId: string;
  sku: string;
  priceCents: number;
  compareAtCents: number | null;
  weightGrams: number;
  position: number;
  title: string;
  optionValueIds: string[];
}

/** The variant to change. A field left out keeps its value. */
export interface VariantInput {
  id: string;
  sku?: string;
  priceCents?: number;
  compareAtCents?: number | null;
  weightGrams?: number;
}

export interface Spec {
  id: string;
  name: string;
  value: string;
  position: number;
}

export interface SpecInput {
  name: string;
  value: string;
}

export interface Collection {
  id: string;
  handle: string;
  title: string;
  description: string;
  position: number;
  productCount: number;
}

/**
 * A collection to add, or with an id, the collection to change. Left out of
 * a new collection, the handle is made from the title.
 */
export interface CollectionInput {
  id?: string;
  handle?: string;
  title?: string;
  description?: string;
  position?: number;
}

/**
 * A photo without its bytes. version is the start of the hash of its bytes,
 * so a changed photo has a new version. A template turns the id and the
 * version into the photo's address with the `photo` link the app gives it.
 */
export interface Photo {
  id: string;
  productId: string;
  variantId: string | null;
  optionValueId: string | null;
  contentType: PhotoType;
  width: number;
  height: number;
  alt: string;
  position: number;
  byteSize: number;
  hash: string;
  version: string;
}

/**
 * A photo to add. data is the file as it was uploaded. Without width and
 * height, they are read from the file's header.
 */
export interface PhotoInput {
  productId: string;
  variantId?: string | null;
  optionValueId?: string | null;
  contentType: string;
  data: Uint8Array;
  alt?: string;
  width?: number;
  height?: number;
}

/** The bytes of a photo, with what the photo route serves them as. */
export interface PhotoBytes {
  contentType: PhotoType;
  data: Buffer;
  hash: string;
}

/** A photo as a card or a cart line shows it. version is the start of the hash of its bytes. */
export interface CardPhoto {
  id: string;
  width: number;
  height: number;
  alt: string;
  version: string;
}

/**
 * The address of a photo, from its id and its version. The app writes it
 * beside the route it mounts the package's router at, so the two agree:
 * with `app.route("/photos/*", router)` it is
 * `(id, version) => `/photos/${id}?v=${version}``. The route reads the id
 * alone. The version makes a changed photo a new address, which lets a
 * browser keep each one for a year.
 */
export type PhotoLink = (id: string, version: string) => string;

/**
 * The links a grid of product cards needs: the store's page of a product,
 * by its handle, and a photo.
 */
export interface CardLinks {
  product: (handle: string) => string;
  photo: PhotoLink;
}

/** A color a product comes in: the option value and the color it is drawn with. */
export interface Swatch {
  value: string;
  swatch: string;
}

/**
 * A product as a grid shows it: its first two photos, its price range and
 * the colors of its color option. compareAtFromCents is the struck-through
 * price of its lowest priced variant, or null when that one is not marked
 * down.
 */
export interface ProductCard {
  id: string;
  handle: string;
  title: string;
  vendor: string | null;
  priceFromCents: number;
  priceToCents: number;
  compareAtFromCents: number | null;
  photos: CardPhoto[];
  swatches: Swatch[];
}

/**
 * Which cards productCards returns. optionValues holds, for each option
 * name, the values a shopper ticked: a product matches when one of its
 * variants has a ticked value of every named option and a price in range.
 */
export interface CardFilter {
  collectionHandle?: string;
  query?: string;
  optionValues?: Record<string, string[]>;
  minPriceCents?: number;
  maxPriceCents?: number;
  sort?: CardSort;
  limit?: number;
  offset?: number;
  productIds?: string[];
}

export interface FacetValue {
  value: string;
  swatch: string | null;
  count: number;
}

export interface FacetOption {
  name: string;
  values: FacetValue[];
}

/**
 * What a filter panel offers. The counts and the price range are those of
 * the collection, search or product list before the option and price
 * filters, so ticking a value does not remove the others.
 */
export interface CardFacets {
  options: FacetOption[];
  minPriceCents: number;
  maxPriceCents: number;
}

/** One page of cards, how many products match, and the filters to offer. */
export interface CardPage {
  cards: ProductCard[];
  total: number;
  facets: CardFacets;
}

/**
 * A variant as a cart, an order or a stock list names it. variantTitle is
 * "5.5 qt / Moss", and "" for a product with no options. active is whether
 * the product is on sale. photoId and photoVersion are what the app's photo
 * link takes, and handle is what its product link takes.
 */
export interface VariantSummary {
  variantId: string;
  productId: string;
  productTitle: string;
  handle: string;
  variantTitle: string;
  sku: string;
  priceCents: number;
  compareAtCents: number | null;
  weightGrams: number;
  photoId: string | null;
  photoVersion: string | null;
  photoWidth: number | null;
  photoHeight: number | null;
  photoAlt: string | null;
  active: boolean;
}

/** A product with everything a product page or an editor reads. */
export interface ProductDetail {
  product: Product;
  options: ProductOption[];
  variants: Variant[];
  specs: Spec[];
  photos: Photo[];
}

/**
 * The answer of a save of a product's options together with the unsaved
 * edits of its variants. When the options would remove variants that have
 * unsaved edits, nothing is written: detail is null and lost holds the
 * titles of those variants. Otherwise detail is the product as saved.
 */
export interface OptionsSave {
  detail: ProductDetail | null;
  lost: string[];
}

/**
 * Whether a shopper can buy an option value with the rest of what they
 * picked: plenty, only a few left, or none.
 */
export enum ValueStock {
  InStock = "inStock",
  Low = "low",
  SoldOut = "soldOut",
}

/** The name of the event a product page's add button dispatches. */
export const ADD_EVENT = "store-catalog:add";

/**
 * The `detail` of the `store-catalog:add` event. A listener that adds the
 * variant to a cart passes its promise to `waitUntil`, and the button reads
 * "Adding" until every promise passed has settled.
 */
export interface AddDetail {
  variantId: string;
  quantity: number;
  waitUntil(promise: Promise<unknown>): void;
}

/* Lets every element of a template take the handler
   `onstore-catalog:add={(event) => ...}`. */
declare global {
  interface ElementsDomEventAttrs {
    "onstore-catalog:add"?: (event: CustomEvent<AddDetail>) => void;
  }
}

/**
 * An amount of whole cents as a price: "$148", or "$148.50" when it has
 * cents.
 */
export function formatMoney(cents: number, currency: string = "USD"): string {
  const whole = cents % 100 === 0;

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}

/** The price range of a card: "$148", or "From $148" when its variants differ. */
export function priceRange(fromCents: number, toCents: number, currency: string = "USD"): string {
  if (fromCents === toCents) {
    return formatMoney(fromCents, currency);
  }

  return `From ${formatMoney(fromCents, currency)}`;
}

/**
 * A title as a handle: lower case letters and digits with a dash between
 * words. "Enamel Pot, 5.5 qt" is "enamel-pot-5-5-qt".
 */
export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The version of a photo: the start of the hash of its bytes. */
export function versionOf(hash: string): string {
  return hash.slice(0, 12);
}

/** What a status is called on a page: "Draft", "Active", "Archived". */
export function statusName(status: ProductStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

/**
 * The Badge variant a status is drawn with: green for a product on sale,
 * grey for a draft and an outline for an archived one.
 */
export function statusBadge(status: ProductStatus): "success" | "neutral" | "outline" {
  if (status === ProductStatus.Active) {
    return "success";
  }

  return status === ProductStatus.Draft ? "neutral" : "outline";
}
