// A story at the phone's or the tablet's viewport is drawn as a touch screen
// draws it, from its first render: its play function, its check and its
// reference picture all see the thumb's sizes. Only a browser under test can
// be made a touch screen, so what runs one hands over the switch: the story
// tests (touch-targets.ts) and `pnpm stories:shot`. In Storybook's own UI the
// pointer stays the one the person has.

declare global {
  // oxlint-disable-next-line no-var
  var loomSetTouch: ((on: boolean) => Promise<void>) | undefined;
}

/** Whether a story with these globals is a touch screen's. */
export function onTouchScreen(globals: { viewport?: { value?: string } } | undefined): boolean {
  const viewport = globals?.viewport?.value;
  return viewport === "phone" || viewport === "tablet";
}

/** Before each story: the pointer its viewport stands for. */
export async function drawAsItsScreen({ globals }: { globals: object }): Promise<void> {
  await globalThis.loomSetTouch?.(onTouchScreen(globals));
}
