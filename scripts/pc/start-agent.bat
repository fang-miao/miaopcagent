@echo off
rem MiaoPCAgent one-click start: clear STOP file; watchdog restarts agent + tunnel.
cd /d %~dp0
if exist STOP del STOP
echo MiaoPCAgent start signal sent. Watchdog will restart it within ~10 seconds.
pause
