// Who changed or deleted something, as two columns: `author` and `author_id`.

import type { PageAuthor } from "@loom/contract";

export interface AuthorColumns {
  author: PageAuthor["kind"];
  /** A person's Device, null in the desktop window; a Session's id; null for Loom. */
  author_id: string | null;
}

export function authorColumns(by: PageAuthor): [author: string, authorId: string | null] {
  const id =
    by.kind === "person" ? (by.deviceId ?? null) : by.kind === "session" ? by.sessionId : null;
  return [by.kind, id];
}

export const authorFrom = ({ author, author_id: id }: AuthorColumns): PageAuthor =>
  author === "person"
    ? { kind: "person", ...(id === null ? {} : { deviceId: id }) }
    : author === "session"
      ? { kind: "session", sessionId: id! }
      : { kind: "loom" };
