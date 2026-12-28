import { createFileRoute, redirect } from "@tanstack/react-router";
import { projectsQuery } from "../projects/projects-query.ts";
import { lastPlace } from "../shell/last-place.ts";
import { projectLink } from "../shell/links.ts";
import { currentAddress, oldSearch } from "../shell/old-addresses.ts";
import { StartPage } from "../shell/start-page.tsx";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";

/** Where Loom opens: the page the person was at last, else their first Project. */
export const Route = createFileRoute("/")({
  validateSearch: oldSearch,
  beforeLoad: ({ search }) => {
    const href = currentAddress({}, search);
    if (href) throw redirect({ href, replace: true });
  },
  loader: async ({ context: { queryClient } }) => {
    const [projects, workspaces] = await Promise.all([
      queryClient.ensureQueryData(projectsQuery),
      queryClient.ensureQueryData(workspacesQuery),
    ]);
    const [first] = projects;
    // Without a Project the start page stays, so Back from Doctor or Settings leads here.
    if (!first) return;
    const href = lastPlace(projects, workspaces);
    if (href) throw redirect({ href, replace: true });
    throw redirect({ ...projectLink(first.id), replace: true });
  },
  component: StartPage,
});
