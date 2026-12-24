import { Request, Response } from "@elements/app";
import { productCards } from "../../cards";
import { listCollections } from "../../collections";
import { authorize, storeCatalogOptions } from "../../configure";
import { CardFilter, CardLinks, CardPage, StoreCatalogAction } from "../../models";
import { filterFromQuery } from "../../shop-filter";

/* How many cards a search starts with, and each "Show more" adds. */
const PAGE_SIZE = 24;

/* The most collections a search with nothing to show links to. */
const MOST_LINKS = 8;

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
  currency: string;
  query: string;
  filter: CardFilter;
  page: CardPage;
  pageSize: number;

  /**
   * Collections to browse, in the merchant's order, when the search shows
   * no products: before a search and when nothing matches. Empty otherwise.
   */
  collections: BrowseLink[];
}

/** A collection a search page with no products links to. */
export interface BrowseLink {
  title: string;
  handle: string;
}

/**
 * The links the search page takes from the app: the store's page of a
 * product and of a collection, each by its handle, and a photo. The search
 * form loads the page it is on again with `?q=`, so it needs no link.
 * `collection` is null in an app that does not route the collection page:
 * a search with nothing to show then lists no collections.
 */
export interface SearchLinks extends CardLinks {
  collection: ((handle: string) => string) | null;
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
  const page = query === "" ? NO_CARDS : productCards({ ...filter, limit: PAGE_SIZE });

  return {
    title: query === "" ? "Search" : `Search: ${query}`,
    currency: options.currency,
    query,
    filter,
    page,
    pageSize: PAGE_SIZE,
    collections: page.total === 0 ? browseLinks() : [],
  };
}

/* The collections that hold a product, for a search with nothing to show. */
function browseLinks(): BrowseLink[] {
  return listCollections()
    .filter((collection) => collection.productCount > 0)
    .slice(0, MOST_LINKS)
    .map((collection) => ({ title: collection.title, handle: collection.handle }));
}
