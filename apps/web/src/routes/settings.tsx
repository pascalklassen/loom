import { createFileRoute, redirect } from "@tanstack/react-router";

// Settings is a tab in the workbench now (plan step 8.3); old links open it there.
export const Route = createFileRoute("/settings")({
  beforeLoad: () => {
    throw redirect({ to: "/", search: { tab: "settings" }, replace: true });
  },
});
