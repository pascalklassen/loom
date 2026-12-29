// The pictures in an agent's Markdown, each a line of its own: `![caption](source "medium")`.
// The server puts the picture itself there, and the card that asks the person says which it is.

/** A line that is a picture and nothing else. */
export interface PictureLine {
  /** Which of the lines. */
  at: number;
  indent: string;
  caption: string;
  source: string;
  /** What stands behind the source: how wide it is to be, or all that its block holds. */
  title: string;
}

const pictureLine =
  /^([ \t]*)!\[((?:\\.|[^\\\]])*)\]\([ \t]*(?:<([^<>]*)>|(\S.*?))(?:[ \t]+"([^"]*)")?[ \t]*\)[ \t]*$/;
/** No path is so long that its line needs more than this. */
const longestLine = 5000;

export const linesIn = (text: string): string[] => text.split(/\r\n?|\n/);

/** What is in code, or among words, is no such line. */
export function pictureLinesIn(lines: readonly string[]): PictureLine[] {
  let fence: string | null = null;
  return lines.flatMap((whole, at) => {
    const mark = /^[ \t]*(`{3,}|~{3,})/.exec(whole)?.[1];
    if (mark && fence === null) fence = mark;
    else if (mark?.startsWith(fence!) && whole.trim() === mark) fence = null;
    if (mark || fence !== null || whole.length > longestLine) return [];
    const [, indent = "", caption = "", quoted, bare, title = ""] = pictureLine.exec(whole) ?? [];
    const source = quoted ?? bare;
    if (source === undefined) return [];
    return [{ at, indent, caption: caption.replace(/\\([\\[\]])/g, "$1"), source, title }];
  });
}
