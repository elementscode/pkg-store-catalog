import { test, equal } from "@elements/app";
import { productCards } from "./cards";
import { saveCollection, setCollectionProducts } from "./collections";
import { FacetRow, ScaleKind, coherentFacets, oneScale, scaleOf } from "./facets";
import { OptionInput } from "./models";
import { setOptions } from "./products";
import { allowAll, makeProduct, unique } from "./test-catalog";

function sizes(...values: string[]): OptionInput {
  return { name: "Size", values: values.map((value) => ({ value })) };
}

function colors(name: string, ...values: [string, string][]): OptionInput {
  return { name, values: values.map(([value, swatch]) => ({ value, swatch })) };
}

/* A collection of one new product for each list of options given, in the
   order given. Returns the collection's handle and the products' ids. */
function makeCollection(...products: OptionInput[][]): { handle: string; ids: string[] } {
  const collection = saveCollection({ title: `Shelf ${unique()}` });

  const ids = products.map((options, index) => {
    const product = makeProduct(`Thing ${index} ${unique()}`);

    if (options.length > 0) {
      setOptions(product.id, options);
    }

    return product.id;
  });

  setCollectionProducts(collection.id, ids);

  return { handle: collection.handle, ids };
}

function facetsOf(handle: string) {
  return productCards({ collectionHandle: handle }).facets.options;
}

function row(name: string, value: string, position: number, count: number = 1): FacetRow {
  return { name, colorLike: false, value, swatch: null, count, position };
}

