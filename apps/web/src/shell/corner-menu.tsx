// A page's own "…", in the corner of the top bar; and the "…" alone, for what
// stands over the page on a phone.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Ellipsis } from "lucide-react";
import { TopBarEnd } from "./top-bar.tsx";
import { TreeDropdownItems, type TreeMenuItem } from "./tree-menu.tsx";

interface Menu {
  /** What it is about, by its name. */
  of: string;
  items: readonly TreeMenuItem[];
}

export function CornerMenu(menu: Menu) {
  return (
    <TopBarEnd corner>
      <MoreMenu {...menu} />
    </TopBarEnd>
  );
}

export function MoreMenu({ of, items }: Menu) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t("shell.moreFor", { title: of })}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <TreeDropdownItems items={items} />
    </DropdownMenu>
  );
}
