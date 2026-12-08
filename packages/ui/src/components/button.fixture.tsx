import { defineFixture } from "@loom/ui/lib/fixture";
import { GitBranch, Plus, Trash2 } from "lucide-react";
import { Button } from "./button.tsx";

const variants = ["default", "secondary", "outline", "ghost", "destructive", "link"] as const;
const sizes = ["xs", "sm", "answer", "default", "lg"] as const;

export const allVariants = defineFixture({
  width: 560,
  render: () => (
    <div className="flex flex-col gap-3">
      {variants.map((variant) => (
        <div key={variant} className="flex items-center gap-2">
          <span className="w-24 text-2xs text-muted-foreground">{variant}</span>
          <Button variant={variant}>Create project</Button>
          <Button variant={variant}>
            <Plus />
            With icon
          </Button>
          <Button variant={variant} disabled>
            Disabled
          </Button>
        </div>
      ))}
    </div>
  ),
});

export const allSizes = defineFixture({
  width: 560,
  render: () => (
    <div className="flex flex-col gap-3">
      {sizes.map((size) => (
        <div key={size} className="flex items-center gap-2">
          <span className="w-24 text-2xs text-muted-foreground">{size}</span>
          <Button size={size} variant="outline">
            <GitBranch />
            Checkout
          </Button>
          <Button size={size}>Commit</Button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <span className="w-24 text-2xs text-muted-foreground">icon</span>
        <Button size="icon-xs" variant="ghost" aria-label="Delete">
          <Trash2 />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Delete">
          <Trash2 />
        </Button>
        <Button size="icon" variant="ghost" aria-label="Delete">
          <Trash2 />
        </Button>
        <Button size="icon-lg" variant="ghost" aria-label="Delete">
          <Trash2 />
        </Button>
      </div>
    </div>
  ),
});
