#!/bin/bash
# Program-level test suite. Default: offline suites. `./tests/run.sh live` adds
# live-API suites (retrieval, grounded chat, both voice engines, Elena behaviour) — costs API calls.
set -e
cd "$(dirname "$0")"
./build.sh > /dev/null
fail=0
for t in engine activities notifyplan core memory matrix gemini; do
  echo "── $t"
  node $t.test.mjs || fail=1
done
if [ "$1" = "live" ]; then
  for t in kb kb-probes kbchat emotion comms voice gemini-voice live-voice deeply app-defaults language behaviour; do
    echo "── $t (live)"
    node $t.test.mjs || fail=1
  done
fi
[ $fail -eq 0 ] && echo "ALL SUITES GREEN" || { echo "FAILURES PRESENT"; exit 1; }
