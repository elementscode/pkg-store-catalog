import { Request, Response } from "@elements/app";
import { productCards } from "../../cards";
import { authorize, storeCatalogOptions } from "../../configure";
import { CardFilter, CardPage, StoreCatalogAction } from "../../models";
import { filterFromQuery } from "../../shop-filter";

/* How many cards a search starts with, and each "Show more" adds. */
const PAGE_SIZE = 24;

const NO_CARDS: CardPage = {
  cards: [],
  total: 0,
  facets: { options: [], minPriceCents: 0, maxPriceCents: 0 },
};

/**
 * What the search page shows. query is what the shopper searched for, ""
 * before a search. filter is the search with what the address chose, and
 * page is the first page of its cards.
 */
export interface SearchData {
  title: string;
  shopPath: string;
  currency: string;
  query: string;
  filter: CardFilter;
  page: CardPage;
  pageSize: number;
}

/**
 * Loads the search page for the query's `q`. The query's `sort`, `min`,
 * `max` and each `opt.<Name>=a,b` choose the order and the filters. It has
 * a route's signature, so it can call redirect(), throw a not-found error,
 * or set a status, cookie or header.
 *
 * @server
 */
export default function load(req: Request, res: Response): SearchData {
  authorize(StoreCatalogAction.Shop);

  const options = storeCatalogOptions();
  const filter = filterFromQuery(req.query);
  const query = filter.query ?? "";

  return {
    title: query === "" ? "Search" : `Search: ${query}`,
    shopPath: options.shopPath,
    currency: options.currency,
    query,
    filter,
    page: query === "" ? NO_CARDS : productCards({ ...filter, limit: PAGE_SIZE }),
    pageSize: PAGE_SIZE,
  };
}
