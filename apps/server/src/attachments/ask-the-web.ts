// A question to a website that must not reach anything the website couldn't reach itself:
// each address is checked (public-address.ts), at the first place and at one it sends on
// to, and what was checked is what is asked.

import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { isPublicAddress } from "./public-address.ts";
import type { Web } from "./web.ts";

/** A website may send on to another place this often. */
const mostRedirects = 5;

/** The answer of the website at `first`, and where that sent on to. Throws when there is none. */
export async function answerFrom(
  web: Web,
  first: URL,
  signal: AbortSignal,
  headers?: Record<string, string>,
): Promise<{ answer: IncomingMessage; at: URL }> {
  let url = first;
  for (let redirects = 0; redirects <= mostRedirects; redirects += 1) {
    const answer = await askAt(web, url, signal, headers);
    const { statusCode = 0 } = answer;
    if (statusCode === 200) return { answer, at: url };
    answer.destroy();
    if (statusCode < 300 || statusCode >= 400 || !answer.headers.location) break;
    url = new URL(answer.headers.location, url);
  }
  throw new Error("There is nothing there");
}

/** What is at `url` itself, whatever it answers. */
export async function askAt(
  web: Web,
  url: URL,
  signal: AbortSignal,
  headers?: Record<string, string>,
): Promise<IncomingMessage> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("No website");
  // An address in another spelling, 0x7f.1 say, is written out by now.
  const name = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(name) ? [name] : await web.addressesOf(name);
  // One that leads to both sides is up to something.
  if (addresses.length === 0 || !addresses.every((each) => isPublicAddress(each))) {
    throw new Error("It isn't on the internet");
  }
  let failed: unknown;
  for (const address of addresses) {
    try {
      // What was checked is what is asked: the name isn't looked up again.
      return await web.ask(url, address, signal, headers);
    } catch (error) {
      if (signal.aborted) throw error;
      failed = error;
    }
  }
  throw failed;
}
