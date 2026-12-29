// A git for a server to find first on its PATH: it notes what it is asked, takes its
// time over history while it is held up, and then has the real git do it.

import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs";
import { delimiter, join } from "node:path";
import { writeFileAtomic } from "../atomic-file.ts";
import { runPowerShell } from "../doctor/host-command.ts";
import { runGit } from "../git/git-runner.ts";

export interface StandInGit {
  /** The PATH that has it first. */
  path: string;
  /** What it was asked since this was last called, or since the start; a line for each. */
  asked: () => string[];
  /** Has every `git log` wait, or each in the repository at this path. */
  holdUp: (repository?: string) => Promise<void>;
  goOn: () => void;
}

/** Puts one into `folder`, which has to be there and is the caller's to delete. */
export async function standInGit(folder: string): Promise<StandInGit> {
  const [notes, held] = [join(folder, "notes"), join(folder, "held")];
  await writeFileAtomic(notes, "");
  const at = (await runGit(["--exec-path"], { cwd: folder, kind: "read" })).stdout.trim();
  await (process.platform === "win32" ? program : script)(folder, { notes, held, at });
  let heard = 0;
  return {
    path: `${folder}${delimiter}${process.env["PATH"]}`,
    asked: () => {
      const all = readFileSync(notes, "utf8").split("\n").filter(Boolean);
      const lines = all.slice(heard);
      heard = all.length;
      return lines;
    },
    holdUp: (repository = "") => writeFileAtomic(held, repository),
    goOn: () => rmSync(held, { force: true }),
  };
}

interface Paths {
  notes: string;
  held: string;
  /** The folder of the real git's own programs. */
  at: string;
}

async function script(folder: string, { notes, held, at }: Paths): Promise<void> {
  const path = join(folder, "git");
  await writeFileAtomic(
    path,
    `#!/bin/sh
echo "$*" >> "${notes}"
case "$*" in *" log "*)
  while [ -e "${held}" ]; do
    case "$PWD" in "$(cat "${held}")"*) sleep 0.05;; *) break;; esac
  done;;
esac
exec "${at}/git" "$@"
`,
  );
  chmodSync(path, 0o755);
}

/** Windows starts no script as `git`, only a program; it has a compiler for one. */
async function program(folder: string, { notes, held, at }: Paths): Promise<void> {
  const [source, path] = [join(folder, "git.cs"), join(folder, "git.exe")];
  await writeFileAtomic(
    source,
    `using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

static class Git {
  static int Main(string[] args) {
    string asked = string.Join(" ", args);
    for (;;) {
      try { File.AppendAllText(@"${notes}", asked + "\\n"); break; }
      // Another one notes something right now.
      catch (IOException) { Thread.Sleep(5); }
    }
    while (asked.Contains(" log ")) {
      string where;
      try { where = File.ReadAllText(@"${held}"); }
      catch (FileNotFoundException) { break; }
      catch (IOException) { Thread.Sleep(5); continue; }
      if (!Directory.GetCurrentDirectory().StartsWith(where, StringComparison.OrdinalIgnoreCase)) break;
      Thread.Sleep(50);
    }
    // The arguments as they came, so that none has to be quoted again.
    string line = Environment.CommandLine;
    int end = line[0] == '"' ? line.IndexOf('"', 1) + 1 : (line + " ").IndexOf(' ');
    var real = new ProcessStartInfo(@"${join(at, "git.exe")}", line.Substring(end));
    real.UseShellExecute = false;
    using (var git = Process.Start(real)) {
      git.WaitForExit();
      return git.ExitCode;
    }
  }
}
`,
  );
  const { stdout, stderr } = await runPowerShell(
    `$ErrorActionPreference = 'Stop'
Add-Type -Path '${source}' -OutputAssembly '${path}' -OutputType ConsoleApplication`,
    { timeoutMs: 60_000 },
  );
  if (!existsSync(path)) throw new Error(`No git.exe was made: ${stdout}${stderr}`);
}
