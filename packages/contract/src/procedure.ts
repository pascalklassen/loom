// Loom's base procedure. Every procedure in the contract is built from
// `procedure(meta)`, which requires a permission tier and the caller kinds
// allowed to call it (docs/decisions/one-wire.md). `defineContract` refuses,
// at typecheck, any procedure built some other way.

import { oc, type ContractRouter } from "@orpc/contract";

export const permissionTiers = ["read", "operate", "admin"] as const;
export type PermissionTier = (typeof permissionTiers)[number];

export const callerKinds = ["person", "agent"] as const;
export type CallerKind = (typeof callerKinds)[number];

export interface LoomMeta {
  readonly permission: PermissionTier;
  /** Who may call. Never empty. */
  readonly callers: readonly [CallerKind, ...CallerKind[]];
}

/** Starts a procedure. Chain `.input()` and `.output()` from here. */
export function procedure(meta: LoomMeta) {
  return oc.$meta<LoomMeta>(meta);
}

/** The contract, or a part of it. Every procedure must carry `LoomMeta`. */
export function defineContract<const T extends ContractRouter<LoomMeta>>(router: T): T {
  return router;
}

/** Whether a caller of `kind` may call a procedure with `meta`. */
export function callerAllowed(meta: LoomMeta, kind: CallerKind): boolean {
  return meta.callers.includes(kind);
}
