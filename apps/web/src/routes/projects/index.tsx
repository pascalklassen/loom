import { createFileRoute, redirect } from "@tanstack/react-router";

// The Projects page gave way to the workspace tree, which adds them, and the
// Settings tab, which lists, reorders and removes them (plan step 8.18). The
// old home, and links to it, open Settings.
export const Route = createFileRoute("/projects/")({
  beforeLoad: () => {
    throw redirect({ to: "/", search: { tab: "settings" }, replace: true });
  },
});
