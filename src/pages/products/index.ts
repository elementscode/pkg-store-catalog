import { Request, Response } from "@elements/app";
import { authorize, storeCatalogOptions } from "../../configure";
import { PRODUCT_STATUSES, ProductRow, ProductStatus, StoreCatalogAction } from "../../models";
import { countProducts, listProducts } from "../../products";

/* How many products one page of the list shows. */
const PAGE_SIZE = 25;

/**
 * What the merchant's list of products shows. path is where the app routes
 * the merchant's pages.
 */
export interface ProductsData {
  title: string;
  path: string;

  /** Where the app routes the collections page. */
  collectionsPath: string;
  currency: string;

  /** One page of the products that match the search and the status, newest first. */
  products: ProductRow[];

  /** How many products match on every page together. */
  total: number;

  /** The page the products are from, counted from 1, from `?page=`. */
  page: number;

  /** The most products on one page. */
  pageSize: number;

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

/* The page a query string names, counted from 1. Anything else is page 1. */
function queryPage(value: unknown): number {
  const page = Number(queryText(value));

  return Number.isInteger(page) && page > 0 ? page : 1;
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
  const filter = { query, status: status === "" ? undefined : (status as ProductStatus) };
  const total = countProducts(filter);
  const page = Math.min(queryPage(req.query.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));

  return {
    title: "Products",
    path: options.path,
    collectionsPath: options.collectionsPath,
    currency: options.currency,
    products: listProducts({ ...filter, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    total,
    page,
    pageSize: PAGE_SIZE,
    query,
    status,
  };
}
