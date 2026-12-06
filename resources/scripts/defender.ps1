# What Loom asks of Microsoft Defender: whether it scans files as they are written, and to leave
# Loom's folders out of those scans. Excluding needs an administrator, so Loom runs it elevated, and
# reads only its exit code: 0 when every folder is excluded, 3 when Defender kept some scanned, as
# a policy of the organisation managing the PC can, and anything else when Defender refused.
param(
    [Parameter(Mandatory)][ValidateSet('status', 'exclude')][string]$Action,
    [Parameter(ValueFromRemainingArguments)][string[]]$Paths = @()
)

if ($Action -eq 'status') {
    try {
        $status = Get-MpComputerStatus -ErrorAction Stop
        if ($status.RealTimeProtectionEnabled) { 'on' } else { 'off' }
    } catch {
        # Defender isn't the antivirus here, or isn't running.
        'off'
    }
    exit 0
}

try {
    Add-MpPreference -ExclusionPath $Paths -ErrorAction Stop
} catch {
    exit 2
}

$excluded = @((Get-MpPreference).ExclusionPath)
if (@($Paths | Where-Object { $excluded -notcontains $_ }).Count -gt 0) {
    exit 3
}
exit 0
