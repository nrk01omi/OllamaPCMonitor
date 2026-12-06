$ErrorActionPreference = 'Stop'
$name = 'OPM Q2_0 API from NAS'
$rule = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
if ($rule) {
    Set-NetFirewallRule -DisplayName $name -Enabled True -Action Allow -Direction Inbound
    Set-NetFirewallAddressFilter -AssociatedNetFirewallRule $rule -LocalAddress '192.168.0.197' -RemoteAddress '192.168.0.198'
    Set-NetFirewallPortFilter -AssociatedNetFirewallRule $rule -Protocol TCP -LocalPort 8082
} else {
    New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Enabled True -Profile Any `
        -Protocol TCP -LocalPort 8082 -LocalAddress '192.168.0.197' -RemoteAddress '192.168.0.198' | Out-Null
}
