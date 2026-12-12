import { createFileRoute, redirect } from "@tanstack/react-router";

// Doctor is a tab in the workbench now (plan step 8.3); old links open it there.
export const Route = createFileRoute("/doctor")({
  beforeLoad: () => {
    throw redirect({ to: "/", search: { tab: "doctor" }, replace: true });
  },
});
