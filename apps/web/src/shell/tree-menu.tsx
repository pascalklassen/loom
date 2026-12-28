// The workspace tree's menus: one list of items, shown as a right-click menu
// (also Shift+F10, the Menu key, or a long press on touch) or as the Project's
// `⋯` menu. An item that can't run now stays listed, disabled, with why.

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
import { Fragment, type ReactNode } from "react";

export interface TreeMenuItem {
  label: string;
  run: () => void;
  /** Why it can't run now; the item shows disabled with these words. */
  withheld?: string | null;
  destructive?: boolean;
  /** Starts a new section of the menu. */
  separated?: boolean;
}

function Label({ item }: { item: TreeMenuItem }) {
  return item.withheld ? (
    <span className="flex flex-col">
      {item.label}
      <span className="text-2xs text-muted-foreground">{item.withheld}</span>
    </span>
  ) : (
    item.label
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
        {items.map((item) => (
          <Fragment key={item.label}>
            {item.separated && <ContextMenuSeparator />}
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
      {items.map((item) => (
        <Fragment key={item.label}>
          {item.separated && <DropdownMenuSeparator />}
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
