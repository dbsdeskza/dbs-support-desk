@echo off
title DBS Support Desk Release Manager
cd /d "%~dp0"
node scripts\release.js
echo.
pause
