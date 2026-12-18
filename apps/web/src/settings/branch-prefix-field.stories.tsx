import { expect, fn } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview";
import { orpc } from "../rpc/client.ts";
import { BranchPrefixField } from "./branch-prefix-field.tsx";

/** The server's answer for the first Project: its git username is pascalklassen. */
const withUsername = seeded((queryClient) =>
  queryClient.setQueryData(orpc.workspace.baseBranches.queryKey({ input: { projectId: "loom" } }), {
    default: "main",
    branches: [{ name: "main", remote: true }],
    prefix: "pascalklassen",
  }),
);

const meta = preview.meta({
  component: BranchPrefixField,
  args: { setting: { kind: "git-username" }, onSave: fn() },
  beforeEach: withUsername,
});

/** The default: the git username, as the server works it out, in the preview. */
export const GitUsername = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Git username" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(await canvas.findByText("pascalklassen/fix-the-login")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Save" })).toBeDisabled();
  },
});

/** A custom prefix is checked as it is typed, and saved once git would take it. */
export const Custom = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Custom" }));
    const field = canvas.getByRole("textbox", { name: "Custom prefix" });
    await userEvent.type(field, "team..ada");
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "A part can't end in `.` or `.lock`, or hold `..`",
    );
    await expect(canvas.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, "team/ada");
    await expect(canvas.getByText("team/ada/fix-the-login")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(args.onSave).toHaveBeenCalledWith({ kind: "custom", prefix: "team/ada" });
  },
});

/** No prefix: the slug alone. */
export const None = meta.story({
  args: { setting: { kind: "none" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("fix-the-login")).toBeVisible();
  },
});
