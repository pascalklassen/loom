// Over the message box: the Page the Workspace was started from says something else than
// Claude has read. Nothing to press, and no turn stops for it; it goes with the message
// that brings Claude the changes.

import { Filled, slot } from "../filled.tsx";
import { pageTitle, type Session, type Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { usePages } from "../pages/pages-query.ts";
import { ChatColumn } from "./chat-column.tsx";
import { SentMention } from "./mention-view.tsx";

export function SourceChanged({
  session,
  workspace,
}: {
  session: Session;
  workspace: Workspace | undefined;
}) {
  const source = workspace?.source;
  const pageId = session.sourceChanged && source?.kind === "page" ? source.pageId : undefined;
  // Of one that was deleted meanwhile, no message brings anything.
  const page = usePages()?.find(({ id }) => id === pageId);
  if (!page) return null;
  return (
    <ChatColumn className="pb-2">
      <p role="status" className="px-3.5 text-2xs wrap-anywhere text-muted-foreground">
        <Filled text={t("chats.sourceChanged", { page: slot })}>
          <SentMention id={page.id} name={pageTitle(page)} beside />
        </Filled>
      </p>
    </ChatColumn>
  );
}
