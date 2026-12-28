// A page's own "…", in the corner of the top bar.

import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Ellipsis } from "lucide-react";
import { TopBarEnd } from "./top-bar.tsx";
import { TreeDropdownItems, type TreeMenuItem } from "./tree-menu.tsx";

export function CornerMenu({ label, items }: { label: string; items: readonly TreeMenuItem[] }) {
  return (
    <TopBarEnd corner>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={label}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <TreeDropdownItems items={items} />
      </DropdownMenu>
    </TopBarEnd>
  );
}
