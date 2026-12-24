import { AuthError, ForbiddenError, Request, Response, session, test, assert, equal, throws } from "@elements/app";
import * as rpcs from "./rpc";
import { listCollections } from "./collections";
import { configure } from "./configure";
import { ProductStatus, StoreCatalogAction } from "./models";
import collectionLoad from "./pages/collection";
import collectionsLoad from "./pages/collections";
import productLoad from "./pages/product";
import productEditorLoad from "./pages/product-editor";
import productsLoad from "./pages/products";
import searchLoad from "./pages/search";
import { countProducts } from "./products";
import servePhoto from "./photo-route";
import {
  deleteCollection,
  deletePhoto,
  editCollection,
  editOptions,
  editPhoto,
  editProduct,
  editSpecs,
  editVariants,
  orderPhotos,
  shopCards,
  uploadPhotos,
} from "./rpc";
import { NO_ID, allowAll, unique } from "./test-catalog";

/* A request for a product, collection or photo no row has. A refused
   function throws before it reads it. */
const REQUEST = {
  params: { handle: "no-such-handle", id: "new" },
  query: {},
  headers: {},
} as unknown as Request;

const RESPONSE = { setHeader: () => {}, end: () => {} } as unknown as Response;

const ACTIONS = [
  StoreCatalogAction.Shop,
  StoreCatalogAction.Read,
  StoreCatalogAction.ManageProducts,
  StoreCatalogAction.ManageCollections,
];

/* Every function a browser can reach, under the action it passes to the
   authorize hook. */
const GUARDED: Record<StoreCatalogAction, Record<string, () => unknown>> = {
  [StoreCatalogAction.Shop]: {
    "collection load": () => collectionLoad(REQUEST, RESPONSE),
    "product load": () => productLoad(REQUEST, RESPONSE),
    "search load": () => searchLoad(REQUEST, RESPONSE),
    "photo route": () => servePhoto(REQUEST, RESPONSE),
    shopCards: () => shopCards({}),
  },

  [StoreCatalogAction.Read]: {
    "products load": () => productsLoad(REQUEST, RESPONSE),
  },

  [StoreCatalogAction.ManageProducts]: {
    "product-editor load": () => productEditorLoad(REQUEST, RESPONSE),
    editProduct: () => editProduct({ title: `Refused ${unique()}` }),
    editOptions: () => editOptions(NO_ID, []),
    editVariants: () => editVariants(NO_ID, []),
    editSpecs: () => editSpecs(NO_ID, []),
    uploadPhotos: () => uploadPhotos({ productId: NO_ID, files: [] }),
    orderPhotos: () => orderPhotos(NO_ID, []),
    editPhoto: () => editPhoto({ id: NO_ID, alt: "", optionValueId: null }),
    deletePhoto: () => deletePhoto(NO_ID),
  },

  [StoreCatalogAction.ManageCollections]: {
    "collections load": () => collectionsLoad(REQUEST, RESPONSE),
    editCollection: () => editCollection({ title: `Refused ${unique()}`, productIds: [] }),
    deleteCollection: () => deleteCollection(NO_ID),
  },
};

/* One call of each action that returns when the hook allows it. */
const ALLOWED: Record<StoreCatalogAction, () => unknown> = {
  [StoreCatalogAction.Shop]: () => shopCards({ productIds: [] }),
  [StoreCatalogAction.Read]: () => productsLoad(REQUEST, RESPONSE),
  [StoreCatalogAction.ManageProducts]: () => deletePhoto(NO_ID),
  [StoreCatalogAction.ManageCollections]: () => collectionsLoad(REQUEST, RESPONSE),
};

/* Configures the catalog with a hook that refuses one action and allows
   the other three. */
function refuse(refused: StoreCatalogAction): void {
  session.login(crypto.randomUUID());

  configure({}, {
    authorize: (action) => {
      if (action === refused) {
        throw new ForbiddenError(`refused ${StoreCatalogAction[action]}`);
      }

      return true;
    },
  });
}

/* Checks that a hook which refuses one action refuses every function of
   that action, and no function of another action. */
function refusesOnly(refused: StoreCatalogAction): void {
  refuse(refused);

  for (const [name, call] of Object.entries(GUARDED[refused])) {
    const err = throws(call);

    assert(err instanceof ForbiddenError, `${name} threw ${err}`);
    equal(err.message, `refused ${StoreCatalogAction[refused]}`);
  }

  for (const action of ACTIONS) {
    if (action !== refused) {
      ALLOWED[action]();
    }
  }
}

/* How many products and collections there are, to see that nothing was written. */
function rowCount(): number {
  return countProducts() + listCollections().length;
}

/* Calls every guarded function and returns the names of those that were
   not refused: with a ForbiddenError, or with an AuthError when nobody is
   signed in. */
