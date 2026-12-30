// What only the person knows about a file: how it writes numbers and days, where it can be
// read two ways, how it is laid out, which rows are the same, and what becomes of values
// that don't fit.

import type { CsvDays, CsvNumbers, CsvPicks, Day } from "@loom/contract";
import {
  comparedIn,
  dayIn,
  dayInWords,
  lookOf,
  misfitsCounted,
  plainNumber,
  readValue,
  valueInWords,
  withCommas,
  type CsvPlan,
  type CsvTable,
} from "@loom/databases";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import { RadioGroup, RadioGroupItem } from "@loom/ui/components/radio-group";
import { useId, useState, type ReactNode } from "react";
import { Picker } from "../databases/picker.tsx";
import { ShowMore } from "../shell/show-more.tsx";
import { dayExamples, delimiterName, numberExamples } from "./import-words.ts";

export function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2">
      <h3 id={id} className="text-xs font-medium text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}

interface Asks {
  plan: CsvPlan;
  picks: CsvPicks;
  onPick: (picks: Partial<CsvPicks>) => void;
}

/** What has to be answered first. A question stays with its answer, to change it. */
export function Questions({ plan, picks, today, onPick }: Asks & { today: Day }) {
  const [answered, setAnswered] = useState<CsvPlan["questions"]>([]);
  const all = [
    ...plan.questions,
    ...answered.filter(({ asks }) => !plan.questions.some((each) => each.asks === asks)),
  ].toSorted((a, b) => b.asks.localeCompare(a.asks));
  if (all.length === 0) return null;
  return (
    <div className="flex flex-col gap-4 rounded-lg bg-accent p-3">
      {all.map((question) => {
        const { asks, example } = question;
        const keep = (answer: Partial<CsvPicks>) => {
          setAnswered((now) => [...now.filter((each) => each.asks !== asks), question]);
          onPick(answer);
        };
        return asks === "numbers" ? (
          <Question<CsvNumbers>
            key={asks}
            title={t("imports.howMuch", { example })}
            value={picks.numbers}
            answers={(["point", "comma"] as const).map((way) => ({
              way,
              words: numberMeant(example, way, today),
            }))}
            onAnswer={(numbers) => keep({ numbers })}
          />
        ) : (
          <Question<CsvDays>
            key={asks}
            title={t("imports.whichDay", { example })}
            value={picks.days}
            answers={(["day", "month"] as const).map((way) => ({
              way,
              words: dayInWords(dayIn(example, way, today)!),
            }))}
            onAnswer={(days) => keep({ days })}
          />
        );
      })}
    </div>
  );
}

/** A cell read one of the two ways, as its column would show it: "1.200,00 €" or "1,20 €". */
function numberMeant(cell: string, way: CsvNumbers, today: Day): string {
  const column = { type: "number", look: lookOf([cell]) } as const;
  const read = readValue(column, plainNumber(cell, way) ?? "", today);
  return "value" in read ? valueInWords(column, read.value) : cell;
}

function Question<Way extends string>({
  title,
  value,
  answers,
  onAnswer,
}: {
  title: string;
  value: Way | undefined;
  answers: readonly { way: Way; words: string }[];
  onAnswer: (way: Way) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium wrap-anywhere text-strong">{title}</p>
      <RadioGroup<Way>
        aria-label={title}
        // Without one it has none picked, and is the same field once it has.
        value={value ?? ("" as Way)}
        onValueChange={onAnswer}
        className="flex-row flex-wrap"
      >
        {answers.map(({ way, words }) => (
          <RadioGroupItem key={way} value={way} className="mr-3">
            {words}
          </RadioGroupItem>
        ))}
      </RadioGroup>
    </div>
  );
}

