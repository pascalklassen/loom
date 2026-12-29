// A mentioned Page in a message: its icon and its name, in the line of the words.

import { cn } from "@loom/ui/lib/class-names";
import { Link } from "@tanstack/react-router";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { pageLink } from "../shell/links.ts";

/**
 * As a link to a Page looks in a Page (page.css): in ink, over a quiet line. The icon
 * stands in room that the name has before its first letter, so no line ends between them,
 * and in the middle of the line, whose height it takes over to find it.
 */
const look =
  "pl-5 font-medium text-strong [&>:first-child]:absolute [&>:first-child]:-ml-5 [&>:first-child]:mt-[calc((1lh-1rem)/2)] [&>:first-child]:inline-flex [&>:first-child]:size-4 [&>:first-child]:[font-size:inherit] [&>:first-child]:[line-height:inherit]";

function IconAndName({ id, title }: { id: string; title: string }) {
  const page = usePages()?.find((each) => each.id === id);
  return (
    <span className={look}>
      <PageIcon icon={page?.icon ?? null} />
      <span className="underline decoration-current/35 underline-offset-4">{title}</span>
    </span>
  );
}

/** While the message is written. A click puts the caret beside it. */
export function MentionView({ node }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper as="span" data-mention>
      <IconAndName id={node.attrs["id"] as string} title={node.attrs["title"] as string} />
    </NodeViewWrapper>
  );
}

/** In a message that was sent: the way to the Page, by the name it had then. */
export function SentMention({
  id,
  name,
  beside = false,
}: {
  id: string;
  name: string;
  /** Under the message and not in its sentence, with room for a thumb. */
  beside?: boolean;
}) {
  return (
    <Link
      {...pageLink({ id })}
      className={cn(
        "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
        beside && "touch:py-3.5",
      )}
    >
      <IconAndName id={id} title={name} />
    </Link>
  );
}
