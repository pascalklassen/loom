// A markdown file rendered, as a markdown tab opens it. A link to another file
// of the checkout opens it in a tab; an image of the checkout loads from the
// server's own route. An image from elsewhere isn't loaded (the CSP allows only
// Loom's own origin), so its words stand in for it.

import { shownImageTypeOf, type CheckoutRef } from "@loom/contract";
import { t } from "@loom/language";
import { useMemo } from "react";
import type { Components } from "react-markdown";
import { Markdown } from "../code/markdown.tsx";
import { wordsForPicture } from "../outside-address.ts";
import { fileTabOf } from "../workbench/panel-kinds.ts";
import { useTabOpener } from "../workbench/tab-opener.ts";
import { useImageSource } from "./image-source.ts";
import { linkedPath } from "./linked-path.ts";

const linkClasses = "text-link underline-offset-4 hover:underline";

export function MarkdownDocument({
  checkout,
  path,
  text,
}: {
  checkout: CheckoutRef;
  path: string;
  text: string;
}) {
  const openTab = useTabOpener();
  const imageSource = useImageSource();
  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        const linked = href ? linkedPath(path, href) : null;
        if (linked) {
          return (
            <button
              type="button"
              title={t("files.markdown.open", { path: linked })}
              className={`${linkClasses} rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring`}
              onClick={() => openTab(fileTabOf(linked))}
            >
              {children}
            </button>
          );
        }
        const elsewhere = href !== undefined && /^(https?|mailto):/i.test(href);
        return (
          <a
            href={href}
            className={linkClasses}
            {...(elsewhere ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {children}
          </a>
        );
      },
      img: ({ src, alt }) => {
        const linked = typeof src === "string" ? linkedPath(path, src) : null;
        if (linked && shownImageTypeOf(linked)) {
          return (
            <img src={imageSource(checkout, linked)} alt={alt ?? linked} className="max-w-full" />
          );
        }
        return <span className="text-muted-foreground">{wordsForPicture(alt)}</span>;
      },
    }),
    [checkout, path, openTab, imageSource],
  );
  return (
    <div
      role="document"
      aria-label={path}
      tabIndex={0}
      className="h-full overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="mx-auto max-w-3xl px-6 py-5">
        <Markdown text={text} variant="document" components={components} />
      </div>
    </div>
  );
}
