# Export & Manifest System

The Adventure Lens Games asset pipeline exports game-ready assets to Unity and Godot projects with a versioned JSON manifest for engine integration.

## Overview

The export system:
- **Copies only APPROVED poses** (1024x1024 PNG files with alpha channel)
- **Includes clips** (video files and thumbnails)
- **References scene presets** used in the game
- **Works incrementally** - only copies changed files
- **Never deletes** files outside the IndieForge subfolder
- **Validates before export** - warns on incomplete character sets, errors on missing files
- **Provides dry-run mode** - preview changes without copying

## Export Targets

### Unity (Neon Recall)
- **Project Path**: `~/Documents/Agencies/1182/Neon_Recall`
- **Export Subfolder**: `Assets/IndieForge/game-neon-recall/`
- **Unity imports** assets automatically from the Assets folder

### Godot (Ring'Em Up)
- **Project Path**: `/Users/mzupek/Documents/Agencies/1182/RingEmUp`
- **Export Subfolder**: `assets/indie_forge/game-ring-em-up/`
- **Godot resource path**: `res://assets/indie_forge/game-ring-em-up/`

Export targets are configurable per game in the Studio UI or via the CLI.

## Manifest Schema

The export manifest (`manifest.json`) is a versioned JSON file describing all exported assets with relative paths inside the export directory.

**Schema Version**: 1

**Location**: Exported to `<export-dir>/manifest.json`

**JSON Schema**: [`docs/export-manifest-schema.json`](docs/export-manifest-schema.json)

### Manifest Structure

```json
{
  "schemaVersion": 1,
  "exportedAt": "2024-01-01T00:00:00.000Z",
  "game": {
    "id": "game-neon-recall",
    "name": "Neon Recall",
    "engine": "unity"
  },
  "characters": [
    {
      "id": "char-uuid",
      "name": "Hero",
      "role": "protagonist",
      "styleNotes": "Cyberpunk detective style",
      "tags": ["player", "main"],
      "poses": [
        {
          "slot": "ready",
          "file": "poses/char-uuid_ready.png",
          "width": 1024,
          "height": 1024,
          "status": "approved"
        }
      ]
    }
  ],
  "clips": [
    {
      "id": "clip-uuid",
      "moment": "intro",
      "characterId": "char-uuid",
      "durationSec": 1.5,
      "file": "clips/clip-uuid_clip.mp4",
      "thumbnail": "clips/clip-uuid_thumb.png",
      "tags": ["cinematic"]
    }
  ],
  "presets": [
    {
      "id": "preset-uuid",
      "type": "versus",
      "params": {
        "cameraAngle": "low",
        "zoom": 1.2,
        "framingPadding": 40
      },
      "tags": ["battle", "dramatic"]
    }
  ]
}
```

### Manifest Fields

#### `schemaVersion` (integer, required)
Schema version for compatibility checking. Current version: 1.

#### `exportedAt` (string, ISO 8601, required)
Timestamp when this manifest was generated.

#### `game` (object, required)
Game metadata:
- `id`: Game identifier
- `name`: Human-readable game name
- `engine`: "unity" or "godot"

#### `characters` (array, required)
Characters with **approved poses only**. Characters with no approved poses are omitted.

Each character includes:
- `id`: Character identifier
- `name`: Character name
- `role`: Character role (protagonist, antagonist, support, npc)
- `styleNotes`: Optional style notes for the character
- `tags`: Character tags
- `poses`: Array of approved poses (see below)

#### `poses` (array per character)
**Only APPROVED poses** (status = "approved") are exported.

Each pose includes:
- `slot`: Pose slot key. Built-in values remain `ready`, `success`, `hurt`, `win`, `defeat`. Custom game/character slots (for example `ride`) appear as **additional** pose entries with the same fields — no rename or removal of existing keys. Manifest schema stays **v2**.
- `file`: Relative path to pose image (e.g., `poses/char-uuid_ready.png`; a custom slot exports as `poses/char-uuid_<slot>.png`)
- `width`: Image width (always 1024 for approved poses)
- `height`: Image height (always 1024 for approved poses)
- `status`: Always "approved" in exports

#### `clips` (array, required)
All clips for cutscenes and moments.

Each clip includes:
- `id`: Clip identifier
- `moment`: Clip moment (intro, hit, finisher, defeat, story_beat)
- `characterId`: Optional associated character ID
- `durationSec`: Duration in seconds
- `file`: Relative path to video file (e.g., `clips/clip-uuid_clip.mp4`)
- `thumbnail`: Relative path to thumbnail (e.g., `clips/clip-uuid_thumb.png`)
- `tags`: Clip tags

#### `presets` (array, required)
Scene and camera presets referenced by the game.

Each preset includes:
- `id`: Preset identifier
- `type`: Preset type (versus, zoom_punch, shake, flash, freeze)
- `params`: Preset parameters (schema varies by type)
- `tags`: Preset tags

## Export Directory Structure

```
<export-dir>/
├── manifest.json          # Versioned manifest
├── poses/
│   ├── char1_ready.png   # 1024x1024 approved poses
│   ├── char1_success.png
│   ├── char1_hurt.png
│   ├── char1_win.png
│   ├── char1_defeat.png
│   ├── char1_ride.png    # optional: custom slot, additive only
│   └── char2_ready.png
└── clips/
    ├── clip1_clip.mp4    # Video files
    ├── clip1_thumb.png   # Thumbnails
    ├── clip2_clip.mp4
    └── clip2_thumb.png
```

