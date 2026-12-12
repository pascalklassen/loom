import { createFileRoute, redirect } from "@tanstack/react-router";

// The ticks diagnostics page gave way to the Doctor tab's live updates (plan
// step 8.18). Kept as a redirect while the palette still lists it.
export const Route = createFileRoute("/ticks")({
  beforeLoad: () => {
    throw redirect({ to: "/", search: { tab: "doctor" }, replace: true });
  },
});
