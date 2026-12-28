import { createFileRoute, redirect } from "@tanstack/react-router";
import { settingsLink } from "../../shell/links.ts";

// The Projects' own page is gone: Settings lists, reorders and removes them.
export const Route = createFileRoute("/projects/")({
  beforeLoad: () => {
    throw redirect({ ...settingsLink, replace: true });
  },
});
