// First: sample data is made as its modules load, by the stories' clock.
import { startClock } from "./clock.ts";
// Before any imported module builds a schema: configures zod (as in main.tsx).
import "../src/zod-config.ts";
import { connectToNothing } from "./no-server.ts";
import "@loom/ui/styles.css";
import { settling } from "@loom/ui/lib/motion";
import { definePreview } from "@storybook/tanstack-react";
import {
  firstLanguage,
  formats,
  languages,
  speak,
  writeLike,
  type Formats,
  type Language,
} from "@loom/language";
import { defaultSettings } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { followKeyboard } from "@loom/ui/lib/keyboard-focus";
import { styleScrollbars } from "@loom/ui/lib/scrollbars";
import addonA11y from "@storybook/addon-a11y";
import addonDocs from "@storybook/addon-docs";
import addonThemes, { withThemeByClassName } from "@storybook/addon-themes";
import { configure } from "storybook/test";
import { MINIMAL_VIEWPORTS } from "storybook/viewport";
import { QueryClientProvider } from "@tanstack/react-query";
import { PhotoServerContext } from "../src/photos/photo-server.ts";
import { SamplePhotoServer } from "../src/photos/photo-samples.ts";
import { AttachmentServerContext } from "../src/attachments/attachment-server.ts";
import { SampleAttachmentServer } from "../src/attachments/attachment-samples.ts";
import { useChatWidth } from "../src/chats/chat-width.ts";
import { quickNoteKey, useComposerStore } from "../src/chats/composer-store.ts";
import { TranscriptStoreContext } from "../src/chats/transcript-store.ts";
import { sampleTranscripts } from "../src/chats/chat-samples.ts";
import { useCodeSearches } from "../src/files/code-search-store.ts";
import { useFoldedRows } from "../src/databases/folded-rows.ts";
import { useShownRows } from "../src/databases/shown-rows.ts";
import { useDrafts } from "../src/files/drafts.ts";
import { ImageSourceContext } from "../src/files/image-source.ts";
import { storyImageSource } from "../src/files/image-samples.ts";
import { PageServerContext } from "../src/pages/page-server.ts";
import { SamplePageServers } from "../src/pages/page-samples.ts";
import { useIconPanel } from "../src/pages/icon-panel-store.ts";
import { useUnsent } from "../src/pages/unsent-store.ts";
import { useMovePage } from "../src/pages/move-page-store.ts";
import { closeRepeat } from "../src/repeats/repeat-store.ts";
import { usePaletteStore } from "../src/palette/palette-store.ts";
import { SampleSearchServer } from "../src/palette/search-samples.ts";
import { SearchServerContext } from "../src/palette/search-server.ts";
import { useRemoveProject } from "../src/projects/remove-project-store.ts";
import { useQuickNote } from "../src/quick-note/quick-note-store.ts";
import { NotesServerContext } from "../src/quick-note/waiting/notes-server.ts";
import { SampleNotesServer } from "../src/quick-note/waiting/waiting-samples.ts";
import { useNew } from "../src/shell/new-store.ts";
import { useRecent } from "../src/shell/recent-things.ts";
import { useSidebar } from "../src/shell/sidebar-store.ts";
import { useSideWidth } from "../src/shell/side-width-store.ts";
import { useTreeStore } from "../src/shell/tree-store.ts";
import { sideWidth, useRightSidebar } from "../src/workbench/right-sidebar-store.ts";
import { followLinks } from "./follow-links.ts";
import { holdStill, moveAgain } from "./still.ts";
import { nothingOnItsWay } from "./nothing-on-its-way.ts";
import { storyQueryClient } from "./story-data.ts";
import { drawAsItsScreen } from "./touch.ts";

// Every findBy and waitFor waits up to 5 s, not testing-library's 1 s: Monaco
// sets itself up, tokenizes and computes diffs in workers, which on a busy CI
// runner took past a second (CI runs 49013059966, 49015499613).
configure({ asyncUtilTimeout: 5000 });

connectToNothing();
followKeyboard();
styleScrollbars();

/** Set by the Vitest projects, which run every story in each theme; unset in the UI. */
declare const LOOM_STORY_THEME: "light" | "dark" | undefined;
const startingTheme = typeof LOOM_STORY_THEME === "undefined" ? "light" : LOOM_STORY_THEME;

