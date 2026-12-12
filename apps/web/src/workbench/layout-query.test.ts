// @vitest-environment happy-dom
// A Workspace's layout is written to the cache at once and saved once it
// holds still (docs/decisions/frontend-state.md): a save the server refuses
// rolls the cache back to what it held before, and the person is told.

import type { WorkbenchLayout } from "@loom/contract";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { layoutQueryKey, layoutSaveDelayMs, layoutSaver } from "./layout-query.ts";

const workspaceId = "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f";
const layoutOf = (name: string): WorkbenchLayout => ({
  dockview: { grid: { name }, panels: {} } as unknown as WorkbenchLayout["dockview"],
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("a layout lands in the cache at once and is sent once it holds still", async () => {
  const queryClient = new QueryClient();
  const send = vi.fn<(input: unknown) => Promise<void>>(async () => {});
  const saver = layoutSaver(queryClient, send, () => {});
  saver.save(workspaceId, layoutOf("a"));
  saver.save(workspaceId, layoutOf("b"));
  expect(queryClient.getQueryData(layoutQueryKey(workspaceId))).toEqual(layoutOf("b"));
  expect(send).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(layoutSaveDelayMs);
  expect(send).toHaveBeenCalledExactlyOnceWith({ workspaceId, layout: layoutOf("b") });
});

test("a refused save rolls the cache back to the layout before it, and says so", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(layoutQueryKey(workspaceId), layoutOf("stored"));
  const failed = vi.fn<() => void>();
  const saver = layoutSaver(queryClient, async () => Promise.reject(new Error("down")), failed);
  saver.save(workspaceId, layoutOf("a"));
  saver.save(workspaceId, layoutOf("b"));
  await vi.advanceTimersByTimeAsync(layoutSaveDelayMs);
  expect(queryClient.getQueryData(layoutQueryKey(workspaceId))).toEqual(layoutOf("stored"));
  expect(failed).toHaveBeenCalledOnce();
});

test("a refused save leaves a later layout in the cache alone", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(layoutQueryKey(workspaceId), layoutOf("stored"));
  let refuse!: (error: Error) => void;
  const send = vi
    .fn<(input: unknown) => Promise<void>>()
    .mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)))
    .mockResolvedValue(undefined);
  const saver = layoutSaver(queryClient, send, () => {});
  saver.save(workspaceId, layoutOf("a"));
  saver.flush();
  saver.save(workspaceId, layoutOf("b"));
  refuse(new Error("down"));
  await vi.advanceTimersByTimeAsync(0);
  expect(queryClient.getQueryData(layoutQueryKey(workspaceId))).toEqual(layoutOf("b"));
});
