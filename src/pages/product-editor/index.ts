import { Request, Response } from "@elements/app";
import { authorize, storeCatalogOptions } from "../../configure";
import { PhotoLink, ProductDetail, StoreCatalogAction } from "../../models";
import { productDetail } from "../../products";

/**
 * The links the product editor takes from the app: the products page, the
 * editor of a product, by its id, which a new product opens in once it is
 * saved, the store's page of a product, by its handle, and a photo.
 * `storeProduct` is null in an app that does not route the store's product
 * page: "View in store" is then not drawn.
 */
export interface ProductEditorLinks {
  products: string;
  product: (id: string) => string;
  storeProduct: ((handle: string) => string) | null;
  photo: PhotoLink;
}

/** What the product editor shows. */
export interface ProductEditorData {
  title: string;
  currency: string;

  /** The product with its options, variants, specs and photos, or null for a new product. */
  detail: ProductDetail | null;
}

/**
 * Loads the editor for the product whose id is in the address, or for a new
 * product when the id is "new". It has a route's signature, so it can call
 * redirect(), throw a not-found error, or set a status, cookie or header.
 *
 * @server
 */
export default function load(req: Request, res: Response): ProductEditorData {
  authorize(StoreCatalogAction.ManageProducts);

  const options = storeCatalogOptions();
  const id = req.params.id;
  const detail = id === "new" ? null : productDetail(id);

  return {
    title: detail ? detail.product.title : "Add a product",
    currency: options.currency,
    detail,
  };
}
