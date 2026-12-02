# Studio schema versions (1a)

This Forge build’s **supported studio schema is 2**. `studio.json` stores `schemaVersion` on the file wrapper and on `assetPipeline`. The **export manifest** is a different number: default **v3** (`EXPORT.md`), with `--manifest-version 2` for the previous storyboard-only manifest.

## Guard

If either field is **greater than 2**, the app and CLI refuse to load or save. Message includes the found version and the supported version. An older build left running cannot open a newer file and cannot overwrite it.

Missing `schemaVersion` is treated as 1.

## Read vs write

| Path | Function | Disk |
|---|---|---|
| list / show / export `--dry-run` / migrate `--dry-run` | `readStudio()` | Never writes. No lock file. Missing arrays filled **in memory only**. |
| create / update / real export / `forge migrate` | `loadStudio` / `saveStudio` | May write. First-time missing `studio.json` still creates a **v2** file. |
| App, schema 1 | `readStudio` via project open | Read-only banner; Electron saves throw until migrate. |
| CLI writes on v1 | `saveStudio` with `FORGE_CLI=1` | Still allowed (stay at v1 until `forge migrate`). |

Legacy load-time writes (persist empty `scenes`, copy absolute background paths) do **not** run on the read path. Background copies still run on the write load path only.

## What v2 adds in 1a (groundwork, not 1b/1c)

`forge migrate` (after a verified timestamped backup):

1. Sets both `schemaVersion` fields to **2**.
2. Ensures empty `worlds`, `stages`, `encounters`, `regions` arrays (no records yet — that is 1c).
3. Adds `settings` on each game if missing: empty `poseSlots` / `assetCategories` / `modules`, and default `encounterTypes` `battle`, `puzzle`, `minigame`, `story`.
4. Does **not** rewrite existing characters, poses, clips, storyboards, events, audio, or Game Definitions.
5. Optional `key` is allowed on Game, Character, VisualAsset, Scene, EventDefinition, and the new record types. **Never backfilled.**

New studios created by this build start at v2 (including `seedDefaultGames`, which is unchanged aside from attaching empty `settings`).

## Commands (Matt)

Quit the Electron app first.

```bash
# See the data dir you will touch (or set FORGE_DATA_DIR / --data-dir).
forge migrate --dry-run --json
# Confirm studio.json hash is unchanged, then:
forge migrate --json
```

Backup file: `studio.v1-backup-<UTC timestamp>.json` next to `studio.json` (userData, or `FORGE_DATA_DIR`). JSON includes `backupPath`. Reopen the app; existing screens should look the same.

Rollback: quit the app, copy the backup over `studio.json`, redeploy the previous commit if needed.

Idempotent: a second `forge migrate` reports already at v2 and writes nothing.

## 1b (same schema v2 — no bump)

Optional fields only. Missing means empty / core-five required:

- `game.settings.poseSlots` / `assetCategories` (lists were empty after 1a)
- `character.poseSlots` and `character.corePosesRequired` (optional; default empty / true)
- `Pose.slot` and `VisualAsset.category` are free-form strings validated against the effective lists
- built-in asset category `background` is code, not a schema bump

## 1c (same schema v2 — no bump)

The empty `worlds` / `stages` / `encounters` / `regions` arrays from 1a now hold records. Optional `key` slugs (unique per game and record type) accept `@key` aliases. Validation is game-agnostic: types and modules come from `game.settings`.

