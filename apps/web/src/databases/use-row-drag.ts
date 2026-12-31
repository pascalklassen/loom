// A row that is dragged to where it gets another value: into a column of a board, or onto
// a day of a calendar. What it is dropped on says where that would be
// (dragging/use-dragging.ts).

import { use } from "react";
import { useDragging, type Dragging } from "../dragging/use-dragging.ts";
import { OnlyToRead } from "./only-to-read.ts";

export interface RowDrag<Aim> extends Pick<
  Dragging<Aim>,
  "isDragged" | "aim" | "target" | "place" | "glides"
> {
  /** For a row, which is dragged as a whole and glides when it goes elsewhere. */
  source: (id: string) => ReturnType<Dragging<Aim>["source"]> & ReturnType<Dragging<Aim>["place"]>;
}

export function useRowDrag<Aim>(drop: (id: string, aim: Aim) => void): RowDrag<Aim> {
  const { source, ...dragging } = useDragging({ drop, withheld: use(OnlyToRead) });
  return { ...dragging, source: (id) => ({ ...source(id), ...dragging.place(id) }) };
}
