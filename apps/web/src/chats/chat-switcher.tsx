// The name of the chat beside a page, which opens the checkout's other chats: a new one
// first, then those there are, the one last at work first, narrowed by what is typed.

import { matchName, searchWords, type Session } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@loom/ui/components/command";
import { Panel } from "@loom/ui/components/panel";
import { StatusMark } from "@loom/ui/components/status";
import { touchSized } from "@loom/ui/lib/touch";
import { ChevronDown, MessageCircle, SquarePen } from "lucide-react";
import { useRef, useState } from "react";
import { longAge, shortAge, useNow } from "../workspaces/workspace-age.ts";
import { newChat } from "./last-chat.ts";

export function ChatSwitcher({
  title,
  chat,
  chats,
  turnTo,
}: {
  /** The name of what shows. */
  title: string;
  /** What shows: a Session's id, or `newChat`. */
  chat: string;
  /** The chats to pick from, the one that shows among them. */
  chats: readonly Session[];
  /** Shows another one, or `newChat`. */
  turnTo: (chat: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      {/* Its words stand where a name without a list has them. */}
      <Button
        ref={button}
        variant="ghost"
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="-ml-2.5 max-w-full min-w-0 touch:-ml-3.5"
        onClick={() => setOpen(true)}
      >
        <span className="truncate">{title}</span>
        <ChevronDown />
      </Button>
      <Panel
        open={open}
        anchor={button.current}
        title={t("chats.others.label")}
        kind="value"
        onClose={() => setOpen(false)}
      >
        <Chats
          chat={chat}
          chats={chats}
          pick={(picked) => {
            setOpen(false);
            if (picked !== chat) turnTo(picked);
          }}
        />
      </Panel>
    </>
  );
}

function Chats({
  chat,
  chats,
  pick,
}: {
  chat: string;
  chats: readonly Session[];
  pick: (chat: string) => void;
}) {
  const now = useNow();
  const [typed, setTyped] = useState("");
  const words = searchWords(typed);
  const found = chats
    .filter(({ title }) => words.length === 0 || matchName({ name: title, project: null }, words))
    .toSorted((a, b) => b.updatedAt - a.updatedAt);
  // Until the person moves or types it stands at what shows, so that Enter alone changes nothing.
  const [moved, setMoved] = useState<string | null>(null);
  const at = moved ?? (words.length === 0 ? chat : (found[0]?.id ?? ""));
  const shown = <span className="sr-only"> {t("chats.others.shown")}</span>;
  return (
    <Command
      shouldFilter={false}
      loop
      // The name of its field.
      label={t("chats.others.find")}
      value={at}
      onValueChange={setMoved}
      // In a sheet its field stands under the sheet's head.
      className="-m-1 h-auto w-auto max-md:-mx-2"
    >
      <CommandInput
        // A thumb picks from the list, half of which the keyboard would cover.
        autoFocus={!touchSized()}
        placeholder={t("chats.others.find")}
        value={typed}
        onValueChange={(value) => {
          setTyped(value);
          setMoved(null);
        }}
      />
      <CommandList label={t("chats.others.label")} className="max-h-80">
        {words.length === 0 && (
          <CommandGroup>
            <CommandItem value={newChat} onSelect={pick} data-checked={chat === newChat}>
              <SquarePen />
              {t("things.newChat")}
              {chat === newChat && shown}
            </CommandItem>
          </CommandGroup>
        )}
        <div className="not-first:border-t">
          <CommandGroup>
            {/* An option, since a list box without any is none. */}
            {found.length === 0 && (
              <CommandItem disabled value="none">
                {t("chats.others.none")}
              </CommandItem>
            )}
            {found.map(({ id, title, state, updatedAt }) => (
              <CommandItem key={id} value={id} onSelect={pick} data-checked={id === chat}>
                <MessageCircle />
                <span title={title} className="min-w-0 flex-1 truncate">
                  {title}
                  {id === chat && shown}
                </span>
                {(state === "needs-you" || state === "working") && <StatusMark status={state} />}
                <time
                  dateTime={new Date(updatedAt).toISOString()}
                  title={longAge(updatedAt, now)}
                  className="shrink-0 text-2xs text-muted-foreground tabular-nums"
                >
                  {shortAge(updatedAt, now)}
                </time>
              </CommandItem>
            ))}
          </CommandGroup>
        </div>
      </CommandList>
    </Command>
  );
}
