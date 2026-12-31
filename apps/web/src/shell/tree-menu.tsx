// The tree's menus: one list of items, shown as a right-click menu
// (also Shift+F10, the Menu key, or a long press on touch) or as the row's
// "…" menu. An item that can't run now stays listed, disabled, with why.

import { t } from "@loom/language";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@loom/ui/components/context-menu";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Kbd } from "@loom/ui/components/kbd";
import { Withheld } from "@loom/ui/components/withheld";
import { cn } from "@loom/ui/lib/class-names";
import { Check } from "lucide-react";
import { Fragment, type ReactNode } from "react";

export interface TreeMenuItem {
  label: string;
  icon?: ReactNode;
  run: () => void;
  /** Why it can't run now; the item shows disabled with these words. */
  withheld?: string | null;
  /** The shortcut that does the same. */
  keys?: string | null;
  /** It is what counts now, and has a tick. */
  picked?: boolean;
  destructive?: boolean;
  /** Starts a new section of the menu: a line sets it apart from what is over it, if anything is. */
  separated?: boolean;
}

/** One of several to pick from. */
export interface MenuChoice {
  label: string;
  icon?: ReactNode;
  /** It is the one that counts now, and has a tick. */
  picked?: boolean;
  /** How many steps in it stands, for one that is under another. */
  depth?: number;
  run: () => void;
}
/** What leads to a menu of its own. */
export interface MenuOfChoices {
  label: string;
  choices: readonly MenuChoice[];
  /** The shortcuts that go from one to the next. */
  keys?: readonly string[];
  separated?: boolean;
}

/** A line of a menu. */
export type TreeMenuLine = TreeMenuItem | MenuOfChoices;

const Indent = ({ depth }: { depth: number }) => (
  <span aria-hidden className={cn("shrink-0", depth === 1 ? "w-2.5" : "w-6")} />
);

const Now = () => <Check aria-label={t("shell.now")} className="ml-auto" />;

function Label({ item }: { item: TreeMenuItem }) {
  return (
    <>
      {item.icon}
      {item.withheld ? <Withheld why={item.withheld}>{item.label}</Withheld> : item.label}
      {item.keys && (
        <span className="ml-auto flex pl-4 touch:hidden">
          <Kbd>{item.keys}</Kbd>
        </span>
      )}
      {item.picked && <Now />}
    </>
  );
}

/** `children` (one element) opens `items` on a right-click. */
export function TreeContextMenu({
  items,
  label,
  children,
}: {
  items: readonly TreeMenuLine[];
  label: string;
  children: ReactNode;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent aria-label={label}>
        {items.map((item, index) => (
          <Fragment key={item.label}>
            {item.separated && index > 0 && <ContextMenuSeparator />}
            {"choices" in item ? (
              <ContextMenuSub>
                <ContextMenuSubTrigger>{item.label}</ContextMenuSubTrigger>
                <ContextMenuSubContent>
                  {item.choices.map((choice, nth) => (
                    <ContextMenuItem key={`${nth} ${choice.label}`} onSelect={choice.run}>
                      <ChoiceLabel {...choice} />
                    </ContextMenuItem>
                  ))}
                </ContextMenuSubContent>
              </ContextMenuSub>
            ) : (
              <ContextMenuItem
                variant={item.destructive ? "destructive" : "default"}
                disabled={Boolean(item.withheld)}
                onSelect={item.run}
              >
                <Label item={item} />
              </ContextMenuItem>
            )}
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * The same items in a dropdown, inside a `DropdownMenu` beside its trigger. One of
 * them may lead on to choices in a menu of their own.
 */
export function TreeDropdownItems({
  items,
  about,
  foot,
  align = "end",
  onRun,
}: {
  items: readonly TreeMenuLine[];
  /** A sentence over them. */
  about?: string | undefined;
  /** What is said under them. */
  foot?: ReactNode;
  align?: "start" | "end";
  /** Hears first of each of them that is run; not of a choice. */
  onRun?: () => void;
}) {
  return (
    <DropdownMenuContent align={align}>
      {about && <DropdownMenuLabel className="max-w-64 wrap-anywhere">{about}</DropdownMenuLabel>}
      {items.map((item, index) => (
        <Fragment key={item.label}>
          {item.separated && index > 0 && <DropdownMenuSeparator />}
          {"choices" in item ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                {item.label}
                {item.keys && (
                  <span className="flex grow justify-end gap-1 pl-4 touch:hidden">
                    {item.keys.map((keys) => (
                      <Kbd key={keys}>{keys}</Kbd>
                    ))}
                  </span>
                )}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <MenuChoices choices={item.choices} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            <DropdownMenuItem
              variant={item.destructive ? "destructive" : "default"}
              disabled={Boolean(item.withheld)}
              onSelect={() => {
                onRun?.();
                item.run();
              }}
            >
              <Label item={item} />
            </DropdownMenuItem>
          )}
        </Fragment>
      ))}
      {foot}
    </DropdownMenuContent>
  );
}

export const MenuChoices = ({ choices }: { choices: readonly MenuChoice[] }) =>
  // Two may have the same name.
  choices.map((choice, nth) => (
    <DropdownMenuItem key={`${nth} ${choice.label}`} onSelect={choice.run}>
      <ChoiceLabel {...choice} />
    </DropdownMenuItem>
  ));

const ChoiceLabel = ({ icon, label, picked, depth = 0 }: MenuChoice) => (
  <>
    {depth > 0 && <Indent depth={depth} />}
    {icon}
    {label}
    {picked && <Now />}
  </>
);
