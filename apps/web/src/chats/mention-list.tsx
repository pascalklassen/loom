// The list that "@" opens in a message box: Pages, then files. It stands at the caret;
// on a phone, whose keyboard is right under the message box, over the box. The caret
// stays in the words, whose keys go through the list.

import { pageTitle } from "@loom/contract";
import type { Editor } from "@tiptap/react";
import { FileCode } from "lucide-react";
import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { FolderPath } from "../files/folder-path.tsx";
import { PageIcon } from "../pages/page-icon.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import type { MentionChoice } from "./mention-choices.ts";
import { mentionListId, mentionOptionId, type Mentioning } from "./message-editing.ts";

/** Between the list and what it stands at, and at least between it and the page's edge. */
const apart = 6;
/** The list's height at most; the rest scrolls. */
const tallest = 296;
/** With less room than this over the box, a phone has the list under it. */
const leastRoom = 132;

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
  mentioning: Mentioning;
  choices: readonly MentionChoice[];
  onPoint: (at: number) => void;
  onPick: (choice: MentionChoice) => void;
}) {
  const wide = useWideScreen();
  const projects = useProjects() ?? [];
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ box: CSSProperties; list: CSSProperties }>();
  const { from } = mentioning;
  const at = Math.min(mentioning.at, choices.length - 1);
  const listed = choices.map(({ id }) => id).join();

  useLayoutEffect(() => {
    if (!frame.current || !box.current || !list.current) return;
    const around = frame.current.getBoundingClientRect();
    // What is seen of the page: the top bar is over it. A dialog cuts the list off too.
    const page = frame.current.closest("main, [role=dialog]")?.getBoundingClientRect() ?? {
      top: 0,
      bottom: window.innerHeight,
    };
    const beside = wide ? editor.view.coordsAtPos(from) : around;
    // Without the edge around the list itself.
    const edge = box.current.offsetHeight - list.current.offsetHeight;
    const above = beside.top - page.top - 2 * apart - edge;
    const below = page.bottom - beside.bottom - 2 * apart - edge;
    const needed = Math.min(list.current.scrollHeight, tallest);
    const over = wide
      ? below < needed && above > below
      : above >= Math.min(needed, leastRoom) || above > below;
    setPlace({
      box: {
        ...(wide
          ? {
              left: Math.max(
                0,
                Math.min(beside.left - around.left, around.width - box.current.offsetWidth),
              ),
            }
          : { left: 0, right: 0, width: "auto" }),
        ...(over
          ? { bottom: around.bottom - beside.top + apart }
          : { top: beside.bottom - around.top + apart }),
      },
      list: { maxHeight: Math.min(over ? above : below, tallest) },
    });
  }, [editor, frame, from, listed, wide]);

  useLayoutEffect(() => {
    const options = list.current;
    const taken = options?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!options || !taken) return;
    // Not `scrollIntoView`, which would scroll the page too, before the list has its place.
    const { offsetTop, offsetHeight } = taken;
    const last = offsetTop + offsetHeight - options.clientHeight;
    options.scrollTop = Math.min(offsetTop, Math.max(last, options.scrollTop));
  }, [at, listed, place]);

  const firstFile = choices.findIndex(({ kind }) => kind === "file");
  return (
    <div
      ref={box}
      data-slot="mention-list"
      style={place?.box}
      className="absolute z-30 w-72 max-w-full rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float"
      // Keeps the caret, and a phone's keyboard, where they are.
      onMouseDown={(event) => event.preventDefault()}
    >
      {choices.length === 0 ? (
        <p role="status" className="px-2 py-1.5 text-muted-foreground">
          {opensFiles ? "No Page or file has this in its name." : "No Page has this in its name."}
        </p>
      ) : (
        <div
          ref={list}
          style={place?.list}
          id={mentionListId}
          role="listbox"
          aria-label={opensFiles ? "Mention a Page or attach a file" : "Mention a Page"}
          // It can scroll. Tab never gets here: in the words it takes an option, as Enter does.
          tabIndex={0}
          className="relative overflow-y-auto"
        >
          {choices.map((choice, index) => (
            <Fragment key={choice.id}>
              {index === firstFile && index > 0 && (
                <div aria-hidden className="my-1 h-px bg-border" />
              )}
              <div
                id={mentionOptionId(choice)}
                role="option"
                aria-selected={index === at}
                className="flex min-h-row cursor-default items-center gap-2 rounded-lg px-2 aria-selected:chosen-row [&>svg]:size-4 [&>svg]:shrink-0"
                onMouseMove={() => onPoint(index)}
                onClick={() => onPick(choice)}
              >
                {choice.kind === "page" ? (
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
                )}
              </div>
            </Fragment>
          ))}
        </div>
      )}
    </div>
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
      {project && (
        <span className="max-w-28 shrink-0 truncate text-2xs text-muted-foreground">{project}</span>
      )}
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
