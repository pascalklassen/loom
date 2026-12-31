// Pictures of a Custom block, for the agent that wrote it to look at: the web app's page for
// that (apps/web/src/blocks/block-picture.tsx) in windows that are never shown, in the same
// locked frame the person sees it in.

import type { BlockView, DrawnBlock } from "@loom/contract";
import { BrowserWindow } from "electron";
import { keepInLoom } from "./loom-page.ts";

const views: readonly { view: BlockView; side: "light" | "dark"; width: number }[] = [
  { view: "light", side: "light", width: 900 },
  { view: "dark", side: "dark", width: 900 },
  { view: "narrow", side: "light", width: 390 },
];

/** Of a taller one, the start: in pixels. */
const tallest = 2000;
/** The page itself gives up on a block after eight seconds. */
const longestMs = 15_000;

/** What is drawn: a block, and the rows it is given as JSON, or null. */
interface Asked {
  pageId: string;
  rows: string | null;
}

export async function pictureBlock(asked: Asked, origin: () => string): Promise<DrawnBlock> {
  const drawn = await Promise.all(views.map((each) => pictureOf(asked, each, origin)));
  return {
    pictures: drawn.flatMap(({ picture }) => (picture ? [picture] : [])),
    troubles: [...new Set(drawn.flatMap(({ troubles }) => troubles))],
  };
}

async function pictureOf(
  { pageId, rows }: Asked,
  { view, side, width }: (typeof views)[number],
  origin: () => string,
) {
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
    // A block that is only looked at opens nothing.
    keepInLoom(window, origin, () => {});
    const page = window.webContents;
    await window.loadURL(`${origin()}/block-picture.html?page=${pageId}&side=${side}`);
    const { height, troubles } = (await page.executeJavaScript(`drawBlock(${rows})`)) as {
      height: number;
      troubles: string[];
    };
    if (height === 0) return { picture: null, troubles };
    // With the room around it.
    window.setContentSize(width, Math.min(Math.ceil(height) + 32, tallest));
    await page.executeJavaScript(
      "new Promise((painted) => requestAnimationFrame(() => setTimeout(painted, 250)))",
    );
    const image = await page.capturePage();
    const plain = image.getSize().width > width ? image.resize({ width }) : image;
    return { picture: { view, data: plain.toPNG().toString("base64") }, troubles };
  } finally {
    clearTimeout(tooLate);
    if (!window.isDestroyed()) window.destroy();
  }
}
