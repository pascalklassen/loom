// "All tasks": the open Tasks of every Database, whichever Project it is in, by when
// they are due. A fixed list, not a View: there is nothing to filter, sort or arrange.

import { taskGroupNames, taskGroupOf, taskGroups, type TaskGroup } from "@loom/databases";
import type { Day } from "@loom/contract";
import { ShowMoreRows, useMost } from "../databases/show-more-rows.tsx";
import { Note } from "../shell/note.tsx";
import { Page, PageSection } from "../shell/page.tsx";
import { TaskRows } from "./task-rows.tsx";
import { useTasks, type ShownTask } from "./use-tasks.ts";

export function AllTasksPage() {
  const known = useTasks();
  if (!known) return <Note busy>Loading your Tasks…</Note>;
  const { tasks, today } = known;
  const inside = Map.groupBy(tasks, ({ due }) => taskGroupOf(due, today));
  return (
    <Page title="All tasks">
      {tasks.length === 0 && (
        <p className="text-row text-muted-foreground">
          No open Tasks. Every row with a Status shows here until it is done, whichever Project it
          is in.
        </p>
      )}
      {taskGroups.map((group) => {
        const its = inside.get(group);
        return its && <Group key={group} group={group} tasks={its} today={today} />;
      })}
    </Page>
  );
}

/** How many of a group show at first, and how many more each time. */
const tasksAtOnce = 50;

function Group({
  group,
  tasks,
  today,
}: {
  group: TaskGroup;
  tasks: readonly ShownTask[];
  today: Day;
}) {
  const name = taskGroupNames[group];
  const of = `tasks ${group}`;
  const most = useMost(of, tasksAtOnce);
  return (
    <PageSection title={name}>
      <TaskRows label={name} tasks={tasks.slice(0, most)} today={today} />
      <ShowMoreRows
        of={of}
        hidden={tasks.slice(most).map(({ row }) => row.id)}
        atOnce={tasksAtOnce}
        label={`of ${name}`}
      />
    </PageSection>
  );
}
