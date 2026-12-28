import { createFileRoute, redirect } from "@tanstack/react-router";

// The Projects' own page, once Loom's home, is gone: they are in the sidebar.
export const Route = createFileRoute("/projects/")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
