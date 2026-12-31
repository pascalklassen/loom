// A Custom block in a Page's text (database-block.tsx): at work as on its own Page, under a line
// with its name, which leads there, and its "…".

import { pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Link, useRouter } from "@tanstack/react-router";
import type { ReactNodeViewProps } from "@tiptap/react";
import { Ellipsis } from "lucide-react";
import { BlockOnItsPage } from "../blocks/block-on-its-page.tsx";
import { WithCode } from "../blocks/with-code.tsx";
import { pageLink } from "../shell/links.ts";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import {
  blockMore,
  DatabaseBlock,
  DatabaseName,
  firstLine,
  useBlockPlace,
} from "./database-block.tsx";
import { PageIcon } from "./page-icon.tsx";

export const CustomBlockInTextView = (block: ReactNodeViewProps) => (
  <DatabaseBlock
    block={block}
    what="customBlock"
    inWords={(page) => <DatabaseName database={page} />}
  >
    {(page) => <Shown editor={block.editor} getPos={block.getPos} page={page} />}
  </DatabaseBlock>
);

function Shown({
  editor,
  getPos,
  page,
}: Pick<ReactNodeViewProps, "editor" | "getPos"> & { page: Page }) {
  const router = useRouter();
  const { editable, items } = useBlockPlace({ editor, getPos });
  const title = pageTitle(page);
  const open = () => void router.navigate(pageLink(page));
  return (
    <div className="flex flex-col gap-2">
      <div {...firstLine} className="flex min-h-8 items-center gap-1 touch:min-h-11">
        <Link
          {...pageLink(page)}
          draggable={false}
          className="-mx-1.5 flex min-h-8 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 [&_svg]:size-3.5 [&_svg]:shrink-0"
        >
          <PageIcon icon={page.icon} block />
          <span className="truncate">{title}</span>
        </Link>
        {editable && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                {...blockMore}
                aria-label={t("blocks.moreFor", { block: title })}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <TreeDropdownItems
              items={[{ label: t("pages.openNamed", { title }), run: open }, ...items]}
            />
          </DropdownMenu>
        )}
      </div>
      <WithCode block={page}>
        {(code) => <BlockOnItsPage page={page} code={code} showCode={open} />}
      </WithCode>
    </div>
  );
}
