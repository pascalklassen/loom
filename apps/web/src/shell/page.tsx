import type { ReactNode } from "react";

/** A page that is read, such as Settings or a Project: its title, a note, then its sections. */
export function Page({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-6 pb-12 sm:px-6 sm:pt-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-page-title text-strong">{title}</h1>
        {note && <p className="text-row text-muted-foreground">{note}</p>}
      </div>
      {children}
    </div>
  );
}
