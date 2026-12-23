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

/**
 * The filter a store page's address asks for: `q` is the search, `sort` the
 * order, `min` and `max` a price range in whole currency units, and each
 * `opt.<Name>=a,b` the ticked values of one option.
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
      optionValues[name.slice(4)] = values;
    }
  }

  if (Object.keys(optionValues).length > 0) {
    filter.optionValues = optionValues;
  }

  return filter;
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
