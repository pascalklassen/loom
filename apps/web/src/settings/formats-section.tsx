// Settings → Numbers and dates: as in Germany, or as in the US. Under the choice stands
// what it comes to.

import {
  dateFormat,
  formats,
  numberFormat,
  t,
  weekStart,
  writingLike,
  type Formats,
} from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useEffect, useRef } from "react";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

const names = {
  "de-DE": () => t("settings.formats.german"),
  "en-US": () => t("settings.formats.us"),
} satisfies Record<Formats, () => string>;

/** The choice draws the window anew, and the focus is to stay on it. */
let justPicked = false;

export function FormatsSection() {
  const settings = useSettings();
  const save = useSaveSettings();
  const picked = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (justPicked) picked.current?.focus();
    justPicked = false;
  }, []);
  const now = settings?.formats;
  return (
    <Section id="formats" title={t("settings.formats.title")}>
      <div className="flex flex-col gap-2">
        <div
          role="group"
          aria-labelledby="formats-label"
          aria-describedby="formats-example"
          className="flex gap-1"
        >
          {formats.map((each) => (
            <Button
              key={each}
              ref={each === now ? picked : undefined}
              size="sm"
              variant="choice"
              aria-pressed={each === now}
              onClick={() => {
                justPicked = each !== now;
                save({ formats: each });
              }}
            >
              {names[each]()}
            </Button>
          ))}
        </div>
        <p id="formats-example" className="text-row text-muted-foreground">
          {now && example(now)}
        </p>
      </div>
    </Section>
  );
}

const amount = numberFormat({ style: "currency", currency: "EUR" });
const moment = dateFormat({ dateStyle: "medium", timeStyle: "short" });

/** "1.234,50 €, 5 Jan 2027, 18:07. Weeks begin on Monday." */
const example = (way: Formats): string =>
  writingLike(way, () =>
    t(weekStart() === 1 ? "settings.formats.fromMonday" : "settings.formats.fromSunday", {
      amount: amount(1234.5),
      moment: moment(new Date(2027, 0, 5, 18, 7)),
    }),
  );
