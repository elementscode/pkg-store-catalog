import { Request, Response } from "@elements/app";
import { authorize, storeCatalogOptions } from "../../configure";
import { PRODUCT_STATUSES, ProductRow, ProductStatus, StoreCatalogAction } from "../../models";
import { listProducts } from "../../products";

/**
 * What the merchant's list of products shows. path is where the app routes
 * the merchant's pages.
 */
export interface ProductsData {
  title: string;
  path: string;
  currency: string;

  /** The products that match the search and the status, newest first. */
  products: ProductRow[];

  /** The search the list was loaded with, from `?q=`. */
  query: string;

  /** The status the list was loaded with, from `?status=`, or "" for every status. */
  status: string;
}

/* One value of a query string as text. A repeated value counts as its first. */
function queryText(value: unknown): string {
  if (Array.isArray(value)) {
    return queryText(value[0]);
  }

  if (typeof value === "string") {
    return value.trim();
  }

  return "";
}

/* The status a query string names, or "" when it names none. */
function queryStatus(value: unknown): string {
  const text = queryText(value);

  if (PRODUCT_STATUSES.includes(text as ProductStatus)) {
    return text;
  }

  return "";
}

/**
 * Loads the merchant's list of products. It has a route's signature, so it
 * can call redirect(), throw a not-found error, or set a status, cookie or
 * header.
 *
 * @server
 */
export default function load(req: Request, res: Response): ProductsData {
  authorize(StoreCatalogAction.Read);

  const options = storeCatalogOptions();
  const query = queryText(req.query.q);
  const status = queryStatus(req.query.status);

  return {
    title: "Products",
    path: options.path,
    currency: options.currency,
    products: listProducts({
      query,
      status: status === "" ? undefined : (status as ProductStatus),
    }),
    query,
    status,
  };
}
