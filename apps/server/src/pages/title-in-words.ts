import type { Page } from "@loom/contract";
import { t } from "@loom/language";

/** A Page's title for the person, and what one without is called in the language that is spoken. */
export const titleInWords = ({ title }: Pick<Page, "title">): string =>
  title.trim() || t("common.untitled");

/** What is left to say of a Page, a Workspace or a chat that is gone. */
export function nameOfGone(kind: "page" | "workspace" | "chat"): string {
  if (kind === "page") return t("pages.link.deletedPage");
  return kind === "workspace" ? t("pages.link.deletedWorkspace") : t("pages.link.deletedChat");
}
