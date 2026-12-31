import type { Page } from "@loom/contract";
import type { PageDoc } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import type { Node } from "@tiptap/pm/model";
import { expect, screen, waitFor, within } from "storybook/test";
import { caretAfter, copied, listIsGone, offered, paste } from "../../.storybook/link-story.ts";
import {
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedToday } from "../databases/database-samples.ts";
import { dated, docOf, heading, line, lineWith, pageIds, samplePage } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Dates and reminders in a Page's text: made with "@" and with "/", and changed in their
// panel. In the stories it is Tuesday, 15 December 2026.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const today = samplePage("9d000000-0000-4000-8000-0000000000d1", "Todays harvest", 30);

function writing(doc: PageDoc, more: Page[] = []) {
  const story = writingOn(page, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      seedToday(queryClient);
      queryClient.setQueryData(pagesQuery.queryKey, [page, ...more]);
      return undo;
    },
  };
}
const phone = { viewport: { value: "phone" } };

/** The text the server has: words, and each Date by its value in <>. */
const written = (loaded: Loaded) => {
  const of = (node: Node): string =>
    node.isText
      ? node.text!
      : node.type.name === "date"
        ? `<${node.attrs["value"]}>`
        : node.children.map(of).join("");
  return serverOf(loaded, page.id).doc.children.map(of);
};
const date = (canvas: Canvas, name: string) => canvas.findByRole("button", { name });
const panel = async () => within(await screen.findByRole("dialog", { name: "Date" }));

/** As they are read: a day by its name, a time, a span, and a bell where it reminds. */
export const InALine = meta.story({
  ...writing(
    docOf(
      heading(1, "This week"),
      lineWith("Sow the garlic ", dated("2026-12-15"), ", then rest."),
      lineWith("The seeds come ", dated("2026-12-16T14:30 -30m"), " by post."),
      lineWith("Away from ", dated("2026-12-18/2027-01-03"), "."),
    ),
  ),
  play: async ({ canvas }) => {
    await expect(await date(canvas, "Today")).toBeVisible();
    await expect(await date(canvas, "Friday to 3 Jan 2027")).toBeVisible();
    const reminds = await date(canvas, "Tomorrow, 14:30. Reminds 30 minutes before");
    await expect(reminds.innerText).toBe("Tomorrow, 14:30");
  },
});

/** "@" offers days beside Pages; one that is said in full comes first. */
export const Offered = meta.story({
  ...writing(docOf(line("Sow the garlic ")), [today]),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "garlic ");
    await userEvent.keyboard("@");
    await expect(await offered()).toEqual([
      "Todays harvest",
      "Today 15 Dec 2026",
      "Remind me: Tomorrow, 09:00 16 Dec 2026",
      "New Page in this Page",
    ]);
    await userEvent.keyboard("toda");
    await expect((await offered()).slice(0, 2)).toEqual(["Todays harvest", "Today 15 Dec 2026"]);
    await userEvent.keyboard("y");
    await expect((await offered()).slice(0, 2)).toEqual(["Today 15 Dec 2026", "Todays harvest"]);
  },
});

/** Enter puts it in, with a space to go on after. Undo takes it back. */
export const Put = meta.story({
  ...writing(docOf(line("Sow the garlic "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "garlic ");
    await userEvent.keyboard("@friday 14:30{Enter}sharp");
    await waitFor(() =>
      expect(written(loaded)).toEqual(["Sow the garlic <2026-12-18T14:30> sharp"]),
    );
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(written(loaded)[0]).toBe("Sow the garlic @friday 14:30"));
  },
});

