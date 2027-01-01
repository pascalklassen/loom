// @vitest-environment happy-dom
// While a long answer streams, the composer and the
// sidebar's tree don't re-render for each delta. The real tree and chat view
// run against a transcript stream this test feeds; React Profilers around the
// tree and the composer count their commits.

import {
  defaultSettings,
  resumeToken,
  type LiveEvent,
  type Project,
  type Session,
  type SessionDelta,
  type SessionSnapshot,
} from "@loom/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, Profiler, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { projectsQuery } from "../projects/projects-query.ts";
import { settingsQuery } from "../settings/settings-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { sessionsQuery } from "./sessions-query.ts";
import { ThreadView } from "./thread-view.tsx";
import { createTranscriptStore, TranscriptStoreContext } from "./transcript-store.ts";

const commits = { sidebar: 0, composer: 0 };

function counted<P extends object>(id: keyof typeof commits, Component: ComponentType<P>) {
  return (props: P) => (
    <Profiler id={id} onRender={() => (commits[id] += 1)}>
      <Component {...props} />
    </Profiler>
  );
}

// No server is there to subscribe to. A real socket would dial again and again, and one
// refused once the test is over ends in an error after the page it belonged to is gone.
vi.mock("../rpc/reconnecting-socket.ts", () => ({
  ReconnectingSocket: class extends EventTarget {
    readonly readyState = WebSocket.CONNECTING;
  },
}));
vi.mock("../shell/sidebar.tsx", async (load) => {
  const real = await load<typeof import("../shell/sidebar.tsx")>();
  return { Sidebar: counted("sidebar", real.Sidebar) };
});
vi.mock("./composer.tsx", async (load) => {
  const real = await load<typeof import("./composer.tsx")>();
  return { ...real, ChatComposer: counted("composer", real.ChatComposer) };
});

// Imported after the mocks are declared (vi.mock is hoisted).
const { Sidebar } = await import("../shell/sidebar.tsx");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom lays nothing out; give every element a size, so the virtualized
// list has a viewport to fill.
for (const [name, value] of [
  ["offsetWidth", 800],
  ["offsetHeight", 600],
  ["clientWidth", 800],
  ["clientHeight", 600],
] as const) {
  Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
}
HTMLElement.prototype.getBoundingClientRect = function () {
  return DOMRect.fromRect({ x: 0, y: 0, width: 800, height: 600 });
};

const project: Project = {
  id: "demo",
  name: "demo",
  path: "C:\\demo",
  baseBranch: "main",
  addedAt: 0,
  setupCommand: null,
  checkCommand: null,
  instructions: null,
};
const session: Session = {
  id: "00000000-0000-4000-8000-000000000001",
  projectId: "demo",
  kind: "chat",
  title: "Count for me",
  agent: "fake",
  state: "working",
  permissionMode: "ask",
  toolSet: "everything",
  lastTurn: null,
  createdAt: 0,
  updatedAt: 0,
};

/** A transcript stream the test writes to. */
function channel() {
  const queue: LiveEvent<SessionSnapshot, SessionDelta>[] = [];
  let wake: (() => void) | null = null;
  let seq = 0;
  return {
    push(event: LiveEvent<SessionSnapshot, SessionDelta>) {
      queue.push(event);
      wake?.();
    },
    nextSeq: () => ++seq,
    async *open(): AsyncGenerator<LiveEvent<SessionSnapshot, SessionDelta>> {
      for (;;) {
        const next = queue.shift();
        if (next) yield next;
        else await new Promise<void>((resolve) => (wake = resolve));
      }
    },
  };
}

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});

test("streaming deltas re-render the streaming row, not the composer or the sidebar", async () => {
  const stream = channel();
  const transcripts = createTranscriptStore(() => stream.open());
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  queryClient.setQueryData(projectsQuery.queryKey, [project]);
  queryClient.setQueryData(sessionsQuery.queryKey, [session]);
  queryClient.setQueryData(workspacesQuery.queryKey, []);
  queryClient.setQueryData(settingsQuery.queryKey, defaultSettings);

  const rootRoute = createRootRoute({
    component: () => (
      <div className="flex">
        <Sidebar />
        <ThreadView sessionId={session.id} checkout={null} />
      </div>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: [`/projects/demo?thread=${session.id}`] }),
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  unmount = () => act(() => root.unmount());
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <TranscriptStoreContext value={transcripts}>
          <RouterProvider router={router} />
        </TranscriptStoreContext>
      </QueryClientProvider>,
    );
  });

  const streamId = "stream-1";
  await act(async () => {
    stream.push({
      type: "snapshot",
      stream: streamId,
      seq: 0,
      data: {
        session,
        entries: [{ seq: stream.nextSeq(), at: 0, event: { type: "user-message", text: "count" } }],
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(container.textContent).toContain("count");
  expect(commits.composer).toBeGreaterThan(0);
  expect(commits.sidebar).toBeGreaterThan(0);
  const before = { ...commits };

  // A long answer: 200 deltas into one block, each its own commit.
  let expected = "";
  for (let count = 1; count <= 200; count++) {
    expected += `${count} `;
    await act(async () => {
      stream.push({
        type: "delta",
        stream: streamId,
        seq: count,
        data: {
          type: "entry",
          entry: {
            seq: stream.nextSeq(),
            at: 0,
            event: { type: "text-delta", blockId: "m:0", kind: "text", text: `${count} ` },
          },
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  expect(container.querySelector("[data-streaming]")?.textContent?.trim()).toBe(expected.trim());
  expect(commits.composer).toBe(before.composer);
  expect(commits.sidebar).toBe(before.sidebar);
  // The resume token the store would reconnect with is where the stream left off.
  expect(resumeToken(streamId, 200)).toBe("stream-1:200");
});
