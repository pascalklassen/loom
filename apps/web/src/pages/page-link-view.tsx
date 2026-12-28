// A link to a Page as the text shows it: the Page's icon and its name as they are now.
// One whose Page was deleted stays, says so, and leads to where it can be restored.

import { Link } from "@tanstack/react-router";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { notText } from "../find/drawn-text.ts";
import { pageLink } from "../shell/links.ts";
import { useTrash } from "../trash/trash-query.ts";
import { linkedPageOf, linkName } from "./linked-pages.ts";
import { PageIcon } from "./page-icon.tsx";
import { usePages } from "./pages-query.ts";

export function PageLinkView({ node }: ReactNodeViewProps) {
  const id = node.attrs["id"] as string;
  const linked = linkedPageOf(id, usePages(), useTrash());
  const { page, deleted } = linked;
  return (
    <NodeViewWrapper as="span" className="page-link" data-deleted={deleted || undefined}>
      <Link {...pageLink({ id })} draggable={false}>
        <PageIcon icon={page?.icon ?? null} />
        {page ? (
          <span>{linkName(linked)}</span>
        ) : (
          // Loom's words, which nobody wrote or named so.
          <span {...notText}>{deleted ? linkName(linked) : "…"}</span>
        )}
      </Link>
      {page && deleted && <small {...notText}>deleted</small>}
    </NodeViewWrapper>
  );
}
