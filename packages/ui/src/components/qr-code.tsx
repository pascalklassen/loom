// A QR code for a link a phone should open, such as a sign-in link (plan step
// 6.2). Dark modules on a light ground in both themes, with the standard
// four-module quiet zone, drawn as one path so it scales crisply.

import { encode } from "uqr";
import { cn } from "@loom/ui/lib/class-names";

export function QrCode({
  value,
  label,
  className,
}: {
  value: string;
  /** What the code opens, for screen readers. */
  label: string;
  className?: string;
}) {
  const { data, size } = encode(value, { ecc: "M", border: 4 });
  let path = "";
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x} ${y}h1v1h-1z`;
    }),
  );
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      data-slot="qr-code"
      className={cn("size-48 rounded-md bg-qr text-qr-foreground", className)}
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}
