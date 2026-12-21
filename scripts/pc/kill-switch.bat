@echo off
rem MiaoPCAgent one-click kill switch: create STOP file and kill agent + tunnel.
rem The start.ps1 watchdog sees STOP and will not restart them.
cd /d %~dp0
type nul > STOP
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'agent\.js') -or ($_.Name -eq 'ssh.exe' -and $_.CommandLine -match 'tunnel_key') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo MiaoPCAgent stopped. Run start-agent.bat to bring it back.
pause
