import type { ReactNode } from "react";

/** A place that exists before its feature does. */
export function PlaceholderPage({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex max-w-2xl flex-col gap-4 p-4 sm:p-6">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-row text-muted-foreground">{note}</p>
      {children}
    </div>
  );
}
