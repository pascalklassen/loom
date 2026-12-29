// Loom's own copy of a picture on a website, for what the person pastes from there:
// the window never asks the website itself, and the Page never shows what lies there.
//
// The address is the website's choice, so asking for it must not reach anything the
// website couldn't reach itself (public-address.ts), at the first address or at one
// it sends on to. What comes back is kept only when it is a picture inside. The
// answer never says why there is none: whoever asks for an address here learns
// nothing about what is behind it.

import { imageTypeOf, maxAttachmentBytes, type FetchedPicture } from "@loom/contract";
import { isIP } from "node:net";
import type { IncomingMessage } from "node:http";
import type { Attachments } from "./attachments.ts";
import { pictureHeadBytes, pictureIn } from "./picture-in.ts";
import { isPublicAddress } from "./public-address.ts";
import type { Web } from "./web.ts";

/** So long may one take, from the first question to the last byte. */
const allMs = 30_000;
/** A website may send on to another place this often. */
const mostRedirects = 5;
/** So many are fetched at a time, over all windows; the others wait. */
const atOnce = 6;

export class PictureFetcher {
  readonly #web: Web;
  readonly #attachments: Pick<Attachments, "add">;
  #running = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(web: Web, attachments: Pick<Attachments, "add">) {
    this.#web = web;
    this.#attachments = attachments;
  }

  /** Keeps the picture at `address` as an Attachment. Null when that can't be, for whatever reason. */
  async fetch(address: string, signal?: AbortSignal): Promise<FetchedPicture | null> {
    await this.#turn();
    try {
      const url = new URL(address);
      const over = AbortSignal.any([AbortSignal.timeout(allMs), ...(signal ? [signal] : [])]);
      const answer = await this.#answerOf(url, over);
      try {
        return await this.#keep(answer, url);
      } finally {
        answer.destroy();
      }
    } catch {
      return null;
    } finally {
      this.#running -= 1;
      this.#waiting.shift()?.();
    }
  }

  async #turn(): Promise<void> {
    while (this.#running >= atOnce) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    this.#running += 1;
  }

  /** The website's answer, wherever it sends on to; each place is checked like the first. */
  async #answerOf(first: URL, signal: AbortSignal): Promise<IncomingMessage> {
    let url = first;
    for (let redirects = 0; redirects <= mostRedirects; redirects += 1) {
      const answer = await this.#ask(url, signal);
      const { statusCode = 0, headers } = answer;
      if (statusCode === 200) return answer;
      answer.destroy();
      if (statusCode < 300 || statusCode >= 400 || !headers.location) break;
      url = new URL(headers.location, url);
    }
    throw new Error("There is no picture");
  }

  async #ask(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("No website");
    // An address in another spelling, 0x7f.1 say, is written out by now.
    const name = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(name) ? [name] : await this.#web.addressesOf(name);
    // One that leads to both sides is up to something.
    if (addresses.length === 0 || !addresses.every((each) => isPublicAddress(each))) {
      throw new Error("It isn't on the internet");
    }
    let failed: unknown;
    for (const address of addresses) {
      try {
        // What was checked is what is asked: the name isn't looked up again.
        return await this.#web.ask(url, address, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        failed = error;
      }
    }
    throw failed;
  }

  /** Takes it in once its first bytes are a picture's. What is none never gets to the disk. */
  async #keep(answer: IncomingMessage, url: URL): Promise<FetchedPicture | null> {
    const { "content-length": length = 0, "content-encoding": packed = "identity" } =
      answer.headers;
    if (Number(length) > maxAttachmentBytes || packed !== "identity") return null;
    const bytes = (answer as AsyncIterable<Buffer>)[Symbol.asyncIterator]();
    const chunks: Buffer[] = [];
    let have = 0;
    while (have < pictureHeadBytes) {
      const { done, value } = await bytes.next();
      if (done) break;
      chunks.push(value);
      have += value.length;
    }
    const head = Buffer.concat(chunks);
    const picture = pictureIn(head);
    if (!picture) return null;
    const { type, width, height } = picture;
    const name = nameOf(url, type);
    const added = await this.#attachments.add(
      name,
      (async function* () {
        yield head;
        yield* { [Symbol.asyncIterator]: () => bytes };
      })(),
    );
    return { ...added, name, width, height };
  }
}

/** By what it is, as an address may end in anything. */
const endings: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
};

/** What it is called there, with the ending of what it is, since it is served by that. */
function nameOf({ pathname }: URL, type: string): string {
  let name = pathname.slice(pathname.lastIndexOf("/") + 1);
  try {
    name = decodeURIComponent(name);
  } catch {
    // It stays as the address has it.
  }
  name = name
    .toWellFormed()
    .replaceAll(/[\p{Cc}/\\]+/gu, " ")
    .trim();
  if (imageTypeOf(name) === type && name.length <= 200) return name;
  return `${name.replace(/\.[^.]{0,5}$/, "").slice(0, 190) || "Picture"}.${endings[type]}`;
}
