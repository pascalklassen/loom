// A block's menu: what can be done to it (block-actions.ts), drawn as a menu's items.

import { t } from "@loom/language";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@loom/ui/components/dropdown-menu";
import { ColourSwatch } from "@loom/ui/components/status";
import { Kbd } from "@loom/ui/components/kbd";
import { Withheld } from "@loom/ui/components/withheld";
import type { Editor } from "@tiptap/react";
import { Check, Plus } from "lucide-react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { useBlockActions, type BlockAction } from "./block-actions.ts";

export function BlockMenuItems({
  editor,
  addBelow,
}: {
  editor: Editor;
  /** What "+" does, where there is no room for it beside the grip. */
  addBelow?: (() => void) | undefined;
}) {
  const actions = useBlockActions(editor, "click");
  if (!actions) return null;
  const {
    own,
    columns,
    look,
    card,
    turnInto,
    duplicate,
    copyLink,
    synced,
    moveTo,
    moves,
    ask,
    remove,
  } = actions;
  const add: BlockAction | null = addBelow
    ? { name: t("pages.block.addBelow"), sign: Plus, run: addBelow }
    : null;
  const groups = [
    own,
    columns,
    [turnInto, look, ...card],
    [add, duplicate, copyLink, ...synced, moveTo, ...moves, ask],
    [remove],
  ]
    .map((group) => group.filter((action) => action !== null))
    .filter((group) => group.length > 0);
  return groups.flatMap((group, at) => [
    at > 0 && <DropdownMenuSeparator key={`over ${group[0]!.name}`} />,
    ...group.map((action) => <Item key={action.name} action={action} />),
  ]);
}

function Item({ action }: { action: BlockAction }) {
  const { name, sign: Sign } = action;
  if ("choices" in action) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <Sign />
          {name}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="min-w-48">
          {action.choices.map((choice) => (
            <DropdownMenuItem
              key={choice.name}
              disabled={Boolean(choice.withheld)}
              onSelect={choice.run}
            >
              {choice.sign && <choice.sign />}
              {choice.swatch && <ColourSwatch colour={choice.swatch} />}
              {choice.withheld ? (
                <Withheld why={choice.withheld}>{choice.name}</Withheld>
              ) : (
                choice.name
              )}
              {choice.isNow && <Check aria-label={t("shell.now")} className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    );
  }
  if ("link" in action) {
    return (
      <DropdownMenuItem asChild>
        <a {...action.link}>
          <Sign />
          {name}
        </a>
      </DropdownMenuItem>
    );
  }
  const { withheld, keys, run } = action;
  return (
    <DropdownMenuItem disabled={Boolean(withheld)} onSelect={run}>
      <Sign />
      {withheld ? <Withheld why={withheld}>{name}</Withheld> : name}
      {keys && (
        <span className="ml-auto flex pl-4 touch:hidden">
          <Kbd>{formatChord(keys, detectPlatform())}</Kbd>
        </span>
      )}
    </DropdownMenuItem>
  );
}
