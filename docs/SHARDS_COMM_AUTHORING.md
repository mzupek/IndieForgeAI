# Authoring shards, the comm board, and a 3.1 export

Walkthrough for the shard catalog, wrist-comm board, Pattern Echo, noise, play modes, and two-phase encounters. Uses the Forge CLI against an **isolated** `--data-dir` or `FORGE_DATA_DIR`. Do not point this at the live studio unless that write is separately approved. App code stays game-agnostic; the sample names below are generic.

Command flags and lint notes: `CLI.md`. Export contract and `contentHash`: `EXPORT.md`. Studio fields: `docs/STUDIO_SCHEMA.md`. Theme slot keys: `docs/GAME_DEFINITIONS.md`. Importer fixtures: `docs/samples/`.

After `npm run build`, using Node 24:

```bash
DATA=/tmp/forge-shards-comm-scratch
FORGE="node out/cli/forge.js --data-dir $DATA --json"
mkdir -p "$DATA"
```

## 1. Game, modules, modes, and life

```bash
$FORGE games create --name "Export 3.1 Sample" --engine unity --key export_31_sample
# Use the created game id (a fresh data dir may also contain seed games).

# modules: comm_board (puzzle), hover_test (minigame), memory_pad (battle)
$FORGE games settings update --game "$GAME_ID" --file modules.json
$FORGE games settings play-modes set-defaults --game "$GAME_ID"
$FORGE games settings life set --game "$GAME_ID" \
  --continue-policy adventure=unlimited --continue-policy classic=gameOver
```

`modules.json` is a settings patch with those three modules. `memory_pad` export stamps `damage`, `extendPattern`, `patternSwap`, and `glitchObscure`.

## 2. Audio, comm board, Echo, and noise

```bash
$FORGE audio import static.wav --game "$GAME_ID" --kind sfx --name "Static miss"
$FORGE audio import noise.wav --game "$GAME_ID" --kind noise --name "World comm noise"
$FORGE games settings comm-board set --game "$GAME_ID" \
  --starting-pad-count 4 --max-pad-count 6 --pattern-modes reverse,speed \
  --miss-feedback-audio-static "$SFX_ID"
$FORGE power create --game "$GAME_ID" --key pattern_echo --name "Pattern Echo" \
  --charges-per-encounter 1 --behavior echo_replay
$FORGE noise-profile create --game "$GAME_ID" --key noise-world --name "World comm noise" \
  --progresses-on round --stages "[{\"index\":1,\"audioId\":\"$NOISE_ID\",\"label\":\"idle\",\"loop\":true}]"
```

`--key pattern_echo` creates flag `power_pattern_echo`. Miss feedback is static, and is not the noise profile.

## 3. Entry scene, world, stage, shards, and sets

```bash
$FORGE scene create --game "$GAME_ID" --name "World Start"
$FORGE world create --game "$GAME_ID" --key world-a --name "World A" \
  --entry-scene "$SCENE_ID" --noise-profile @noise-world
$FORGE stage create --game "$GAME_ID" --world @world-a --key stage-a --name "Stage A" \
  --entry-scene "$SCENE_ID"

$FORGE shard create --game "$GAME_ID" --key alpha --name Alpha --color '#2EC4B6' --pad-index 1
$FORGE shard create --game "$GAME_ID" --key beta --name Beta --color '#FF6B6B' --pad-index 2
# ...gamma / delta with pad-index 3 / 4
$FORGE shard-set create --game "$GAME_ID" --key pair --name Pair --shards @alpha,@beta \
  --sequence-length 2 --sequence '[1,2]'
$FORGE shard-set create --game "$GAME_ID" --key duo --name Duo --shards @gamma,@delta \
  --sequence-length 2 --sequence '[3,4]'
```

Auto flags are `shard_<key>` and `locked_shard_<key>`. The export writes their `flags[].id`. A shard may appear in more than one set (lint warning).

## 4. Theme slots, difficulty, and tuning

```bash
$FORGE definition create --game "$GAME_ID"
$FORGE definition theme-slot add --game "$GAME_ID" --key wrist_comm_hud --name "Wrist Comm HUD"
$FORGE definition theme-slot add --game "$GAME_ID" --key continue_screen --name "Continue screen"
$FORGE difficulty create --game "$GAME_ID" --key hard --name Hard --miss-damage 20
$FORGE definition tuning add --game "$GAME_ID" --name "Comm default" \
  --param padCount=4 --param 'sequenceLengths=[2,2]' \
  --param missSpendsLife=true --param missDamage=10 --param missFeedback=static
```

## 5. Lock-in, hover, and two-phase Gate

```bash
$FORGE encounter create --game "$GAME_ID" --stage @stage-a --key enc-comm-lockin \
  --name "Lock-in" --type puzzle --module comm_board --tuning "Comm default" \
  --pattern "$PATTERN_JSON" --continue-reset worldStart --play-mode adventure \
  --noise-profile @noise-world

$FORGE encounter create --game "$GAME_ID" --stage @stage-a --key enc-hover-test \
  --name Hover --type minigame --module hover_test \
  --lock-in-encounter @enc-comm-lockin --lock-in-sets @pair,@duo \
  --continue-reset worldStart --play-mode adventure

$FORGE encounter create --game "$GAME_ID" --stage @stage-a --key enc-gate-two-phase \
  --name "Gate two-phase" --type battle --module memory_pad \
  --continue-reset worldStart --play-mode adventure --phases "$PHASES_JSON"
```

`--phases` is an array. Phase 1 is `memory_pad`; phase 2 is `comm_board` with `padSource: unlockedShards` and an authored pattern. Do not chain the hack with `lockInEncounterId`. Winning hover run `i` implicitly grants every shard in `lockInSetIds[i]`.

Optional lock-in trigger:

```bash
$FORGE trigger create --game "$GAME_ID" --key on_pair_lock --kind onShardLockIn \
  --source @pair --once --effects '[{"unlockPower":{"powerId":"@pattern_echo"}}]'
```

## 6. Export 3.1

```bash
node out/cli/forge.js --data-dir "$DATA" export "$GAME_ID" --manifest-version 3 --target /tmp/forge-31-export
```

Confirm `schemaVersion` 3, `schemaMinor` 1, no validation errors, `themeSlots` present, and `shards[].collectedFlagId` / `lockedFlagId` resolve to `flags[].id`. `contentHash` follows the v3.1 spec in `EXPORT.md`. The complete fixture at `docs/samples/export-manifest-v3.1/` is the expected shape; recompute its hash with `src/core/storage/exportManifestV31.fixture.test.ts`.

`--manifest-version 2` still emits the storyboard-only v2 manifest, with none of these collections. Dry-run and `--target` do not write `studio.json`.
