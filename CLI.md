# Forge CLI Documentation

Command-line interface for Indie Forge AI asset pipeline. Designed for use by AI agents (Game Engineer agents and Asset Creator agents).

## Installation

```bash
npm install
npm run build:cli
```

Or run directly:

```bash
npm run forge -- <command>
```

## Global Options

- `--data-dir <path>` - Override data directory (default: OS-specific user data dir)
- `--json` - Output in JSON format (recommended for AI agents)
- `--help` - Show help for any command

## Environment Variables

- `FORGE_DATA_DIR` - Override data directory (lower priority than `--data-dir`)

## Studio schema migrate (v1 → v2)

`studio.json` has two `schemaVersion` fields (wrapper + `assetPipeline`). This build **supports up to 2**. A file with a **newer** version is refused (load and save) with a clear error so an older Forge cannot damage newer data.

**The app never auto-migrates.** On schema v1 it opens read-only and shows the command below. Quit the app, migrate, reopen.

v2 groundwork (1a) is a version bump plus empty arrays — it does **not** rewrite poses, storyboards, audio, or Game Definitions:

- `assetPipeline.worlds|stages|encounters|regions` = `[]` after migrate; 1c fills them
- each game gets `settings: { poseSlots: [], assetCategories: [], encounterTypes: ["battle","puzzle","minigame","story"], modules: [] }` (slots/categories in 1b)
- optional `key` slugs may be set later; existing records are not backfilled
- export **manifest** default is schema **v3** (Unity); `--manifest-version 2` still emits the previous storyboard-only manifest. This is unrelated to studio.json v2

```bash
# Always dry-run first. Writes nothing (no lock file, no backup, studio.json hash/mtime unchanged).
forge migrate --dry-run --json

# Then migrate. Copies studio.json → studio.v1-backup-<timestamp>.json in the same data dir,
# verifies the copy, then atomically writes schemaVersion 2.
forge migrate --json
```

Backup path is printed (and in JSON as `backupPath`). Default data dir is OS userData; with `FORGE_DATA_DIR` / `--data-dir` the backup is that folder. Running `forge migrate` again reports already at v2 and writes nothing.

`forge export --dry-run` no longer persists `exportTarget`. List/show commands use a read-only load path that never writes.

See `docs/STUDIO_SCHEMA.md`.

## Commands

