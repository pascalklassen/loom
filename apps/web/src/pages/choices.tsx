// A few choices side by side in a panel about how a Page looks, with their name before them.

import { Button } from "@loom/ui/components/button";

export function Choices<Choice extends string | number>({
  name,
  of,
  picked,
  onPick,
}: {
  name: string;
  of: readonly { is: Choice; name: string }[];
  picked: Choice;
  onPick: (choice: Choice) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
      <span aria-hidden className="w-16 shrink-0 pl-1 text-xs text-muted-foreground">
        {name}
      </span>
      <div role="group" aria-label={name} className="flex flex-1">
        {of.map((each) => (
          <Button
            key={each.is}
            variant="choice"
            size="share"
            aria-pressed={each.is === picked}
            onClick={() => onPick(each.is)}
          >
            {each.name}
          </Button>
        ))}
      </div>
    </div>
  );
}
