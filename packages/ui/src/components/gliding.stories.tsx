import { useState } from "react";
import { expect, waitFor } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { settling } from "@loom/ui/lib/motion";
import { Button } from "./button.tsx";
import { GlidingItems } from "./gliding.tsx";

function Woods() {
  const [woods, setWoods] = useState(["Oak", "Walnut", "Ash"]);
  return (
    <div className="flex w-56 flex-col items-start gap-2">
      <GlidingItems>
        <ul aria-label="Woods" className="w-full">
          {woods.map((wood) => (
            <li key={wood} className="h-10 border-b">
              {wood}
            </li>
          ))}
        </ul>
      </GlidingItems>
      <Button variant="outline" onClick={() => setWoods(["Beech", ...woods.slice(1)])}>
        Beech for the first
      </Button>
      <Button variant="outline" onClick={() => setWoods(woods.slice(1))}>
        Without the first
      </Button>
      <Button variant="outline" onClick={() => setWoods([...woods, "Cherry"])}>
        Cherry too
      </Button>
      <Button variant="outline" onClick={() => setWoods(woods.toReversed())}>
        Turn round
      </Button>
    </div>
  );
}

const meta = preview.meta({ render: () => <Woods /> });

export const Moves = meta.story({
  parameters: { moves: true },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const moving = () =>
      canvas.getAllByRole("listitem").filter((item) => item.getAnimations().length > 0);
    await expect(moving()).toHaveLength(0);
    await userEvent.click(canvas.getByRole("button", { name: "Turn round" }));
    // The one in the middle stays.
    await expect(moving().map((item) => item.textContent)).toEqual(["Ash", "Oak"]);
    await settling(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Beech for the first" }));
    await expect(moving().map((item) => item.textContent)).toEqual(["Beech"]);
  },
});

const copies = () => document.querySelectorAll("[data-slot=leaving]");

/** Its place closes up from below, over a copy of it, and what is under the list goes along. */
export const OneGoes = meta.story({
  parameters: { moves: true },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const press = canvas.getByRole("button", { name: "Without the first" });
    const { top } = press.getBoundingClientRect();
    await userEvent.click(press);
    await expect(canvas.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Walnut",
      "Ash",
    ]);
    await expect(copies()).toHaveLength(1);
    await expect(copies()[0]).toHaveTextContent("Oak");
    await expect(press.getBoundingClientRect().top).toBeGreaterThan(top - 40);
    await settling(canvasElement);
    await expect(press.getBoundingClientRect().top).toBe(top - 40);
    await waitFor(() => expect(copies()).toHaveLength(0));
  },
});

/** The ones under it make way for it. */
export const OneComes = meta.story({
  parameters: { moves: true },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const press = canvas.getByRole("button", { name: "Cherry too" });
    const { top } = press.getBoundingClientRect();
    await userEvent.click(press);
    await expect(canvas.getByText("Cherry").getAnimations()).toHaveLength(1);
    await expect(press.getBoundingClientRect().top).toBeLessThan(top + 40);
    await settling(canvasElement);
    await expect(press.getBoundingClientRect().top).toBe(top + 40);
    await expect(copies()).toHaveLength(0);
  },
});

export const Still = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Turn round" }));
    await expect(settling(canvasElement)).toBeNull();
    await expect(canvas.getAllByRole("listitem")[0]).toHaveTextContent("Ash");
  },
});
