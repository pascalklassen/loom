// Which addresses a link in a Page or a row may lead to, and which are Loom's own.

import { linkTargetAt, type LinkTarget } from "./link.ts";

/**
 * What a click may open: a website, a mail or a call. Never a script, a file or a place
 * in Loom. The desktop app hands these to the system's own programs, and nothing else.
 */
const opened = ["https:", "http:", "mailto:", "tel:"];

/** The address, written out as the browser reads it, or null for one no link may have. */
export function webAddress(address: string | null | undefined): string | null {
  const url = URL.parse(address ?? "");
  return url && opened.includes(url.protocol) ? url.href : null;
}

/** The same for what a person types, who leaves "https://" and "mailto:" out. */
export function typedAddress(typed: string): string | null {
  const words = typed.trim();
  if (words === "" || /\s/.test(words)) return null;
  if (/^[^@/:?]+@[^@/:?]+\.[^@/:?.]{2,}$/.test(words)) return webAddress(`mailto:${words}`);
  // A name with a dot and an ending: "example.com/beans", and not "beans".
  if (/^[^/:@?#]+\.[^/:@?#.\d][^/:@?#.]+(?::\d+)?(?:[/?#]|$)/.test(words)) {
    return webAddress(`https://${words}`);
  }
  return webAddress(words);
}

/**
 * What an address of Loom's leads to, or null for any other. Whether Loom has that is
 * for the caller to say: the same Loom has another address on each device, so where it
 * stands isn't looked at.
 */
export function loomAddressed(address: string | null | undefined): LinkTarget | null {
  const url = URL.parse(address ?? "");
  if (!url || !/^https?:$/.test(url.protocol)) return null;
  return linkTargetAt(url.pathname + url.search + url.hash);
}
