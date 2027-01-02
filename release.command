#!/bin/sh
# DBS Support Desk Release Manager — double-click on macOS (or: ./release.command)
cd "$(dirname "$0")"
node scripts/release.js
