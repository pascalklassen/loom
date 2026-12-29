// What a thumb answers is at least 44 px tall on a touch screen
// (docs/STYLEGUIDE.md, Small screens). A phone's or a tablet's story is drawn
// under touch (touch.ts); after its play function this measures every control
// on the page. A control inside a <label> is measured by the label, which a tap
// answers too, and one with an `after:` margin or cover by that. A link inside
// a line of text is left out: it is as tall as the line.
//
// touch-targets.baseline.json lists, per story, the small controls let through,
// by role and name (heights differ with each platform's fonts). It is empty,
// and only ever shrinks: a small control fails its story, and so does a line
// for one that was fixed.

import { afterEach, expect } from "vitest";
import { commands, page } from "vitest/browser";
import { settled } from "./settled.ts";
import baseline from "./touch-targets.baseline.json";
import { onTouchScreen } from "./touch.ts";

const known: Record<string, string[]> = baseline;

declare module "vitest/browser" {
  interface BrowserCommands {
    /** Defined in touch-command.ts, registered in vitest.config.ts. */
    setTouch: (on: boolean) => Promise<void>;
  }
}

globalThis.loomSetTouch = (on) => commands.setTouch(on);
globalThis.loomSetSize = ({ width, height }) => page.viewport(width, height);

const thumb = 44;
const controls = [
  "button",
  "a[href]",
  "input:not([type=hidden])",
  "select",
  "textarea",
  "summary",
  ...[
    "button",
    "link",
    "tab",
    "switch",
    "checkbox",
    "radio",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "option",
    "treeitem",
    "combobox",
  ].map((role) => `[role=${role}]`),
].join(", ");

afterEach(async (context) => {
  const { story } = context as { story?: { globals?: { viewport?: { value?: string } } } };
  const { storyId } = context.task.meta as { storyId?: string };
  if (storyId === undefined || !onTouchScreen(story?.globals)) return;
  // A story that already failed has nothing worth measuring.
  if ((context.task.result?.errors?.length ?? 0) > 0) return;

  // What draws late (a diff's hunk bars, say) is measured too.
  await settled();
  await transitionsEnd();
  const small = smallTargets();
  const found = small.map(({ control }) => control).toSorted();
  // (The linter can't see that a setup file's afterEach runs inside each test.)
  // oxlint-disable-next-line vitest/no-standalone-expect
  expect(
    found,
    `On a touch screen, each control is at least ${thumb} px tall. The kit's controls grow to it by themselves; one of your own takes \`touch:min-h-11\`, and a box around them a min-h-, not an h-. Under ${thumb} px now: ${small.map(({ control, height }) => `${control} (${height} px)`).join(", ")}`,
  ).toEqual((known[storyId] ?? []).toSorted());
});

/** Each control a thumb would miss, named as `button "Close"`, with its height. */
function smallTargets(): { control: string; height: number }[] {
  return controlsIn(document.body).flatMap((control) => {
    if (control.closest("[inert], [hidden], [aria-hidden=true]")) return [];
    const style = getComputedStyle(control);
    if (style.display === "inline" || style.visibility === "hidden") return [];
    const target = control.closest("label") ?? control;
    const { width, height: drawn } = target.getBoundingClientRect();
    if (width === 0 && drawn === 0) return [];
    const height = Math.max(drawn, reachOf(control));
    return Math.round(height) < thumb
      ? [{ control: named(control), height: Math.round(height) }]
      : [];
  });
}

function named(control: HTMLElement): string {
  const role = control.getAttribute("role") ?? control.tagName.toLowerCase();
  const name =
    control.getAttribute("aria-label") ??
    control.getAttribute("title") ??
    control.textContent?.trim().replaceAll(/\s+/g, " ").slice(0, 40) ??
    "";
  return name === "" ? role : `${role} "${name}"`;
}

/** Every control under `root`, a component's shadow root (the file tree's) included. */
function controlsIn(root: ParentNode): HTMLElement[] {
  const inside = [...root.querySelectorAll("*")].flatMap(({ shadowRoot }) =>
    shadowRoot ? controlsIn(shadowRoot) : [],
  );
  return [...root.querySelectorAll<HTMLElement>(controls), ...inside];
}

/** The height of a control's `::after`, when one is laid over it to answer a tap beside it. */
function reachOf(control: HTMLElement): number {
  const after = getComputedStyle(control, "::after");
  if (after.content === "none" || after.position !== "absolute") return 0;
  return Number.parseFloat(after.height) || 0;
}

/** Resolves once the transitions on the page have ended: a size may be easing in. */
async function transitionsEnd(): Promise<void> {
  const transitions = document
    .getAnimations()
    .filter((animation) => animation instanceof CSSTransition);
  await Promise.allSettled(transitions.map((transition) => transition.finished));
}
