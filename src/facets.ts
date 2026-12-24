import { FacetOption, FacetValue } from "./models";

/**
 * One value of one option name among the products a shopper is looking at.
 * colorLike is whether the option it belongs to draws its values as color
 * swatches. count is how many of the products have the value, and position
 * is its lowest place in an option's list of values.
 */
export interface FacetRow {
  name: string;
  colorLike: boolean;
  value: string;
  swatch: string | null;
  count: number;
  position: number;
}

/**
 * How many of the products have an option with this name that is not
 * color-like.
 */
export interface FacetCoverage {
  name: string;
  products: number;
}

/** The kind of scale a value is written on. */
export enum ScaleKind {
  /** A number with a unit, such as "5.5 qt", "10 in" or "13 x 9 in". */
  Measure = "measure",

  /** A letter size, such as "S", "XL" or "2XL". */
  Letter = "letter",

  /** Anything else, such as "Set of 4". */
  Word = "word",
}

/**
 * A value placed on its scale. Two values can be compared when their kind
 * and their unit are equal, and then the lower amount comes first. A word
 * has no amount of its own: words keep the order the merchant gave them.
 */
export interface Scaled {
  kind: ScaleKind;
  unit: string;
  amount: number;
}

/* Each way a unit is written, with the one way it is compared. */
const UNITS: Record<string, string> = {
  "\"": "in",
  inch: "in",
  inches: "in",
  "'": "ft",
  foot: "ft",
  feet: "ft",
  quart: "qt",
  quarts: "qt",
  qts: "qt",
  ounce: "oz",
  ounces: "oz",
  pound: "lb",
  pounds: "lb",
  lbs: "lb",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  cups: "cup",
  pc: "piece",
  pcs: "piece",
  pieces: "piece",
};

const LETTERS = ["xxs", "xs", "s", "m", "l", "xl", "xxl", "xxxl"];

const NUMBER = "\\d+(?:\\.\\d+)?";

/* "5.5 qt", "10in", "12" and "13 x 9 in": numbers joined by "x", then a unit
   or nothing. */
const MEASURE = new RegExp(`^(${NUMBER}(?:\\s*[x×]\\s*${NUMBER})*)\\s*([a-z"'.]*)$`);

/* "2XL" and "3XL" are XXL and XXXL. */
const COUNTED_LETTER = /^([2-3])xl$/;

function letterPlace(text: string): number {
  const counted = COUNTED_LETTER.exec(text);

  if (counted) {
    return LETTERS.indexOf(`${"x".repeat(Number(counted[1]))}l`);
  }

  return LETTERS.indexOf(text);
}

/**
 * Places a value on its scale: a letter size, a number with its unit, or a
 * plain word.
 */
export function scaleOf(value: string): Scaled {
  const text = value.trim().toLowerCase();
  const place = letterPlace(text);
  const measure = MEASURE.exec(text);

  if (place >= 0) {
    return { kind: ScaleKind.Letter, unit: "", amount: place };
  }

  if (!measure) {
    return { kind: ScaleKind.Word, unit: "", amount: 0 };
  }

  const numbers = measure[1].split(/[x×]/).map((each) => Number(each));
  const written = measure[2].replace(/\.$/, "");

  // The written unit is a person's text, so only a unit the table itself
  // lists is looked up: "constructor" is a word, not a member of every object.
  const unit = Object.hasOwn(UNITS, written) ? UNITS[written] : written;

  // "13 x 9 in" is compared with other two-sided sizes, by its area.
  return {
    kind: ScaleKind.Measure,
    unit: numbers.length > 1 ? `${unit}^${numbers.length}` : unit,
    amount: numbers.reduce((product, each) => product * each, 1),
  };
}

/** Whether every value is on one scale: one kind, and one unit of it. */
export function oneScale(values: string[]): boolean {
  const scales = values.map((value) => scaleOf(value));
  const first = scales.at(0);

  return scales.every((each) => each.kind === first?.kind && each.unit === first?.unit);
}

function byScale(a: FacetRow, b: FacetRow): number {
  const left = scaleOf(a.value);
  const right = scaleOf(b.value);

  if (left.kind === ScaleKind.Word) {
    return a.position - b.position || a.value.localeCompare(b.value);
  }

  return left.amount - right.amount || a.value.localeCompare(b.value);
}

function byCount(a: FacetValue, b: FacetValue): number {
  return b.count - a.count || a.value.localeCompare(b.value);
}

/* The rows of one facet as its values, with two rows of one value, from an
   option with swatches and one without, counted as one. */
function valuesOf(rows: FacetRow[]): FacetValue[] {
  const values: FacetValue[] = [];

  for (const row of rows) {
    const same = values.find((each) => each.value === row.value);

    if (same) {
      same.count += row.count;
      same.swatch = same.swatch ?? row.swatch;
    } else {
      values.push({ value: row.value, swatch: row.swatch, count: row.count });
    }
  }

  return values;
}

/**
 * The facets a filter panel offers for the products a shopper is looking
 * at, so that every list of values reads as one list. A facet has the name
 * of its option:
 *
 * - An option with color swatches is a facet under its own name, with the
 *   value most products come in first. "Color", "Glaze" and "Material" are
 *   three facets, so a wood is never listed among the colors.
 * - Any other option is a facet only when two or more products have an
 *   option of that kind, every one of them has this one, and its values are
 *   on one scale: all numbers
 *   of one unit, all letter sizes, or all words. Quarts beside inches, or
 *   "S" beside "10 in", make no facet.
 * - The values of such a facet are in the order of their scale: by amount,
 *   or S before M before L, and words in the merchant's order.
 * - A facet with one value is left out, because it filters nothing.
 *
 * `sized` is how many of the products have an option that is not
 * color-like, and `coverage` how many have each such option.
 */
export function coherentFacets(rows: FacetRow[], coverage: FacetCoverage[], sized: number): FacetOption[] {
  const facets: FacetOption[] = [];
  const swatched = [...new Set(rows.filter((row) => row.colorLike).map((row) => row.name))];

  for (const each of coverage) {
    const own = rows.filter((row) => row.name === each.name);
    const whole = each.products === sized && sized > 1;
    const taken = swatched.includes(each.name);

    if (whole && !taken && own.length > 1 && oneScale(own.map((row) => row.value))) {
      facets.push({ name: each.name, values: valuesOf(own.sort(byScale)) });
    }
  }

  for (const name of swatched) {
    const values = valuesOf(rows.filter((row) => row.name === name)).sort(byCount);

    if (values.length > 1) {
      facets.push({ name, values });
    }
  }

  return facets;
}
