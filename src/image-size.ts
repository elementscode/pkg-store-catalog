import { PhotoType } from "./models";

/** The size of a picture in pixels. */
export interface ImageSize {
  width: number;
  height: number;
}

function ascii(data: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...data.subarray(start, start + length));
}

function uint16(data: Uint8Array, at: number): number {
  return data[at] * 256 + data[at + 1];
}

function uint16LittleEndian(data: Uint8Array, at: number): number {
  return data[at] + data[at + 1] * 256;
}

function uint24LittleEndian(data: Uint8Array, at: number): number {
  return data[at] + data[at + 1] * 256 + data[at + 2] * 65536;
}

function uint32(data: Uint8Array, at: number): number {
  return uint16(data, at) * 65536 + uint16(data, at + 2);
}

/* The start of a file as text, where an SVG has its <svg> tag. */
function head(data: Uint8Array): string {
  return new TextDecoder("utf-8").decode(data.subarray(0, 8192));
}

/**
 * The kind of picture a file is, read from its first bytes, or null for a
 * file that is none of the five kinds. The content type an uploader states
 * is checked against this, because the bytes decide what a browser draws.
 */
export function sniffPhotoType(data: Uint8Array): PhotoType | null {
  if (data.length >= 8 && uint32(data, 0) === 0x89504e47 && uint32(data, 4) === 0x0d0a1a0a) {
    return PhotoType.Png;
  }

  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return PhotoType.Jpeg;
  }

  if (data.length >= 6 && (ascii(data, 0, 6) === "GIF87a" || ascii(data, 0, 6) === "GIF89a")) {
    return PhotoType.Gif;
  }

  if (data.length >= 12 && ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 4) === "WEBP") {
    return PhotoType.Webp;
  }

  if (startsAsSvg(head(data))) {
    return PhotoType.Svg;
  }

  return null;
}

function isSpace(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d);
}

/* The place of the first character at or after `at` that is not a space. */
function afterSpace(text: string, at: number): number {
  let next = at;

  while (next < text.length && isSpace(text.charCodeAt(next))) {
    next += 1;
  }

  return next;
}

/* Whether the text has the word at a place, whatever its case. */
function hasAt(text: string, at: number, word: string): boolean {
  return text.slice(at, at + word.length).toLowerCase() === word;
}

/* The place after the next `end` at or after `at`, and the spaces that
   follow it, or -1 when the text has no `end` there. */
function afterNext(text: string, at: number, end: string): number {
  const found = text.indexOf(end, at);

  return found === -1 ? -1 : afterSpace(text, found + end.length);
}

/*
 * Whether a file's first characters are those of an SVG: an optional byte
 * order mark, an optional <?xml ...> line, any comments, an optional
 * <!DOCTYPE ...>, then the <svg tag. The text is read once from its start
 * to the tag and no character is read twice, so a file of many comments
 * takes no longer than its length.
 */
function startsAsSvg(text: string): boolean {
  let at = afterSpace(text, text.charCodeAt(0) === 0xfeff ? 1 : 0);

  if (hasAt(text, at, "<?xml")) {
    at = afterNext(text, at, ">");
  }

  while (at !== -1 && hasAt(text, at, "<!--")) {
    at = afterNext(text, at + 4, "-->");
  }

  if (at !== -1 && hasAt(text, at, "<!doctype")) {
    at = afterNext(text, at, ">");
  }

  if (at === -1 || !hasAt(text, at, "<svg")) {
    return false;
  }

  return text[at + 4] === ">" || isSpace(text.charCodeAt(at + 4));
}

function pngSize(data: Uint8Array): ImageSize | null {
  if (data.length < 24) {
    return null;
  }

  return { width: uint32(data, 16), height: uint32(data, 20) };
}

function gifSize(data: Uint8Array): ImageSize | null {
  if (data.length < 10) {
    return null;
  }

  return { width: uint16LittleEndian(data, 6), height: uint16LittleEndian(data, 8) };
}

/* A JPEG is a run of segments. The size is in the frame header, the first
   segment whose marker is a start of frame. */
function jpegSize(data: Uint8Array): ImageSize | null {
  let at = 2;

  while (at + 9 < data.length) {
    if (data[at] !== 0xff) {
      return null;
    }

    const marker = data[at + 1];
    const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    const bare = marker === 0xff || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9);

    if (frame) {
      return { width: uint16(data, at + 7), height: uint16(data, at + 5) };
    }

    // A fill byte, or a marker with no length after it, is one or two bytes.
    if (bare) {
      at += marker === 0xff ? 1 : 2;
    } else {
      at += 2 + uint16(data, at + 2);
    }
  }

  return null;
}

/* A WebP file is one of three layouts, named by its first chunk. */
function webpSize(data: Uint8Array): ImageSize | null {
  if (data.length < 30) {
    return null;
  }

  const chunk = ascii(data, 12, 4);

  if (chunk === "VP8 ") {
    return {
      width: uint16LittleEndian(data, 26) & 0x3fff,
      height: uint16LittleEndian(data, 28) & 0x3fff,
    };
  }

  if (chunk === "VP8L") {
    const bits = data[21] + data[22] * 256 + data[23] * 65536 + data[24] * 16777216;

    return {
      width: 1 + (bits & 0x3fff),
      height: 1 + (Math.floor(bits / 16384) & 0x3fff),
    };
  }

  if (chunk === "VP8X") {
    return {
      width: 1 + uint24LittleEndian(data, 24),
      height: 1 + uint24LittleEndian(data, 27),
    };
  }

  return null;
}

/* The number of an SVG length written in pixels or with no unit: "480",
   "480px". A percentage or another unit is not a size in pixels. */
function svgLength(tag: string, name: string): number | null {
  const found = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([0-9.]+)(px)?\\s*["']`, "i").exec(tag);

  return found ? Number(found[1]) : null;
}

/* An SVG's size is its width and height attributes, or with either
   missing, the width and height of its viewBox. */
function svgSize(data: Uint8Array): ImageSize | null {
  const tag = /<svg[\s>][^>]*>?/i.exec(head(data));

  if (!tag) {
    return null;
  }

  const width = svgLength(tag[0], "width");
  const height = svgLength(tag[0], "height");
  const box = /\sviewBox\s*=\s*["']\s*([^"']+)["']/i.exec(tag[0]);

  if (width !== null && height !== null) {
    return { width, height };
  }

  if (!box) {
    return null;
  }

  const numbers = box[1].trim().split(/[\s,]+/).map(Number);

  if (numbers.length !== 4 || numbers.some((each) => Number.isNaN(each))) {
    return null;
  }

  return { width: numbers[2], height: numbers[3] };
}

/**
 * The size of a picture, read from the header of its file. Nothing is
 * decoded. Null for a file whose header does not state a size.
 */
export function imageSize(type: PhotoType, data: Uint8Array): ImageSize | null {
  let size: ImageSize | null = null;

  switch (type) {
    case PhotoType.Png:
      size = pngSize(data);
      break;

    case PhotoType.Jpeg:
      size = jpegSize(data);
      break;

    case PhotoType.Gif:
      size = gifSize(data);
      break;

    case PhotoType.Webp:
      size = webpSize(data);
      break;

    case PhotoType.Svg:
      size = svgSize(data);
      break;
  }

  if (size === null || !(size.width > 0) || !(size.height > 0)) {
    return null;
  }

  return { width: Math.ceil(size.width), height: Math.ceil(size.height) };
}
