import type { ReactNode } from "react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { CheckIcon } from "lucide-react";
import { cn } from "@loom/ui/lib/class-names";

interface CheckboxProps {
  checked?: boolean;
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

/**
 * A box ticked on or off, as New Workspace's "Run setup" and a markdown task
 * use it. Its label row is dense under a mouse and a thumb's 44 px tall on a
 * touch screen.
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
        "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input bg-background text-primary-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-primary data-[state=checked]:bg-primary dark:bg-input/30 dark:data-[state=checked]:bg-primary",
        readOnly && "disabled:cursor-default disabled:opacity-100",
        children === undefined && className,
      )}
      disabled={disabled}
      onCheckedChange={(state) => onCheckedChange?.(state === true)}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator">
        <CheckIcon className="size-3" strokeWidth={3} aria-hidden />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
  if (children === undefined) return box;
  return (
    <label
      data-slot="checkbox-label"
      className={cn(
        "flex items-center gap-2 pointer-coarse:min-h-11",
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
