import { Fragment, type ReactNode } from "react";

/** Stands in a text for what is drawn there: `t("…", { page: slot })`. */
export const slot = "\u{F0000}";

/** For a text that holds two or three of them: `parts` says what stands for each. */
export const slots = [slot, "\u{F0001}", "\u{F0002}"] as const;

const anySlot = /([\u{F0000}-\u{F0002}])/u;

/** A text with a link or a button where its language has it. */
export function Filled({
  text,
  children,
  parts = [children],
}: {
  text: string;
  children?: ReactNode;
  /** In the order of `slots`. */
  parts?: readonly ReactNode[];
}): ReactNode {
  return text.split(anySlot).map((words, index) => (
    // oxlint-disable-next-line react/no-array-index-key -- a text has no other names for them
    <Fragment key={index}>
      {index % 2 === 1 ? parts[slots.indexOf(words as typeof slot)] : words}
    </Fragment>
  ));
}
