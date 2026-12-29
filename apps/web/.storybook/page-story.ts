// What the stories of an open Page share: the frame at that Page, with its server
// in the story, and the ways to its title, its text and what was kept.

import type { Page } from "@loom/contract";
import type { PageDoc } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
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
