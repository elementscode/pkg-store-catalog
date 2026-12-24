import { Request, Response } from "@elements/app";
import { authorize } from "../../configure";
import { ProductStatus, StoreCatalogAction } from "../../models";
import { listProducts } from "../../products";
import { COLLECTIONS_PAGE_SIZE, CollectionsState, collectionsPage } from "../../collections";

/* The most products the editor offers to add to a collection. */
const MOST_PRODUCTS = 2000;

/** A product as the collection editor names it. */
export interface CollectionProduct {
  id: string;
  title: string;
  status: ProductStatus;
}

/**
 * The links the collections page takes from the app: the products page,
 * and the store's page of a collection, by its handle. The page of the
 * list is a query string on the page's own address, so it needs no link.
 * `storeCollection` is null in an app that does not route the store's
 * collection page: each row then shows the collection's handle with no link.
 */
export interface CollectionsLinks {
  products: string;
  storeCollection: ((handle: string) => string) | null;
}

/** What the collections page shows. */
export interface CollectionsData {
  title: string;

  /**
   * One page of the collections, from `?page=`, with how many there are in
   * all, and the ids of each one's products in order.
   */
  state: CollectionsState;

  /** Every product a collection can hold, in any status. */
  products: CollectionProduct[];
}

/* The page a query string names, counted from 1. Anything else is page 1. */
function queryPage(value: unknown): number {
  const page = Number(Array.isArray(value) ? value[0] : value);

  return Number.isInteger(page) && page > 0 ? page : 1;
}

/**
 * Loads one page of the collections and the products they can hold. It has
 * a route's signature, so it can call redirect(), throw a not-found error,
 * or set a status, cookie or header.
 *
 * @server
 */
export default function load(req: Request, res: Response): CollectionsData {
  authorize(StoreCatalogAction.ManageCollections);

  const products = listProducts({ limit: MOST_PRODUCTS }).map((row) => {
    return { id: row.id, title: row.title, status: row.status };
  });

  return {
    title: "Collections",
    state: collectionsPage(queryPage(req.query.page), COLLECTIONS_PAGE_SIZE),
    products,
  };
}
