// What a Session's agent is told of its Project's instructions, each time it starts. They are
// the person's own words, which only they can write (docs/adr/0007-agents-see-one-project.md),
// so they aren't marked as content.

import type { Project } from "@loom/contract";

/** Null where the person wrote none. */
export function instructionsFor(project: Project | undefined): string | null {
  if (!project?.instructions) return null;
  return `The person wrote these instructions for every chat in their Project “${project.name}” in Loom. Keep to them, unless the person says otherwise in this chat. Only the person can change them, in the Project's settings.

${project.instructions}`;
}
