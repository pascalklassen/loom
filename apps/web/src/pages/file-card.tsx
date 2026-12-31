// The card of a link to a file, once the pointer rests on it: the whole path, the
// Project it is in, and what became of the file since it was linked. The link itself
// has only the file's name. A press brings it too, where there is no file to open.

import { linesInWords, type FileNow, type LinkedFile, type LinesSaid } from "@loom/contract";
import { t } from "@loom/language";
import { linkTargetOf } from "@loom/pages";
import { Leaving } from "@loom/ui/components/leaving";
import type { Editor } from "@tiptap/react";
import { useRef, type ReactNode, type RefObject } from "react";
import { Filled, slot } from "../filled.tsx";
import { commitAge } from "../git/commit-age.ts";
import { checkoutOfFile, onlyIn, useLinkable, useLinked, usePageOfText } from "./linked.ts";
import { usePlaceBeside, useRestedLink, type RestedLink } from "./rested-link.ts";

/** What became of a file since it was linked, a line for each. */
function newsOf(file: FileNow): ReactNode[] {
  switch (file.state) {
    case "there":
      return file.rewritten ? [t("pages.file.linesChanged")] : [];
    case "deleted": {
      const { by } = file;
      if (!by) return [t("pages.file.deletedNotCommitted")];
      return [
        <Filled key="by" text={t("pages.file.deletedBy", { ago: commitAge(by.at), commit: slot })}>
          <span className="font-mono">{by.hash.slice(0, 7)}</span>
        </Filled>,
        t("common.quoted", { title: by.subject }),
      ];
    }
    case "not-here":
      return [t("pages.file.notHere"), t("pages.file.notHereWhy")];
    case "unknown":
      return [];
  }
}

export function FileCard({
  editor,
  frame,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
}) {
  const { view } = editor;
  const fileAt = (at: number) => {
    const node = at <= view.state.doc.content.size ? view.state.doc.nodeAt(at) : null;
    const to = node && linkTargetOf(node);
    if (to?.kind !== "file") return null;
    return { to, words: node!.attrs["words"] as LinesSaid | null };
  };
  const { rested, stay, leave } = useRestedLink(editor, ".page-link a", (link) => {
    const from = view.posAtDOM(link.closest(".page-link")!, 0);
    return fileAt(from) && { from, to: from + 1 };
  });
  const file = rested && fileAt(rested.from);
  if (!file) return null;
  return (
    <AboutFile
      key={rested.from}
      {...file}
      editor={editor}
      frame={frame}
      rested={rested}
      stay={stay}
      leave={leave}
    />
  );
}

function AboutFile({
  to,
  words,
  editor,
  frame,
  rested,
  stay,
  leave,
}: {
  to: LinkedFile;
  words: LinesSaid | null;
  rested: RestedLink;
  stay: () => void;
  leave: () => void;
} & Parameters<typeof FileCard>[0]) {
  const card = useRef<HTMLDivElement>(null);
  const pageOfText = usePageOfText();
  const { file } = useLinked(to, words, pageOfText);
  const linkable = useLinkable();
  const place = usePlaceBeside(editor, frame, card, { at: rested.from, line: rested.line }, file);
  const project = linkable.projects?.find(({ id }) => id === to.projectId);
  const { path } = file && "path" in file ? file : to;
  const lines = file?.state === "there" ? file.lines : to.lines;
  const work = onlyIn(file, checkoutOfFile(to.projectId, pageOfText, linkable), linkable);
  return (
    <div
      ref={card}
      data-link-card
      role={rested.pressed ? "status" : "tooltip"}
      style={place}
      className="absolute z-30 flex w-max max-w-[min(100%,28rem)] flex-col gap-0.5 rounded-xl bg-popover px-3 py-2 text-popover-foreground shadow-float animate-in duration-150 fade-in-0"
      onPointerEnter={stay}
      onPointerLeave={leave}
      onMouseDown={(event) => event.preventDefault()}
    >
      <Leaving of={card} />
      <span className="font-mono text-xs wrap-anywhere text-strong">{path}</span>
      {[
        ...(file ? newsOf(file) : []),
        ...(work ? [t("pages.file.onlyIn", { workspace: work.title })] : []),
      ].map((each, at) => (
        <span key={at} className="text-xs wrap-anywhere">
          {each}
        </span>
      ))}
      <span className="text-2xs wrap-anywhere text-muted-foreground">
        {[
          path !== to.path && t("pages.file.linkedAs", { path: to.path }),
          lines &&
            t(`pages.file.${lines.from === lines.to ? "line" : "lines"}`, {
              lines: linesInWords(lines),
            }),
          project ? project.name : t("pages.file.projectDeleted"),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </div>
  );
}
