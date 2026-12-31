// KaTeX, which draws equations. It comes with its fonts, and only once a Page has an equation.

import { useQuery } from "@tanstack/react-query";
import type { KatexOptions } from "katex";

export interface Wrong {
  /** The first letter that can't be read, where it says one. */
  at: number | null;
}
/** An equation as HTML, or what is wrong with its TeX. */
export type Draw = (tex: string, inBlock: boolean) => string | Wrong;

const options: KatexOptions = {
  strict: false,
  // Nothing in it may lead out of Loom, or fetch a picture.
  trust: false,
  errorColor: "var(--destructive)",
  maxSize: 40,
};

async function loadKatex(): Promise<Draw> {
  const [{ ParseError, renderToString }] = await Promise.all([
    import("katex"),
    import("katex/dist/katex.min.css"),
  ]);
  return (tex, inBlock) => {
    try {
      return renderToString(tex, { ...options, displayMode: inBlock });
    } catch (error) {
      const at = error instanceof ParseError ? (error.position as number | undefined) : undefined;
      return { at: at ?? null };
    }
  };
}

/** Undefined until it is there. */
export const useDraw = (): Draw | undefined =>
  useQuery({
    queryKey: ["katex"],
    queryFn: loadKatex,
    networkMode: "always",
    staleTime: Infinity,
    gcTime: Infinity,
  }).data;
