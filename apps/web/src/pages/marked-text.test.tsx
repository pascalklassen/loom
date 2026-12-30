// @vitest-environment happy-dom
// An old Version whose editor is made a second time: React does that by itself when a
// Page takes long to draw, and the marks are still there then.

import { markedChanges, readPage } from "@loom/pages";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { MarkedText } from "./marked-text.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const saying = (...lines: string[]) =>
  readPage({
    type: "doc",
    content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
  });

test("marks what a Version changed, however often its editor is made", async () => {
  const text = markedChanges(saying("Pay the rent", "Old"), saying("Pay the whole rent"));
  const rootRoute = createRootRoute({ component: () => <MarkedText text={text} /> });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    );
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(container.querySelector("ins")?.textContent).toBe("whole ");
  expect(container.querySelector("del")?.textContent).toBe("Old");
  act(() => root.unmount());
});
