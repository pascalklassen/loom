// Pictures and files for the stories, and a server for them that lives in the story.

import {
  attachmentUrl,
  imageTypeOf,
  type AttachmentArrival,
  type AttachmentState,
  type FetchedPicture,
  type SentAttachment,
} from "@loom/contract";
import type { FileAttrs, PageDoc, PictureAttrs } from "@loom/pages";
import type { AttachmentServer } from "./attachment-server.ts";
import samplePhoto from "./sample-photo.svg";
import sampleSound from "./sample-sound.ogg";
import sampleVideo from "./sample-video.webm";
import { useSending, type SendingTrouble } from "./sending.ts";

type Block = NonNullable<PageDoc["content"]>[number] & { type: string };

/** An id for a story's Attachment, from any number. */
export const sampleId = (number: number): string => number.toString(16).padStart(64, "0");

export const picture = (number: number, name: string, more: Partial<PictureAttrs> = {}): Block => ({
  type: "picture",
  attrs: {
    id: sampleId(number),
    name,
    size: 1_240_000,
    width: 1600,
    height: 1200,
    shown: "full",
    caption: "",
    ...more,
  },
});
export const file = (number: number, name: string, size = 348_000): Block => ({
  type: "file",
  attrs: { id: sampleId(number), name, size } satisfies FileAttrs,
});

/** One as a message keeps it: a picture with its pixels, a file without. */
export const sent = (
  number: number,
  name: string,
  more: Partial<SentAttachment> = {},
): SentAttachment => ({ id: sampleId(number), name, size: 348_000, ...more });

/** Has everything it is asked for, but for what the story says of `states`. */
export class SampleAttachmentServer implements AttachmentServer {
  /** How it stands with these; any other is here. */
  readonly stands = new Map<string, AttachmentState>();
  /** What has arrived, whole. */
  readonly arrived = new Map<string, Blob>();
  readonly #parts = new Map<string, Blob>();
  /** As if the connection were lost: nothing arrives. */
  isGone = false;
  /** As if its disk were full. */
  isFull = false;
  /** The pictures it can fetch from websites, by their address. One can take its time. */
  readonly websites = new Map<string, FetchedPicture | Promise<FetchedPicture | null>>();
  /** What the pages at these addresses call themselves. One can take its time. */
  readonly titles = new Map<string, string | Promise<string | null>>();
  /** The addresses it was asked to fetch, for a picture or for a title. */
  readonly fetched: string[] = [];

  states = async (ids: string[]) =>
    ids.map((id) => {
      const state = this.arrived.has(id) ? "here" : (this.stands.get(id) ?? "here");
      return { id, state };
    });