export default definePreview({
  addons: [addonA11y(), addonDocs(), addonThemes()],
  // A fresh, seeded cache, transcript store, server of Pages and Search per story, so no story talks to
  // Loom's server.
  loaders: [
    async () => {
      await nothingOnItsWay();
      const queryClient = storyQueryClient();
      return {
        queryClient,
        transcripts: sampleTranscripts(),
        attachments: new SampleAttachmentServer(),
        photos: new SamplePhotoServer(),
        pageServers: new SamplePageServers(queryClient),
        search: new SampleSearchServer(queryClient),
        notes: new SampleNotesServer(queryClient),
      };
    },
  ],
  // What still glides to its place is faint, and is looked at once it is there.
  afterEach: async () => {
    await settling(document.body);
    // In Storybook itself, whoever tries the story sees it move.
    if (typeof LOOM_STORY_THEME === "undefined") moveAgain();
  },
  beforeEach: [
    // A story in German has `globals: { language: "de-DE" }`, one with €1,234.50 `formats: "en-US"`.
    ({ globals }) => {
      speak(globals.language as Language);
      writeLike(globals.formats as Formats);
    },
    // No story starts with the last one's ring.
    () => {
      document.documentElement.removeAttribute("data-keyboard");
    },
    holdStill,
    startClock,
    drawAsItsScreen,
    followLinks,
    // No story starts on another's Drafts: they are kept in localStorage, which
    // every story file shares, so one left over would show in the next.
    () => {
      useDrafts.setState({ drafts: {} });
    },
    // Nor with the panel for icons as another left it.
    () => {
      useIconPanel.setState(useIconPanel.getInitialState());
    },
    // Nor with words another couldn't send.
    () => {
      useUnsent.setState({ trouble: null, undelivered: {} });
    },
    // Nor with its quick note, which is kept there too.
    () => {
      useComposerStore.getState().take(quickNoteKey);
      useQuickNote.setState(useQuickNote.getInitialState());
    },
    // Nor under its toasts, which a new page would show again.
    () => {
      toast.dismiss();
    },
    // Nor in a sidebar another left hidden, folded or open, nor under its palette or
    // dialog, nor with what another had open.
    () => {
      useSidebar.setState({ hidden: false, unfolded: {}, drawer: false });
      useTreeStore.setState({ current: {} });
      usePaletteStore.setState({ open: false });
      useNew.setState({ addingProject: false, workspaceIn: null, repositoryFor: null });
      useMovePage.setState({ open: false, pageIds: [], opener: null });
      closeRepeat();
      useRemoveProject.setState({ open: false, project: null, opener: null });
      useSideWidth.setState({ width: null });
      useChatWidth.setState({ full: true });
      useRightSidebar.setState({ hidden: false, section: "files", width: sideWidth.first });
      useCodeSearches.setState({ searches: {}, fieldAsked: false });
      useRecent.setState({ keys: [] });
      useShownRows.setState({ most: {}, aside: {}, typed: {} });
      useFoldedRows.setState({ folded: {} });
    },
  ],
  decorators: [
    (Story, { loaded, globals }) => (
      // Another language draws all of it anew, as Loom does.
      <QueryClientProvider
        key={`${String(globals.language)} ${String(globals.formats)}`}
        client={loaded.queryClient}
      >
        <TranscriptStoreContext value={loaded.transcripts}>
          {/* Images come from bundled samples, never from the server's image route. */}
          <ImageSourceContext value={storyImageSource}>
            <PageServerContext value={loaded.pageServers.of}>
              <AttachmentServerContext value={loaded.attachments}>
                <PhotoServerContext value={loaded.photos}>
                  <SearchServerContext value={loaded.search}>
                    <NotesServerContext value={loaded.notes}>
                      <Story />
                    </NotesServerContext>
                  </SearchServerContext>
                </PhotoServerContext>
              </AttachmentServerContext>
            </PageServerContext>
          </ImageSourceContext>
        </TranscriptStoreContext>
      </QueryClientProvider>
    ),
    // applyDocumentTheme puts `light` or `dark` on <html>; tokens.css keys off `.dark`.
    withThemeByClassName({ themes: { light: "light", dark: "dark" }, defaultTheme: startingTheme }),
  ],
  parameters: {
    // An axe violation fails the story's test, in `pnpm test` and in the UI's test runner.
    a11y: { test: "error" },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    viewport: {
      options: {
        ...MINIMAL_VIEWPORTS,
        // The smallest window with both sidebars and the code (apps/web/src/workbench).
        "small-window": {
          name: "Small window",
          styles: { width: "1024px", height: "768px" },
          type: "desktop",
        },
        // One where a Page's text has room for a table beside its history.
        wide: {
          name: "Wide window",
          styles: { width: "1600px", height: "900px" },
          type: "desktop",
        },
        // The phone Loom is made to fit (docs/STYLEGUIDE.md, Small screens), as e2e/phone.spec.ts sizes it.
        phone: { name: "Phone", styles: { width: "360px", height: "780px" }, type: "mobile" },
      },
    },
    backgrounds: {
      options: {
        background: { name: "background", value: "var(--background)" },
        card: { name: "card", value: "var(--card)" },
        sidebar: { name: "sidebar", value: "var(--sidebar)" },
        muted: { name: "muted", value: "var(--muted)" },
      },
    },
    tanstack: {
      router: {
        // The app's routes read the QueryClient from router context (routes/__root.tsx).
        context: ({ storyContext }: { storyContext: { loaded: Record<string, unknown> } }) => ({
          queryClient: storyContext.loaded.queryClient,
        }),
      },
    },
  },
  globalTypes: {
    language: {
      description: "The language Loom speaks",
      toolbar: { icon: "globe", items: [...languages], dynamicTitle: true },
    },
    formats: {
      description: "Whose way of writing numbers and dates",
      toolbar: { icon: "calendar", items: [...formats], dynamicTitle: true },
    },
  },
  initialGlobals: {
    backgrounds: { value: "background" },
    language: firstLanguage,
    formats: defaultSettings.formats,
  },
});
