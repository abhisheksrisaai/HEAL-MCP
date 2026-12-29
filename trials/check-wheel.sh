#!/bin/sh
# Run from the checkout with a freshly installed wheel on PATH.
set -eu
project=$(mktemp -d)
heal-mcp init --directory "$project"
ln -s "$PWD/node_modules" "$project/node_modules"
mkdir "$project/trials"
cp trials/vue.config.ts "$project/trials/"
sed 's|../src/playwright|../healmcp-setup/fixture/playwright|' trials/vue.spec.ts > "$project/trials/vue.spec.ts"
(
  cd "$project"
  node_modules/.bin/playwright test -c trials/vue.config.ts --trace on
)
python trials/replay.py "$project"/test-results/*/trace.zip
