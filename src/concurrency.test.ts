/**
 * These tests commit for real, because they run several database
 * transactions at once on separate connections: inside a test's own
 * transaction there is one connection, and the calls would run one after
 * the other. The file runs while no other test file is running. Every
 * product it adds has a handle that starts with "race-pot-", and purge()
 * deletes those products with their variants and photos.
 *
 * @test tx=false
 */
import { test, equal, db } from "@elements/app";
import { listPhotos, reorderPhotos } from "./photos";
import { listVariants } from "./products";
import { editVariants } from "./rpc";
import { allowAll, makePhoto, makePot } from "./test-catalog";

const RACERS = 8;

/* Deletes everything this file committed. */
function purge(): void {
  db.query`
    delete from storeCatalog.products
    where handle like 'race-pot-%'
  `;
}

/* What one racer did: the value it returned, or the error it threw. */
interface Outcome<T> {
  value?: T;
  error?: Error;
}

/* Runs a racer and keeps its error, so one racer's error does not stop
   the others. */
async function outcomeOf<T>(racer: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { value: await racer() };
  } catch (error) {
    return { error: error as Error };
  }
}

/* Runs racers at the same time, each on its own connection, and returns
   the errors they threw. */
async function errorsOf<T>(racers: (() => Promise<T>)[]): Promise<string[]> {
  const outcomes = await Promise.all(racers.map((racer) => outcomeOf(racer)));

  return outcomes.filter((outcome) => outcome.error).map((outcome) => String(outcome.error));
}

test("store catalog under concurrency", () => {
  test("saves of the variants grid of one product at once all finish", async () => {
    purge();
    allowAll();

    const { product, variants } = makePot("Race Pot");
    const ids = variants.map((variant) => variant.id);

    // Saving a variant writes the variant's row and then its product's row.
    // A save of every row of the grid that has written the first variant
    // and the product, and a save of the last row that has written the
    // last variant, each wait for the other unless both lock the product
    // first.
    const errors = await errorsOf(Array.from({ length: RACERS }, (unused, at) => {
      const priceCents = 10000 + at;
      const rows = at % 2 === 0 ? ids : [ids[ids.length - 1]];

      return async () => editVariants(product.id, rows.map((id) => ({ id, priceCents })));
    }));

    const prices = listVariants(product.id).map((variant) => variant.priceCents);

    equal(errors, []);
    equal(prices.every((priceCents) => priceCents >= 10000 && priceCents < 10000 + RACERS), true, String(prices));
    equal(new Set(prices.slice(0, -1)).size, 1, "the rows of one save of the grid have its price");
    purge();
  });

  test("two orders of the photos of one product, saved at once, all finish", async () => {
    purge();
    allowAll();

    const { product } = makePot("Race Pot");
    const forward = [1, 2, 3, 4, 5, 6].map((number) => makePhoto(product.id, `Photo ${number}`).id);
    const backward = [...forward].reverse();

    // Each call writes every photo in one database transaction. Written in
    // the order given, a call that holds the first photo and a call that
    // holds the last each wait for the other.
    const errors = await errorsOf(Array.from({ length: RACERS }, (unused, at) => {
      return async () => reorderPhotos(product.id, at % 2 === 0 ? forward : backward);
    }));

    const ordered = listPhotos(product.id).map((photo) => photo.id);

    equal(errors, []);
    equal([forward.join(), backward.join()].includes(ordered.join()), true, "the photos are in one caller's order");
    purge();
  });

  test("this file leaves nothing behind", () => {
    purge();

    equal(db.query`
      select id
      from storeCatalog.products
      where handle like 'race-pot-%'
    `.length, 0);
  });
});
