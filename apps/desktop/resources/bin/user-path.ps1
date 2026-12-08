# Adds a folder to the user's PATH, or removes it (plan step 6.4). The
# installer runs it with -Add on install and update, and the uninstaller with
# -Remove. It edits HKCU\Environment directly, keeping the value's type and any
# %VARIABLES% in it unexpanded, which [Environment]::SetEnvironmentVariable
# would not. The installer broadcasts the change afterwards.
#
#   user-path.ps1 (-Add | -Remove) <folder> [-Key <subkey of HKCU>]

param(
  [Parameter(Mandatory = $true)][string]$Folder,
  [switch]$Add,
  [switch]$Remove,
  # Tests point this at a scratch key.
  [string]$Key = 'Environment'
)

$ErrorActionPreference = 'Stop'
if ($Add -eq $Remove) { throw 'Pass exactly one of -Add or -Remove.' }

$target = $Folder.TrimEnd('\')
$environment = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($Key)
try {
  $current = $environment.GetValue(
    'Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  $kind = [Microsoft.Win32.RegistryValueKind]::ExpandString
  if ($environment.GetValueNames() -contains 'Path') { $kind = $environment.GetValueKind('Path') }

  # Every other entry stays, in order; this folder appears at most once, last.
  $entries = @($current -split ';' | Where-Object { $_ -and ($_.TrimEnd('\') -ne $target) })
  if ($Add) { $entries += $target }
  $next = $entries -join ';'

  if ($next -ne $current) {
    if ($next) { $environment.SetValue('Path', $next, $kind) }
    else { $environment.DeleteValue('Path', $false) }
  }
} finally {
  $environment.Close()
}
