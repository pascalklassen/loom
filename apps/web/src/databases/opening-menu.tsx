// The menu over an open row that says how it opens: this once, or always in its View.

import { rowOpenings, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { useRouter } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";
import { host } from "../host.ts";
import { windowAddress } from "../shell/copy-link.ts";
import { pageLink } from "../shell/links.ts";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { OpeningSign } from "./opening-sign.tsx";
import { openingFor, turnRow, useOrders, type BesideOpening } from "./rows-beside.ts";

export function OpeningMenu({ page, row, now }: { page: Page; row: Page; now: BesideOpening }) {
  const router = useRouter();
  const usual = openingFor(row.id, useOrders());
  const how = t("databases.opening.how");
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={how} title={how}>
          <OpeningSign opens={now} />
        </Button>
      </DropdownMenuTrigger>
      <TreeDropdownItems
        align="start"
        items={[
          ...rowOpenings.map((each) => ({
            label: t(`databases.opening.${each}`),
            icon: <OpeningSign opens={each} />,
            picked: each === now,
            run: () => {
              if (each === "page") void router.navigate(pageLink(row));
              else turnRow(router, page, each);
            },
          })),
          {
            label: t(host.windows ? "databases.opening.window" : "databases.opening.tab"),
            icon: <SquareArrowOutUpRight aria-hidden />,
            run: () => {
              window.open(windowAddress(router, pageLink(row)), "_blank", "noopener");
            },
          },
          ...(usual
            ? [
                {
                  label: t("databases.opening.always", { view: usual.view }),
                  separated: true,
                  choices: rowOpenings.map((each) => ({
                    label: t(`databases.opening.${each}`),
                    icon: <OpeningSign opens={each} />,
                    picked: each === usual.opens,
                    run: () => usual.set(each),
                  })),
                },
              ]
            : []),
        ]}
      />
    </DropdownMenu>
  );
}
