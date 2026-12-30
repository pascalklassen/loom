// As the app starts: what was typed on this device and not sent is sent now, and the
// pictures and files that were put into Pages, and the messages that waited for theirs.
// Where what was typed can't be sent, a line says so wherever the person is, and leads
// to what it was. It comes again with each start until that is removed.

import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import type { AnyRouter } from "@tanstack/react-router";
import { loomAttachments } from "../attachments/attachment-server.ts";
import { sendKeptFiles } from "../attachments/sending.ts";
import { keepWaitingMessages } from "../chats/kept-messages.ts";
import { pageLink } from "../shell/links.ts";
import { loomServer } from "./page-server.ts";
import { hasWords, startSendingKept } from "./unsent.ts";
import type { Undelivered } from "./unsent-store.ts";

export function sendWhatIsKept(router: AnyRouter): void {
  startSendingKept(loomServer, sayNotSent(router));
  sendKeptFiles(loomAttachments);
  keepWaitingMessages(loomAttachments);
}

/** The line for what the server won't take. */
export const sayNotSent =
  (router: AnyRouter) =>
  ({ pageId, called, unsent }: Undelivered): void => {
    const link = pageLink({ id: pageId });
    // Its own page shows them already.
    if (router.state.location.pathname === router.buildLocation(link).pathname) return;
    toast(
      t(`pages.unsent.${hasWords(unsent) ? "typedIn" : "changedIn"}`, {
        title: called.trim() || t("common.untitled"),
      }),
      {
        id: `unsent-${pageId}`,
        description: t("pages.unsent.stillHere"),
        duration: Infinity,
        action: { label: t("pages.unsent.show"), onClick: () => void router.navigate(link) },
      },
    );
  };
