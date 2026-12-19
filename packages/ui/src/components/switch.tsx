import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "@loom/ui/lib/class-names";

interface SwitchProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  name?: string;
  "aria-label"?: string;
  className?: string;
}

/**
 * An on/off switch, as New Workspace's "Create more" uses it. Dense under a
 * mouse; on a touch screen an invisible margin makes it a thumb's 44 px tall.
 */
function Switch({ className, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full bg-input transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary pointer-coarse:after:absolute pointer-coarse:after:-inset-3.5 pointer-coarse:after:content-['']",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-3 translate-x-0.5 rounded-full bg-background transition-transform data-[state=checked]:translate-x-3.5"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch, type SwitchProps };
