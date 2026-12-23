import { Request, Response } from "@elements/app";
import { authorize } from "./configure";
import { PhotoType, StoreCatalogAction } from "./models";
import { photoBytes, photoVersion } from "./photos";

/* A year, and immutable: a photo's address carries the hash of its bytes,
   so a changed photo has a new address. */
const CACHE = "public, max-age=31536000, immutable";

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

/**
 * Serves a photo's bytes as they were uploaded. The package's router holds
 * it at `/:id`, and an app mounts the router at the path it wants. It answers 304 with no bytes to a browser that sends
 * the photo's ETag, and reads the bytes from the database only when it
 * sends them.
 *
 * @server
 */
export default function photo(req: Request, res: Response): Buffer | undefined {
  authorize(StoreCatalogAction.Shop);

  const version = photoVersion(req.params.id);
  const etag = `"${version.hash}"`;

  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", CACHE);

  if (holds(req, etag)) {
    res.statusCode = 304;
    res.end();

    return undefined;
  }

  const bytes = photoBytes(req.params.id);

  res.setHeader("Content-Type", bytes.contentType);
  res.setHeader("Content-Length", bytes.data.length);

  if (bytes.contentType === PhotoType.Svg) {
    res.setHeader("Content-Security-Policy", SVG_POLICY);
  }

  return bytes.data;
}
