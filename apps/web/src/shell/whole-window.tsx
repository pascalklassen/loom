// What fills the window instead of Loom, with nothing beside it: around a restore, and
// when Loom itself crashed.

import { useRef, type ReactNode } from "react";
import { host } from "../host.ts";
import { Page } from "./page.tsx";
import { useTitleBarLook } from "./title-bar.ts";

export function WholeWindow({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex h-svh flex-col overflow-hidden bg-background text-foreground">
      {host.titleBar && <WindowBar />}
      <main className="min-h-0 flex-1 overflow-auto">
        <Page title={title} {...(note === undefined ? {} : { note })}>
          {children}
        </Page>
      </main>
    </div>
  );
}

/** Where the page draws the window's title bar: it moves the window, and its buttons sit on it. */
function WindowBar() {
  const bar = useRef<HTMLElement>(null);
  useTitleBarLook(bar);
  return (
    <header
      ref={bar}
      data-title-bar
      className="min-h-11.5 shrink-0 bg-background text-foreground"
    />
  );
}
