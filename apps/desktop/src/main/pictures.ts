// Pictures of a Custom block, or of any other Page, for the agent that wrote it to look at: the
// web app's pages for that (apps/web/src/blocks/block-picture.tsx and
// apps/web/src/pages/picture-main.tsx) in windows that are never shown. They draw with what the
// person sees it drawn with, a block in the same locked frame.

import type { Drawn, DrawnView, ServerToHost } from "@loom/contract";
import { BrowserWindow } from "electron";
import { keepInLoom } from "./loom-page.ts";

export type ToDraw = Extract<ServerToHost, { type: "draw" }>["what"];

const views: readonly { view: DrawnView; side: "light" | "dark" }[] = [
  { view: "light", side: "light" },
  { view: "dark", side: "dark" },
  { view: "narrow", side: "light" },
];
const narrow = 390;

/**
 * How large a picture is, in pixels: as wide as that, and not taller, which is as large as a
 * model sees without it being made smaller. Of a taller block it is the start, of a taller Page
 * a part.
 */
const sizes = { block: { width: 900, tallest: 2000 }, page: { width: 1200, tallest: 1560 } };
/** The pages themselves give up after eight seconds. */
const longestMs = 15_000;

/** What a page of the web app says once it is drawn. */
interface Says {
  /** Of what there is to take a picture of; 0 for nothing. */
  height: number;
  troubles?: string[];
  parts?: number;
}

export async function picturesOf(
  asked: { pageId: string; what: ToDraw },
  origin: () => string,
): Promise<Drawn> {
  const drawn = await Promise.all(views.map((each) => pictureOf(asked, each, origin)));
  return {
    pictures: drawn.flatMap(({ picture }) => (picture ? [picture] : [])),
    troubles: [...new Set(drawn.flatMap(({ troubles }) => troubles))],
    parts: Math.max(...drawn.map(({ parts }) => parts)),
  };
}

async function pictureOf(
  { pageId, what }: { pageId: string; what: ToDraw },
  { view, side }: (typeof views)[number],
  origin: () => string,
) {
  const { tallest, ...wide } = sizes[what.kind];
  const width = view === "narrow" ? narrow : wide.width;
  const window = new BrowserWindow({
    show: false,
    useContentSize: true,
    enableLargerThanScreen: true,
    width,
    height: 600,
    // Drawn into memory, so that it paints without ever being on a screen.
    webPreferences: { contextIsolation: true, sandbox: true, offscreen: true },
  });
  const tooLate = setTimeout(() => window.destroy(), longestMs);
  try {
    // What is only looked at opens nothing.
    keepInLoom(window, origin, () => {});
    const page = window.webContents;
    await window.loadURL(`${origin()}/${what.kind}-picture.html?page=${pageId}&side=${side}`);
    const draw =
      what.kind === "block"
        ? `drawBlock(${what.rows})`
        : `drawPage(${JSON.stringify({ mayDraw: what.mayDraw, part: what.part, tallest })})`;
    const { height, troubles = [], parts = 1 } = (await page.executeJavaScript(draw)) as Says;
    if (height === 0) return { picture: null, troubles, parts };
    window.setContentSize(width, Math.min(Math.ceil(height), tallest));
    await page.executeJavaScript(
      "new Promise((painted) => requestAnimationFrame(() => setTimeout(painted, 250)))",
    );
    const image = await page.capturePage();
    const plain = image.getSize().width > width ? image.resize({ width }) : image;
    return { picture: { view, data: plain.toPNG().toString("base64") }, troubles, parts };
  } finally {
    clearTimeout(tooLate);
    if (!window.isDestroyed()) window.destroy();
  }
}
