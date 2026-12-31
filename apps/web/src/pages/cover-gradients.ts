// The gradients a cover can be picked from. Claude may give one any other colours.

import type { PageCover } from "@loom/contract";

type Gradient = Extract<PageCover["of"], { type: "gradient" }>;

/** `name` is that of its text, `pages.cover.gradients`. */
const gradient = <Name extends string>(name: Name, colours: string[], angle = 135) => ({
  name,
  of: { type: "gradient", colours, angle } satisfies Gradient,
});

export const coverGradients = [
  gradient("paper", ["#f1eee8", "#d9d4ca"]),
  gradient("fog", ["#e4eaef", "#aebdca"]),
  gradient("stone", ["#a9abae", "#5d6167"]),
  gradient("ink", ["#3b414b", "#14161a"]),
  gradient("sea", ["#a5d0d8", "#2f6d8c"]),
  gradient("moss", ["#c3d3b0", "#56775a"]),
  gradient("sand", ["#f3dfbd", "#cf9d6b"]),
  gradient("dawn", ["#f7d9c4", "#e5a4a4", "#8d86b5"]),
  gradient("clay", ["#e3ab8d", "#9c4f3d"]),
  gradient("dusk", ["#6d6795", "#262a4a"]),
] as const;

export const gradientImage = ({ colours, angle }: Pick<Gradient, "colours" | "angle">): string =>
  `linear-gradient(${angle}deg, ${colours.join(", ")})`;

export const isSameGradient = (one: Gradient, other: PageCover["of"] | undefined): boolean =>
  other?.type === "gradient" && gradientImage(one) === gradientImage(other);