/** How the file is laid out and writes things, as Loom sees it, to put right. */
export function HowItIsRead({
  table,
  plan,
  picks,
  onPick,
  onRead,
}: Asks & {
  table: CsvTable;
  onRead: (how: Pick<CsvPicks, "delimiter" | "namesIn">) => void;
}) {
  const { numbers, days } = plan.written;
  const lines = table.start.map(({ line, cells }) => ({
    id: String(line),
    name: t("imports.line", {
      line,
      cells: cells.filter((cell) => cell.trim() !== "").join(", "),
    }),
  }));
  const has = (type: "number" | "date") => plan.shown.some((each) => each.type === type);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Said words={t("imports.namesIn")}>
        <Picker
          label={t("imports.namesInWhich")}
          now={table.namesIn === null ? "none" : String(table.namesIn)}
          words={
            table.namesIn === null
              ? t("imports.noLine")
              : t("imports.inLine", { line: table.namesIn })
          }
          choices={[...lines, { id: "none", name: t("imports.noneHas") }]}
          onPick={(id) => onRead({ namesIn: id === "none" ? null : Number(id) })}
        />
      </Said>
      <Said words={t("imports.between")}>
        <Picker
          label={t("imports.between")}
          now={table.delimiter}
          choices={([",", ";", "\t", "|"] as const).map((id) => ({ id, name: delimiterName(id) }))}
          onPick={(delimiter) => onRead({ delimiter })}
        />
      </Said>
      {numbers && has("number") && !picks.numbers && (
        <Said words={t("imports.numbersLike")}>
          <Picker
            label={t("imports.numbersLike")}
            now={numbers}
            choices={(["comma", "point"] as const).map((id) => ({ id, name: numberExamples[id] }))}
            onPick={(way) => onPick({ numbers: way })}
          />
        </Said>
      )}
      {days && has("date") && !picks.days && (
        <Said words={t("imports.daysLike")}>
          <Picker
            label={t("imports.daysLike")}
            now={days}
            choices={(["day", "month"] as const).map((id) => ({ id, name: dayExamples[id] }))}
            onPick={(way) => onPick({ days: way })}
          />
        </Said>
      )}
    </div>
  );
}

const Said = ({ words, children }: { words: string; children: ReactNode }) => (
  <span className="flex min-w-0 items-center gap-1.5">
    <span className="shrink-0 text-muted-foreground">{words}</span>
    {children}
  </span>
);

/** By which columns a row is there already. */
export function SameRows({
  table,
  plan: { targets },
  picks,
  onPick,
}: {
  table: CsvTable;
  plan: CsvPlan;
  picks: CsvPicks;
  onPick: (sameBy: number[]) => void;
}) {
  const compared = comparedIn(targets, picks.sameBy);
  return (
    <Part title={t("imports.sameWhen")}>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5">
        {targets.map((to, column) =>
          to === null ? null : (
            <Checkbox
              key={table.names[column]}
              checked={compared.includes(column)}
              onCheckedChange={(on) =>
                onPick(
                  on
                    ? [...compared, column].toSorted((a, b) => a - b)
                    : compared.filter((each) => each !== column),
                )
              }
            >
              {table.names[column]}
            </Checkbox>
          ),
        )}
      </div>
      {compared.length === 0 && <p className="text-muted-foreground">{t("imports.allNew")}</p>}
    </Part>
  );
}

const misfitsAtFirst = 5;
/** Nobody reads more of them, and the window would take long to show thousands. */
const mostMisfits = 200;

/** The values that don't fit, each by its line, and what becomes of them. */
export function Misfits({
  table,
  plan: { misfits },
  picks,
  onPick,
}: {
  table: CsvTable;
  plan: CsvPlan;
  picks: CsvPicks;
  onPick: (misfits: NonNullable<CsvPicks["misfits"]>) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = misfits.slice(0, all ? mostMisfits : misfitsAtFirst);
  return (
    <Part title={misfitsCounted(misfits.length)}>
      <RadioGroup<NonNullable<CsvPicks["misfits"]>>
        aria-label={t("imports.whatBecomes")}
        value={picks.misfits ?? "empty"}
        onValueChange={onPick}
        className="flex-row flex-wrap"
      >
        <RadioGroupItem value="empty" className="mr-3">
          {t("imports.leaveEmpty")}
        </RadioGroupItem>
        <RadioGroupItem value="leave-out">{t("imports.leaveOut")}</RadioGroupItem>
      </RadioGroup>
      <ul aria-label={t("imports.misfits")} className="flex flex-col gap-1">
        {shown.map(({ line, column, cell, trouble }) => (
          <li key={`${line}:${column}`} tabIndex={-1} className="wrap-anywhere outline-none">
            <span className="text-muted-foreground tabular-nums">
              {t("imports.lineNumber", { line: withCommas(line) })}
            </span>{" "}
            {t("imports.misfit", {
              column: table.names[column]!,
              cell: cell.length > 60 ? `${cell.slice(0, 60)}…` : cell,
            })}{" "}
            <span className="text-muted-foreground">{trouble}</span>
          </li>
        ))}
      </ul>
      <ShowMore
        more={all ? 0 : Math.min(misfits.length, mostMisfits) - shown.length}
        onShow={() => setAll(true)}
        inLine
      />
      {all && misfits.length > mostMisfits && (
        <p className="text-muted-foreground">
          {t("imports.andMore", { many: withCommas(misfits.length - mostMisfits) })}
        </p>
      )}
    </Part>
  );
}
