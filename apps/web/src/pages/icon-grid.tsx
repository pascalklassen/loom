// The signs to pick from in the panel for icons: close together under the names of their
// sections, and under the grid a bar with a sign for each section, which leads there. There
// are thousands, so only the rows in sight are drawn.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { thumb, touchSized } from "@loom/ui/lib/touch";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import type { Listed, Section } from "./icon-words.ts";
import { DrawnIcon } from "./page-icon.tsx";

const mostInARow = 12;
/** Under a mouse, in px. A finger has a thumb's height, and as many as fit. */
const cell = 32;
const headingHeight = 28;
/** How many rows above and below those in sight are drawn already. */
const ahead = 5;

/** A section's name, or a row of signs. */
interface Row {
  section: Section | null;
  top: number;
  height: number;
  /** Null is the section's name. */
  signs: readonly Listed[] | null;
  /** How many signs stand before it. */
  before: number;
}

function rowsOf(
  sections: readonly Section[],
  found: readonly Listed[] | null,
  { columns, height }: { columns: number; height: number },
): Row[] {
  const rows: Row[] = [];
  let top = 0;
  let before = 0;
  const add = (section: Section | null, listed: readonly Listed[]) => {
    for (let at = 0; at < listed.length; at += columns) {
      const signs = listed.slice(at, at + columns);
      rows.push({ section, top, height, signs, before });
      top += height;
      before += signs.length;
    }
  };
  if (found) add(null, found);
  else {
    for (const section of sections) {
      rows.push({ section, top, height: headingHeight, signs: null, before });
      top += headingHeight;
      add(section, section.listed);
    }
  }
  return rows;
}

export interface IconGridHandle {
  /** Puts the focus on the sign where the arrows were last, at first on the first one. */
  focus: () => void;
}

