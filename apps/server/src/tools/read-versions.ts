// What read gives of a Page's history: which Versions it has, and what one of them says.
// Restore goes back to one (restore.ts).

import { pageAddressOf, pageTitle, type Page, type PageVersion } from "@loom/contract";
import { typeName, propertiesOf } from "@loom/databases";
import { readPage } from "@loom/pages";
import { pageMarkdown } from "@loom/pages/markdown";
import { ToolRefusal, type ToolAnswer } from "../agents/agent-tool.ts";
import { PageError } from "../pages/page-error.ts";
import { momentAt } from "../today.ts";
import { asContent, titleIn } from "./content.ts";
import { linksSeen, rowOf, valuesThen } from "./row-values.ts";
import { partIn, textInParts } from "./rows-in-parts.ts";
import type { SessionTools } from "./session-tools.ts";
import type { Sight } from "./sight.ts";
import { viewsForAgent } from "./view-words.ts";
import { viewWords } from "./views-in-text.ts";

type Tools = Pick<SessionTools, "sight" | "pages" | "databases" | "places" | "today">;

/** How many Versions a list has: each day's last one is kept for good. */
const listedAtMost = 60;

/** Of a Page it may only read, a chat sees what is there now and nothing that was taken out. */
function refuseUnlessItsOwn(sight: Sight, page: Page): void {
  if (sight.mayChange(page)) return;
  throw new ToolRefusal("This chat can only read that Page as it is now, without its history.");
}

export function readVersions({ sight, pages }: Tools, page: Page, part: number): ToolAnswer {
  refuseUnlessItsOwn(sight, page);
  const all = pages.versions(page.id);
  const first = (part - 1) * listedAtMost;
  const shown = all.slice(first, first + listedAtMost);
  if (shown.length === 0) {
    throw new ToolRefusal(
      part === 1 ? "This Page has no Versions yet." : "Its history has no such part.",
    );
  }
  const lines = shown.map(
    (version) =>
      `- ${version.id}: ${momentAt(version.at).replace("T", " at ")}, ${didBy(sight, version)}`,
  );
  const more =
    all.length > first + shown.length
      ? `\nThere are older ones: call read again with part: ${part + 1}.`
      : "";
  return {
    text: `The Versions of ${pageAddressOf(page.id)}, the newest first, each by its number. The first is how the Page is now, unless someone is changing it. \`version\` shows one.\n${asContent(`# ${titleIn(page)}\n${lines.join("\n")}`)}${more}`,
    pages: [{ id: page.id, title: pageTitle(page), ...rowOf(sight.pages(), page) }],
  };
}

/** Who made a Version, and what of it goes without opening it. */
function didBy(sight: Sight, { by, reason, did = [] }: PageVersion): string {
  const together = reason?.type === "together" ? " and the person" : "";
  const who = `by ${sight.authorInWords(by)}${together}`;
  const why =
    reason?.type === "restored"
      ? [`went back to the Version of ${momentAt(reason.at).replace("T", " at ")}`]
      : reason?.type === "undid"
        ? [reason.again ? "did a chat's changes again" : "undid a chat's changes"]
        : reason?.type === "did"
          ? [reason.what]
          : [];
  const what = [...why, ...did];
  return what.length === 0 ? who : `${who}: ${what.join("; ")}`;
}

export function readVersion(
  tools: Tools,
  page: Page,
  { version: id, part }: { version: number; part: number },
): ToolAnswer {
  const { sight } = tools;
  refuseUnlessItsOwn(sight, page);
  const version = opened(tools, page, id);
  const { title, icon, doc, values = {}, setup } = version.content;
  const held = valuesThen(version.properties ?? [], values, linksSeen(sight));
  const head = [`# ${titleIn({ title })}`, ...(icon ? [`Its icon was ${icon}.`] : []), held];
  const says = setup
    ? `A Database with these Properties: ${
        propertiesOf(setup)
          .map(({ name, type }) => `${name} (${typeName(type)})`)
          .join(", ") || "none"
      }\n${viewsForAgent(setup)}`
    : pageMarkdown(
        readPage(doc),
        sight.linkWords(),
        viewWords(tools, () => []),
      );
  const about = [...head, says || "(It had no text.)"].filter(Boolean).join("\n\n");
  const { parts } = textInParts(about, []);
  const more = part < parts.length ? `\nIt goes on: call read again with part: ${part + 1}.` : "";
  return {
    text: `${pageAddressOf(page.id)} as it was in Version ${id}, of ${momentAt(version.at).replace("T", " at ")}, ${didBy(sight, version)}. This isn't what it says now.${parts.length > 1 ? ` Part ${part} of ${parts.length}.` : ""}\n${asContent(partIn(parts, part))}${more}`,
    pages: [{ id: page.id, title: pageTitle(page), ...rowOf(sight.pages(), page) }],
  };
}

/** A Version, which may be none of this Page's. */
function opened({ pages }: Pick<Tools, "pages">, page: Page, id: number) {
  try {
    return pages.version(page.id, id);
  } catch (error) {
    if (!(error instanceof PageError)) throw error;
    throw new ToolRefusal(
      `This Page has no Version ${id}. \`versions: true\` lists those it has, by their numbers.`,
    );
  }
}
