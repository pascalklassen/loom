import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** The text steps Tailwind has no name for, declared in `styles/globals.css` (layer 3). */
export const textSteps = [
  "2xs",
  "row",
  "chat",
  "document",
  "workspace-title",
  "section",
  "page-title",
  "figure",
  "page-icon",
  "code",
] as const;

// Unregistered, tailwind-merge doesn't know `text-row` is a font size, so
// `cn("text-xs", "text-row")` keeps both and CSS order picks the winner. The
// same goes for Loom's shadows, its heights of rows and controls and the Pages' font.
// `scroll-room-1` is a padding at the right too.
const twMerge = extendTailwindMerge<"scroll-room">({
  extend: {
    classGroups: { "scroll-room": [{ "scroll-room": [(value: string) => /^\d/.test(value)] }] },
    conflictingClassGroups: {
      p: ["scroll-room"],
      px: ["scroll-room"],
      pr: ["scroll-room"],
      "scroll-room": ["pr"],
    },
    theme: {
      text: [...textSteps],
      font: ["page"],
      shadow: ["card", "float", "mark-below", "mark-above"],
      spacing: ["row", "list-row", "control", "control-sm", "control-lg", "control-pill"],
    },
  },
});

/** Joins class names, letting later Tailwind classes win over earlier ones. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
