// Loom's look for a document that has none of its styles: the Theme's tokens and fonts in one
// stylesheet. A custom block's frame may load nothing, so the fonts are in it as data.

import interFile from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";
import monoFile from "@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url";
import literataFile from "@fontsource-variable/literata/files/literata-latin-wght-normal.woff2?url";
import type { PageLook } from "./page-look.ts";
import type { Side, Theme } from "./theme.ts";

const fontFiles: Readonly<Record<string, string>> = {
  "Inter Variable": interFile,
  "JetBrains Mono Variable": monoFile,
  "Literata Variable": literataFile,
};

/** The Theme's tokens on one of its sides, as a rule for `:root`. */
export function bareTokens(theme: Theme, side: Side, look?: PageLook): string {
  const own = look?.style;
  const values = Object.entries(theme[side].tokens).map(
    ([name, value]) => `--${name}:${own?.[`--${name}`] ?? value};`,
  );
  return `:root{color-scheme:${own?.["--page-scheme"] ?? side};${values.join("")}}`;
}

/** The fonts Loom brings that the Theme uses. One that can't be fetched is left out. */
export async function bareFonts(theme: Theme): Promise<string> {
  const used = Object.values(theme.light.tokens).join();
  const faces = Object.keys(fontFiles)
    .filter((name) => used.includes(name))
    .map(async (name) => {
      const data = await asData(fontFiles[name]!).catch(() => null);
      return data === null
        ? ""
        : `@font-face{font-family:"${name}";font-weight:100 900;src:url(${data}) format("woff2");}`;
    });
  return (await Promise.all(faces)).join("");
}

const fetched = new Map<string, Promise<string>>();

/** What is at an address of Loom's own, as a data: address. */
function asData(address: string): Promise<string> {
  let data = fetched.get(address);
  if (!data) {
    data = readAsData(address);
    fetched.set(address, data);
    data.catch(() => fetched.delete(address));
  }
  return data;
}

async function readAsData(address: string): Promise<string> {
  const response = await fetch(address);
  if (!response.ok) throw new Error(`No font at ${address}`);
  const file = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result as string));
    reader.addEventListener("error", () => reject(reader.error!));
    reader.readAsDataURL(file);
  });
}
