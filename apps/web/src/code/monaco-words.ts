// The words of Monaco's own menus and dialogs. It takes them from a global while it loads
// and has English ones of its own, so the German ones are put there first, and taken away
// again when Loom speaks English. Another language counts from the next load of the page.

// oxlint-disable-next-line import/no-unassigned-import
import "monaco-editor/nls/lang/de.js";
import { spoken } from "@loom/language";

if (spoken() !== "de-DE") {
  Reflect.deleteProperty(globalThis, "_VSCODE_NLS_MESSAGES");
  Reflect.deleteProperty(globalThis, "_VSCODE_NLS_LANGUAGE");
}
