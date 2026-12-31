import { speaking } from "@loom/language";
import { expect, test, vi } from "vitest";
import { fileMenu, trayMenu } from "./menus.ts";

const actions = {
  showWindow: vi.fn<() => void>(),
  newWindow: vi.fn<() => void>(),
  openInBrowser: vi.fn<() => void>(),
  restartToUpdate: vi.fn<() => void>(),
};
const labels = (items: { label?: string; type?: string }[]) =>
  items.map((item) => item.label ?? item.type);

test("the tray's menu opens Loom and quits it; so does the File menu quit it", () => {
  const tray = trayMenu(actions, null);
  expect(labels(tray)).toEqual(["Open Loom", "Open in Browser", "separator", "Quit"]);
  expect(tray.at(-1)).toMatchObject({ role: "quit" });
  const file = fileMenu(actions, null);
  expect(labels(file)).toEqual(["New Window", "Open in Browser", "separator", "Quit"]);
  expect(file.at(-1)).toMatchObject({ role: "quit" });
});

test("both offer an update that is ready", () => {
  expect(labels(trayMenu(actions, "1.2.3"))).toContain("Restart to Update to 1.2.3");
  expect(labels(fileMenu(actions, "1.2.3"))).toContain("Restart to Update to 1.2.3");
});

test("the menus speak the language that is spoken as they are made", () => {
  const [tray, file] = speaking("de-DE", () => [
    trayMenu(actions, "1.2.3"),
    fileMenu(actions, null),
  ]);
  expect(labels(tray!)).toEqual([
    "Loom öffnen",
    "Im Browser öffnen",
    "Neu starten und auf 1.2.3 aktualisieren",
    "separator",
    "Beenden",
  ]);
  expect(labels(file!)).toEqual(["Neues Fenster", "Im Browser öffnen", "separator", "Beenden"]);
});
