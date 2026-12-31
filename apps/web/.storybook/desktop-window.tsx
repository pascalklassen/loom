import { Minus, Square, X } from "lucide-react";
import type { ComponentType } from "react";
import { expect, fn, mocked, waitFor } from "storybook/test";
import { host, type TitleBarLook } from "../src/host.ts";
import { hexOf } from "../src/shell/title-bar.ts";

/** How wide Windows' own three buttons are. */
export const windowButtons = 138;

const names = {
  room: "--window-buttons",
  color: "--windows-color",
  symbolColor: "--windows-symbol-color",
  height: "--windows-height",
};

/** The page as the desktop window on Windows hosts it, its buttons' room too; returns what undoes it. */
export function asTheDesktopWindow(): () => void {
  const { style } = document.documentElement;
  style.setProperty(names.room, `${windowButtons}px`);
  const browser = host.titleBar;
  host.titleBar = {
    showAppMenu: fn(async () => {}).mockName("showAppMenu"),
    setLook: fn(async ({ color, symbolColor, height }: TitleBarLook) => {
      style.setProperty(names.color, color);
      style.setProperty(names.symbolColor, symbolColor);
      style.setProperty(names.height, `${height}px`);
    }).mockName("setLook"),
  };
  return () => {
    for (const name of Object.values(names)) style.removeProperty(name);
    host.titleBar = browser;
  };
}

/** Stands in for the buttons Windows draws over the title bar's right end, and over all else there. */
function WindowsButtons() {
  return (
    <div
      aria-hidden
      style={{
        width: windowButtons,
        height: `var(${names.height})`,
        background: `var(${names.color})`,
        color: `var(${names.symbolColor})`,
      }}
      className="pointer-events-none fixed top-0 right-0 z-60 flex items-center justify-around"
    >
      <Minus className="size-4" />
      <Square className="size-3.5" />
      <X className="size-4" />
    </div>
  );
}

export const withWindowsButtons = [
  (Story: ComponentType) => (
    <>
      <Story />
      <WindowsButtons />
    </>
  ),
];

const lastLook = () => mocked(host.titleBar!.setLook).mock.lastCall![0];
const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** Waits until the window's buttons have the title bar's own colours with this much black over them. */
export async function areDimmedBy(black: number): Promise<void> {
  const { backgroundColor, color: ink } = getComputedStyle(
    document.querySelector("[data-title-bar]")!,
  );
  const own = [backgroundColor, ink].map((each) => hexOf(each)!);
  await waitFor(async () => {
    const { color, symbolColor } = lastLook();
    const seen = [color, symbolColor].flatMap(channels);
    for (const [index, channel] of own.flatMap(channels).entries()) {
      // A canvas rounds the black's share to one of 255 steps, and then the colour.
      await expect(Math.abs(seen[index]! - channel * (1 - black))).toBeLessThan(2);
    }
  });
}
