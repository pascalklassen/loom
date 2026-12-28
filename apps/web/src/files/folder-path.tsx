// The folder beside a file's name in a list. Where it doesn't fit it is cut from
// its start: the end, nearest the file, is what tells two files apart.

import { cn } from "@loom/ui/lib/class-names";

export function FolderPath({ path, className }: { path: string; className?: string }) {
  return (
    // Set from right to left, so that what doesn't fit is at the left; the path itself isn't.
    <span dir="rtl" className={cn("truncate text-left text-muted-foreground", className)}>
      <bdi dir="ltr">{path}</bdi>
    </span>
  );
}
