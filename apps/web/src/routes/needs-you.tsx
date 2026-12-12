import { createFileRoute, redirect } from "@tanstack/react-router";

// Needs you is the workbench's inbox panel now (plan step 8.5). The installed
// app starts here, and a push without a path opens it.
export const Route = createFileRoute("/needs-you")({
  beforeLoad: () => {
    throw redirect({ to: "/", search: { panel: "inbox" }, replace: true });
  },
});
