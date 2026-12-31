// A Page's icon over its title: a plain sign until the person picks one.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Popover, PopoverTrigger } from "@loom/ui/components/popover";
import { Blocks, Database, FileText } from "lucide-react";
import { useState } from "react";
import { IconPanel } from "./icon-panel.tsx";
import { PickedIcon } from "./page-icon.tsx";

export function PageHeadIcon({
  icon,
  database,
  block = false,
  stays,
  onPick,
}: {
  icon: string | null;
  /** A Database has a sign of its own. */
  database: boolean;
  /** So has a Custom block. */
  block?: boolean | undefined;
  /** It isn't picked: the Page is locked. */
  stays: boolean;
  onPick: (icon: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const pick = (picked: string | null, goesOn = false) => {
    if (!goesOn) setOpen(false);
    onPick(picked);
  };
  const sign =
    icon !== null ? (
      <PickedIcon icon={icon} />
    ) : database ? (
      <Database />
    ) : block ? (
      <Blocks />
    ) : (
      <FileText />
    );
  if (stays) {
    return (
      <span
        aria-hidden
        className="-ml-2 grid size-15 shrink-0 place-items-center self-start text-page-icon text-muted-foreground [&_svg]:size-11 [&_svg]:stroke-1"
      >
        {sign}
      </span>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="page-icon"
          aria-label={t("pages.changeIcon")}
          title={t("pages.changeIcon")}
          className="-ml-2 self-start"
        >
          {sign}
        </Button>
      </PopoverTrigger>
      <IconPanel
        icon={icon}
        onPick={pick}
        onRemove={icon === null ? undefined : () => pick(null)}
      />
    </Popover>
  );
}
