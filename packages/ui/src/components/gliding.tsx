// A list whose things glide to their new places when one of them comes or goes, or when
// their order changes. Lines that come or go have the ones under them make way or close up, as
// in a `Fold`; what stands otherwise, or changes places with another, fades. What is dragged
// glides by itself (`useDragging` in apps/web/src/dragging).

import * as React from "react";
import { Slot } from "radix-ui";
import {
  appear,
  Copies,
  glide,
  isStill,
  resize,
  settled,
  unroll,
  type Part,
} from "@loom/ui/lib/motion";

interface GlidingProps {
  /** What shows, by its ids: it moves when they change. */
  when: readonly string[];
  /** What glides, in the order of the page: the list's children, or the rows of a table. */
  of: () => Iterable<HTMLElement> | undefined;
  /** What they stand in, which grows and shrinks with them, and with it what is below. */
  room: () => HTMLElement | null;
  children?: React.ReactNode;
}

type Places = Map<HTMLElement, DOMRect>;

interface Before {
  places: Places;
  room: DOMRect;
  /** Only where something goes. */
  copies: Copies | null;
}

const isInSight = ({ top, bottom }: DOMRect) => bottom > 0 && top < innerHeight;

/** What was dragged to another list glides there: nothing of it stays behind. */
const isElsewhere = (gone: HTMLElement) => {
  const place = (
    gone.dataset["place"] === undefined ? gone.querySelector("[data-place]") : gone
  )?.getAttribute("data-place");
  return !!place && document.querySelector(`[data-place="${CSS.escape(place)}"]`) !== null;
};

/** Whether each stands under the one before it. */
const areLines = (places: Places) => {
  const boxes = [...places.values()];
  return boxes.every((box, index) => index === 0 || box.top >= boxes[index - 1]!.bottom - 1);
};

/**
 * Those of the lines that are only here, each with its part of the stretch it is in. A
 * stretch goes with the line over it, which is in the other places too.
 */
function partsOf(here: Places, there: Places): Map<HTMLElement, Part> {
  const parts = new Map<HTMLElement, Part>();
  let by = { x: 0, y: 0 };
  let stretch: [HTMLElement, DOMRect][] = [];
  const end = () => {
    if (stretch.length === 0) return;
    const { top } = stretch[0]![1];
    const height = stretch.at(-1)![1].bottom - top || 1;
    for (const [line, box] of stretch) {
      const [from, to] = [(box.top - top) / height, (box.bottom - top) / height];
      parts.set(line, { from: Math.max(from, 0), to: Math.min(to, 1), by });
    }
    stretch = [];
  };
  for (const [line, box] of here) {
    const other = there.get(line);
    if (!other) {
      stretch.push([line, box]);
      continue;
    }
    end();
    by = { x: 0, y: other.top - box.top };
  }
  end();
  return parts;
}

class Gliding extends React.Component<GlidingProps> {
  #copies: Copies | null = null;

  #placesNow(): Places {
    return new Map(
      [...(this.props.of() ?? [])].map((each) => [each, each.getBoundingClientRect()]),
    );
  }

  override getSnapshotBeforeUpdate({ when: before }: GlidingProps): Before | null {
    const now = this.props.when;
    if (before.join(" ") === now.join(" ") || isStill()) return null;
    const room = this.props.room();
    if (!room) return null;
    const places = this.#placesNow();
    const staying = new Set(now);
    const goes = before.some((id) => !staying.has(id));
    return {
      places,
      room: room.getBoundingClientRect(),
      copies: goes ? new Copies(places.keys(), room) : null,
    };
  }

  override componentDidUpdate(_: GlidingProps, __: unknown, before: Before | null): void {
    const room = this.props.room();
    // The first ones there are didn't come while the person was looking.
    if (!before || !room || before.places.size === 0) return;
    this.#copies?.drop();
    this.#copies = before.copies;
    settled(room);
    for (const each of this.props.of() ?? []) settled(each);
    resize(room, "height", [before.room.height, room.getBoundingClientRect().height]);
    // What came over the list has moved all of it, copies too: here things only move within it.
    const { left, top } = room.getBoundingClientRect();
    const aside = { x: left - before.room.left, y: top - before.room.top };
    const were = new Map(
      [...before.places].map(([each, { x, y, width, height }]) => [
        each,
        new DOMRect(x + aside.x, y + aside.y, width, height),
      ]),
    );
    const places = this.#placesNow();
    const gone = [...were.keys()].filter((each) => !places.has(each));
    const come = [...places.keys()].filter((each) => !were.has(each));

    const goAsLines = come.length === 0 && areLines(were);
    const goneParts = goAsLines ? partsOf(were, places) : null;
    before.copies?.show(
      new Map(
        gone
          .filter((each) => !isElsewhere(each))
          .map((each) => [each, goneParts?.get(each) ?? null]),
      ),
      aside,
    );

    const comeAsLines = gone.length === 0 && areLines(places);
    const comeParts = comeAsLines ? partsOf(places, were) : null;
    for (const [each, is] of places) {
      const was = were.get(each);
      if (was) {
        if (isInSight(was) || isInSight(is)) {
          glide(each, { x: was.left - is.left, y: was.top - is.top });
        }
      } else if (isInSight(is)) {
        const part = comeParts?.get(each);
        if (part) unroll(each, part);
        else appear(each);
      }
    }
  }

  override componentWillUnmount(): void {
    this.#copies?.drop();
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
    React.isValidElement(each) ? (each.key ?? "") : "",
  );
  const itemsOf = () => list.current?.children as HTMLCollectionOf<HTMLElement> | undefined;
  return (
    <Gliding when={keys} of={itemsOf} room={() => list.current}>
      <Slot.Root ref={list}>{children}</Slot.Root>
    </Gliding>
  );
}

export { Gliding, GlidingItems };
