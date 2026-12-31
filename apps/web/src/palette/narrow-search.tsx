// What Search is narrowed to, under its box: one Project, one kind of thing, or what was
// changed lately. Each is a menu, and starts with all there is.

import { isNarrowed, type SearchNarrowing } from "@loom/contract";
import { t } from "@loom/language";
import { Picker } from "../databases/picker.tsx";
import { useProjects } from "../projects/projects-query.ts";

const kinds = ["page", "chat", "workspace", "file"] as const;
/** How many days back, today counted in. */
const daysBack = { today: 1, week: 7, month: 30, year: 365 };
const times = ["today", "week", "month", "year"] as const satisfies (keyof typeof daysBack)[];

export interface Narrowing {
  projectId: string | null;
  /** The server knows no files: a window has those of the checkout the person is in. */
  kind: (typeof kinds)[number] | null;
  changed: keyof typeof daysBack | null;
}

export const everything: Narrowing = { projectId: null, kind: null, changed: null };

/** The same as the server is asked for it; null when it has nothing of the kind. */
export function askedOf({ projectId, kind, changed }: Narrowing): SearchNarrowing | null {
  if (kind === "file") return null;
  return {
    ...(projectId === null ? {} : { projectId }),
    ...(kind === null ? {} : { kind }),
    ...(changed === null ? {} : { changedSince: startOf(daysBack[changed]) }),
  };
}

export const isNarrow = (narrowing: Narrowing): boolean => {
  const asked = askedOf(narrowing);
  return asked === null || isNarrowed(asked);
};

/** When the first of so many days began, by the clock of the device the person looks at. */
function startOf(days: number): number {
  const now = new Date(Date.now());
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1).getTime();
}

export function NarrowSearch({
  narrowing,
  withFiles,
  onChange,
}: {
  narrowing: Narrowing;
  /** Whether there are files here to be found. */
  withFiles: boolean;
  onChange: (change: Partial<Narrowing>) => void;
}) {
  const projects = useProjects() ?? [];
  const offered = kinds.filter((kind) => kind !== "file" || withFiles);
  return (
    <div
      role="group"
      aria-label={t("search.narrow.label")}
      className="flex min-w-0 gap-1 px-1 pt-1"
      // The list takes the arrows and Enter from everywhere else in Search.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Picker
        quiet
        label={t("things.project")}
        now={narrowing.projectId}
        choices={[
          { id: null, name: t("things.allProjects") },
          ...projects.map(({ id, name }) => ({ id, name })),
        ]}
        onPick={(projectId) => onChange({ projectId })}
      />
      <Picker
        quiet
        className="shrink-0"
        label={t("search.narrow.kind")}
        now={narrowing.kind}
        choices={[
          { id: null, name: t("search.narrow.anyKind") },
          ...offered.map((id) => ({ id, name: t(`search.narrow.kinds.${id}`) })),
        ]}
        onPick={(kind) => onChange({ kind })}
      />
      <Picker
        quiet
        className="shrink-0"
        label={t("search.narrow.changed")}
        now={narrowing.changed}
        choices={[
          { id: null, name: t("search.narrow.anyTime") },
          ...times.map((id) => ({ id, name: t(`search.narrow.times.${id}`) })),
        ]}
        onPick={(changed) => onChange({ changed })}
      />
    </div>
  );
}