  begin = async (id: string, size: number): Promise<AttachmentArrival> => {
    if (this.isGone) throw new TypeError("Failed to fetch");
    return { have: this.#parts.get(id)?.size ?? 0, here: size === 0 };
  };

  send = async (id: string, size: number, at: number, part: Blob): Promise<AttachmentArrival> => {
    if (this.isGone) throw new TypeError("Failed to fetch");
    if (this.isFull) throw Object.assign(new Error("Internal Server Error"), { status: 500 });
    const before = this.#parts.get(id) ?? new Blob();
    if (at !== before.size) return { have: before.size, here: false };
    const now = new Blob([before, part]);
    this.#parts.set(id, now);
    if (now.size < size) return { have: now.size, here: false };
    this.arrived.set(id, now);
    return { have: size, here: true };
  };

  fetchPicture = async (address: string): Promise<FetchedPicture | null> => {
    this.fetched.push(address);
    return (await this.websites.get(address)) ?? null;
  };

  titleOf = async (address: string): Promise<string | null> => {
    this.fetched.push(address);
    return (await this.titles.get(address)) ?? null;
  };

  url = (id: string, name: string, options?: { save?: boolean }): string => {
    const arrived = this.arrived.get(id);
    // A browser can't play this one.
    if (!options?.save && name.endsWith(".mov")) return samplePhoto;
    if (!options?.save && name.endsWith(".webm")) return sampleVideo;
    if (!options?.save && name.endsWith(".ogg")) return sampleSound;
    const type = imageTypeOf(name);
    if (!type || options?.save) return attachmentUrl(id, name, options);
    return arrived ? URL.createObjectURL(new Blob([arrived], { type })) : samplePhoto;
  };
}

/** The sample photo as a file of this device. */
export async function gardenPhoto(name: string): Promise<File> {
  return new File([await (await fetch(samplePhoto)).blob()], name, { type: "image/svg+xml" });
}

/** Leaves this device in the middle of sending one: `share` of it has arrived. */
export function halfSent(
  number: number,
  share: number,
  { waits = false, trouble = null }: { waits?: boolean; trouble?: SendingTrouble | null } = {},
): void {
  const half = { file: new Blob(["x".repeat(1000)]), sent: Math.round(share * 1000) };
  const sending = { url: samplePhoto, ...half, waits, trouble };
  useSending.setState(({ files }) => ({ files: { ...files, [sampleId(number)]: sending } }));
}

/** The colours of the test photo's corners, as it is held upright: from the top left, clockwise. */
export const photoCorners = ["red", "green", "blue", "yellow"] as const;

/**
 * A photo as a phone makes it: 4000 × 3000 pixels, lying on its side, with a note to
 * turn it by a quarter, and with the place it was taken.
 */
export async function phonePhoto(name: string, long = 4000): Promise<File> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [long, long * 0.75];
  const context = canvas.getContext("2d")!;
  const { width, height } = canvas;
  const light = context.createLinearGradient(0, 0, width, height);
  light.addColorStop(0, "#8fb9dd");
  light.addColorStop(1, "#4c3524");
  context.fillStyle = light;
  context.fillRect(0, 0, width, height);
  // Leaves, so that it weighs what a photo does.
  for (let leaf = 0; leaf < 1500; leaf += 1) {
    const [x, y] = [(leaf * 7919) % width, (leaf * 6101) % height];
    context.fillStyle = `hsl(${80 + (leaf % 60)} 45% ${25 + (leaf % 40)}%)`;
    context.fillRect(x, y, 19 + (leaf % 43), 15 + (leaf % 61));
  }
  // Turned by a quarter to the right, the bottom left corner comes to the top left.
  const [topLeft, topRight, bottomRight, bottomLeft] = photoCorners;
  const side = height / 4;
  for (const [colour, x, y] of [
    [topLeft, 0, height - side],
    [topRight, 0, 0],
    [bottomRight, width - side, 0],
    [bottomLeft, width - side, height - side],
  ] as const) {
    context.fillStyle = colour;
    context.fillRect(x, y, side, side);
  }
  const drawn = await new Promise<Blob>((resolve) =>
    canvas.toBlob((blob) => resolve(blob!), "image/jpeg", 0.92),
  );
  const bytes = new Uint8Array(await drawn.arrayBuffer());
  // After the two bytes every JPEG begins with.
  return new File([bytes.slice(0, 2), exif(), bytes.slice(2)], name, { type: "image/jpeg" });
}

/** The part of a JPEG that says how it was held (6: a quarter to the right) and where: 52.5° N, 13.4° E. */
function exif(): Uint8Array<ArrayBuffer> {
  const tiff = new DataView(new ArrayBuffer(140));
  let at = 0;
  const short = (value: number) => (tiff.setUint16(at, value), (at += 2));
  const long = (value: number) => (tiff.setUint32(at, value), (at += 4));
  const entry = (tag: number, type: number, count: number, value: () => void) => {
    const end = at + 12;
    short(tag);
    short(type);
    long(count);
    value();
    at = end;
  };
  const letters = (text: string) => () => {
    for (const letter of text) tiff.setUint8(at++, letter.charCodeAt(0));
  };
  short(0x4d4d);
  short(42);
  long(8);
  const place = 38;
  short(2);
  entry(0x0112, 3, 1, () => short(6));
  entry(0x8825, 4, 1, () => long(place));
  long(0);
  at = place;
  short(4);
  entry(1, 2, 2, letters("N"));
  entry(2, 5, 3, () => long(92));
  entry(3, 2, 2, letters("E"));
  entry(4, 5, 3, () => long(116));
  long(0);
  at = 92;
  for (const part of [52, 1, 30, 1, 0, 1, 13, 1, 24, 1, 0, 1]) long(part);
  const head = [0xff, 0xe1, 0, 2 + 6 + tiff.byteLength, ...new TextEncoder().encode("Exif\0\0")];
  return new Uint8Array([...head, ...new Uint8Array(tiff.buffer)]);
}
