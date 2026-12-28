import { createFileRoute, redirect } from "@tanstack/react-router";
import { ProjectPage } from "../../../projects/project-page.tsx";
import { currentAddress, oldSearch } from "../../../shell/old-addresses.ts";

export const Route = createFileRoute("/projects/$projectId/")({
  validateSearch: oldSearch,
  beforeLoad: ({ params, search }) => {
    const href = currentAddress(params, search);
    if (href) throw redirect({ href, replace: true });
  },
  component: function ProjectRoute() {
    return <ProjectPage {...Route.useParams()} />;
  },
});