async function notRefused(): Promise<string[]> {
  const allowed: string[] = [];

  for (const action of ACTIONS) {
    for (const [name, call] of Object.entries(GUARDED[action])) {
      let refused = false;

      try {
        await call();
      } catch (error) {
        refused = error instanceof ForbiddenError || error instanceof AuthError;
      }

      if (!refused) {
        allowed.push(name);
      }
    }
  }

  return allowed;
}

test("authorize", () => {
  test("a hook that refuses Shop refuses the store's pages, cards and photos and nothing else", () => {
    refusesOnly(StoreCatalogAction.Shop);
  });

  test("a hook that refuses Read refuses the merchant's product list and nothing else", () => {
    refusesOnly(StoreCatalogAction.Read);
  });

  test("a hook that refuses ManageProducts refuses the editor and every product write and nothing else", () => {
    refusesOnly(StoreCatalogAction.ManageProducts);
  });

  test("a hook that refuses ManageCollections refuses the collections page and its save and nothing else", () => {
    refusesOnly(StoreCatalogAction.ManageCollections);
  });

  test("with no hook, every function of every action refuses", async () => {
    configure();

    equal(await notRefused(), []);
  });

  test("a hook that returns nothing is refused, and nothing is written", async () => {
    allowAll();

    const before = rowCount();

    configure({}, { authorize: (() => {}) as unknown as () => boolean });

    equal(await notRefused(), []);

    allowAll();

    equal(rowCount(), before);
  });

  test("an async hook that returns true is allowed", async () => {
    let asked = 0;

    session.login(crypto.randomUUID());

    configure({}, {
      authorize: async () => {
        await Promise.resolve();
        asked++;

        return true;
      },
    });

    for (const action of ACTIONS) {
      await ALLOWED[action]();
    }

    const product = await editProduct({ title: `Allowed ${unique()}` });

    equal(asked, ACTIONS.length + 1);
    equal(product.status, ProductStatus.Draft);
  });

  test("an async hook that returns false is refused, and nothing is written", async () => {
    allowAll();

    const before = rowCount();

    configure({}, {
      authorize: async () => {
        await Promise.resolve();

        return false;
      },
    });

    equal(await notRefused(), []);

    allowAll();

    equal(rowCount(), before);
  });

  test("an async hook that rejects after a wait refuses every function, and nothing is written", async () => {
    allowAll();

    const before = rowCount();

    // A hook that reads the user's roles from the database answers late.
    configure({}, {
      authorize: async () => {
        await Promise.resolve();

        throw new ForbiddenError();
      },
    });

    equal(await notRefused(), []);

    allowAll();

    equal(rowCount(), before);
  });

  test("a missing hook is refused with how to pass one, and a hook's refusal with no message", () => {
    session.login(crypto.randomUUID());
    configure();

    const missing = throws(() => productsLoad(REQUEST, RESPONSE));

    configure({}, { authorize: () => false });

    const refused = throws(() => productsLoad(REQUEST, RESPONSE));

    assert(missing instanceof ForbiddenError);
    assert(missing.message.includes("pass an authorize function to storeCatalog.configure()"), missing.message);
    assert(refused instanceof ForbiddenError);
    assert(!refused.message.includes("storeCatalog.configure"), refused.message);
  });

  test("a hook's AuthError passes through unchanged, for a shopper who is signed out and for a user", () => {
    configure({}, {
      authorize: () => {
        throw new AuthError();
      },
    });

    assert(throws(() => shopCards({})) instanceof AuthError);

    session.login(crypto.randomUUID());

    assert(throws(() => productsLoad(REQUEST, RESPONSE)) instanceof AuthError);
    assert(!(throws(() => productsLoad(REQUEST, RESPONSE)) instanceof ForbiddenError));
  });

  test("with nobody signed in and a hook that allows everyone, only the Shop functions answer, and nothing is written", async () => {
    allowAll();

    const before = rowCount();
    const asked: StoreCatalogAction[] = [];

    session.logout();

    configure({}, {
      authorize: (action) => {
        asked.push(action);

        return true;
      },
    });

    const named = ACTIONS.flatMap((action) => Object.keys(GUARDED[action]));

    // Every @rpc function of the package is in the table, so a new one
    // cannot be left out of this test.
    for (const name of Object.keys(rpcs)) {
      assert(named.includes(name), `${name} is an rpc this test does not call`);
    }

    for (const action of ACTIONS) {
      if (action === StoreCatalogAction.Shop) {
        continue;
      }

      for (const [name, call] of Object.entries(GUARDED[action])) {
        let error: unknown = null;

        try {
          await call();
        } catch (thrown) {
          error = thrown;
        }

        assert(error instanceof AuthError, `${name} threw ${error}`);
      }
    }

    // The hook was asked about no action of the merchant's.
    equal(asked, []);

    // A shopper with no account still gets the store's cards.
    equal(shopCards({ productIds: [] }).cards, []);
    equal(asked, [StoreCatalogAction.Shop]);

    allowAll();

    equal(rowCount(), before);
  });
});
