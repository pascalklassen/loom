import { defineContract } from "./procedure.ts";
import { projectContract } from "./project.ts";
import { settingsContract } from "./settings.ts";
import { system } from "./system.ts";

export const contractVersion = 0;

/** Every procedure the server offers. */
export const contract = defineContract({
  system,
  project: projectContract,
  settings: settingsContract,
});
export type Contract = typeof contract;

export * from "./agent.ts";
export * from "./live.ts";
export * from "./live-list.ts";
export * from "./procedure.ts";
export * from "./project.ts";
export * from "./settings.ts";
export * from "./system.ts";
export * from "./host.ts";
