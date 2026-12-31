// A Page's icon wherever it stands: the emoji or the icon of Loom's own that was picked, or a
// plain sign.

import { drawnIcon, emojiIn, type OptionColour } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { Blocks, Database, FileText } from "lucide-react";
import { isLoomsOwn, useDrawnLucide, useOutline } from "./icons-loaded.ts";

/** These win over the colour that a row, a menu or a button gives its signs. */
export const iconColours: Record<OptionColour, string> = {
  red: "text-icon-red!",
  orange: "text-icon-orange!",
  yellow: "text-icon-yellow!",
  green: "text-icon-green!",
  teal: "text-icon-teal!",
  blue: "text-icon-blue!",
  purple: "text-icon-purple!",
  pink: "text-icon-pink!",
};

/** Before a name, in a list, a row or the way to it. */
export function PageIcon({
  icon,
  database = false,
  block = false,
}: {
  icon: string | null;
  database?: boolean | undefined;
  block?: boolean | undefined;
}) {
  if (icon !== null) return <RowIcon icon={icon} />;
  if (block) return <Blocks aria-hidden />;
  return database ? <Database aria-hidden /> : <FileText aria-hidden />;
}

/** One that was picked, as large as the other signs beside a name. */
export function RowIcon({ icon }: { icon: string }) {
  if (emojiIn(icon) === null) return <PickedIcon icon={icon} className="size-4 shrink-0" />;
  return (
    <span
      aria-hidden
      className="flex size-4 shrink-0 items-center justify-center text-row leading-none"
    >
      {icon}
    </span>
  );
}

/** One that was picked, by itself: an emoji is as large as the text it stands in. */
export function PickedIcon({
  icon,
  className,
}: {
  icon: string;
  /** Of one of Loom's own: its size, where what holds it doesn't say. */
  className?: string;
}) {
  if (emojiIn(icon) !== null) return icon;
  const drawn = drawnIcon(icon);
  // One that this Loom doesn't know has the plain sign.
  if (!drawn) return <FileText aria-hidden className={className} />;
  return (
    <DrawnIcon
      name={drawn.name}
      className={cn(drawn.colour && iconColours[drawn.colour], className)}
    />
  );
}

interface Drawn {
  name: string;
  className?: string | undefined;
}

/** One of Loom's own icons, by its name. Until it is loaded its place is empty. */
export function DrawnIcon({ name, className }: Drawn) {
  if (!isLoomsOwn(name)) return <DrawnByLucide name={name} className={className} />;
  return <DrawnFilled name={name} className={className} />;
}

function DrawnFilled({ name, className }: Drawn) {
  const outline = useOutline(name);
  if (outline === null) return <NotLoaded className={className} />;
  return (
    <svg
      aria-hidden
      data-icon={name}
      viewBox="0 -960 960 960"
      width={24}
      height={24}
      className={cn("fill-current", className)}
    >
      <path d={outline} />
    </svg>
  );
}

/** One that was picked while Loom had Lucide's, and that has no match among those it has now. */
function DrawnByLucide({ name, className }: Drawn) {
  const Drawing = useDrawnLucide()?.drawingOf(name);
  if (!Drawing) return <NotLoaded className={className} />;
  // Its line stays strong over a title too, where that of the plain sign is thin.
  return <Drawing aria-hidden data-icon={name} className={cn("stroke-2!", className)} />;
}

/** Busy, as paper and a picture of the Page wait for it (print/sheet.ts). */
const NotLoaded = ({ className }: { className: string | undefined }) => (
  <svg aria-hidden aria-busy width={24} height={24} className={className} />
);
