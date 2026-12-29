// What goes with a Workspace's Worktree, in words that name the first few files:
// said by the questions before it closes and before it lands.

import { Fragment } from "react";

const namesShown = 3;

function Names({ files }: { files: readonly string[] }) {
  return (
    <>
      {files.slice(0, namesShown).map((path, index) => (
        <Fragment key={path}>
          {index > 0 && ", "}
          <span className="font-mono text-code">{path}</span>
        </Fragment>
      ))}
      {files.length > namesShown && ` and ${files.length - namesShown} more`}.
    </>
  );
}

/** The files with changes that aren't committed; there are some, even when none is known. */
export function UncommittedFiles({ files }: { files: readonly string[] }) {
  if (files.length === 0) return <p>Changes that aren't committed would be lost.</p>;
  return (
    <p>
      {files.length === 1 ? "1 file isn't" : `${files.length} files aren't`} committed, and would be
      lost: <Names files={files} />
    </p>
  );
}

/** The files with a Draft: edits in Code that were never saved into the Worktree. */
export function UnsavedFiles({ files, landing }: { files: readonly string[]; landing?: boolean }) {
  return (
    <p>
      {files.length === 1 ? "1 file has" : `${files.length} files have`} edits that aren't saved,
      which {landing && "don't land and "}would be lost: <Names files={files} />
    </p>
  );
}
