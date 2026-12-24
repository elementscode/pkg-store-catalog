import { ValidationError, test, assert, equal, throws } from "@elements/app";
import {
  COLLECTIONS_PAGE_SIZE,
  collectionProductIds,
  collectionsPage,
  listCollections,
  saveCollection,
  setCollectionProducts,
} from "./collections";
import { OptionInput } from "./models";
import { countProducts, doomedVariants, findProduct, listOptions, listVariants, setOptions } from "./products";
import { deleteCollection, editCollection, editOptions, editProduct } from "./rpc";
import { NO_ID, SIZE_AND_COLOR, allowAll, makePot, makeProduct, unique } from "./test-catalog";

/* The pot's options with the 5.5 qt size taken away. */
const SMALL_ONLY: OptionInput[] = [
  { name: "Size", values: [{ value: "3.5 qt" }] },
  SIZE_AND_COLOR[1],
];

/* The pot's options with a third size added. */
const THREE_SIZES: OptionInput[] = [
  { name: "Size", values: [{ value: "3.5 qt" }, { value: "5.5 qt" }, { value: "7 qt" }] },
  SIZE_AND_COLOR[1],
];

function prices(productId: string): Record<string, number> {
  const byTitle: Record<string, number> = {};

  for (const variant of listVariants(productId)) {
    byTitle[variant.title] = variant.priceCents;
  }

  return byTitle;
}

