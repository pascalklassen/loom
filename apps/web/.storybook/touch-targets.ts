// What a thumb answers is at least 44 px tall on a touch screen
// (docs/STYLEGUIDE.md, Small screens). After each phone story's play function,
// this turns touch on, measures every control on the page, and turns touch off
// again, so the story's reference image stays a mouse's. A control inside a
// <label> is measured by the label, which a tap answers too. A link inside a
// line of text is left out: it is as tall as the line.
//
// touch-targets.baseline.json lists, per story, the small controls that were
// there when this check came in, by role and name (heights differ with each
// platform's fonts). It may only shrink: a new one fails the story, and so does
// one that was fixed until its line is deleted.

import { afterEach, expect } from "vitest";
import { commands } from "vitest/browser";
import { settled } from "./settled.ts";
import baseline from "./touch-targets.baseline.json";

const known: Record<string, string[]> = baseline;

declare module "vitest/browser" {
  interface BrowserCommands {
    /** Defined in touch-command.ts, registered in vitest.config.ts. */
    setTouch: (on: boolean) => Promise<void>;
  }
}

const thumb = 44;
const controls = [
  "button",
  "a[href]",
  "input:not([type=hidden])",
  "select",
  "textarea",
  ...[
    "button",
    "link",
    "tab",
    "switch",
    "checkbox",
    "radio",
    "menuitem",
    "option",
    "treeitem",
    "combobox",
  ].map((role) => `[role=${role}]`),
].join(", ");

afterEach(async (context) => {
  const { story } = context as { story?: { globals?: { viewport?: { value?: string } } } };
  const { storyId } = context.task.meta as { storyId?: string };
  if (storyId === undefined || story?.globals?.viewport?.value !== "phone") return;
  // A story that already failed has nothing worth measuring.
  if ((context.task.result?.errors?.length ?? 0) > 0) return;

  // What draws late (a diff's hunk bars, say) is measured too.
  await settled();
  await commands.setTouch(true);
  try {
    await nextFrames();
    const small = smallTargets();
    const found = small.map(({ control }) => control).toSorted();
    // (The linter can't see that a setup file's afterEach runs inside each test.)
    // oxlint-disable-next-line vitest/no-standalone-expect
    expect(
      found,
      `On a touch screen, each control is at least ${thumb} px tall: make it a named size with pointer-coarse: classes, as Button's answer size does. Under ${thumb} px now: ${small.map(({ control, height }) => `${control} (${height} px)`).join(", ")}. A control fixed leaves .storybook/touch-targets.baseline.json: delete its line`,
    ).toEqual((known[storyId] ?? []).toSorted());
  } finally {
    await commands.setTouch(false);
    await nextFrames();
  }
});

/** Each control a thumb would miss, named as `button "Close"`, with its height. */
function smallTargets(): { control: string; height: number }[] {
  return [...document.body.querySelectorAll<HTMLElement>(controls)].flatMap((control) => {
    if (control.closest("[inert], [hidden], [aria-hidden=true]")) return [];
    const style = getComputedStyle(control);
    if (style.display === "inline" || style.visibility === "hidden") return [];
    const target = control.closest("label") ?? control;
    const { width, height } = target.getBoundingClientRect();
    if (width === 0 && height === 0) return [];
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

/**
 * Resolves once the switch of pointer has been drawn: two frames for the media
 * query to switch and layout to follow, then the end of the transitions it
 * started (Button's `transition-all` eases its size in).
 */
async function nextFrames(): Promise<void> {
  for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  const transitions = document
    .getAnimations()
    .filter((animation) => animation instanceof CSSTransition);
  await Promise.allSettled(transitions.map((transition) => transition.finished));
}
