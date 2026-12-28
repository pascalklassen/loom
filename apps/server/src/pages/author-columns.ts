// Who made a change or a Version, or deleted something, as its row keeps it.

import type { PageAuthor } from "@loom/contract";

export interface AuthorColumns {
  author: PageAuthor["kind"];
  /** The person's Device, null in the desktop window; a Session's id. */
  author_id: string | null;
}

export const authorColumns = (by: PageAuthor): AuthorColumns => ({
  author: by.kind,
  author_id:
    by.kind === "person" ? (by.deviceId ?? null) : by.kind === "session" ? by.sessionId : null,
});

export const authorOf = ({ author, author_id: id }: AuthorColumns): PageAuthor =>
  author === "person"
    ? { kind: "person", ...(id === null ? {} : { deviceId: id }) }
    : author === "session"
      ? { kind: "session", sessionId: id! }
      : { kind: "loom" };
