import { ValidationError, test, assert, equal, throws } from "@elements/app";
import {
  collectionProductIds,
  findCollection,
  findCollectionByHandle,
  listCollections,
  removeCollection,
  saveCollection,
  setCollectionProducts,
} from "./collections";
import { NO_ID, allowAll, makeProduct, unique } from "./test-catalog";

test("collections", () => {
  test("a new collection has a handle from its title and goes after the others", () => {
    allowAll();

    const title = `Kitchen ${unique()}`;
    const first = saveCollection({ title, description: "Pots and pans." });
    const second = saveCollection({ title: `Table ${unique()}` });
    const listed = listCollections().map((collection) => collection.id);

    equal(first.handle, title.toLowerCase().replace(/ /g, "-"));
    equal(first.description, "Pots and pans.");
    equal(first.productCount, 0);
    equal(second.position, first.position + 1);
    assert(listed.indexOf(first.id) < listed.indexOf(second.id), "collections are listed in their order");
    equal(findCollectionByHandle(first.handle).id, first.id);
  });

  test("a change keeps the fields it leaves out", () => {
    allowAll();

    const collection = saveCollection({ title: `Kitchen ${unique()}`, description: "Pots and pans." });
    const changed = saveCollection({ id: collection.id, title: "Cookware", position: 7 });

    equal(changed.title, "Cookware");
    equal(changed.handle, collection.handle);
    equal(changed.description, "Pots and pans.");
    equal(changed.position, 7);
  });

  test("a collection needs a title and a well formed handle no other collection has", () => {
    allowAll();

    const collection = saveCollection({ title: `Kitchen ${unique()}` });

    assert(throws(() => saveCollection({ title: "" })) instanceof ValidationError);
    assert(throws(() => saveCollection({ title: "Table", handle: "The Table" })) instanceof ValidationError);
    assert(throws(() => saveCollection({ title: "Table", handle: collection.handle })) instanceof ValidationError);
    throws(() => findCollection(NO_ID));
    throws(() => findCollectionByHandle("no-such-collection"));
  });

  test("setCollectionProducts makes the products exactly the ones given, in their order", () => {
    allowAll();

    const collection = saveCollection({ title: `Kitchen ${unique()}` });
    const pot = makeProduct("Pot");
    const pan = makeProduct("Pan");
    const kettle = makeProduct("Kettle");

    setCollectionProducts(collection.id, [pot.id, pan.id]);
    setCollectionProducts(collection.id, [kettle.id, pot.id, kettle.id]);

    equal(collectionProductIds(collection.id), [kettle.id, pot.id]);
    equal(findCollection(collection.id).productCount, 2);
    throws(() => setCollectionProducts(NO_ID, [pot.id]));
    throws(() => setCollectionProducts(collection.id, [NO_ID]));
    equal(collectionProductIds(collection.id), [kettle.id, pot.id]);
  });

  test("removing a collection keeps its products", () => {
    allowAll();

    const collection = saveCollection({ title: `Kitchen ${unique()}` });
    const pot = makeProduct("Pot");

    setCollectionProducts(collection.id, [pot.id]);
    removeCollection(collection.id);

    throws(() => findCollection(collection.id));
    equal(collectionProductIds(collection.id), []);
  });
});