## Validation

The export system validates before copying files:

### Errors (block export)
- Missing pose files on disk
- Missing clip files or thumbnails on disk

### Warnings (allow export)
- Characters with incomplete pose sets (missing approved poses for some slots)
- Characters with no approved poses (character omitted from export)

## Dry Run Mode

Preview what would be exported without copying files:

**UI**: Click "Validate" to see dry-run preview  
**CLI**: `forge export <game-id> --dry-run --json`

Dry-run output shows:
- Files that would be copied (new or modified)
- Files that are already up-to-date (unchanged)
- Total file count and size
- Validation warnings and errors

## Incremental Export

The export system uses file hashing (SHA-256) to detect changes:
- **New files**: Not present in export directory
- **Modified files**: Hash differs from export directory
- **Unchanged files**: Hash matches, skipped

This ensures efficient exports even for large asset sets.

## Safety Guarantees

1. **Never deletes files** - Export only adds or updates files
2. **Confined to IndieForge subfolder** - No changes outside Assets/IndieForge/ (Unity) or assets/indie_forge/ (Godot)
3. **Validation before export** - Checks files exist before copying
4. **Dry-run preview** - See changes before committing

## CLI Usage

### Export with validation
```bash
forge export game-neon-recall --json
```

### Dry run (no files copied)
```bash
forge export game-neon-recall --dry-run --json
```

### Export to custom target
```bash
forge export game-neon-recall --target /path/to/project --json
```

### Print JSON Schema
```bash
forge export schema --json
```

## UI Usage

1. Navigate to **Export** in the Studio sidebar
2. Select a game
3. Review the validation summary
4. View the dry-run preview (files to be copied)
5. Edit the export target path if needed
6. Click **Export** to copy files

## Human-Only Approval

**Important**: The CLI cannot approve poses. Approval is a human-only decision.

- CLI can import poses (default status: "draft")
- Only humans can approve poses via the UI
- Only APPROVED poses are exported

This ensures quality control and prevents automated approval of AI-generated content.

## Engine Integration

### Unity
Place the exported manifest and assets in `Assets/IndieForge/<game-id>/`. Unity will:
- Auto-import PNG files as Texture2D
- Auto-import MP4 files as VideoClip
- Load manifest.json as TextAsset

Parse the manifest in C# to map character IDs to pose textures and clip references.

### Godot
Place the exported manifest and assets in `assets/indie_forge/<game-id>/`. Godot will:
- Auto-import PNG files as Texture
- Auto-import MP4/WEBM as VideoStream
- Load manifest.json via JSON.parse()

Use the manifest to map character IDs to pose textures and clip resources.

## Versioning

The `schemaVersion` field is the manifest **major** version (separate from studio.json schema v2):

- **Version 1**: Initial characters / clips / presets
- **Version 2**: Adds optional `storyboards`
- **Version 3** (default): World content, `settings.playerLife`, triggers, hashes (see below). `--manifest-version 2` still emits v2.
- Engines should refuse an unknown major and warn on a newer `schemaMinor`.

## Example Workflow

1. **Create & approve poses** for characters in the Studio UI
2. **Import clips** via CLI or UI
3. **Create presets** for camera effects
4. **Validate export** to check readiness
5. **Dry-run** to preview changes
6. **Export** to copy files to game project
7. **Engine auto-imports** assets
8. **Parse manifest** in engine to load assets by ID

## Files

- **Schema**: `docs/export-manifest-schema.json`
- **Types**: `src/shared/types/exportManifest.ts`
- **Service**: `src/core/storage/exportService.ts`
- **CLI**: `src/cli/commands/export.ts`
- **UI**: `src/renderer/components/ExportView.tsx`

---

## Schema Version 2: Storyboards (Phase 4.5)

**Schema v2** adds storyboard support while maintaining backward compatibility with v1 fields.

### New in v2

#### Storyboards Array

Shot backgrounds export `backgroundVisualAssetId` / `backgroundAssetStateId` when the still comes from the Library, plus resolved `backgroundFile` (package-relative full-resolution image, not a thumbnail and not an orphan external path). Library stills use `library/visuals/<assetId>.<ext>` (or `library/visuals/<assetId>_<stateId>.<ext>`). Legacy direct-imported copies and other loose stills (including layer `imagePath`) are packaged under `library/backgrounds/`. `backgroundImage` remains as the studio-side field. A referenced shot file that is missing or not packaged is an export error.

The manifest now includes an optional `storyboards` array containing complete shot sequences with:

- **Shot metadata**: Name, duration, aspect ratio, engineer notes
- **Layers**: Characters with poses, clips, or images, each with:
  - Z-order, position (x, y), scale, rotation, flipX, opacity
  - Resolved asset paths (pose files, clip files)
