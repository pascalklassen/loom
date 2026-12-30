import type { CrashOutcome, CrashReport } from "@loom/contract";
import { ORPCError } from "@orpc/client";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { CrashedLoom, CrashedPage } from "./crashed.tsx";

// What shows in place of a page that crashed, and of all of Loom, with what became of
// the report that is sent by itself.

const reported = fn<(report: CrashReport) => void>();
const reset = fn();
const ticket = { number: 217, url: "https://github.com/pascalklassen/loom/issues/217" };

const meta = preview.meta({
  component: CrashedPage,
  parameters: { layout: "fullscreen" },
  args: { error: new TypeError("Cannot read properties of null (reading 'from')"), reset },
});

/** The server answers one report after the other with these, and the last one from then on. */
const answering = (...outcomes: (CrashOutcome | "never" | "cut off")[]) =>
  seeded((queryClient: QueryClient) => {
    reported.mockReset();
    reset.mockReset();
    const left = [...outcomes];
    queryClient.setMutationDefaults(orpc.crash.report.mutationKey(), {
      mutationFn: async (report: unknown) => {
        reported(report as CrashReport);
        const outcome = left.length > 1 ? left.shift()! : left[0]!;
        if (outcome === "cut off") throw new TypeError("Failed to fetch");
        return outcome === "never" ? new Promise(() => {}) : outcome;
      },
    });
  });

/** The page alone crashed. The report went by itself, once, and leads to its issue. */
export const APage = meta.story({
  beforeEach: answering({ state: "filed", ...ticket }),
  play: async ({ canvas, userEvent }) => {
    await expect(
      canvas.getByRole("heading", { level: 1, name: "This page stopped working" }),
    ).toBeVisible();
    const issue = await canvas.findByRole("link", { name: "Reported on GitHub as #217" });
    await expect(issue).toHaveAttribute("href", ticket.url);
    await expect(reported).toHaveBeenCalledOnce();
    await expect(reported.mock.calls[0]![0]).toMatchObject({ name: "TypeError", insisted: false });
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reset).toHaveBeenCalledOnce());
  },
});

export const Reporting = meta.story({
  beforeEach: answering("never"),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Reporting it on GitHub…");
    await expect(canvas.queryByRole("button", { name: "Send again" })).toBeNull();
  },
});

/** It crashed before, here or on another day. */
export const AlreadyReported = meta.story({
  beforeEach: answering({ state: "known", ...ticket }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("link", { name: "Already reported on GitHub as #217" }),
    ).toBeVisible();
  },
});

export const ReportedAndClosed = meta.story({
  beforeEach: answering({ state: "closed", ...ticket }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: /#217, which is closed$/ })).toBeVisible();
  },
});

/** A Loom somebody is working on sends nothing by itself, but does when asked. */
export const NotByItself = meta.story({
  beforeEach: answering({ state: "held", why: "changed" }, { state: "filed", ...ticket }),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText(/has changes that aren't on GitHub/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Report it anyway" }));
    await expect(await canvas.findByRole("link", { name: /as #217$/ })).toBeVisible();
    await expect(reported).toHaveBeenLastCalledWith(expect.objectContaining({ insisted: true }));
  },
});

/** It couldn't be sent, and says why. Sent again, it still counts as asked for. */
export const NotSent = meta.story({
  beforeEach: answering(
    { state: "held", why: "unknown" },
    { state: "failed", why: "signed-out" },
    "cut off",
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Report it anyway" }));
    await expect(await canvas.findByText(/GitHub CLI isn't signed in/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Send again" }));
    await expect(await canvas.findByText(/Loom can't be reached/)).toBeVisible();
    await expect(reported).toHaveBeenLastCalledWith(expect.objectContaining({ insisted: true }));
    await expect(canvas.getByRole("button", { name: "Copy details" })).toBeVisible();
  },
});

/** A part of Loom didn't arrive. That is no crash, so nothing is reported. */
export const OutOfReach = meta.story({
  args: { error: new TypeError("Failed to fetch dynamically imported module: /assets/a.js") },
  beforeEach: answering("never"),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("heading", { level: 1, name: "This page couldn't be opened" }),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(canvas.queryByRole("status")).toBeNull();
    await expect(reported).not.toHaveBeenCalled();
  },
});

/** Nor is it one when the server says no. */
export const Refused = meta.story({
  args: { error: new ORPCError("NOT_FOUND", { message: "That Project isn't there anymore." }) },
  beforeEach: answering("never"),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("That Project isn't there anymore.")).toBeVisible();
    await expect(reported).not.toHaveBeenCalled();
  },
});

/** The shell crashed, or what is around it: this fills the window. */
export const AllOfLoom = meta.story({
  render: ({ error }) => <CrashedLoom error={error} />,
  beforeEach: answering({ state: "filed", ...ticket }),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("heading", { level: 1, name: "Loom stopped working" }),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Go to Home" })).toBeVisible();
    await expect(await canvas.findByRole("link", { name: /as #217$/ })).toBeVisible();
  },
});

export const InGermanOnAPhone = meta.story({
  globals: { language: "de-DE", viewport: { value: "phone" } },
  beforeEach: answering({ state: "held", why: "changed" }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Trotzdem melden" })).toBeVisible();
  },
});
