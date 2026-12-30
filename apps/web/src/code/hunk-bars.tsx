// A bar above each hunk of a diff, with Loom's own button on it, such as
// Stage hunk: the hunks are the diff editor's line changes. A view zone makes
// room for the bar in each side's text, and the button sits in an overlay
// widget that follows the zone, because Monaco hides its view zones from
// assistive technology and a button there couldn't be reached.

import type { DiffHunk } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { thumb, touchSized } from "@loom/ui/lib/touch";
import type { editor } from "monaco-editor";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { hunkHeader, hunksOf, hunkWords } from "./diff-hunks.ts";
import { capitalized } from "../words.ts";

export interface HunkAction {
  /** The button's words, such as "Stage hunk"; its name adds which lines. */
  label: string;
  onAction: (hunk: DiffHunk) => void;
  /** Shown but not pressable, as while another call runs. */
  disabled?: boolean;
  /** The id of the words saying why it is withheld, when it is. */
  describedBy?: string | undefined;
}

/** The diff's hunks, read again whenever the diff editor has a new diff; none while `enabled` is false. */
export function useHunks(
  diffEditor: editor.IStandaloneDiffEditor | null,
  enabled: boolean,
): DiffHunk[] {
  const [hunks, setHunks] = useState<DiffHunk[]>([]);
  useEffect(() => {
    if (!diffEditor || !enabled) return;
    const read = () => {
      const next = hunksOf(diffEditor.getLineChanges() ?? []);
      setHunks((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
    };
    // Until the diff of a new text is computed, the line changes are the old
    // text's: a hunk then would name the wrong lines.
    const forget = () => setHunks((previous) => (previous.length === 0 ? previous : []));
    read();
    const subscriptions = [
      diffEditor.onDidUpdateDiff(read),
      diffEditor.getOriginalEditor().onDidChangeModelContent(forget),
      diffEditor.getModifiedEditor().onDidChangeModelContent(forget),
    ];
    return () => subscriptions.forEach((subscription) => subscription.dispose());
  }, [diffEditor, enabled]);
  return enabled ? hunks : [];
}

interface Bar {
  hunk: DiffHunk;
  /** The overlay widget's element the button is drawn into. */
  node: HTMLElement;
}

export function HunkBars({
  diffEditor,
  hunks,
  action,
  wide,
}: {
  diffEditor: editor.IStandaloneDiffEditor;
  hunks: readonly DiffHunk[];
  action: HunkAction;
  /** Room for git's own header beside the button; else the band names the lines in words. */
  wide: boolean;
}) {
  const id = useId();
  const [bars, setBars] = useState<Bar[]>([]);

  useEffect(() => {
    const modified = diffEditor.getModifiedEditor();
    const original = diffEditor.getOriginalEditor();
    const zones: [editor.ICodeEditor, string][] = [];
    const widgets: editor.IOverlayWidget[] = [];
    const barHeight = touchSized() ? thumb : 30;
    const right = `${modified.getLayoutInfo().verticalScrollbarWidth + 8}px`;
    const made = hunks.map((hunk, index) => {
      const node = document.createElement("div");
      node.className = "flex items-center font-sans";
      Object.assign(node.style, { height: `${barHeight}px`, right, top: "-9999px" });
      const widget: editor.IOverlayWidget = {
        getId: () => `loom.hunk-bar.${id}.${index}`,
        getDomNode: () => node,
        // Placed by hand, at its zone's top.
        getPosition: () => null,
      };
      modified.addOverlayWidget(widget);
      widgets.push(widget);
      modified.changeViewZones((zoneAccessor) => {
        const zone = zoneAccessor.addZone({
          afterLineNumber: hunk.modified.start - 1,
          heightInPx: barHeight,
          // Above the removed lines Monaco shows in one column.
          ordinal: 0,
          domNode: wide
            ? band(hunkHeader(hunk), "font-mono text-xs")
            : band(capitalized(hunkWords(hunk)), "font-sans text-2xs"),
          marginDomNode: band(),
          onDomNodeTop: (top) => {
            node.style.top = `${top}px`;
          },
        });
        zones.push([modified, zone]);
      });
      // The same band on the original side keeps both sides' lines level.
      original.changeViewZones((zoneAccessor) => {
        const zone = zoneAccessor.addZone({
          afterLineNumber: hunk.original.start - 1,
          heightInPx: barHeight,
          ordinal: 0,
          domNode: band(),
          marginDomNode: band(),
        });
        zones.push([original, zone]);
      });
      return { hunk, node };
    });
    setBars(made);
    return () => {
      for (const widget of widgets) modified.removeOverlayWidget(widget);
      for (const [owner, zone] of zones) {
        owner.changeViewZones((zoneAccessor) => zoneAccessor.removeZone(zone));
      }
    };
  }, [diffEditor, hunks, id, wide]);

  return bars.map(({ hunk, node }) =>
    createPortal(
      <Button
        variant="ghost"
        size="xs"
        disabled={action.disabled}
        aria-label={t("code.hunk", { action: action.label, lines: hunkWords(hunk) })}
        aria-describedby={action.describedBy}
        onClick={() => action.onAction(hunk)}
      >
        {action.label}
      </Button>,
      node,
      hunkHeader(hunk),
    ),
  );
}

/** A view zone's band across the text or its margin, with the hunk's lines when given. */
function band(lines?: string, type?: string): HTMLElement {
  const zone = document.createElement("div");
  const fill = document.createElement("div");
  fill.className = `flex h-full items-center border-y bg-muted px-3 text-muted-foreground ${type ?? ""}`;
  if (lines) fill.textContent = lines;
  zone.append(fill);
  return zone;
}
