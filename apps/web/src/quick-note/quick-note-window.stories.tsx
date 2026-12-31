import type { QuickNoteAnswer } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within, type userEvent as user } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import type { Loaded } from "../../.storybook/page-story.ts";
import { pressEsc } from "../../.storybook/press-esc.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { dailyNotesQuery } from "../daily-notes/daily-notes-query.ts";
import { seedDailyNotes } from "../daily-notes/daily-notes-samples.ts";
import { host } from "../host.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { seedTaskDatabases, writeQuickNote } from "./quick-note-samples.ts";
import { useQuickNote } from "./quick-note-store.ts";
import { QuickNoteWindow } from "./quick-note-window.tsx";

// The desktop app's small window, at the size it opens with
// (apps/desktop/src/main/quick-note-placing.ts).

/** What the server was sent. */
const write = fn();
const close = fn();

const meta = preview.meta({
  component: QuickNoteWindow,
  globals: { viewport: { value: "quick-note" } },
  parameters: {
    layout: "fullscreen",
    viewport: {
      options: {
        "quick-note": {
          name: "Quick note window",
          styles: { width: "520px", height: "440px" },
          type: "desktop",
        },
      },
    },
  },
  beforeEach: [
    seeded(seedSidebar),
    seeded((queryClient) => seedDailyNotes(queryClient)),
    seeded((queryClient) => seedTaskDatabases(queryClient)),
    ({ loaded }: { loaded: Loaded }) => {
      const queryClient = loaded.queryClient as QueryClient;
      write.mockReset();
      write.mockImplementation(async (note) => writeQuickNote(queryClient, note));
      queryClient.setMutationDefaults(orpc.quickNote.write.mutationKey(), {
        mutationFn: async (note) => write(note) as Promise<QuickNoteAnswer>,
      });
    },
    // As its page says of itself (quick-note.html).
    () => {
      document.documentElement.toggleAttribute("data-small-window", true);
      return () => document.documentElement.removeAttribute("data-small-window");
    },
    () => {
      close.mockReset();
      const browsers = host.quickNoteWindow;
      host.quickNoteWindow = { painted: fn(), close };
      return () => {
        host.quickNoteWindow = browsers;
      };
    },
  ],
});

const note = "Ask the landlord about the bike cellar";

/** As it opens: the field has the focus, and only then does the window show. */
export const Empty = meta.story({
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByRole("textbox", { name: "Note" })).toHaveFocus());
    await waitFor(() =>
      expect(host.quickNoteWindow.painted).toHaveBeenCalledWith(
        expect.stringMatching(/^#[0-9a-f]{6}$/),
      ),
    );
  },
});

/** Ctrl+Enter saves and closes. Nothing of it is left for the next time. */
export const SavingCloses = meta.story({
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Note" });
    await userEvent.type(field, `${note}{Control>}{Enter}{/Control}`);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    await expect(write).toHaveBeenCalledOnce();
    const next = canvas.getByRole("textbox", { name: "Note" });
    await expect(next).toHaveValue("");
    await expect(next).toHaveFocus();
    await expect(canvas.queryByRole("status")).toBeNull();
  },
});

/** Esc closes and keeps the words for the next time; so does the button. */
export const Closing = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Note" }), note);
    pressEsc();
    await expect(close).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Close" }));
    await expect(close).toHaveBeenCalledTimes(2);
    const field = canvas.getByRole("textbox", { name: "Note" });
    await expect(field).toHaveValue(note);
    await waitFor(() => expect(field).toHaveFocus());
    await expect(write).not.toHaveBeenCalled();
  },
});

/** Many words scroll in the field, and the bar stays in sight. */
export const ManyLines = meta.story({
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Note" });
    await userEvent.click(field);
    await userEvent.paste(Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join("\n"));
    await expect(field.scrollHeight).toBeGreaterThan(field.clientHeight);
    const { bottom } = canvas.getByRole("button", { name: "Save" }).getBoundingClientRect();
    await expect(bottom).toBeLessThan(innerHeight);
  },
});

/** Whether all of the due date's panel shows, from its field to the month's last day. */
async function showsAll(panel: HTMLElement): Promise<void> {
  const days = within(panel).getAllByRole("button", { name: /^\w+day, \d+ / });
  await waitFor(() =>
    expect(days.at(-1)!.getBoundingClientRect().bottom).toBeLessThan(
      panel.getBoundingClientRect().bottom,
    ),
  );
  const { top, bottom } = panel.getBoundingClientRect();
  await expect(top).toBeGreaterThanOrEqual(0);
  await expect(bottom).toBeLessThanOrEqual(innerHeight);
  await expect(panel.scrollHeight).toBe(panel.clientHeight);
}

/**
 * The calendar has room over the box's bar, as on a computer: no sheet over the Task's
 * words, and those in its type size. Esc closes that first, then the window.
 */
