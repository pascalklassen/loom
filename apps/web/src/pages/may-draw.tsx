// What of a Page is drawn where it isn't the person who looks: in a picture for the Claude of a
// chat, which may see less than they do. A Database or a Custom block that the chat doesn't see
// all of is only said to be there (apps/server/src/tools/look-at-page.ts).

import { t } from "@loom/language";
import { createContext, Fragment, use, type ReactNode } from "react";

/** The Databases and Custom blocks that may be drawn, by their Pages; null out of a picture, where all may. */
export const MayDraw = createContext<ReadonlySet<string> | null>(null);

export const useMayDraw = (pageId: string): boolean => use(MayDraw)?.has(pageId) ?? true;

/** Whether it is drawn for a picture, where nobody presses anything. */
export const useInPicture = (): boolean => use(MayDraw) !== null;

/**
 * Of tabs the one that shows, for which `children` gets null. In a picture nobody turns to
 * another, so there it is all of them by their place: the first one under its tabs, as it shows
 * to the person, and each other one under its name.
 */
export function EachTab({
  names,
  children,
}: {
  names: readonly string[];
  children: (nth: number | null) => ReactNode;
}) {
  if (!useInPicture()) return children(null);
  return names.map((name, nth) => (
    <Fragment key={nth}>
      {nth > 0 && <p className="pt-6 pb-2 font-semibold text-strong">{name}</p>}
      {children(nth)}
    </Fragment>
  ));
}

export const NotForThisChat = () => (
  <p className="flex min-h-12 items-center rounded-lg bg-card px-3 py-2 text-muted-foreground">
    {t("pages.inText.notForThisChat")}
  </p>
);
