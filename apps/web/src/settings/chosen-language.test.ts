// @vitest-environment happy-dom
import { defaultSettings, type Settings } from "@loom/contract";
import { speak, spoken } from "@loom/language";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { saveSettings, saveSettingsKey } from "./save-settings.ts";

/** What the browser keeps, or null where its storage is off. */
let kept: Map<string, string> | null;
beforeEach(() => {
  kept = new Map();
  const held = () => {
    if (!kept) throw new Error("Storage is off");
    return kept;
  };
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => held().get(key) ?? null,
    setItem: (key: string, value: string) => void held().set(key, value),
  });
});
afterEach(() => {
  speak("en-US");
  vi.unstubAllGlobals();
});

async function followed() {
  const { followLanguage } = await import("./chosen-language.ts");
  const { settingsQuery } = await import("./settings-query.ts");
  const queryClient = new QueryClient();
  const now = (patch: Partial<Settings>) =>
    void queryClient.setQueryData(settingsQuery.queryKey, { ...defaultSettings, ...patch });
  now({});
  const reload = vi.fn<() => void>();
  followLanguage(queryClient, reload);
  return { queryClient, now, reload };
}

/** Query tells its observers a moment later. */
const told = () => new Promise((resolve) => setTimeout(resolve, 5));

test("a window loads anew in the language chosen elsewhere, and only for that", async () => {
  const { now, reload } = await followed();
  now({ appearance: "dark" });
  await told();
  expect(reload).not.toHaveBeenCalled();
  now({ language: "de-DE" });
  await told();
  expect(reload).toHaveBeenCalledOnce();
  expect(kept?.get("loom.language")).toBe("de-DE");
});

test("the window that chose it waits until the server has it", async () => {
  const { queryClient, now, reload } = await followed();
  const saved = Promise.withResolvers<void>();
  queryClient.setMutationDefaults(saveSettingsKey, {
    mutationFn: () => saved.promise,
    onMutate: () => now({ language: "de-DE" }),
  });
  saveSettings(queryClient, { language: "de-DE" });
  await told();
  expect(reload).not.toHaveBeenCalled();
  saved.resolve();
  await told();
  expect(reload).toHaveBeenCalled();
});

test("without storage it speaks the other language as it is, for a load would forget it", async () => {
  const { now, reload } = await followed();
  kept = null;
  now({ language: "de-DE" });
  await told();
  expect(reload).not.toHaveBeenCalled();
  expect(spoken()).toBe("de-DE");
  expect(document.documentElement.lang).toBe("de-DE");
});
