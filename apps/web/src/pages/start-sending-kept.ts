// As the app starts: what was typed on this device and not sent is sent now, and the
// pictures and files that were put into Pages, and the messages that waited for theirs. Where words
// can't be sent, a line says so wherever the person is, and leads to the words. It
// comes again with each start until they are removed.

import { toast } from "@loom/ui/components/sonner";
import type { AnyRouter } from "@tanstack/react-router";
import { loomAttachments } from "../attachments/attachment-server.ts";
import { sendKeptFiles } from "../attachments/sending.ts";
import { keepWaitingMessages } from "../chats/kept-messages.ts";
import { pageLink } from "../shell/links.ts";
import { loomServer } from "./page-server.ts";
import { startSendingKept } from "./unsent.ts";
import type { Undelivered } from "./unsent-store.ts";

export function sendWhatIsKept(router: AnyRouter): void {
  startSendingKept(loomServer, sayNotSent(router));
  sendKeptFiles(loomAttachments);
  keepWaitingMessages(loomAttachments);
}

/** The line for words the server won't take. */
export const sayNotSent =
  (router: AnyRouter) =>
  ({ pageId, called }: Undelivered): void => {
    const link = pageLink({ id: pageId });
    // Its own page shows them already.
    if (router.state.location.pathname === router.buildLocation(link).pathname) return;
    toast(`What you typed in “${called.trim() || "Untitled"}” wasn't sent`, {
      id: `unsent-${pageId}`,
      description: "Loom couldn't add it to the Page. It's still on this device.",
      duration: Infinity,
      action: { label: "Show it", onClick: () => void router.navigate(link) },
    });
  };
