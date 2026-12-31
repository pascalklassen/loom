// What the page's host offers beyond a browser tab. The desktop preload sets
// `window.loomHost`; in a browser it is missing and every capability is absent.

import type { QuickNoteShortcut } from "@loom/contract";

export type Capability = "folderPicker" | "systemPresence" | "filePaths" | "titleBar";

interface SystemPresence {
  idleMs: number | null;
  locked: boolean;
}

/** The window's own buttons, over the top bar's right end. */
export interface TitleBarLook {
  /** `#rrggbb` */
  color: string;
  /** `#rrggbb` */
  symbolColor: string;
  /** In CSS pixels. */
  height: number;
}

interface LoomHost {
  capabilities(): readonly string[];
  pickFolder?(): Promise<string | null>;
  pathForFile?(file: File): string;
  showAppMenu?(at: { x: number; y: number }): Promise<void>;
  setTitleBar?(look: TitleBarLook): Promise<void>;
  startsAtSignIn?(): Promise<boolean | null>;
  setStartsAtSignIn?(on: boolean): Promise<boolean>;
  quickNoteShortcut?(): Promise<QuickNoteShortcut>;
  setQuickNoteShortcut?(chord: string): Promise<QuickNoteShortcut>;
  quickNotePainted?(background: string): Promise<void>;
  closeQuickNote?(): Promise<void>;
  onOpen?(listener: (path: string) => void): void;
  onOpenTab?(listener: (path: string, behind: boolean) => void): void;
  print?(): Promise<void>;
  savePdf?(name: string): Promise<string | null>;
  openPdf?(): Promise<void>;
  systemPresence?(): Promise<SystemPresence>;
  onSystemPresenceChange?(listener: (presence: SystemPresence) => void): () => void;
}

const loomHost = (globalThis as { loomHost?: LoomHost }).loomHost;

export const host = {
  /** Which kind of client this page is, as a Waiting point's answer names it. */
  kind: loomHost ? ("desktop" as const) : ("browser" as const),
  has(capability: Capability): boolean {
    return loomHost?.capabilities().includes(capability) ?? false;
  },
  /**
   * Input anywhere on the computer and the lock (the desktop window), for
   * presence; undefined in a browser.
   */
  system: loomHost?.systemPresence
    ? {
        read: () => loomHost.systemPresence!(),
        onChange: (listener: () => void) => loomHost.onSystemPresenceChange?.(listener) ?? noop,
      }
    : undefined,
  /**
   * The top bar is the window's title bar (the desktop window on Windows): it
   * opens the application menu, and paints the window's buttons in its
   * colours. Undefined elsewhere, where the window has a title bar of its own.
   */
  titleBar:
    loomHost?.capabilities().includes("titleBar") && loomHost.showAppMenu && loomHost.setTitleBar
      ? {
          /** Opens the application menu with its top left corner at `at`, in CSS pixels. */
          showAppMenu: (at: { x: number; y: number }) => loomHost.showAppMenu!(at),
          setLook: (look: TitleBarLook) => loomHost.setTitleBar!(look),
        }
      : undefined,
  /**
   * "Start Loom when I sign in" (the desktop app), which the system keeps.
   * Undefined in a browser.
   */
  startAtSignIn:
    loomHost?.startsAtSignIn && loomHost.setStartsAtSignIn
      ? {
          /** Null where this Loom can't offer it, as under `pnpm dev`. */
          read: () => loomHost.startsAtSignIn!(),
          /** Answers how the system has it afterwards. */
          set: (on: boolean) => loomHost.setStartsAtSignIn!(on),
        }
      : undefined,
  /**
   * The shortcut that opens the Quick note box from any program (the desktop app), which
   * the system hands out. Undefined in a browser.
   */
  quickNoteShortcut:
    loomHost?.quickNoteShortcut && loomHost.setQuickNoteShortcut
      ? {
          read: () => loomHost.quickNoteShortcut!(),
          /** Answers whether the new one works. */
          set: (chord: string) => loomHost.setQuickNoteShortcut!(chord),
        }
      : undefined,
  /** The small window that shortcut opens, for its own page (quick-note/quick-note-window.tsx). */
  quickNoteWindow: {
    /** It can show now. Again whenever its background, `#rrggbb`, is another. */
    painted: (background: string) => void loomHost?.quickNotePainted?.(background),
    /** The program from before has the focus again. */
    close: () => void loomHost?.closeQuickNote?.(),
  },
  /** Calls `open` with a place that a notification of the desktop app leads to. */
  onOpen: (open: (path: string) => void) => loomHost?.onOpen?.(open),
  /**
   * Tabs of Loom's own (the desktop app), whose window hands a link back that is opened beside
   * the page, as by Ctrl+click: `open` gets its place, and whether it stays behind. Undefined in
   * a browser.
   */
  tabs: loomHost?.onOpenTab
    ? {
        onOpen: (open: (path: string, behind: boolean) => void) => loomHost.onOpenTab!(open),
      }
    : undefined,
  /** More windows of Loom (the desktop app). Undefined in a browser. */
  windows: loomHost
    ? {
        open(address: string): void {
          // As Shift+click asks for one. Without "popup" it would be a tab.
          window.open(address, "_blank", "noopener,popup");
        },
      }
    : undefined,
  /**
   * What is on paper in this window (`print/printed-page.tsx`), into a file or to the
   * system's print dialog (the desktop app). Undefined in a browser, whose own dialog does both.
   */
  pdf:
    loomHost?.print && loomHost.savePdf && loomHost.openPdf
      ? {
          /** Asks where to, and answers with the file, or null when the person cancelled. */
          save: (name: string) => loomHost.savePdf!(name),
          /** Opens the one saved last. */
          open: () => loomHost.openPdf!(),
          /** Done once the dialog is closed. */
          print: () => loomHost.print!(),
        }
      : undefined,
  /**
   * Where a file dropped from the computer lies on it (the desktop window);
   * null in a browser. Only what can be no Attachment is named by it.
   */
  pathForFile(file: File): string | null {
    return loomHost?.pathForFile?.(file) || null;
  },
  /** The folder the person chose, or null when they cancelled. */
  pickFolder(): Promise<string | null> {
    if (!loomHost?.pickFolder) return Promise.reject(new Error("No folder picker here"));
    return loomHost.pickFolder();
  },
};

function noop(): void {}
