// Loom's own tools, which it hands to the agent of each Session: what they are
// called and what they take. An agent reads the descriptions here to know how to
// call one; a window reads a call's input to say in the chat what Claude did.
// What a tool does is the server's (apps/server/src/tools).

import { z } from "zod";

/** Loom's MCP server, as an agent knows it. */
export const loomServerName = "loom";

const words = z
  .string()
  .max(500)
  .describe("Words to look for, in any order. All of them have to be in the Page.");
const pageAddress = (what: string) =>
  z.string().max(500).describe(`${what}, by its address, such as /pages/<id>.`);
const whole = z.int().max(1_000_000);

export const loomToolInputs = {
  find: z.object({
    words: words.optional(),
    in: pageAddress("Only what is inside this Page").optional(),
    after: whole
      .nonnegative()
      .optional()
      .describe("How many of the Pages to pass over, when an earlier answer said there are more."),
  }),
  read: z.object({
    page: pageAddress("The Page to read"),
    part: whole.positive().optional().describe("Which part of a long Page. The first by default."),
  }),
};

export type LoomToolName = keyof typeof loomToolInputs;
export type LoomToolInput<Name extends LoomToolName> = z.infer<(typeof loomToolInputs)[Name]>;

/** The full name an agent calls one of Loom's tools by. */
export const loomToolId = (name: LoomToolName): string => `mcp__${loomServerName}__${name}`;

const byId = new Map(
  (Object.keys(loomToolInputs) as LoomToolName[]).map((name) => [loomToolId(name), name]),
);

/** Which of Loom's tools goes by this name; undefined for any other tool. */
export const loomToolOf = (id: string): LoomToolName | undefined => byId.get(id);

/** A Page a tool of Loom's found or read, by the title it had then. */
export const toolPage = z.object({ id: z.uuid(), title: z.string() });
export type ToolPage = z.infer<typeof toolPage>;

const address = /^(?:\S*\/)?pages\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:[/?#]\S*)?$/i;

/** Where a Page opens, for whoever writes a link to it. */
export const pageAddressOf = (id: string): string => `/pages/${id}`;

/** The id of the Page an address leads to, or that is an id already; null for anything else. */
export function pageIdFrom(text: string): string | null {
  const given = text.trim();
  if (z.uuid().safeParse(given).success) return given.toLowerCase();
  return address.exec(given)?.[1]?.toLowerCase() ?? null;
}
