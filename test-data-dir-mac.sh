#!/bin/bash
# Data dir: leftover FORGE_DATA_DIR must not hide studio assets in the Electron GUI.
# Isolated unit tests / temp data only. Does not touch the live studio.

set -e

echo "=========================================="
echo "Studio data dir (stale FORGE_DATA_DIR guard)"
echo "=========================================="

echo ""
echo "Unit: env dir policy + live-shaped studio copy loader"
npx tsx --tsconfig tsconfig.node.json src/core/storage/dataDir.test.ts

echo ""
echo "All data dir tests passed"
