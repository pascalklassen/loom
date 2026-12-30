// The address of a file in Code, at some of its lines or not, and "Copy link", which
// puts it on the clipboard. Pasted into a Page it is a link to that file: with the
// lines goes what they say, so that they can be found again once they have moved.

import { linesInAddress, linkedFileName, type LinkedFile, type LinesSaid } from "@loom/contract";
import { linkAttributes } from "@loom/pages";
import type { AnyRouter } from "@tanstack/react-router";
import { windowAddress } from "../shell/copy-link.ts";
import { copyText } from "../shell/copy-text.ts";
import { codeLink, type Checkout } from "../shell/links.ts";
import { fileTabOf, panelId } from "./panel-kinds.ts";
import type { WorkbenchPlace } from "./place.ts";

/**
 * A file in Code, at its lines if any are meant. Those are the source's: an SVG is text
 * then. Lines that were `rewritten` are near where the ones that are meant were.
 */
export function fileLink(
  { path, lines, rewritten = false }: Pick<LinkedFile, "path" | "lines"> & { rewritten?: boolean },
  checkout: Checkout,
) {
  const tab = fileTabOf(path);
  return codeLink(checkout, {
    tab: panelId(lines && tab.kind === "image" ? { kind: "file", path } : tab),
    ...(lines ? { lines: linesInAddress(lines) } : {}),
    ...(lines && rewritten ? { rewritten } : {}),
  });
}

/** Copies the link to a file of the checkout at `place`, or to lines of it that say `words` (`saidByLines`). */
export function copyFileLink(
  router: AnyRouter,
  { projectId, workspaceId }: WorkbenchPlace,
  { path, lines, words }: Pick<LinkedFile, "path" | "lines"> & { words?: LinesSaid },
): void {
  if (projectId === null) return;
  const address = windowAddress(router, fileLink({ path, lines }, { projectId, workspaceId }));
  const link = document.createElement("a");
  const to = { kind: "file", projectId, path, lines } as const;
  for (const [name, value] of Object.entries({ href: address, ...linkAttributes(to, words) })) {
    link.setAttribute(name, value);
  }
  link.append(linkedFileName(to));
  copyText(address, "link", lines ? link.outerHTML : undefined);
}
