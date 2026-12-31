// Finding words in an open Page: in its title, its values or rows, then in each block
// of its text as the editor draws it, so what a block shows is found whatever kind it is.

import { foldText } from "@loom/contract";
import { createContext, useEffect, useState, type ReactNode } from "react";
import { drawnBlocks, drawnText } from "../find/drawn-text.ts";
import { FindBar } from "../find/find-bar.tsx";
import type { TextToFind } from "../find/finding.ts";
import { useFind } from "../find/use-find.ts";

/** Marks the copy of the title that carries its marks (page-title.tsx). */
export const titleCopy = { "data-title-copy": "" };

/** Whether the person finds words in the Page around it. */
export const FindingInPage = createContext(false);

/** An open Page (`children`, one `article`), with its bar. The way to it is in `PageMenu`. */
export function FindInPage({ pageId, children }: { pageId: string; children: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const find = useFind(place, () => {
    const page = place?.querySelector("article");
    return page ? pageToFind(page) : null;
  });
  const { close } = find;
  // Another Page starts without.
  useEffect(() => close, [pageId, close]);
  return (
    <div ref={setPlace} onKeyDown={find.onKeyDown}>
      <FindBar find={find} />
      <FindingInPage value={find.finding !== null}>{children}</FindingInPage>
    </div>
  );
}

/** What scrolls a Page: with something beside it, it does by itself (`with-side.tsx`). */
export const pageScroller = (within: Element): HTMLElement =>
  within.closest<HTMLElement>("[data-page-column], main")!;

function pageToFind(page: HTMLElement): TextToFind {
  const drawn = () => {
    const title = page.querySelector("[data-title-copy]");
    const name = title && drawnText(title);
    // A row's values or a Database's rows, and the text.
    // Not the code of a Custom block while that shows what it draws.
    const text = [...page.querySelectorAll("[data-values], .page-text")].filter(
      (each) => each.closest("[hidden]") === null,
    );
    return [...(name?.text ? [name] : []), ...text.flatMap(drawnBlocks)];
  };
  let shown = drawn();
  return {
    passages: () => {
      shown = drawn();
      return shown.map(({ text }) => foldText(text));
    },
    drawn: (passage) => shown[passage] ?? null,
    firstInSight: () => {
      const { top } = pageScroller(page).getBoundingClientRect();
      const first = shown.findIndex(
        ({ nodes }) => nodes[0]!.node.parentElement!.getBoundingClientRect().bottom > top,
      );
      return first < 0 ? shown.length : first;
    },
    goTo: () => {},
    get scroller() {
      return pageScroller(page);
    },
    watch: (changed) => {
      const observer = new MutationObserver(changed);
      observer.observe(page, { childList: true, characterData: true, subtree: true });
      return () => observer.disconnect();
    },
  };
}
