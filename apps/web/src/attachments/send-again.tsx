import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { use } from "react";
import { AttachmentServerContext } from "./attachment-server.ts";
import { tryAgain } from "./sending.ts";

/** Sends a file all the same that isn't sent by itself any more. */
export function SendAgain({ id, name }: { id: string; name: string }) {
  const server = use(AttachmentServerContext);
  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      aria-label={t("attachments.trySending", { name })}
      onClick={() => tryAgain(server, id)}
    >
      {t("common.tryAgain")}
    </Button>
  );
}
