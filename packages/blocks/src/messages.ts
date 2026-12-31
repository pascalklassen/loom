// What Loom and a custom block say to each other, over a port that Loom hands the frame as
// it starts. A block is code an agent wrote, so all that comes from it is read as if a
// stranger had sent it.

import { z } from "zod";
import type { BlockRows } from "./rows.ts";

/** How Loom looks right now, for the block to draw itself alike. */
export interface BlockLook {
  /** A stylesheet that sets the Theme's tokens on `:root`. */
  css: string;
  side: "light" | "dark";
}

export type ToBlock =
  /** The first message, and the only one that isn't sent over the port: it brings that. */
  | { type: "start"; code: string; look: BlockLook; language: string }
  | { type: "look"; look: BlockLook }
  /** What the View it draws shows now: once it started, and again whenever that changes. */
  | { type: "rows"; rows: BlockRows };

const maxTrouble = 2000;

/** Values by the names of the Properties, as `BlockRow` has them; null empties one. */
const values = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()]),
);
export type BlockValues = z.infer<typeof values>;
/** As many as Loom changes in one act. */
const rowsAtOnce = 1000;

export const fromBlock = z.discriminatedUnion("type", [
  /** How tall what it draws is, in pixels. */
  z.object({ type: z.literal("height"), height: z.number().nonnegative() }),
  /**
   * The person pressed one of Loom's keys while in the block: Esc, Search, Find, or Undo and
   * Redo. These alone, as a block could say it of any.
   */
  z.object({
    type: z.literal("key"),
    key: z.enum(["Escape", "f", "k", "z"]),
    ctrlKey: z.boolean(),
    metaKey: z.boolean(),
    shiftKey: z.boolean(),
  }),
  /** Its code asks for rows: a block that never does draws what is in it alone. */
  z.object({ type: z.literal("wants-rows") }),
  /** The person pressed something that leads to a row's page. */
  z.object({ type: z.literal("open"), id: z.uuid() }),
  /** The person did something that gives rows other values, all of it one act. */
  z.object({
    type: z.literal("set"),
    rows: z
      .array(z.object({ id: z.uuid(), values }))
      .min(1)
      .max(rowsAtOnce),
  }),
  /** The same for a new row. */
  z.object({ type: z.literal("add"), title: z.string(), values }),
  /** Something in its code failed, or was refused by the lock. */
  z.object({
    type: z.literal("trouble"),
    words: z.string().transform((words) => words.slice(0, maxTrouble)),
    /** Where in its code, counted from 1; absent when nobody can tell. */
    line: z.int().positive().optional(),
  }),
]);
export type FromBlock = z.infer<typeof fromBlock>;
/** What a block wants changed. */
export type BlockChange = Extract<FromBlock, { type: "set" | "add" }>;
