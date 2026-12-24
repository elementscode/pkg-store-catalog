import {
  NotFoundError,
  Request,
  Response,
  ValidationError,
  session,
  test,
  assert,
  equal,
  throws,
} from "@elements/app";
import { configure } from "./configure";
import { imageSize, sniffPhotoType } from "./image-size";
import { MOST_ALT, MOST_PHOTO_BYTES, PhotoType, ProductStatus, StoreCatalogAction } from "./models";
import { setProductStatus } from "./products";
import { uploadPhotos } from "./rpc";
import {
  addPhoto,
  listPhotos,
  photoBytes,
  removePhoto,
  reorderPhotos,
  setPhotoAlt,
  setPhotoOptionValue,
} from "./photos";
import { listOptions } from "./products";
import servePhoto from "./photo-route";
import { NO_ID, allowAll, gif, jpeg, makePhoto, makePot, makeProduct, png, svg, webp } from "./test-catalog";

/* What the photo route set on its response. */
interface Sent {
  statusCode: number;
  headers: Record<string, string | number>;
  ended: boolean;
}

function request(id: string, etag?: string): Request {
  const headers: Record<string, string> = {};

  if (etag) {
    headers["if-none-match"] = etag;
  }

  return { params: { id }, query: {}, headers } as unknown as Request;
}

function response(): Sent & Response {
  const sent = {
    statusCode: 200,
    headers: {} as Record<string, string | number>,
    ended: false,

    setHeader(name: string, value: string | number): void {
      sent.headers[name] = value;
    },

    end(): void {
      sent.ended = true;
    },
  };

  return sent as unknown as Sent & Response;
}

