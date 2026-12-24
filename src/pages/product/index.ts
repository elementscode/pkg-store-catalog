import { NotFoundError, Request, Response } from "@elements/app";
import { relatedCards } from "../../cards";
import { firstCollectionOf } from "../../collections";
import { authorize, availabilityOf, storeCatalogOptions } from "../../configure";
import {
  CardLinks,
  Collection,
  Photo,
  Product,
  ProductCard,
  ProductOption,
  ProductStatus,
  Spec,
  StoreCatalogAction,
  Variant,
} from "../../models";
import { findProductByHandle, productDetail } from "../../products";

/**
 * What a product's page shows. availability is how many of each variant are
 * left, by variant id, for a variant that is sold out or low: 0 up to
 * lowStockAt. It is null for a variant with more left than that, and for a
 * variant nothing counts, so the page never carries the stock of a variant
 * that is in stock.
 * collection is the first collection the product is in, for the trail above
 * the title, and related are other products of it. variantId is the
 * variant the address names with `?variant=`, which the page starts on, or
 * null when it names none of the product's.
 */
export interface ProductData {
  title: string;
  currency: string;
  lowStockAt: number;
  product: Product;
  options: ProductOption[];
  variants: Variant[];
  variantId: string | null;
  specs: Spec[];
  photos: Photo[];
  availability: Record<string, number | null>;
  collection: Collection | null;
  related: ProductCard[];
}

/**
 * The links the product page takes from the app: the store's page of a
 * product and of a collection, each by its handle, and a photo.
 * `collection` is null in an app that does not route the collection page:
 * the trail above the title then names the collection with no link.
 */
export interface ProductLinks extends CardLinks {
  collection: ((handle: string) => string) | null;
}

/*
 * The counts the page draws, and no other. The page writes a number only
 * for a variant that is low, "Only 2 left", and shows a variant with 0 as
 * sold out. A variant with more than lowStockAt left is in stock, and its
 * count stays on the server: it is null here, as for a variant nothing
 * counts.
 */
function shownAvailability(
  counts: Record<string, number | null>,
  lowStockAt: number,
): Record<string, number | null> {
  const shown: Record<string, number | null> = {};

  for (const [variantId, count] of Object.entries(counts)) {
    shown[variantId] = count !== null && count <= lowStockAt ? Math.max(count, 0) : null;
  }

  return shown;
}

/**
 * Loads a product's page for `req.params.handle`. A product that is not
 * active is not found. It has a route's signature, so it can call
 * redirect(), throw a not-found error, or set a status, cookie or header.
 *
 * @server
 */
export default function load(req: Request, res: Response): ProductData {
  authorize(StoreCatalogAction.Shop);

  const options = storeCatalogOptions();
  const product = findProductByHandle(req.params.handle);

  if (product.status !== ProductStatus.Active) {
    throw new NotFoundError(`No product has the handle ${req.params.handle}.`);
  }

  const detail = productDetail(product.id);
  const named = detail.variants.find((variant) => variant.id === req.query?.variant);

  return {
    title: product.title,
    currency: options.currency,
    lowStockAt: options.lowStockAt,
    product,
    options: detail.options,
    variants: detail.variants,
    variantId: named?.id ?? null,
    specs: detail.specs,
    photos: detail.photos,
    availability: shownAvailability(
      availabilityOf(detail.variants.map((variant) => variant.id)),
      options.lowStockAt,
    ),
    collection: firstCollectionOf(product.id) ?? null,
    related: relatedCards(product.id, 4),
  };
}
