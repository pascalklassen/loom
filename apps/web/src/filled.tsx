import { Fragment, type ReactNode } from "react";

/** Stands in a text for what is drawn there: `t("…", { page: slot })`. */
export const slot = "\u{F0000}";

/** A text with a link or a button where its language has it. */
export function Filled({ text, children }: { text: string; children: ReactNode }): ReactNode {
  return text.split(slot).map((words, index) => (
    // oxlint-disable-next-line react/no-array-index-key -- a text has no other names for them
    <Fragment key={index}>
      {index > 0 && children}
      {words}
    </Fragment>
  ));
}
