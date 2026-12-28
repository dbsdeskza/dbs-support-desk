@echo off
cd /d C:\code\beta\dbs360-support
echo Starting DBS360 Support Widget (STAGING PREVIEW: dbs360-stage-dc9e0edc)
echo Isolated profile: %APPDATA%\dbs360-support-staging-preview
echo Live app and live database are NOT touched. Outbound mail is suppressed.
echo Remote support flow: agent requests go through the local staging relay (127.0.0.1:47831).

rem Start the staging relay in its own window if it is not already listening.
powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri http://127.0.0.1:47831/health -TimeoutSec 3; if ($r.staging -ne 'dbs360-stage-dc9e0edc') { exit 2 } } catch { exit 1 }"
if errorlevel 1 (
  start "DBS360 staging remote support relay" cmd /k C:\code\beta\staging-local\staging-remote-relay.cmd
  timeout /t 8 /nobreak >nul
)

set ELECTRON_RUN_AS_NODE=
set DBS360_STAGING_PREVIEW=1
set DBS360_DISABLE_OUTBOUND_MAIL=1
set GCLOUD_PROJECT=dbs360-stage-dc9e0edc
set GOOGLE_CLOUD_PROJECT=dbs360-stage-dc9e0edc
set DBS360_STAGING_RELAY_PORT=47831
node_modules\.bin\electron.cmd staging-main.js
