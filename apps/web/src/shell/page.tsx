import { useId, type ReactNode, type Ref } from "react";

/** A page that is read, such as Settings or a Project: its title, a note, then its sections. Without a title, what is in it brings the `h1`. */
export function Page({
  title,
  titleRef,
  icon,
  note,
  children,
}: {
  title?: string;
  /** For a page that gives its title the focus once there is nothing else to give it to. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** Over the title: a Project's mark. */
  icon?: ReactNode;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-6 pb-12 sm:px-6 sm:pt-10">
      {title !== undefined && (
        <div className="flex flex-col gap-2">
          {icon}
          <h1
            ref={titleRef}
            tabIndex={titleRef ? -1 : undefined}
            className="text-page-title wrap-anywhere text-strong outline-none"
          >
            {title}
          </h1>
          {note && <p className="text-row text-muted-foreground">{note}</p>}
        </div>
      )}
      {children}
    </div>
  );
}

/** One of the lists on Home or on a Project's page, under its quiet title. */
export function PageSection({
  title,
  id,
  children,
}: {
  title: string;
  /** Its anchor on the page. */
  id?: string;
  children: ReactNode;
}) {
  const label = useId();
  return (
    <section id={id} aria-labelledby={label} className="flex flex-col gap-1.5">
      <h2 id={label} className="text-xs font-medium text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}
