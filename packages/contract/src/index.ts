import { defineContract } from "./procedure.ts";
import { system } from "./system.ts";

export const contractVersion = 0;

/** Every procedure the server offers. */
export const contract = defineContract({ system });
export type Contract = typeof contract;

export * from "./live.ts";
export * from "./procedure.ts";
export * from "./system.ts";
export * from "./host.ts";
