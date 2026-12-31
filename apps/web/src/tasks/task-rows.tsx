// Open Tasks as rows on a page, on "All tasks" and on Home: each opens its row, and its
// status is changed right there.

import { pageTitle, type Day } from "@loom/contract";
import { dateInWords } from "@loom/databases";
import { Link } from "@tanstack/react-router";
import { viewMark } from "../databases/at-view.ts";
import { titleMark } from "../databases/new-row.tsx";
import { rowMark } from "../databases/use-staying-row.ts";
import { valuesTogether } from "../databases/values/from-value-to-value.ts";
import { RowValue } from "../databases/values/row-value.tsx";
import { RowIcon } from "../pages/page-icon.tsx";
import { ProjectMark } from "../projects/project-mark.tsx";
import { pageLink } from "../shell/links.ts";
import { PageRows } from "../shell/page-rows.tsx";
import { tasksView, type ShownTask } from "./use-tasks.ts";

export function TaskRows({
  label,
  tasks,
  today,
}: {
  label: string;
  tasks: readonly ShownTask[];
  today: Day;
}) {
  return (
    <div {...viewMark(tasksView)} {...valuesTogether}>
      <PageRows label={label}>
        {tasks.map((task) => (
          <TaskRow key={task.row.id} task={task} today={today} />
        ))}
      </PageRows>
    </div>
  );
}

function TaskRow({
  task: { row, project, status, value, due, done },
  today,
}: {
  task: ShownTask;
  today: Day;
}) {
  const title = pageTitle(row);
  return (
    <li
      {...rowMark(row.id)}
      data-done={done || undefined}
      className="group/task relative flex min-h-list-row items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent sm:py-0"
    >
      <span className="flex min-w-0 flex-1 items-center gap-x-3 max-sm:flex-col max-sm:items-start">
        <Link
          {...pageLink(row)}
          {...titleMark(row.id)}
          title={title}
          className="flex max-w-full min-w-0 items-baseline gap-2 text-row font-medium text-strong outline-none group-data-done/task:text-muted-foreground after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring sm:flex-1"
        >
          {row.icon && <RowIcon icon={row.icon} />}
          <span className="wrap-anywhere group-data-done/task:line-through max-sm:line-clamp-2 sm:truncate">
            {title}
          </span>
        </Link>
        <span className="flex max-w-full min-w-0 items-center gap-3 text-2xs text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5 sm:w-36">
            <ProjectMark project={project} />
            <span className="truncate">{project.name}</span>
          </span>
          {/* Its place stays where there is none, so that the others stand in line. */}
          <span className="shrink-0 tabular-nums empty:max-sm:hidden max-w-full truncate sm:w-32">
            {due && (
              <time dateTime={due} title={dateInWords(due, today)}>
                {dateInWords(due, today)}
              </time>
            )}
          </span>
        </span>
      </span>
      {/* Over the link that fills the row. */}
      <span className="relative z-1 w-32 shrink-0 sm:w-36">
        <RowValue row={row} property={status} value={value} today={today} />
      </span>
    </li>
  );
}
