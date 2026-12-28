// Which addresses a link in a Page may lead to.

/** What a click may open: a website, a mail or a call. Never a script, a file or a place in Loom. */
const opened = ["https:", "http:", "mailto:", "tel:"];

/** The address, written out as the browser reads it, or null for one no link may have. */
export function webAddress(address: string | null | undefined): string | null {
  const url = URL.parse(address ?? "");
  return url && opened.includes(url.protocol) ? url.href : null;
}
