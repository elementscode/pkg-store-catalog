import { NotFoundError, Request, Response } from "@elements/app";
import { authorize } from "./configure";
import { PhotoType, StoreCatalogAction } from "./models";
import { photoBytes, photoVersion } from "./photos";

/* A year, and immutable: a photo's address carries the hash of its bytes,
   so a changed photo has a new address. */
const CACHE = "public, max-age=31536000, immutable";

/* The photo of a product that is not active is the merchant's alone, so
   only the merchant's own browser keeps it and no shared cache does. */
const PRIVATE_CACHE = "private, max-age=31536000, immutable";

/* An SVG can hold script. Served under this policy it is a picture and
   nothing else, even when a browser opens its address directly. */
const SVG_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/* Whether the browser already holds the photo with this ETag. */
function holds(req: Request, etag: string): boolean {
  const sent = req.headers["if-none-match"];

  if (typeof sent !== "string") {
    return false;
  }

  return sent.split(",").some((each) => each.trim().replace(/^W\//, "") === etag);
}

/* Whether the app's authorize hook returns true for an action. Only true
   is yes, and nobody signed in is no. */
function allows(action: StoreCatalogAction): boolean {
  try {
    authorize(action);
  } catch {
    return false;
  }

  return true;
}

/* Whether the session is the merchant's: it may read the products list or
   edit a product, the two pages that draw the photos of a draft. */
function isMerchant(): boolean {
  return allows(StoreCatalogAction.Read) || allows(StoreCatalogAction.ManageProducts);
}

/**
 * Serves a photo's bytes as they were uploaded. The package's router holds
 * it at `/:id`, and an app mounts the router at the path it wants. It answers 304 with no bytes to a browser that sends
 * the photo's ETag, and reads the bytes from the database only when it
 * sends them. The photo of a product that is a draft or archived is served
 * to a session that may read or edit products, and is not found for anyone
 * else, as a photo no row has is.
 *
 * @server
 */
export default function photo(req: Request, res: Response): Buffer | undefined {
  authorize(StoreCatalogAction.Shop);

  const version = photoVersion(req.params.id);
  const etag = `"${version.hash}"`;

  if (!version.active && !isMerchant()) {
    throw new NotFoundError("No photo has that id.");
  }

  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", version.active ? CACHE : PRIVATE_CACHE);

  if (holds(req, etag)) {
    res.statusCode = 304;
    res.end();

    return undefined;
  }

  const bytes = photoBytes(req.params.id);

  // The content type is one of the five the bytes were checked against
  // when the photo was added, and the browser is told to draw the bytes as
  // that type and no other.
  res.setHeader("Content-Type", bytes.contentType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Length", bytes.data.length);

  if (bytes.contentType === PhotoType.Svg) {
    res.setHeader("Content-Security-Policy", SVG_POLICY);
  }

  return bytes.data;
}
