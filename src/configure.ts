import { ForbiddenError } from "@elements/app";
import { StoreCatalogAction } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.storeCatalog`.
 */
export interface StoreCatalogOptions {
  /** The path the app routes the merchant's pages under. Links in those pages start with it. */
  path?: string;

  /**
   * The path the app routes the collections page at. Left out, it is
   * `${path}/collections`.
   */
  collectionsPath?: string;

  /**
   * The path the app routes the store's pages under, "" for the root. A
   * product is at `${shopPath}/products/:handle`, a collection at
   * `${shopPath}/collections/:handle` and search at `${shopPath}/search`.
   */
  shopPath?: string;

  /** The path the app routes the photo route under. A photo is at `${photoPath}/:id`. */
  photoPath?: string;

  /** The currency every price is written in. */
  currency?: string;

  /**
   * A variant with this many or fewer left is shown as low in stock, with
   * the number. It applies only to variants the `availability` hook counts.
   */
  lowStockAt?: number;
}

/** Functions the app passes to the catalog. */
export interface StoreCatalogHooks {
  /**
   * Decides whether the current session may take an action in the catalog.
   * It allows the action only by returning `true`. Anything else it returns
   * refuses, and so does a throw. It may throw `AuthError` to send a
   * signed-out person to sign in. Every page's load, every `@rpc` function
   * and the photo route call it first with the action they perform. With no
   * `authorize` passed, they refuse. The store's own pages pass `Shop`: an
   * app that lets signed-out visitors shop returns `true` for it.
   */
  authorize?: (action: StoreCatalogAction) => boolean | Promise<boolean>;

  /**
   * Returns how many of each variant can be bought now, by variant id. A
   * variant left out of the answer is in stock. With no `availability`
   * passed, every variant is in stock.
   */
  availability?: (variantIds: string[]) => Record<string, number> | Promise<Record<string, number>>;
}

const DEFAULTS: Required<StoreCatalogOptions> = {
  path: "/products",
  collectionsPath: "/products/collections",
  shopPath: "",
  photoPath: "/photos",
  currency: "USD",
  lowStockAt: 5,
};

let options: Required<StoreCatalogOptions> = DEFAULTS;

let hooks: StoreCatalogHooks = {};

/**
 * Sets the catalog's options and hooks. Call it in the app's
 * setup/packages.ts, which the web server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: StoreCatalogOptions, fns?: StoreCatalogHooks): void {
  options = { ...DEFAULTS, ...opts };
  options.collectionsPath = opts?.collectionsPath || `${options.path}/collections`;
  hooks = { ...fns };
}

/** @server */
export function storeCatalogOptions(): Required<StoreCatalogOptions> {
  return options;
}

/**
 * Throws unless the app's `authorize` hook returns `true` for the action.
 * No hook, and any other answer, refuses. A caller writes
 * `authorize(StoreCatalogAction.Read)`, and the build calls authorizeAsync
 * and awaits it, so a hook that reads the user's roles from the database
 * refuses before anything is loaded or written.
 *
 * @server
 * @redirect to=authorizeAsync
 */
export function authorize(action: StoreCatalogAction): void {
  throw new Error("@elements/store-catalog: authorize() is called through authorizeAsync().");
}

/** @server */
export async function authorizeAsync(action: StoreCatalogAction): Promise<void> {
  if (!hooks.authorize) {
    throw new ForbiddenError(
      "@elements/store-catalog: pass an authorize function to storeCatalog.configure() to allow access.",
    );
  }

  if ((await hooks.authorize(action)) !== true) {
    throw new ForbiddenError();
  }
}

/**
 * How many of each variant can be bought now, from the app's `availability`
 * hook. A variant the hook does not name, and every variant when there is no
 * hook, has null: it is in stock and nothing counts it. The build calls
 * availabilityOfAsync and awaits it.
 *
 * @server
 * @redirect to=availabilityOfAsync
 */
export function availabilityOf(variantIds: string[]): Record<string, number | null> {
  throw new Error("@elements/store-catalog: availabilityOf() is called through availabilityOfAsync().");
}

/** @server */
export async function availabilityOfAsync(variantIds: string[]): Promise<Record<string, number | null>> {
  const known: Record<string, number> = {};

  if (hooks.availability && variantIds.length > 0) {
    Object.assign(known, await hooks.availability(variantIds));
  }

  const result: Record<string, number | null> = {};

  for (const variantId of variantIds) {
    const count = known[variantId];

    result[variantId] = typeof count === "number" ? count : null;
  }

  return result;
}
