// What a block's menu holds: the kinds it can be turned into, and what else can be
// done to it. One thing more to do is one more item here.

import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Kbd } from "@loom/ui/components/kbd";
import { Withheld } from "@loom/ui/components/withheld";
import type { Editor } from "@tiptap/react";
import { Check, Copy, MoveDown, MoveUp, Trash2, Type } from "lucide-react";
import type { ReactNode } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { act, grippedIn } from "./block-editing.ts";
import { turnsInto } from "./block-kinds.ts";
import { canMove, duplicate, held, isSolid, kindsIn, moveBy, remove, turnInto } from "./blocks.ts";

export function BlockMenuItems({ editor }: { editor: Editor }) {
  const { state, view } = editor;
  const blocks = held(state, grippedIn(state)?.at);
  if (!blocks) return null;
  const platform = detectPlatform();
  const withText = kindsIn(state.doc, blocks).filter(({ block }) => !isSolid(block));
  return (
    <>
      {withText.length > 0 && (
        <>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Type />
              Turn into
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-48">
              {turnsInto.map((kind) => {
                const now = withText.every(({ block, list }) => kind.is(block, list));
                return (
                  <DropdownMenuItem
                    key={kind.id}
                    onSelect={() => {
                      if (!now) act(view, (tr, each) => turnInto(tr, each, kind.make));
                    }}
                  >
                    <kind.sign />
                    {kind.name}
                    {now && <Check aria-label="Now" className="ml-auto" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuItem onSelect={() => act(view, duplicate)}>
        <Copy />
        Duplicate
      </DropdownMenuItem>
      <Move
        sign={<MoveUp />}
        name="Move up"
        keys={formatChord("Alt+ArrowUp", platform)}
        withheld={canMove(state.doc, blocks, -1) ? null : "It's at the top."}
        run={() => act(view, (tr, each) => moveBy(tr, each, -1))}
      />
      <Move
        sign={<MoveDown />}
        name="Move down"
        keys={formatChord("Alt+ArrowDown", platform)}
        withheld={canMove(state.doc, blocks, 1) ? null : "It's at the bottom."}
        run={() => act(view, (tr, each) => moveBy(tr, each, 1))}
      />
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={() => act(view, remove)}>
        <Trash2 />
        Delete
      </DropdownMenuItem>
    </>
  );
}

function Move({
  sign,
  name,
  keys,
  withheld,
  run,
}: {
  sign: ReactNode;
  name: string;
  keys: string;
  /** Why it can't go there. */
  withheld: string | null;
  run: () => void;
}) {
  return (
    <DropdownMenuItem disabled={withheld !== null} onSelect={run}>
      {sign}
      {withheld ? <Withheld why={withheld}>{name}</Withheld> : name}
      <span className="ml-auto flex pl-4 touch:hidden">
        <Kbd>{keys}</Kbd>
      </span>
    </DropdownMenuItem>
  );
}
