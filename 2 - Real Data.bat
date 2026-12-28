@echo off
setlocal
title DBS360 Support - Real Data
echo.
echo WARNING: REAL DATA
echo This starts the current source code in this folder against live services.
echo An enrolled device may automatically contact live services.
echo This version still uses the legacy ticket delivery path, not the beta flow.
echo.
choice /C YN /N /M "Start the live app? [Y/N] "
if errorlevel 2 goto cancelled
if errorlevel 1 goto start
goto cancelled

:start
cd /d "%~dp0"
if errorlevel 1 goto failed
where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo npm was not found. Install the project prerequisites before starting.
  pause
  exit /b 1
)
set "USE_FIRESTORE_EMULATOR=false"
set "FIRESTORE_EMULATOR_HOST="
set "FIREBASE_AUTH_EMULATOR_HOST="
set "FUNCTIONS_EMULATOR_HOST="
set "FIREBASE_DATABASE_EMULATOR_HOST="
set "FIREBASE_STORAGE_EMULATOR_HOST="
set "GCLOUD_PROJECT="
set "GOOGLE_CLOUD_PROJECT="
set "DBS360_BETA_INTERACTIVE="
call npm start
set "APP_EXIT=%ERRORLEVEL%"
if not "%APP_EXIT%"=="0" (
  echo The app exited with an error.
  pause
)
exit /b %APP_EXIT%

:cancelled
echo The live app was not started.
exit /b 1

:failed
echo Could not open the app folder.
pause
exit /b 1
