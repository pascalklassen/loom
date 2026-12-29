import { useState } from "react";
import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { ShowMore } from "./show-more.tsx";

const beds = ["Beans", "Peas", "Squash", "Garlic", "Onions", "Kale", "Chard"];

function Beds({ atOnce }: { atOnce: number }) {
  const [most, setMost] = useState(2);
  return (
    <div className="flex flex-col gap-1">
      <ul aria-label="Beds" className="text-row">
        {beds.slice(0, most).map((bed) => (
          <li key={bed}>
            <a href={`#${bed}`}>{bed}</a>
          </li>
        ))}
      </ul>
      <ShowMore
        inLine
        more={beds.length - most}
        atOnce={atOnce}
        onShow={() => setMost(most + atOnce)}
      />
    </div>
  );
}

const meta = preview.meta({ component: Beds });

/** Pressed, it goes, and the first one it showed has the focus. */
export const TheRest = meta.story({
  args: { atOnce: 5 },
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "Show 5 more" }).focus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.queryByRole("button")).toBeNull();
    await expect(canvas.getByRole("link", { name: "Squash" })).toHaveFocus();
  },
});

/** A few at a time: it keeps the focus as long as there are more. */
export const AFewAtATime = meta.story({
  args: { atOnce: 3 },
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "Show 3 more" }).focus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("button", { name: "Show 2 more" })).toHaveFocus();
    await expect(canvas.getAllByRole("link")).toHaveLength(5);
  },
});
