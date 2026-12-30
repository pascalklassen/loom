// In the top bar of a Page while Claude writes on it: a press opens that chat. On a
// phone it hangs below the bar, so that the Page's name keeps its room, and makes
// way for the word that the connection is lost, or something isn't sent, which hangs
// there too.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Link } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { useSessions } from "../chats/sessions-query.ts";
import { chatLink } from "../shell/links.ts";
import { useConnectionNotice } from "../shell/top-bar.tsx";

export function ClaudeIsEditing({ pageId }: { pageId: string }) {
  const chat = useSessions()?.find(({ editing }) => editing?.includes(pageId));
  const notice = useConnectionNotice();
  if (!chat) return null;
  return (
    <div
      className={cn(
        "absolute top-full right-3 z-10 @4xl/bar:static",
        notice && "@max-4xl/bar:hidden",
      )}
    >
      <Button
        variant="working"
        size="sm"
        title={t("pages.openNamed", { title: chat.title })}
        asChild
      >
        <Link {...chatLink(chat)}>
          <LoaderCircle aria-hidden className="animate-spin" />
          {t("pages.claudeIsEditing")}
        </Link>
      </Button>
    </div>
  );
}
