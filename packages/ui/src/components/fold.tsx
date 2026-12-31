// What folds open and shut: under a row, or at the side of the page. What is in it is there
// from the first moment it opens and gone from the first moment it shuts; only the room it
// takes grows and shrinks. While it shuts, what was in it stays to be looked at and no more.

import * as React from "react";
import { cn } from "@loom/ui/lib/class-names";
import { isStill, resize, unmark } from "@loom/ui/lib/motion";

interface FoldProps {
  open: boolean;
  /** Which way it grows: down, or across for what stands beside something. */
  along?: "height" | "width";
  /** Just opened, it comes into view as it grows. */
  comesIntoView?: boolean;
  /** Layout classes only. */
  className?: string;
  /** Drawn only while it is open. */
  children: React.ReactNode;
}

interface Before {
  size: number;
  /** What was in it. */
  inside: ChildNode[];
}

class Fold extends React.Component<FoldProps> {
  #frame = React.createRef<HTMLDivElement>();
  #moving: Animation | null = null;
  /** What stays to be looked at while it shuts. */
  #left: ChildNode[] = [];

  override getSnapshotBeforeUpdate(before: FoldProps): Before | null {
    const frame = this.#frame.current;
    if (before.open === this.props.open || !frame || isStill()) return null;
    return { size: this.#sizeOf(frame), inside: before.open ? [...frame.childNodes] : [] };
  }

  override componentDidUpdate(before: FoldProps, _: unknown, was: Before | null): void {
    const frame = this.#frame.current;
    if (before.open === this.props.open || !frame) return;
    this.#settle();
    if (was) {
      if (!this.props.open) this.#keep(frame, was.inside);
      const size = this.props.open ? this.#sizeOf(frame) : 0;
      this.#moving = resize(frame, this.props.along ?? "height", [was.size, size]);
      // Before whoever waits for it to stand still (`settling`); not where it is broken off.
      this.#moving?.finished.then(this.#settle, () => {});
      if (!this.#moving) this.#settle();
    }
    if (this.props.open && this.props.comesIntoView) this.#comeIntoView();
  }

  override componentWillUnmount(): void {
    this.#settle();
  }

  #sizeOf(frame: HTMLElement): number {
    const { height, width } = frame.getBoundingClientRect();
    return this.props.along === "width" ? width : height;
  }

  /** React is done with these elements, and they still look as they did. */
  #keep(frame: HTMLElement, inside: ChildNode[]) {
    this.#left = inside;
    frame.inert = true;
    frame.ariaHidden = "true";
    for (const each of inside) {
      if (!(each instanceof HTMLElement)) continue;
      for (const one of [each, ...each.querySelectorAll<HTMLElement>("*")]) unmark(one);
    }
    frame.append(...inside);
  }

  #settle = () => {
    this.#moving?.cancel();
    this.#moving = null;
    for (const each of this.#left) each.remove();
    this.#left = [];
    const frame = this.#frame.current;
    if (!frame) return;
    frame.inert = false;
    frame.ariaHidden = null;
  };

  #comeIntoView() {
    this.#frame.current?.scrollIntoView({ block: "nearest" });
    if (this.#moving) requestAnimationFrame(() => this.#comeIntoView());
  }

  override render(): React.ReactNode {
    const { open, className, children } = this.props;
    return (
      <div
        ref={this.#frame}
        data-slot="fold"
        // Shut, it is no part of a line with gaps.
        className={cn("empty:hidden", className)}
      >
        {open && children}
      </div>
    );
  }
}

export { Fold };
