// The types a Property can have, as the person picks one: its sign and its name.

import type { PropertyType } from "@loom/contract";
import { t } from "@loom/language";
import {
  AtSign,
  Calendar,
  CalendarClock,
  CircleCheck,
  CircleDot,
  Globe,
  Hash,
  IdCard,
  History,
  ListPlus,
  MousePointerClick,
  Paperclip,
  SquareCheck,
  SquareFunction,
  Tags,
  Type,
  type LucideIcon,
} from "lucide-react";

const signs: Record<PropertyType, LucideIcon> = {
  text: Type,
  number: Hash,
  checkbox: SquareCheck,
  date: Calendar,
  web: Globe,
  choice: CircleDot,
  tags: Tags,
  status: CircleCheck,
  pages: AtSign,
  files: Paperclip,
  formula: SquareFunction,
  button: MousePointerClick,
  id: IdCard,
  created: ListPlus,
  edited: History,
};

/** In place of a Date's own sign, on the one that says when Tasks are due. */
export function DueSign() {
  return (
    <span title={t("databases.dueDate")} className="shrink-0">
      <CalendarClock
        role="img"
        aria-label={t("databases.dueDate")}
        className="size-3.5 text-muted-foreground"
      />
    </span>
  );
}

export function TypeSign({ type }: { type: PropertyType }) {
  const Sign = signs[type];
  return <Sign aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
}
