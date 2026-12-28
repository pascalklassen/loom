import type { ReactNode } from "react";

/** What a single tab such as Settings or Doctor shows: its title, a note, then its sections. */
export function TabPage({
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
      <h1 className="text-page-title text-strong">{title}</h1>
      <p className="text-row text-muted-foreground">{note}</p>
      {children}
    </div>
  );
}
