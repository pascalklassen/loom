import type { ReactNode } from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "@loom/ui/lib/class-names";

interface SwitchProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  name?: string;
  /** Names a switch drawn without a label row. */
  "aria-label"?: string;
  /** The label; with one, the switch and it are a row a click on either answers. */
  children?: ReactNode;
  /** Layout classes, for the label row when there is one, else for the switch. */
  className?: string;
}

/**
 * An on/off switch, as New Workspace's "Create more" uses it. Dense under a
 * mouse; on a touch screen its label row is a thumb's 44 px tall, and an
 * invisible margin makes the switch itself so.
 */
function Switch({ children, className, ...props }: SwitchProps) {
  const track = (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full bg-input transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary touch:after:absolute touch:after:-inset-3.5 touch:after:content-['']",
        children === undefined && className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-3 translate-x-0.5 rounded-full bg-background transition-transform data-[state=checked]:translate-x-3.5"
      />
    </SwitchPrimitive.Root>
  );
  if (children === undefined) return track;
  return (
    <label
      data-slot="switch-label"
      className={cn(
        "flex items-center gap-2 touch:min-h-11",
        props.disabled && "cursor-not-allowed text-muted-foreground",
        className,
      )}
    >
      {track}
      {children}
    </label>
  );
}

export { Switch, type SwitchProps };
