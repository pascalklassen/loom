// A link as the text of a Page shows it: the sign and the name of what it leads to, as
// they are now. One to something deleted stays and says so, and so does one to a
// Workspace that is closed. A Page's leads to where it can be restored.

import type { LinkTarget } from "@loom/contract";
import { linkTargetOf } from "@loom/pages";
import { Link } from "@tanstack/react-router";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { FileCode, GitPullRequestArrow, MessageCircle } from "lucide-react";
import type { ReactNode } from "react";
import { notText } from "../find/drawn-text.ts";
import { linkedOf, notYetNamed, useLinkable, usePageOfText } from "./linked.ts";
import { PageIcon } from "./page-icon.tsx";

/** The sign of what a link leads to; a Page's is its own. */
export function LinkSign({
  kind,
  icon = null,
  database = false,
}: {
  kind: LinkTarget["kind"];
  icon?: string | null;
  database?: boolean;
}) {
  switch (kind) {
    case "page":
      return <PageIcon icon={icon} database={database} />;
    case "workspace":
      return <GitPullRequestArrow aria-hidden />;
    case "chat":
      return <MessageCircle aria-hidden />;
    case "file":
      return <FileCode aria-hidden />;
  }
}

export function PageLinkView({ node }: ReactNodeViewProps) {
  const to = linkTargetOf(node)!;
  const linked = linkedOf(to, useLinkable(), usePageOfText());
  const { name, icon, database, became, deleted, isThere, link } = linked;
  const inside: ReactNode = (
    <>
      <LinkSign kind={to.kind} icon={icon} database={database} />
      {/* What nobody named so is Loom's words. */}
      <span {...(isThere ? {} : notText)}>{name ?? notYetNamed}</span>
    </>
  );
  return (
    <NodeViewWrapper as="span" className="page-link" data-deleted={deleted || undefined}>
      {link ? (
        <Link {...link} draggable={false}>
          {inside}
        </Link>
      ) : (
        <a role="link" aria-disabled="true">
          {inside}
        </a>
      )}
      {became && <small {...notText}>{became}</small>}
    </NodeViewWrapper>
  );
}
