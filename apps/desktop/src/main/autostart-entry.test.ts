import { expect, test } from "vitest";
import { autostartEntry, entryIsOn } from "./autostart-entry.ts";

test("the entry starts the command with its arguments, and goes quiet once Loom is removed", () => {
  const entry = autostartEntry(["/opt/Loom/loom", "--in-tray"]);
  expect(entry.split("\n")).toEqual([
    "[Desktop Entry]",
    "Type=Application",
    "Name=Loom",
    'Exec="/opt/Loom/loom" "--in-tray"',
    "TryExec=/opt/Loom/loom",
    "Terminal=false",
    "",
  ]);
});

// Desktop Entry Specification, "The Exec key": quoted arguments escape ", `, $
// and \ with a backslash, which the string itself doubles; % is written %%.
test.each([
  ["/home/a b/loom", '"/home/a b/loom"'],
  ["/tmp/100%/loom", '"/tmp/100%%/loom"'],
  ["/tmp/$x/loom", String.raw`"/tmp/\\$x/loom"`],
  ['/tmp/"x"/loom', String.raw`"/tmp/\\"x\\"/loom"`],
  [String.raw`/tmp/a\b`, String.raw`"/tmp/a\\\\b"`],
])("a path such as %s is quoted", (path, quoted) => {
  expect(autostartEntry([path])).toContain(`\nExec=${quoted}\n`);
});

test("an entry the desktop's own settings turned off is off", () => {
  const entry = autostartEntry(["/opt/Loom/loom"]);
  expect(entryIsOn(entry)).toBe(true);
  expect(entryIsOn(`${entry}Hidden=true\n`)).toBe(false);
  expect(entryIsOn(`${entry}X-GNOME-Autostart-enabled=false\n`)).toBe(false);
});
