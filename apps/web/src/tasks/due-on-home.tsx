// What is due today or late, on Home, and the way to all the others. Not there while
// nothing is due.

import { Button } from "@loom/ui/components/button";
import { Link } from "@tanstack/react-router";
import { allTasksLink } from "../shell/links.ts";
import { PageSection } from "../shell/page.tsx";
import { TaskRows } from "./task-rows.tsx";
import { useTasks } from "./use-tasks.ts";

const tasksShown = 5;

export function DueOnHome() {
  const known = useTasks();
  if (!known) return null;
  const { tasks, today } = known;
  const due = tasks.filter((task) => task.due !== null && task.due <= today);
  if (due.length === 0) return null;
  return (
    <PageSection title="Today">
      <TaskRows label="Today" tasks={due.slice(0, tasksShown)} today={today} />
      <Button variant="ghost" size="sm" className="-ml-2.5 self-start touch:-ml-3.5" asChild>
        <Link {...allTasksLink}>All tasks</Link>
      </Button>
    </PageSection>
  );
}
