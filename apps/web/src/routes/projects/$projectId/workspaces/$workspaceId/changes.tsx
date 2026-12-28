import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { codeLink } from "../../../../../shell/links.ts";

// The Changes page is gone: an old link opens the Workspace's Code, at the diff
// of the file it named, or at its Changes.
export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId/changes")({
  validateSearch: z.object({ file: z.string().min(1).optional().catch(undefined) }),
  beforeLoad: ({ params, search: { file } }) => {
    throw redirect({
      ...codeLink(params, file ? { tab: `diff:${file}` } : { panel: "changes" }),
      replace: true,
    });
  },
});
