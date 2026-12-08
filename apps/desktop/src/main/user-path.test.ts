// resources/bin/user-path.ps1 (plan step 6.4), which the installer runs to put
// the `loom` command on the user's PATH. Run against a scratch key under
// HKCU, never the real Environment key.

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";

const script = fileURLToPath(new URL("../../resources/bin/user-path.ps1", import.meta.url));
const key = `Software\\LoomTest-${randomUUID()}`;
const bin = "C:\\Users\\me\\AppData\\Local\\Programs\\Loom\\resources\\bin";

function powershell(command: string): string {
  return execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
    { encoding: "utf8" },
  ).trim();
}

const run = (action: "-Add" | "-Remove", folder = bin) =>
  powershell(`& '${script}' ${action} -Folder '${folder}' -Key '${key}'`);

/** The raw value and its registry type, or null when there is no Path. */
function read(): { value: string; kind: string } | null {
  const out = powershell(
    `$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${key}'); ` +
      `if ($k -and ($k.GetValueNames() -contains 'Path')) { ` +
      `$k.GetValueKind('Path').ToString() + '|' + ` +
      `$k.GetValue('Path','',[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) }`,
  );
  if (!out) return null;
  const [kind, ...value] = out.split("|");
  return { kind: kind!, value: value.join("|") };
}

function seed(value: string, kind: "String" | "ExpandString") {
  powershell(
    `[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('${key}').SetValue('Path','${value}','${kind}')`,
  );
}

// Each step starts PowerShell, whose first start on a CI runner takes seconds.
describe.runIf(process.platform === "win32")("user-path.ps1", { timeout: 60_000 }, () => {
  afterEach(
    () => powershell(`Remove-Item -Path 'HKCU:\\${key}' -Recurse -ErrorAction SilentlyContinue`),
    60_000,
  );

  test("adds the folder once, after the entries already there, keeping %VARIABLES%", () => {
    seed("%USERPROFILE%\\bin;C:\\tools", "ExpandString");
    run("-Add");
    run("-Add");
    expect(read()).toEqual({
      kind: "ExpandString",
      value: `%USERPROFILE%\\bin;C:\\tools;${bin}`,
    });
  });

  test("keeps a plain String value a String", () => {
    seed("C:\\tools", "String");
    run("-Add");
    expect(read()).toEqual({ kind: "String", value: `C:\\tools;${bin}` });
  });

  test("adds to a missing Path, and removing the only entry removes the value", () => {
    run("-Add");
    expect(read()).toEqual({ kind: "ExpandString", value: bin });
    run("-Remove");
    expect(read()).toBeNull();
  });

  test("removes the folder, written with or without a trailing slash, and nothing else", () => {
    seed(`C:\\tools;${bin}\\;%USERPROFILE%\\bin;${bin}`, "ExpandString");
    run("-Remove");
    expect(read()).toEqual({ kind: "ExpandString", value: "C:\\tools;%USERPROFILE%\\bin" });
  });
});
