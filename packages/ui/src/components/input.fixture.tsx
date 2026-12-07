import { defineFixture } from "@loom/ui/lib/fixture";
import { Input } from "./input.tsx";

export const states = defineFixture({
  width: 320,
  render: () => (
    <div className="flex flex-col gap-3">
      <Input placeholder="Project name" />
      <Input defaultValue="loom-reimagined" />
      <Input defaultValue="taken-name" aria-invalid />
      <Input placeholder="Disabled" disabled />
    </div>
  ),
});
