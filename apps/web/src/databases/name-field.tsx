// The field for a name in a panel: a Property's or a View's. Why a name can't be
// taken stands under it at once.

import { Input } from "@loom/ui/components/input";
import { useId, useState, type KeyboardEvent } from "react";

export function NameField({
  name,
  autoFocus = true,
  whole = false,
  onName,
  trouble,
  onBlur,
  onKeyDown,
}: {
  name: string;
  autoFocus?: boolean;
  /** Typing replaces what is in it: a name nobody gave. */
  whole?: boolean;
  onName: (name: string) => void;
  trouble: string | null;
  onBlur?: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const why = useId();
  return (
    <div className="flex flex-col gap-1">
      <Input
        autoFocus={autoFocus}
        aria-label="Name"
        placeholder="Name"
        aria-invalid={trouble !== null || undefined}
        aria-describedby={trouble === null ? undefined : why}
        value={name}
        onFocus={(event) => whole && event.target.select()}
        onChange={(event) => onName(event.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {trouble !== null && (
        <p id={why} role="alert" className="text-xs text-destructive">
          {trouble}
        </p>
      )}
    </div>
  );
}

/**
 * Another name for what has one. Enter and leaving the field keep it; what can't be a
 * name leaves the one it has. Untouched, nothing is kept: the name may change meanwhile.
 */
export function OtherName({
  name,
  troubleWith,
  keep,
  close,
  ...field
}: {
  name: string;
  autoFocus?: boolean;
  whole?: boolean;
  troubleWith: (name: string) => string | null;
  keep: (name: string) => void;
  close: () => void;
}) {
  /** While it is changed. */
  const [typed, setTyped] = useState<string | null>(null);
  const trouble = typed === null ? null : troubleWith(typed);
  const keepTyped = () => {
    const words = typed?.trim();
    if (!trouble && words && words !== name) keep(words);
    setTyped(null);
  };
  return (
    <NameField
      {...field}
      name={typed ?? name}
      onName={setTyped}
      trouble={trouble}
      onBlur={keepTyped}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || trouble) return;
        event.preventDefault();
        keepTyped();
        close();
      }}
    />
  );
}
