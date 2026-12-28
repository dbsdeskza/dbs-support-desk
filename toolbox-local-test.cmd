@echo off
cd /d C:\code\beta\dbs360-support
echo Quit the installed DBS Support Desk before starting this local test.
echo The DBS Toolbox is the gear icon at the top right.
echo Local test toolbox password: DBS-Toolbox-Test
set ELECTRON_RUN_AS_NODE=
node_modules\.bin\electron.cmd local-live-main.js