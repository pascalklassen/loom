// What the page at an address calls itself, for a link the person pastes. The address is
// asked as one of a picture is (attachments/ask-the-web.ts): nothing that isn't on the
// internet, and nothing about why there is no title.

import type { IncomingMessage } from "node:http";
import { answerFrom } from "../attachments/ask-the-web.ts";
import type { Web } from "../attachments/web.ts";
import { titleIn } from "./title-in.ts";

/** So long may one take: the link stands there with its address meanwhile. */
const allMs = 10_000;
/** The title is in a page's head, which some fill with a megabyte of code before it. */
const mostBytes = 2 * 1024 * 1024;
/** So many are asked at a time, over all windows; the others wait. */
const atOnce = 6;

/** Where a website sends whoever isn't signed in, or hasn't agreed to something yet. */
const doors = {
  host: /^(?:accounts?|auth|consent|id|login|signin|sso)\./,
  path: /\/(?:auth|consent|log-?in|sign-?in|sso)\b/i,
};
const isDoor = ({ hostname, pathname }: URL): boolean =>
  doors.host.test(hostname) || doors.path.test(pathname);

export class WebsiteTitles {
  readonly #web: Web;
  #running = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(web: Web) {
    this.#web = web;
  }

  /** Null when there is none to be had, for whatever reason. */
  async of(address: string, signal?: AbortSignal): Promise<string | null> {
    while (this.#running >= atOnce) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    this.#running += 1;
    try {
      const url = new URL(address);
      const over = AbortSignal.any([AbortSignal.timeout(allMs), ...(signal ? [signal] : [])]);
      const { answer, at } = await answerFrom(this.#web, url, over, {
        accept: "text/html,application/xhtml+xml",
      });
      try {
        // "Sign in" is the title of the door, not of what is behind it.
        return isDoor(at) && !isDoor(url) ? null : await titleOf(answer);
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
}

async function titleOf(answer: IncomingMessage): Promise<string | null> {
  const { "content-type": type = "", "content-encoding": packed = "identity" } = answer.headers;
  if (!/^(?:text\/html|application\/xhtml\+xml)\b/i.test(type) || packed !== "identity") {
    return null;
  }
  const chunks: Buffer[] = [];
  let have = 0;
  /** The last letters before a chunk: "</title>" may be cut in two. */
  let before = "";
  for await (const chunk of answer as AsyncIterable<Buffer>) {
    chunks.push(chunk);
    have += chunk.length;
    const letters = before + chunk.toString("latin1");
    // More of it is asked for only while the title may be still to come.
    if (/<\/title/i.test(letters)) {
      const title = titleIn(Buffer.concat(chunks), type);
      if (title !== null) return title;
    }
    if (/<body\b/i.test(letters) || have >= mostBytes) break;
    before = letters.slice(-10);
  }
  return null;
}