/** Words for a reminder, as long as they are, are no sentence. */
export const RemindMe = meta.story({
  ...writing(docOf(line("Call Ada "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Ada ");
    await userEvent.keyboard("@remind me tomorrow at 9:15");
    await expect((await offered())[0]).toBe("Remind me: Tomorrow, 09:15 16 Dec 2026");
    await userEvent.keyboard("{Enter}");
    await listIsGone();
    await waitFor(() => expect(written(loaded)).toEqual(["Call Ada <2026-12-16T09:15 -0m> "]));
    await expect(await date(canvas, "Tomorrow, 09:15. Reminds at its time")).toBeVisible();
  },
});

/** What names no day is a sentence with an "@" in it. */
export const ASentence = meta.story({
  ...writing(docOf(line("See you "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "you ");
    await userEvent.keyboard("@today we all meet{Enter}There");
    await waitFor(() => expect(written(loaded)).toEqual(["See you @today we all meet", "There"]));
  },
});

/** From "/" its panel opens at once, for another day than today. */
export const FromTheList = meta.story({
  ...writing(docOf(line("Sow the garlic "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "garlic ");
    await userEvent.keyboard("/date{Enter}");
    const field = (await panel()).getByRole("textbox", { name: "Date" });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.keyboard("20 Dec{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await userEvent.keyboard("early");
    await waitFor(() => expect(written(loaded)).toEqual(["Sow the garlic <2026-12-20> early"]));
  },
});

/** A press opens its panel, where it gets a time and a reminder. */
export const Changed = meta.story({
  ...writing(docOf(lineWith("Sow the garlic ", dated("2026-12-15"), "."))),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await date(canvas, "Today"));
    const its = await panel();
    await userEvent.click(its.getByRole("button", { name: "Remind me" }));
    await waitFor(() =>
      expect(written(loaded)).toEqual(["Sow the garlic <2026-12-15 -0dT09:00>."]),
    );
    await expect(its.getByRole("group", { name: "Reminder" })).toBeVisible();
    const field = its.getByRole("textbox", { name: "Date" });
    await userEvent.clear(field);
    await userEvent.type(field, "18 Dec 10:00{Enter}");
    await waitFor(() =>
      expect(written(loaded)).toEqual(["Sow the garlic <2026-12-18T10:00 -0dT09:00>."]),
    );
  },
});

/** "No date" takes it out of the text. */
export const TakenOut = meta.story({
  ...writing(docOf(lineWith("Sow the garlic ", dated("2026-12-15"), "."))),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await date(canvas, "Today"));
    await userEvent.click((await panel()).getByRole("button", { name: "No date" }));
    await waitFor(() => expect(written(loaded)).toEqual(["Sow the garlic ."]));
  },
});

/** Copied, other programs get the whole day; pasted into a Page it is the same Date. */
export const Copied = meta.story({
  ...writing(docOf(lineWith("Sow ", dated("2026-12-16 -0dT09:00")), line("And "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "And ");
    await userEvent.keyboard("{Control>}a{/Control}");
    const data = await copied(canvas);
    await expect(data.getData("text/plain")).toBe("Sow 16 Dec 2026\n\nAnd ");
    await caretAfter(canvas, "And ");
    await paste(canvas, { "text/html": data.getData("text/html") });
    await waitFor(() =>
      expect(
        written(loaded).filter((each) => each.includes("<2026-12-16 -0dT09:00>")),
      ).toHaveLength(2),
    );
  },
});

/** On a phone its panel is a sheet. */
export const OnAPhone = meta.story({
  ...writing(docOf(lineWith("The seeds come ", dated("2026-12-16T14:30 -30m"), " by post."))),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await date(canvas, "Tomorrow, 14:30. Reminds 30 minutes before"));
    await expect((await panel()).getByRole("group", { name: "Reminder" })).toBeVisible();
  },
});

export const InGerman = meta.story({
  ...writing(docOf(lineWith("Knoblauch stecken ", dated("2026-12-15"), " "))),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await expect(await date(canvas, "Heute")).toBeVisible();
    await caretAfter(canvas, "stecken ");
    await userEvent.keyboard("@erinnere mich am Freitag");
    await expect((await screen.findAllByRole("option"))[0]).toHaveTextContent(
      "Erinnere mich: Freitag, 09:00",
    );
  },
});
