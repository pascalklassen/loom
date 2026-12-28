// A Vitest browser command that makes Chromium a touch screen, or a mouse's
// again: with touch on, `(pointer: coarse)` and `(any-pointer: coarse)` match,
// so the kit's controls take a thumb's size as they do on a phone. touch.ts
// calls it before each story, through touch-targets.ts.

import type { BrowserCommand, BrowserCommandContext } from "vitest/node";

type Page = BrowserCommandContext["page"];
type Session = Awaited<ReturnType<BrowserCommandContext["context"]["newCDPSession"]>>;

const sessions = new WeakMap<Page, Session>();

export const setTouch: BrowserCommand<[on: boolean]> = async ({ page, context }, on) => {
  let session = sessions.get(page);
  if (session === undefined) {
    session = await context.newCDPSession(page);
    sessions.set(page, session);
  }
  await session.send(
    "Emulation.setTouchEmulationEnabled",
    on ? { enabled: true, maxTouchPoints: 5 } : { enabled: false },
  );
};