- **Camera track**: Keyframes with target (layer ID or point), zoom, framing rect
- **Effects track**: Effect markers with timing, preset references or inline definitions, optional clip moment bindings
- **Clip track** (optional): timed clip blocks with start, duration, source in/out, role, and resolved `clipFile`. This is authoring/export **data** in IndieForge. Engine importers are not updated here; do not assume Unity/Godot playback parity.
- **Audio track** (optional): see **Shot `audioTrack`** below. Mapped from the studio shot `audioTrack` so runtime cues can be built from `manifest.json` `storyboards[]`.
- **Callouts** (optional): untimed, tap-to-advance comic dialog/narration callouts (speech bubble, caption box, thought bubble) in read order; see **Shot callouts** below.

**Example storyboard entry:**

```json
{
  "schemaVersion": 2,
  "storyboards": [
    {
      "id": "sb-gate-drone-battle",
      "name": "Gate Drone Battle",
      "description": "Opening cutscene",
      "shots": [
        {
          "id": "shot-1",
          "name": "Drone appears",
          "durationSec": 3.0,
          "aspectRatio": { "width": 16, "height": 9 },
          "layers": [
            {
              "id": "layer-bg",
              "zOrder": 1,
              "imagePath": "backgrounds/city-gate.png",
              "x": 0.5,
              "y": 0.5,
              "scale": 1.0,
              "rotation": 0,
              "flipX": false,
              "opacity": 1.0
            },
            {
              "id": "layer-drone",
              "zOrder": 10,
              "clipId": "clip-drone-intro",
              "clipFile": "clips/drone_intro.mp4",
              "x": 0.7,
              "y": 0.3,
              "scale": 0.8,
              "rotation": 0,
              "flipX": false,
              "opacity": 1.0
            }
          ],
          "cameraTrack": [
            {
              "t": 0.0,
              "target": { "x": 0.5, "y": 0.5 },
              "zoom": 1.0
            },
            {
              "t": 2.0,
              "target": "layer-drone",
              "zoom": 1.5,
              "framingRect": { "x": 0.6, "y": 0.2, "width": 0.4, "height": 0.6 }
            }
          ],
          "effectsTrack": [
            {
              "t": 2.8,
              "presetId": "preset-shake-01",
              "moment": "hit"
            }
          ],
          "clipTrack": [
            {
              "id": "cblock-1",
              "clipId": "clip-drone-intro",
              "clipFile": "clips/drone_intro.mp4",
              "role": "layer",
              "layerId": "layer-drone",
              "t": 0.5,
              "durationSec": 1.2,
              "sourceInSec": 0.0,
              "sourceOutSec": 1.2
            }
          ],
          "notes": "Drone enters from top right, camera follows and zooms. Shake effect on impact."
        }
      ]
    }
  ]
}
```

### Layer Types

Layers can contain:
1. **Character pose**: `characterId` + `poseId` + resolved `poseFile` path
2. **Clip**: `clipId` + resolved `clipFile` path
3. **Image**: `imagePath` (absolute or relative)

### Camera Animation

Camera keyframes define:
- **Target**: Layer ID (string) or explicit point `{x, y}`
- **Zoom**: Multiplier (1.0 = normal, 2.0 = 2x zoom)
- **Framing rect** (optional): Viewport window in normalized coords

Engine interpolates between keyframes for smooth camera motion.

### Effect Markers

Effects can:
- Reference a preset by `presetId`
- Define inline with `inlineType` + `inlineParams`
- Bind to clip moments (`intro`, `hit`, `finisher`, `defeat`, `story_beat`)

### Contact Sheets & Thumbnails

Storyboards may include:
- **Contact sheet**: PNG showing all shots in grid layout (for engineer review)
- **Shot thumbnails**: Individual PNG previews per shot

### Shot `audioTrack`

`storyboards[].shots[].audioTrack` is omitted when the shot has no audio blocks. Otherwise it is an array of blocks mapped from the studio `ShotAudioBlock` (`audioId`, times in seconds) to export fields:

| Export field | Studio source | Notes |
| --- | --- | --- |
| `id` | `id` | Block identity. |
| `audioAssetId` | `audioId` | Must be an exported `audioAssets[].id`. A missing or out-of-game id is an export error. |
| `audioFile` | resolved `audioAssets[].file` | Package-relative path when the asset was packaged. |
| `role` | `role` | Authored as-is. Studio roles are currently `music` or `sfx` (stings are authored as `sfx`). |
| `startMs` | `t` | Shot start time, milliseconds (`Math.round(t * 1000)`). |
| `durationMs` | `durationSec` | Audible duration on the shot, milliseconds. |
| `volume` | `volume` | Linear gain 0–1. |
| `loop` | `loop` | |
| `sourceInMs` / `sourceOutMs` | `sourceInSec` / `sourceOutSec` | Source trim, milliseconds (in inclusive, out exclusive). |
| `fadeInMs` / `fadeOutMs` | `fadeInSec` / `fadeOutSec` | |

Example block:

```json
{
  "id": "0dab63bc-30a1-4ce3-8fe3-1125a84f81c4",
  "audioAssetId": "016ecc69-8339-4b8d-a7c6-a2e602b32166",
  "audioFile": "library/audio/016ecc69-8339-4b8d-a7c6-a2e602b32166.wav",
  "role": "sfx",
  "startMs": 740,
  "durationMs": 698,
  "volume": 1,
  "loop": false,
  "sourceInMs": 0,
  "sourceOutMs": 698,
  "fadeInMs": 0,
  "fadeOutMs": 0
}
```

