/** A thumb's height in px (docs/STYLEGUIDE.md, Small screens). */
export const thumb = 44;

/**
 * Whether the screen can be touched, so the kit's controls have a thumb's
 * size: the `touch:` classes' query (styles/globals.css). For what takes its
 * sizes from code instead of classes, such as Monaco's bars.
 */
export function touchSized(): boolean {
  return matchMedia("(any-pointer: coarse)").matches;
}
