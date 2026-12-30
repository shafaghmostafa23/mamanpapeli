#!/bin/bash
set -eu -o pipefail
test -n "${BENCH_LOGINS:-}"
node --import tsx --test --test-reporter=tap test/*.test.ts ../../packages/shared/test/*.test.ts 2>&1 | grep -E '^# (tests|pass|fail|skipped|duration_ms|cancelled)|^not ok'
node --import tsx scripts/load-benchmark.ts
