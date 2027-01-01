@echo off
title DBS Support Desk — push work to git (for the other machine)
cd /d "%~dp0"
node scripts\sync.js push
echo.
pause
