// The card of a link to a file, once the pointer rests on it: the whole path, and the
// Project it is in. The link itself has only the file's name.

import { linesInWords, type LinkedFile } from "@loom/contract";
import { linkTargetOf } from "@loom/pages";
import { useQuery } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import { useRef, type RefObject } from "react";
import { projectsQuery } from "../projects/projects-query.ts";
import { usePlaceBeside, useRestedLink } from "./rested-link.ts";

export function FileCard({
  editor,
  frame,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
}) {
  const { view } = editor;
  const card = useRef<HTMLDivElement>(null);
  const fileAt = (at: number): LinkedFile | null => {
    const node = at <= view.state.doc.content.size ? view.state.doc.nodeAt(at) : null;
    const to = node && linkTargetOf(node);
    return to?.kind === "file" ? to : null;
  };
  const { rested, stay, leave } = useRestedLink(editor, ".page-link a", (link) => {
    const from = view.posAtDOM(link.closest(".page-link")!, 0);
    return fileAt(from) && { from, to: from + 1 };
  });
  const place = usePlaceBeside(
    editor,
    frame,
    card,
    { at: rested?.from, line: rested?.line ?? 0 },
    rested,
  );
  const projects = useQuery(projectsQuery).data;
  const file = rested && fileAt(rested.from);
  if (!file) return null;
  const project = projects?.find(({ id }) => id === file.projectId);
  const { lines } = file;
  return (
    <div
      ref={card}
      role="tooltip"
      style={place}
      className="absolute z-30 flex w-max max-w-[min(100%,28rem)] flex-col gap-0.5 rounded-xl bg-popover px-3 py-2 text-popover-foreground shadow-float"
      onPointerEnter={stay}
      onPointerLeave={leave}
      onMouseDown={(event) => event.preventDefault()}
    >
      <span className="font-mono text-xs wrap-anywhere text-strong">{file.path}</span>
      <span className="text-2xs text-muted-foreground">
        {[
          lines && `${lines.from === lines.to ? "Line" : "Lines"} ${linesInWords(lines)}`,
          project ? project.name : "Its Project is deleted",
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </div>
  );
}
