#!/bin/bash
# Double-click on a Mac to start the web GUI.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get it from https://nodejs.org, then try again."
  read -p "Press ENTER to close."
  exit 1
fi
[ -d node_modules ] || npm install
[ -f .env ] || cp .env.example .env
npm start
