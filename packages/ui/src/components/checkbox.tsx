import type { ReactNode } from "react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { CheckIcon, MinusIcon } from "lucide-react";
import { cn } from "@loom/ui/lib/class-names";

interface CheckboxProps {
  /** "indeterminate" is a dash: of all it stands for, some are ticked. A press ticks them all. */
  checked?: boolean | "indeterminate";
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  /**
   * Shows a state it can't change, as a markdown task's box: like disabled,
   * but drawn in full ink, since nothing is unavailable.
   */
  readOnly?: boolean;
  id?: string;
  name?: string;
  /** Names a box drawn without a label row, as a markdown task's. */
  "aria-label"?: string;
  /** The label; with one, the box and it are a row a click on either answers. */
  children?: ReactNode;
  /** Layout classes, for the label row when there is one, else for the box. */
  className?: string;
}

/** Around the 16 px box: a thumb's 44 px across, and a little more. */
const touchMargin = "relative touch:after:absolute touch:after:-inset-4 touch:after:content-['']";

/**
 * A box ticked on or off, as New Workspace's "Run setup" and a markdown task
 * use it. Dense under a mouse; on a touch screen its label row is a thumb's
 * 44 px tall, and a box without one has an invisible margin that makes it so.
 */
function Checkbox({
  children,
  className,
  onCheckedChange,
  readOnly = false,
  disabled = readOnly,
  ...props
}: CheckboxProps) {
  const box = (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-sm border border-input bg-background text-primary-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary",
        readOnly && "disabled:cursor-default disabled:opacity-100",
        children === undefined && !readOnly && touchMargin,
        children === undefined && className,
      )}
      disabled={disabled}
      onCheckedChange={(state) => onCheckedChange?.(state === true)}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="animate-in duration-150 zoom-in-50"
      >
        {props.checked === "indeterminate" ? (
          <MinusIcon className="size-3" strokeWidth={3} aria-hidden />
        ) : (
          <CheckIcon className="size-3" strokeWidth={3} aria-hidden />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
  if (children === undefined) return box;
  return (
    <label
      data-slot="checkbox-label"
      className={cn(
        "flex items-center gap-2 touch:min-h-11",
        // A read-only box's label stays in full ink, as the box does.
        disabled && !readOnly && "cursor-not-allowed text-muted-foreground",
        className,
      )}
    >
      {box}
      {children}
    </label>
  );
}

export { Checkbox, type CheckboxProps };
