import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor } from "storybook/test";
import { body, gardenJobs, phone, rowTitles, table } from "../../.storybook/database-story.ts";
import type { Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";

// A row's title, changed where it stands: in a table and in a list.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
});

const title = (canvas: Canvas, name: string) => canvas.findByRole("link", { name });
const field = (canvas: Canvas, name: string) => canvas.findByRole("textbox", { name });

/** The pencil shows under the pointer, and Enter keeps what is typed. */
export const ByThePencil = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(
      canvas.getByRole("button", { name: "Rename Mend the fence", hidden: true }),
    );
    await expect(await field(canvas, "Title of Mend the fence")).toHaveFocus();
    await userEvent.keyboard("Mend the gate{Enter}");
    await waitFor(async () => expect(await title(canvas, "Mend the gate")).toHaveFocus());
    await expect(rowTitles(canvas)).toHaveLength(10);
  },
});

/** F2 on the title does the same: Esc leaves it as it was, and Tab goes on to the row's first value. */
export const ByF2 = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard("{F2}Something else{Escape}");
    await expect(await title(canvas, "Mend the fence")).toHaveFocus();
    await userEvent.keyboard("{F2}Mend the gate{Tab}");
    await expect(await title(canvas, "Mend the gate")).toBeVisible();
    await expect(document.activeElement).toHaveAccessibleName(/ of Mend the gate/);
    // As it stands while it is typed.
    (await title(canvas, "Mend the gate")).focus();
    await userEvent.keyboard("{F2}");
    await expect(await field(canvas, "Title of Mend the gate")).toHaveValue("Mend the gate");
  },
});

/** One that the server refuses has its old title again, and says so. */
export const Refused = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.page.update.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The disk is full.")),
    });
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard("{F2}Mend the gate{Enter}");
    const said = await body().findByText("Couldn't rename “Mend the fence”");
    await waitFor(() => expect(said).toBeVisible());
    await expect(body().getByText(/“Mend the gate” wasn't kept\./)).toBeVisible();
    await expect(await title(canvas, "Mend the fence")).toBeVisible();
  },
});

/** On a phone, by "Rename" in the row's "…". */
export const OnAPhone = meta.story({
  ...gardenJobs(),
  globals: { language: "de-DE", ...phone },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Mehr für Mend the fence" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Umbenennen" }));
    const typed = await field(canvas, "Titel von Mend the fence");
    await waitFor(() => expect(typed).toHaveFocus());
    await userEvent.keyboard("Das Tor reparieren");
    await expect(typed).toHaveValue("Das Tor reparieren");
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});
