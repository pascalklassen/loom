// The way out to websites: what a name leads to, and a request to one address of
// those. The two are apart so that what was looked up can be checked before it is
// asked, and nothing looks the name up a second time.
//
// It goes there itself, past any proxy that is set for this computer: a proxy would
// look the name up anew, where nobody checks what it leads to. Where only a proxy
// leads out, no picture is fetched, and its link stands.

import { lookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { z } from "zod";
import { isPublicAddress } from "./public-address.ts";

export interface Web {
  /** Every address a name leads to, the one to try first in front. */
  addressesOf: (name: string) => Promise<string[]>;
  /** Asks the website at `address`, and no other, for `url`. */
  ask: (
    url: URL,
    address: string,
    signal: AbortSignal,
    /** Beside the usual ones, or in their place. */
    headers?: Record<string, string>,
  ) => Promise<IncomingMessage>;
}

/** Another of the name's addresses is tried when one doesn't answer for this long. */
const connectMs = 5000;

/** `standIn`, in a test, says where a request goes that is meant for an address. */
export const theWeb = (
  addressesOf: Web["addressesOf"] = async (name) =>
    (await lookup(name, { all: true })).map(({ address }) => address),
  standIn: (address: string, port: number) => { host: string; port: number } = (host, port) => ({
    host,
    port,
  }),
): Web => ({
  addressesOf,
  ask: (url, address, signal, headers) =>
    new Promise((resolve, reject) => {
      const isSecure = url.protocol === "https:";
      const name = url.hostname;
      const asked = (isSecure ? httpsRequest : httpRequest)({
        // By its number, so there is nothing left to look up.
        ...standIn(address, Number(url.port) || (isSecure ? 443 : 80)),
        path: `${url.pathname}${url.search}`,
        // No cookie, no sign-in and no page it was found on; nor a name in the
        // address itself (`https://name:word@…`), which stays here.
        headers: {
          host: url.host,
          "user-agent": "Mozilla/5.0 (compatible; Loom)",
          accept: "image/avif,image/webp,image/*;q=0.9",
          "accept-encoding": "identity",
          ...headers,
        },
        // The website has to prove that it is the one of that name.
        ...(isSecure && isIP(name) === 0 ? { servername: name } : {}),
        // A connection of its own, which nothing else is said on.
        agent: false,
        signal,
      });
      const tooLong = setTimeout(() => asked.destroy(new Error("It doesn't answer")), connectMs);
      asked.on("socket", (socket) =>
        socket.once(isSecure ? "secureConnect" : "connect", () => clearTimeout(tooLong)),
      );
      asked.on("response", resolve);
      asked.on("error", (error) => {
        clearTimeout(tooLong);
        reject(error);
      });
      asked.end();
    }),
});

const standInWeb = z.object({
  /** What each name leads to, one answer after the other; the last one stays. */
  names: z.record(z.string(), z.array(z.array(z.string())).min(1)),
  /** The port on this computer where all websites are, whatever their address. */
  websites: z.int(),
  /** And the one that is asked instead of any address that isn't public. */
  home: z.int(),
});

/** A web of a test's own, on this computer (`--web`). What may be asked is decided as ever. */
export function webFrom(json: string): Web {
  const { names, websites, home } = standInWeb.parse(JSON.parse(json));
  const web = theWeb(
    async (name) => {
      const answers = names[name];
      if (!answers) throw new Error(`There's no ${name}`);
      return (answers.length > 1 ? answers.shift() : answers[0])!;
    },
    (address) => ({ host: "127.0.0.1", port: isPublicAddress(address) ? websites : home }),
  );
  return {
    ...web,
    // The websites here have no certificate.
    ask: (url, ...others) => web.ask(new URL(url.href.replace(/^https:/, "http:")), ...others),
  };
}
