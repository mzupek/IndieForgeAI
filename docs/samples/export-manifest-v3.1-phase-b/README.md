# Export manifest 3.1 — Phase B fixture

Scratch sample pack for the `comm_board` module, hover lock-in chains, `CommPatternSpec`, miss-life params, and `retryAttempts`.

Generated from an isolated `FORGE_DATA_DIR` / `--data-dir` studio, not the live studio. The pack game is a generic "Comm Board Sample". It is not a live title export.

This is a **historical Phase B snapshot** (`schemaMinor` 0), captured before Phase D stamped `schemaMinor` 1. `noiseProfileId` and Pattern Echo stay in Phase C. The shipped 3.1 pack is [`../export-manifest-v3.1/`](../export-manifest-v3.1/). Authoring: `docs/SHARDS_COMM_AUTHORING.md`. Contract: `EXPORT.md`.

## What it contains

- `comm_board` (puzzle only, `winConditions: ['sequence']`) with paramSpecs `padCount`, `sequenceLengths` (`intList`), `playbackStepSec`, `missSpendsLife`, `missDamage`, `missFeedback` (default `static`), and optional `retryAttempts` (integer >= 1; omitted means unlimited).
- `hover_test` minigame with `lanes` (lane count, not run count).
- Four shards (`alpha`–`delta`) and two non-major sets (`pair`, `duo`).
- A lock-in `comm_board` encounter with an authored two-round pattern, plus a hover encounter whose `lockInEncounterId` / `lockInSetIds` point at that encounter and those sets. Winning hover run `i` implicitly grants every shard in `lockInSetIds[i]`.
- Export stamps `missSpendsLife`, `missDamage` (10), and `missFeedback` (`static`) onto the comm encounter. `retryAttempts` is omitted (unlimited). A `hard` difficulty profile overrides `missDamage` to 20.
- Shard `collectedFlagId` and `lockedFlagId` are the `flags[].id` values of the auto mirror records whose keys are `shard_<key>` and `locked_shard_<key>`. Same id form as every other flag ref. `shards_locked` is unchanged.

## Recreate from a scratch data dir

From the repo root, after `npm run build`, using Node 24:

```sh
DATA=/tmp/forge-phase-b-scratch-dir
FORGE="node out/cli/forge.js --data-dir $DATA --json"

$FORGE games create --name "Comm Board Sample" --engine unity --key comm_board_sample
# then: add comm_board + hover_test modules, a definition tuning row
# (sequenceLengths=[2,2], missDamage=10, missSpendsLife=true, missFeedback=static),
# difficulty --miss-damage 20, a world and stage, four shards and two sets,
# the lock-in encounter (--pattern JSON) and the hover encounter
# (--lock-in-encounter @enc-comm-lockin --lock-in-sets @pair,@duo).

node out/cli/forge.js --data-dir $DATA export "$GAME_ID" --manifest-version 3 --target /tmp/forge-phase-b-export
```

Do not point `--data-dir` at the live studio.
