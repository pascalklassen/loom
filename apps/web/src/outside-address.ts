// Addresses that lead out of Loom.

/** Holds the address of a link that asks before it opens (chats/all-projects.tsx). */
export const asksFirst = "data-asks-first";

/** The whole address of what isn't this Loom's own; null for what is, and for none. */
export function outsideAddress(address: string | undefined): string | null {
  if (!address) return null;
  const { origin, href: here } = window.location;
  // What can't be read as an address leads to nothing of Loom's either.
  if (!URL.canParse(address, here)) return address;
  const url = new URL(address, here);
  return url.origin === origin ? null : url.href;
}

/** What stands for a picture from elsewhere, which isn't loaded. */
export const wordsForPicture = (alt: string | undefined): string => `[${alt || "image"}]`;
