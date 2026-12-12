// The frame of the pages the workbench hasn't taken in yet (Projects, Needs
// you, a Workspace's Changes, the diagnostics): the workbench's top
// bar above the page. Each goes when its tab or panel lands (plan phase 8).

import type { ReactNode } from "react";
import { useParams } from "@tanstack/react-router";
import { TopBar } from "./top-bar.tsx";

export function PageFrame({ children }: { children: ReactNode }) {
  const params = useParams({ strict: false }) as { projectId?: string; workspaceId?: string };
  return (
    <div className="flex h-svh flex-col overflow-hidden bg-background">
      <TopBar
        place={{
          projectId: params.projectId ?? null,
          workspaceId: params.workspaceId ?? null,
          threadId: null,
        }}
      />
      <main className="min-h-0 flex-1 overflow-auto">{children}</main>
    </div>
  );
}
