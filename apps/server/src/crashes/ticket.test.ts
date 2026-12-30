// What of a crash goes out to Loom's public repository: what is in the code, and none of
// what the person wrote.

import type { CrashReport } from "@loom/contract";
import { expect, test } from "vitest";
import type { Build } from "./build.ts";
import { sayableMessage, ticketOf } from "./ticket.ts";

const build: Build = { is: "known", name: "commit dea3af4", at: 0 };

/** As the window under `pnpm dev` on Windows says it. */
const crash: CrashReport = {
  name: "TypeError",
  message: "Cannot read properties of null (reading 'from')",
  stack: `TypeError
    at byPos (http://localhost:5173/node_modules/.vite/deps/@tiptap_pm_view.js?v=1a2b3c4d:4922:23)
    at Array.sort (<anonymous>)
    at buildTree (http://localhost:5173/node_modules/.vite/deps/@tiptap_pm_view.js?v=1a2b3c4d:4906:77)
    at Plugin.init (http://localhost:5173/src/pages/marked-text.tsx?t=1767:106:53)
    at markedChanges (http://localhost:5173/@fs/C:/Users/Ada%20L/loom/packages/pages/src/marked-changes.ts:29:3)
    at markedChanges (http://localhost:5173/@fs/C:/Users/Ada/loom/packages/pages/src/marked-changes.ts:30:3)
    at spy (chrome-extension://abcdef/content.js:1:1)`,
  components: `
    at MarkedText (http://localhost:5173/src/pages/marked-text.tsx:28:3)
    at div
    at Outlet (http://localhost:5173/node_modules/.vite/deps/@tanstack_react-router.js?v=1:1:1)
    at AsItStood (http://localhost:5173/src/pages/old-version.tsx:144:3)`,
  route: "/pages/$pageId/",
  asked: ["history"],
  window: "desktop",
  insisted: false,
};
const ticket = (changes: Partial<CrashReport> = {}) =>
  ticketOf({ ...crash, ...changes }, build, { system: "win32" });

test("a ticket says what crashed, where in the code and in which Loom", () => {
  const { title, body, mark } = ticket();
  expect(title).toBe("Crash on /pages/$pageId/: Cannot read properties of null (reading 'from')");
  expect(body)
    .toBe(`A screen crashed, and Loom filed this by itself. It holds only what is in Loom's code:
nothing from Pages, no titles and no addresses.

- Error: \`TypeError\`, \`Cannot read properties of null (reading 'from')\`
- Place: \`/pages/$pageId/\`
- With: \`history\`
- Loom: commit dea3af4
- Window: the desktop app, server on win32

### Stack

\`\`\`
byPos node_modules/.vite/deps/@tiptap_pm_view.js:4922:23
buildTree node_modules/.vite/deps/@tiptap_pm_view.js:4906:77
Plugin.init apps/web/src/pages/marked-text.tsx:106:53
markedChanges packages/pages/src/marked-changes.ts:29:3
markedChanges packages/pages/src/marked-changes.ts:30:3
spy (elsewhere)
\`\`\`

### Components

\`\`\`
MarkedText apps/web/src/pages/marked-text.tsx:28:3
AsItStood apps/web/src/pages/old-version.tsx:144:3
\`\`\`

<!-- ${mark} -->`);
});

test("nothing the person wrote goes out, wherever it stands", () => {
  const { title, body } = ticket({
    name: "Miete Januar",
    message: 'Invalid content for node doc: <paragraph("Miete Januar 800 €")>',
    stack: `Miete Januar
Miete Januar (http://localhost:5173/src/a.ts:1:2)
    at Object.Miete Januar (http://localhost:5173/src/pages/a.ts:1:2)
    at read (http://localhost:5173/pages/Miete-Januar:1:2)
    at read (file:///C:/Users/Miete/Januar.js:1:2)`,
    route: "/pages/Miete Januar",
    asked: ["Miete", "history"],
  });
  expect(title).toBe("Crash: Error");
  expect(title + body).not.toMatch(/Miete|Januar|800/);
  expect(body).toContain("whose message is left out as it may quote a Page");
});

test("a message goes out only if it is one that names nothing but code", () => {
  const said = [
    "Cannot read properties of undefined (reading '0')",
    "items.map is not a function",
    "(intermediate value).at(...) is not a function",
    "null is not an object (evaluating 'rested.from')",
    "rested is null",
    "Cannot access 'rows' before initialization",
    "Maximum call stack size exceeded",
  ];
  for (const message of said) expect(sayableMessage(message)).toBe(message);
  expect(
    sayableMessage("Minified React error #31; visit https://react.dev/errors/31?args[]=Miete"),
  ).toBe("Minified React error #31");
  const kept = [
    "Cannot read properties of undefined (reading 'Miete')",
    `Unexpected token 'M', "Miete 800" is not valid JSON`,
    "number 800 is not iterable (cannot read property Symbol(Symbol.iterator))",
    "items.map is not a function\nMiete",
    "No Property is called Miete",
  ];
  for (const message of kept) expect(sayableMessage(message)).toBeNull();
});

const built = (hash: string, line: number, file = "index") => ({
  stack: `    at Xe (http://127.0.0.1:7420/assets/${file}-${hash}.js:40:${line})`,
});

test("the same crash has the same mark in another build, and another crash another one", () => {
  expect(ticket(built("AbCd1234", 7)).mark).toBe(ticket(built("Zy_x-987", 900)).mark);
  expect(ticket(built("AbCd1234", 7, "pages")).mark).not.toBe(ticket(built("AbCd1234", 7)).mark);
  expect(ticket({ message: "rows is not iterable" }).mark).not.toBe(ticket().mark);
});
