@echo off
setlocal
title DBS360 Support - Limited Demo
echo.
echo LIMITED SUPPORT DEMO - FICTIONAL DATA ONLY
echo This opens the beta widget and provides a simulated device pairing code.
echo Tickets, remote support, toolbox and updates are not available.
echo The DBS360 desktop demo is not ready yet.
echo.
set "BETA_SUPPORT_CONTROLLER=C:\code\beta\dbs360\scripts\beta-support-launch.js"
set "BETA_SUPPORT_ELECTRON=%~dp0node_modules\electron\dist\electron.exe"
set "DBS360_BETA_INTERACTIVE=1"
set "GCLOUD_PROJECT=demo-dbs360-beta"
set "GOOGLE_CLOUD_PROJECT=demo-dbs360-beta"
set "FIRESTORE_EMULATOR_HOST=127.0.0.1:18885"
set "FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:19099"
set "FUNCTIONS_EMULATOR_HOST=127.0.0.1:15001"
set "FUNCTIONS_DISCOVERY_TIMEOUT=45"
set "GOOGLE_APPLICATION_CREDENTIALS="
set "FIREBASE_TOKEN="
set "FIREBASE_CONFIG="
set "NODE_OPTIONS="
set "NODE_PATH="
set "ELECTRON_RUN_AS_NODE="
if not exist "%BETA_SUPPORT_CONTROLLER%" goto missing
if not exist "%BETA_SUPPORT_ELECTRON%" goto missing
where node.exe >nul 2>&1
if errorlevel 1 goto missing
call node "%BETA_SUPPORT_CONTROLLER%" --preflight
if errorlevel 1 goto failed
call node "%BETA_SUPPORT_CONTROLLER%" --check
if not errorlevel 1 goto run
echo Starting the dedicated demo emulators. This may take a minute.
where firebase.cmd >nul 2>&1
if errorlevel 1 goto missing
call firebase.cmd emulators:exec --config "C:\code\beta\dbs360\firebase.beta.json" --project demo-dbs360-beta --only auth,firestore,functions "call C:\code\beta\dbs360\scripts\beta-run-support.cmd"
if errorlevel 1 goto failed
exit /b 0

:run
call node "%BETA_SUPPORT_CONTROLLER%" "%BETA_SUPPORT_ELECTRON%"
if errorlevel 1 goto failed
exit /b 0

:missing
echo Demo files, Node.js, Electron or Firebase CLI are missing.
echo No live app was started.
pause
exit /b 1

:failed
echo The demo did not start or clean up successfully. See the error above.
echo No live app was started.
echo.
pause
exit /b 1
