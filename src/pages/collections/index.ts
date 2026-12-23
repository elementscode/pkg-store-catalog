import { Request, Response } from "@elements/app";
import { authorize, storeCatalogOptions } from "../../configure";
import { ProductStatus, StoreCatalogAction } from "../../models";
import { listProducts } from "../../products";
import { CollectionsState, collectionsState } from "../../collections";

/* The most products the editor offers to add to a collection. */
const MOST_PRODUCTS = 2000;

/** A product as the collection editor names it. */
export interface CollectionProduct {
  id: string;
  title: string;
  status: ProductStatus;
}

/**
 * What the collections page shows. path is where the app routes the
 * merchant's pages and shopPath where it routes the store's.
 */
export interface CollectionsData {
  title: string;
  path: string;
  shopPath: string;

  /** Every collection, and the ids of each one's products in order. */
  state: CollectionsState;

  /** Every product a collection can hold, in any status. */
  products: CollectionProduct[];
}

/**
 * Loads the collections and the products they can hold. It has a route's
 * signature, so it can call redirect(), throw a not-found error, or set a
 * status, cookie or header.
 *
 * @server
 */
export default function load(req: Request, res: Response): CollectionsData {
  authorize(StoreCatalogAction.ManageCollections);

  const options = storeCatalogOptions();

  const products = listProducts({ limit: MOST_PRODUCTS }).map((row) => {
    return { id: row.id, title: row.title, status: row.status };
  });

  return {
    title: "Collections",
    path: options.path,
    shopPath: options.shopPath,
    state: collectionsState(),
    products,
  };
}