Game Definitions (`forge definition`, alias `gamedef`) are documented in [Game Definition](#game-definition). Agents should use `--json` and isolated `FORGE_DATA_DIR` when experimenting.

Pose slots and asset categories (1b) are documented in [Game pose slots and asset categories](#game-pose-slots-and-asset-categories).

World / Stage / Encounter / Region (1c) are documented in [World structure](#world-structure).

### `forge games list`

List all games across all projects.

**Usage:**
```bash
forge games list [--json]
```

**JSON Output:**
```json
[
  {
    "id": "game-neon-recall",
    "name": "Neon Recall",
    "engine": "unity",
    "exportRoot": "./exports/neon-recall",
    "projectId": "proj-uuid",
    "projectName": "My Project",
    "createdAt": "2024-01-01T00:00:00Z",
    "updatedAt": "2024-01-01T00:00:00Z"
  }
]
```

---

### Game pose slots and asset categories

Built-in pose slots stay `ready`, `success`, `hurt`, `win`, `defeat`. A game may add more in `game.settings.poseSlots`; a character may add more in `character.poseSlots`. Effective slots = built-in + game + character. Keys are lowercase slugs, unique across those layers.

Built-in asset categories are `logo`, `symbol`, `item`, `weapon`, `prop`, plus `background`. A game may add more in `game.settings.assetCategories`. `background` is a full-frame category (no transparency check). Custom categories may set `--base background` (Region picker lands in 1c).

`ride` / `ride_boost` below are **examples only** — do not hardcode title-specific names in app code.

```bash
# Game-level pose slots
forge game slot list --game game-id [--json]
forge game slot add --game game-id --key ride --label Ride [--required] [--dry-run]
forge game slot remove --game game-id --key ride [--dry-run]

# Game-level asset categories
forge game category list --game game-id [--json]
forge game category add --game game-id --key map --label Map [--base background] [--dry-run]
forge game category remove --game game-id --key map [--dry-run]

# Character-level pose slots
forge character slots list <character-id> --game game-id [--json]
forge character slots add <character-id> --game game-id --key ride_boost --label "Ride Boost" [--required]
forge character slots remove <character-id> --game game-id --key ride_boost
forge character slots core-required <character-id> --game game-id --value false

# Dump game.settings
forge game settings show --game game-id [--json]
```

Removing a slot or category that is in use is refused and lists the pose/asset ids. List commands are read-only (no studio.json write).

Existing pose/asset commands accept custom keys:

```bash
forge pose import <character-id> hero_ride.png --slot ride [--json]
forge asset create --game game-id --name "Alley" --category background --image ./alley.png
forge asset create --game game-id --name "District Map" --category map
```

Filename auto-map uses the character's effective slots, **longest key first** (`hero_ride_boost.png` → `ride_boost`, not `ride`).

---

### Player life

Optional `Game.settings.playerLife`. Defaults: 20 points per heart, 5 starting hearts, half-heart display, refill on encounter start. Max hearts is optional. Max points are derived (never stored). Earned containers use the auto int flag `life_heart_containers`.

```
forge game settings life show --game <id> [--json]
forge game settings life set --game <id> [--points-per-heart n] [--starting-hearts n] [--max-hearts n] [--display whole|half] [--refill-on-encounter-start true|false] [--continue-policy mode=value] [--dry-run] [--json]
forge game settings life clear --game <id> [--dry-run] [--json]
forge game settings play-modes set-defaults --game <id> [--dry-run]
```

`--continue-policy` is repeatable (`adventure=unlimited`, `classic=gameOver`). `play-modes set-defaults` stamps `adventure` (default) and `classic`. `play-modes set --modes '<json>'` replaces the list (for example adventure only). See **Shards, comm board, and campaign** below.

`refillLife: true` restores life to the current max. It is refused on `onEncounterLose` and `Encounter.onLose`. `addHeartContainer: { count }` raises max life, capped at `maxHearts`. When `playerLife` is set, damage values that are not a multiple of `pointsPerHeart/2` warn (tuning `*Damage` / `damagePerHit`, attack-table `damage`). A trigger with `grantRevealToken` and no `addHeartContainer` warns unless `RevealToken.grantsHeartContainer` is `false`. `Encounter.onLose` may `startEncounter` the same encounter (self-restart) with no loop error. Losing at 0 life is a global runtime rule; modules do not need a life-zero win condition. `content apply` / `content export` round-trip `playerLife` and the new effects. Export manifest **v3** includes `settings.playerLife` with Forge field names (`pointsPerHeart`, `startingHearts`, `maxHearts`, `heartsDisplay`, `refillOnEncounterStart`). `--manifest-version 2` omits those v3 collections.

### World structure

World, Stage, Encounter, and Region records are per-game. Types and modules come from `game.settings` (no title-specific unions). `show` / `update` / `remove` accept a uuid or `@key`. Optional `key` slugs are unique per game and record type.

```bash
forge world     list|show|create|update|remove|reorder|apply --game <id> --json
forge world     map show|set|node add|node move|node remove|path add|path remove --game <id> --json
forge world     flow --game <id> <world> --json
forge stage     list|show|create|update|remove|reorder|apply --game <id> --json [--world <id|@key>]
forge encounter list|show|create|update|remove|apply --game <id> --json [--stage <id|@key>]
forge region    list|show|create|update|remove|apply --game <id> --json [--stage <id|@key>]
forge content   apply  --game <id> --file bundle.json [--dry-run] --json
forge content   export --game <id> --out <dir> [--dry-run] --json   # writes <dir>/content.json

forge game type list|add|remove --game <id>
forge game module list|add|update|remove --game <id>
forge game module update --game <id> <moduleId> --win-conditions a,b,c [--dry-run]
forge game module param list|add|remove --game <id> <moduleId>
forge game settings update --game <id> --file settings.json [--dry-run] --json

forge enemy list|show|create|update|remove --game <id> [--json] [--dry-run]
forge enemy checklist <id|@key> --game <id> --json
forge difficulty list|show|create|update|remove --game <id> [--json] [--dry-run]
```

`content apply` is all-or-nothing and matches by key (create if new, update if found). Dry-run writes nothing. Re-apply reports 0 changes. Any validation failure writes nothing. JSON includes `aliasMap`, `creates`, `updates`, `unchanged`, `issues`. `content apply` / `content export` include the optional `enemies`, `attackTables`, and `difficultyProfiles` arrays (additive; `contentSchemaVersion` stays 1).

Removal is refused while other records reference the target. Removing an encounter type or module is refused while an encounter uses it.

`content export` is read-only (`contentSchemaVersion: 1` sidecar). Export manifest v2 is unchanged. 1d map / entry / hotspot / exit fields are included; the sidecar version stays 1.

Map node commands: `forge world map node add <world> --game <id> --stage <id|@key> --pos x,y [--id <id>] [--label <text>] [--hidden]`, `forge world map node update <world> <nodeId> --game <id> [--label <text>] [--hidden true|false] [--pos x,y]` (only the options you pass change; `--label ""` clears the label; at least one option is required), `forge world map node move <world> <nodeId> --game <id> --pos x,y`, `forge world map node remove <world> <nodeId> --game <id>`. Node `label` is exported as `worlds[].map.nodes[].label`.

World map writes take `--dry-run`. `show` / `update` / `remove` / map / flow accept a uuid or `@key` for the world. Removing a node also drops its paths and is refused for the start node. Cutting a path that strands a node is allowed; `forge world flow` flags it.

`forge stage reorder --game <id> --world <id|@key> --ids <id|@key,...>` (and `forge world reorder --game <id> --ids <id|@key,...>`) renumbers `order` to 1..N in one save. The list must be a complete permutation: unknown, duplicate, or missing ids are refused. Other worlds / games are untouched. Reordering does not change `unlockAfter`, map nodes, or paths. `--dry-run` validates without writing.

Example bundle: `docs/samples/gate-drone-content.json`.

---


### Shards, comm board, and campaign

Shard catalog, shard sets, the `comm_board` module, Pattern Echo, noise profiles, play modes, and two-phase encounters. App code stays game-agnostic; examples below use `@key` slugs, not a live title. Isolated `--data-dir` / `FORGE_DATA_DIR` only — do not point these commands at the live studio unless that write is separately approved. A longer walkthrough is in `docs/SHARDS_COMM_AUTHORING.md`. Sample packs live under `docs/samples/export-manifest-v3.1*` (`EXPORT.md` for the 3.1 contract).

#### `forge shard`

Auto flags are `shard_<key>` (collected) and `locked_shard_<key>` (locked in). Studio storage and the export use the flag record's `id` (the same form as every other flag ref), not the key.

```bash
forge shard list --game <id> --json
forge shard show <id|@key> --game <id> --json
forge shard create --game <id> --key hover_a --name "Hover A" --color '#2EC4B6' --pad-index 1 [--symbol-asset <id|@key>] [--tone-audio <id|@key>] [--dry-run] --json
forge shard update @hover_a --game <id> --name "Hover A" [--color] [--pad-index] [--symbol-asset] [--tone-audio] [--dry-run] --json
forge shard remove @hover_a --game <id> [--dry-run] --json
```

`--pad-index` is 1-based and unique per game. Remove is refused while a set, trigger, or effect references the shard.

#### `forge shard-set`

```bash
forge shard-set list --game <id> --json
forge shard-set show <id|@key> --game <id> --json
forge shard-set create --game <id> --key set-run-1 --name "Run 1" --shards @hover_a,@hover_b --sequence-length 2 [--sequence '[1,2]'] [--major] [--lock-in-scene <id|@key>] [--on-lock-in '[{"grantShard":{"shardId":"@hover_a"}}]'] [--dry-run] --json
forge shard-set update @set-run-1 --game <id> [--shards] [--sequence-length] [--sequence] [--major] [--on-lock-in] [--dry-run] --json
forge shard-set remove @set-run-1 --game <id> [--dry-run] --json
```

`--sequence` is an optional int[] of 1-based pad indexes; length must equal `--sequence-length`. The default sequence is each member's `padIndex` in `--shards` order, cycled. A shard may belong to more than one set (overlap is a lint warning, not an error). Remove is refused while a trigger or encounter references the set.

`onShardLockIn` triggers use `--source` as the set (`@key` or uuid) and `--once` if the fire must persist in the save:

```bash
forge trigger create --game <id> --key on_set_run_1 --name "Run 1 lock" --kind onShardLockIn --source @set-run-1 --once --effects '[{"unlockPower":{"powerId":"@pattern_echo"}}]' --json
```

Other shard effects: `{ "grantShard": { "shardId": "@hover_a" } }`, `{ "addPad": { "count": 1 } }`, `{ "addPowerCharges": { "powerId": "@pattern_echo", "count": 1 } }`.

#### `forge game settings comm-board`

```bash
forge game settings comm-board set --game <id> --starting-pad-count 4 --max-pad-count 6 --pattern-modes reverse,speed --miss-feedback-audio-static <audioId> [--dry-run]
forge game settings comm-board pad add --game <id> --index 5 [--unlocked-by-default] [--color '#hex'] [--tone-audio <id>] [--unlocks-on-set <id|@key>] [--unlocks-on-token <id|@key>] [--dry-run]
```

`set` creates default pads `1..maxPadCount` (the first `startingPadCount` unlocked) and the `comm_pads` int flag. `startingPadCount` must be >= 4. `pads[].shardId` is derived at export from `shards[].padIndex`. An unlocked pad with no shard needs `--color` and `--tone-audio`. `unlocksOn` applies automatically when that set locks or that token is granted; a warning fires if `addPad` would also unlock the same pad.

Add the `comm_board` (puzzle) and `hover_test` (minigame) modules with `forge game settings update --game <id> --file settings.json` (or `forge game module add`). `comm_board` is puzzle-only (`winConditions: ['sequence']`). Hover lock-in is on the **encounter**, never on `hover_test` paramSpecs: `--lock-in-encounter` and `--lock-in-sets`. `--pattern` is a `CommPatternSpec` JSON (`rounds`, `defaultVariation`, `defaultSequenceSource`, `roundsSpec[]` with 1-based `sequence`). `hover_test.lanes` is a lane count, not a lock-in run count.

```bash
forge encounter create --game <id> --stage @stage-a --key enc-comm-lockin --name "Lock-in" --type puzzle --module comm_board --pattern '<json>' --tuning "Comm default" --continue-reset worldStart --play-mode adventure --json
forge encounter create --game <id> --stage @stage-a --key enc-hover-test --name "Hover" --type minigame --module hover_test --lock-in-encounter @enc-comm-lockin --lock-in-sets @set-run-1,@set-run-2 --continue-reset worldStart --play-mode adventure --json
```

A comm-board tuning row should include `padCount`, `sequenceLengths` (int list, e.g. `[2,2]`), `missSpendsLife=true`, `missDamage` 10 or 20, and `missFeedback=static`. Optional encounter `retryAttempts` (>= 1); omit it for unlimited mid-sequence retries.

#### `forge power`

Pattern Echo is data (`behavior: echo_replay`), not a hardcoded power. The auto flag is `power_<key>` (so `--key pattern_echo` → `power_pattern_echo`).

```bash
forge power list --game <id> --json
forge power create --game <id> --key pattern_echo --name "Pattern Echo" --charges-per-encounter 1 --behavior echo_replay [--icon-asset <id>] [--unlocks-on-flag <id|@key>] [--dry-run] --json
```

`chargesPerEncounter` is an integer >= 1 (default 1). There is no `chargesPerLock`. Use `unlockPower` and `addPowerCharges` effects to grant or grow it.

#### `forge noise-profile`

Noise is separate from miss-feedback static. Audio assets used as stages must have `kind: noise`.

```bash
forge audio import noise.wav --game <id> --kind noise --name "World comm noise" --json
forge noise-profile list --game <id> --json
forge noise-profile create --game <id> --key noise-world --name "World comm noise" --progresses-on round --stages '[{"index":1,"audioId":"<id>","label":"idle","loop":true}]' [--dry-run] --json
forge noise-profile update @noise-world --game <id> [--name] [--progresses-on] [--stages] [--dry-run] --json
forge world   create|update --game <id> --noise-profile @noise-world ...
forge encounter create|update --game <id> --noise-profile @noise-world ...
```

`progressesOn` is `round`, `miss`, `lock`, or `encounter`. Encounter `noiseProfileId` overrides the world's. Stage `index` values are unique and contiguous from 1.

#### Play modes, continues, and entry scenes

```bash
forge game settings play-modes set-defaults --game <id> [--dry-run]
forge game settings play-modes set --game <id> --modes '[{"key":"adventure","name":"Adventure","default":true}]' [--dry-run]
forge game settings life set --game <id> --continue-policy adventure=unlimited --continue-policy classic=gameOver
forge scene create --game <id> --name "World Start" --json
forge world create --game <id> --key world-a --name "World A" --entry-scene <sceneId> [--noise-profile @noise-world] --json
forge stage create --game <id> --world @world-a --key stage-a --name "Stage A" --entry-scene <sceneId> --json
```

`continueReset` is `worldStart` ( `--continue-reset worldStart` on the encounter). `resumeCurrentLock` and `refillOnLockIn` are lint errors. `worlds[].entrySceneId` is the world intro: with a map it is played once before the map on the first entry to the world (the runtime owns "once"; Forge adds no flag); without a map it is also the world start, and an Adventure world with unlimited continues and no map must have it. A world with a map must have a `startNodeId` that resolves to a node whose stage has `entrySceneId`.

#### Encounter `--phases`

Two-phase fights (open the gate on `memory_pad`, then hack on `comm_board`) are one encounter with `phases[]`, not a lock-in chain (lock-in would implicit-grant shards). Top-level `moduleId` is phase 1. `onWin` fires after the last phase. A `comm_board` hack phase needs `padSource: unlockedShards` (or an explicit pad list). `memory_pad` export stamps attack kinds `damage`, `extendPattern`, `patternSwap`, and `glitchObscure`.

```bash
forge encounter create --game <id> --stage @stage-a --key enc-gate-two-phase --name "Gate two-phase" --type battle --module memory_pad --continue-reset worldStart --play-mode adventure --phases '[{"key":"open-the-gate","moduleId":"memory_pad"},{"key":"hack-the-drone","moduleId":"comm_board","padSource":"unlockedShards","pattern":{"rounds":2,"defaultVariation":"normal","defaultSequenceSource":"authored"}}]' --json
```

`themeSlots` use `forge definition theme-slot add --game <id> --key wrist_comm_hud --name "Wrist Comm HUD"` (create a definition first if the game has none). Optional `continue_screen` is the same command with `--key continue_screen`.

---
### Enemies (2a)

Game-level enemy records wrap a **character** (still poses only) plus a **module win condition**. No game names are hardcoded: character, module, win kinds, and pose slots come from that game's data. `attackTableId` is validated in 2b (same game and module). Encounter `enemies[]` links are validated in 2c.

```bash
forge enemy list --game <id> [--json]
forge enemy show <id|@key> --game <id> [--json]
forge enemy create --game <id> --name "Scout" --character <id|@key|exact name> --module pad --win locks \
  --win-param count=3 --pose hit=hurt --pose defeat=defeat [--key scout] [--stat hp=20] [--dry-run] [--json]
forge enemy update <id|@key> --game <id> --win enemyHp --win-param hp=40 [--dry-run] [--json]
forge enemy remove <id|@key> --game <id> [--dry-run] [--json]
forge enemy checklist <id|@key> --game <id> --json

forge game module update --game <id> <moduleId> --win-conditions locks,enemyHp,either [--dry-run] [--json]
```

`show` / `update` / `remove` / `checklist` accept a uuid or `@key`. `--character` accepts id, `@key`, or an exact unique name. `--win-param`, `--stat`, `--pose`, and `--asset` are repeatable (`k=v`, `moment=slot`, `role=assetId[:state,state]`). `--dry-run` validates without writing.

Removing a character is refused while an enemy uses it (the message names the enemy). Removing a win condition from a module is refused while an enemy uses that kind.

#### JSON: `forge enemy list --json`

```json
{
  "enemies": [
    {
      "id": "uuid",
      "gameId": "game-a",
      "key": "scout",
      "name": "Scout",
      "characterId": "char-uuid",
      "moduleId": "pad",
      "winCondition": { "kind": "locks", "params": { "count": 3 } },
      "stats": { "hp": 20 },
      "poses": { "hit": "hurt", "defeat": "defeat" },
      "assets": [{ "role": "sigil", "assetId": "asset-uuid", "states": ["on"] }],
      "schemaVersion": 2,
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z"
    }
  ]
}
```

#### JSON: `forge enemy show|create|update --json`

Create / update wrap `{ "record": { ...same enemy... }, "dryRun": false }`. Show wraps `{ "record": { ... } }`.

#### JSON: `forge enemy checklist --json`

```json
{
  "enemy": "Scout",
  "character": "Hero",
  "ready": false,
  "poses": [
    { "slot": "ready", "have": true, "usedBy": "idle (unmapped, falls back to ready), telegraph (unmapped, falls back to ready), attack (unmapped, falls back to ready), win (unmapped, falls back to ready)" },
    { "slot": "hurt", "have": true, "usedBy": "hit" },
    { "slot": "defeat", "have": false, "usedBy": "defeat" }
  ],
  "assets": [{ "role": "sigil", "have": true, "states": { "on": true } }],
  "cueEvents": [],
  "sfx": [],
  "usedBy": []
}
```

`usedBy` lists encounter names that link this enemy (empty if none). Pose `have` is true when that character has a pose file for the slot. Unmapped battle moments (`idle`, `telegraph`, `attack`, `hit`, `defeat`, `win`) fall back to `ready`.

#### JSON: `forge game module update --win-conditions --json`

```json
{
  "module": {
    "id": "pad",
    "label": "Pad",
    "typeIds": ["battle"],
    "winConditions": ["locks", "enemyHp", "either"]
  },
  "dryRun": false
}
```

Win condition keys keep camelCase (`enemyHp`). They must be unique per module (case-insensitive).

---

### Attack tables (2b)

Game-level attack tables are their own records, linked from `Enemy.attackTableId`. Rows are picked between puzzle rounds. No game names are hardcoded: attack kinds, counter kinds, pose slots, events, and audio come from that game's data. Still poses only; no scripts, rewards, or currency fields.

```bash
forge game module attack-kind add --game <id> <moduleId> --key damage [--label Damage]
forge game module attack-kind add --game <id> <moduleId> --key extendPattern --param by:number:1:3
forge game module attack-kind remove --game <id> <moduleId> --key damage [--dry-run] [--json]
forge game module counter-kind add --game <id> <moduleId> --key perfectRound [--label "Perfect round"]
forge game module counter-kind remove --game <id> <moduleId> --key perfectRound [--dry-run] [--json]

forge attack-table list --game <id> [--json]
forge attack-table show <id|@key> --game <id> [--json]
forge attack-table create --game <id> --name "Gate pattern" --module pad [--key gate] \
  [--selection weighted|sequence] [--forbid-repeat] [--skip-final-round] [--dry-run] [--json]
forge attack-table update <id|@key> --game <id> --name "Gate pattern" [--dry-run] [--json]
forge attack-table remove <id|@key> --game <id> [--dry-run] [--json]

forge attack-table row add <table> --game <id> --label "Taser Arc" --kind damage --weight 60 \
  [--id taser_arc] [--damage 8] [--param by=1] [--min-round 2] [--max-round 4] \
  [--counter-kind perfectRound] [--counter-result cancel] [--pose attack_arc] [--hero-pose hurt] \
  [--cue @jam] [--sfx Zap] [--dry-run] [--json]
forge attack-table row update <table> <rowId> --game <id> --weight 80 [--dry-run] [--json]
forge attack-table row remove <table> <rowId> --game <id> [--dry-run] [--json]

forge attack-table simulate <table> --game <id> --rounds 3 --seed 42 --json
```

`--param` on `attack-kind add` is `key:number[:min[:max]]` and is repeatable. Row `--param` is `k=v` and is repeatable. `--cue` accepts uuid, `@key`, or exact event name. `--sfx` accepts uuid or exact audio name. Table removal is refused while an enemy uses it. Kind / event / audio removal is refused while a row uses it. `content apply` / `content export` include `attackTables`. **`contentSchemaVersion` stays 1**.

#### Seeded pick algorithm (Unity must match)

PRNG is **Mulberry32**. Seed is a uint32. State starts as `seed >>> 0`. Each `next()`:

```
S = (S + 0x6D2B79F5) >>> 0
t = Math.imul(S ^ (S >>> 15), S | 1)
t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
return ((t ^ (t >>> 14)) >>> 0) / 4294967296   // float in [0, 1)
```

Rounds are 1-based. For each round `r` in `1..N`:

1. If `skipFinalRound` and `r === N`, the round is **skipped**. No `next()` is consumed. `possible` is empty.
2. Eligible rows: `(minRound ?? 1) <= r <= (maxRound ?? +Infinity)`, in **table order**.
3. If `noRepeatInARow` and the previous pick is in the eligible list and that list has more than one row, drop the previous pick.
4. If nothing remains, the round is skipped with reason `noEligibleRows`. No `next()`.
5. **sequence:** start after the previous pick's index in the full `rows` array (or index 0 on the first pick), wrap, and take the first remaining eligible row. No `next()`.
6. **weighted:** if exactly one row remains, pick it (no `next()`). Otherwise `total = sum(weight)`, `u = next() * total`, then walk remaining eligible rows in table order subtracting each `weight` until `u < 0`. The last remaining row wins on float dust.

Weights must be `> 0` when `selection` is `weighted`. Changing a weight changes later picks for the same seed whenever a roll is consumed.

#### Sample: seed 42, 3 rounds, weighted, noRepeatInARow, skipFinalRound

Rows in table order:

| id | weight | minRound |
| --- | --- | --- |
| taser_arc | 60 | (1) |
| scan_jam | 25 | 2 |
| alarm_pulse | 15 | 2 |

- Round 1: only `taser_arc` is eligible → **Taser Arc**. No roll.
- Round 2: `scan_jam` (25) and `alarm_pulse` (15). One Mulberry32 step from seed `42` yields `u = next() * 40`. Walk table order: if `u < 25` pick Scan Jam, else Alarm Pulse. **Seed 42 picks Scan Jam.**
- Round 3: **skipped** (`skipFinalRound`). No roll.

Rerun with the same seed matches. Raising `alarm_pulse` weight (for example to 80) changes the round-2 pick for seed 42.

#### JSON: `forge attack-table simulate --json`

```json
{
  "tableId": "uuid",
  "tableName": "Gate pattern",
  "selection": "weighted",
  "seed": 42,
  "rounds": 3,
  "results": [
    {
      "round": 1,
      "skipped": false,
      "picked": { "id": "taser_arc", "label": "Taser Arc", "kind": "damage", "weight": 60 },
      "possible": [{ "id": "taser_arc", "label": "Taser Arc", "kind": "damage", "weight": 60 }]
    },
    {
      "round": 3,
      "skipped": true,
      "reason": "skipFinalRound",
      "possible": []
    }
  ]
}
```

Create / update wrap `{ "record": { ...table... }, "dryRun": false }`. List wraps `{ "attackTables": [ ... ] }`.

---

### Encounter links + difficulty (2c)

Per-game difficulty profiles and optional encounter enemy lists. No game names are hardcoded. First `enemies[]` entry is the lead. Empty `difficultyProfileId` means the player's choice at runtime. **`contentSchemaVersion` stays 1**. No migrate.

```bash
forge difficulty list --game <id> [--json]
forge difficulty show <id|@key> --game <id> [--json]
forge difficulty create --game <id> --name Story --key story \
  --hero-hp-multiplier 1.5 --playback-speed 0.85 --attack-weight-scale 0.75 --hint-charges 3 \
  [--notes "easier"] [--dry-run] [--json]
forge difficulty update <id|@key> --game <id> --hint-charges 2 [--dry-run] [--json]
forge difficulty remove <id|@key> --game <id> [--dry-run] [--json]

forge encounter update <id|@key> --game <id> --enemy @scout --enemy @drone=@gate-table
forge encounter update <id|@key> --game <id> --difficulty @story
forge encounter update <id|@key> --game <id> --difficulty ""
forge encounter update <id|@key> --game <id> --clear-enemies
forge encounter update <id|@key> --game <id> --enemies '[{"enemyId":"@scout","attackTableId":"@gate"}]'
```

`--enemy` is repeatable (`id|@key|exact name`, optional `=table` override). First `--enemy` is the lead. `--difficulty` accepts uuid, `@key`, or exact name; empty string is player's choice. Multipliers must be `> 0`. `hintCharges` is an integer `>= 0`.

The enemy must exist in the same game, and `enemy.moduleId` must match the encounter's module. `attackTableId` on a link is an optional override and must exist on that same module. Deleting an enemy, attack table, or difficulty profile that an encounter uses is refused and names the encounter(s).

`content apply` / `content export` include `difficultyProfiles` plus encounter `enemies` and `difficultyProfileId`. `@key` aliases work for `enemyId`, `attackTableId`, and `difficultyProfileId`. Re-apply reports 0 changes.

Flow preview labels the lead enemy (and extra count) and warns when that enemy's checklist is not ready. If encounter tuning (for example HP / rounds) disagrees with the lead enemy's `winCondition`, both are shown as a warning; nothing is auto-resolved.

Create / update wrap `{ "record": { ...profile... }, "dryRun": false }`. List wraps `{ "difficultyProfiles": [ ... ] }`.

---

### Mini-game param specs (2d)

Each encounter module can list expected tuning params. Types are `int`, `float`, `bool`, `enum`, and `string`. Range (`--min` / `--max`) applies to int/float; `--options` is required for enum. Optional `default` and `--required`. No game names are hardcoded. **`contentSchemaVersion` stays 1**. No migrate.

```bash
forge game module param list --game <id> <moduleId> [--json]
forge game module param add --game <id> <moduleId> --key rounds --type int --min 1 --max 20 --default 10 --required
forge game module param add --game <id> <moduleId> --key mode --type enum --options easy,hard --default easy
forge game module param add --game <id> <moduleId> --key turbo --type bool --default false
forge game module param remove --game <id> <moduleId> --key rounds [--dry-run] [--json]
```

Flow preview warns when an encounter's Game Definition tuning row is missing a required param or has one out of range (or wrong type / not in the enum). The Encounter editor lists the module's specs beside the current tuning values. Removing a param spec that an encounter's tuning row still uses is refused and names the encounter(s). `content export` includes `settings.modules[].paramSpecs`. Re-apply of unchanged encounter records reports 0 changes.

List wraps `{ "paramSpecs": [ ... ] }`. Add / remove wrap `{ "module": { ... }, "dryRun": false }`.

---

### Encounter asset slots (art and audio per encounter)

A module can carry an **asset slot template** (`settings.modules[].assetSlotSpecs`): a list of named slots, each bound to one kind of asset. An encounter then binds game library assets to those slots in `encounter.assetSlots` (ids only, never paths). Everything is 2D: images (`visual` / `array`), audio (`audio`) and a character with game pose slots (`character`). The hover test module is seeded with a ready-made template (road, backdrop layers, rider, shard symbols, obstacles, buttons, hearts, pad face, comm frame, SFX and music slots); other modules start with no slots and can be given one with `--asset-slot-specs`. Empty slots never block export: they are one warning per encounter.

```bash
forge encounter slot list <encounter> --game <id> [--json]     # every template slot, its binding, its fallback
forge encounter slot set <encounter> --game <id> --slot <key> \
    [--asset <ref> [--states normal,pressed]] [--audio <ref>] \
    [--character <ref> --pose ride=ride,leanLeft=lean_left] \
    [--icon <ref>] [--parallax <0..1>] [--index <n> [--replace]] [--dry-run] [--json]
forge encounter slot clear <encounter> --game <id> --slot <key> [--index <n>] [--dry-run] [--json]
forge game module update <moduleId> --game <id> --asset-slot-specs '<json array>'   # replace the template
```

`<encounter>` is a uuid or `@key`. `--asset`, `--audio`, `--character` and `--icon` take an id, `@key`, key or exact name; they are stored as ids. State names in `--states` resolve to the asset's own state ids. Array slots (`backdrop`, `shardSymbols`) append by default; `--index n` inserts at that position (past the end appends) and `--index n --replace` swaps that item. For a `backdrop` item `--parallax` is required (0 = fixed, 1 = moves with the road) and the list order is the back-to-front draw order. `clear --slot <array>` empties the whole slot, `--index n` removes one item.

Errors (nothing written): unknown slot, an asset, audio or character from another game, an unknown state or pose slot, a missing or out-of-range `--parallax`, the wrong flag for the slot kind. Warnings (written, shown): audio of the wrong kind, a visual missing a state the slot expects, an icon that is not 256x256, fewer array items than `minCount`. Bound assets, states and characters cannot be deleted while a slot uses them, and `module update --asset-slot-specs` refuses to drop a slot key an encounter still binds. `--json` on `set` prints `{ "record", "slot", "warnings", "dryRun" }`; on `list`, `{ "encounterId", "encounterKey", "moduleId", "slots": [{ "spec", "binding"?, "empty", "fallback"? }], "warnings" }`. Export shape: see EXPORT.md, "Encounter asset slots".

---

### Story flags, conditions, and triggers (Step 3)

Per-game story flags and reusable condition / effect objects. Old `unlockAfter`, `clearedBy`, and `hotspot.encounterId` keep working as shorthand. When both `unlockAfter` and `unlockCondition` are set, both must pass. `hotspot.encounterId` still behaves like a `startEncounter` trigger. Progress is flags earned through play. Gameplay life and hearts (playerLife, refillLife, addHeartContainer) are allowed. Still banned: currency, XP, loot, prices, energy timers, pay-to-refill, and anything that refills over real time or for money. No game names are hardcoded. **`contentSchemaVersion` stays 1**. No migrate.

```bash
forge flag list --game <id> [--json]
forge flag show <id|@key> --game <id> [--json]
forge flag create --game <id> --name "Has board" --key has_board --type bool --default false --scope game [--description "..."] [--dry-run] [--json]
forge flag update <id|@key> --game <id> --name "Has hoverboard" [--dry-run] [--json]
forge flag remove <id|@key> --game <id> [--dry-run] [--json]

forge trigger list --game <id> [--json]
forge trigger show <id|@key> --game <id> [--json]
forge trigger create --game <id> --name Talk --kind onHotspot --source region-intro:hs-mentor \
  --condition '{"flag":{"flagId":"@has_board","op":"eq","value":true}}' \
  --effects '[{"setFlag":{"flagId":"@has_board","value":true}}]' [--once] [--key talk] [--notes "..."] [--dry-run] [--json]
forge trigger update <id|@key> --game <id> --effects '[{"returnToWorldMap":true}]' [--dry-run] [--json]
forge trigger remove <id|@key> --game <id> [--dry-run] [--json]

forge stage update <id|@key> --game <id> --unlock-condition '{"flag":{"flagId":"@has_board","op":"eq","value":true}}'
forge stage update <id|@key> --game <id> --unlock-condition ""
forge encounter update <id|@key> --game <id> --on-win '[{"setFlag":{"flagId":"@passed","value":true}}]' --on-lose '[]'

forge flow simulate --game <id> --world <id|@key> --flags has_board=true [--json]
```

Flag `--type` is `bool` or `int`. `--scope` is `game` or `world`. Trigger kinds: `onHotspot`, `onEnterRegion`, `onStageEnter`, `onEncounterWin`, `onEncounterLose`, `onDialogueEnd`. `--source` is an id, `@key`, or `region:hotspot` (unique hotspot id also works). Missing trigger sources are warnings. `startDialogue` requires a real dialogue id (error if missing). `onDialogueEnd` source is a dialogue.

Condition object: `all` / `any` / `not` groups, plus `flag` (`eq` `ne` `gte` `lte`), `stageCleared`, and `encounterWon`. Effect list: `setFlag`, `incFlag`, `clearFlag`, `unlockStage`, `startEncounter`, `startDialogue`, `playScene`, `moveToRegion` (`regionId` + optional `anchorId`), `returnToWorldMap`.

Deleting a flag or trigger that is in use is refused and names the users (`hotspot.triggerId` for triggers; conditions/effects for flags). Flow preview shows each stage's unlock condition and the trigger on each hotspot. Warnings: flag read but never set, flag set but never read, a stage whose condition can never pass, a trigger whose source is missing.

`forge flow simulate` prints which stages are unlocked and which triggers would fire for the given `--flags k=v,...` (key, name, or id). `hotspot.encounterId` without `triggerId` is listed as a virtual `onHotspot` startEncounter trigger.

`content apply` / `content export` include `flags` and `triggers` plus `Stage.unlockCondition` and `Encounter.onWin` / `onLose`. `@key` aliases work. Re-apply of unchanged records reports 0 changes.

Create / update wrap `{ "record": { ... }, "dryRun": false }`. List wraps `{ "flags": [ ... ] }` or `{ "triggers": [ ... ] }`. Simulate wraps `{ "result": { ... } }`.

---

### NPCs and dialogue (Step 4)

NPC records wrap an existing character (`corePosesRequired` may be false for portrait-only). Dialogue is a node list (no graph canvas). Speakers are an NPC id, `hero`, or `narrator`. Progress is flags only. No game names are hardcoded. **`contentSchemaVersion` stays 1**. No migrate.

```bash
forge npc list --game <id> [--json]
forge npc show <id|@key> --game <id> [--json]
forge npc create --game <id> --name Mentor --key mentor --character Mentor --role mentor \
  --placements '[{"regionId":"@region-intro-yard","anchorId":"a-mentor"}]' \
  --dialogue @dlg-mentor-board [--notes "..."] [--dry-run] [--json]
forge npc update <id|@key> --game <id> --role guide [--dry-run] [--json]
forge npc remove <id|@key> --game <id> [--dry-run] [--json]

forge dialogue list --game <id> [--json]
forge dialogue show <id|@key> --game <id> [--json]
forge dialogue create --game <id> --name Talk --key mentor-talk --start offer \
  --nodes '[{"id":"offer","speaker":"narrator","text":"Hello"}]' [--dry-run] [--json]
forge dialogue node add @mentor-talk --game <id> --id give --speaker @mentor --text "Take it" --next bye
forge dialogue node update @mentor-talk give --game <id> --text "It is yours"
forge dialogue node remove @mentor-talk give --game <id>
forge dialogue choice add @mentor-talk offer --game <id> --text Thanks --next give \
  --effects '[{"setFlag":{"flagId":"@has_hoverboard","value":true}}]'
forge dialogue choice update @mentor-talk offer 1 --game <id> --text "Yes"
forge dialogue choice remove @mentor-talk offer 1 --game <id>
forge dialogue play @mentor-talk --game <id> --choices 1 --flags has_hoverboard=false --json
forge dialogue remove <id|@key> --game <id> [--dry-run] [--json]
```

`forge dialogue play` is deterministic: entry variants pick the start node from flags, then `--choices` are 1-based indexes of currently visible choices. JSON wraps `{ "result": { ... } }`.

Placing an NPC in a region shows on that region's hotspot/anchor list and in Flow preview. `startDialogue` / `onDialogueEnd` are fully wired. Deleting an NPC or dialogue that is in use is refused and names the users.

`content apply` / `content export` include `npcs` and `dialogues`. `@key` aliases work. Re-apply of unchanged records reports 0 changes.

Example bundle (docs only): `docs/samples/world1-intro-content.json` (apply on top of the Gate Drone sample).

---

### Story canon (same schema v2 — no bump)

Indie Forge holds approved story canon. Notion holds drafts. Game-agnostic: reveal tokens are `RevealToken` records; a game sets `settings.revealTokenLabel` (e.g. "Memory fragment") in **data**. Progress is flags earned through play. Rewards come from interactions, never pickups. Gameplay life and hearts are allowed. Still banned: currency, XP, loot, prices, energy timers, pay-to-refill, and anything that refills over real time or for money.

**`contentSchemaVersion` stays 1**. No migrate. Optional arrays `storyCircles` and `revealTokens` are filled in memory when missing. `content apply` can create **characters**.

```bash
forge game create --name "New Game" --engine unity --template adventure-lens --json
forge story-template list --json
forge story-template show adventure-lens --json

forge character create --game <id> --name Mentor --role npc --key mentor \
  --story-profile '{"summary":"Guide","want":"Keep them safe","need":"Let them choose"}' \
  --canon draft --json
forge character update <id> --game <id> --canon approved --json

forge story-circle list --game <id> [--canon approved] [--json]
forge story-circle create --game <id> --name "Intro circle" --key circle-intro \
  --scope stage --ref @intro --surface-goal "Get moving" --hidden-goal "Accept the cost" \
  --steps '[{"index":6,"label":"Take","beat":"Pay","encounterId":"@enc-hover-test"}]' --json
forge story-circle update @circle-intro --game <id> --canon approved --json
forge story-circle remove @circle-intro --game <id> --json

forge reveal-token list --game <id> [--canon draft] [--json]
forge reveal-token create --game <id> --title "The sealed gate" --key fragment_gate \
  --text "The gate does not open for wanting." --order 1 --json
forge reveal-token update @fragment_gate --game <id> --canon approved --json
forge reveal-token remove @fragment_gate --game <id> --json

forge npc update @mentor --game <id> --canon approved --json
forge dialogue update @dlg-mentor-board --game <id> --canon approved --json
forge npc list --game <id> --canon approved --json
forge dialogue list --game <id> --canon draft --json

forge content apply --game <id> --file docs/samples/world1-story-canon.json --dry-run --json
forge content apply --game <id> --file docs/samples/world1-story-canon.json --json
forge content export --game <id> --out /tmp/out --canon approved --json
forge dialogue play @dlg-mentor-board --game <id> --choices 1 --json
# result.grantedRevealTokens lists tokens granted; auto flag revealed_<key> is set.
forge flow simulate --game <id> --world @world-1 --json
# result.grantedRevealTokens lists tokens on firing trigger effects.
```

Stage-scoped Step 6 (Take) must link an encounter in that stage. `forge world flow` shows a **warning** while the circle is draft, and CLI/apply raise an **error** once `canonStatus` is `approved`.

Create / update wrap `{ "record": { ... }, "dryRun": false }`. List wraps `{ "circles": [ ... ] }` or `{ "tokens": [ ... ] }`.

Example bundle: `docs/samples/world1-story-canon.json`. Format: `docs/STORY_CANON.md`.

---

### `forge character list --game <id>`

List all characters in a game.

**Usage:**
```bash
forge character list --game game-neon-recall [--json]
```

**JSON Output:**
```json
[
  {
    "id": "char-uuid",
    "gameId": "game-neon-recall",
    "name": "Hero",
    "role": "protagonist",
    "styleNotes": "Bold colors, athletic build",
    "tags": ["player", "fighter"],
    "referenceImage": "/path/to/ref.png",
    "thumbnail": "/path/to/thumb.png",
    "createdAt": "2024-01-01T00:00:00Z",
    "updatedAt": "2024-01-01T00:00:00Z"
  }
]
```

---

### `forge character show <character-id> --game <id>`

Show detailed information about a specific character.

**Usage:**
```bash
forge character show char-uuid --game game-neon-recall [--json]
```

**JSON Output:**
```json
{
  "id": "char-uuid",
  "gameId": "game-neon-recall",
  "name": "Hero",
  "role": "protagonist",
  "styleNotes": "Bold colors, athletic build",
  "tags": ["player", "fighter"],
  "referenceImage": "/path/to/ref.png",
  "thumbnail": "/path/to/thumb.png",
  "createdAt": "2024-01-01T00:00:00Z",
  "updatedAt": "2024-01-01T00:00:00Z"
}
```

---

### `forge character create`

Create a new character.

**Usage:**
```bash
forge character create \
  --game game-neon-recall \
  --name "Hero" \
  --role "protagonist" \
  [--style-notes "Bold colors, athletic build"] \
  [--tags "player,fighter"] \
  [--reference /path/to/ref.png] \
  [--json]
```

**JSON Output:**
```json
{
  "id": "char-uuid",
  "gameId": "game-neon-recall",
  "name": "Hero",
  "role": "protagonist",
  "styleNotes": "Bold colors, athletic build",
  "tags": ["player", "fighter"],
  "createdAt": "2024-01-01T00:00:00Z",
  "updatedAt": "2024-01-01T00:00:00Z"
}
```

---

### `forge character update <character-id>`

Update an existing character.

**Usage:**
```bash
forge character update char-uuid \
  --game game-neon-recall \
  [--name "New Name"] \
  [--role "new-role"] \
  [--style-notes "Updated notes"] \
  [--tags "tag1,tag2"] \
  [--reference /path/to/new-ref.png] \
  [--json]
```

**JSON Output:** Same as `show` command.

---

### `forge character delete <character-id> --game <id>`

Delete a character and all its poses.

**Usage:**
```bash
forge character delete char-uuid --game game-neon-recall [--json]
```

**JSON Output:**
```json
{
  "deleted": true,
  "characterId": "char-uuid"
}
```

---

### `forge pose import <character-id> <files...>`

Import pose(s) for a character. Files are auto-mapped by filename to pose slots.

**Important:** CLI-imported poses default to `status: "draft"`. Only the UI can approve poses.

**Pose Slots:** built-in `ready`, `success`, `hurt`, `win`, `defeat`, plus any game/character custom slots. Unknown `--slot` values are refused.

**Filename Auto-Mapping:**
- `hero_ready.png` → `ready`
- `boss-hurt.png` → `hurt`
- `gate_drone_success_v2.png` → `success`
- `character_win.png` → `win`
- `npc-defeat.png` → `defeat`

**Usage:**
```bash
# Auto-map by filename
forge pose import char-uuid hero_ready.png hero_hurt.png hero_win.png [--json]

# Specify slot explicitly (single file only)
forge pose import char-uuid pose.png --slot ready [--json]
```

**JSON Output:**
```json
{
  "imported": [
    {
      "id": "pose-uuid",
      "characterId": "char-uuid",
      "slot": "ready",
      "file": "/path/to/pose.png",
      "status": "draft",
      "source": "import",
      "createdAt": "2024-01-01T00:00:00Z",
      "updatedAt": "2024-01-01T00:00:00Z"
    }
  ],
  "errors": []
}
```

**Error Handling:**
Files that cannot be mapped or fail to import are listed in `errors` array. Exit code is non-zero if all imports fail.

---

### `forge pose list <character-id>`

List all poses for a character.

**Usage:**
```bash
forge pose list char-uuid [--json]
```

**JSON Output:**
```json
[
  {
    "id": "pose-uuid",
    "characterId": "char-uuid",
    "slot": "ready",
    "file": "/path/to/pose.png",
    "status": "draft",
    "source": "import",
    "createdAt": "2024-01-01T00:00:00Z",
    "updatedAt": "2024-01-01T00:00:00Z"
  }
]
```

---

### `forge pose remove <pose-id>`

Remove a pose.

**Usage:**
```bash
forge pose remove pose-uuid [--json]
```

**JSON Output:**
```json
{
  "deleted": true,
  "poseId": "pose-uuid"
}
```

---

### `forge validate [<character-id>]`

Validate pose completeness. Exits with code 1 if any character is incomplete.

**Validation Rules:**
1. All 5 pose slots filled (`ready`, `success`, `hurt`, `win`, `defeat`)
2. Each pose must have `status: "approved"`
3. 1024×1024 pixel dimensions
4. Transparent background (alpha channel + transparent corners)
5. Optional: consistent facing direction

**Usage:**
```bash
# Validate specific character
forge validate char-uuid [--json]

# Validate all characters in a game
forge validate --game game-neon-recall [--json]

# Validate all characters across all projects
forge validate [--json]
```

**JSON Output:**
```json
[
  {
    "characterId": "char-uuid",
    "characterName": "Hero",
    "complete": false,
    "issues": [
      {
        "slot": "ready",
        "type": "status",
        "message": "ready pose is draft (must be approved)"
      },
      {
        "slot": "success",
        "type": "missing",
        "message": "success pose is missing"
      }
    ]
  }
]
```

**Exit Codes:**
- `0` - All validated characters are complete
- `1` - One or more characters are incomplete or validation error

---

### `forge status`

Show overall project status summary.

**Usage:**
```bash
forge status [--json]
```

**JSON Output:**
```json
{
  "projects": 1,
  "games": 2,
  "characters": 5,
  "poses": 20,
  "completeCharacters": 3,
  "details": [
    {
      "projectId": "proj-uuid",
      "projectName": "My Project",
      "games": 2,
      "characters": 5,
      "poses": 20
    }
  ]
}
```

---

## Approval Workflow

**Important:** The CLI cannot approve poses. This is intentional to ensure human review.

1. **AI Agent imports poses via CLI:**
   ```bash
   forge pose import char-uuid hero_ready.png hero_hurt.png
   ```
   → Poses are imported with `status: "draft"`

2. **Human reviews in UI:**
   - Open Indie Forge app
   - Navigate to Poses tab
   - Review each pose
   - Click "Approve" on individual poses or "Approve All"

3. **Validation passes only after approval:**
   ```bash
   forge validate char-uuid
   ```
   → Returns complete only when all poses are approved

---

## Example Workflow for AI Agents

```bash
# 1. Check status
forge status --json

# 2. List games
forge games list --json

# 3. Create character
forge character create \
  --game game-neon-recall \
  --name "Boss Character" \
  --role "enemy" \
  --tags "boss,hard" \
  --json

# 4. Import poses with auto-mapped filenames
forge pose import <char-id> \
  boss_ready.png \
  boss_success.png \
  boss_hurt.png \
  boss_win.png \
  boss_defeat.png \
  --json

# 5. Validate (will fail until human approves in UI)
forge validate <char-id> --json

# 6. List poses to check status
forge pose list <char-id> --json
```

---

## File Locking

The CLI uses file locking to prevent conflicts with the Electron app. If the app is open:
- The CLI waits for locks to be released
- The app automatically reloads project data on changes (via file watching)
- Atomic writes prevent corruption

---

## Error Handling

All errors are reported via:
- **JSON mode:** `{"error": true, "message": "..."}`
- **Human mode:** Plain text error messages
- **Exit codes:** Non-zero on error

---

## Data Directory

Default data directory locations:
- **Linux:** `~/.config/indie-forge-ai`
- **macOS:** `~/Library/Application Support/indie-forge-ai`
- **Windows:** `%APPDATA%/indie-forge-ai`

Override with `--data-dir` or `FORGE_DATA_DIR` environment variable.

---

## Clip Commands

### `forge clip import <files...>`

Import video clip(s) with automatic moment detection from filenames.

**Usage:**
```bash
# Auto-detect moment from filename
forge clip import hero_intro.mp4 boss_finisher.webm --game game-neon-recall [--json]

# Explicit moment
forge clip import clip.mp4 --game game-neon-recall --moment hit [--json]

# With character and tags
forge clip import clip.mp4 \
  --game game-neon-recall \
  --moment finisher \
  --character char-uuid \
  --tags "dramatic,slow-mo" \
  [--json]
```

**Options:**
- `--game <id>` (required) - Game ID
- `--moment <moment>` - Explicit moment (intro|hit|finisher|defeat|story_beat)
- `--character <id>` - Character ID
- `--tags <tags>` - Comma-separated tags

**Moment Auto-Mapping:**
Filenames are automatically mapped to moments:
- `hero_intro.mp4` → `intro`
- `boss-hit.webm` → `hit`
- `gate_drone_finisher.mp4` → `finisher`
- `character_defeat.mp4` → `defeat`
- `npc-story_beat.webm` → `story_beat`

Matching is case-insensitive and supports underscores, hyphens, or dots as separators.

**Duration Detection:**
- Automatically detects video duration using ffmpeg
- Warns if duration < 0.5s (too short)
- Warns if duration > 2.0s (too long)
- Recommended range: 0.5s - 2.0s

**JSON Output:**
```json
{
  "imported": [
    {
      "id": "clip-uuid",
      "characterId": "char-uuid",
      "moment": "intro",
      "file": "/path/to/clip.mp4",
      "durationSec": 1.5,
      "tags": ["dramatic"],
      "thumbnail": "/path/to/thumb.png",
      "createdAt": "2024-01-01T00:00:00Z",
      "updatedAt": "2024-01-01T00:00:00Z"
    }
  ],
  "errors": [],
  "warnings": [
    "clip.mp4: Clip is 2.50s (recommended: 0.5s - 2s)"
  ]
}
```

---

### `forge clip list`

List clips with optional filtering.

**Usage:**
```bash
# List all clips
forge clip list [--json]

# Filter by game
forge clip list --game game-neon-recall [--json]

# Filter by character
forge clip list --character char-uuid [--json]

# Filter by moment
forge clip list --moment intro [--json]

# Combine filters
forge clip list --game game-neon-recall --moment finisher --character char-uuid [--json]
```

**Options:**
- `--game <id>` - Filter by game
- `--character <id>` - Filter by character
- `--moment <moment>` - Filter by moment

**JSON Output:**
```json
[
  {
    "id": "clip-uuid",
    "characterId": "char-uuid",
    "moment": "intro",
    "file": "/path/to/clip.mp4",
    "durationSec": 1.5,
    "tags": ["dramatic"],
    "thumbnail": "/path/to/thumb.png",
    "createdAt": "2024-01-01T00:00:00Z",
    "updatedAt": "2024-01-01T00:00:00Z"
  }
]
```

---

### `forge clip show <clip-id>`

Show detailed information about a specific clip.

**Usage:**
```bash
forge clip show clip-uuid [--json]
```

**JSON Output:**
```json
{
  "id": "clip-uuid",
  "characterId": "char-uuid",
  "moment": "intro",
  "file": "/path/to/clip.mp4",
  "durationSec": 1.5,
  "tags": ["dramatic", "slow-mo"],
  "thumbnail": "/path/to/thumb.png",
  "createdAt": "2024-01-01T00:00:00Z",
  "updatedAt": "2024-01-01T00:00:00Z"
}
```

---

### `forge clip update <clip-id>`

Update clip metadata.

**Usage:**
```bash
# Change moment
forge clip update clip-uuid --moment finisher [--json]

# Change character
forge clip update clip-uuid --character char-uuid [--json]

# Update tags
forge clip update clip-uuid --tags "action,dramatic" [--json]

# Remove character association
forge clip update clip-uuid --character "" [--json]
```

**Options:**
- `--moment <moment>` - New moment
- `--character <id>` - New character ID (or empty string to unset)
- `--tags <tags>` - Comma-separated tags

**JSON Output:** Same as `show` command.

---

### `forge clip remove <clip-id>`

Remove a clip.

**Usage:**
```bash
forge clip remove clip-uuid [--json]
```

**JSON Output:**
```json
{
  "deleted": true,
  "clipId": "clip-uuid"
}
```

---

## Clip Workflow Example

```bash
# 1. Import clips with auto-detection
forge clip import \
  hero_intro.mp4 \
  hero_finisher.mp4 \
  boss_hit.webm \
  --game game-neon-recall \
  --json

# 2. List clips for a game
forge clip list --game game-neon-recall --json

# 3. Update clip metadata
forge clip update <clip-id> \
  --character <char-id> \
  --tags "cinematic,fast" \
  --json

# 4. Validate all clips are within duration range
forge clip list --json | jq '.[] | select(.durationSec < 0.5 or .durationSec > 2.0)'

# 5. Remove a clip
forge clip remove <clip-id> --json
```

---

## Audio Commands (A1 catalog)

Game-scoped imported audio library. Files are **copied into studio storage** (`audio/<id>/`). This is not storyboard mixer playback (A2) and does not call Suno/Runway.

Supported: `mp3`, `wav`, `ogg`, `m4a`. Kind is `music` or `sfx`. `--engine-notes` is an optional mapping note for existing engine clips — not a playable substitute.

### `forge audio import <files...>`

```bash
forge audio import hit.wav --game game-neon-recall --kind sfx --tags "battle,hit" [--json]

forge audio import loop.ogg --game game-neon-recall --kind music --name "Neon Circuitry" --engine-notes "existing Unity loop" [--json]
```

**Options:**
- `--game <id>` (required)
- `--kind <kind>` (required) - `music` | `sfx`
- `--name <name>` - display name (single file only; default: filename)
- `--tags <tags>` - comma-separated tags
- `--engine-notes <text>` - optional engine mapping note

### `forge audio list`

```bash
forge audio list --game game-neon-recall [--kind sfx] [--json]
```

### `forge audio show <audio-id>`

```bash
forge audio show <audio-id> --game game-neon-recall [--json]
```

### `forge audio update <audio-id>`

```bash
forge audio update <audio-id> --game game-neon-recall --name "Hit" --tags "battle" [--json]
forge audio update <audio-id> --game game-neon-recall --file ./new-hit.wav [--json]
```

`--file` replaces the studio-owned copy and re-probes duration. `--engine-notes ""` clears the note.

### `forge audio remove <audio-id>`

```bash
forge audio remove <audio-id> --game game-neon-recall [--json]
```

Rejected if later shot audio blocks or event `playSfx` bindings reference it (A2/A3). Unused catalog entries can be removed.

---

## Clip Moment Types

- **intro**: Character introduction or entrance
- **hit**: Character being hit or taking damage
- **finisher**: Special move or finishing attack
- **defeat**: Character defeated or knocked out
- **story_beat**: Narrative moment or cutscene

---

## Data Directory

Clips are stored in the studio data directory under `clips/`:
- Video files: `{clip-id}_clip.{ext}`
- Thumbnails: `{clip-id}_thumb.png`

Default locations:
- **Linux:** `~/.config/indie-forge-ai/clips`
- **macOS:** `~/Library/Application Support/indie-forge-ai/clips`
- **Windows:** `%APPDATA%/indie-forge-ai/clips`

---

## Preset Commands

### `forge preset list`

List scene and camera presets with optional filtering.

**Usage:**
```bash
# List all presets
forge preset list [--json]

# Filter by type
forge preset list --type shake [--json]

# Filter by tags
forge preset list --tags "dramatic,cinematic" [--json]
```

**Options:**
- `--type <type>` - Filter by preset type (versus|zoom_punch|shake|flash|freeze)
- `--tags <tags>` - Filter by tags (comma-separated, matches any)

**JSON Output:**
```json
[
  {
    "id": "preset-uuid",
    "type": "shake",
    "params": {
      "intensity": 20,
      "durationMs": 500,
      "frequency": 20
    },
    "tags": ["dramatic", "impact"],
    "createdAt": "2024-01-01T00:00:00Z",
    "updatedAt": "2024-01-01T00:00:00Z"
  }
]
```

---

### `forge preset show <preset-id>`

Show detailed information about a specific preset.

**Usage:**
```bash
forge preset show preset-uuid [--json]
```

**JSON Output:**
```json
{
  "id": "preset-uuid",
  "type": "zoom_punch",
  "params": {
    "target": "center",
    "zoomAmount": 1.5,
    "durationMs": 300,
    "ease": "easeOut"
  },
  "tags": ["impact", "fast"],
  "createdAt": "2024-01-01T00:00:00Z",
  "updatedAt": "2024-01-01T00:00:00Z"
}
```

---

### `forge preset create`

Create a new preset with default or custom parameters.

**Usage:**
```bash
# Create with default params
forge preset create --type shake [--json]

# Create with custom params
forge preset create \
  --type shake \
  --params '{"intensity": 25, "durationMs": 600, "frequency": 25}' \
  --tags "dramatic,impact" \
  [--json]

# Create a versus layout preset
forge preset create \
  --type versus \
  --params '{"cameraAngle": "low", "zoom": 1.2, "framingPadding": 40}' \
  --tags "battle,cinematic" \
  [--json]
```

**Options:**
- `--type <type>` (required) - Preset type (versus|zoom_punch|shake|flash|freeze)
- `--params <json>` - JSON params object (merged with type defaults)
- `--tags <tags>` - Comma-separated tags

**Default Parameters by Type:**

**versus:**
```json
{
  "cameraAngle": "front",
  "zoom": 1.0,
  "framingPadding": 50
}
```

**zoom_punch:**
```json
{
  "target": "center",
  "zoomAmount": 1.5,
  "durationMs": 300,
  "ease": "easeOut"
}
```

**shake:**
```json
{
  "intensity": 10,
  "durationMs": 500,
  "frequency": 20
}
```

**flash:**
```json
{
  "color": "#ffffff",
  "durationMs": 200,
  "opacity": 0.8
}
```

**freeze:**
```json
{
  "durationMs": 1000
}
```

**JSON Output:**
```json
{
  "id": "preset-uuid",
  "type": "shake",
  "params": {
    "intensity": 25,
    "durationMs": 600,
    "frequency": 25
  },
  "tags": ["dramatic", "impact"],
  "createdAt": "2024-01-01T00:00:00Z",
  "updatedAt": "2024-01-01T00:00:00Z"
}
```

---

### `forge preset update <preset-id>`

Update a preset's parameters or tags.

**Usage:**
```bash
# Update params (merged with existing)
forge preset update preset-uuid \
  --params '{"intensity": 30}' \
  [--json]

# Update tags
forge preset update preset-uuid \
  --tags "cinematic,slow-mo" \
  [--json]

# Update both
forge preset update preset-uuid \
  --params '{"durationMs": 800}' \
  --tags "extended,dramatic" \
  [--json]
```

**Options:**
- `--params <json>` - JSON params object (merged with existing params)
- `--tags <tags>` - Comma-separated tags (replaces existing tags)

**JSON Output:** Same as `show` command.

---

### `forge preset remove <preset-id>`

Remove a preset.

**Usage:**
```bash
forge preset remove preset-uuid [--json]
```

**JSON Output:**
```json
{
  "deleted": true,
  "presetId": "preset-uuid"
}
```

---

## Preset Types and Use Cases

### versus
Split-screen layout for character confrontation. Supports left/right character slots, camera angle, zoom, and framing padding. Common in battle sequences and dramatic face-offs.

**Params:**
- `leftCharacterId` (string, optional) - Left character ID
- `rightCharacterId` (string, optional) - Right character ID
- `cameraAngle` (string) - front|side|low|high
- `zoom` (number) - Camera zoom multiplier (0.5-2.0)
- `framingPadding` (number) - Edge padding in pixels

### zoom_punch
Quick zoom effect to emphasize impact or emotion. Commonly used for attacks, reactions, and dramatic reveals.

**Params:**
- `target` (string) - left|center|right - zoom target
- `zoomAmount` (number) - Zoom multiplier (1.0-3.0)
- `durationMs` (number) - Animation duration in milliseconds
- `ease` (string) - linear|easeIn|easeOut|easeInOut

### shake
Screen shake for impact effects. Intensity, duration, and frequency are configurable for different impact levels.

**Params:**
- `intensity` (number) - Shake intensity in pixels (1-50)
- `durationMs` (number) - Shake duration in milliseconds
- `frequency` (number) - Shake frequency in Hz (5-60)

### flash
Flash effect for transitions, impacts, or dramatic moments. Color and opacity are customizable.

**Params:**
- `color` (string) - Hex color (e.g., "#ffffff")
- `durationMs` (number) - Flash duration in milliseconds
- `opacity` (number) - Flash opacity (0.0-1.0)

### freeze
Freeze frame effect for dramatic pauses. Optional pose slot to hold a specific character pose.

**Params:**
- `durationMs` (number) - Freeze duration in milliseconds
- `holdPoseSlot` (string, optional) - ready|success|hurt|win|defeat

---

## Preset Workflow Example

```bash
# 1. Create presets for a dramatic battle scene
forge preset create \
  --type versus \
  --params '{"cameraAngle": "low", "zoom": 1.3}' \
  --tags "battle,dramatic" \
  --json

forge preset create \
  --type zoom_punch \
  --params '{"target": "left", "zoomAmount": 2.0, "durationMs": 250}' \
  --tags "battle,impact" \
  --json

forge preset create \
  --type shake \
  --params '{"intensity": 30, "durationMs": 400}' \
  --tags "battle,impact" \
  --json

# 2. List all battle presets
forge preset list --tags "battle" --json

# 3. Update a preset's intensity
forge preset update <preset-id> \
  --params '{"intensity": 40}' \
  --json

# 4. Remove unused presets
forge preset remove <preset-id> --json
```

---

## Studio Data Directory

Presets are stored in `studio.json` in the studio data directory:
- **Linux:** `~/.config/indie-forge-ai/studio.json`
- **macOS:** `~/Library/Application Support/indie-forge-ai/studio.json`
- **Windows:** `%APPDATA%/indie-forge-ai/studio.json`

Presets are studio-wide and can be reused across games and scenes.

---

# Storyboard Commands (Phase 4.5)

Storyboards are scenes with ordered shots, each containing layers (characters/poses/clips/images), camera animation, and effects timeline. Storyboards provide engineers with complete cinematography and timing for cutscenes and gameplay moments.

## Storyboard Management

### List Storyboards

```bash
forge storyboard list --game <gameId> [--json]
```

### Show Storyboard Details

```bash
forge storyboard show --id <storyboardId> [--json]
```

### Create Storyboard

```bash
forge storyboard create \
  --game <gameId> \
  --name "Gate Drone Battle" \
  --description "Opening cutscene battle sequence" \
  [--json]
```

### Remove Storyboard

```bash
forge storyboard remove --id <storyboardId> [--json]
```

---

## Shot Management

Shots are fixed-aspect-ratio stages with layers, camera animation, and effects.

### Add Shot

```bash
forge shot add \
  --storyboard <storyboardId> \
  --name "Drone appears" \
  --duration 3.5 \
  --aspect 16:9 \
  --notes "Drone flies in from upper right" \
  [--json]
```

### Update Shot

```bash
forge shot update \
  --id <shotId> \
  --name "Updated shot name" \
  --duration 4.0 \
  --notes "Engineer notes here" \
  [--background-asset <visualAssetId> [--background-state <stateId>]] \
  [--background-image <path>] \
  [--background-clip <clipId>] \
  [--clear-background-image] \
  [--clear-background] \
  [--json]
```

`--duration` is user-entered only. Forge does not restore a previous shot length from history. Shrink is refused (and lists blockers) if an audio block, clip block, timed key, camera keyframe, or effect marker would be cut.

Static shot background is a **Library visual asset** on the shot's Game (`--background-asset`, optional `--background-state` for an explicit state; omit state for default/static). Canvas uses the full-resolution `asset.image` or `state.file`, not the thumbnail. `--background-image` is the secondary direct import: the file is copied into studio `backgrounds/` and the shot stores that relative path, not the original external source. `--clear-background-image` clears the static/library image only (clip unchanged). `--clear-background` also clears the clip. Image and clip can coexist (clip draws over the still while a background clip block is active).

### Remove Shot

```bash
forge shot remove \
  --storyboard <storyboardId> \
  --id <shotId> \
  [--json]
```

### Timed clip blocks

Clip blocks are **range bars** on `shot.clipTrack` (not instantaneous keys, not C.3c FX keys). `durationSec` equals `sourceOutSec - sourceInSec` at 1x (no stretch). Sampling is half-open `[t, t+duration)`: **before and after the block the clip is not drawn** (not freeze last frame). Legacy `layer.clipId` / `backgroundClipId` without an explicit block for that target still play implicitly from `0` for `min(clip.duration, shot.duration)` — they never silently extend the shot. An explicit block for the same layer or background replaces that implicit playback. Overflow past shot duration requires `--extend-shot` (never silent). Overlap on the same target is rejected. Game-scoped clips: unassigned, or the clip’s character belongs to the shot’s Game.

This is **IndieForge authoring + export data**. Unity/Godot importers are unchanged; engine playback parity is not claimed.

```bash
forge shot clip add --shot <shotId> --clip <clipId> --time 0.5 [--role layer|background] [--layer <layerId>] [--source-in 0] [--source-out 1.2] [--extend-shot] [--json]
forge shot clip list --shot <shotId> [--json]
forge shot clip show --id <blockId> [--json]
forge shot clip update --id <blockId> [--time 1.0] [--source-in 0.2] [--source-out 1.0] [--extend-shot] [--json]
forge shot clip remove --id <blockId> [--json]
forge shot clip sample --shot <shotId> --time 0.8 [--json]
```

`sample` prints active blocks (including implicit) at the playhead. It is preview-only and never persisted. Reverse seek and loop wrap are the same function of time: loop to `t=0` hides a block that starts later.

Preview in Storyboard uses `forge-file://` video elements driven by `currentTime` from the playhead (paused; not `video.play()`), so scrubbing backwards is deterministic. Unsupported or missing media is shown as an error; it is not promised. Clip video stays muted; there is no clip soundtrack option.

### Timed audio blocks (A2)

Audio blocks are **range bars** on `shot.audioTrack`. Role is `music` or `sfx` and must match the library asset kind. Half-open `[t, t+duration)`: **silence outside the bar**. Non-loop 1x `durationSec` equals `sourceOutSec - sourceInSec`. `--loop` wraps the trim window so authored duration may be longer than trim (default **on** for music, off for sfx). Music overlap is rejected (one bed). SFX overlap is allowed.

Placing a long library file on a shorter shot **fits remaining shot time by default** (does not extend). Loop keeps the full source in/out and sets `durationSec` to remaining. Non-loop plays a prefix (`sourceOut` clamped). The library file is never rewritten. Overflow past shot duration still requires `--extend-shot` (never silent) when you pass an explicit overflowing `--duration`. `--fit-shot` clamps **this** block to the current shot end. It does **not** restore a previous shot length from history.

`forge shot update --duration` is user-entered only. Shrink is refused if audio, clips, timed keys, camera keyframes, or effect markers would be cut; the error lists blockers. Shorten those items first, then enter the new duration. Existing records that were accidentally extended have that same path (shorten the audio block, then enter the shot duration). Do not delete or reimport the library audio.

Storyboard playback uses `HTMLAudioElement.play()` / `pause()` synced to the master transport. **Paused `currentTime` seeks do not play sound.** Reverse scrub and pause position silently. Clip video remains muted. No cross-shot bus. Event SFX is A3 (not this command).

```bash
forge shot audio add --shot <shotId> --audio <audioId> --time 0.5 [--role music|sfx] [--source-in 0] [--source-out 1.2] [--duration 2] [--loop|--no-loop] [--volume 1] [--fade-in 0] [--fade-out 0] [--fit-shot] [--extend-shot] [--json]
forge shot audio list --shot <shotId> [--json]
forge shot audio show --id <blockId> [--json]
forge shot audio update --id <blockId> [--time 1.0] [--source-in 0.2] [--source-out 1.0] [--duration 2] [--loop true|false] [--volume 0.8] [--fade-in 0.1] [--fade-out 0.1] [--fit-shot] [--extend-shot] [--json]
forge shot audio remove --id <blockId> [--json]
forge shot audio sample --shot <shotId> --time 0.8 [--json]
forge shot update --id <shotId> --duration 3
```

`sample` prints active blocks, source time, and fade gain. It is preview-only and never persisted.

### Event SFX (A3)

`playSfx` is a **binding action** on a named event. It is **not** coupled to timed pose/state keys. Bind `playSfx` on the same event as `setPose` / `setState` / `setText` / `setVisibility` so one Fire button both changes the layer and plays a one-shot. `targetLayerId` is not required for `playSfx`.

Preview never writes authored layers, defaults, or `shot.audioTrack`. `forge event fire` reports preview SFX state with `persisted: false`. That output is **not** host speaker audio.

Playback: `durationSec` 0 plays the file once to completion unless Reset / Stop / shot change. Positive duration + `returnPolicy default` stops the voice at expiry. `hold` can play until completion / reset / stop. Event SFX never loops. Repeating the same binding cancels and restarts its voice; unrelated voices may overlap.

```bash
forge binding create --game <gameId> --shot <shotId> --event <eventId> --action playSfx --audio <audioId> [--volume 1] [--duration 0] [--return-policy default|hold] [--json]
forge binding create --game <gameId> --shot <shotId> --event <eventId> --layer <layerId> --action setPose --pose <poseId> --duration 0.5 [--json]
forge event fire --game <gameId> --shot <shotId> --event <eventId> [--now-ms 0] [--tick-ms 200] [--json]
```

### Event cues (timeline)

Authored `shot.eventCues[]` are **one-shot markers** on the Events track. They are **not** P4 pose/state keys (those are step/hold samples). Play fires the named event once per **forward-play crossing** of `t`. Pause, reverse scrub, and seek-into do not fire (no bursts). Shot-loop wrap re-arms the cue for the next pass. Firing uses the same preview engine as the Fire button (all shot bindings, including `playSfx`) and does **not** mutate authored JSON. A4 export can carry cues later; this command does not export.

Warns (does not fail) if the event has no bindings on this shot. Event delete is blocked while a cue still points at it. Shrinking the shot is refused if a cue would fall past the new end.

```bash
forge shot event-cue add --shot <shotId> --event <eventId> --time <seconds> [--json]
forge shot event-cue list --shot <shotId> [--json]
forge shot event-cue show --id <cueId> [--json]
forge shot event-cue update --id <cueId> [--time <seconds>] [--event <eventId>] [--json]
forge shot event-cue remove --id <cueId> [--json]
```

### Shot callouts (comic dialog / narration, tap-to-advance)

Authored `shot.callouts[]` are Zelda-style comic callouts shown **one at a time, in order, advanced by a tap**: `bubble` (speech balloon with a tail), `caption` (narration box, no tail), or `thought` (cloud with a dotted tail). They are **untimed**: there is no start, duration, or advance mode. **The order of the list is the read order** (position 0 is read first), and export emits a 0-based `order` equal to the array position. They are not P2 text layers: a callout carries a speaker character, a normalized anchor, an optional tail target, a style key or font/palette, and an optional link to a dialogue line (`--dialogue` + `--line`). With a linked line and empty `--text`, the line text is displayed and exported.

Validation (errors refuse the write and fail export lint; warnings print `⚠`):

- errors: unknown kind; anchor outside `[0,1]`; speaker not a character in the shot's game; tail target not a layer on this shot or a character with a layer on this shot; dialogue not in the game; `--line` without `--dialogue` or not a node of that dialogue; empty text with no linked line text; unresolved font/palette ref.
- warnings: tail on a `caption` (ignored); speaker differs from the linked dialogue line's speaker.

Removing a layer clears callout tails that no longer resolve. Deleting a dialogue is blocked while a callout links it. Callouts never block shrinking a shot. Older studio data that still carries callout timing fields (`t`, `durationSec`, `startMs`, `durationMs`) loads safely: the fields are ignored and stripped. Export emits `storyboards[].shots[].callouts[]` (omitted when empty); see EXPORT.md.

`add` inserts at `--index n` (0-based; default appends; an index past the end appends). `move --to n` repositions (clamped to the last position). `update` changes only the given fields and never reorders; pass `""` to clear an optional field (clearing `--dialogue` also clears `--line`). Defaults on add: kind `bubble`, anchor `0.5,0.2`.

```bash
forge shot callout add --shot <shotId> [--index <n>] [--kind bubble|caption|thought] [--text <text>] \
  [--speaker <characterId>] [--x <0..1>] [--y <0..1>] [--tail <layerOrCharacterId>] \
  [--style <key>] [--font <ref>] [--palette <ref>] [--dialogue <idOrKey>] [--line <nodeId>] [--json]
forge shot callout list --shot <shotId> [--json]       # read order; --json rows include "order"
forge shot callout show --id <calloutId> [--json]      # --json includes "order"
forge shot callout update --id <calloutId> [same options as add, no --index] [--json]
forge shot callout move --id <calloutId> --to <n> [--json]
forge shot callout remove --id <calloutId> [--json]
```

`add` / `update` with `--json` print `{ "callout": {...}, "index"?: n, "warnings": [...] }` (`index` on add). `move --json` prints `{ "callout": {...}, "index": n, "order": [ids in read order] }`.

In the app (Storyboard editor): the **Callouts** panel under the timeline is the main control. It lists the shot's callouts in read order; click a row to select it (the inspector opens), drag a row or use ↑/↓ to reorder, **+ Add** appends, **+ After selected** inserts after the selected row, ✕ deletes (with confirmation; Delete/Backspace on the selected callout also asks). **▶ Preview taps** shows the callouts on the stage one at a time: click or tap the stage (or **Next ▸**) to advance, **↺ Reset** restarts, **Stop** leaves preview; after the last callout it ends. Outside preview, the selected callout is drawn on the stage in Layout mode: drag it to place its anchor. The inspector edits kind, text, speaker, tail target, anchor, style key, font/palette and the dialogue + line link (picking a line fills the speaker when it resolves to a character).

---

## Layer Management

Layers are composited elements: character poses, clips, or images with transforms.

### Add Layer

```bash
# Character with pose
forge layer add \
  --shot <shotId> \
  --z 10 \
  --character <characterId> \
  --pose <poseId> \
  --x 0.3 \
  --y 0.5 \
  --scale 1.2 \
  --rotation 0 \
  --opacity 1.0 \
  [--flip-x] \
  [--json]

# Clip layer
forge layer add \
  --shot <shotId> \
  --z 5 \
  --clip <clipId> \
  --x 0.5 \
  --y 0.5 \
  --scale 1.0 \
  [--json]

# Image layer
forge layer add \
  --shot <shotId> \
  --z 1 \
  --image ./path/to/background.png \
  --x 0.5 \
  --y 0.5 \
  --scale 1.0 \
  [--json]
```

**Layer Coordinates:**
- `x`, `y`: normalized stage coords [0-1] (0.5, 0.5 = center)
- `scale`: uniform scaling factor (1.0 = 200px max-side source-aspect fit)
- `rotation`: degrees (0-360)
- `z`: z-order (higher = closer to camera)
- `opacity`: 0.0 (transparent) to 1.0 (opaque)

Visual-asset layers draw at the **source image aspect** (contain in the 200px box). They are not stretched to a square. Existing layers keep authored `scale`/`x`/`y`; stretching was a draw bug. To reset size to the default source fit without moving the layer:

```bash
forge layer update --shot <shotId> --id <layerId> --fit-source [--json]
```

### Update Layer

```bash
forge layer update \
  --shot <shotId> \
  --id <layerId> \
  --pose <newPoseId> \
  --x 0.4 \
  --scale 1.5 \
  --rotation 15 \
  [--json]

# Reset uniform scale to 1 (200px max-side, source aspect). Does not rewrite x/y/state.
forge layer update --shot <shotId> --id <layerId> --fit-source [--json]
```

### Remove Layer

```bash
forge layer remove \
  --shot <shotId> \
  --id <layerId> \
  [--json]
```

### Timed pose/state keys (P4)

Keys live on the **same layer** (`timedKeys`). They do not create duplicate layers and are not C.3c FX keys. Sampling is step/hold: the last key with `t <= playhead` holds until the next key. Before the first key, the authored starting pose/state is used. Event preview (P3) still wins while a hold is active; when the hold ends, the **current** timeline sample is used.

```bash
forge layer key add --shot <shotId> --layer <layerId> --time 1.0 --pose <poseId> [--json]
forge layer key add --shot <shotId> --layer <layerId> --time 1.5 --state <stateId> [--json]
forge layer key list --shot <shotId> [--layer <layerId>] [--json]
forge layer key show --id <keyId> [--json]
forge layer key update --id <keyId> [--time 2.0] [--pose <poseId>|--state <stateId>] [--json]
forge layer key remove --id <keyId> [--json]
forge layer key sample --shot <shotId> --layer <layerId> --time 1.2 \
  [--event <eventId> --now-ms 0 --tick-ms 500] [--json]
```

Times must be `0..shot.durationSec`. Duplicate timestamps on the same layer (`|Δt| < 0.001s`) are rejected. Shrinking shot duration below an existing key is rejected. Pose/state must belong to that layer's character/asset.

---

## Camera Animation

Camera keyframes define focus targets, zoom, and framing over time.

### Add Camera Keyframe

```bash
# Target a specific layer
forge camera key \
  --shot <shotId> \
  --time 0.0 \
  --target-layer <layerId> \
  --zoom 1.0 \
  [--json]

# Target explicit coordinates
forge camera key \
  --shot <shotId> \
  --time 2.5 \
  --target-x 0.7 \
  --target-y 0.3 \
  --zoom 1.5 \
  --frame-x 0.6 \
  --frame-y 0.2 \
  --frame-w 0.4 \
  --frame-h 0.6 \
  [--json]
```

**Camera Params:**
- `time`: seconds within shot
- `target`: layer ID or (x,y) point
- `zoom`: 1.0 = normal, 2.0 = 2x zoom
- `framingRect` (optional): viewport window {x, y, width, height} in normalized coords

**JSON Output:**
```json
{
  "added": true,
  "keyframe": {
    "t": 2.5,
    "target": {"x": 0.7, "y": 0.3},
    "zoom": 1.5,
    "framingRect": {"x": 0.6, "y": 0.2, "width": 0.4, "height": 0.6}
  }
}
```

### Update Camera Keyframe

Update an existing camera keyframe's zoom or target without recreating it.

```bash
# Update zoom only
forge camera update \
  --shot <shotId> \
  --time 2.5 \
  --zoom 2.0 \
  [--json]

# Update target to layer
forge camera update \
  --shot <shotId> \
  --time 2.5 \
  --target-layer <layerId> \
  [--json]

# Update target to coordinates
forge camera update \
  --shot <shotId> \
  --time 2.5 \
  --target-x 0.8 \
  --target-y 0.4 \
  [--json]

# Update both zoom and target
forge camera update \
  --shot <shotId> \
  --time 2.5 \
  --zoom 1.8 \
  --target-x 0.5 \
  --target-y 0.6 \
  [--json]
```

**JSON Output:**
```json
{
  "updated": true,
  "keyframe": {
    "t": 2.5,
    "target": {"x": 0.5, "y": 0.6},
    "zoom": 1.8
  }
}
```

### Remove Camera Keyframe

```bash
forge camera remove \
  --shot <shotId> \
  --time 2.5 \
  [--json]
```

**JSON Output:**
```json
{
  "removed": true
}
```

---

## Effect Markers

Effect markers trigger presets or inline effects at specific times, optionally tied to clip moments.

### Add Effect

```bash
# Use preset
forge effect add \
  --shot <shotId> \
  --time 1.2 \
  --preset <presetId> \
  --moment hit \
  [--json]

# Inline effect
forge effect add \
  --shot <shotId> \
  --time 0.5 \
  --type shake \
  --params '{"intensity": 25, "durationMs": 300}' \
  [--json]
```

**Effect Types:** versus, zoom_punch, shake, flash, freeze (see Preset Commands for params)

### Remove Effect

```bash
forge effect remove \
  --shot <shotId> \
  --time 1.2 \
  [--json]
```

---

## Storyboard Workflow Example

```bash
# 1. Create storyboard
BOARD_ID=$(forge storyboard create \
  --game game-neon-recall \
  --name "Gate Drone Battle" \
  --description "Opening cutscene" \
  --json | jq -r '.id')

# 2. Add shots
SHOT1=$(forge shot add \
  --storyboard $BOARD_ID \
  --name "Drone appears" \
  --duration 3.0 \
  --notes "Drone enters from top right" \
  --json | jq -r '.id')

SHOT2=$(forge shot add \
  --storyboard $BOARD_ID \
  --name "Player reacts" \
  --duration 2.5 \
  --json | jq -r '.id')

# 3. Add layers to shot 1
# Background
forge layer add --shot $SHOT1 --z 1 \
  --image ./backgrounds/city-gate.png \
  --x 0.5 --y 0.5 --scale 1.0 --json

# Drone clip
DRONE_CLIP=$(forge clip list --game game-neon-recall --moment intro --json | jq -r '.[0].id')
forge layer add --shot $SHOT1 --z 10 \
  --clip $DRONE_CLIP \
  --x 0.7 --y 0.3 --scale 0.8 --json

# 4. Add camera animation
# Start wide at center
forge camera key --shot $SHOT1 \
  --time 0.0 --target-x 0.5 --target-y 0.5 --zoom 1.0 --json

# Zoom to drone at 2.0s
DRONE_LAYER=$(forge shot show --id $SHOT1 --json | jq -r '.shot.layers[] | select(.clipId != null) | .id' | head -1)
forge camera key --shot $SHOT1 \
  --time 2.0 --target-layer $DRONE_LAYER --zoom 1.8 --json

# Adjust zoom at 2.0s if needed
forge camera update --shot $SHOT1 \
  --time 2.0 --zoom 2.2 --json

# 5. Add effects
SHAKE_PRESET=$(forge preset list --type shake --json | jq -r '.[0].id')
forge effect add --shot $SHOT1 \
  --time 2.8 --preset $SHAKE_PRESET --moment hit --json

# 6. Add player to shot 2
PLAYER=$(forge character list --game game-neon-recall --json | jq -r '.[] | select(.role == "player") | .id')
HURT_POSE=$(forge pose list $PLAYER --json | jq -r '.[] | select(.slot == "hurt" and .status == "approved") | .id')

forge layer add --shot $SHOT2 --z 10 \
  --character $PLAYER --pose $HURT_POSE \
  --x 0.4 --y 0.6 --scale 1.2 --json

# 7. View storyboard
forge storyboard show --id $BOARD_ID --json
```

---

## Game Definition

Game Definitions live in `studio.json` (`gameDefinitions`, **one per `gameId`**). The CLI and the Game Definitions UI share `gameDefinitionService` — the same file lock and validation — so an open app picks up CLI edits the same way it does for other `forge` writes.

Alias: `forge gamedef` is the same group as `forge definition`.

All commands take `--game <id>`. Global `--json` is the agent-friendly form (put it before the subcommand, or on the leaf):

```bash
forge --json definition show --game game-test
# or
node out/cli/forge.js --json definition show --game game-test
```

`--data-dir` / `FORGE_DATA_DIR` work as elsewhere. Do not point agents at a developer’s real studio when running tests; use `mktemp` + `FORGE_DATA_DIR`.

### Commands

| Command | Purpose |
|---|---|
| `definition show [--section <name>]` | Whole definition, or one section |
| `definition export [--format json\|md] [--out <file>]` | JSON for agents, or generated Markdown for humans |
| `definition create` | Create when the game has none |
| `definition set` | Scalars: `--stage`, `--puzzle-core`, `--story-synopsis` |
| `definition pillar add\|update\|remove\|list` | String list; `--index` is 0-based, `--id` is exact text |
| `definition interaction add\|update\|remove\|list` | `--name`, `--description`, repeatable `--asset-ref`; update/remove by `--id` |
| `definition tuning add\|update\|remove\|list` | `--name`, `--notes`, repeatable `--param key=value`, `--unset-param key` |
| `definition theme-slot add\|update\|remove\|list` | `--name`, `--description`, `--reference` |
| `definition mvp add\|update\|remove\|list` | `--item`, `--type` (`asset\|system\|content\|tuning`), `--status` (`needed\|partial\|done\|cut`), `--notes` |
| `definition keep\|cut\|invent add\|remove\|list` | Keep/cut/invent string lists |
| `definition cast add\|remove\|list` | Character IDs; must exist in the same game |
| `definition link add\|remove\|list` | `--pose` / `--clip` / `--preset` IDs; must exist in the same game (presets: id exists) |
| `definition apply --file <patch.json> [--dry-run]` | JSON merge patch; object arrays match by `id`; reports a diff |

`--section` names (aliases in parentheses): `stage`, `pillars`, `puzzleCore` (`puzzle-core`), `storySynopsis` (`story-synopsis`), `cast`, `linkedAssets` (`linked-assets`), `themeSlots` (`theme-slots`), `interactions`, `tuningProfiles` (`tuning`), `keepCutInvent` (`keep-cut-invent`), `mvpBoard` (`mvp`), `markdownSource` (`markdown`).

Long text: `--puzzle-core-file <path>` or `--puzzle-core -` (stdin). Same pattern for `--story-synopsis-file` / `--story-synopsis -`.

`--param` values are inferred: `true`/`false` → bool, finite numbers → number, otherwise string.

`definition apply` patch rules:

- Scalars overwrite (`stage`, `puzzleCore`, `storySynopsis`, `markdownSource`).
- Object arrays (`interactions`, `tuningProfiles`, `themeSlots`, `mvpBoard`) upsert by `id`. Omit `id` to add (UUID assigned). `{ "id": "…", "delete": true }` removes.
- String lists (`pillars`, `cast`, keep/cut/invent) accept a replacement array **or** `{ "add": [...], "remove": [...] }`.
- `linkedAssets` is `{ poses, clips, presets }` with the same string-list rules. Nested `tuningProfiles[].params` merge; JSON `null` unsets a key.
- `id`, `gameId`, `createdAt`, `updatedAt` cannot be changed.
- `--dry-run` computes the next definition and diff and **writes nothing**.

Cast/pose/clip links are rejected unless the referenced record exists and belongs to `--game`. Scene presets have no `gameId`; link checks that the preset id exists.

### Agent example — Gate Drone security-gate rule (docs only)

This is the authored **3-lock pad** rule for Neon Recall’s Gate Drone encounter. It is an example for agents and for a later A4 portable export. **Do not write it into Matt’s live studio data** (the seeded definition still describes the older Simon Says / HP fight). Encode it in a scratch `FORGE_DATA_DIR` or a patch file you keep in the repo docs, not in `game-neon-recall` on a real machine.

Rule:

- The hero hacks the gate’s security pad over **3 rounds**.
- The HUD shows **3 lock icons**.
- Each round the hero wins unlocks **one** lock.
- When all **3** locks are open, the gate opens, the drone is destroyed, and the **next level unlocks**.

```bash
# Isolated data only — never Matt's real studio
export FORGE_DATA_DIR=$(mktemp -d)

# After the game already has a definition:
forge --json definition set --game game-neon-recall --stage MVP \
  --puzzle-core "Gate Drone security-gate: the hero hacks the gate's security pad over 3 rounds. HUD shows 3 lock icons; each round won unlocks one lock. All 3 locks open the gate, destroy the drone, and unlock the next level."

forge --json definition interaction add --game game-neon-recall \
  --name "Security pad hack" \
  --description "3-round pad hack. One lock icon unlocks per round won. Three unlocked locks open the gate, destroy the Gate Drone, and unlock the next level." \
  --asset-ref "GateDrone" --asset-ref "SecurityPad" --asset-ref "LockHUD"

forge --json definition tuning add --game game-neon-recall \
  --name "Gate Drone Security Pad" \
  --notes "3 locks / 3 rounds. Winning a round unlocks one lock; all 3 open the gate and destroy the drone." \
  --param rounds=3 --param locks=3 --param unlocksNextLevel=true

# Or one structured patch (dry-run first):
cat > /tmp/gate-drone-pad.json << 'EOF'
{
  "puzzleCore": "Gate Drone security-gate: the hero hacks the gate's security pad over 3 rounds. HUD shows 3 lock icons; each round won unlocks one lock. All 3 locks open the gate, destroy the drone, and unlock the next level.",
  "interactions": [
    {
      "name": "Security pad hack",
      "description": "3-round pad hack. One lock icon unlocks per round won. Three unlocked locks open the gate, destroy the Gate Drone, and unlock the next level.",
      "assetRefs": ["GateDrone", "SecurityPad", "LockHUD"]
    }
  ],
  "tuningProfiles": [
    {
      "name": "Gate Drone Security Pad",
      "params": { "rounds": 3, "locks": 3, "unlocksNextLevel": true },
      "notes": "3 locks / 3 rounds. Winning a round unlocks one lock; all 3 open the gate and destroy the drone."
    }
  ]
}
EOF
forge --json definition apply --game game-neon-recall --file /tmp/gate-drone-pad.json --dry-run
forge --json definition apply --game game-neon-recall --file /tmp/gate-drone-pad.json
forge --json definition show --game game-neon-recall --section puzzle-core
forge --json definition export --game game-neon-recall --format md --out /tmp/game-def.md
```

### A4 portable export (later)

When A4 portable export is implemented, the package should include the Game Definition JSON (and the generated Markdown view) for that `gameId`, including authored rules such as the Gate Drone 3-lock pad. Do not implement that export in this CLI group; `definition export` is the studio-local read path.

---

## Export manifest v3

`forge export <game-id>` writes **manifest v3** by default (`schemaVersion` 3 plus `schemaMinor` 1). This is the Step 7 / 3.1 export contract, limited to records Forge already models (no comic pages in this release).

```bash
forge export <game-id> --dry-run --json
forge export <game-id> --target /absolute/path --json
forge export <game-id> --manifest-version 2 --target /absolute/path
forge export schema
forge export schema --manifest-version 2
```

v3 adds (Forge field names, not the Unity plan's renamed aliases):

- Header: `schemaMinor` (this Forge version stamps `1`), UTC `exportedAt`, `forgeVersion` (git sha), `contentHash` (packaged files plus canonical JSON blocks; `manifest.json` is excluded — see `EXPORT.md`), `game.key` when set, derived `game.startWorldId` (first world by `order`; omitted if the game has no worlds).
- `settings` (the game's `Game.settings`), including optional `settings.playerLife` (`pointsPerHeart`, `startingHearts`, `maxHearts` if set, `heartsDisplay` `whole|half`, `refillOnEncounterStart`, `continuePolicy`), optional `settings.playModes`, and optional `settings.commBoard`. When `playerLife` is present, v3 also stamps export-only `newContainerArrivesFull: true` (`addHeartContainer` fills the new container; this is not written to studio.json). `themeSlots` is always emitted (possibly `[]`).
- `difficultyProfiles` (includes `heroHpMultiplier` and optional `missDamage`), `worlds` (optional `entrySceneId`, `noiseProfileId`; derived `map.nodes[].sceneId`), `stages` (optional `entrySceneId`), `regions`, `encounters` (optional `lockInEncounterId`, `lockInSetIds`, `pattern`, `phases`, `playModeKey`, `continueReset`, `noiseProfileId`, miss fields), `enemies`, `attackTables`, `npcs`, `dialogues`, `flags` (`type`, `default`, `scope` `game|world`), `triggers` (effects keep the keyed shape, e.g. `{ "addHeartContainer": { "count": 1 } }`, plus `grantShard`, `addPad`, `unlockPower`, `addPowerCharges`), `revealTokens` as modeled, plus export-only `revealTokenRules` (`held: "savedCountPerType"`, `spenders: []` until spenders are authored, for example a safe-tile grid module), `tuningProfiles` from the game definition, `scenes`, `shards`, `shardSets`, `noiseProfiles`, `themeSlots`, plus `visualAssets` / `audioAssets` / `fonts` with package-relative paths and `sha256` when the source file can be read.
- `validation` stamp from a pre-export run (broken required refs are errors; damage that is not an integer >= 0 and a multiple of 10 is an error; effect-order and unknown-effect issues are warnings unless an effect has no known key). Unity should revalidate and not trust the stamp alone.
- Library files copy into `library/visuals|audio|fonts/` so they do not overwrite a Unity project's existing `assets/` or `audio/` folders.

**Aliasing (Unity plan → Forge export):** `startHearts` → `startingHearts`; `halfHearts` boolean → `heartsDisplay` `'half'|'whole'`; top-level `playerLife` → `settings.playerLife`; `{ "do": "addHeartContainer", "count": 1 }` → `{ "addHeartContainer": { "count": 1 } }`; trigger `on` → `kind`; condition `neq` → `ne`; flag `scope` `save|session` is not exported (studio scope remains `game|world`).

`--manifest-version 2` keeps v2 consumers working: `schemaVersion` 2, storyboards included, no v3 collections. Dry-run and `--target` do not write `studio.json`.

See `EXPORT.md` (Schema Version 3 / contentHash v3.1), `docs/export-manifest-schema-v3.json`, `docs/SHARDS_COMM_AUTHORING.md`, and the scratch packs under `docs/samples/export-manifest-v3.1*`.

## Export with Storyboards


When you export a game with storyboards, the manifest includes:
- Shot sequences with resolved asset paths
- Layer transforms (x, y, scale, rotation, flipX, opacity)
- Camera keyframes with targets and framing
- Effect markers with timing and parameters
- Engineer notes per shot
- Shot thumbnails (PNG)
- Contact sheet (PNG) showing all shots

```bash
forge export game-neon-recall --json
```

The storyboard data appears in the manifest under `"storyboards"` (v2 and v3). Default export is manifest **v3**.

---

## Storyboard Data Model

**Storyboard:**
- ID, name, description
- Ordered list of shot IDs

**Shot:**
- ID, name, duration (seconds), aspect ratio (e.g., 16:9)
- Optional background image or clip
- Layers (z-ordered)
- Camera track (keyframes)
- Effects track (markers)
- Engineer notes

**Layer:**
- Character + pose, OR clip, OR image
- Transform: x, y, scale, rotation, flipX, opacity
- Z-order (higher = closer)

**Camera Keyframe:**
- Time (seconds)
- Target (layer ID or point)
- Zoom level
- Framing rect (optional)

**Effect Marker:**
- Time (seconds)
- Preset reference OR inline type + params
- Optional clip moment binding

Storyboards are stored in `studio.json` and exported to the game engine manifest (v2 and v3).
