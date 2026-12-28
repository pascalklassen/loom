// The file that starts Loom at sign-in on Linux: a desktop entry in the
// person's autostart folder (freedesktop.org's Autostart and Desktop Entry
// specifications). Pure, so the quoting is testable without Electron.

/** The entry that runs `command`: a program and its arguments. */
export function autostartEntry(command: readonly [string, ...string[]]): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Loom",
    `Exec=${command.map(quoted).join(" ")}`,
    // With the program gone, as after Loom was removed, the entry is ignored.
    `TryExec=${escaped(command[0])}`,
    "Terminal=false",
    "",
  ].join("\n");
}

/** Whether an entry starts anything: desktops turn one off by a line in it. */
export function entryIsOn(entry: string): boolean {
  return !/^(?:Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/m.test(entry);
}

/** An argument of the Exec key, whose own quoting lies under the string's escapes. */
function quoted(argument: string): string {
  return `"${escaped(argument.replace(/["`$\\]/g, String.raw`\$&`)).replaceAll("%", "%%")}"`;
}

/** A string value: its backslashes are doubled. */
function escaped(value: string): string {
  return value.replaceAll("\\", "\\\\");
}
