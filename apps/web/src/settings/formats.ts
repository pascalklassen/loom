// How numbers and dates are written, as the person chose it in Settings. This browser
// remembers the last choice, for its first render; the settings on the server decide. What
// writes a number asks as it is drawn, so another choice draws the window anew.

import { defaultSettings, formats as formatsSetting, type Settings } from "@loom/contract";
import { spoken, writeLike, writtenLike, type Formats } from "@loom/language";
import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { createElement, Fragment, useSyncExternalStore, type ReactNode } from "react";
import { settingsQuery } from "./settings-query.ts";

const hintKey = "loom.formats";
const followers = new Set<() => void>();

/** Each page of Loom calls this once, before its first render. */
export function followFormats(queryClient: QueryClient): void {
  writeLike(readHint());
  // Holds its query for the page's life, as `followLook` does.
  new QueryObserver<Settings>(queryClient, settingsQuery).subscribe(({ data }) => {
    if (!data || data.formats === writtenLike()) return;
    writeLike(data.formats);
    writeHint(data.formats);
    drawAnew();
  });
}

export function drawAnew(): void {
  for (const tell of followers) tell();
}

const now = () => `${writtenLike()} ${spoken()}`;

/** Draws what is in it anew once numbers and dates are written another way, or `drawAnew` says so. */
export function InChosenFormats({ children }: { children: ReactNode }) {
  const key = useSyncExternalStore(follow, now);
  return createElement(Fragment, { key }, children);
}

function follow(tell: () => void) {
  followers.add(tell);
  return () => void followers.delete(tell);
}

function readHint(): Formats {
  try {
    return formatsSetting.catch(defaultSettings.formats).parse(localStorage.getItem(hintKey));
  } catch {
    // Storage is off.
    return defaultSettings.formats;
  }
}

function writeHint(formats: Formats): void {
  try {
    localStorage.setItem(hintKey, formats);
  } catch {
    // The next load starts from the default, until the settings are here.
  }
}
