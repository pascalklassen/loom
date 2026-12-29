// The shortcut that opens the Quick note box from any program, in Settings → Keyboard:
// only in the desktop app. The system hands it out, so whether it works is read again
// whenever the window comes to the front, which also asks for it again.

import { firstQuickNoteShortcut, worksEverywhere } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { host } from "../host.ts";
import { formatChord } from "../keyboard/chords.ts";
import type { Keybindings } from "../keyboard/keyboard-router.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { ShortcutRow, whoseChord } from "./shortcut-row.tsx";

const queryKey = ["host", "quickNoteShortcut"];
const platform = detectPlatform();
const first = firstQuickNoteShortcut[platform === "mac" ? "mac" : "elsewhere"];

export function QuickNoteShortcut({ keybindings }: { keybindings: Keybindings }) {
  const queryClient = useQueryClient();
  const shortcut = useQuery({
    queryKey,
    queryFn: () => host.quickNoteShortcut!.read(),
    staleTime: 0,
    refetchOnWindowFocus: "always",
  }).data;
  const change = useMutation({
    mutationFn: (chord: string) => host.quickNoteShortcut!.set(chord),
    onSuccess: (now) => queryClient.setQueryData(queryKey, now),
    onError: () => toast.error("Couldn't change the shortcut for a quick note"),
  });
  if (!shortcut) return null;
  const { chord, state } = shortcut;
  return (
    <ShortcutRow
      id="quick-note"
      title="Quick note, from any program"
      chords={[chord]}
      note={
        state === "taken" ? (
          <p role="status" className="text-2xs text-destructive">
            Another program has {formatChord(chord, platform)}, so it doesn't open the box. Close
            that program, or pick another shortcut.
          </p>
        ) : (
          state === "unsure" && (
            <p role="status" className="text-2xs text-muted-foreground">
              Your desktop decides whether this works. Its own settings for shortcuts may list it.
            </p>
          )
        )
      }
      onRecord={(pressed) => {
        if (!worksEverywhere(pressed)) {
          return `Use two modifier keys with a letter, a digit or a function key, as in ${formatChord(first, platform)}.`;
        }
        const trouble = whoseChord(pressed, keybindings);
        if (trouble === null) change.mutate(pressed);
        return trouble;
      }}
      onReset={chord !== first && (() => change.mutate(first))}
    />
  );
}
