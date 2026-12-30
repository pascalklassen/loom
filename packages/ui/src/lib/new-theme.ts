// What "New Theme" writes: a short file, so that the rest follows from its page
// and text.

import type { NewTheme } from "@loom/contract";
import { mix } from "./colour.ts";
import { readable, textPairs } from "./contrast.ts";
import { base, resolveTheme, type Side, type Theme } from "./theme.ts";

/** Text colours that may come along, by their names in a file and in tokens.css. */
const texts = [
  ["secondary", "muted-foreground"],
  ["link", "link"],
  ["error", "destructive"],
] as const;

/**
 * What `theme` has, but of its colours only page and text, the button's if it names one, and
 * what page and text leave hard to read.
 */
export function newThemeFrom(theme: Theme): NewTheme {
  const { file } = theme;
  return {
    roundness: file.roundness ?? base.roundness,
    density: file.density ?? base.density,
    fonts: { ...base.fonts, ...file.fonts },
    light: sideFrom(theme, "light"),
    dark: sideFrom(theme, "dark"),
  };
}

/**
 * Page and text, and each text colour that would miss AA on what is mixed from
 * them: as it would be, but nearer to the text, by no more than it takes.
 */
function sideFrom(theme: Theme, side: Side): NewTheme[Side] {
  const page = theme[side].tokens["background"]!;
  const text = theme[side].tokens["foreground"]!;
  const { tokens } = resolveTheme({ [side]: { page, text } })[side];
  const isReadable = (token: string, colour: string) =>
    textPairs(new Map(Object.entries({ ...tokens, [token]: colour })))
      .filter((pair) => pair.text === token)
      .every(({ ratio }) => ratio >= readable);
  const nearer = texts.flatMap(([name, token]) => {
    const colour = tokens[token]!;
    if (isReadable(token, colour)) return [];
    // Where the text itself is hard to read none passes, and the person's colours stand.
    const share = Array.from({ length: 20 }, (_, index) => (index + 1) / 20).find((part) =>
      isReadable(token, mix(colour, text, part)),
    );
    return share === undefined ? [] : [[name, mix(colour, text, share)] as const];
  });
  const button = theme.file[side]?.button;
  return { page, text, ...(button && { button }), ...Object.fromEntries(nearer) };
}
