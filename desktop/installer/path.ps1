# Adds a folder to the user's PATH, or removes it. The PATH is read and written unexpanded, so
# entries such as %USERPROFILE%\bin stay as the user wrote them.
param(
    [Parameter(Mandatory)][ValidateSet('add', 'remove')][string]$Action,
    [Parameter(Mandatory)][string]$Folder
)

$key = Get-Item -Path 'HKCU:\Environment'
$current = $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
$entries = @($current -split ';' | Where-Object { $_ -ne '' -and $_.TrimEnd('\') -ne $Folder.TrimEnd('\') })

if ($Action -eq 'add') {
    $entries += $Folder
}

$updated = $entries -join ';'

if ($updated -ne $current) {
    Set-ItemProperty -Path 'HKCU:\Environment' -Name 'Path' -Value $updated -Type ExpandString
    # Setting any user variable through .NET tells running programs that the environment changed.
    [Environment]::SetEnvironmentVariable('LOOM_PATH_CHANGED', '1', 'User')
    [Environment]::SetEnvironmentVariable('LOOM_PATH_CHANGED', $null, 'User')
}