- **World:** name, description?, order. No refs.
- **Stage:** worldId in the same game.
- **Encounter:** typeId in `settings.encounterTypes`; moduleId in `settings.modules` and supports that type; sceneId in the same game (uuid, `@key`, or exact name); tuningProfileId is a Game Definition tuning row (uuid or name); optional `difficultyProfileId` (empty = player's choice; must exist in this game when set); optional `enemies[]` `{ enemyId, attackTableId? }` (first is lead; enemy and optional table must exist in this game and match the encounter module); at most 3 stars; star kind must be in the module's `starKinds` when that list is present.
- **Region:** background asset must be a background-based category; unique anchor ids; pos in 0..1; edges/spawn/hotspots/exits reference real anchors; exits target a region in the same game. Edges are `[a,b]` or `{from,to,requires?,hint?}`. `requires` is stored with a warning and ignored until vehicles.
- Removing a record is refused while other records reference it. Removing an encounter type or module is refused while encounters use it.

`forge content export --game <id> --out <dir>` writes `<dir>/content.json` with `contentSchemaVersion: 1`. Export **manifest v2 is unchanged**.

Sample Gate Drone bundle (docs only, not app code): `docs/samples/gate-drone-content.json`.

## 1d (same schema v2 — no bump)

Optional fields only. Missing means no map, no entry region, and no hotspot/exit links. 1c records stay valid. No migrate and no backup.

- **World.map:** `backgroundAssetId` (background-based category in this game), `nodes[]` (unique ids; stage in this world; at most one node per stage; pos 0..1; optional `label`, `hidden`), `paths[]` (from/to real different nodes; no duplicate pair; two-way; optional waypoints in 0..1, drawing only), `startNodeId` (required once a node exists; real node; that stage cannot have `unlockAfter`). `nodes[].label` is optional display text, settable with `forge world map node update --label` (empty clears it).
- **Stage:** `unlockAfter` (stages in this world, not itself, no cycles), `clearedBy` (encounters in this stage; default = every hotspot-linked encounter), `entryRegionId` / `entryAnchor` (region in this stage; anchor defaults to spawn), `returnToNode` (a node on this world's map; default = the stage's own node).
- **Region hotspot.encounterId:** encounter in the same stage; a region with no stage cannot set it.
- **Region exit:** either `toRegionId` or `toWorldMap: true`, never both.

Removing a record is refused while something points at it (including a map node, an entry region, or a hotspot-linked encounter). Removing a node also removes its paths and is refused for the start node.

`forge content export` includes these fields. **`contentSchemaVersion` stays 1** (every field is optional/additive; readers that ignore unknown keys keep working). Export **manifest v2 is unchanged**.

Save paths keep fields they do not know about (in-place updates plus apply overlay), so later optional keys survive a name-only update or a bundle that omits them.

## 2a (same schema v2 — no bump)

Optional top-level `enemies` array, filled in memory when missing (same as `worlds`). No migrate. No freemium / currency / reward fields. Still poses only.

- **Game.settings.modules[].winConditions:** optional unique string keys (camelCase allowed). Removal is refused while an enemy in this game uses that kind.
- **Enemy:** `id`, optional `key`, `gameId`, `name`, `characterId` (same game), `moduleId` (exists and supports `battle`), `winCondition: { kind, params }` (`kind` must be in that module's `winConditions`; `params` are flat numbers), `stats` (flat numbers), `poses` (built-in moments `idle` / `telegraph` / `attack` / `hit` / `defeat` / `win` → a pose slot of that character: core, game, or character), optional `attackTableId` (same game and module; validated in 2b), optional `assets[]` `{ role, assetId, states? }` (states must exist), optional `notes`.
- Character removal is refused while an enemy uses it (message names the enemy).
- `content apply` / `content export` include `enemies`. **`contentSchemaVersion` stays 1**. Export **manifest v2 is unchanged**. Saves overlay unknown fields so extra keys survive an update.

## 2b (same schema v2 — no bump)

Optional top-level `attackTables` array, filled in memory when missing. No migrate. No freemium / currency / reward fields. Still poses only.

- **Game.settings.modules[].attackKinds:** optional `{ key, label, params?: [{ key, type: 'number', min?, max? }] }`. Unique camelCase keys. Removal refused while an attack row in this game/module uses the kind.
- **Game.settings.modules[].counterKinds:** optional `{ key, label }`. Unique camelCase keys. Removal refused while a row uses the kind.
- **AttackTable:** `id`, optional `key`, `gameId`, `name`, `moduleId`, `selection` (`weighted` | `sequence`), `noRepeatInARow`, `reveal` (`roundStart`), `skipFinalRound`, `rows[]`. Empty rows are allowed.
- **AttackRow:** record-local slug `id`, `label`, `telegraph`, `kind` (in the module's attackKinds), `params` (match that kind's types/ranges), optional `damage`, `weight` (`> 0` when weighted), optional `minRound`/`maxRound` (`min <= max`), optional `counter: { kind, result: 'cancel'|'halve' }` (kind in module counterKinds), optional `poseSlot` (linked enemy's character slots), optional `heroPoseSlot` (core + game slots), optional `cueEventId` (uuid, `@key`, or exact event name), optional `sfxAudioId` (uuid or exact audio name).
- **Enemy.attackTableId:** table must exist in the same game and module. Table removal refused while an enemy uses it. Event/audio removal refused while a row uses it.
- `content apply` / `content export` include `attackTables`. **`contentSchemaVersion` stays 1**. Export **manifest v2 is unchanged**. Saves overlay unknown fields so extra keys survive an update.

## 2c (same schema v2 — no bump)

Optional top-level `difficultyProfiles` array, filled in memory when missing. Optional `Encounter.enemies` and `Encounter.difficultyProfileId`. No migrate. No freemium / currency / reward fields. Still poses only.

- **DifficultyProfile:** `id`, optional `key`, `gameId`, `name`, `heroHpMultiplier` (`> 0`), `playbackSpeed` (`> 0`), `attackWeightScale` (`> 0`), `hintCharges` (integer `>= 0`), optional `notes`.
- **Encounter.enemies[]:** `{ enemyId, attackTableId? }`. First entry is the lead. Enemy must exist in the same game; `enemy.moduleId` must match the encounter module. Optional `attackTableId` override must exist on that same module.
- **Encounter.difficultyProfileId:** optional; empty means the player's choice. When set, the profile must exist in this game.
- Deleting an enemy, attack table, or difficulty profile that an encounter uses is refused (message names the encounter).
- `content apply` / `content export` include `difficultyProfiles` and the encounter fields. `@key` aliases work for `enemyId`, `attackTableId`, and `difficultyProfileId`. **`contentSchemaVersion` stays 1**. Export **manifest v2 is unchanged**. Saves overlay unknown fields so extra keys survive an update.

## 2d (same schema v2 — no bump)

Optional `Game.settings.modules[].paramSpecs`. No migrate. No freemium / currency / reward fields. Still poses only.

- **ModuleParamSpec:** `key` (camelCase), `type` (`int` | `float` | `bool` | `enum` | `string`), optional `min` / `max` (int/float), optional `options` (enum, required when type is enum), optional `default` (must match type/range/options), optional `required`.
- Unique keys per module (case-insensitive). Empty list is allowed (default).
- Encounter validation: if the module lists param specs, the linked Game Definition **tuning profile** is checked. Missing required params, wrong types, out-of-range numbers, and enum values not in `options` are **warnings** (Flow + Encounter editor). They do not block save.
- Removing a param spec is refused while an encounter of that module has a tuning row that still contains that key (message names the encounter).
- `content export` includes `settings.modules` (and therefore `paramSpecs`). **`contentSchemaVersion` stays 1**. Export **manifest v2 is unchanged**.

## Step 3 (same schema v2 — no bump)

Optional top-level `flags` and `triggers` arrays, filled in memory when missing. Optional `Stage.unlockCondition`, `Encounter.onWin` / `onLose`, `RegionHotspot.triggerId`. No migrate. Gameplay life and hearts (playerLife, refillLife, addHeartContainer) are allowed. Still banned: currency, XP, loot, prices, energy timers, pay-to-refill, and anything that refills over real time or for money. Progress is flags earned through play. Still poses only.

- **GameFlag:** `id`, optional `key`, `gameId`, `name`, `type` (`bool` | `int`), `default` (bool or integer matching type), `scope` (`game` | `world`), optional `description`.
- **Condition:** `{ all: Condition[] }` | `{ any: Condition[] }` | `{ not: Condition }` | `{ flag: { flagId, op: eq|ne|gte|lte, value } }` | `{ stageCleared: { stageId } }` | `{ encounterWon: { encounterId } }`. Validated against real ids. `gte`/`lte` only on int flags.
- **Effect:** `setFlag` | `incFlag` | `clearFlag` | `unlockStage` | `startEncounter` | `startDialogue` | `playScene` | `moveToRegion` `{ regionId, anchorId? }` | `returnToWorldMap: true`.
- **Trigger:** `id`, optional `key`, `gameId`, `name`, `kind` (`onHotspot` | `onEnterRegion` | `onStageEnter` | `onEncounterWin` | `onEncounterLose` | `onDialogueEnd`), `sourceRef`, optional `condition`, `once` (bool, default false), `effects[]`, optional `notes`. Missing source is a **warning**.
- **Stage.unlockCondition:** optional, lives beside `unlockAfter`. When both are set, both must pass. Never-pass conditions are warnings.
- **Encounter.onWin[] / onLose[]:** optional effect lists.
- **RegionHotspot.triggerId:** must exist and kind must be `onHotspot`. `hotspot.encounterId` remains shorthand startEncounter.
- Deleting a flag or trigger that is in use is refused (message names the users).
- Flow warnings: flag read but never set, flag set but never read, unlock condition that can never pass, missing trigger source.
- `content apply` / `content export` include `flags`, `triggers`, and the new stage/encounter fields. `@key` aliases work. **`contentSchemaVersion` stays 1**. Export **manifest v2 is unchanged**. Saves overlay unknown fields so extra keys survive an update.

## Step 4 (same schema v2 — no bump)

Optional top-level `npcs` and `dialogues` arrays, filled in memory when missing. No migrate. Gameplay life and hearts (playerLife, refillLife, addHeartContainer) are allowed. Still banned: currency, XP, loot, prices, energy timers, pay-to-refill, and anything that refills over real time or for money. Still poses only.

- **Npc:** `id`, optional `key`, `gameId`, `characterId` (existing Character; `corePosesRequired` may be false), `displayName`, `role`, `placements[]` `{ regionId, anchorId, condition?, interactTriggerId? }`, optional `defaultDialogueId`, optional `notes`.
- **Dialogue:** `id`, optional `key`, `gameId`, `name`, `startNodeId`, `nodes[]`, optional `entryVariants[]` `{ condition, startNodeId }`, optional `notes`.
- **DialogueNode:** local slug `id`, `speaker` (`npc` id, `hero`, or `narrator`), `text`, optional `poseSlot` (speaker character slots), optional `effects[]`, optional `next` **or** `choices[]` (not both).
- **DialogueChoice:** `text`, optional `condition`, optional `effects[]`, `next`.
- Validation: every `next` resolves; unreachable nodes are warnings; at least one end node; speakers and pose slots exist.
- `startDialogue` missing dialogue is an **error**. `onDialogueEnd` source is a dialogue.
- Deleting an NPC or dialogue that is in use is refused (message names the users).
- `content apply` / `content export` include `npcs` and `dialogues`. `@key` aliases work. **`contentSchemaVersion` stays 1**. Export **manifest v2 is unchanged**.

## Story canon (same schema v2 — no bump)

Optional top-level `storyCircles` and `revealTokens` arrays, plus optional `Character.storyProfile`, optional `canonStatus` on profiles / circles / tokens / NPCs / dialogues, and optional `GameSettings.revealTokenLabel`. Filled in memory when missing. No migrate. No currency / XP / loot.

- **CharacterStoryProfile:** summary, bio, motivation, want, need, arc, voiceNotes, relationships[] `{ characterId, relation }`, faction, canonStatus.
- **StoryCircle:** scope `game` | `world` | `stage` + refId, surfaceGoal / hiddenGoal, 8 Harmon steps (You…Change) with optional scene/dialogue/encounter/flag links and nested `advancesCircleId` / `advancesStep`. Stage Step 6 (Take) must link an encounter in that stage (warning while draft, error when approved).
- **RevealToken:** key, title, text, optional media, unlockedBy, order, chapter, auto bool flag `revealed_<key>`. Effect `grantRevealToken`. Per-game display label is data (`revealTokenLabel`).
- Built-in template `adventure-lens` is JSON-shaped data copied by `forge game create --template`.
- `content apply` / `content export` include `characters`, `storyCircles`, `revealTokens`. **`contentSchemaVersion` stays 1**.

## Out of 1a / 1b / 1c / 1d / 2a / 2b / 2c / 2d / Step 3 / Step 4 / Story canon

- A4 portable export package
- `seedDefaultGames` and the Neon Recall Game Definition markdown special case (flagged only)
- ScenesView / StoryboardEditor store-refresh bug (deferred)
- Visual map editor (step 6)

## Player life (same schema v2 — no bump)

Optional `Game.settings.playerLife`: `{ pointsPerHeart` (int > 0, default 20), `startingHearts` (int > 0, default 5), `maxHearts?` (int >= startingHearts), `heartsDisplay`: `'whole'` | `'half'` (default `'half'`), `refillOnEncounterStart` (boolean, default true) `}`. Filled in memory when the object is present; games without `playerLife` load unchanged. No migrate. No schemaVersion bump.

- Max points are **derived**: `(startingHearts + earned containers) * pointsPerHeart`, then scaled by `DifficultyProfile.heroHpMultiplier` (1.5 → 7.5 hearts, 1 → 5, 0.7 → 3.5). Display rounds to half hearts (or whole hearts if `heartsDisplay` is `whole`). Do not store `maxPoints`.
- Progress for extra containers is the automatic int flag `life_heart_containers` (same idea as `revealed_<key>` auto flags).
- **Effects:** `refillLife: true` restores life to the current max. Allowed on `onHotspot`, `onEnterRegion`, `onStageEnter`, `onEncounterWin`, `onDialogueEnd`, dialogue effects, and `Encounter.onWin`. **Error** on `onEncounterLose` and `Encounter.onLose` (no mid-fight refills).
- **Effects:** `addHeartContainer: { count: int>0 }` raises max life by `count * pointsPerHeart`, capped at `maxHearts`.
- **Lints (warnings only):** when `playerLife` is set, damage values that are not a multiple of `pointsPerHeart/2` warn. That covers tuning params named `*Damage` or `damagePerHit`, and attack-table row `damage`. A trigger whose effects include `grantRevealToken` but no `addHeartContainer` warns; silence it with `RevealToken.grantsHeartContainer: false`.
- `Encounter.onLose` / `onEncounterLose` may `startEncounter` the **same** encounter (a self-restart / redo that run) with no loop error.
- Losing at 0 life is a **global runtime rule**. Modules do not need a life-zero win condition.
- `content apply` / `content export` round-trip `settings.playerLife` and the new effects. Optional `gameDefinition` patches in a content bundle are merged by id. **`contentSchemaVersion` stays 1**. Export **manifest v3** includes `settings.playerLife` (Forge field names) plus the export-only stamp `newContainerArrivesFull: true`. Damage that is not a multiple of 10 is an **export error** (authoring lints stay warnings). `--manifest-version 2` omits the v3 collections.
- `forge game settings life set|show|clear --game <id>`.

## Shards and wrist comm (same schema v2 — no bump)

Optional top-level `shards`, `shardSets`, and `noiseProfiles` arrays, plus optional `Game.settings.commBoard`, `Game.settings.playModes`, and `playerLife.continuePolicy`. Filled in memory when missing (`ensureArray`). No migrate. No schemaVersion bump. No game names in app code.

- **GameShard:** `id`, optional `key`, `name`, `color`, `padIndex` (1-based, unique per game), optional `symbolAssetId` / `toneAudioId`, auto `collectedFlagId` / `lockedFlagId` (bool flags `shard_<key>` / `locked_shard_<key>`). No stored `setId`.
- **ShardSet:** `shardIds`, `sequenceLength`, optional `sequence` (1-based pad indexes), `major`, optional `lockInSceneId`, `onLockIn` effects. A shard may belong to more than one set (lint warning, not an error).
- **settings.commBoard:** `startingPadCount` (>= 4), `maxPadCount`, `pads[]`, optional `powers[]`, optional `patternModes`, optional `missFeedbackAudio.static`. `comm_pads` is the auto int flag. `pads[].shardId` is derived at export.
- **GamePower:** `key`, `name`, `chargesPerEncounter` (>= 1), optional `behavior` (`echo_replay` or a game-authored extension), auto flag `power_<key>`.
- **NoiseProfile:** `key`, `stages[]` (`index`, `audioId` of `kind: noise`, optional `loop`), `progressesOn` (`round` | `miss` | `lock` | `encounter`). Referenced from `worlds[].noiseProfileId` and `encounters[].noiseProfileId`.
- **Play modes / continues:** `settings.playModes` (`adventure` default, `classic`). `playerLife.continuePolicy` maps mode → `unlimited` | `gameOver`. Encounters may set `playModeKey` and `continueReset: worldStart`. Worlds and stages may set `entrySceneId`. `worlds[].entrySceneId` is the world intro: played once before the map on first entry when the world has a map (the runtime owns "once"); without a map it is also the world start.
- **Encounter extras:** `lockInEncounterId`, `lockInSetIds`, `pattern`, `phases[]` (phase `moduleId`, optional `padSource: unlockedShards`), `noiseProfileId`, `assetSlots` (slotKey -> id binding; see below).
- **Effects:** `grantShard`, `addPad`, `unlockPower`, `addPowerCharges`. Trigger kind `onShardLockIn`.
- **Theme slots:** optional `ThemeSlot.key` (for example `wrist_comm_hud`, `continue_screen`).
- `content apply` / `content export` round-trip these fields. **`contentSchemaVersion` stays 1**. Export **manifest v3.1** (`schemaMinor: 1`) includes the collections; `--manifest-version 2` omits them.
- CLI: `forge shard`, `forge shard-set`, `forge game settings comm-board`, `forge power`, `forge noise-profile`, `forge game settings play-modes`, encounter `--phases`. See `CLI.md` and `docs/SHARDS_COMM_AUTHORING.md`.

## Encounter asset slots (additive, no migrate)

`Game.settings.modules[].assetSlotSpecs` (optional) is a module's slot template: `{ key, label, bind: visual | audio | character | array, states?, poses?, minCount?, required?, fallback?, audioKind?, icon?, iconSize?, parallax? }`. A module without the field uses the seeded default for its id (the hover test module has one); an explicit empty list means no slots. `Encounter.assetSlots` (optional) maps slot key to an id binding: `{visualAssetId, stateIds?}`, `{audioAssetId}`, `{characterId, poses}` or `[{visualAssetId, iconVisualAssetId?, parallax?}]`. Ids only, images and audio only (no mesh or file-kind field on `VisualAsset`). Empty or missing slots are warnings, never errors. Neither field is part of `contentHash`; `schemaVersion` and the export `schemaMinor` are unchanged. Assets, asset states, audio and characters that a slot binds cannot be deleted. See EXPORT.md "Encounter asset slots" and CLI.md "Encounter asset slots".
