$ErrorActionPreference = 'Stop'
foreach ($spec in @(@{ Name = 'OPM Q2_0 API from NAS'; Port = 8082 }, @{ Name = 'OPM model control 11502 from NAS'; Port = 11502 })) {
    $rule = Get-NetFirewallRule -DisplayName $spec.Name -ErrorAction SilentlyContinue
    if ($rule) {
        Set-NetFirewallRule -DisplayName $spec.Name -Enabled True -Action Allow -Direction Inbound
        Set-NetFirewallAddressFilter -AssociatedNetFirewallRule $rule -LocalAddress '192.168.0.197' -RemoteAddress '192.168.0.198'
        Set-NetFirewallPortFilter -AssociatedNetFirewallRule $rule -Protocol TCP -LocalPort $spec.Port
    } else {
        New-NetFirewallRule -DisplayName $spec.Name -Direction Inbound -Action Allow -Enabled True -Profile Any `
            -Protocol TCP -LocalPort $spec.Port -LocalAddress '192.168.0.197' -RemoteAddress '192.168.0.198' | Out-Null
    }
}
