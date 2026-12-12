// A link inside a markdown file (plan phase 8, markdown tabs): which file of
// the checkout it names, read from the linking file's folder as GitHub does.

/**
 * The checkout path `href` names from the file at `from`, or null when it
 * names none: an address elsewhere, a heading of this file, or a path that
 * leaves the checkout.
 */
export function linkedPath(from: string, href: string): string | null {
  if (href.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(href)) return null;
  const bare = href.replace(/[?#].*$/s, "");
  if (!bare) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    decoded = bare;
  }
  const folder = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
  const start = decoded.startsWith("/") ? [] : folder.split("/").filter(Boolean);
  const parts = [...start];
  for (const part of decoded.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.length > 0 ? parts.join("/") : null;
}
