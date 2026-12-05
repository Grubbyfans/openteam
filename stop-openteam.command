#!/bin/sh
# macOS: keep paths relative to this launcher, including folders with spaces.
cd "$(dirname "$0")" || exit 1
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PATH
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'Node.js 24+ with npm is required. Install it from https://nodejs.org/ and retry.'
  [ ! -t 0 ] || read -r reply
  exit 1
fi
node "$PWD/local-deploy/openteam-deploy.mjs" stop
result=$?
if [ -t 0 ]; then
  printf '%s\n' 'Press Enter to close this window.'
  read -r reply
fi
exit "$result"
