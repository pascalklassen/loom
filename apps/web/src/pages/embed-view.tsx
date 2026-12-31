// A website in a Page: a line that leads to it, and over that the website itself, once the
// person said so on this device. It is in a frame of Loom's own that lets it reach nothing
// of Loom's (docs/adr/0023-a-website-shows-in-a-frame-of-its-own.md).

import { t } from "@loom/language";
import {
  embeddedAs,
  embedFrameRoute,
  siteOf,
  type Embedded,
  type EmbedAttrs,
  type ToEmbedFrame,
} from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { Globe } from "lucide-react";
import { use, useRef } from "react";
import { useBlockRuns } from "../blocks/running-blocks.ts";
import { OnlyToRead } from "../databases/only-to-read.ts";
import { notText } from "../find/drawn-text.ts";
import { AttachmentCorner } from "./attachment-corner.tsx";
import { isElsewhere, useIsShown, useShownWebsites } from "./shown-websites.ts";
import { TextOf } from "./text-of.ts";
import { useAttachedBlock } from "./use-attached-block.ts";

export function EmbedView({ editor, node, getPos }: ReactNodeViewProps) {
  const { address, height } = node.attrs as EmbedAttrs;
  const { editable, held } = useAttachedBlock({ editor, getPos });
  // In a chat, on paper and in a picture of the Page it is a link.
  const isRead = [use(TextOf) === null, use(OnlyToRead)].some(Boolean);
  const site = siteOf(address);
  const isAsked = !useIsShown(address);
  return (
    <NodeViewWrapper data-embed={height} data-asked={isAsked || undefined}>
      {!isRead && isElsewhere(address) && (
        <Website key={address} address={address} site={site} isAsked={isAsked} />
      )}
      <div className="relative">
        <a
          className="file-line"
          href={address}
          target="_blank"
          rel="noopener noreferrer"
          title={t("common.open")}
          draggable={false}
        >
          <Globe aria-hidden />
          <span className="website-address">
            {site}
            <span {...notText}>{afterSite(address)}</span>
          </span>
        </a>
        {editable && (
          <AttachmentCorner
            editor={editor}
            at={getPos}
            name={site}
            variant="ghost"
            open={held === "corner"}
          />
        )}
      </div>
    </NodeViewWrapper>
  );
}

/** "/raised-beds": what an address says besides its site. */
const afterSite = (address: string): string => {
  const { origin, href } = new URL(address);
  return href.slice(origin.length).replace(/^\/$/, "");
};

function Website({
  address,
  site,
  isAsked,
}: {
  address: string;
  site: string;
  /** The person hasn't said yet that it may show. */
  isAsked: boolean;
}) {
  const blockRuns = useBlockRuns();
  if (!isAsked && !blockRuns) return <Shown as={embeddedAs(address)} site={site} />;
  return (
    <div {...notText} className="website-asked">
      {isAsked ? (
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => useShownWebsites.getState().show(address)}
          >
            {t("pages.embed.show", { site })}
          </Button>
          <p>{t("pages.embed.asked", { site })}</p>
        </>
      ) : (
        <p role="status">{t("pages.embed.besideBlock")}</p>
      )}
    </div>
  );
}

function Shown({ as: { source, shape, saysWhere = false }, site }: { as: Embedded; site: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <iframe
      ref={frame}
      title={site}
      src={embedFrameRoute}
      className="website"
      data-shape={typeof shape === "number" ? undefined : shape}
      style={typeof shape === "number" ? { height: shape } : undefined}
      loading="lazy"
      allowFullScreen
      onLoad={() => {
        const show: ToEmbedFrame = { type: "show-website", source, saysWhere };
        frame.current!.contentWindow!.postMessage(show, globalThis.location.origin);
      }}
    />
  );
}
