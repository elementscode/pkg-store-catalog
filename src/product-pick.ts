import { ADD_EVENT, AddDetail, CardPhoto, Photo, ProductOption, ValueStock, Variant } from "./models";

/**
 * Dispatches the bubbling `store-catalog:add` event on `target` and waits
 * until every promise a listener passed to `detail.waitUntil` has settled.
 * It returns how many promises were passed, so a caller knows whether
 * anything heard the event. When one of them rejects, it throws that
 * promise's reason after all have settled. With none passed it returns at
 * once.
 */
export async function dispatchAdd(
  target: EventTarget,
  variantId: string,
  quantity: number,
): Promise<number> {
  const waiting: Promise<unknown>[] = [];

  const detail: AddDetail = {
    variantId,
    quantity,
    waitUntil: (promise) => {
      waiting.push(promise);
    },
  };

  target.dispatchEvent(new CustomEvent(ADD_EVENT, { detail, bubbles: true }));

  const settled = await Promise.allSettled(waiting);
  const refused = settled.find((each) => each.status === "rejected");

  if (refused) {
    throw (refused as PromiseRejectedResult).reason;
  }

  return settled.length;
}

/** The parts of a product a shopper picks a variant from. */
export interface Pickable {
  options: ProductOption[];
  variants: Variant[];
  availability: Record<string, number | null>;
  lowStockAt: number;
}

/**
 * The variant that has every picked value, or undefined when no variant
 * does. `selected` holds the picked value's id by option id.
 */
export function variantOf(product: Pickable, selected: Record<string, string>): Variant | undefined {
  return product.variants.find((variant) => {
    return product.options.every((option) => variant.optionValueIds.includes(selected[option.id]));
  });
}

/** How many of a variant can be bought, or null when nothing counts it. */
export function availableOf(product: Pickable, variant: Variant | undefined): number | null {
  if (!variant) {
    return 0;
  }

  return product.availability[variant.id] ?? null;
}

/** Whether a variant is in stock, low, or sold out. A missing variant is sold out. */
export function stockOf(product: Pickable, variant: Variant | undefined): ValueStock {
  const available = availableOf(product, variant);

  if (available === null) {
    return ValueStock.InStock;
  }

  if (available <= 0) {
    return ValueStock.SoldOut;
  }

  return available <= product.lowStockAt ? ValueStock.Low : ValueStock.InStock;
}

/**
 * What a page picks before the shopper does: the values of the first
 * variant that can be bought, or of the first variant when none can.
 */
export function firstSelection(product: Pickable): Record<string, string> {
  const inStock = product.variants.find((variant) => stockOf(product, variant) !== ValueStock.SoldOut);
  const variant = inStock ?? product.variants.at(0);
  const selected: Record<string, string> = {};

  for (const option of product.options) {
    const value = option.values.find((each) => variant?.optionValueIds.includes(each.id));

    selected[option.id] = value?.id ?? option.values.at(0)?.id ?? "";
  }

  return selected;
}

/**
 * What a page picks when its address names a variant: the values of that
 * variant. With no id, or the id of no variant of the product, it is what
 * `firstSelection` picks.
 */
export function selectionOf(product: Pickable, variantId: string | null): Record<string, string> {
  const variant = product.variants.find((each) => each.id === variantId);

  if (!variant) {
    return firstSelection(product);
  }

  const selected: Record<string, string> = {};

  for (const option of product.options) {
    selected[option.id] = option.values.find((each) => variant.optionValueIds.includes(each.id))?.id ?? "";
  }

  return selected;
}

/**
 * The stock of every option value, by value id, given the rest of what is
 * picked: the stock of the variant the shopper would have by picking it.
 */
export function valueStocks(product: Pickable, selected: Record<string, string>): Record<string, ValueStock> {
  const stocks: Record<string, ValueStock> = {};

  for (const option of product.options) {
    for (const value of option.values) {
      stocks[value.id] = stockOf(product, variantOf(product, { ...selected, [option.id]: value.id }));
    }
  }

  return stocks;
}

/** What a page says about a variant's stock: "In stock", "Only 3 left", "Sold out". */
export function stockMessage(product: Pickable, variant: Variant | undefined): string {
  switch (stockOf(product, variant)) {
    case ValueStock.SoldOut:
      return "Sold out";

    case ValueStock.Low:
      return `Only ${availableOf(product, variant)} left`;

    default:
      return "In stock";
  }
}

/**
 * The photos a gallery shows for a variant: the photos of the variant and
 * of its option values first, then the photos tied to nothing. Photos of
 * another color are left out. A product with none of those shows them all.
 */
export function photosFor(photos: Photo[], variant: Variant | undefined): CardPhoto[] {
  const own = photos.filter((photo) => {
    const ofVariant = photo.variantId !== null && photo.variantId === variant?.id;
    const ofValue = photo.optionValueId !== null && variant?.optionValueIds.includes(photo.optionValueId);

    return ofVariant || ofValue;
  });

  const shared = photos.filter((photo) => photo.variantId === null && photo.optionValueId === null);
  const shown = [...own, ...shared];

  return shown.length > 0 ? shown : photos;
}
