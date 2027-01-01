@echo off
title DBS Support Desk — pull latest code from git
cd /d "%~dp0"
node scripts\sync.js pull
echo.
pause
