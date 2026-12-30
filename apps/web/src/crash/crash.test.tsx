// @vitest-environment happy-dom
// A page that crashes takes only its own place, and any way on brings Loom back.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import type { CrashReport } from "@loom/contract";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { orpc } from "../rpc/client.ts";
import { crashReportOf, rememberComponents } from "./crash-report.ts";
import { CrashedLoom, CrashedPage } from "./crashed.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let broken: "page" | "shell" | null = null;
const reported = vi.fn<(report: CrashReport) => void>();

function Shell() {
  if (broken === "shell") throw new Error("The shell");
  return (
    <>
      <nav>Sidebar</nav>
      <Outlet />
    </>
  );
}

function Garden() {
  const { history } = page.useSearch();
  if (broken === "page" && history) throw new TypeError("rested is null");
  return <h1>Garden</h1>;
}

const root = createRootRoute({ component: Shell, errorComponent: CrashedLoom });
const page = createRoute({
  getParentRoute: () => root,
  path: "/pages/$pageId",
  validateSearch: (search): { history?: string } => search,
  component: Garden,
});

let unmount = () => {};
beforeEach(() => {
  reported.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  act(() => unmount());
  broken = null;
  vi.restoreAllMocks();
});

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

async function open(address: string) {
  const queryClient = new QueryClient();
  queryClient.setMutationDefaults(orpc.crash.report.mutationKey(), {
    mutationFn: async (report: unknown) => {
      reported(report as CrashReport);
      return { state: "known", number: 7, url: "https://github.invalid/7" };
    },
  });
  // As the server would answer: the defaults alone don't stand in for a call's own function.
  vi.spyOn(queryClient, "defaultMutationOptions").mockImplementation(
    (options) =>
      ({
        ...options,
        ...queryClient.getMutationDefaults(options?.mutationKey ?? []),
        _defaulted: true,
      }) as never,
  );
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ["/pages/miete", address], initialIndex: 1 }),
    defaultErrorComponent: CrashedPage,
    defaultOnCatch: rememberComponents,
  });
  const container = document.body.appendChild(document.createElement("div"));
  const app = createRoot(container);
  unmount = () => {
    app.unmount();
    container.remove();
  };
  await act(async () =>
    app.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router as never} />
      </QueryClientProvider>,
    ),
  );
  await settle();
  const press = async (name: string) => {
    const button = [...container.querySelectorAll("button")].find(
      ({ textContent }) => textContent === name,
    );
    act(() => button!.click());
    await settle();
  };
  return { says: () => container.textContent, press };
}

test("a crashed page leaves the sidebar, and Back goes to the page before", async () => {
  broken = "page";
  const { says, press } = await open("/pages/miete?history=12");
  expect(says()).toContain("Sidebar");
  expect(says()).toContain("This page stopped working");
  await press("Back");
  expect(says()).toBe("SidebarGarden");
});

test("Try again draws the page anew", async () => {
  broken = "page";
  const { says, press } = await open("/pages/miete?history=12");
  await press("Try again");
  expect(says()).toContain("This page stopped working");
  broken = null;
  await press("Try again");
  expect(says()).toBe("SidebarGarden");
});

test("the report names the route's pattern and its components, never the address", async () => {
  broken = "page";
  await open("/pages/miete?history=12");
  expect(reported).toHaveBeenCalledOnce();
  const [report] = reported.mock.calls[0]!;
  expect(report).toMatchObject({
    name: "TypeError",
    message: "rested is null",
    route: "/pages/$pageId",
    asked: ["history"],
  });
  expect(report.components).toContain("Garden");
  expect(report.stack).toContain("Garden");
  expect(report.stack).not.toContain("rested is null");
});

test("a crashed shell gives way to a page of its own", async () => {
  broken = "shell";
  const { says } = await open("/pages/miete");
  expect(says()).toContain("Loom stopped working");
  expect(says()).not.toContain("Sidebar");
});

test("what is thrown need not be an error", () => {
  expect(crashReportOf("no", undefined)).toMatchObject({ message: "no", route: null, asked: [] });
});