`contentHash` does **not** include a `storyboards` or `shotAudio` JSON block. The hashed JSON blocks remain the ten documented collections (`shards`, `shardSets`, `settings.commBoard`, `powers`, `noiseProfiles`, `themeSlots`, `playModes`, `encounterPhases`, `attackKinds`, `entryScenes`). Storyboard cue placement is not part of that digest; the audio files themselves are already hashed via `audioAssets[].file`. Adding a new block would be inconsistent with that list, so none was added.

### Shot callouts

`storyboards[].shots[].callouts` is omitted when the shot has no callouts (the same rule as `audioTrack`). Otherwise it is an array of comic-style callouts mapped from the studio `ShotCallout`. Callouts are **untimed and tap-to-advance**: there is no start, duration or advance field. **The array order is the read order**, and every callout carries a 0-based `order` that always equals its index in the array. Keys inside each callout are emitted in **canonical (sorted) order**, and unset optional keys are omitted, so the objects are already in `canonicalJson` form. `schemaMinor` stays `1`: the field is additive and older importers ignore it.

A runtime shows one callout at a time starting at `order` 0 and advances to the next on each tap. Callouts are distinct from P2 text layers: they carry a speaker, a tail and an optional dialogue line link.

| Export field | Studio source | Notes |
| --- | --- | --- |
| `anchor` | `anchor` `{ x, y }` | Box center in normalized stage space `[0,1]`, x right, y down (same space as layer `x`/`y`). |
| `dialogueId` | `dialogueId` | Optional. A `dialogues[].id` in the same game (CLI `--dialogue` may take a key; the studio stores the id). |
| `fontRef` | `fontRef` | Optional. Font id, Game Definition theme slot id, or `default` (same rules as text layers). |
| `id` | `id` | Callout identity. |
| `kind` | `kind` | `bubble` (speech balloon with tail), `caption` (narration box, no tail) or `thought` (cloud with dotted tail). |
| `lineId` | `lineId` | Optional. `dialogues[].nodes[].id` inside `dialogueId`. Never emitted without `dialogueId`. |
| `order` | array position | 0-based read order; always equals the index in `callouts[]`. |
| `paletteRef` | `paletteRef` | Optional. Palette id, Game Definition theme slot id, or `default`. |
| `speakerCharacterId` | `speakerCharacterId` | Optional. A `characters[].id` in the same game. |
| `styleKey` | `styleKey` | Optional free-form runtime style key (for example `shout`, `whisper`). Forge does not interpret it. |
| `tailLayerId` | resolved | Optional. The shot layer the tail points at: `tailTargetId` itself when it is a layer, or the top-most (highest `zOrder`) layer of that character. |
| `tailTargetId` | `tailTargetId` | Optional. The authored target: a layer id on this shot or a character id with a layer on this shot. |
| `tailTargetKind` | resolved | `layer` or `character`. The three tail fields are emitted together, and never for `caption`. |
| `text` | `text` | Display text: the authored text, else the linked dialogue line's text. |

An earlier build exported `startMs` and `durationMs`. They no longer exist. Studio data that still carries timing fields is loaded safely: the fields are ignored and not exported.

Export lint (`callout:` checks, using the same error/warning rules as `forge shot callout`):

- **Errors** (block export): unknown `kind`; anchor outside `[0,1]`; a speaker that is not a character in the game; a tail target that is not a layer on the shot and not a character with a layer on the shot; a dialogue not in the game; `lineId` without `dialogueId`, or one that is not a node of that dialogue; empty text with no linked line text; an unresolved `fontRef`/`paletteRef`.
- **Warnings**: a tail on a `caption` (ignored and not exported); a speaker that differs from the linked dialogue line's speaker.

