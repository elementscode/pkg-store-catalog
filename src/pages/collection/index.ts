import { Request, Response } from "@elements/app";
import { productCards } from "../../cards";
import { findCollectionByHandle } from "../../collections";
import { authorize, storeCatalogOptions } from "../../configure";
import { CardFilter, CardPage, Collection, StoreCatalogAction } from "../../models";
import { filterFromQuery } from "../../shop-filter";

/* How many cards a collection page starts with, and each "Show more" adds. */
const PAGE_SIZE = 24;

/**
 * What a collection's page shows. filter is the collection with what the
 * address chose, and page is the first page of its cards. shopPath is where
 * the app routes the store's pages.
 */
export interface CollectionData {
  title: string;
  shopPath: string;
  currency: string;
  collection: Collection;
  filter: CardFilter;
  page: CardPage;
  pageSize: number;
}

/**
 * Loads a collection's page for `req.params.handle`. The query's `sort`,
 * `min`, `max` and each `opt.<Name>=a,b` choose the order and the filters.
 * It has a route's signature, so it can call redirect(), throw a not-found
 * error, or set a status, cookie or header.
 *
 * @server
 */
export default function load(req: Request, res: Response): CollectionData {
  authorize(StoreCatalogAction.Shop);

  const options = storeCatalogOptions();
  const collection = findCollectionByHandle(req.params.handle);
  const filter = { ...filterFromQuery(req.query), query: undefined, collectionHandle: collection.handle };

  return {
    title: collection.title,
    shopPath: options.shopPath,
    currency: options.currency,
    collection,
    filter,
    page: productCards({ ...filter, limit: PAGE_SIZE }),
    pageSize: PAGE_SIZE,
  };
}
