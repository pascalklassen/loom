import { attachmentContract } from "./attachment.ts";
import { backupContract } from "./backup.ts";
import { crashContract } from "./crash.ts";
import { dailyNotesContract } from "./daily-notes.ts";
import { databaseContract } from "./database.ts";
import { deviceContract } from "./device.ts";
import { doctorContract } from "./doctor.ts";
import { exportContract } from "./export.ts";
import { filesContract } from "./files.ts";
import { gitContract } from "./git.ts";
import { layoutContract } from "./layout.ts";
import { pageContract } from "./page.ts";
import { pageImportContract } from "./page-import.ts";
import { photoContract } from "./photo.ts";
import { presenceContract } from "./presence.ts";
import { defineContract } from "./procedure.ts";
import { projectContract } from "./project.ts";
import { quickNoteContract } from "./quick-note.ts";
import { reminderContract } from "./reminder.ts";
import { searchContract } from "./search.ts";
import { sessionContract } from "./session.ts";
import { settingsContract } from "./settings.ts";
import { themeContract } from "./theme.ts";
import { trashContract } from "./trash.ts";
import { websiteContract } from "./website.ts";
import { workspaceContract } from "./workspace.ts";
import { system } from "./system.ts";

export const contractVersion = 0;

/** Every procedure the server offers. */
export const contract = defineContract({
  system,
  attachment: attachmentContract,
  backup: backupContract,
  crash: crashContract,
  dailyNotes: dailyNotesContract,
  database: databaseContract,
  doctor: doctorContract,
  device: deviceContract,
  export: exportContract,
  files: filesContract,
  git: gitContract,
  layout: layoutContract,
  page: pageContract,
  pageImport: pageImportContract,
  photo: photoContract,
  presence: presenceContract,
  project: projectContract,
  quickNote: quickNoteContract,
  reminder: reminderContract,
  search: searchContract,
  session: sessionContract,
  settings: settingsContract,
  theme: themeContract,
  trash: trashContract,
  website: websiteContract,
  workspace: workspaceContract,
});
export type Contract = typeof contract;

export * from "./agent.ts";
export * from "./attachment.ts";
export * from "./backup.ts";
export * from "./branch-name.ts";
export * from "./crash.ts";
export * from "./daily-notes.ts";
export * from "./database.ts";
export * from "./database-setup.ts";
export * from "./date-value.ts";
export * from "./csv-import.ts";
export * from "./device.ts";
export * from "./doctor.ts";
export * from "./export.ts";
export * from "./file-change.ts";
export * from "./files.ts";
export * from "./git.ts";
export * from "./git-status.ts";
export * from "./layout.ts";
export * from "./link.ts";
export * from "./live.ts";
export * from "./live-list.ts";
export * from "./loom-tools.ts";
export * from "./matching.ts";
export * from "./mention.ts";
export * from "./message-attachment.ts";
export * from "./icon-names.ts";
export * from "./page.ts";
export * from "./page-icon.ts";
export * from "./page-import.ts";
export * from "./photo.ts";
export * from "./page-limits.ts";
export * from "./page-style.ts";
export * from "./page-tree.ts";
export * from "./presence.ts";
export * from "./procedure.ts";
export * from "./project.ts";
export * from "./prompt-image.ts";
export * from "./quick-note.ts";
export * from "./quick-note-shortcut.ts";
export * from "./reminder.ts";
export * from "./search.ts";
export * from "./search-match.ts";
export * from "./search-order.ts";
export * from "./search-things.ts";
export * from "./session.ts";
export * from "./settings.ts";
export * from "./system.ts";
export * from "./theme.ts";
export * from "./title.ts";
export * from "./trash.ts";
export * from "./turn-undo.ts";
export * from "./web-address.ts";
export * from "./website.ts";
export * from "./words.ts";
export * from "./workspace.ts";
export * from "./workspace-lifecycle.ts";
export * from "./host.ts";
