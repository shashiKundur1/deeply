#!/bin/bash
# Bundle app modules for node testing with browser/capacitor deps stubbed.
set -e
cd "$(dirname "$0")/.."
EB="npx -y esbuild@0.28.2"
OUT=tests/dist
mkdir -p $OUT
COMMON='--bundle --format=esm --platform=node --define:import.meta.env={"VITE_GEMINI_API_KEY":"test","VITE_DEEPGRAM_API_KEY":"test","VITE_CARTESIA_API_KEY":"test","VITE_MEM0_API_KEY":"test"}'
$EB src/lib/engine.ts     $COMMON --outfile=$OUT/engine.mjs
$EB src/lib/activities.ts $COMMON --outfile=$OUT/activities.mjs
$EB src/lib/notifyplan.ts $COMMON --outfile=$OUT/notifyplan.mjs
$EB src/lib/cartesia.ts   $COMMON --alias:@capacitor/core=$PWD/tests/stubs.mjs --outfile=$OUT/cartesia.mjs
$EB src/lib/counselor.ts  $COMMON --alias:@capacitor/core=$PWD/tests/stubs.mjs --alias:react=$PWD/tests/react-stub.mjs --outfile=$OUT/counselor.mjs
$EB src/lib/store.ts      $COMMON --alias:react=$PWD/tests/react-stub.mjs --outfile=$OUT/store.mjs
echo "bundles built"