export function IconGrid({
  label,
  sections,
  found,
  none,
  onPick,
  onSection,
  onLeave,
  children,
  ref,
}: {
  label: string;
  sections: readonly Section[];
  /** What was searched for, without the sections; null while nothing is. */
  found: readonly Listed[] | null;
  /** What stands here when nothing was found. */
  none: string;
  onPick: (sign: string) => void;
  /** A section is asked for: the search ends. */
  onSection: () => void;
  /** Up from the first row. */
  onLeave: () => void;
  /** Draws a sign. */
  children: (sign: string) => ReactNode;
  ref?: Ref<IconGridHandle>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [cells, setCells] = useState({ columns: mostInARow, height: cell });
  const rows = useMemo(() => rowsOf(sections, found, cells), [sections, found, cells]);
  /** The first row in sight, and the first below it. */
  const [seen, setSeen] = useState({ from: 0, to: 0 });
  // The one Tab stop; the arrows move it.
  const [active, setActive] = useState(0);
  const takesFocus = useRef(false);
  // Pressed in the bar, a section stays the one that shows until the person scrolls on: the
  // last ones are too short to come up to the top.
  const [asked, setAsked] = useState<Section | null>(null);

  const look = useEffectEvent(() => {
    const { scrollTop, clientHeight } = scroller.current!;
    // A part of a pixel is no row in sight.
    const from = rows.findIndex((row) => row.top + row.height > scrollTop + 1);
    const below = rows.findIndex((row) => row.top >= scrollTop + clientHeight);
    const to = below === -1 ? rows.length : below;
    setSeen((was) => (was.from === from && was.to === to ? was : { from, to }));
  });
  useLayoutEffect(() => {
    const element = scroller.current!;
    const observer = new ResizeObserver(() => {
      const height = touchSized() ? thumb : cell;
      const columns = touchSized()
        ? Math.max(1, Math.min(mostInARow, Math.floor(element.clientWidth / thumb)))
        : mostInARow;
      setCells((was) =>
        was.columns === columns && was.height === height ? was : { columns, height },
      );
      look();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Another search starts at the top.
  const [shown, setShown] = useState(found);
  if (shown !== found) {
    setShown(found);
    setActive(0);
  }
  useLayoutEffect(() => {
    scroller.current!.scrollTop = 0;
  }, [found]);
  useLayoutEffect(() => {
    const row = asked && rows.find(({ section }) => section === asked);
    if (row) scroller.current!.scrollTop = row.top;
    look();
  }, [asked, rows]);

  const focusOn = (at: number) =>
    scroller.current!.querySelector<HTMLElement>(`[data-at="${at}"]`)?.focus();
  useImperativeHandle(ref, () => ({ focus: () => focusOn(active) }));
  useLayoutEffect(() => {
    if (takesFocus.current) focusOn(active);
    takesFocus.current = false;
  }, [active]);

  const move = (event: KeyboardEvent) => {
    const signRows = rows.filter(({ signs }) => signs);
    const at = signRows.findIndex(({ signs, before }) => active < before + signs!.length);
    const upOrDown = (row: Row | undefined) =>
      row && row.before + Math.min(active - signRows[at]!.before, row.signs!.length - 1);
    const to = {
      ArrowLeft: active - 1,
      ArrowRight: active + 1,
      ArrowUp: upOrDown(signRows[at - 1]),
      ArrowDown: upOrDown(signRows[at + 1]),
    }[event.key];
    if (to === undefined) {
      if (event.key !== "ArrowUp") return;
      event.preventDefault();
      onLeave();
      return;
    }
    event.preventDefault();
    const last = signRows.at(-1)!;
    if (to < 0 || to >= last.before + last.signs!.length) return;
    takesFocus.current = true;
    setAsked(null);
    setActive(to);
  };

  const current = found ? null : (asked ?? rows[seen.from]?.section ?? null);
  const isDrawn = (row: Row, index: number) =>
    (index >= seen.from - ahead && index < seen.to + ahead) ||
    // The one with the focus stays, however far it is scrolled away.
    (row.signs !== null && active >= row.before && active < row.before + row.signs.length);
  const drawnRows = rows.filter(isDrawn);
  const height = rows.reduce((sum, row) => sum + row.height, 0);

  return (
    <>
      <div
        ref={scroller}
        role="group"
        aria-label={label}
        aria-busy={sections.length === 0}
        className="-mx-1 -mt-1 h-72 min-h-22 scroll-room-1 overflow-y-auto pt-1 pl-1"
        onScroll={() => look()}
        onWheel={() => setAsked(null)}
        onPointerDown={() => setAsked(null)}
        onTouchMove={() => setAsked(null)}
        onKeyDown={move}
      >
        {found?.length === 0 ? (
          <p className="px-1 py-3 text-row text-muted-foreground">{none}</p>
        ) : (
          <div className="relative" style={{ height }}>
            {drawnRows.map((row) => (
              <div
                key={row.top}
                className={cn(
                  "absolute inset-x-0",
                  row.signs
                    ? "grid"
                    : "flex items-center px-1 text-xs font-medium text-muted-foreground",
                )}
                style={{
                  top: row.top,
                  height: row.height,
                  gridTemplateColumns: `repeat(${cells.columns}, minmax(0, 1fr))`,
                }}
              >
                {row.signs?.map(({ sign, called }, column) => (
                  <Button
                    key={sign}
                    variant="ghost"
                    size="emoji"
                    data-at={row.before + column}
                    aria-label={called}
                    title={called}
                    tabIndex={row.before + column === active ? 0 : -1}
                    onFocus={() => setActive(row.before + column)}
                    onClick={() => onPick(sign)}
                  >
                    {children(sign)}
                  </Button>
                )) ?? row.section?.name}
              </div>
            ))}
          </div>
        )}
      </div>
      <SectionBar
        sections={sections}
        current={current}
        onPick={(section) => {
          onSection();
          setAsked(section);
          setActive(rows.find((row) => row.section === section)?.before ?? 0);
        }}
      />
    </>
  );
}

/** The room an arrow at an end of the bar takes, in px. */
const arrow = 26;

/** A sign for each section, side by side. Under a mouse an arrow at either end goes on to more. */
function SectionBar({
  sections,
  current,
  onPick,
}: {
  sections: readonly Section[];
  /** The one in sight; null while a search shows. */
  current: Section | null;
  onPick: (section: Section) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [goesOn, setGoesOn] = useState({ before: false, after: false });
  const look = () => {
    const { scrollLeft, scrollWidth, clientWidth } = strip.current!;
    const before = scrollLeft > 1;
    const after = scrollWidth - clientWidth - scrollLeft > 1;
    setGoesOn((was) => (was.before === before && was.after === after ? was : { before, after }));
  };
  useLayoutEffect(() => {
    const observer = new ResizeObserver(look);
    observer.observe(strip.current!);
    return () => observer.disconnect();
  }, []);

  // The one in sight is in sight here too.
  const key = current?.key;
  useLayoutEffect(() => {
    const { scrollLeft, clientWidth } = strip.current!;
    const button = strip.current!.querySelector<HTMLElement>("[aria-pressed=true]");
    if (button) {
      const left = button.offsetLeft;
      const right = left + button.offsetWidth;
      if (left < scrollLeft + arrow || right > scrollLeft + clientWidth - arrow) {
        strip.current!.scrollLeft = left - (clientWidth - button.offsetWidth) / 2;
      }
    }
    look();
  }, [key, sections]);

  const onwards = (by: 1 | -1) => () => {
    const element = strip.current!;
    element.scrollBy({ left: by * (element.clientWidth - 2 * arrow), behavior: "smooth" });
  };
  const stop = Math.max(0, current ? sections.indexOf(current) : 0);
  return (
    <div className="relative -mx-2.5 -mb-1 shrink-0 border-t px-1.5 pt-1.5">
      <div
        ref={strip}
        role="toolbar"
        aria-label={t("pages.icons.categories")}
        className="relative flex gap-0.5 overflow-hidden touch:overflow-x-auto"
        onScroll={look}
        onWheel={({ deltaX, deltaY }) => {
          strip.current!.scrollLeft += deltaX || deltaY;
        }}
        onKeyDown={(event) => {
          const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (by === undefined) return;
          event.preventDefault();
          const buttons = [...event.currentTarget.querySelectorAll("button")];
          buttons[buttons.indexOf(event.target as HTMLButtonElement) + by]?.focus();
        }}
      >
        {sections.map((section, index) => (
          <Button
            key={section.key}
            variant="section"
            size="icon-sm"
            aria-label={section.name}
            title={section.name}
            aria-pressed={section === current}
            tabIndex={index === stop ? 0 : -1}
            onClick={() => onPick(section)}
          >
            <DrawnIcon name={section.sign} />
          </Button>
        ))}
      </div>
      {goesOn.before && (
        <BarArrow label={t("pages.icons.earlier")} className="left-1.5" onClick={onwards(-1)}>
          <ChevronLeft aria-hidden />
        </BarArrow>
      )}
      {goesOn.after && (
        <BarArrow label={t("pages.icons.more")} className="right-1.5" onClick={onwards(1)}>
          <ChevronRight aria-hidden />
        </BarArrow>
      )}
    </div>
  );
}

/** Over the last sign in sight at that end. The arrow keys do the same, so Tab goes past it. */
function BarArrow({
  label,
  className,
  onClick,
  children,
}: {
  label: string;
  className: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <div className={cn("absolute bottom-0 bg-popover py-0.5 touch:hidden", className)}>
      <Button
        variant="ghost"
        size="icon-xs"
        tabIndex={-1}
        aria-label={label}
        title={label}
        onClick={onClick}
      >
        {children}
      </Button>
    </div>
  );
}
