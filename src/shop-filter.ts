import { CARD_SORTS, CardFilter, CardSort } from "./models";

/** A request's query: each name with its value, or its values when it is given twice. */
export type Query = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value.at(0) ?? "";
  }

  return value ?? "";
}

/* An amount typed in whole currency units, such as "148" or "148.50", as
   cents. Undefined for text that is not an amount. */
function centsOf(text: string): number | undefined {
  const amount = Number(text);

  if (text.trim() === "" || !Number.isFinite(amount) || amount < 0) {
    return undefined;
  }

  return Math.round(amount * 100);
}

/** The most characters of a search a filter keeps. A longer search is cut. */
export const MOST_QUERY = 200;

/** The most characters of an option's name, of a value and of a collection's handle. */
export const MOST_NAME = 100;

/** The most options a filter names. Further options are left out. */
export const MOST_OPTIONS = 10;

/** The most values a filter ticks for one option. Further values are left out. */
export const MOST_VALUES = 50;

/** The most cards one call returns, and the most product ids a filter lists. */
export const MOST_CARDS = 96;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Sets a member of a record as the record's own, whatever its name is, so
   an option named "__proto__" is a member like any other and changes
   nothing else about the object. */
function setOwn<T>(record: Record<string, T>, name: string, value: T): void {
  Object.defineProperty(record, name, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/* A whole number of cents, 0 or more, or undefined for anything else. */
function centsOrNone(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/* A text of at most MOST_NAME characters that is not empty, or undefined. */
function nameOrNone(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" && value.length <= MOST_NAME ? value : undefined;
}

/* The ticked values of each option, within the bounds: the first
   MOST_OPTIONS options whose name is a name, each with its first
   MOST_VALUES values that are names. */
function optionValuesOf(given: unknown): Record<string, string[]> | undefined {
  const kept: Record<string, string[]> = {};
  let count = 0;

  if (typeof given !== "object" || given === null || Array.isArray(given)) {
    return undefined;
  }

  for (const name of Object.keys(given)) {
    const values: unknown = (given as Record<string, unknown>)[name];

    if (count >= MOST_OPTIONS) {
      break;
    }

    if (nameOrNone(name) === undefined || !Array.isArray(values)) {
      continue;
    }

    const names = values.slice(0, MOST_VALUES).filter((each) => nameOrNone(each) !== undefined);

    if (names.length > 0) {
      setOwn(kept, name, names as string[]);
      count += 1;
    }
  }

  return count > 0 ? kept : undefined;
}

/**
 * A filter with only the members a filter has, each within its bounds, for
 * a filter that came from a browser. A search is cut to MOST_QUERY
 * characters. A handle, an option's name and a value are at most MOST_NAME
 * characters, and a filter keeps MOST_OPTIONS options and MOST_VALUES values
 * of each. A price is a whole number of cents, 0 or more. `limit` is from 1
 * to MOST_CARDS, `offset` is a whole number, 0 or more, and `productIds`
 * are at most MOST_CARDS ids. A member that is anything else is left out.
 */
export function boundedFilter(given: unknown): CardFilter {
  const filter: CardFilter = {};
  const raw = (typeof given === "object" && given !== null ? given : {}) as Record<string, unknown>;
  const query = typeof raw.query === "string" ? raw.query.slice(0, MOST_QUERY).trim() : "";
  const optionValues = optionValuesOf(raw.optionValues);

  if (nameOrNone(raw.collectionHandle) !== undefined) {
    filter.collectionHandle = nameOrNone(raw.collectionHandle);
  }

  if (query !== "") {
    filter.query = query;
  }

  if (optionValues !== undefined) {
    filter.optionValues = optionValues;
  }

  if (centsOrNone(raw.minPriceCents) !== undefined) {
    filter.minPriceCents = centsOrNone(raw.minPriceCents);
  }

  if (centsOrNone(raw.maxPriceCents) !== undefined) {
    filter.maxPriceCents = centsOrNone(raw.maxPriceCents);
  }

  if (CARD_SORTS.includes(raw.sort as CardSort)) {
    filter.sort = raw.sort as CardSort;
  }

  if (centsOrNone(raw.limit) !== undefined) {
    filter.limit = Math.min(Math.max(1, raw.limit as number), MOST_CARDS);
  }

  if (centsOrNone(raw.offset) !== undefined) {
    filter.offset = raw.offset as number;
  }

  if (Array.isArray(raw.productIds)) {
    filter.productIds = raw.productIds
      .slice(0, MOST_CARDS)
      .filter((id) => typeof id === "string" && id.length === 36 && UUID.test(id));
  }

  return filter;
}

/**
 * The filter a store page's address asks for: `q` is the search, `sort` the
 * order, `min` and `max` a price range in whole currency units, and each
 * `opt.<Name>=a,b` the ticked values of one option. The filter is within
 * the bounds of boundedFilter.
 */
export function filterFromQuery(query: Query): CardFilter {
  const filter: CardFilter = {};
  const sort = CARD_SORTS.find((each) => each === first(query.sort));
  const optionValues: Record<string, string[]> = {};

  if (first(query.q).trim() !== "") {
    filter.query = first(query.q).trim();
  }

  if (sort && sort !== CardSort.Featured) {
    filter.sort = sort;
  }

  if (centsOf(first(query.min)) !== undefined) {
    filter.minPriceCents = centsOf(first(query.min));
  }

  if (centsOf(first(query.max)) !== undefined) {
    filter.maxPriceCents = centsOf(first(query.max));
  }

  for (const [name, value] of Object.entries(query)) {
    const values = first(value).split(",").filter((each) => each !== "");

    if (name.startsWith("opt.") && name.length > 4 && values.length > 0) {
      setOwn(optionValues, name.slice(4), values);
    }
  }

  if (Object.keys(optionValues).length > 0) {
    filter.optionValues = optionValues;
  }

  return boundedFilter(filter);
}

function unitsOf(cents: number): string {
  return String(cents / 100);
}

/**
 * The query of the address that asks for a filter, with its "?", or "" for
 * a filter that asks for nothing. It is what filterFromQuery reads back.
 */
export function filterToQuery(filter: CardFilter): string {
  const params = new URLSearchParams();

  if (filter.query) {
    params.set("q", filter.query);
  }

  if (filter.sort && filter.sort !== CardSort.Featured) {
    params.set("sort", filter.sort);
  }

  if (filter.minPriceCents !== undefined) {
    params.set("min", unitsOf(filter.minPriceCents));
  }

  if (filter.maxPriceCents !== undefined) {
    params.set("max", unitsOf(filter.maxPriceCents));
  }

  for (const [name, values] of Object.entries(filter.optionValues ?? {})) {
    if (values.length > 0) {
      params.set(`opt.${name}`, values.join(","));
    }
  }

  const text = params.toString();

  return text === "" ? "" : `?${text}`;
}