Example (two callouts, neutral fixture text; the second is a bubble linked to a dialogue line with its tail on a character's layer):

```json
[
  {
    "anchor": { "x": 0.5, "y": 0.08 },
    "id": "callout-caption",
    "kind": "caption",
    "order": 0,
    "styleKey": "narration",
    "text": "Narration box."
  },
  {
    "anchor": { "x": 0.62, "y": 0.18 },
    "dialogueId": "dlg-intro",
    "id": "callout-bubble",
    "kind": "bubble",
    "lineId": "greet",
    "order": 1,
    "speakerCharacterId": "char-guide",
    "styleKey": "shout",
    "tailLayerId": "layer-guide-top",
    "tailTargetId": "char-guide",
    "tailTargetKind": "character",
    "text": "Stay close."
  }
]
```

What a runtime needs to render them: show `callouts[0]`, draw its box at `anchor` (stage-normalized) shaped by `kind`, take font and color from `fontRef`/`paletteRef` (or the runtime's own style for `styleKey`), aim the tail at the current screen position of `tailLayerId`, and on each tap replace it with the callout whose `order` is one higher; after the last, the sequence ends.

`contentHash` does **not** include callouts: there is no `storyboards` or `callouts` JSON block, and callouts reference no files. Adding, editing or reordering callouts changes `manifest.json` but not `contentHash`.

### Engine Integration (v2)

#### Unity
```csharp
[System.Serializable]
public class StoryboardManifest {
    public int schemaVersion;
    public StoryboardData[] storyboards;
}

[System.Serializable]
public class StoryboardData {
    public string id;
    public string name;
    public ShotData[] shots;
}

[System.Serializable]
public class ShotData {
    public string id;
    public string name;
    public float durationSec;
    public LayerData[] layers;
    public CameraKeyframe[] cameraTrack;
    public EffectMarker[] effectsTrack;
    public string notes;
}

// Load manifest
var json = Resources.Load<TextAsset>("IndieForge/game-id/manifest").text;
var manifest = JsonUtility.FromJson<StoryboardManifest>(json);

foreach (var storyboard in manifest.storyboards) {
    // Process shots, layers, camera, effects
}
```

#### Godot
```gdscript
# Load manifest
var file = FileAccess.open("res://assets/indie_forge/game-id/manifest.json", FileAccess.READ)
var manifest = JSON.parse_string(file.get_as_text())

for storyboard in manifest.storyboards:
    for shot in storyboard.shots:
        # Process layers
        for layer in shot.layers:
            if layer.has("poseFile"):
                var texture = load("res://assets/indie_forge/game-id/" + layer.poseFile)
            elif layer.has("clipFile"):
                var video = load("res://assets/indie_forge/game-id/" + layer.clipFile)
        
        # Process camera animation
        for keyframe in shot.cameraTrack:
            # Interpolate camera position/zoom
            pass
        
        # Process effects
        for effect in shot.effectsTrack:
            # Trigger effect at effect.t seconds
            pass
```

## v1 → v2 Migration

v2 is backward compatible:
- All v1 fields remain unchanged
- `storyboards` is optional (absent in v1 exports)
- Engines can check `schemaVersion` and handle accordingly

**Fallback:**
```javascript
if (manifest.schemaVersion === 1 || !manifest.storyboards) {
    // Use legacy v1 workflow
} else {
    // Use v2 storyboard workflow
}
```

## Storyboard Workflow

1. **Create storyboard** for a scene
2. **Add shots** with durations and aspect ratios
3. **Add layers** to shots (characters, poses, clips, images)
4. **Position & transform** layers (CLI or UI)
5. **Add camera keyframes** for focus and framing
6. **Add effect markers** tied to presets or inline
7. **Export** to generate manifest v2 with storyboards
8. **Engine imports** shots as timeline sequences

## Files (v2)

- **Schema v2**: `docs/export-manifest-schema-v2.json`
- **Types**: `src/shared/types/exportManifest.ts`
- **Service**: `src/core/storage/exportService.ts` (updated)
- **CLI**: `src/cli/commands/storyboard.ts`, `CLI.md`
- **UI**: `src/renderer/components/StoryboardEditor.tsx`


---

## Schema Version 3: World content, player life, and hashes

**Schema v3** is the default `forge export` output. It keeps every v2 field (`characters`, `clips`, `presets`, optional `storyboards`) and adds the studio records Forge already models. It does **not** invent studio fields or rename them to match a Unity-side plan. Comic pages are not in this release.

### Header

| Field | Notes |
| --- | --- |
| `schemaVersion` | `3` |
| `schemaMinor` | `1` (additive). This Forge version always stamps `1` on a v3 manifest. Readers should warn on a newer minor and ignore unknown optional fields. Unknown major is an error. `schemaMinor` is not a required import check. Omitted from `--manifest-version 2`. |
| `exportedAt` | UTC ISO 8601 (`…Z`) |
| `forgeVersion` | Git sha of the Forge checkout, or `0.1.0` if git is unavailable |
| `contentHash` | See **contentHash (v3.1)** below. |
| `game.id`, `game.name`, `game.engine` | Unchanged from v2 |
| `game.key` | Included when the game has a key |
| `game.startWorldId` | **Export-only**, derived from the first world by `order` (then name). Omitted when the game has no worlds. |


### contentHash (v3.1)

`contentHash` is:

```
sha256: + hex(SHA-256 of the canonical line list, UTF-8)
```

The canonical line list is the hashed-file lines and the JSON-block lines, **merged into one list**, sorted by the first field with `String.prototype.localeCompare`, then joined with `\n`. `manifest.json` is excluded (avoids a circular digest).

**Hashed files** are exactly the package-relative paths listed on these manifest arrays (duplicates kept once, in first-seen order when collecting, then the line list is localeCompare-sorted):

- `characters[].poses[].file`
- `clips[].file` and `clips[].thumbnail`
- `visualAssets[].image` and `visualAssets[].states[].file`
- `audioAssets[].file`
- `fonts[].file`

Every hashed file must appear in one of those lists. Shot-referenced stills that are not studio visual assets (legacy `library/backgrounds/…` copies and loose layer images) are added to `visualAssets` at export time so they are listed and hashed. Their `id` is a deterministic UUID v5 of `export-still:<rel>` in namespace `e2f0c91a-7b3d-51a4-9c6e-4b0f1a2d3c4e`, `category` is `background`, and `image` keeps the packaged `library/backgrounds/…` path. Generated storyboard contact sheets and shot-preview PNGs under `storyboards/` are derived output: they are written into the export folder but are **not** hashed, unless a list entry already points at them (they currently do not).

A packaged-file line is:

```
<rel> <sha256>
```

where `<rel>` is the package-relative path (forward slashes) and `<sha256>` is the lowercase hex SHA-256 of the file bytes.

A JSON-block line is:

```
block:<name> <sha256>
```

where `<sha256>` is the lowercase hex SHA-256 of the **canonical JSON** of that block, encoded as UTF-8.

**Canonical JSON**

- Object keys are sorted recursively. Canonical key order follows JS object key enumeration (`JSON.stringify` of a plain object): integer-like keys (for example `"9"` and `"10"`) come first in ascending numeric order, then the remaining keys sorted with `localeCompare`. Implementations in other languages must match this.
- Array order is preserved.
- No whitespace (`JSON.stringify` of the key-sorted value).
- Numbers use JavaScript / `JSON.stringify` formatting (`1.0` becomes `1`).
- `undefined` object values are omitted; `null` is kept.

**Blocks and the manifest paths they cover**

If a path is absent (`undefined` or `null` in the emitted manifest), that block line is **omitted**. An empty array or empty object still emits a line.

| `block:<name>` | Covered path / shape |
| --- | --- |
| `shards` | `shards` (the exported array). |
| `shardSets` | `shardSets`. |
| `settings.commBoard` | `settings.commBoard` (the full object, including `powers` and `pads`). |
| `powers` | `settings.commBoard.powers`. |
| `noiseProfiles` | `noiseProfiles`. |
| `themeSlots` | `themeSlots`. A 3.1 manifest always emits this collection (possibly `[]`). |
| `playModes` | `settings.playModes`. |
| `encounterPhases` | An object map of `encounters[i].id` → `encounters[i].phases`, only for encounters that have a `phases` field. Canonical JSON sorts the encounter-id keys. |
| `attackKinds` | An object map of `settings.modules[i].id` → `settings.modules[i].attackKinds`, only for modules that have an `attackKinds` field. Canonical JSON sorts the module-id keys. |
| `entryScenes` | `{ "worlds": { "<worldId>": "<entrySceneId>" }, "stages": { "<stageId>": "<entrySceneId>" } }`, including only worlds and stages that have an `entrySceneId`. `worlds[].entrySceneId` is the **world intro**: the runtime plays that scene (its `storyboardId`) **once before the map, the first time the player enters the world**; when the world has no map it is also the world start scene. "Once" is a runtime save concern (there is no exported flag). `stages[].entrySceneId` is the scene loaded when that stage is entered (and is stamped on `map.nodes[].sceneId`). Derived `nodes[].sceneId` is not included; it follows `stages[].entrySceneId`. |

`encounters[].assetSlots` and `settings.modules[].assetSlotSpecs` (see **Encounter asset slots**) are **not** hashed: there is no block for them, and they reference files only by id.

Changing a covered collection, or adding or removing a listed hashed file, must change `contentHash`. Files that are copied into the package but are not on the lists above (generated contact sheets and shot previews) must not change `contentHash`.

### `settings` and player life

`settings` is `Game.settings` in Forge shape. When the game has opted in, `settings.playerLife` is:

```json
{
  "pointsPerHeart": 20,
  "startingHearts": 5,
  "maxHearts": 10,
  "heartsDisplay": "half",
  "refillOnEncounterStart": true,
  "newContainerArrivesFull": true
}
```

`maxHearts` is omitted when unset in the studio. There is no top-level `playerLife` block and no `startHearts` / `halfHearts` aliases in the file. `newContainerArrivesFull` is an **export-only** rule stamp (not a studio field): `addHeartContainer` fills the new container.

### Collections (Forge shapes)

`difficultyProfiles` (includes `heroHpMultiplier` and optional `missDamage`), `worlds` (optional `entrySceneId`, `noiseProfileId`; when a `map` is present, each `nodes[]` also gets a derived `sceneId` from the stage's `entrySceneId`), `stages` (optional `entrySceneId`), `regions`, `encounters` (optional `lockInEncounterId`, `lockInSetIds`, `pattern`, `phases`, `playModeKey`, `continueReset`, `noiseProfileId`, `assetSlots`, and stamped miss fields), `enemies`, `attackTables`, `npcs`, `dialogues`, `flags` (`type`, `default`, `scope`: `game` or `world`), `triggers`, `revealTokens`, `tuningProfiles` (from the game definition), `scenes` (`id`, `key`, `name`, `storyboardId`), `shards`, `shardSets`, `noiseProfiles`, `themeSlots` (always emitted, possibly `[]`), plus `visualAssets`, `audioAssets`, and `fonts` with package-relative `image`/`file` paths and `sha256` when the source file can be read. `visualAssets` also includes export-only rows for shot-referenced stills that are not studio visual assets (see **contentHash (v3.1)**).

`settings.playModes` and `settings.commBoard` (including `powers` and derived `pads[].shardId`) are stamped when authored. `settings.modules` may include stamped `attackKinds` (on `memory_pad`: `damage`, `extendPattern`, `patternSwap`, `glitchObscure`). Every exported flag ref (`shards[].collectedFlagId` / `lockedFlagId`, `settings.commBoard.powers[].flagId` and `unlocksOn.flagId`, conditions, effects, reveal-token `flagId`, and any other `flagId`) is the matching `flags[].id`. `@key` and bare-key aliases are resolved at export time and are not rewritten in the studio. An export that still contains a ref starting with `@`, or a flag ref that does not resolve to a flag id, is an error.

Triggers keep the keyed effect shape, for example `{ "addHeartContainer": { "count": 1 } }`. Known effect keys: `setFlag`, `incFlag`, `clearFlag`, `unlockStage`, `startEncounter`, `startDialogue`, `playScene`, `moveToRegion`, `returnToWorldMap`, `grantRevealToken`, `grantShard`, `refillLife`, `addHeartContainer`, `addPad`, `unlockPower`, `addPowerCharges`.

Empty `shards` / `shardSets` / `noiseProfiles` are omitted. See **contentHash (v3.1)** for how those collections are hashed. Scratch importer fixtures: `docs/samples/export-manifest-v3.1/` (complete 3.1 pack) and the historical `export-manifest-v3.1-phase-a|b|c` snapshots. Authoring walkthrough: `docs/SHARDS_COMM_AUTHORING.md` and `CLI.md`.

**Reveal tokens** are exported as they exist in the studio today (`title`, `text`, `flagId`, `grantsHeartContainer`, media refs, `unlockedBy`, etc.). v3 also stamps `revealTokenRules: { "held": "savedCountPerType", "spenders": [] }`: each token type is a saved count. Spenders are not authored in the studio yet and will be added later (for example a safe-tile grid module).

### Encounter asset slots

Additive in 3.1 (`schemaMinor` stays `1`). Two places carry them, both **excluded from `contentHash`** (no new block, no new hashed file list; the files behind the ids are already hashed through `visualAssets`, `audioAssets` and `characters[].poses`):

- `settings.modules[].assetSlotSpecs`: the module's slot template (what slots exist, what each expects). Exported for every module that has one; the hover test module (`id` `hover_test`) always has one because Forge seeds it. Modules without a template omit the field.
- `encounters[].assetSlots`: an object map `slotKey -> binding`. Keys are sorted; empty slots are omitted; the whole field is omitted when nothing is bound. Bindings use **ids only, never paths**: resolve them against `visualAssets[]`, `audioAssets[]`, `characters[]` and `visualAssets[].states[]`. Everything is 2D (images and audio), there is no mesh or model field.

Spec (`assetSlotSpecs[]`):

| Field | Type | Meaning |
| --- | --- | --- |
| `key` | string | Slot key (`[a-z][A-Za-z0-9_]*`), unique in the module; the key used in `assetSlots`. |
| `label` | string | Display label. |
| `bind` | `visual` \| `audio` \| `character` \| `array` | Binding shape (below). |
| `states` | string[]? | `visual`: state names the runtime expects (match `visualAssets[].states[].name`). |
| `poses` | string[]? | `character`: role names the runtime expects in `poses`. |
| `minCount` | integer? | `array`: items expected; fewer is a warning. |
| `required` | boolean? | `false` = optional (empty never warns). Default true. |
| `fallback` | string? | `shards` (array: use `shards[].symbolAssetId`) or `themeSlot:<key>` (visual: use that `themeSlots[]` entry). The runtime applies it when the slot is empty. |
| `audioKind` | `music` \| `sfx`? | `audio`: expected `audioAssets[].kind`. |
| `icon` / `iconSize` | boolean? / integer? | `array`: items may carry `iconVisualAssetId`; expected square size, default 256. |
| `parallax` | boolean? | `array`: items carry `parallax`; the index is the back-to-front draw order. |

Binding (`assetSlots[key]`) by `bind`:

| `bind` | Shape |
| --- | --- |
| `visual` | `{ "visualAssetId": id, "stateIds"?: [state ids] }` |
| `audio` | `{ "audioAssetId": id }` |
| `character` | `{ "characterId": id, "poses": { "<role>": "<pose slot key>" } }`. Roles come from the spec; the value is the character's pose slot key (`characters[].poses[].slot`), so the art is found through the character. |
| `array` | `[ { "visualAssetId": id, "iconVisualAssetId"?: id, "parallax"?: 0..1 } ]`. **Array order is meaningful.** For a `parallax` spec it is the draw order, back to front. |

Fallbacks (the encounter may leave these empty): `shardSymbols` falls back to `shards[].symbolAssetId`, in lock-in set order when the encounter has `lockInSetIds`, otherwise by `padIndex`; `commFrame` falls back to the theme slot `wrist_comm_hud` and `heartsHud` to `hearts_hud`. The pad face can be overridden per encounter with `padFace` (states `normal`, `lit`, `correct`); per-pad links are not part of this version.

Validation (`slots:` checks): an unknown slot key, a reference to an asset, audio, character or state that is missing, belongs to another game, or is not owned by the bound asset, a wrong binding shape, a bad `parallax`, or an unknown pose slot are **errors**. **Warnings** (never block export): empty slots (one summary warning per encounter that lists them, skipping optional slots and slots a fallback covers), audio of the wrong `audioKind`, a bound visual missing a state the spec expects, a role with no pose slot or no art for the pose, an icon that is not 256x256, and an array shorter than `minCount`.

Example: `docs/samples/hover-asset-slots/encounter-and-template.json` (the full seeded template plus one encounter's `assetSlots`, generated by `src/core/storage/exportAssetSlots.test.ts`). Excerpt:

```json
{
  "settings": { "modules": [ { "id": "hover_test", "assetSlotSpecs": [
    { "key": "road", "label": "Road", "bind": "visual" },
    { "key": "backdrop", "label": "Backdrop layers (back to front)", "bind": "array", "parallax": true },
    { "key": "rider", "label": "Rider", "bind": "character", "poses": ["ride", "leanLeft", "leanRight", "jump", "duck"] },
    { "key": "shardSymbols", "label": "Shard symbols", "bind": "array", "icon": true, "iconSize": 256, "minCount": 5, "fallback": "shards" },
    { "key": "heartsHud", "label": "Hearts HUD", "bind": "visual", "states": ["full", "half", "empty"], "fallback": "themeSlot:hearts_hud" },
    { "key": "jump", "label": "SFX jump", "bind": "audio", "audioKind": "sfx" }
  ] } ] },
  "encounters": [ { "id": "enc-hover", "moduleId": "hover_test", "assetSlots": {
    "backdrop": [ { "parallax": 0.2, "visualAssetId": "va-back1" }, { "parallax": 0.8, "visualAssetId": "va-back2" } ],
    "buttonJump": { "stateIds": ["st-normal", "st-pressed"], "visualAssetId": "va-btn" },
    "jump": { "audioAssetId": "aud-jump" },
    "rider": { "characterId": "char-rider", "poses": { "jump": "jump", "ride": "ride" } },
    "road": { "visualAssetId": "va-road" },
    "shardSymbols": [ { "iconVisualAssetId": "va-icon256", "visualAssetId": "va-back1" } ]
  } } ]
}
```

### Validation stamp

Export runs validation first and writes `validation: { ok, at, errors, warnings, checks[] }`. Missing required refs are errors and block the export. Damage values (attack-table `damage`, tuning/module params named `*Damage` or `damagePerHit`) that are not an integer, are negative, or are **not a multiple of 10** are **errors** and block the export. Effect-order (screen-takeover effects `startEncounter`, `moveToRegion`, `returnToWorldMap` must be last in their list) and unknown-effect issues are **warnings**, unless an effect object has no known key (error). Studio-side player-life lints remain warnings when authoring; the stricter multiple-of-10 rule is an export check. Unity should re-check the package and not trust this stamp alone.

### Package layout

```
<target>/
  manifest.json
  poses/<characterId>_<slot>.png
  clips/…
  library/visuals/<assetId>.<ext>
  library/audio/<audioId>.<ext>
  library/fonts/<fontId>.<ext>
  library/backgrounds/…
```

Every file a storyboard shot references (background stills, clips, layer images/poses, audio) is packaged, and `backgroundFile` / `imagePath` / `clipFile` / `poseFile` / `audioFile` point at those package-relative paths — not studio `assets/` or `backgrounds/` paths. Shot audio also appears on `storyboards[].shots[].audioTrack` (see **Shot `audioTrack`**). Loose shot stills also appear in `visualAssets` so they are part of `contentHash`. Export may also write derived `storyboards/<id>-contact-sheet.png` and `storyboards/<id>/shot-N.png` previews; those files are not listed on a hashed manifest array and are not part of `contentHash`. `library/` is used so a Unity project's existing `assets/` and `audio/` folders are not overwritten. `--target` is the export directory itself (no extra `Assets/IndieForge/…` suffix). Without `--target`, Unity games still resolve to `<exportTarget>/Assets/IndieForge/<gameId>` as in v2. Dry-run and `--target` do not write `studio.json`. Forge does not write a `storyboard.json` sidecar; runtime shot lists live in `manifest.json` `storyboards[]`.

### v2 compatibility

`forge export <game-id> --manifest-version 2` emits the previous manifest (`schemaVersion` 2, storyboards, no v3 collections). `forge export schema --manifest-version 2` prints `docs/export-manifest-schema-v2.json`.

### Aliases the Unity plan used

| Unity plan name | Forge v3 field |
| --- | --- |
| `startHearts` | `settings.playerLife.startingHearts` |
| `halfHearts` (boolean) | `settings.playerLife.heartsDisplay` (`"half"` or `"whole"`) |
| top-level `playerLife` | `settings.playerLife` |
| `{ "do": "addHeartContainer", "count": 1 }` | `{ "addHeartContainer": { "count": 1 } }` |
| trigger `on` | `kind` |
| condition `neq` | `ne` |
| flag scope save or session | not modeled; studio `scope` is `game` or `world` |

### Files (v3)

- **Schema v3**: `docs/export-manifest-schema-v3.json`
- **Types**: `src/shared/types/exportManifest.ts`
- **Service**: `src/core/storage/exportService.ts`, `src/core/storage/exportV3.ts`
- **CLI**: `src/cli/commands/export.ts`, `CLI.md`
- **Tests**: `scripts/test-shards-comm-mac.sh`, `src/core/storage/exportV3.test.ts`, `src/core/storage/exportManifestV31.fixture.test.ts`, `src/core/storage/exportPackaging.test.ts`
- **Hash check**: `scripts/recompute-export-content-hash.mjs <export-dir>` recomputes `contentHash` from the listed manifest arrays and block lines
- **Fixtures**: `docs/samples/export-manifest-v3.1/`
- **Authoring**: `docs/SHARDS_COMM_AUTHORING.md`, `CLI.md`