test("the product editor's saves", () => {
  test("editProduct reads the editor's fields and no other member of the browser's object", () => {
    allowAll();

    const past = new Date("2001-02-03T00:00:00Z");
    const sent = { title: `Dated ${unique()}`, vendor: "Kiln", at: past, publishedAt: past, id: undefined };
    const created = editProduct(sent as unknown as Parameters<typeof editProduct>[0]);
    const changed = editProduct({ id: created.id, description: "Glazed." });

    assert(created.createdAt.getTime() > past.getTime() + 1000, "the product is dated now, not when the browser said");
    equal(created.vendor, "Kiln");
    equal(changed.vendor, "Kiln");
    equal(changed.title, created.title);
    equal(changed.description, "Glazed.");
  });

  test("saving options also saves the edits typed into variants that stay", () => {
    allowAll();

    const { product, variants } = makePot();
    const sku = `POT-${unique()}`;

    const answer = editOptions(product.id, THREE_SIZES, [
      { id: variants[0].id, priceCents: 12900, compareAtCents: 14800 },
      { id: variants[3].id, sku, weightGrams: 4100 },
    ]);

    const saved = answer.detail?.variants ?? [];

    equal(answer.lost, []);
    equal(saved.length, 6);
    equal(saved.find((each) => each.id === variants[0].id)?.priceCents, 12900);
    equal(saved.find((each) => each.id === variants[0].id)?.compareAtCents, 14800);
    equal(saved.find((each) => each.id === variants[3].id)?.sku, sku);
    equal(saved.find((each) => each.id === variants[3].id)?.weightGrams, 4100);
    equal(prices(product.id)["3.5 qt / Moss"], 12900, "the price is stored, not only answered");
    equal(prices(product.id)["3.5 qt / Clay"], 14800, "a variant with no edit keeps its price");
  });

  test("options that remove a variant with an unsaved edit write nothing and name the variant", () => {
    allowAll();

    const { product, variants } = makePot();
    const before = prices(product.id);

    // variants[2] and variants[3] are the 5.5 qt ones, which SMALL_ONLY removes.
    const answer = editOptions(product.id, SMALL_ONLY, [
      { id: variants[0].id, priceCents: 9900 },
      { id: variants[2].id, priceCents: 21000 },
      { id: variants[3].id, priceCents: 22000 },
    ]);

    equal(answer.detail, null);
    equal(answer.lost, ["5.5 qt / Moss", "5.5 qt / Clay"]);
    equal(prices(product.id), before, "no price changed and no variant was removed");
    equal(listOptions(product.id)[0].values.length, 2, "the options were not written");
  });

  test("the same save with discard writes the options and the edits of the variants that stay", () => {
    allowAll();

    const { product, variants } = makePot();

    const answer = editOptions(
      product.id,
      SMALL_ONLY,
      [
        { id: variants[0].id, priceCents: 9900 },
        { id: variants[2].id, priceCents: 21000 },
      ],
      true,
    );

    equal(answer.lost, []);
    equal(answer.detail?.variants.map((each) => each.title), ["3.5 qt / Moss", "3.5 qt / Clay"]);
    equal(prices(product.id), { "3.5 qt / Moss": 9900, "3.5 qt / Clay": 14800 });
  });

  test("options that remove a variant nobody edited are saved without asking", () => {
    allowAll();

    const { product, variants } = makePot();
    const answer = editOptions(product.id, SMALL_ONLY, [{ id: variants[1].id, priceCents: 15500 }]);

    equal(answer.lost, []);
    equal(prices(product.id), { "3.5 qt / Moss": 14800, "3.5 qt / Clay": 15500 });
  });

  test("a refused variant edit undoes the options too, and an edit of another product is refused", () => {
    allowAll();

    const { product, variants } = makePot();
    const other = makePot(`Other Pot ${unique()}`);

    const taken = throws(() => {
      editOptions(product.id, THREE_SIZES, [{ id: variants[0].id, sku: variants[1].sku }]);
    });

    const foreign = throws(() => {
      editOptions(product.id, THREE_SIZES, [{ id: other.variants[0].id, priceCents: 100 }]);
    });

    assert(taken instanceof ValidationError, "a taken SKU is refused");
    assert(foreign instanceof ValidationError, "a variant of another product is refused");
    equal(listVariants(product.id).length, 4, "the third size was not added");
    equal(prices(other.product.id)["3.5 qt / Moss"], 14800);
  });

  test("the variants named before a save are exactly the ones the save removes", () => {
    allowAll();

    const changes: Record<string, OptionInput[]> = {
      "a value removed": SMALL_ONLY,
      "a value added": THREE_SIZES,
      "an option removed": [SIZE_AND_COLOR[1]],
      "a value renamed in place": [
        { name: "Size", values: [{ value: "3.5 quart" }, { value: "5.5 qt" }] },
        SIZE_AND_COLOR[1],
      ],
      "an option added": [...SIZE_AND_COLOR, { name: "Lid", values: [{ value: "Brass" }, { value: "Steel" }] }],
      "every option removed": [],
    };

    for (const [what, options] of Object.entries(changes)) {
      const { product, variants } = makePot(`Pot ${unique()}`);
      const named = doomedVariants(listOptions(product.id), variants, options).map((each) => each.id);
      const left = setOptions(product.id, options).map((each) => each.id);
      const removed = variants.map((each) => each.id).filter((id) => !left.includes(id));

      equal(named, removed, what);
    }
  });

  test("deleting a collection removes it and its list of products, and keeps the products", () => {
    allowAll();

    const kept = saveCollection({ title: `Kept ${unique()}` });
    const gone = saveCollection({ title: `Gone ${unique()}` });
    const pot = makeProduct(`Pot ${unique()}`);
    const pan = makeProduct(`Pan ${unique()}`);

    setCollectionProducts(kept.id, [pot.id]);
    setCollectionProducts(gone.id, [pot.id, pan.id]);

    const collections = listCollections().length;
    const products = countProducts();

    // The two collections are the newest, so they are on the last page.
    const last = Math.ceil(collections / COLLECTIONS_PAGE_SIZE);
    const state = deleteCollection(gone.id, last);

    equal(state.total, collections - 1);
    equal(state.collections.some((each) => each.id === gone.id), false);
    equal(state.members[gone.id], undefined);
    equal(collectionProductIds(kept.id), [pot.id]);
    equal(collectionProductIds(gone.id), []);
    equal(countProducts(), products, "no product was deleted");
    equal(findProduct(pan.id).id, pan.id);
  });

  test("the collections are read a page at a time, in an order no two share", () => {
    allowAll();

    const made = [1, 2, 3].map(() => saveCollection({ title: `Shelf ${unique()}` }));
    const pot = makeProduct(`Pot ${unique()}`);

    setCollectionProducts(made[2].id, [pot.id]);

    const total = listCollections().length;
    const everyId: string[] = [];

    for (let page = 1; page <= Math.ceil(total / 2); page += 1) {
      const state = collectionsPage(page, 2);

      equal(state.total, total);
      equal(state.page, page);
      assert(state.collections.length <= 2, "a page holds at most its size");
      equal(Object.keys(state.members).sort(), state.collections.map((each) => each.id).sort());
      everyId.push(...state.collections.map((each) => each.id));
    }

    const past = collectionsPage(total + 5, 2);
    const saved = editCollection({ id: made[2].id, productIds: [pot.id] }, past.page);

    equal(everyId, listCollections().map((each) => each.id), "every collection is on one page, in order");
    equal(past.page, Math.ceil(total / 2), "a page past the last one is the last page");
    equal(saved.saved.id, made[2].id);
    equal(saved.saved.productCount, 1);
    equal(saved.state.total, total, "the save answers with the editor's page of collections");
    equal(saved.state.pageSize, COLLECTIONS_PAGE_SIZE);
  });

  test("deleting a collection that does not exist is an error and changes nothing", () => {
    allowAll();

    const before = listCollections().length;

    throws(() => deleteCollection(NO_ID));
    equal(listCollections().length, before);
  });
});
