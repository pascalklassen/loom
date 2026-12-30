// The list that "@" opens in a message box: Pages, then files. It stands at the caret;
// on a phone, whose keyboard is right under the message box, over the box. The caret
// stays in the words, whose keys go through the list.

import { pageTitle } from "@loom/contract";
import { t } from "@loom/language";
import type { Editor } from "@tiptap/react";
import { FileCode } from "lucide-react";
import type { RefObject } from "react";
import { FolderPath } from "../files/folder-path.tsx";
import { Aside, CaretList } from "../pages/caret-list.tsx";
import type { CaretTyping } from "../pages/caret-typing.ts";
import { PageIcon } from "../pages/page-icon.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import type { MentionChoice } from "./mention-choices.ts";
import { mentionListId, mentionOptionId } from "./message-editing.ts";

export function MentionList({
  editor,
  frame,
  projectId,
  opensFiles,
  mentioning,
  choices,
  onPoint,
  onPick,
}: {
  editor: Editor;
  /** The message box, which it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  projectId: string | null | undefined;
  /** Whether files are offered besides. */
  opensFiles: boolean;
  mentioning: CaretTyping;
  choices: readonly MentionChoice[];
  onPoint: (at: number) => void;
  onPick: (choice: MentionChoice) => void;
}) {
  const wide = useWideScreen();
  const projects = useProjects() ?? [];
  const firstFile = choices.findIndex(({ kind }) => kind === "file");
  return (
    <CaretList
      editor={editor}
      frame={frame}
      from={mentioning.from}
      overFrame={!wide}
      at={Math.min(mentioning.at, choices.length - 1)}
      id={mentionListId}
      label={t(opensFiles ? "chats.write.mentionOrAttach" : "chats.write.mention")}
      options={choices.map((choice, index) => ({
        id: mentionOptionId(choice),
        separated: index === firstFile,
        content:
          choice.kind === "page" ? (
            <PageOption
              choice={choice}
              // Of another Project it says which.
              project={
                choice.page.projectId === projectId
                  ? undefined
                  : projects.find(({ id }) => id === choice.page.projectId)?.name
              }
            />
          ) : (
            <FileOption path={choice.path} />
          ),
      }))}
      onPoint={onPoint}
      onPick={(at) => onPick(choices[at]!)}
    >
      {choices.length === 0 && (
        <p role="status" className="px-2 py-1.5 text-muted-foreground">
          {t(opensFiles ? "chats.write.noPageOrFile" : "chats.write.noPage")}
        </p>
      )}
    </CaretList>
  );
}

function PageOption({
  choice: { page },
  project,
}: {
  choice: Extract<MentionChoice, { kind: "page" }>;
  project: string | undefined;
}) {
  return (
    <>
      <PageIcon icon={page.icon} />
      <span className="min-w-0 flex-1 truncate">{pageTitle(page)}</span>
      {project && <Aside>{project}</Aside>}
    </>
  );
}

function FileOption({ path }: { path: string }) {
  const slash = path.lastIndexOf("/");
  return (
    <>
      <FileCode aria-hidden />
      <span className="min-w-0 flex-1 truncate">{path.slice(slash + 1)}</span>
      {slash > 0 && <FolderPath path={path.slice(0, slash)} className="max-w-28 text-2xs" />}
    </>
  );
}
