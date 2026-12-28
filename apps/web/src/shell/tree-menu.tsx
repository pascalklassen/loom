// The tree's menus: one list of items, shown as a right-click menu
// (also Shift+F10, the Menu key, or a long press on touch) or as the row's
// "…" menu. An item that can't run now stays listed, disabled, with why.

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@loom/ui/components/context-menu";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@loom/ui/components/dropdown-menu";
import { Kbd } from "@loom/ui/components/kbd";
import { Withheld } from "@loom/ui/components/withheld";
import { Fragment, type ReactNode } from "react";

export interface TreeMenuItem {
  label: string;
  run: () => void;
  /** Why it can't run now; the item shows disabled with these words. */
  withheld?: string | null;
  /** The shortcut that does the same. */
  keys?: string | null;
  destructive?: boolean;
  /** Starts a new section of the menu: a line sets it apart from what is over it, if anything is. */
  separated?: boolean;
}

function Label({ item }: { item: TreeMenuItem }) {
  return (
    <>
      {item.withheld ? <Withheld why={item.withheld}>{item.label}</Withheld> : item.label}
      {item.keys && (
        <span className="ml-auto flex pl-4 touch:hidden">
          <Kbd>{item.keys}</Kbd>
        </span>
      )}
    </>
  );
}

/** `children` (one element) opens `items` on a right-click. */
export function TreeContextMenu({
  items,
  label,
  children,
}: {
  items: readonly TreeMenuItem[];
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
            <ContextMenuItem
              variant={item.destructive ? "destructive" : "default"}
              disabled={Boolean(item.withheld)}
              onSelect={item.run}
            >
              <Label item={item} />
            </ContextMenuItem>
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The same items in a dropdown, inside a `DropdownMenu` beside its trigger. */
export function TreeDropdownItems({ items }: { items: readonly TreeMenuItem[] }) {
  return (
    <DropdownMenuContent align="end">
      {items.map((item, index) => (
        <Fragment key={item.label}>
          {item.separated && index > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem
            variant={item.destructive ? "destructive" : "default"}
            disabled={Boolean(item.withheld)}
            onSelect={item.run}
          >
            <Label item={item} />
          </DropdownMenuItem>
        </Fragment>
      ))}
    </DropdownMenuContent>
  );
}
