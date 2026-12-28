import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { TrashPage } from "../trash/trash-page.tsx";

export const Route = createFileRoute("/trash")({
  /** What Search looked for: only what holds it is listed. */
  validateSearch: z.object({ find: z.string().min(1).max(500).optional().catch(undefined) }),
  component: function Trash() {
    return <TrashPage find={Route.useSearch().find} />;
  },
});
