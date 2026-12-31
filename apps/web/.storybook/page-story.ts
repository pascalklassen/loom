// What the stories of an open Page share: the frame at that Page, with its server
// in the story, and the ways to its title, its text and what was kept.

import type { Page } from "@loom/contract";
import { headingLevelOf, type PageDoc } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "./app-at.ts";
import { seedSidebar } from "./sidebar-data.ts";
import { samplePage, SamplePageServer, type SamplePageServers } from "../src/pages/page-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";

export type Loaded = Record<string, unknown>;
export type Canvas = ReturnType<typeof within>;

export const serverOf = (loaded: Loaded, id: string) =>
  (loaded.pageServers as SamplePageServers).of(id);

/** The story at a Page of this text, with others around it. */
export function writingOn(page: Page, doc?: PageDoc, format?: number) {
  return {
    ...appAt(`/pages/${page.id}`),
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const servers = loaded.pageServers as SamplePageServers;
      servers.put(page.id, new SamplePageServer(page.title, doc, format));
      return seeded((queryClient: QueryClient) => {
        const undo = seedSidebar(queryClient);
        queryClient.setQueryData(pagesQuery.queryKey, [
          samplePage("9a000000-0000-4000-8000-0000000000aa", "Reading list", 9000),
          page,
        ]);
        return undo;
      })({ loaded });
    },
  };
}

export const titleOf = (canvas: Canvas) =>
  canvas.findByRole("textbox", { name: "Page title" }) as Promise<HTMLTextAreaElement>;
export const textOf = (canvas: Canvas) => canvas.findByRole("textbox", { name: "Text" });
/** Resolves once the server has the text, a line for each block. */
export const kept = (loaded: Loaded, id: string, text: string) =>
  waitFor(() => expect(serverOf(loaded, id).text).toBe(text));

/** Puts the caret before the letter at `at` of these words. */
export function caretIn(element: HTMLElement, at: number): void {
  element.closest<HTMLElement>("[contenteditable=true]")!.focus();
  document.getSelection()!.collapse(element.firstChild, at);
}

/** Opens the menu of the block these words are in, by its grip. */
export async function openMenu(canvas: Canvas, words: string): Promise<HTMLElement> {
  const text = await textOf(canvas);
  const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
  const { left, top } = (await within(text).findByText(words)).getBoundingClientRect();
  await fireEvent.pointerMove(text, { ...mouse, clientX: left + 4, clientY: top + 4 });
  const grip = await canvas.findByRole("button", { name: "Move or change this block" });
  await fireEvent.pointerDown(grip, mouse);
  await fireEvent.pointerUp(grip, mouse);
  return screen.findByRole("menu");
}

export type Copied = Partial<Record<"text/html" | "text/plain" | "vscode-editor-data", string>>;

/** Pastes at the caret, as the browser does with this on the clipboard. */
export async function paste(
  canvas: Canvas,
  copied: Copied | DataTransfer,
): Promise<ClipboardEvent> {
  const clipboardData = new DataTransfer();
  const given =
    copied instanceof DataTransfer
      ? copied.types.map((type) => [type, copied.getData(type)] as const)
      : Object.entries(copied);
  for (const [type, data] of given) clipboardData.setData(type, data);
  const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
  const text = await textOf(canvas);
  text.focus();
  text.dispatchEvent(event);
  return event;
}

/** A Page's text as an outline: a line for each line, with the sign of its kind before it. */
export function outline(doc: Node): string {
  const lines: string[] = [];
  const add = (node: Node, sign: string, indent: string) => {
    if (node.isTextblock) {
      const level = headingLevelOf(node);
      const own = level === null ? "" : `${"#".repeat(level)} `;
      lines.push(`${indent}${sign}${own}${node.textContent}`.trimEnd());
      return;
    }
    if (node.isLeaf) {
      lines.push(`${indent}---`);
      return;
    }
    // Nobody sees such a list, so none may be left.
    if (node.childCount === 0) lines.push(`${indent}(an empty ${node.type.name})`);
    node.forEach((child, _offset, index) => {
      switch (node.type.name) {
        case "bulletList":
          return add(child, "- ", indent);
        case "orderedList":
          return add(child, `${index + 1}. `, indent);
        case "taskList":
          return add(child, child.attrs["checked"] ? "[x] " : "[ ] ", indent);
        case "blockquote":
          return add(child, "> ", indent);
        case "columns":
          return add(child, "| ", indent);
        case "tabs":
          lines.push(`${indent}[${child.attrs["title"]}]`);
          return child.forEach((block) => add(block, "", `${indent}  `));
        case "fold":
          return add(child, index === 0 ? "▸ " : "", index === 0 ? indent : `${indent}  `);
        default:
          return add(child, index === 0 ? sign : "", index === 0 ? indent : `${indent}  `);
      }
    });
  };
  doc.forEach((node) => add(node, "", ""));
  return lines.join("\n");
}
