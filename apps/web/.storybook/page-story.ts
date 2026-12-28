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
