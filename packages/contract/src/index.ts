import { defineContract } from "./procedure.ts";
import { projectContract } from "./project.ts";
import { system } from "./system.ts";

export const contractVersion = 0;

/** Every procedure the server offers. */
export const contract = defineContract({ system, project: projectContract });
export type Contract = typeof contract;

export * from "./live.ts";
export * from "./live-list.ts";
export * from "./procedure.ts";
export * from "./project.ts";
export * from "./system.ts";
export * from "./host.ts";
