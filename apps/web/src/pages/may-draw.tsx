// What of a Page is drawn where it isn't the person who looks: in a picture for the Claude of a
// chat, which may see less than they do. A Database or a Custom block that the chat doesn't see
// all of is only said to be there (apps/server/src/tools/look-at-page.ts).

import { t } from "@loom/language";
import { createContext, use } from "react";

/** The Databases and Custom blocks that may be drawn, by their Pages; null where all may. */
export const MayDraw = createContext<ReadonlySet<string> | null>(null);

export const useMayDraw = (pageId: string): boolean => use(MayDraw)?.has(pageId) ?? true;

export const NotForThisChat = () => (
  <p className="flex min-h-12 items-center rounded-lg bg-card px-3 py-2 text-muted-foreground">
    {t("pages.inText.notForThisChat")}
  </p>
);
