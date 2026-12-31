// Settings, a page in sections. A Project's own are in Project settings.

import { t } from "@loom/language";
import { BackupsSection } from "../backups/backups-section.tsx";
import { DoctorSection } from "../doctor/doctor-section.tsx";
import { ExportSection } from "../export/export-section.tsx";
import { Page } from "../shell/page.tsx";
import { AppearanceSection } from "./appearance-section.tsx";
import { DevicesSection } from "./devices-section.tsx";
import { FormatsSection } from "./formats-section.tsx";
import { KeyboardSection } from "./keyboard-section.tsx";
import { LanguageSection } from "./language-section.tsx";
import { PhotosSection } from "./photos-section.tsx";
import { RemoteAccessSection } from "./remote-access-section.tsx";
import { useSettings } from "./settings-query.ts";
import { ThemeSection } from "./theme-section.tsx";
import { WorktreesSection } from "./worktrees-section.tsx";

export function SettingsPage() {
  const known = useSettings() !== undefined;
  return (
    <Page title={t("settings.title")} note={t("settings.note")}>
      {known ? (
        <div className="flex flex-col gap-10 pt-2">
          <ThemeSection />
          <AppearanceSection />
          <LanguageSection />
          <FormatsSection />
          <KeyboardSection />
          <WorktreesSection />
          <PhotosSection />
          <BackupsSection />
          <ExportSection />
          <DevicesSection />
          <RemoteAccessSection />
          <DoctorSection />
        </div>
      ) : (
        <p aria-busy="true" className="text-row text-muted-foreground">
          {t("settings.loading")}
        </p>
      )}
    </Page>
  );
}
