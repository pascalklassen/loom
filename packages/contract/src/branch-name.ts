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

/**
 * The branch Loom will make for `title`: `branchNameFor`, with `-2`, `-3` …
 * while a name is in `taken` (the branches here and on origin), as the server
 * skips them.
 */
export function freeBranchName(
  prefix: string | null,
  title: string,
  taken: ReadonlySet<string>,
): string {
  const base = branchNameFor(prefix, title);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  }
}

/**
 * What a search names when it names one GitHub item: `#12`, `12`, or an
 * issue's or PR's URL (with its kind and `owner/name` repository); null for
 * anything else.
 */
export function itemReference(
  query: string,
): { number: number } | { number: number; kind: "issue" | "pr"; repo: string } | null {
  const number = /^#?(\d+)$/.exec(query);
  if (number) return { number: Number(number[1]) };
  const url = /^https?:\/\/[^/\s]+\/([^/\s]+\/[^/\s]+)\/(issues|pull)\/(\d+)(?:[/?#]\S*)?$/.exec(
    query,
  );
  if (!url) return null;
  return { number: Number(url[3]), kind: url[2] === "pull" ? "pr" : "issue", repo: url[1]! };
}
