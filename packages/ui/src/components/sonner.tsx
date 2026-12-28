import { useDocumentTheme } from "@loom/ui/lib/document-theme";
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

/** One per app. Follows the theme class on <html>, not a separate setting. */
function Toaster(props: ToasterProps) {
  const theme = useDocumentTheme();
  return (
    <Sonner
      theme={theme}
      // Sonner brings a font and a shadow of its own.
      className="toaster group font-sans!"
      toastOptions={{
        classNames: {
          toast: "shadow-float!",
          // Its buttons are Sonner's own, 24 px tall: a thumb's size under touch.
          actionButton: "touch:h-11! touch:px-3.5!",
          cancelButton: "touch:h-11! touch:px-3.5!",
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

export { toast } from "sonner";
