import { useState } from "react";
import { expect } from "storybook/test";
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

export const Still = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Turn round" }));
    await expect(settling(canvasElement)).toBeNull();
    await expect(canvas.getAllByRole("listitem")[0]).toHaveTextContent("Ash");
  },
});