test("photos", () => {
  test("the size of a picture is read from the header of each kind of file", () => {
    equal(imageSize(PhotoType.Png, png(800, 1000)), { width: 800, height: 1000 });
    equal(imageSize(PhotoType.Gif, gif(320, 400)), { width: 320, height: 400 });
    equal(imageSize(PhotoType.Jpeg, jpeg(1600, 2000)), { width: 1600, height: 2000 });
    equal(imageSize(PhotoType.Webp, webp(1200, 1500)), { width: 1200, height: 1500 });
    equal(imageSize(PhotoType.Svg, svg(400, 500)), { width: 400, height: 500 });
    equal(imageSize(PhotoType.Png, Buffer.from("short")), null);
    equal(imageSize(PhotoType.Jpeg, Buffer.from([0xff, 0xd8, 0xff, 0xd9])), null);
  });

  test("the two other WebP layouts and an SVG with a width and height are read too", () => {
    const lossy = Buffer.concat([
      Buffer.from("RIFF\x1a\x00\x00\x00WEBPVP8 \x0e\x00\x00\x00", "latin1"),
      Buffer.from([0, 0, 0, 0x9d, 0x01, 0x2a, 0x20, 0x03, 0xe8, 0x03]),
    ]);

    // 14 bits of width less one, then 14 bits of height less one.
    const bits = 799 + 999 * 16384;

    const lossless = Buffer.concat([
      Buffer.from("RIFF\x1a\x00\x00\x00WEBPVP8L\x0e\x00\x00\x00\x2f", "latin1"),
      Buffer.from([bits % 256, (bits >> 8) % 256, (bits >> 16) % 256, bits >> 24, 0, 0, 0, 0, 0]),
    ]);

    const sized = Buffer.from(`<?xml version="1.0"?>\n<svg width="640px" height='800' viewBox="0 0 4 5"></svg>`);
    const percent = Buffer.from(`<svg width="100%" height="100%"></svg>`);

    equal(imageSize(PhotoType.Webp, lossy), { width: 800, height: 1000 });
    equal(imageSize(PhotoType.Webp, lossless), { width: 800, height: 1000 });
    equal(imageSize(PhotoType.Svg, sized), { width: 640, height: 800 });
    equal(imageSize(PhotoType.Svg, percent), null);
  });

  test("the kind of a file is read from its bytes", () => {
    equal(sniffPhotoType(png(1, 1)), PhotoType.Png);
    equal(sniffPhotoType(gif(1, 1)), PhotoType.Gif);
    equal(sniffPhotoType(jpeg(1, 1)), PhotoType.Jpeg);
    equal(sniffPhotoType(webp(1, 1)), PhotoType.Webp);
    equal(sniffPhotoType(svg(1, 1)), PhotoType.Svg);
    equal(sniffPhotoType(Buffer.from("<html><body>hello</body></html>")), null);
  });

  test("an SVG is known by its first characters, in any case and after an xml line, comments and a doctype", () => {
    const whole = `\uFEFF \n<?XML version="1.0"?>\n<!-- a --><!---->\n<!-- <svg> -->\n<!DocType svg>\n<SVG width="1" height="1"/>`;

    equal(sniffPhotoType(Buffer.from(whole)), PhotoType.Svg);
    equal(sniffPhotoType(Buffer.from("<svg>")), PhotoType.Svg);
    equal(sniffPhotoType(Buffer.from("<svg\n/>")), PhotoType.Svg);
    equal(sniffPhotoType(Buffer.from("<svgs>")), null);
    equal(sniffPhotoType(Buffer.from("<svg")), null);
    equal(sniffPhotoType(Buffer.from("<!-- <svg> ")), null);
    equal(sniffPhotoType(Buffer.from("<!-- a --> text <svg>")), null);
    equal(sniffPhotoType(Buffer.from("<?xml <svg>")), null);
    equal(sniffPhotoType(Buffer.from("<!doctype html><html><svg></svg></html>")), null);
    equal(sniffPhotoType(Buffer.from("")), null);
  });

  test("a file of 200,000 characters of comments is read in the time its length takes", () => {
    const comments = "<!---->".repeat(30000);
    const started = Date.now();

    equal(sniffPhotoType(Buffer.from(`${comments}x`)), null);
    equal(sniffPhotoType(Buffer.from(`${"<!---->".repeat(1000)}<svg>`)), PhotoType.Svg);
    equal(sniffPhotoType(Buffer.from("<!--".repeat(50000))), null);
    equal(sniffPhotoType(Buffer.from(`<svg ${" width='1".repeat(22000)}`)), PhotoType.Svg);
    equal(imageSize(PhotoType.Svg, Buffer.from(`<svg ${" width='1".repeat(22000)}`)), null);
    equal(imageSize(PhotoType.Svg, Buffer.from(`<svg ${" viewBox='1".repeat(18000)}`)), null);
    assert(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  });

  test("addPhoto stores the file as it is, reads its size and puts it after the others", () => {
    allowAll();

    const product = makeProduct();
    const first = addPhoto({ productId: product.id, contentType: "image/jpeg", data: jpeg(1600, 2000), alt: " Front " });
    const second = addPhoto({ productId: product.id, contentType: PhotoType.Svg, data: svg(400, 500) });
    const stated = addPhoto({ productId: product.id, contentType: "image/png", data: png(1, 1), width: 80, height: 100 });

    equal(first.width, 1600);
    equal(first.height, 2000);
    equal(first.alt, "Front");
    equal(first.position, 0);
    equal(first.contentType, PhotoType.Jpeg);
    equal(first.version, first.hash.slice(0, 12));
    equal(second.position, 1);
    equal(second.alt, "");
    equal(stated.width, 80);
    equal(stated.height, 100);
    equal(Buffer.compare(photoBytes(first.id).data, jpeg(1600, 2000)), 0);
    equal(photoBytes(second.id).contentType, PhotoType.Svg);
    equal(photoBytes(second.id).hash, second.hash);
    equal(listPhotos(product.id).map((photo) => photo.id), [first.id, second.id, stated.id]);
  });

  test("addPhoto refuses a file that is not a picture, or not the picture it says it is", () => {
    allowAll();

    const product = makeProduct();
    const html = Buffer.from("<html><script>alert(1)</script></html>");

    assert(throws(() => addPhoto({ productId: product.id, contentType: "text/html", data: html })) instanceof ValidationError);
    assert(throws(() => addPhoto({ productId: product.id, contentType: "image/png", data: html })) instanceof ValidationError);
    assert(
      throws(() => addPhoto({ productId: product.id, contentType: "image/png", data: jpeg(10, 10) }))
        instanceof ValidationError,
    );
    assert(
      throws(() => addPhoto({ productId: product.id, contentType: "image/png", data: Buffer.alloc(0) }))
        instanceof ValidationError,
    );
    assert(
      throws(() => addPhoto({ productId: product.id, contentType: "image/svg+xml", data: Buffer.from("<svg></svg>") }))
        instanceof ValidationError,
    );
    throws(() => addPhoto({ productId: NO_ID, contentType: "image/png", data: png(1, 1) }));
    equal(listPhotos(product.id).length, 0);
  });

  test("a photo can belong to a variant or to an option value of its product", () => {
    allowAll();

    const { product, variants } = makePot();
    const moss = listOptions(product.id)[1].values[0];
    const data = png(800, 1000);

    const ofVariant = addPhoto({ productId: product.id, variantId: variants[0].id, contentType: "image/png", data });
    const ofColor = addPhoto({ productId: product.id, optionValueId: moss.id, contentType: "image/png", data });

    equal(ofVariant.variantId, variants[0].id);
    equal(ofColor.optionValueId, moss.id);
    equal(setPhotoOptionValue(ofVariant.id, moss.id).optionValueId, moss.id);
    equal(setPhotoOptionValue(ofColor.id, null).optionValueId, null);
  });

  test("photos are put in a new order, described and removed", () => {
    allowAll();

    const product = makeProduct();
    const a = makePhoto(product.id, "A");
    const b = makePhoto(product.id, "B");
    const c = makePhoto(product.id, "C");
    const other = makePhoto(makeProduct("Pan").id, "Other");

    const ordered = reorderPhotos(product.id, [c.id, a.id, other.id]);

    equal(ordered.map((photo) => photo.alt), ["C", "A", "B"]);
    equal(listPhotos(other.productId)[0].position, 0);
    equal(setPhotoAlt(b.id, " The lid, seen from above ").alt, "The lid, seen from above");

    removePhoto(a.id);

    equal(listPhotos(product.id).map((photo) => photo.alt), ["C", "The lid, seen from above"]);
    assert(throws(() => photoBytes(a.id)) instanceof NotFoundError);
    assert(throws(() => photoBytes("not-an-id")) instanceof NotFoundError);
    throws(() => setPhotoAlt(NO_ID, "x"));
  });

  test("the photo route serves the bytes with their type, length, a year of caching and an ETag", () => {
    allowAll();

    const photo = makePhoto(makeProduct().id);
    const res = response();
    const body = servePhoto(request(photo.id), res);

    equal(Buffer.compare(body as Buffer, png(800, 1000)), 0);
    equal(res.statusCode, 200);
    equal(res.headers["Content-Type"], "image/png");
    equal(res.headers["Content-Length"], png(800, 1000).length);
    equal(res.headers["Cache-Control"], "public, max-age=31536000, immutable");
    equal(res.headers["ETag"], `"${photo.hash}"`);
    equal(res.headers["Content-Security-Policy"], undefined);
  });

  test("the photo route answers 304 with no bytes to a browser that has the photo", () => {
    allowAll();

    const photo = makePhoto(makeProduct().id);
    const res = response();
    const body = servePhoto(request(photo.id, `W/"other", "${photo.hash}"`), res);
    const stale = response();

    equal(body, undefined);
    equal(res.statusCode, 304);
    equal(res.ended, true);
    equal(res.headers["ETag"], `"${photo.hash}"`);
    assert(servePhoto(request(photo.id, `"an-older-hash"`), stale) !== undefined, "an old ETag gets the bytes");
    equal(stale.statusCode, 200);
  });

  test("the photo route serves an SVG as a picture that can run nothing, and 404s an unknown id", () => {
    allowAll();

    const product = makeProduct();
    const photo = addPhoto({ productId: product.id, contentType: PhotoType.Svg, data: svg(400, 500) });
    const res = response();

    servePhoto(request(photo.id), res);

    equal(res.headers["Content-Type"], "image/svg+xml");
    equal(res.headers["Content-Security-Policy"], "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    assert(throws(() => servePhoto(request(NO_ID), response())) instanceof NotFoundError);
    assert(throws(() => servePhoto(request("../etc"), response())) instanceof NotFoundError);
  });

  test("the photo of a draft or archived product is served to the merchant only, and no shared cache keeps it", () => {
    allowAll();

    const product = makeProduct();
    const photo = makePhoto(product.id);
    const open = response();

    // An active product's photo is the store's: anyone gets it.
    session.logout();
    assert(servePhoto(request(photo.id), open) !== undefined, "a visitor gets an active product's photo");
    equal(open.headers["Cache-Control"], "public, max-age=31536000, immutable");
    equal(open.headers["X-Content-Type-Options"], "nosniff");

    for (const status of [ProductStatus.Draft, ProductStatus.Archived]) {
      allowAll();
      setProductStatus(product.id, status);

      const own = response();

      assert(servePhoto(request(photo.id), own) !== undefined, `the merchant gets the photo of a ${status} product`);
      equal(own.headers["Cache-Control"], "private, max-age=31536000, immutable");

      // A visitor, with a hook that allows everyone, and with the photo's
      // ETag in hand.
      session.logout();

      const visitor = response();
      const refused = throws(() => servePhoto(request(photo.id), visitor));
      const cached = throws(() => servePhoto(request(photo.id, `"${photo.hash}"`), response()));

      assert(refused instanceof NotFoundError, `a visitor: got ${refused}`);
      assert(cached instanceof NotFoundError, `a visitor with the ETag: got ${cached}`);
      equal(refused.message, throws(() => servePhoto(request(NO_ID), response())).message);
      equal(visitor.headers, {});

      // A signed-in customer, whom the app's hook allows Shop and nothing else.
      session.login(crypto.randomUUID());
      configure({}, { authorize: (action) => action === StoreCatalogAction.Shop });

      assert(throws(() => servePhoto(request(photo.id), response())) instanceof NotFoundError, "a customer");
    }
  });

  test("a photo's file is at most 25 MB, and a file's name is only the words of its description", () => {
    allowAll();

    const product = makeProduct();
    const large = Buffer.concat([png(10, 10), Buffer.alloc(MOST_PHOTO_BYTES)]);
    const refused = throws(() => addPhoto({ productId: product.id, contentType: PhotoType.Png, data: large }));

    assert(refused instanceof ValidationError, `got ${refused}`);
    equal(refused.message, "A photo is at most 25 MB.");

    const file = (name: string) => ({ name, contentType: PhotoType.Png, data: png(10, 10) });

    const photos = uploadPhotos({
      productId: product.id,
      files: [
        file("../../x.png"),
        file("/etc/passwd"),
        file(`${"a".repeat(200000)}.png`),
        file(`${".a".repeat(100000)}!`),
      ] as unknown as Parameters<typeof uploadPhotos>[0]["files"],
    });

    equal(photos.map((each) => each.alt.length <= MOST_ALT), [true, true, true, true]);
    equal(photos[0].alt, "../../x");
    equal(photos[1].alt, "/etc/passwd");
    equal(photos.every((each) => each.id !== "../../x.png" && each.contentType === PhotoType.Png), true);
  });

  test("the photo route asks the authorize hook, and refuses with none", () => {
    allowAll();

    const photo = makePhoto(makeProduct().id);

    configure();

    throws(() => servePhoto(request(photo.id), response()));
  });
});
