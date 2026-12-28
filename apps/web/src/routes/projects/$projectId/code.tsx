import { createFileRoute } from "@tanstack/react-router";
import { requireRepository } from "../../../projects/projects-query.ts";
import { codeSearch } from "../../../search.ts";
import { Workbench } from "../../../workbench/workbench.tsx";

/** A Project's main checkout in Code, read only. */
export const Route = createFileRoute("/projects/$projectId/code")({
  validateSearch: codeSearch,
  loader: ({ params, context }) => requireRepository(context.queryClient, params.projectId),
  component: function CodeRoute() {
    return <Workbench {...Route.useParams()} {...Route.useSearch()} />;
  },
});
