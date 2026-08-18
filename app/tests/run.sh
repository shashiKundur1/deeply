#!/bin/bash
# Program-level test suite. Default: offline suites. `./tests/run.sh live` adds
# live-API suites (kb retrieval, kb-grounded chat, emotion balance) — costs API calls.
set -e
cd "$(dirname "$0")"
./build.sh > /dev/null
fail=0
for t in engine activities notifyplan core; do
  echo "── $t"
  node $t.test.mjs || fail=1
done
if [ "$1" = "live" ]; then
  for t in kb kb-probes kbchat emotion comms prosody prosody-scale emotion-tags tag-regression voice-path app-defaults language; do
    echo "── $t (live)"
    node $t.test.mjs || fail=1
  done
fi
[ $fail -eq 0 ] && echo "ALL SUITES GREEN" || { echo "FAILURES PRESENT"; exit 1; }
