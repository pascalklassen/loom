import { useState } from "react";
import { expect, waitFor } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { settling } from "@loom/ui/lib/motion";
import { Button } from "./button.tsx";
import { Fold } from "./fold.tsx";

function Beds({ along = "height" }: { along?: "height" | "width" }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={along === "width" ? "flex h-32 gap-2" : "flex flex-col items-start gap-2"}>
      <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        Beds
      </Button>
      <Fold open={open} along={along} className="shrink-0">
        <ul aria-label="In Beds" className="w-48 rounded-lg bg-card p-3">
          <li id="oak">Oak</li>
          <li>Walnut</li>
        </ul>
      </Fold>
      <p>What stands after it</p>
    </div>
  );
}

const meta = preview.meta({ component: Beds });

const fold = (canvas: HTMLElement) => canvas.querySelector<HTMLElement>("[data-slot=fold]")!;

export const Shut = meta.story({
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.queryByRole("list")).not.toBeInTheDocument();
    // It leaves no gap in what it stands in.
    await expect(fold(canvasElement)).not.toBeVisible();
  },
});

/** For someone who asked for less motion it is open at once, and shut at once. */
export const Still = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    const button = canvas.getByRole("button", { name: "Beds" });
    await userEvent.click(button);
    await expect(canvas.getByRole("list", { name: "In Beds" })).toBeVisible();
    await expect(settling(canvasElement)).toBeNull();
    await userEvent.click(button);
    await expect(fold(canvasElement)).toBeEmptyDOMElement();
    await userEvent.click(button);
  },
});

export const Moves = meta.story({
  parameters: { moves: true },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const button = canvas.getByRole("button", { name: "Beds" });
    await userEvent.click(button);
    // What is in it is there from the first moment, whatever room it has yet.
    await expect(canvas.getByText("Oak")).toBeInTheDocument();
    await expect(settling(canvasElement)).not.toBeNull();
    await settling(canvasElement);
    const { height } = fold(canvasElement).getBoundingClientRect();
    await expect(height).toBeGreaterThan(40);

    // Shutting, it is only to be looked at: no list, no id, nothing to press.
    await userEvent.click(button);
    await expect(canvas.queryByRole("list")).not.toBeInTheDocument();
    await expect(canvasElement.querySelector("#oak")).toBeNull();
    await expect(fold(canvasElement)).toHaveTextContent("Oak");
    await expect(fold(canvasElement).inert).toBe(true);

    // Opened again on the way, it holds the list once.
    await userEvent.click(button);
    await expect(canvas.getAllByText("Oak")).toHaveLength(1);
    await expect(fold(canvasElement).inert).toBe(false);
    await settling(canvasElement);
    await expect(fold(canvasElement).getBoundingClientRect().height).toBe(height);

    await userEvent.click(button);
    await waitFor(() => expect(fold(canvasElement)).toBeEmptyDOMElement());
    await userEvent.click(button);
  },
});

/** As the sidebar does. */
export const Across = meta.story({
  args: { along: "width" },
  parameters: { moves: true },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Beds" }));
    await settling(canvasElement);
    await expect(fold(canvasElement).getBoundingClientRect().width).toBe(192);
  },
});
