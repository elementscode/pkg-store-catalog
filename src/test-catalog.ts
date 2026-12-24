import { session } from "@elements/app";
import { configure } from "./configure";
import { OptionInput, PhotoType, Product, ProductStatus, Variant } from "./models";
import { addPhoto } from "./photos";
import { saveProduct, setOptions } from "./products";

/** An id no row has. */
export const NO_ID = "00000000-0000-4000-8000-000000000000";

/**
 * Signs a user in to the test's session and configures the catalog with an
 * authorize hook that allows every call. A test runs in a transaction that
 * rolls back, so each test calls this first.
 *
 * @server
 */
export function allowAll(): void {
  session.login(crypto.randomUUID());
  configure({}, { authorize: () => true });
}

/**
 * The links an app gives the store's pages and templates, with addresses
 * no package file holds, so a test can tell a link the app gave from one
 * a template wrote itself.
 */
export const SHOP_LINKS = {
  product: (handle: string) => `/t-shop/p/${handle}`,
  collection: (handle: string) => `/t-shop/c/${handle}`,
  photo: (id: string, version: string) => `/t-img/${id}/${version}`,
};

/** The links an app gives the merchant's pages. */
export const MERCHANT_LINKS = {
  products: "/t-admin/list",
  collections: "/t-admin/groups",
  newProduct: "/t-admin/add",
  product: (id: string) => `/t-admin/edit/${id}`,
  storeProduct: SHOP_LINKS.product,
  storeCollection: SHOP_LINKS.collection,
  photo: SHOP_LINKS.photo,
};

/**
 * Every address a page's html links to, posts to or loads a picture from,
 * except a query string on the page's own address.
 */
export function addresses(page: string): string[] {
  return [...page.matchAll(/\s(?:href|src|action|formaction)='([^']*)'/g)]
    .map((found) => found[1])
    .filter((address) => !address.startsWith("?"));
}

/** The addresses of a page that no link of the test's begins. */
export function strayAddresses(page: string): string[] {
  return addresses(page).filter((address) => !/^\/t-(shop|admin|img)\//.test(address));
}

/** A few letters no other call returns, for a handle or SKU that must be unique. */
export function unique(): string {
  return crypto.randomUUID().slice(0, 8);
}

/**
 * Adds an active product priced at $148 with a handle no other test has.
 *
 * @server
 */
export function makeProduct(title: string = "Enamel Pot", priceCents: number = 14800): Product {
  return saveProduct({
    title,
    handle: `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${unique()}`,
    status: ProductStatus.Active,
    priceCents,
  });
}

export const SIZE_AND_COLOR: OptionInput[] = [
  { name: "Size", values: [{ value: "3.5 qt" }, { value: "5.5 qt" }] },
  {
    name: "Color",
    values: [
      { value: "Moss", swatch: "#5f7a52" },
      { value: "Clay", swatch: "#b5651d" },
    ],
  },
];

/**
 * Adds a product with two sizes in two colors, and returns it with its four
 * variants.
 *
 * @server
 */
export function makePot(title: string = "Enamel Pot"): { product: Product; variants: Variant[] } {
  const product = makeProduct(title);

  return { product, variants: setOptions(product.id, SIZE_AND_COLOR) };
}

function bytes(...parts: (string | number[])[]): Buffer {
  return Buffer.concat(parts.map((part) => {
    return typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part);
  }));
}

/** The header of a PNG file that is `width` by `height`. */
export function png(width: number, height: number): Buffer {
  const size = Buffer.alloc(8);

  size.writeUInt32BE(width, 0);
  size.writeUInt32BE(height, 4);

  return bytes([0x89], "PNG\r\n", [0x1a, 0x0a, 0, 0, 0, 13], "IHDR", [...size], [8, 6, 0, 0, 0]);
}

/** The header of a GIF file. */
export function gif(width: number, height: number): Buffer {
  return bytes("GIF89a", [width % 256, width >> 8, height % 256, height >> 8, 0, 0, 0]);
}

/** A JPEG file's first segments: an application segment, then the frame header. */
export function jpeg(width: number, height: number): Buffer {
  return bytes(
    [0xff, 0xd8, 0xff, 0xe0, 0, 16],
    "JFIF",
    [0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
    [0xff, 0xc0, 0, 17, 8, height >> 8, height % 256, width >> 8, width % 256, 3],
    [1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
  );
}

/** The header of an extended WebP file. */
export function webp(width: number, height: number): Buffer {
  const w = width - 1;
  const h = height - 1;

  return bytes(
    "RIFF",
    [22, 0, 0, 0],
    "WEBPVP8X",
    [10, 0, 0, 0, 0, 0, 0, 0],
    [w % 256, (w >> 8) % 256, w >> 16, h % 256, (h >> 8) % 256, h >> 16],
  );
}

/** An SVG file with a viewBox and no width or height. */
export function svg(width: number, height: number): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="10" height="10"/></svg>`,
  );
}

/**
 * Adds a PNG photo to a product.
 *
 * @server
 */
export function makePhoto(productId: string, alt: string = "The pot on a shelf", width: number = 800) {
  return addPhoto({ productId, contentType: PhotoType.Png, data: png(width, 1000), alt });
}
