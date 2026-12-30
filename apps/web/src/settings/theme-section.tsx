// Settings → Theme: the ones Loom ships and the person's own, side by side.
// Under them, where the person's own files are and what is wrong in them.

import { numberFormat, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { hardToRead, readable } from "@loom/ui/lib/contrast";
import { newThemeFrom } from "@loom/ui/lib/new-theme";
import { shippedThemes } from "@loom/ui/lib/theme";
import { isOwnThemeId, type OwnTheme } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { Copy, TriangleAlert } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Around } from "../around.tsx";
import { Code, CodeSpans } from "../code/code-spans.tsx";
import { sayWithReason } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { copyText } from "../shell/copy-text.ts";
import { ShowMore } from "../shell/show-more.tsx";
import { themeOf } from "./look.ts";
import { insteadOf, useOwnThemes } from "./own-themes.ts";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

export function ThemeSection() {
  const picked = useSettings()?.theme;
  const own = useOwnThemes();
  const save = useSaveSettings();
  const files = (own ?? []).toSorted((a, b) => a.name.localeCompare(b.name));
  // Its file is gone; it stays the one that is picked until another is.
  const gone =
    picked !== undefined && own && isOwnThemeId(picked) && !own.some(({ id }) => id === picked)
      ? picked
      : null;
  const choices = [
    ...Object.entries(shippedThemes).map(([id, { name }]) => ({ id, name })),
    ...files.map(({ id, name }) => ({ id, name })),
    ...(gone ? [{ id: gone, name: gone.replace(/\.json$/, "") }] : []),
  ];
  const listed = files.filter((file) => file.id === picked || hasTrouble(file));
  return (
    <Section
      id="theme"
      title={t("settings.theme.title")}
      note={t("settings.theme.note")}
      action={<NewThemeButton />}
    >
      <div role="group" aria-labelledby="theme-label" className="flex flex-wrap gap-1">
        {choices.map(({ id, name }) => (
          <Button
            key={id}
            size="sm"
            variant="choice"
            className="max-w-full"
            aria-pressed={id === picked}
            onClick={() => save({ theme: id })}
          >
            <span className="truncate">{name}</span>
          </Button>
        ))}
      </div>
      {(gone !== null || listed.length > 0) && (
        <ul
          aria-label={t("settings.theme.yours")}
          className="flex flex-col divide-y rounded-xl shadow-card"
        >
          {gone && (
            <li className="px-4 py-3">
              <Trouble>
                <Around
                  text={(file) => t("settings.theme.gone", { file, instead: insteadOf(undefined) })}
                >
                  <Code>{gone}</Code>
                </Around>
              </Trouble>
            </li>
          )}
          {listed.map((file) => (
            <OwnThemeRow key={file.id} own={file} isPicked={file.id === picked} />
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Writes a file that starts from the theme that shows, and switches to it. */
function NewThemeButton() {
  const picked = useSettings()?.theme ?? "";
  const file = useOwnThemes()?.find(({ id }) => id === picked)?.theme;
  // The server switches to it, so it shows here as it does in every other Loom.
  const create = useMutation({
    ...orpc.theme.create.mutationOptions(),
    onError: (error) => sayWithReason(t("settings.theme.newFailed"), error),
  });
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={create.isPending}
      onClick={() => create.mutate(newThemeFrom(themeOf(picked, file)))}
    >
      {t("settings.theme.new")}
    </Button>
  );
}

const sides = ["light", "dark"] as const;
const hardIn = {
  light: () => t("settings.theme.hardInLight"),
  dark: () => t("settings.theme.hardInDark"),
};
const inTenths = numberFormat({ maximumFractionDigits: 1 });

/** What reads badly in a theme, on each side. */
const hardParts = ({ id, theme }: OwnTheme) =>
  theme === null
    ? []
    : sides
        .map((side) => ({ side, pairs: hardToRead(themeOf(id, theme), side) }))
        .filter(({ pairs }) => pairs.length > 0);

const hasTrouble = (own: OwnTheme) =>
  own.broken !== null || own.problems.length > 0 || hardParts(own).length > 0;

/** A theme of the person's own: where its file is, and each problem until it is fixed. */
function OwnThemeRow({ own, isPicked }: { own: OwnTheme; isPicked: boolean }) {
  const { name, path, broken, problems } = own;
  return (
    <li className="flex flex-col gap-3 px-4 py-3">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="text-row font-medium wrap-anywhere">{name}</h3>
          <p className="font-mono text-2xs text-muted-foreground">
            <PathParts path={path} />
          </p>
          <p className="text-row text-muted-foreground">
            {t("settings.theme.changeFile")}
            {isPicked && ` ${t("settings.theme.allFollow")}`}
          </p>
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("settings.theme.copyPathOf", { name })}
          title={t("settings.theme.copyPath")}
          onClick={() => copyText(path, "path")}
        >
          <Copy />
        </Button>
      </div>
      {broken && (
        <Trouble>
          {broken.line === null
            ? t("settings.theme.cantReadIt")
            : t("settings.theme.cantReadItAt", { line: broken.line })}{" "}
          <CodeSpans text={broken.message} />
          {(isPicked || own.theme !== null) && ` ${insteadOf(own)}`}
        </Trouble>
      )}
      {problems.length > 0 && (
        <Lines
          title={t("settings.theme.fallBack")}
          lines={problems.map(({ at, message }) => (
            <>
              <span className="font-mono wrap-anywhere">{at}</span>: <CodeSpans text={message} />
            </>
          ))}
        />
      )}
      {hardParts(own).map(({ side, pairs }) => (
        <Lines
          key={side}
          title={hardIn[side]()}
          lines={pairs.map((pair) =>
            t("settings.theme.tooLow", { ...pair, needed: inTenths(readable) }),
          )}
        />
      ))}
    </li>
  );
}

/** A path that goes on in a new line after a `/` or a `\`, and within a name only if that is too long. */
function PathParts({ path }: { path: string }) {
  return path.split(/(?<=[/\\])/).map((part, index) => (
    <span key={index} className="inline-block max-w-full wrap-anywhere">
      {part}
    </span>
  ));
}

function Trouble({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-row">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

const linesAtFirst = 6;

/** Problems of one kind, the first few until asked for all. */
function Lines({ title, lines }: { title: string; lines: ReactNode[] }) {
  const titleId = useId();
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, linesAtFirst);
  return (
    <div className="flex flex-col gap-1">
      <h4 id={titleId} className="flex items-center gap-2 text-row">
        <TriangleAlert aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        {title}
      </h4>
      <ul aria-labelledby={titleId} className="flex flex-col gap-1 pl-6">
        {shown.map((line, index) => (
          <li
            key={index}
            // "Show more" gives it the focus.
            tabIndex={-1}
            className="rounded-sm text-row text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {line}
          </li>
        ))}
      </ul>
      <ShowMore
        className="ml-3.5 touch:ml-2.5"
        more={lines.length - shown.length}
        onShow={() => setAll(true)}
      />
    </div>
  );
}
