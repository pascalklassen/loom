import { t } from "@loom/language";
import { hasRepository } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Link } from "@tanstack/react-router";
import { SquareTerminal } from "lucide-react";
import { useProjects } from "../projects/projects-query.ts";
import { codeLink, type Checkout } from "./links.ts";

/** At the top bar's end on a checkout's pages: the way to its files and changes. Not there without a repository. */
export function CodeButton({ checkout }: { checkout: Checkout }) {
  const project = useProjects()?.find(({ id }) => id === checkout.projectId);
  if (project && !hasRepository(project)) return null;
  return (
    <Button variant="ghost" size="sm" asChild>
      <Link {...codeLink(checkout)}>
        <SquareTerminal />
        {/* A phone's top bar needs the room for where the person is. */}
        <span className="max-md:sr-only">{t("things.code")}</span>
      </Link>
    </Button>
  );
}
