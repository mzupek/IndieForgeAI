# Export manifest 3.1 fixture

Scratch sample pack for the shipped export 3.1 contract: `schemaVersion` 3, `schemaMinor` 1, and `contentHash` coverage of files listed on the manifest asset arrays plus the canonical JSON blocks.

Generated from an isolated `FORGE_DATA_DIR` / `--data-dir` studio, not the live studio. The pack game is a generic "Export 3.1 Sample". It is not a live title export.

This is the **complete 3.1 fixture** (`schemaVersion` 3, `schemaMinor` 1) with every `contentHash` JSON block present. Historical per-phase snapshots (`schemaMinor` 0, earlier collections only) are in the sibling `export-manifest-v3.1-phase-a`, `-phase-b`, and `-phase-c` folders. Authoring: `docs/SHARDS_COMM_AUTHORING.md`. CLI coverage: `scripts/test-shards-comm-mac.sh`.

## Expected contentHash

```
sha256:19a56287e56cac496db2e0fbf4d86fca69aeef8a90d8fe0f9fe3d62d5cc1cbab
```

Recompute it with `npx tsx --tsconfig tsconfig.node.json src/core/storage/exportManifestV31.fixture.test.ts`, or `node scripts/recompute-export-content-hash.mjs docs/samples/export-manifest-v3.1`. The exact hash algorithm is in `EXPORT.md` (contentHash v3.1). The fixture hash is unchanged by the listed-file rule because this pack has no unlisted packaged files.

## What it contains

All ten `contentHash` JSON blocks are present:

- `shards` / `shardSets` — four shards (`alpha`–`delta`) and two sets (`pair`, `duo`)
- `settings.commBoard` / `powers` — starting 4, max 6, pattern modes, Pattern Echo (`echo_replay`, 1 charge)
- `noiseProfiles` — `noise-world` (`progressesOn: round`) with a `kind: noise` audio file
- `themeSlots` — `wrist_comm_hud` and `continue_screen`
- `playModes` — `adventure` (default, unlimited) and `classic` (`gameOver`)
- `encounterPhases` — `enc-gate-two-phase` (`memory_pad` then `comm_board` with `padSource: unlockedShards`)
- `attackKinds` — stamped on `memory_pad` (`damage`, `extendPattern`, `patternSwap`, `glitchObscure`)
- `entryScenes` — `worlds[].entrySceneId` and `stages[].entrySceneId` pointing at "World Start"

The pack also includes the Phase C lock-in + hover chain, a `hard` difficulty `missDamage` 20 override, and two packaged audio files (static miss sfx and noise). Missing shard art is a warning only.

## Recreate from a scratch data dir

From the repo root, after `npm run build`, using Node 24. Author into an isolated `--data-dir` (modules, play modes, life policy, audio, comm board, Echo, noise profile, World Start scene, world/stage entry scenes, shards/sets, theme slots, hard difficulty, lock-in / hover / two-phase Gate encounters). Then:

```sh
node out/cli/forge.js --data-dir "$DATA" export "$GAME_ID" --manifest-version 3 --target /tmp/forge-phase-d-export
```

Do not point `--data-dir` at the live studio. A fresh `--data-dir` may also contain seed games; export the sample game id. A full command walkthrough is in `docs/SHARDS_COMM_AUTHORING.md`.
