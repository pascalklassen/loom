import { Button } from "@loom/ui/components/button";
import { Link } from "@tanstack/react-router";
import { SquareTerminal } from "lucide-react";
import { codeLink, type Checkout } from "./links.ts";

/** At the top bar's end on a checkout's pages: the way to its files and changes. */
export function CodeButton({ checkout }: { checkout: Checkout }) {
  return (
    <Button variant="ghost" size="sm" asChild>
      <Link {...codeLink(checkout)}>
        <SquareTerminal />
        {/* A phone's top bar needs the room for where the person is. */}
        <span className="max-md:sr-only">Code</span>
      </Link>
    </Button>
  );
}
