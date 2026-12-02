# Export manifest 3.1 — Phase C fixture

Scratch sample pack for campaign growth (`settings.commBoard`), Pattern Echo, pattern modes, noise profiles, play modes / continue policy, entry scenes, and a two-phase Gate encounter.

Generated from an isolated `FORGE_DATA_DIR` / `--data-dir` studio, not the live studio. The pack game is a generic "Comm Campaign Sample". It is not a live title export.

This is a **historical Phase C snapshot** (`schemaMinor` 0), captured before Phase D stamped `schemaMinor` 1. The shipped 3.1 pack is [`../export-manifest-v3.1/`](../export-manifest-v3.1/). Authoring: `docs/SHARDS_COMM_AUTHORING.md`. Contract: `EXPORT.md`.

## What it contains

- `settings.commBoard` with `startingPadCount` 4, `maxPadCount` 6, default `pads[]` (1–4 unlocked, 5–6 locked), and `patternModes` `reverse` and `speed`. Export derives `pads[].shardId` from `shards[].padIndex`.
- Pattern Echo as `settings.commBoard.powers[]` (`power_pattern_echo`, behavior `echo_replay`, `chargesPerEncounter` 1) with a `power_pattern_echo` flag. The `comm_pads` int flag defaults to 4.
- `settings.playModes`: `adventure` (default) and `classic`. `playerLife.continuePolicy` is `adventure=unlimited`, `classic=gameOver`. Encounters set `continueReset: worldStart` and `playModeKey: adventure`.
- A `noise` audio asset, a `noise-world` profile (`progressesOn: round`), and `worlds[].noiseProfileId` / the lock-in encounter's `noiseProfileId` pointing at that profile (UUID, not an `@` alias).
- World and stage `entrySceneId` pointing at an interim "World Start" scene. This pack has no world map, so `nodes[].sceneId` is not present; derivation is covered by unit tests.
- `themeSlots` includes `wrist_comm_hud`.
- A `hard` difficulty profile with `missDamage` 20 (the same override introduced in Phase B).
- `memory_pad` with stamped attack kinds `damage`, `extendPattern`, `patternSwap`, and `glitchObscure` (param schemas exported on the module).
- A two-phase Gate-style encounter (`enc-gate-two-phase`): phase `open-the-gate` (`memory_pad`) then `hack-the-drone` (`comm_board`, `padSource: unlockedShards`). Phase 2 HP is visual only at runtime; Forge does not model HP.
- Shard `collectedFlagId` and `lockedFlagId` are the `flags[].id` values of the auto mirror records whose keys are `shard_<key>` and `locked_shard_<key>`. Same id form as every other flag ref. The same Phase B lock-in + hover chain (four shards, `pair`/`duo` sets). Hover `lanes` is a lane count, not a lock-in run count.
- Miss feedback: `settings.commBoard.missFeedbackAudio.static` points at an sfx asset; the lock-in encounter stamps `missSpendsLife` / `missDamage` 10 / `missFeedback: static`.

`resumeCurrentLock`, `refillOnLockIn`, `unlocksOn` / `addPad`, and the idempotent replay helpers (`remainingLockInSetIds`, `alreadyLockedSetIds`) are covered by unit tests rather than this pack.

## Recreate from a scratch data dir

From the repo root, after `npm run build`, using Node 24:

```sh
DATA=/tmp/forge-phase-c-scratch-dir
FORGE="node out/cli/forge.js --data-dir $DATA --json"

$FORGE games create --name "Comm Campaign Sample" --engine unity --key comm_campaign_sample
# then: add comm_board, hover_test, and memory_pad; a definition + wrist_comm_hud
# theme slot + tuning row; play-modes set-defaults; life set with
# --continue-policy adventure=unlimited --continue-policy classic=gameOver;
# import sfx + noise wavs; comm-board set (starting 4, max 6, pattern-modes,
# miss-feedback-audio-static); power create; noise-profile create; a scene;
# world/stage --entry-scene and --noise-profile; shards/sets; lock-in, hover,
# and --phases Gate encounters.

# A fresh --data-dir may also contain seed games. Export the sample game id,
# not the first record in games[].
node out/cli/forge.js --data-dir $DATA export "$GAME_ID" --manifest-version 3 --target /tmp/forge-phase-c-export
```

Do not point `--data-dir` at the live studio.
