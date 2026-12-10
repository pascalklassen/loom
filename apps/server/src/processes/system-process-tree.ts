// The ProcessTree for the platform the server runs on.

import { linuxProcessTree } from "./linux-process-tree.ts";
import { posixProcessTree } from "./posix-process-tree.ts";
import type { ProcessTree } from "./process-tree.ts";
import { windowsProcessTree } from "./windows-process-tree.ts";

let tree: ProcessTree | undefined;

export function systemProcessTree(): ProcessTree {
  tree ??=
    process.platform === "win32"
      ? windowsProcessTree()
      : process.platform === "linux"
        ? linuxProcessTree()
        : posixProcessTree();
  return tree;
}
