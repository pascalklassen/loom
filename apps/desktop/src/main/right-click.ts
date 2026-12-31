// The right-click menu of a window's text (its items: text-menu.ts), and the languages
// its words are checked in. Electron underlines wrong words, and leaves the menu to the app.

import { Menu, type BrowserWindow, type Session } from "electron";
import { textMenu } from "./text-menu.ts";

/**
 * Both that Loom speaks, whichever is chosen: a word is wrong when neither has it, so
 * German and English can stand in one Page. By itself Electron checks the system's language alone.
 */
const languages = ["de", "en-US"];

/** Electron fetches each language's words once, from Chromium's server, and keeps them in the profile. */
export function checkSpelling(session: Session): void {
  session.setSpellCheckerLanguages(languages);
}

/** A page that has a menu of its own for a place, as Code does, keeps it: Electron isn't asked then. */
export function offerTextMenu(window: BrowserWindow): void {
  const { webContents } = window;
  webContents.on("context-menu", (_event, at) => {
    const items = textMenu(at, {
      replaceMisspelling: (word) => webContents.replaceMisspelling(word),
      addToDictionary: (word) => webContents.session.addWordToSpellCheckerDictionary(word),
      cut: () => webContents.cut(),
      copy: () => webContents.copy(),
      paste: () => webContents.paste(),
      pasteAndMatchStyle: () => webContents.pasteAndMatchStyle(),
      selectAll: () => webContents.selectAll(),
    });
    if (items.length === 0) return;
    // Opened by a key, it belongs at the caret; by the mouse, Electron puts it at the pointer.
    const place = at.menuSourceType === "keyboard" ? { x: at.x, y: at.y } : {};
    Menu.buildFromTemplate(items).popup({ window, ...place });
  });
}
