// A story at the phone's or the tablet's viewport is drawn as a touch screen
// draws it, from its first render: its play function, its check and its
// reference picture all see the thumb's sizes. Only a browser under test can
// be made a touch screen, so what runs one hands over the switch: the story
// tests (touch-targets.ts) and `pnpm stories:shot`. In Storybook's own UI the
// pointer stays the one the person has. `pnpm stories:shot` hands over its
// window's size too, which the story tests set from the same viewport themselves.

declare global {
  // oxlint-disable-next-line no-var
  var loomSetTouch: ((on: boolean) => Promise<void>) | undefined;
  // oxlint-disable-next-line no-var
  var loomSetSize: ((size: { width: number; height: number }) => Promise<void>) | undefined;
}

type Viewports = Record<string, { styles?: { width: string; height: string } } | undefined>;

/** A story's `viewport` parameter: its phone has the keyboard up, which leaves a page this much. */
export const keyboardUp = {
  options: { phone: { name: "Phone", styles: { width: "360px", height: "430px" } } },
};

/** Whether a story with these globals is a touch screen's. */
export function onTouchScreen(globals: { viewport?: { value?: string } } | undefined): boolean {
  const viewport = globals?.viewport?.value;
  return viewport === "phone" || viewport === "tablet";
}

/** Before each story: the pointer its viewport stands for, and its size. */
export async function drawAsItsScreen({
  globals,
  parameters,
}: {
  globals: { viewport?: { value?: string } };
  parameters: { viewport?: { options?: Viewports } };
}): Promise<void> {
  await globalThis.loomSetTouch?.(onTouchScreen(globals));
  const styles = parameters.viewport?.options?.[globals.viewport?.value ?? ""]?.styles;
  if (styles) {
    const size = { width: parseInt(styles.width, 10), height: parseInt(styles.height, 10) };
    await globalThis.loomSetSize?.(size);
  }
}
