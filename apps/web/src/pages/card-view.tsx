// A card as the editor draws it: a box around its blocks. One without a colour is drawn by
// page.css alone, as the cards of its Page's style are where that has some. One with a colour
// is a small Page of its own to it: all that stands in it takes its tokens from there.

import { t } from "@loom/language";
import { cardColourOf } from "@loom/pages";
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { useMemo } from "react";
import { useCardStyle } from "./page-look.tsx";

export function CardView({ node }: ReactNodeViewProps) {
  const colour = cardColourOf(node);
  const styleOf = useCardStyle();
  const style = useMemo(() => (colour === null ? {} : styleOf(colour)), [colour, styleOf]);
  return (
    <NodeViewWrapper
      role="group"
      aria-label={t("pages.card.name")}
      className="card-box"
      data-colour={colour ?? undefined}
      style={style}
    >
      <NodeViewContent />
    </NodeViewWrapper>
  );
}
