import { useRef, useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import { Input } from "./input.tsx";
import { Panel, type PanelProps } from "./panel.tsx";

const kept = fn();

/** A name with a panel that renames it, and goes on to its type. */
function Name({
  kind,
  side,
  onTab,
}: Pick<PanelProps, "kind" | "side" | "onTab"> & { kind: "setup" | "formula" | "value" }) {
  const [step, setStep] = useState<"name" | "type">();
  const opener = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <div className="flex min-h-80 items-start gap-2 p-4">
      <Button
        ref={opener}
        variant="outline"
        aria-expanded={step !== undefined}
        onClick={(event) => {
          setAnchor(event.currentTarget);
          setStep("name");
        }}
      >
        Length
      </Button>
      <Button variant="outline" onClick={() => kept("the button beside it")}>
        Beside it
      </Button>
      <Panel
        open={step !== undefined}
        anchor={anchor}
        title={step === "type" ? "Type" : "Property"}
        kind={kind}
        side={side ?? "bottom"}
        back={step === "type" ? { label: "Property", go: () => setStep("name") } : undefined}
        onClose={() => setStep(undefined)}
        {...(onTab ? { onTab } : {})}
      >
        {step === "type" ? (
          <p>Text, Number, Checkbox or Date</p>
        ) : (
          <>
            <Input
              autoFocus
              aria-label="Name"
              defaultValue="Length"
              onBlur={(event) => kept(event.target.value)}
            />
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => setStep("type")}
            >
              Type
            </Button>
          </>
        )}
      </Panel>
    </div>
  );
}

// No `component`: Radix's props can't be named in this package's declarations.
const meta = preview.meta({
  render: () => <Name kind="setup" />,
  beforeEach: () => void kept.mockClear(),
});
const body = within(document.body);

/** At what opened it, with a head; its field has the focus. */
export const Open = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Length" }));
    const panel = within(await body.findByRole("dialog", { name: "Property" }));
    await waitFor(() => expect(panel.getByRole("textbox", { name: "Name" })).toHaveFocus());
    await expect(panel.getByRole("button", { name: "Close Property" })).toBeVisible();
  },
});

/** Wider, for a Formula's line. */
export const ForAFormula = meta.story({
  render: () => <Name kind="formula" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Length" }));
    const panel = await body.findByRole("dialog", { name: "Property" });
    await expect(panel.offsetWidth).toBe(432);
  },
});

/** For one value: no head, as what it is about stands beside it. */
export const ForAValue = meta.story({
  render: () => <Name kind="value" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Length" }));
    const panel = within(await body.findByRole("dialog", { name: "Property" }));
    await expect(panel.queryByRole("button", { name: "Close Property" })).toBeNull();
  },
});

/** Beside its column, where a table's names open it. */
export const BesideIt = meta.story({
  render: () => <Name kind="setup" side="right" />,
  play: async ({ canvas, userEvent }) => {
    const opener = canvas.getByRole("button", { name: "Length" });
    await userEvent.click(opener);
    const panel = await body.findByRole("dialog", { name: "Property" });
    await waitFor(() =>
      expect(panel.getBoundingClientRect().left).toBeGreaterThan(
        opener.getBoundingClientRect().right,
      ),
    );
  },
});

/** A second step goes on in the same panel. Esc leads back to the first. */
export const ASecondStep = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Length" }));
    const first = within(await body.findByRole("dialog", { name: "Property" }));
    await userEvent.click(first.getByRole("button", { name: "Type" }));
    const second = await body.findByRole("dialog", { name: "Type" });
    // What had the focus went with the first step.
    await waitFor(() => expect(second).toContainElement(document.activeElement as HTMLElement));
    await userEvent.keyboard("{Escape}");
    await body.findByRole("dialog", { name: "Property" });
    await userEvent.click(body.getByRole("button", { name: "Type" }));
    await expect(
      within(await body.findByRole("dialog", { name: "Type" })).getByRole("button", {
        name: "Property",
      }),
    ).toBeVisible();
  },
});

/** A press beside it leaves its field, which keeps what was typed, and does nothing else. */
export const LeftByAPressBesideIt = meta.story({
  play: async ({ canvas, userEvent }) => {
    const opener = canvas.getByRole("button", { name: "Length" });
    const beside = canvas.getByRole("button", { name: "Beside it" });
    await userEvent.click(opener);
    const panel = within(await body.findByRole("dialog", { name: "Property" }));
    await userEvent.clear(panel.getByRole("textbox", { name: "Name" }));
    await userEvent.type(panel.getByRole("textbox", { name: "Name" }), "Pages");
    await userEvent
      .setup({ pointerEventsCheck: 0 })
      .pointer({ keys: "[MouseLeft]", target: document.body });
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(kept).toHaveBeenCalledOnce();
    await expect(kept).toHaveBeenLastCalledWith("Pages");
    await waitFor(() => expect(opener).toHaveFocus());
    await userEvent.click(beside);
    await expect(kept).toHaveBeenLastCalledWith("the button beside it");
  },
});

/** Esc closes it, and the focus is back on what opened it. */
export const ClosedByEsc = meta.story({
  play: async ({ canvas, userEvent }) => {
    const opener = canvas.getByRole("button", { name: "Length" });
    await userEvent.click(opener);
    await body.findByRole("dialog", { name: "Property" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
    await expect(kept).not.toHaveBeenCalled();
  },
});

/** On a phone it is a sheet at the bottom edge, with its head for a value too. */
export const OnAPhone = meta.story({
  render: () => <Name kind="value" />,
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Length" }));
    const panel = await body.findByRole("dialog", { name: "Property" });
    await waitFor(() =>
      expect(Math.round(panel.getBoundingClientRect().bottom)).toBe(window.innerHeight - 8),
    );
    await expect(within(panel).getByRole("button", { name: "Close Property" })).toBeVisible();
  },
});

/** Its Close, on a phone, gives the focus back too. */
export const ClosedOnAPhone = meta.story({
  render: () => <Name kind="value" />,
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    const opener = canvas.getByRole("button", { name: "Length" });
    await userEvent.click(opener);
    await userEvent.click(await body.findByRole("button", { name: "Close Property" }));
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
    await expect(kept).toHaveBeenCalledOnce();
    await expect(kept).toHaveBeenLastCalledWith("Length");
  },
});
