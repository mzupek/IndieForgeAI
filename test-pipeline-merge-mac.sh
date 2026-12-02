#!/bin/bash
# Stale-store pipeline merge (non-UI).
# Isolated unit tests only. Does not touch real studio data.
# Does not run Electron or the Storyboard UI.

set -e

echo "=========================================="
echo "Pipeline merge (stale-store save guard)"
echo "=========================================="

echo ""
echo "Unit: merge disk collections into a stale in-memory pipeline"
npx tsx src/core/storage/pipelineMerge.test.ts

echo ""
echo "All pipeline merge tests passed"
