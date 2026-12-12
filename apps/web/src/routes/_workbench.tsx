// The workbench (plan step 8.3): every place inside it shares one dockview, so
// moving between Workspaces and Projects swaps the layout rather than the page.
// The child routes only name the place; the workbench reads it.

import { createFileRoute } from "@tanstack/react-router";
import { workbenchSearch } from "../search.ts";
import { Workbench } from "../workbench/workbench.tsx";

export const Route = createFileRoute("/_workbench")({
  validateSearch: workbenchSearch,
  component: Workbench,
});
