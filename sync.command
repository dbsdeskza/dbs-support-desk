#!/bin/sh
# Machine sync — double-click on macOS. Usage: ./sync.command push|pull
cd "$(dirname "$0")"
if [ -z "$1" ]; then
  echo "Usage: ./sync.command push   (send this machine's work to git)"
  echo "       ./sync.command pull   (fetch the other machine's work)"
  exit 1
fi
node scripts/sync.js "$1"
