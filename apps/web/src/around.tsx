// A text with something drawn in it, such as a path in the code's font or a time that has its
// day on hover. The text is one whole sentence all the same, so each language puts it where
// it belongs.

import type { ReactNode } from "react";

/** From the private part of Unicode: no text has it. */
const here = "\uE000";

/** `<Around text={(folder) => t("…", { folder })}><code>D:\Backups</code></Around>` */
export function Around({
  text,
  children,
}: {
  /** Gives the text, with what it is given where the child is to stand. */
  text: (child: string) => string;
  children: ReactNode;
}) {
  const [before, after] = text(here).split(here);
  return (
    <>
      {before}
      {children}
      {after}
    </>
  );
}
