import { useId, type ReactNode } from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { cn } from "@loom/ui/lib/class-names";

/** `T` is the choices' values, as Land's `LandingRoute`. */
interface RadioGroupProps<T extends string = string> {
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  disabled?: boolean;
  name?: string;
  /** What is being chosen, as "How to land". */
  "aria-label"?: string;
  /** Layout classes. */
  className?: string;
  /** Its RadioGroupItems. */
  children?: ReactNode;
}

/**
 * One choice among a few, each shown at once, as Land's route. The arrow keys
 * move the choice; Tab enters and leaves the group.
 */
function RadioGroup<T extends string>({ className, onValueChange, ...props }: RadioGroupProps<T>) {
  return (
    <RadioGroupPrimitive.Root
      data-slot="radio-group"
      className={cn("flex flex-col gap-2", className)}
      // Only its items' values can come back, and each is a T.
      onValueChange={(value) => onValueChange?.(value as T)}
      {...props}
    />
  );
}

interface RadioGroupItemProps<T extends string = string> {
  value: T;
  disabled?: boolean;
  /** The choice's label. */
  children: ReactNode;
  /** A line under the label saying what the choice does. */
  description?: ReactNode;
  /** Layout classes, for the label row. */
  className?: string;
}

/**
 * A choice in a RadioGroup, with its label (and a line under it, if it has
 * one) as a row a click on any of it answers. Dense under a mouse; a thumb's
 * 44 px tall on a touch screen.
 */
function RadioGroupItem<T extends string>({
  value,
  disabled,
  children,
  description,
  className,
}: RadioGroupItemProps<T>) {
  const labelId = useId();
  const descriptionId = useId();
  return (
    <label
      data-slot="radio-group-label"
      className={cn(
        "grid grid-cols-[auto_1fr] content-center items-start gap-x-2 has-disabled:cursor-not-allowed has-disabled:text-muted-foreground touch:min-h-11",
        className,
      )}
    >
      <RadioGroupPrimitive.Item
        data-slot="radio-group-item"
        value={value}
        disabled={disabled}
        aria-labelledby={labelId}
        aria-describedby={description === undefined ? undefined : descriptionId}
        className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-input bg-background transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-primary"
      >
        <RadioGroupPrimitive.Indicator
          data-slot="radio-group-indicator"
          className="size-2 animate-in rounded-full bg-primary duration-150 zoom-in-50"
        />
      </RadioGroupPrimitive.Item>
      <span id={labelId}>{children}</span>
      {description !== undefined && (
        <span id={descriptionId} className="col-start-2 text-2xs text-muted-foreground">
          {description}
        </span>
      )}
    </label>
  );
}

export { RadioGroup, RadioGroupItem, type RadioGroupProps, type RadioGroupItemProps };
