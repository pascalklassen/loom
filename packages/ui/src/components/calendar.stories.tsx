import { useState, type ComponentProps } from "react";
import { expect, fn, waitFor } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import { Calendar } from "./calendar.tsx";

const pick = fn();

/** A month in December 2026, the 15th being today. */
function Month({
  value = null,
  at: start,
  ...more
}: { value?: string | null; at?: string } & Pick<
  ComponentProps<typeof Calendar>,
  "until" | "marks" | "action" | "shows"
>) {
  const [at, setAt] = useState(start ?? value ?? "2026-12-15");
  return (
    <Calendar
      value={value}
      today="2026-12-15"
      at={at}
      onAt={setAt}
      onPick={pick}
      className="w-72 max-w-full"
      {...more}
    />
  );
}

const meta = preview.meta({
  render: () => <Month />,
  beforeEach: () => void pick.mockClear(),
});

/** No day is picked: it is at today. */
export const Today = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("table", { name: "December 2026" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Tuesday, 15 December 2026" })).toHaveAttribute(
      "aria-current",
      "date",
    );
  },
});

/** A day that is picked, with today in another place. */
export const Picked = meta.story({
  render: () => <Month value="2026-12-28" />,
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("button", { name: "Monday, 28 December 2026" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(canvas.getByRole("button", { name: "Friday, 1 January 2027" }));
    await expect(pick).toHaveBeenCalledOnce();
    await expect(pick).toHaveBeenLastCalledWith("2027-01-01");
  },
});

/** From one day to another: both are picked, and the days between them are tinted. */
export const FromTo = meta.story({
  render: () => <Month value="2026-12-14" until="2026-12-23" />,
  play: async ({ canvas }) => {
    for (const name of ["Monday, 14 December 2026", "Wednesday, 23 December 2026"]) {
      await expect(canvas.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    }
  },
});

/** The arrows go from day to day, into another month too, and Enter picks. */
export const ByTheArrows = meta.story({
  render: () => <Month at="2026-12-28" />,
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "Monday, 28 December 2026" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Monday, 4 January 2027" })).toHaveFocus(),
    );
    await expect(canvas.getByRole("table", { name: "January 2027" })).toBeVisible();
    await userEvent.keyboard("{PageDown}{End}{ArrowLeft}{Enter}");
    await expect(pick).toHaveBeenCalledOnce();
    await expect(pick).toHaveBeenLastCalledWith("2027-02-06");
  },
});

/** The month after, by its button: from the 31st it goes to that month's last day. */
export const TheMonthAfter = meta.story({
  render: () => <Month at="2027-01-31" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "The month after" }));
    await expect(canvas.getByRole("table", { name: "February 2027" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Sunday, 28 February 2027" })).toHaveAttribute(
      "tabindex",
      "0",
    );
  },
});

const onDays: Record<string, string> = { "2026-12-15": "1 row", "2026-12-22": "3 rows" };

/** A mark under each day that has something on it, which its name says too, and a button of one's own. */
export const WithMarks = meta.story({
  render: () => (
    <Month
      value="2026-12-22"
      marks={(day) => onDays[day] ?? null}
      action={
        <Button variant="ghost" size="sm">
          Today
        </Button>
      }
    />
  ),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("button", { name: /^Tuesday, 22 December 2026.*3 rows/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("button", { name: "Today" })).toBeVisible();
  },
});

/** Each day is a thumb's height. */
export const OnAPhone = meta.story({
  render: () => <Month value="2026-12-28" />,
  globals: { viewport: { value: "phone" } },
});

/** One week, where the hours of its days need the room. The buttons go from week to week. */
export const OneWeek = meta.story({
  render: () => <Month shows="week" value="2026-12-15" />,
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getAllByRole("button", { name: /December 2026/ })).toHaveLength(7);
    await userEvent.click(canvas.getByRole("button", { name: "The week after" }));
    await expect(canvas.getByRole("button", { name: "Tuesday, 22 December 2026" })).toBeVisible();
    canvas.getByRole("button", { name: "Tuesday, 22 December 2026" }).focus();
    await userEvent.keyboard("{ArrowUp}");
    await expect(canvas.getByRole("button", { name: "Tuesday, 15 December 2026" })).toHaveFocus();
  },
});
