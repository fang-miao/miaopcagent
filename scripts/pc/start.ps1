$root = $PSScriptRoot
$node = (Get-Command node).Source
$config = Get-Content "$root\config.json" -Raw | ConvertFrom-Json
$tunnels = @($config.tunnels | ForEach-Object {
  @{ Name = $_.name; Key = (Join-Path $root $_.key); Host_ = $_.host; Proc = $null }
})
while ($true) {
  if (Test-Path "$root\STOP") {
    # Kill switch on: do not (re)start agent or tunnels.
    Start-Sleep -Seconds 10
    continue
  }
  if (-not (Get-NetTCPConnection -LocalPort 8766 -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath $node -ArgumentList "agent.js" -WorkingDirectory $root -WindowStyle Hidden `
      -RedirectStandardOutput "$root\agent.log" -RedirectStandardError "$root\agent.err.log"
    Start-Sleep -Seconds 2
  }
  if (Test-Path "$root\everything\everything.exe") {
    $ev = Get-CimInstance Win32_Process -Filter "Name='everything.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -match 'instance MiaoPCAgent' }
    if (-not $ev) {
      Start-Process "$root\everything\everything.exe" -ArgumentList '-instance','MiaoPCAgent','-startup','-config',"$root\everything\Everything.ini",'-db',"$root\everything\Everything.db" -WindowStyle Hidden
    }
  }
  foreach ($t in $tunnels) {
    if (-not $t.Proc -or $t.Proc.HasExited) {
      $sshArgs = @("-N","-o","StrictHostKeyChecking=accept-new","-o","ServerAliveInterval=30",
        "-o","ServerAliveCountMax=3","-o","ExitOnForwardFailure=yes","-o","ConnectTimeout=15",
        "-i",$t.Key,"-R","127.0.0.1:18766:127.0.0.1:8766",$t.Host_)
      $t.Proc = Start-Process -FilePath "ssh" -ArgumentList $sshArgs -WorkingDirectory $root -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$root\tunnel-$($t.Name).log" -RedirectStandardError "$root\tunnel-$($t.Name).err.log"
    }
  }
  Start-Sleep -Seconds 5
}