test("facets", () => {
  test("a value is placed on its scale: a number with a unit, a letter size or a word", () => {
    equal(scaleOf("5.5 qt"), { kind: ScaleKind.Measure, unit: "qt", amount: 5.5 });
    equal(scaleOf("5 constructor"), { kind: ScaleKind.Measure, unit: "constructor", amount: 5 });
    equal(scaleOf(`1${" ".repeat(200000)}!`).kind, ScaleKind.Word);
    equal(scaleOf("10in"), { kind: ScaleKind.Measure, unit: "in", amount: 10 });
    equal(scaleOf("10 inches"), { kind: ScaleKind.Measure, unit: "in", amount: 10 });
    equal(scaleOf("12 Oz"), { kind: ScaleKind.Measure, unit: "oz", amount: 12 });
    equal(scaleOf("8"), { kind: ScaleKind.Measure, unit: "", amount: 8 });
    equal(scaleOf("13 x 9 in"), { kind: ScaleKind.Measure, unit: "in^2", amount: 117 });
    equal(scaleOf("XL"), { kind: ScaleKind.Letter, unit: "", amount: 5 });
    equal(scaleOf("2XL"), scaleOf("XXL"));
    equal(scaleOf("Set of 4"), { kind: ScaleKind.Word, unit: "", amount: 0 });
    equal(scaleOf("Large"), { kind: ScaleKind.Word, unit: "", amount: 0 });
  });

  test("values are on one scale when their kind and their unit are the same", () => {
    equal(oneScale(["3.5 qt", "5.5 quarts", "7 qt"]), true);
    equal(oneScale(["S", "M", "XL"]), true);
    equal(oneScale(["Set of 2", "Set of 4"]), true);
    equal(oneScale(["3.5 qt", "10 in"]), false);
    equal(oneScale(["10 in", "13 x 9 in"]), false);
    equal(oneScale(["S", "10 in"]), false);
    equal(oneScale(["S", "Small"]), false);
    equal(oneScale(["8", "8 oz"]), false);
  });

  test("an option that not every sized product has, or with one value, makes no facet", () => {
    const rows = [row("Size", "8 in", 0, 2), row("Size", "10 in", 1), row("Pack", "Single", 0)];

    const all = coherentFacets(rows, [{ name: "Size", products: 2 }, { name: "Pack", products: 2 }], 2);
    const some = coherentFacets(rows, [{ name: "Size", products: 2 }, { name: "Pack", products: 1 }], 3);

    equal(all.map((facet) => facet.name), ["Size"], "Pack has one value, which filters nothing");
    equal(some, [], "a third product has neither Size nor every other option");
  });

  test("words keep the merchant's order, and a value two options share is counted once", () => {
    const rows = [row("Pack", "Set of 4", 1), row("Pack", "Single", 0, 2), row("Pack", "Set of 2", 1)];

    equal(coherentFacets(rows, [{ name: "Pack", products: 2 }], 2), [
      {
        name: "Pack",
        values: [
          { value: "Single", swatch: null, count: 2 },
          { value: "Set of 2", swatch: null, count: 1 },
          { value: "Set of 4", swatch: null, count: 1 },
        ],
      },
    ]);
  });

  test("products that share one unit have a size facet in the order of the amounts", () => {
    allowAll();

    const shelf = makeCollection([sizes("7 qt", "10 qt", "3.5 qt")], [sizes("5.5 qt", "3.5 qt")], []);

    equal(facetsOf(shelf.handle), [
      {
        name: "Size",
        values: [
          { value: "3.5 qt", swatch: null, count: 2 },
          { value: "5.5 qt", swatch: null, count: 1 },
          { value: "7 qt", swatch: null, count: 1 },
          { value: "10 qt", swatch: null, count: 1 },
        ],
      },
    ]);
  });

  test("products whose sizes are in different units have no size facet", () => {
    allowAll();

    const units = makeCollection([sizes("3.5 qt", "5.5 qt")], [sizes("8 in", "10 in")]);
    const kinds = makeCollection([sizes("S", "M")], [sizes("8 in", "10 in")]);
    const before = productCards({ collectionHandle: units.handle });

    equal(before.facets.options, []);
    equal(facetsOf(kinds.handle), []);
    equal(before.total, 2, "the products are still listed");

    // One product alone has nothing to compare its sizes with.
    equal(productCards({ productIds: [units.ids[1]] }).facets.options, []);
  });

  test("a size option of the only sized product makes no facet", () => {
    equal(coherentFacets([row("Size", "Small", 0), row("Size", "Large", 1)], [{ name: "Size", products: 1 }], 1), []);
  });

  test("a size option that one sized product lacks makes no facet", () => {
    allowAll();

    const shelf = makeCollection(
      [sizes("8 in", "10 in")],
      [{ name: "Pack", values: [{ value: "Single" }, { value: "Set of 2" }] }],
    );

    equal(facetsOf(shelf.handle), []);
  });

  test("letter sizes are in the order of the sizes, whatever order they were written in", () => {
    allowAll();

    const shelf = makeCollection(
      [sizes("XL", "S", "M"), colors("Color", ["Oat", "#e6dbc5"])],
      [sizes("L", "M", "XS")],
    );

    equal(facetsOf(shelf.handle).map((facet) => facet.name), ["Size"], "one color filters nothing");
    equal(facetsOf(shelf.handle)[0].values.map((each) => `${each.value} ${each.count}`), [
      "XS 1",
      "S 1",
      "M 2",
      "L 1",
      "XL 1",
    ]);
  });

  test("an option with swatches is a facet under its own name, so a material is not a color", () => {
    allowAll();

    const shelf = makeCollection(
      [sizes("3.5 qt", "5.5 qt"), colors("Color", ["Moss", "#5f7a52"], ["Clay", "#b5651d"])],
      [colors("Color", ["Moss", "#5f7a52"], ["Chalk", "#ebe5d8"])],
      [sizes("8 in", "10 in"), colors("Material", ["Walnut", "#6b4a32"], ["Brass", "#b08d57"])],
      [colors("Material", ["Walnut", "#6b4a32"])],
      [colors("Finish", ["Clay", "#b5651d"])],
    );

    const cards = (optionValues: Record<string, string[]>) => {
      const page = productCards({ collectionHandle: shelf.handle, optionValues });

      return page.cards.map((card) => card.id);
    };

    equal(facetsOf(shelf.handle), [
      {
        name: "Color",
        values: [
          { value: "Moss", swatch: "#5f7a52", count: 2 },
          { value: "Chalk", swatch: "#ebe5d8", count: 1 },
          { value: "Clay", swatch: "#b5651d", count: 1 },
        ],
      },
      {
        name: "Material",
        values: [
          { value: "Walnut", swatch: "#6b4a32", count: 2 },
          { value: "Brass", swatch: "#b08d57", count: 1 },
        ],
      },
    ]);
    equal(cards({ Color: ["Moss"] }), [shelf.ids[0], shelf.ids[1]]);
    equal(cards({ Color: ["Clay"] }), [shelf.ids[0]], "the Clay finish of another product is not a color");
    equal(cards({ Color: ["Walnut"] }), []);
    equal(cards({ Material: ["Walnut"] }), [shelf.ids[2], shelf.ids[3]]);
    equal(cards({ Material: ["Brass"], Size: ["10 in"] }), [shelf.ids[2]]);
  });

  test("a value an option has with a swatch on one product and without on another is counted once", () => {
    const rows = [
      { ...row("Color", "Moss", 0), colorLike: true, swatch: "#5f7a52" },
      row("Color", "Moss", 0),
      row("Color", "Clay", 1),
    ];

    equal(coherentFacets(rows, [{ name: "Color", products: 1 }], 1), [
      {
        name: "Color",
        values: [
          { value: "Moss", swatch: "#5f7a52", count: 2 },
          { value: "Clay", swatch: null, count: 1 },
        ],
      },
    ]);
  });
});
