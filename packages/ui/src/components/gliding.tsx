// A list whose things glide to their new places when one of them comes or goes, or when
// their order changes, and in which the new ones fade in. What is dragged glides by itself
// (`useDragging` in apps/web/src/dragging).

import * as React from "react";
import { Slot } from "radix-ui";
import { appear, glide, isStill, settled } from "@loom/ui/lib/motion";

interface GlidingProps {
  /** Says that something comes, goes or moves: the ids of what shows, or what is folded. */
  when: string;
  /** What glides, in the order of the page: the list's children, or the rows of a table. */
  of: () => Iterable<Element> | undefined;
  children?: React.ReactNode;
}

const isInSight = ({ top, bottom }: DOMRect) => bottom > 0 && top < innerHeight;

class Gliding extends React.Component<GlidingProps> {
  #placesOf(): Map<Element, DOMRect> {
    return new Map(
      [...(this.props.of() ?? [])].map((each) => [each, each.getBoundingClientRect()]),
    );
  }

  override getSnapshotBeforeUpdate(before: GlidingProps): Map<Element, DOMRect> | null {
    return before.when === this.props.when || isStill() ? null : this.#placesOf();
  }

  override componentDidUpdate(
    _: GlidingProps,
    __: unknown,
    were: Map<Element, DOMRect> | null,
  ): void {
    // The first ones there are didn't come while the person was looking.
    if (!were || were.size === 0) return;
    for (const each of were.keys()) settled(each);
    for (const [each, is] of this.#placesOf()) {
      const was = were.get(each);
      if (was) {
        if (isInSight(was) || isInSight(is)) {
          glide(each, { x: was.left - is.left, y: was.top - is.top });
        }
      } else if (isInSight(is)) appear(each);
    }
  }

  override render(): React.ReactNode {
    return this.props.children;
  }
}

/** Around a list, whose items glide by their keys. */
function GlidingItems({
  children,
}: {
  children: React.ReactElement<{ children?: React.ReactNode }, "ul">;
}) {
  const list = React.useRef<HTMLElement>(null);
  const keys = React.Children.toArray(children.props.children).map((each) =>
    React.isValidElement(each) ? each.key : "",
  );
  return (
    <Gliding when={keys.join(" ")} of={() => list.current?.children}>
      <Slot.Root ref={list}>{children}</Slot.Root>
    </Gliding>
  );
}

export { Gliding, GlidingItems };
