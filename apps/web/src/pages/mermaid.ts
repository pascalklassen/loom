// Mermaid, which draws a diagram from its code. It is large, so it comes with the first
// diagram, and what draws each kind of diagram with the first of that kind.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toHex } from "@loom/ui/lib/colour";
import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { t } from "@loom/language";
import { use, useId } from "react";
import { OnPaper } from "../databases/shown-rows.ts";
import { LookAround } from "./page-look.tsx";

/** Where a diagram is drawn: how wide that is, and the letters of the text there. */
export interface Room {
  width: number;
  font: string;
  size: number;
}

export type Drawing =
  /** `width` is what it has with its letters as large as the text's. */
  | { svg: string; width: number }
  /** What it can't be drawn for: the line that can't be read, where it says one. */
  | { wrongLine: number | null };

/** The fills of a diagram's parts, in the order they are handed out. */
const fills = ["blue", "orange", "green", "purple", "yellow", "teal", "pink", "red"] as const;

type Colours = Record<string, string | string[]>;

/** The colours of a Page at this place, as Mermaid names them. */
function useColours(): Colours {
  const theme = useShownTheme();
  const shownSide = useShownSide();
  const side = use(OnPaper) ? "light" : shownSide;
  const look = use(LookAround)?.style;
  const of = (name: string) => toHex(look?.[`--${name}`] ?? theme[side].tokens[name]!);
  const tags = fills.map((name) => of(`tag-${name}`));
  const charts = [1, 2, 3, 4].map((nth) => of(`chart-${nth}`));
  const words = of("foreground");
  const line = of("muted-foreground");
  // Some kinds count further than there are fills.
  const scale = [...tags, ...tags.slice(0, 4)];
  return {
    background: of("sidebar"),
    primaryColor: of("background"),
    secondaryColor: of("tag-blue"),
    tertiaryColor: of("muted"),
    primaryTextColor: words,
    secondaryTextColor: words,
    tertiaryTextColor: words,
    primaryBorderColor: of("input"),
    secondaryBorderColor: of("input"),
    tertiaryBorderColor: of("border"),
    lineColor: line,
    noteBkgColor: of("tag-yellow"),
    noteTextColor: words,
    noteBorderColor: of("input"),
    cScale: scale,
    cScaleInv: scale.map(() => line),
    cScaleLabel: scale.map(() => words),
    git: tags,
    gitBranchLabel: tags.map(() => words),
    seriesColorArray: charts,
    plotColorArray: charts,
    ...Object.fromEntries(scale.map((fill, index) => [`pie${index + 1}`, fill])),
    sectionBkgColor: of("muted"),
    gridColor: of("border"),
    taskTextColor: words,
    taskTextDarkColor: words,
    taskTextOutsideColor: words,
    doneTaskBkgColor: of("muted"),
    doneTaskBorderColor: of("input"),
    activeTaskBkgColor: of("tag-blue"),
    activeTaskBorderColor: of("input"),
    critBkgColor: of("tag-red"),
    critBorderColor: of("input"),
    critTextColor: words,
    todayLineColor: of("primary"),
    pieSectionTextColor: words,
    pieStrokeColor: of("sidebar"),
    pieOuterStrokeColor: of("sidebar"),
  };
}

const leastGantt = 560;
/** The words of a pie are as large as any other's. */
const pieSizes = (size: number) => ({
  pieTitleTextSize: `${size}px`,
  pieSectionTextSize: `${size}px`,
  pieLegendTextSize: `${size}px`,
});

/**
 * Else what happened in a time is lighter than the time, which is white on the light side.
 * Other kinds take these lines for their fills.
 */
const ofTimeline = ({ cScale, noteBorderColor }: Colours) => ({
  timelineScaleColors: "false",
  timelineTintedBoxes: "true",
  borderColorArray: (cScale as string[]).map(() => noteBorderColor!),
});

async function draw(
  code: string,
  id: string,
  { width, font, size }: Room,
  colours: Colours,
): Promise<Drawing> {
  const { default: mermaid, MermaidError } = await import("mermaid");
  // Letters are measured, so they have to be there.
  await document.fonts.ready;
  try {
    const { svg, width: whole } = await mermaid.render(id, code, {
      availableWidth: width,
      config: {
        theme: "base",
        fontFamily: font,
        themeVariables: {
          ...colours,
          fontFamily: font,
          fontSize: `${size}px`,
          ...pieSizes(size),
          ...(mermaid.detectType(code) === "timeline" && ofTimeline(colours)),
        },
        // Narrower, the days under it run into each other.
        gantt: { useWidth: Math.max(width, leastGantt) },
      },
    });
    return { svg: asPicture(svg), width: whole };
  } catch (error) {
    if (error instanceof MermaidError) return { wrongLine: error.line ?? null };
    throw error;
  }
}

/**
 * Its words can be read out and found by name, and nothing in it leads anywhere: a link would
 * open in Loom's place, and one that Claude wrote has to ask first.
 */
const asPicture = (svg: string): string =>
  svg
    .replaceAll(/<a [^>]*>/g, "<g>")
    .replaceAll("</a>", "</g>")
    .replace('role="img"', `role="graphics-document" aria-label="${t("pages.diagram.name")}"`);

/** What the code draws. Undefined until that is known; while it is typed, the one before stays. */
export function useDrawing(code: string | null, room: Room | null): Drawing | undefined {
  const id = `diagram-${useId().replaceAll(/\W/g, "")}`;
  const colours = useColours();
  const isAsked = code !== null && room !== null;
  const { data } = useQuery({
    queryKey: ["diagram", id, code, room, colours],
    queryFn: () => draw(code!, id, room!, colours),
    enabled: isAsked,
    placeholderData: keepPreviousData,
    networkMode: "always",
    staleTime: Infinity,
    gcTime: 0,
  });
  return isAsked ? data : undefined;
}
