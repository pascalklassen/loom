// What makes something fade as it goes: it stands in it and draws nothing. The thing itself is
// gone at once, with its focus and its listeners; what fades is a copy (`leave` in
// lib/motion.ts). The kit's menus, dialogs and panels have it already.

import * as React from "react";
import { leave } from "@loom/ui/lib/motion";

/**
 * Whether what it stands in is open, where the one who opened it says so. A dialog that
 * is closed by taking away what it is about is copied before that is gone from it.
 */
const OpenContext = React.createContext<boolean | undefined>(undefined);

interface LeavingProps {
  /** What fades. */
  of: React.RefObject<HTMLElement | null>;
  /** Where it goes meanwhile, as `{ transform: "scale(0.95)" }`. */
  to?: Keyframe;
}

class Leaving extends React.Component<LeavingProps> {
  static override contextType = OpenContext;
  declare context: boolean | undefined;
  #isThere = true;
  #element: HTMLElement | null = null;

  override componentDidMount(): void {
    // What it stands in is known once all of it is, and no longer as it goes.
    queueMicrotask(() => (this.#element = this.props.of.current));
  }

  // The last moment at which the page is as the person sees it.
  override getSnapshotBeforeUpdate(): null {
    const isOpen = this.context !== false;
    if (this.#isThere && !isOpen) this.#leave();
    this.#isThere = isOpen;
    return null;
  }

  // React asks for it beside the one above.
  override componentDidUpdate(): void {}

  override componentWillUnmount(): void {
    if (this.#isThere) this.#leave();
  }

  #leave(): void {
    const { to } = this.props;
    if (this.#element) leave(this.#element, to ? { to } : {});
  }

  override render(): React.ReactNode {
    return null;
  }
}

export { Leaving, OpenContext };
