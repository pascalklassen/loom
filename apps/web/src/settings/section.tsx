import { useLocation } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

/**
 * One of Settings' sections: its title, a line about it, then its settings. The
 * page opens at it when the address asks for it.
 */
export function Section({
  id,
  title,
  note,
  action,
  children,
}: {
  /** Its anchor on the page (`/settings#doctor`); its title's id is `<id>-label`. */
  id: string;
  /** A `<label>` when the title names the section's one field. */
  title: ReactNode;
  note?: string;
  /** A button about the whole section, level with the title. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const asked = useLocation({ select: ({ hash }) => hash === id });
  // The router scrolls to it only when it is there already, and it waits for the settings.
  useEffect(() => {
    if (asked) document.getElementById(id)?.scrollIntoView();
  }, [asked, id]);
  return (
    <section id={id} aria-labelledby={`${id}-label`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id={`${id}-label`} className="text-section text-strong">
            {title}
          </h2>
          {action}
        </div>
        {note && <p className="text-row text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}
