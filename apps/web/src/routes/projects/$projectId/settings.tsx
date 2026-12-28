import { createFileRoute } from "@tanstack/react-router";
import { ProjectSettingsPage } from "../../../projects/project-settings-page.tsx";

export const Route = createFileRoute("/projects/$projectId/settings")({
  component: function ProjectSettingsRoute() {
    return <ProjectSettingsPage {...Route.useParams()} />;
  },
});
