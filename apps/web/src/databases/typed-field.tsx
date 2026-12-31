// A small field in a panel, such as a reminder's time or a Date's.

import { Input } from "@loom/ui/components/input";
import { useState } from "react";

/** A field that counts once it is left, or by Enter. */
export function TypedField({
  label,
  value,
  keep,
  ...props
}: Pick<
  React.ComponentProps<typeof Input>,
  "type" | "variant" | "inputMode" | "className" | "autoFocus" | "aria-invalid" | "aria-describedby"
> & {
  label: string;
  value: string;
  keep: (words: string) => void;
}) {
  const [words, setWords] = useState(value);
  return (
    <Input
      aria-label={label}
      value={words}
      onChange={(event) => setWords(event.target.value)}
      onBlur={() => keep(words)}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.currentTarget.blur();
      }}
      {...props}
    />
  );
}
