// A Project's mark: its initial on one of six swatches, picked by its id so
// it stays the same everywhere and nothing is stored.

import type { Project } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";

const swatches = [
  "bg-project-1",
  "bg-project-2",
  "bg-project-3",
  "bg-project-4",
  "bg-project-5",
  "bg-project-6",
] as const;

/** The swatch for a Project id: the same id always gets the same one. */
export function projectSwatch(id: string): (typeof swatches)[number] {
  // FNV-1a: short ids that differ in a letter still land apart.
  let hash = 0x811c9dc5;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return swatches[hash % swatches.length]!;
}

const sizes = {
  row: "size-4 rounded-sm text-2xs",
  /** Over the title of the Project's page. */
  page: "size-10 rounded-lg text-section",
};

export function ProjectMark({
  project,
  size = "row",
  className,
}: {
  project: Pick<Project, "id" | "name">;
  size?: keyof typeof sizes;
  className?: string;
}) {
  return (
    // The initial is drawn, not written: the Project's name stays the row's whole text.
    <span
      aria-hidden
      data-initial={[...project.name][0]}
      className={cn(
        "flex shrink-0 items-center justify-center leading-none font-semibold text-strong uppercase before:content-[attr(data-initial)]",
        sizes[size],
        projectSwatch(project.id),
        className,
      )}
    />
  );
}
