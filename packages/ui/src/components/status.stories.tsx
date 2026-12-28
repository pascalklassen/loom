import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { StatusMark, StatusTag } from "./status.tsx";

// The three statuses, each with a colour of its own, and the quiet rest: in words as a tag, and as
// the mark at the end of a Workspace's row, where Loom's own work and its
// failures have one too (the sidebar's own stories show the marks in place).

const meta = preview.meta({
  component: StatusTag,
  args: { status: "needs-you" },
});

export const NeedsYou = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Needs you")).toBeVisible();
  },
});

export const Working = meta.story({ args: { status: "working" } });

export const Ready = meta.story({
  args: { status: "ready" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Ready to land")).toBeVisible();
  },
});

/** What is none of the three says so in words of its own. */
export const Other = meta.story({
  render: () => (
    <div className="flex gap-2">
      <StatusTag status="quiet">Landed</StatusTag>
      <StatusTag status="failed">Setup failed</StatusTag>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Landed")).toBeVisible();
    await expect(canvas.getByText("Setup failed")).toBeVisible();
  },
});

/** Each mark has its own shape, so it reads without its colour, and is named in words. */
export const Marks = meta.story({
  render: () => (
    <ul aria-label="Marks" className="flex flex-col gap-2 text-row">
      <li className="flex items-center gap-2">
        <StatusMark status="needs-you" /> A dot
      </li>
      <li className="flex items-center gap-2">
        <StatusMark status="working" /> A ring
      </li>
      <li className="flex items-center gap-2">
        <StatusMark status="ready" /> A check
      </li>
      <li className="flex items-center gap-2">
        <StatusMark status="busy" label="Running setup" /> A spinner
      </li>
      <li className="flex items-center gap-2">
        <StatusMark status="failed" label="Setup failed" /> A triangle
      </li>
    </ul>
  ),
  play: async ({ canvas }) => {
    for (const name of ["Needs you", "Working", "Ready to land", "Running setup", "Setup failed"]) {
      await expect(canvas.getByRole("img", { name })).toBeVisible();
    }
  },
});
