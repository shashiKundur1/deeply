#!/bin/bash
# Bundle app modules for node testing with browser/capacitor deps stubbed.
set -e
cd "$(dirname "$0")/.."
EB="npx -y esbuild@0.28.2"
OUT=tests/dist
mkdir -p $OUT
# inject the REAL keys so live suites exercise the shipped code path unmodified
ENVJSON=$(node -e '
const fs=require("fs");
const e=fs.readFileSync("../.env","utf8");
const o={};
for (const m of e.matchAll(/^([A-Z0-9_]+)=(.*)$/gm)) o["VITE_"+m[1]]=m[2].trim();
process.stdout.write(JSON.stringify(o));
')
COMMON="--bundle --format=esm --platform=node --define:import.meta.env=$ENVJSON" 
$EB src/lib/engine.ts     $COMMON --outfile=$OUT/engine.mjs
$EB src/lib/activities.ts $COMMON --outfile=$OUT/activities.mjs
$EB src/lib/notifyplan.ts $COMMON --outfile=$OUT/notifyplan.mjs
$EB src/lib/cartesia.ts   $COMMON --alias:@capacitor/core=$PWD/tests/stubs.mjs --outfile=$OUT/cartesia.mjs
$EB src/lib/counselor.ts  $COMMON --alias:@capacitor/core=$PWD/tests/stubs.mjs --alias:react=$PWD/tests/react-stub.mjs --outfile=$OUT/counselor.mjs
$EB src/lib/store.ts      $COMMON --alias:react=$PWD/tests/react-stub.mjs --outfile=$OUT/store.mjs
$EB tests/entry.ts       $COMMON --alias:@capacitor/core=$PWD/tests/stubs.mjs --alias:react=$PWD/tests/react-stub.mjs --outfile=$OUT/app.mjs
echo "bundles built"
