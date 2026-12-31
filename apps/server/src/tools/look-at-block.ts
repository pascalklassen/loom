// Claude's Read of a Custom block with `look`: not its code, but what that draws.

import { pageAddressOf, pageTitle, type BlockView, type Page } from "@loom/contract";
import { ToolRefusal, type ToolAnswer } from "../agents/agent-tool.ts";
import type { DrawBlock } from "../blocks/drawing.ts";
import { asContent } from "./content.ts";

const viewInWords: Record<BlockView, string> = {
  light: "in light, 900 pixels wide",
  dark: "in dark, 900 pixels wide",
  narrow: "as narrow as on a phone, 390 pixels wide",
};

export async function lookAtBlock(
  page: Page,
  drawBlock: DrawBlock | undefined,
): Promise<ToolAnswer> {
  if (!page.block) throw new ToolRefusal("`look` is for a Custom block, and that Page is none.");
  if (!drawBlock) {
    throw new ToolRefusal(
      "Pictures of a Custom block can only be taken where Loom runs as the desktop app, and never on a copy. Tell the person that you haven't seen it.",
    );
  }
  const drawn = await drawBlock(page.id);
  if (!drawn) {
    throw new ToolRefusal(
      "It gave no picture in time. Its code may go on without end; look for a loop that never stops.",
    );
  }
  const { pictures, troubles } = drawn;
  const shown =
    pictures.length === 0
      ? "It draws nothing."
      : `What it draws: ${pictures.map(({ view }) => viewInWords[view]).join("; ")}.`;
  const failed =
    troubles.length === 0
      ? "Nothing failed in its code."
      : `This failed in its code:\n${asContent(troubles.map((each) => `- ${each}`).join("\n"))}`;
  return {
    text: `The Custom block ${pageAddressOf(page.id)}. ${shown}\n${failed}`,
    images: pictures.map(({ data }) => ({ mediaType: "image/png", data })),
    pages: [{ id: page.id, title: pageTitle(page) }],
  };
}
