// Tasks, live from the server (plan step 5.3, docs/decisions/tasks.md). The
// list changes when a task's state does. A task's setup output is hot data, so
// it comes through the task's own stream in the live store.

import { useQuery } from "@tanstack/react-query";
import {
  applyListDelta,
  type ListDelta,
  type Task,
  type TaskDelta,
  type TaskSnapshot,
} from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { useLive, type LiveSource } from "../live/live-store.ts";
import { client } from "../rpc/client.ts";

export const tasksQuery = liveQueryOptions<Task[], ListDelta<Task>>({
  queryKey: ["task", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.task.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** A Project's tasks, newest first. */
export function useProjectTasks(projectId: string): Task[] {
  return (
    useQuery({
      ...tasksQuery,
      select: (tasks) => tasks.filter((task) => task.projectId === projectId),
    }).data ?? []
  );
}

/** One task from the list, or undefined until it arrives. */
export function useTask(taskId: string): Task | undefined {
  return useQuery({
    ...tasksQuery,
    select: (tasks) => tasks.find((task) => task.id === taskId),
  }).data;
}

/** Output beyond this is dropped from the front, as on the server. */
const maxOutputChars = 256 * 1024;

export function applyTaskDelta(value: TaskSnapshot, delta: TaskDelta): TaskSnapshot {
  switch (delta.type) {
    case "task":
      return { ...value, task: delta.task };
    case "output":
      return {
        ...value,
        output: {
          ...value.output,
          [delta.command]: (value.output[delta.command] + delta.text).slice(-maxOutputChars),
        },
      };
    case "output-reset":
      return { ...value, output: { ...value.output, [delta.command]: "" } };
  }
}

function taskSource(taskId: string): LiveSource<TaskSnapshot, TaskDelta> {
  return {
    key: `task:${taskId}`,
    open: (resumeFrom, signal) =>
      streamOf(client.task.subscribe({ taskId }, { lastEventId: resumeFrom, signal })),
    apply: applyTaskDelta,
  };
}

const sources = new Map<string, LiveSource<TaskSnapshot, TaskDelta>>();

/** The task and its setup and check output, kept live while mounted. */
export function useTaskStream(taskId: string): TaskSnapshot | undefined {
  let source = sources.get(taskId);
  if (!source) {
    source = taskSource(taskId);
    sources.set(taskId, source);
  }
  return useLive(source).value;
}
