import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** Loom's extra text steps, declared in `styles/globals.css` (layer 3). */
export const textSteps = ["2xs", "row"] as const;

// Unregistered, tailwind-merge doesn't know `text-row` is a font size, so
// `cn("text-sm", "text-row")` keeps both and CSS order picks the winner.
const twMerge = extendTailwindMerge({
  extend: { theme: { text: [...textSteps] } },
});

/** Joins class names, letting later Tailwind classes win over earlier ones. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
