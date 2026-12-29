// A picture made ready on the device it is added on, before any of it is sent. One
// that is longer than 2560 pixels on a side is drawn anew at that size: a photo
// loses most of its weight that way, and with it all that came along unseen, such as
// the place it was taken. Any other, and every GIF, stays as it is, byte for byte.

import { imageTypeOf } from "@loom/contract";

export const longestSide = 2560;

export interface ReadyPicture {
  file: Blob;
  name: string;
  /** Its size in pixels, the way up it is shown. */
  width: number;
  height: number;
}

/** What it is written as when it is drawn anew. A photo in a format few browsers show becomes a JPEG. */
const writtenAs = (type: string): { type: string; ending: string } => {
  if (type === "image/png") return { type, ending: "png" };
  // Both can be see-through, which a JPEG can't.
  if (type === "image/webp" || type === "image/avif") return { type: "image/webp", ending: "webp" };
  return { type: "image/jpeg", ending: "jpg" };
};
const quality = 0.85;

/** The file as a picture for a Page; null when this browser can't show it as one. */
export async function readyPicture(file: Blob, name: string): Promise<ReadyPicture | null> {
  const known = imageTypeOf(name);
  if (!known && !file.type.startsWith("image/")) return null;
  if (known === "image/svg+xml") return drawing(file, name);
  // The way up a photo is held is written beside it, and is followed here.
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return null;
  try {
    const { width, height } = picture;
    const isLarge = Math.max(width, height) > longestSide && known !== "image/gif";
    if (known && !isLarge) return { file, name, width, height };
    return await redrawn(picture, known ?? file.type, name);
  } finally {
    picture.close();
  }
}

/** An SVG has no pixels: it says how large it wants to be, or nothing. */
async function drawing(file: Blob, name: string): Promise<ReadyPicture | null> {
  const url = URL.createObjectURL(new Blob([file], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    return width > 0 && height > 0 ? { file, name, width, height } : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function redrawn(picture: ImageBitmap, type: string, name: string): Promise<ReadyPicture> {
  const share = Math.min(1, longestSide / Math.max(picture.width, picture.height));
  const width = Math.max(1, Math.round(picture.width * share));
  const height = Math.max(1, Math.round(picture.height * share));
  let drawn: CanvasImageSource = picture;
  // By halves, as a browser that goes there in one step skips pixels, and lines flicker.
  let [w, h] = [picture.width, picture.height];
  while (w / 2 > width) {
    [w, h] = [Math.ceil(w / 2), Math.ceil(h / 2)];
    drawn = canvasOf(drawn, w, h);
  }
  const canvas = canvasOf(drawn, width, height);
  const wanted = writtenAs(type);
  const file = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, wanted.type, quality),
  );
  if (!file) throw new Error("This browser couldn't make the picture smaller");
  // Not every browser writes WebP. It answers with a PNG then.
  const ending = file.type === wanted.type ? wanted.ending : "png";
  return { file, name: named(name, file.type, ending), width, height };
}

function canvasOf(image: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser couldn't make the picture smaller");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

/** The name with the ending of what the picture is now, if that is another. */
function named(name: string, type: string, ending: string): string {
  if (imageTypeOf(name) === type) return name;
  return `${name.replace(/\.[^.]{1,5}$/, "")}.${ending}`;
}
