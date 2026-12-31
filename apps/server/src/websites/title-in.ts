// The title in the first part of a website's page, as a browser's tab would show it.

import { longestWebsiteTitle } from "@loom/contract";
import { decodeHTML } from "entities";

/** By what the website says of its letters, in its answer or in the page; else UTF-8. */
function lettersOf(bytes: Uint8Array, contentType: string): string {
  const said =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(bytes))?.[1];
  try {
    return new TextDecoder(said ?? "utf-8").decode(bytes);
  } catch {
    // Letters nobody has heard of.
    return new TextDecoder().decode(bytes);
  }
}

/** What isn't said to a reader, and might hold a "<title>" of its own. */
const apart = /<!--[^]*?-->|<(script|style|svg|noscript|template)\b[^]*?<\/\1\s*>/gi;

/** Null when there is none in it. */
export function titleIn(bytes: Uint8Array, contentType: string): string | null {
  const page = lettersOf(bytes, contentType).replaceAll(apart, " ");
  const title = /<title\b[^>]*>([^<]*)<\/title\s*>/i.exec(page)?.[1];
  const words = decodeHTML(title ?? "")
    .toWellFormed()
    .replaceAll(/[\s\p{Cc}\p{Cf}]+/gu, " ")
    .trim();
  if (words === "") return null;
  if (words.length <= longestWebsiteTitle) return words;
  // Never in the middle of a sign that takes two places.
  const cut = words.slice(0, longestWebsiteTitle - 1).replace(/[\ud800-\udbff]$/, "");
  return `${cut.trimEnd()}…`;
}
