// What a picture is and how large, out of its first bytes: the server has no
// library that draws one (docs/adr/0008-pages-live-in-looms-database.md). It goes by
// what is inside, never by the name: a model refuses a picture that isn't the kind
// it is said to be, and with it the whole conversation.

export interface PictureInside {
  /** As a media type. */
  type: string;
  /** In pixels, as it is shown: a photo held upright is higher than wide. */
  width: number;
  height: number;
}

/** So much of a file is enough: what comes before a picture's size, such as a colour profile, is shorter. */
export const pictureHeadBytes = 2 * 1024 * 1024;

/** A model takes no picture with a side longer than this, in pixels. */
export const longestSide = 8000;

/** The picture these bytes begin, or null when they begin none that a browser shows. */
export function pictureIn(head: Buffer): PictureInside | null {
  try {
    for (const [type, sizeOf] of kinds) {
      const size = sizeOf(head);
      if (size && size[0] > 0 && size[1] > 0) return { type, width: size[0], height: size[1] };
    }
  } catch (error) {
    // It says it has more than it does.
    if (!(error instanceof RangeError)) throw error;
  }
  return null;
}

type Size = readonly [width: number, height: number];

const startsWith = (head: Buffer, letters: string, at = 0) =>
  head.toString("latin1", at, at + letters.length) === letters;

const kinds: [type: string, size: (head: Buffer) => Size | null][] = [
  [
    "image/png",
    (head) =>
      startsWith(head, "\x89PNG\r\n\x1a\n") && startsWith(head, "IHDR", 12)
        ? [head.readUInt32BE(16), head.readUInt32BE(20)]
        : null,
  ],
  ["image/jpeg", (head) => (startsWith(head, "\xff\xd8\xff") ? jpegSize(head) : null)],
  [
    "image/gif",
    (head) =>
      startsWith(head, "GIF87a") || startsWith(head, "GIF89a")
        ? [head.readUInt16LE(6), head.readUInt16LE(8)]
        : null,
  ],
  [
    "image/webp",
    (head) => (startsWith(head, "RIFF") && startsWith(head, "WEBP", 8) ? webpSize(head) : null),
  ],
  [
    "image/avif",
    (head) =>
      startsWith(head, "ftypavif", 4) || startsWith(head, "ftypavis", 4) ? avifSize(head) : null,
  ],
  [
    "image/bmp",
    // Its height is less than nothing when it is written from the top down.
    (head) =>
      startsWith(head, "BM") && head.readUInt32LE(14) >= 40
        ? [head.readInt32LE(18), Math.abs(head.readInt32LE(22))]
        : null,
  ],
  ["image/svg+xml", svgSize],
];

/** Goes from one part to the next up to the one that says the size, past the note on how it was held. */
function jpegSize(head: Buffer): Size | null {
  let isTurned = false;
  let at = 2;
  for (;;) {
    if (head.readUInt8(at) !== 0xff) return null;
    const marker = head.readUInt8(at + 1);
    // Bytes that fill up, and marks without a part of their own.
    if (marker === 0xff) at += 1;
    else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) at += 2;
    else {
      const length = head.readUInt16BE(at + 2);
      if (length < 2) return null;
      if (marker === 0xe1 && startsWith(head, "Exif\0\0", at + 4)) {
        isTurned = isTurnedIn(head.subarray(at + 10, at + 2 + length));
      }
      // Start of frame, of any kind; C4, C8 and CC are something else.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        const [height, width] = [head.readUInt16BE(at + 5), head.readUInt16BE(at + 7)];
        return isTurned ? [height, width] : [width, height];
      }
      at += 2 + length;
    }
  }
}

/** Whether a photo's note has it turned by a quarter (5 to 8). A note that can't be read turns nothing. */
function isTurnedIn(tiff: Buffer): boolean {
  try {
    const isLittle = startsWith(tiff, "II");
    const short = (at: number) => (isLittle ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
    const first = isLittle ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let entry = 0; entry < short(first); entry += 1) {
      const at = first + 2 + entry * 12;
      if (short(at) === 0x0112) return short(at + 8) >= 5 && short(at + 8) <= 8;
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  return false;
}

function webpSize(head: Buffer): Size | null {
  if (startsWith(head, "VP8X", 12)) return [head.readUIntLE(24, 3) + 1, head.readUIntLE(27, 3) + 1];
  if (startsWith(head, "VP8L", 12)) {
    const bits = head.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (!startsWith(head, "VP8 ", 12)) return null;
  return [head.readUInt16LE(26) & 0x3fff, head.readUInt16LE(28) & 0x3fff];
}

/** The largest of what it holds: a small preview may come along. */
function avifSize(head: Buffer): Size | null {
  let largest: Size | null = null;
  for (let at = head.indexOf("ispe"); at !== -1; at = head.indexOf("ispe", at + 4)) {
    const size = [head.readUInt32BE(at + 8), head.readUInt32BE(at + 12)] as const;
    if (!largest || size[0] * size[1] > largest[0] * largest[1]) largest = size;
  }
  return largest;
}

/** What may stand before a drawing: a declaration, a comment, a doctype. One at a time, so that many cost no more. */
const beforeDrawing = /\s+|<\?[^>]{0,1000}>|<!--[^]{0,10000}?-->|<!DOCTYPE[^>[]{0,1000}>/iy;

/** A drawing says it in words, in its first element; one that doesn't has the size a browser gives it. */
function svgSize(head: Buffer): Size | null {
  if (!/^\s*</.test(head.toString("utf8", 0, 200).replace(/^\ufeff/, ""))) return null;
  const text = head.toString("utf8", 0, 64 * 1024).replace(/^\ufeff/, "");
  let start = 0;
  for (let skipped: RegExpExecArray | null; ; start += skipped[0].length) {
    beforeDrawing.lastIndex = start;
    skipped = beforeDrawing.exec(text);
    if (!skipped) break;
  }
  const element = /<svg\b([^>]{0,20000})>/y;
  element.lastIndex = start;
  const attributes = element.exec(text)?.[1];
  if (attributes === undefined) return null;
  const length = (name: string) => {
    const [, value] =
      new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]{1,20})(?:px)?\\s*["']`).exec(attributes) ?? [];
    return Math.round(Number(value ?? 0)) || 0;
  };
  const [, box = ""] = /\sviewBox\s*=\s*["']([^"']{0,200})["']/.exec(attributes) ?? [];
  const [wide = 0, high = 0] = box
    .trim()
    .split(/[\s,]+/)
    .slice(2)
    .map(Number);
  const ratio = wide > 0 && high > 0 ? wide / high : 2;
  const [width, height] = [length("width"), length("height")];
  if (width && height) return [width, height];
  if (width) return [width, Math.max(1, Math.round(width / ratio))];
  if (height) return [Math.max(1, Math.round(height * ratio)), height];
  if (wide > 0 && high > 0) return [Math.max(1, Math.round(wide)), Math.max(1, Math.round(high))];
  return [300, 150];
}
