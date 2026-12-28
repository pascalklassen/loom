// The Workspace actions' dialogs, for the palette, the keyboard, the menus and
// the bar: asking to land or close a Workspace opens its page, whose dialogs
// take it from here. Each request names the Workspace it is for.

import { useEffect, useEffectEvent, useRef } from "react";
import { create } from "zustand";

type Dialog = "landing" | "closing";

interface WorkspaceCommandsState {
  /** The Workspace whose Land dialog should open. */
  landing: string | null;
  /** The Workspace whose question before closing should open. */
  closing: string | null;
  /** What had the focus as the dialog was asked for, and gets it back. */
  opener: HTMLElement | null;
}

export const useWorkspaceCommands = create<WorkspaceCommandsState>()(() => ({
  landing: null,
  closing: null,
  opener: null,
}));

/** Asks for a dialog of the Workspace, on its page; `opener` when what had the focus may be gone by now. */
export function askForDialog(dialog: Dialog, workspaceId: string, opener = focusedNow()): void {
  useWorkspaceCommands.setState({ [dialog]: workspaceId, opener });
}

/** What has the focus. An item of a menu goes with its menu, so for one it is the menu's button. */
export function focusedNow(): HTMLElement | null {
  const from = document.activeElement;
  const menu = from?.closest("[role=menu]");
  const button = menu && document.getElementById(menu.getAttribute("aria-labelledby") ?? "");
  return button || (from instanceof HTMLElement ? from : null);
}

/**
 * Calls `onAsked` when `dialog` is asked for. Returns the dialog's
 * `onCloseAutoFocus`: it was opened from several places, so it has no trigger
 * of its own to return the focus to.
 */
export function useAskedFor(dialog: Dialog, workspaceId: string, onAsked: () => void) {
  const opener = useRef<HTMLElement | null>(null);
  const asked = useWorkspaceCommands((state) => state[dialog] === workspaceId);
  const open = useEffectEvent(() => {
    opener.current = useWorkspaceCommands.getState().opener;
    useWorkspaceCommands.setState({ [dialog]: null, opener: null });
    onAsked();
  });
  useEffect(() => {
    if (asked) open();
  }, [asked]);
  return () => {
    if (document.activeElement === document.body) opener.current?.focus();
  };
}
