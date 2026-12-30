// What goes with a Workspace's Worktree, in words that name the first few files:
// said by the questions before it closes and before it lands.

import { t } from "@loom/language";
import { Fragment } from "react";
import { Filled, slot } from "../filled.tsx";

const namesShown = 3;

function Names({ files }: { files: readonly string[] }) {
  const names = (
    <>
      {files.slice(0, namesShown).map((path, index) => (
        <Fragment key={path}>
          {index > 0 && ", "}
          <span className="font-mono text-code">{path}</span>
        </Fragment>
      ))}
    </>
  );
  const more = files.length - namesShown;
  if (more <= 0) return names;
  return (
    <Filled text={t("workspaces.lost.more", { files: slot, number: String(more) })}>{names}</Filled>
  );
}

/** The files with changes that aren't committed; there are some, even when none is known. */
export function UncommittedFiles({ files }: { files: readonly string[] }) {
  if (files.length === 0) return <p>{t("workspaces.lost.uncommitted")}</p>;
  return (
    <p>
      <Filled text={t("workspaces.lost.uncommittedFiles", { count: files.length, files: slot })}>
        <Names files={files} />
      </Filled>
    </p>
  );
}

/** The files with a Draft: edits in Code that were never saved into the Worktree. */
export function UnsavedFiles({ files, landing }: { files: readonly string[]; landing?: boolean }) {
  const args = { count: files.length, files: slot };
  return (
    <p>
      <Filled
        text={
          landing ? t("workspaces.lost.unsavedLanding", args) : t("workspaces.lost.unsaved", args)
        }
      >
        <Names files={files} />
      </Filled>
    </p>
  );
}
