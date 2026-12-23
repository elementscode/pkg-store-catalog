import { Request, Response } from "@elements/app";
import { authorize, storeCatalogOptions } from "../../configure";
import { ProductDetail, StoreCatalogAction } from "../../models";
import { productDetail } from "../../products";

/**
 * What the product editor shows. path is where the app routes the
 * merchant's pages and shopPath where it routes the store's.
 */
export interface ProductEditorData {
  title: string;
  path: string;
  shopPath: string;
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
    path: options.path,
    shopPath: options.shopPath,
    currency: options.currency,
    detail,
  };
}