export const ATaskWithADate = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Task" }));
    await userEvent.type(canvas.getByRole("textbox", { name: "Task" }), "Hand over the keys");
    await userEvent.click(canvas.getByRole("button", { name: "Due date: No date" }));
    const panel = await screen.findByRole("dialog", { name: "Due date" });
    await showsAll(panel);
    await expect(within(panel).queryByRole("button", { name: "Close Due date" })).toBeNull();
    await expect(panel.getBoundingClientRect().width).toBeLessThan(320);
    const words = getComputedStyle(canvas.getByRole("textbox", { name: "Task", hidden: true }));
    await expect(words.fontSize).toBe("15px");
  },
});
/** The tallest a month gets: six weeks. */
export const ADateInALongMonth = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Note" }), "Hand over the keys");
    useQuickNote.setState({ as: "task", due: "2027-05-31" });
    await userEvent.click(await canvas.findByRole("button", { name: /^Due date/ }));
    const panel = await screen.findByRole("dialog", { name: "Due date" });
    await expect(within(panel).getByText("May 2027")).toBeVisible();
    await showsAll(panel);
  },
});

/** A row's fields stand over the bar, and what there is no room for scrolls. */
export const ARow = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Row" }));
    await userEvent.type(canvas.getByRole("textbox", { name: "Row" }), "Fern");
    await userEvent.type(canvas.getByRole("textbox", { name: "Height" }), "12,50");
    await expect(canvas.getByRole("button", { name: "Planted: Today" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Save" })).toBeVisible();
  },
});

export const EscInTheCalendar = meta.story({
  play: async (story) => {
    await ATaskWithADate.input.play!(story);
    pressEsc();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(close).not.toHaveBeenCalled();
    pressEsc();
    await expect(close).toHaveBeenCalledOnce();
  },
});

/** The first time it asks, and stays until that is answered. */
export const TheFirstQuestion = meta.story({
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(dailyNotesQuery.queryKey, { databaseId: null, todaysId: null }),
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Note" }), note);
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(
      await canvas.findByRole("region", { name: "Which Project keeps your daily notes?" }),
    ).toBeVisible();
    await expect(close).not.toHaveBeenCalled();
  },
});

export const TheFirstQuestionWithoutAProject = meta.story({
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(dailyNotesQuery.queryKey, { databaseId: null, todaysId: null });
    queryClient.setQueryData(projectsQuery.queryKey, []);
  }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Note" }), note);
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(
      await canvas.findByRole("textbox", { name: "What is your first Project called?" }),
    ).toBeVisible();
  },
});

/** Its words were sent, and the answer is still to come. */
async function saving(field: HTMLElement, userEvent: Pick<typeof user, "type">) {
  const answer = Promise.withResolvers<QuickNoteAnswer>();
  write.mockReturnValueOnce(answer.promise);
  await userEvent.type(field, `${note}{Control>}{Enter}{/Control}`);
  await waitFor(() => expect(useQuickNote.getState().saving).toBe(true));
  return answer;
}

/** It says why and stays, with the words. */
export const NotSaved = meta.story({
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Note" });
    const answer = await saving(field, userEvent);
    answer.reject(new TypeError("Failed to fetch"));
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      /^Couldn't save it: Loom can't be reached\.$/,
    );
    await expect(field).toHaveValue(note);
    await expect(close).not.toHaveBeenCalled();
  },
});

/** Esc needn't wait for the answer. The next opening says that it was saved, once. */
export const ClosedWhileItIsSaved = meta.story({
  play: async ({ canvas, userEvent, loaded }) => {
    const answer = await saving(canvas.getByRole("textbox", { name: "Note" }), userEvent);
    pressEsc();
    await expect(close).toHaveBeenCalledOnce();
    answer.resolve(writeQuickNote(loaded.queryClient as QueryClient, { text: note, task: null }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Saved to today");
    const field = canvas.getByRole("textbox", { name: "Note" });
    await expect(field).toHaveValue("");
    await waitFor(() => expect(field).toHaveFocus());
    await expect(close).toHaveBeenCalledOnce();
  },
});
/** The next one closes it as ever. */
export const AnotherAfterThat = meta.story({
  play: async (story) => {
    await ClosedWhileItIsSaved.input.play!(story);
    const { canvas, userEvent } = story;
    const field = canvas.getByRole("textbox", { name: "Note" });
    await userEvent.type(field, "Another{Control>}{Enter}{/Control}");
    await waitFor(() => expect(close).toHaveBeenCalledTimes(2));
    await expect(canvas.queryByRole("status")).toBeNull();
  },
});
export const ClosedAndNotSaved = meta.story({
  play: async ({ canvas, userEvent }) => {
    const answer = await saving(canvas.getByRole("textbox", { name: "Note" }), userEvent);
    await userEvent.click(canvas.getByRole("button", { name: "Close" }));
    await expect(close).toHaveBeenCalledOnce();
    answer.reject(new TypeError("Failed to fetch"));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Couldn't save it");
    await expect(canvas.getByRole("textbox", { name: "Note" })).toHaveValue(note);
  },
});
