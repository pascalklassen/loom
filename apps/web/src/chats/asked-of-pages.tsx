// What Claude wants to do to Pages, whole, on the card that asks: seen only when a
// rule of the person's own has a tool of Loom's ask first. What it says is `askedOf`'s.

import {
  attachmentNameFrom,
  drawnIcon,
  pageIdFrom,
  pageTitle,
  type LoomToolName,
} from "@loom/contract";
import { t } from "@loom/language";
import { linesIn, pictureLinesIn } from "@loom/pages";
import { use, type ComponentProps } from "react";
import { Around } from "../around.tsx";
import { Markdown } from "../code/markdown.tsx";
import { useToday } from "../databases/database-query.ts";
import { PhotoServerContext } from "../photos/photo-server.ts";
import { CoverSample } from "../pages/cover-strip.tsx";
import { LookAsked } from "../pages/look-words.tsx";
import { PickedIcon } from "../pages/page-icon.tsx";
import { usePageTitles } from "../pages/page-link.tsx";
import { useTrash } from "../trash/trash-query.ts";
import { AskedBox } from "./asked-box.tsx";
import type { AskedLine } from "./asked-line.ts";
import { askedOf } from "./loom-call.ts";
import { LoomToolSubject } from "./loom-tool-line.tsx";

/** What the call is about, and all that it asks for. */
export function AskedOfPages({
  tool,
  input,
}: {
  tool: LoomToolName;
  input: Record<string, unknown>;
}) {
  const titleOf = usePageTitles();
  const trash = useTrash();
  const inTrash = (address: string) => {
    const id = pageIdFrom(address);
    const page = trash?.flatMap(({ pages }) => pages).find((each) => each.id === id);
    return page ? pageTitle(page) : null;
  };
  const things = askedOf(tool, input, {
    // What it wants to bring back isn't there yet.
    titleOf: tool === "restore" ? (address) => titleOf(address) ?? inTrash(address) : titleOf,
    today: useToday(),
  });
  if (things.length === 0) return null;
  const [[first, ...more] = [], ...others] = things;
  if (first && more.length === 0 && others.length === 0 && isSubject(first)) {
    return <Line line={first} />;
  }
  return (
    <AskedBox label={t("chats.asked.pages")}>
      <ul className="flex flex-col gap-4">
        {things.map((lines, at) => (
          <li key={at} className="flex flex-col gap-2">
            {lines.map((line, index) => (
              <Line key={index} line={line} />
            ))}
          </li>
        ))}
      </ul>
    </AskedBox>
  );
}
const isSubject = (line: AskedLine) => typeof line !== "string" && line.is === "subject";

function Line({ line }: { line: AskedLine }) {
  if (typeof line === "string") return <p className="wrap-anywhere">{line}</p>;
  switch (line.is) {
    case "subject":
      return (
        <p className="flex flex-wrap items-center gap-x-2">
          <LoomToolSubject tool={line.tool} subject={line.subject} />
        </p>
      );
    case "title":
      return (
        <p className="font-medium wrap-anywhere text-strong">
          {line.icon && (
            <>
              <AskedIcon icon={line.icon} />{" "}
            </>
          )}
          {line.title}
          {line.where?.map((where) => (
            <span key={where} className="font-normal">
              {" "}
              {where}
            </span>
          ))}
        </p>
      );
    case "icon":
      return (
        <p>
          <Around text={(shown) => t("chats.asked.newIcon", { icon: shown })}>
            <AskedIcon icon={line.icon} />
          </Around>
        </p>
      );
    case "photo":
      return <AskedPhoto photo={line.photo} />;
    case "gradient": {
      const { colours, angle } = line;
      return (
        <p className="flex flex-wrap items-center gap-2">
          {t("chats.asked.cover")}{" "}
          <CoverSample
            cover={{ of: { type: "gradient", colours, angle }, height: "low", at: 50 }}
          />
        </p>
      );
    }
    case "look":
      return <LookAsked look={line.look} />;
    case "text":
      return <Markdown text={line.text} components={{ img: Placed }} />;
    case "passage":
      return (
        <p className="wrap-anywhere whitespace-pre-wrap">
          {line.old && <del className="page-change">{withPicturesInWords(line.old)}</del>}
          {line.new && <ins className="page-change">{withPicturesInWords(line.new)}</ins>}
        </p>
      );
    case "unsaid":
      return (
        <p className="font-mono text-code wrap-anywhere">
          {line.field}: {line.value}
        </p>
      );
  }
}

function AskedPhoto({ photo }: { photo: number }) {
  const photos = use(PhotoServerContext);
  return (
    <p className="flex flex-wrap items-center gap-2">
      {t("chats.asked.cover")}
      <img
        src={photos.url(photo)}
        alt={t("photos.numbered", { number: String(photo) })}
        className="h-8 w-24 max-w-full rounded-md object-cover"
      />
    </p>
  );
}

/** An icon Claude asks for, in a line. What is none will be refused, and stands as it was given. */
const AskedIcon = ({ icon }: { icon: string }) =>
  drawnIcon(icon) ? <PickedIcon icon={icon} className="inline size-4 align-text-bottom" /> : icon;

/** A picture or a file it would add, in words: it isn't Loom's yet, so there is nothing to show. */
function Placed({ alt, src }: ComponentProps<"img">) {
  return <span className="text-muted-foreground">{pictureInWords(alt, src)}</span>;
}

/** What it shows, and the name of the file. A picture without a caption has only that. */
function pictureInWords(caption = "", source = ""): string {
  const from = attachmentNameFrom(source) ?? source;
  return [...new Set([caption, from])].filter(Boolean).join(", ");
}

/** A passage as Claude wrote it, but for its pictures. */
function withPicturesInWords(passage: string): string {
  const lines = linesIn(passage);
  for (const { at, indent, caption, source } of pictureLinesIn(lines)) {
    lines[at] = `${indent}${pictureInWords(caption, source)}`;
  }
  return lines.join("\n");
}
