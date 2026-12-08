import { deviceContract } from "./device.ts";
import { doctorContract } from "./doctor.ts";
import { presenceContract } from "./presence.ts";
import { defineContract } from "./procedure.ts";
import { projectContract } from "./project.ts";
import { sessionContract } from "./session.ts";
import { settingsContract } from "./settings.ts";
import { taskContract } from "./task.ts";
import { system } from "./system.ts";

export const contractVersion = 0;

/** Every procedure the server offers. */
export const contract = defineContract({
  system,
  doctor: doctorContract,
  device: deviceContract,
  presence: presenceContract,
  project: projectContract,
  session: sessionContract,
  settings: settingsContract,
  task: taskContract,
});
export type Contract = typeof contract;

export * from "./agent.ts";
export * from "./device.ts";
export * from "./doctor.ts";
export * from "./live.ts";
export * from "./live-list.ts";
export * from "./presence.ts";
export * from "./procedure.ts";
export * from "./project.ts";
export * from "./session.ts";
export * from "./settings.ts";
export * from "./system.ts";
export * from "./task.ts";
export * from "./host.ts";
