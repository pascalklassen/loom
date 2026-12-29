// The types a Property can have, as the person picks one: its sign and its name.

import type { PropertyType } from "@loom/contract";
import {
  AtSign,
  Calendar,
  CircleCheck,
  CircleDot,
  Globe,
  Hash,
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
  formula: SquareFunction,
};

export function TypeSign({ type }: { type: PropertyType }) {
  const Sign = signs[type];
  return <Sign aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
}
