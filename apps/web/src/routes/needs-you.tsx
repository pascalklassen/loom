import { createFileRoute, redirect } from "@tanstack/react-router";
import { inboxLink } from "../shell/links.ts";

// The Inbox's address before: the installed app starts here, and a push
// without a path opens it.
export const Route = createFileRoute("/needs-you")({
  beforeLoad: () => {
    throw redirect({ ...inboxLink, replace: true });
  },
});
