@echo off
cd /d C:\code\beta\dbs360-support
echo Starting DBS360 Support Widget (STAGING PREVIEW: dbs360-stage-dc9e0edc)
echo Isolated profile: %APPDATA%\dbs360-support-staging-preview
echo Live app and live database are NOT touched. Outbound mail is suppressed.
set ELECTRON_RUN_AS_NODE=
set DBS360_STAGING_PREVIEW=1
set DBS360_DISABLE_OUTBOUND_MAIL=1
set GCLOUD_PROJECT=dbs360-stage-dc9e0edc
set GOOGLE_CLOUD_PROJECT=dbs360-stage-dc9e0edc
node_modules\.bin\electron.cmd staging-main.js
