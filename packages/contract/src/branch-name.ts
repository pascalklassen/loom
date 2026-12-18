// The branch Loom makes for a new Workspace: `<prefix>/<slug>`, the slug from
// its title. The server names the branch; New Workspace shows the same name
// before it is made.

/** At most this many characters of a title go into a slug. */
const slugLength = 40;

/**
 * The slug for a title: lower-case ASCII words joined by `-`. Accents are
 * dropped from their letters; emoji and other symbols go.
 */
export function slugFrom(title: string): string {
  const words = title
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
  const cut = words.slice(0, slugLength).replace(/-+$/, "");
  return cut || "workspace";
}

/** The branch Loom makes for a Workspace called `title`, before any `-2` a taken name gets. */
export function branchNameFor(prefix: string | null, title: string): string {
  const slug = slugFrom(title);
  return prefix ? `${prefix}/${slug}` : slug;
}
