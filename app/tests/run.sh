#!/bin/bash
# Program-level test suite. Run before any UI work or build.
set -e
cd "$(dirname "$0")"
./build.sh > /dev/null
fail=0
for t in engine activities notifyplan core; do
  echo "── $t"
  node $t.test.mjs || fail=1
done
[ $fail -eq 0 ] && echo "ALL SUITES GREEN" || { echo "FAILURES PRESENT"; exit 1; }
