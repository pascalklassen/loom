// A mentioned Page in a message: its icon and its name, in the line of the words.

import { cn } from "@loom/ui/lib/class-names";
import { Link } from "@tanstack/react-router";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { pageLink } from "../shell/links.ts";

/** As a link to a Page looks in a Page (page.css): in ink, over a quiet line. */
const look =
  "font-medium text-strong [&>:first-child]:mr-1 [&>:first-child]:inline-flex [&>:first-child]:size-4 [&>:first-child]:align-text-bottom";

function IconAndName({ id, title }: { id: string; title: string }) {
  const page = usePages()?.find((each) => each.id === id);
  return (
    <>
      <PageIcon icon={page?.icon ?? null} />
      <span className="underline decoration-current/35 underline-offset-4">{title}</span>
    </>
  );
}

/** While the message is written. A click puts the caret beside it. */
export function MentionView({ node }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper as="span" data-mention className={look}>
      <IconAndName id={node.attrs["id"] as string} title={node.attrs["title"] as string} />
    </NodeViewWrapper>
  );
}

/** In a message that was sent: the way to the Page, by the name it had then. */
export function SentMention({ id, name }: { id: string; name: string }) {
  return (
    <Link
      {...pageLink({ id })}
      className={cn(look, "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring")}
    >
      <IconAndName id={id} title={name} />
    </Link>
  );
}
