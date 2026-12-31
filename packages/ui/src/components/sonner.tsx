import { cn } from "@loom/ui/lib/class-names";
import { useShownSide } from "@loom/ui/lib/document-theme";
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

// Sonner's own palette variables, pointed at Loom's tokens.
const tokenStyle = {
  "--normal-bg": "var(--popover)",
  "--normal-text": "var(--popover-foreground)",
  "--normal-border": "transparent",
  "--border-radius": "var(--card-radius)",
} as CSSProperties;

/** Button's `ghost` in its `sm` size, over the styles Sonner gives its buttons. */
const toastButton =
  "h-control-sm! rounded-lg! bg-transparent! px-2.5! text-foreground! hover:bg-accent! hover:text-accent-foreground! focus-visible:border-ring! focus-visible:ring-3! focus-visible:ring-ring/50! touch:h-11! touch:px-3.5! touch:text-row!";

/** One per app. Follows the side on <html>, not a separate setting. */
function Toaster(props: ToasterProps) {
  const side = useShownSide();
  return (
    <Sonner
      theme={side}
      // Sonner brings a font and a shadow of its own. Its Undo is pressed over an open
      // panel too, which takes the pointer from all else. Over a sheet it stands at the
      // top (styles/globals.css).
      className="toaster group pointer-events-auto font-sans!"
      toastOptions={{
        classNames: {
          toast: "shadow-float!",
          description: "text-muted-foreground!",
          // Its buttons are Sonner's own: drawn as the kit's small ones, the way
          // back quiet beside what the toast says.
          actionButton: cn(toastButton, "border! border-solid! border-field-line!"),
          cancelButton: toastButton,
        },
      }}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={tokenStyle}
      {...props}
    />
  );
}

export { Toaster };

export { toast, type ExternalToast } from "sonner";
