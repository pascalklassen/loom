// The edits of one file as a diff, through @pierre/diffs (one Monaco per
// message is too heavy). @pierre/diffs runs its own Shiki on the JavaScript
// regex engine; it gets the same code themes, so its colours match every other code
// surface.

import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { linearSrgbOf, linearToHex, over } from "@loom/ui/lib/colour";
import type { SyntaxPalette, Theme } from "@loom/ui/lib/theme";
import { cn } from "@loom/ui/lib/class-names";
import { parseDiffFromFile, registerCustomTheme, type FileDiffMetadata } from "@pierre/diffs";
import { FileDiff } from "@pierre/diffs/react";
import type { ToolEdit } from "@loom/contract";
import { t } from "@loom/language";
import type { CSSProperties } from "react";
import { codeThemes } from "../code/code-themes.ts";

const registered = new Set<string>();

/** The names of `theme`'s two sides in @pierre/diffs, which knows them from here on. */
function registeredThemes(theme: Theme) {
  const { light, dark } = codeThemes(theme);
  for (const each of [light, dark]) {
    if (registered.has(each.name)) continue;
    registered.add(each.name);
    registerCustomTheme(each.name, async () => each);
  }
  return { light: light.name, dark: dark.name };
}

/**
 * The fill of a changed word, as Monaco draws it: laid over its line's fill,
 * since @pierre/diffs takes no translucent one.
 */
function wordFills(palette: SyntaxPalette): CSSProperties {
  const word = (kind: "inserted" | "deleted") =>
    linearToHex(over(palette[`${kind}Text`], linearSrgbOf(palette[`${kind}Line`])));
  return {
    "--diffs-bg-addition-emphasis-override": word("inserted"),
    "--diffs-bg-deletion-emphasis-override": word("deleted"),
  } as CSSProperties;
}

/**
 * A changed line's fill, and its edge of 3 px. @pierre/diffs mixes any fill it
 * is given into the page's colour once more, which leaves next to nothing of
 * Loom's soft ones, so the colour it works out is replaced, not what goes in.
 */
const changedLines = (["addition", "deletion"] as const)
  .map((kind) => {
    const token = kind === "addition" ? "added" : "removed";
    return `
  [data-line-type="change-${kind}"] {
    --diffs-computed-diff-line-bg: var(--${token}-line);
  }
  [data-indicators="bars"] [data-column-number][data-line-type="change-${kind}"]::before {
    width: 3px;
    background: var(--${token}-edge);
  }`;
  })
  .join("");

/** Line numbers: @pierre/diffs' own grey is too faint to read. */
const lineNumbers = `
  [data-column-number] {
    color: var(--muted-foreground);
  }`;

/** A changed word's corner: @pierre/diffs' own 3 px, but none where the theme is square. */
const wordCorners = `
  [data-diff-span] {
    border-radius: min(3px, var(--radius));
  }`;

const parsed = new WeakMap<ToolEdit, FileDiffMetadata>();

/** An edit as @pierre/diffs draws it, its lines numbered as they are in the file. */
function diffOf(edit: ToolEdit): FileDiffMetadata {
  const known = parsed.get(edit);
  if (known) return known;
  const diff = parseDiffFromFile(
    { name: edit.path, contents: edit.oldText },
    { name: edit.path, contents: edit.newText },
  );
  const { startLine } = edit;
  const placed: FileDiffMetadata = startLine
    ? {
        ...diff,
        hunks: diff.hunks.map((hunk) => ({
          ...hunk,
          deletionStart: hunk.deletionStart + Math.max(0, startLine.old - 1),
          additionStart: hunk.additionStart + Math.max(0, startLine.new - 1),
        })),
      }
    : diff;
  parsed.set(edit, placed);
  return placed;
}

/** How many lines some edits add and remove. */
export function countLines(edits: readonly ToolEdit[]): { added: number; removed: number } {
  const count = { added: 0, removed: 0 };
  for (const edit of edits) {
    for (const hunk of diffOf(edit).hunks) {
      count.added += hunk.additionLines;
      count.removed += hunk.deletionLines;
    }
  }
  return count;
}

/** "+3 −1": what some edits add and remove. */
export function LineCounts({ edits }: { edits: readonly ToolEdit[] }) {
  return <Counts {...countLines(edits)} />;
}

export function Counts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="flex shrink-0 gap-1.5 text-xs tabular-nums">
      <span className="text-added">+{added}</span>
      <span className="text-destructive">−{removed}</span>
    </span>
  );
}

/**
 * The edits of one file, one under the other. A line has its number once the
 * edit is made; before that, its place in the file isn't known.
 */
export function EditDiff({
  edits,
  className,
}: {
  edits: readonly ToolEdit[];
  /** Layout classes only. */
  className?: string;
}) {
  const side = useShownSide();
  const theme = useShownTheme();
  return (
    <div
      role="region"
      aria-label={t("chats.changed.inFile", { file: edits[0]?.path ?? t("chats.call.aFile") })}
      // It scrolls by itself, so the keyboard has to reach it.
      tabIndex={0}
      data-code-surface="edit-diff"
      style={wordFills(theme[side].code)}
      className={cn(
        "max-h-72 divide-y overflow-auto rounded-lg border bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {edits.map((edit, index) => (
        <FileDiff
          key={index}
          fileDiff={diffOf(edit)}
          disableWorkerPool
          options={{
            theme: registeredThemes(theme),
            themeType: side,
            diffStyle: "unified",
            overflow: "wrap",
            disableFileHeader: true,
            disableLineNumbers: !edit.startLine,
            unsafeCSS: lineNumbers + changedLines + wordCorners,
          }}
        />
      ))}
    </div>
  );
}
