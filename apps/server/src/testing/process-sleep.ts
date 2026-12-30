// Puts a process to sleep, as if its computer slept: whoever calls it gets no
// answer, and no error either, since the system still takes the connection.

import { runPowerShell } from "../doctor/host-command.ts";

/** Resolves once the process stands still. */
export const fallAsleep = (pid: number) => tell(pid, "SIGSTOP", "NtSuspendProcess");
/** Resolves once it goes on where it was. */
export const wakeUp = (pid: number) => tell(pid, "SIGCONT", "NtResumeProcess");

async function tell(pid: number, signal: NodeJS.Signals, call: string): Promise<void> {
  if (process.platform !== "win32") {
    process.kill(pid, signal);
    return;
  }
  // Windows has no such signals, but does the same by a call of its own.
  const { exitCode, stderr } = await runPowerShell(`
$ErrorActionPreference = 'Stop'
Add-Type -Namespace Loom -Name Sleep -MemberDefinition '[DllImport("ntdll.dll")] public static extern int ${call}(IntPtr process);'
$status = [Loom.Sleep]::${call}((Get-Process -Id ${pid}).Handle)
if ($status -ne 0) { throw "${call} said $status" }`);
  if (exitCode !== 0) throw new Error(`Couldn't tell process ${pid} ${signal}: ${stderr}`);
}
