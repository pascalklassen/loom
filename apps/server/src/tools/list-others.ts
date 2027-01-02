// What find lists beside the Pages that are there: what is in the Trash, the chats and the
// Workspaces, of those the Session sees.

import { counted, pageTitle, type LoomToolInput, type ToolPage } from "@loom/contract";
import type { ToolAnswer } from "../agents/agent-tool.ts";
import { momentAt } from "../today.ts";
import { asContent, linkTo, linkToPage } from "./content.ts";
import type { SessionTools } from "./session-tools.ts";

/** How many are listed at once. */
const listedAtOnce = 100;

interface Line {
  /** What its words are looked for in. */
  name: string;
  line: string;
  page?: ToolPage;
}

export function listOthers(
  tools: Pick<SessionTools, "sight" | "trash">,
  {
    list,
    words = "",
    after = 0,
  }: Pick<LoomToolInput<"find">, "words" | "after"> & {
    list: NonNullable<LoomToolInput<"find">["list"]>;
  },
): ToolAnswer {
  const asked = words.toLowerCase().split(/\s+/).filter(Boolean);
  const all = linesOf[list](tools).filter(({ name }) =>
    asked.every((word) => name.toLowerCase().includes(word)),
  );
  const shown = all.slice(after, after + listedAtOnce);
  const left = all.length - after - shown.length;
  const text = [
    all.length === 0
      ? `${none[list]}${asked.length > 0 ? " with all of these words in its name" : ""}.`
      : `${counted(all.length, called[list])}, the newest first.`,
    ...(shown.length > 0 ? [asContent(shown.map(({ line }) => `- ${line}`).join("\n"))] : []),
    ...(left > 0 ? [`${left} more: call find again with after: ${after + shown.length}.`] : []),
  ];
  return {
    text: text.join("\n"),
    found: all.length,
    pages: shown.flatMap(({ page }) => page ?? []),
  };
}

const called = { trash: "thing", chats: "chat", workspaces: "Workspace" } as const;
const none = {
  trash: "The Trash has nothing that this chat sees",
  chats: "This chat sees no chat",
  workspaces: "This chat sees no Workspace",
} as const;

const linesOf: Record<
  keyof typeof called,
  (tools: Pick<SessionTools, "sight" | "trash">) => Line[]
> = {
  trash: ({ sight, trash }) =>
    sight.deleted(trash.list()).map((entry) => {
      const page = entry.pages[0]!;
      const when = `deleted ${momentAt(entry.at).replace("T", " at ")} by ${sight.authorInWords(entry.by)}`;
      const inside = entry.pages.length - 1;
      const what =
        entry.kind === "rows" && entry.rows > 1
          ? `, and ${counted(entry.rows - 1, "more row")} that come back with it`
          : inside > 0
            ? `, with ${counted(inside, "Page")} in it`
            : "";
      return {
        name: entry.pages.map(({ title }) => title).join(" "),
        line: `${linkToPage(page)}${what}, ${when}`,
        page: { id: page.id, title: pageTitle(page) },
      };
    }),
  chats: ({ sight }) =>
    sight.chats().map(({ id, title, updatedAt, where }) => ({
      name: title,
      line: `${linkTo({ kind: "chat", id }, title)}${where}, last changed ${momentAt(updatedAt).replace("T", " at ")}`,
    })),
  workspaces: ({ sight }) => sight.workspaces().map(({ title, line }) => ({ name: title, line })),
};
