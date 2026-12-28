import { createFileRoute, redirect } from "@tanstack/react-router";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { HomePage } from "../home/home-page.tsx";
import { projectsQuery } from "../projects/projects-query.ts";
import { currentAddress, oldSearch } from "../shell/old-addresses.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";

/** Home, where Loom opens. */
export const Route = createFileRoute("/")({
  validateSearch: oldSearch,
  beforeLoad: ({ search }) => {
    const href = currentAddress({}, search);
    if (href) throw redirect({ href, replace: true });
  },
  // All that Home shows is there at once, so nothing moves under the person.
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      queryClient.ensureQueryData(projectsQuery),
      queryClient.ensureQueryData(workspacesQuery),
      queryClient.ensureQueryData(sessionsQuery),
    ]);
  },
  component: HomePage,
});
