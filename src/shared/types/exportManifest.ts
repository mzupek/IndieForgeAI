/**
 * Export manifest schema for Adventure Lens Games
 * Version 3.0 - world content, playerLife, triggers, and package hashes
 * Version 2.0 - storyboard support
 *
 * Field names follow Forge studio types (source of truth). The Unity importer
 * should read those names. See EXPORT.md for aliases the Unity plan used
 * (e.g. startHearts → startingHearts, halfHearts → heartsDisplay).
 */

/** Current export default. Studio schemaVersion is a different number (still 2). */
export const EXPORT_MANIFEST_SCHEMA_VERSION = 3
/** Additive v3 minor. Newer minor is a warning for readers; unknown major is an error. */
export const EXPORT_MANIFEST_SCHEMA_MINOR = 1
/** Prior manifest major, still emitted when `--manifest-version 2` is passed. */
export const EXPORT_MANIFEST_SCHEMA_VERSION_V2 = 2

export interface ExportManifestPose {
  /** Pose slot key: built-in ready/success/hurt/win/defeat, plus any game/character custom slots. */
  slot: string
  /** Relative path to pose image file in export directory */
  file: string
  /** Image dimensions (must be 1024x1024 for approved poses) */
  width: number
  height: number
  /** Pose status (only 'approved' poses are exported) */
  status: 'approved'
  /** sha256 of the pose file, when the source could be read (v3). */
  sha256?: string
}

export interface ExportManifestCharacter {
  id: string
  name: string
  role: string
  /** Style notes for the character */
  styleNotes?: string
  /** Character tags */
  tags: string[]
  /** Approved poses for this character */
  poses: ExportManifestPose[]
}

export interface ExportManifestClip {
  id: string
  /** Clip moment type */
  moment: 'intro' | 'hit' | 'finisher' | 'defeat' | 'story_beat'
  /** Associated character ID (if any) */
  characterId?: string
  /** Duration in seconds */
  durationSec: number
  /** Relative path to video file in export directory */
  file: string
  /** Relative path to thumbnail image in export directory */
  thumbnail: string
  /** Clip tags */
  tags: string[]
}

export interface ExportManifestPreset {
  id: string
  /** Preset type */
  type: 'versus' | 'zoom_punch' | 'shake' | 'flash' | 'freeze'
  /** Preset parameters (schema varies by type) */
  params: Record<string, unknown>
  /** Preset tags */
  tags: string[]
}

export interface ExportManifestLayer {
  id: string
  zOrder: number
  characterId?: string
  poseId?: string
  poseFile?: string
  clipId?: string
  clipFile?: string
  imagePath?: string
  x: number
  y: number
  scale: number
  rotation: number
  flipX: boolean
  opacity: number
  visible?: boolean
  visibleFromSec?: number
  visibleToSec?: number
}

export interface ExportManifestBackgroundKey {
  id: string
  t: number
  backgroundVisualAssetId?: string
  backgroundAssetStateId?: string | null
  backgroundImage?: string
  backgroundFile?: string
}

export interface ExportManifestCameraKeyframe {
  t: number
  target: string | { x: number; y: number }
  zoom: number
  framingRect?: { x: number; y: number; width: number; height: number }
}

export interface ExportManifestEffectMarker {
  t: number
  moment?: 'intro' | 'hit' | 'finisher' | 'defeat' | 'story_beat'
  presetId?: string
  inlineType?: 'versus' | 'zoom_punch' | 'shake' | 'flash' | 'freeze'
  inlineParams?: Record<string, unknown>
}

/** Studio roles are currently `music` | `sfx`. Emitted as authored. */
export type ExportManifestAudioBlockRole = 'music' | 'sfx' | 'sting' | 'voice'

/**
 * One shot audio block in `storyboards[].shots[].audioTrack`.
 * Mapped from the studio `ShotAudioBlock` (`audioId`, `t` / `durationSec` in seconds)
 * to export fields (`audioAssetId`, millisecond timings) for the runtime importer.
 */
export interface ExportManifestAudioBlock {
  id: string
  /** `audioAssets[].id` */
  audioAssetId: string
  /** Package-relative file when the asset was packaged. */
  audioFile?: string
  role: ExportManifestAudioBlockRole
  /** Shot time when the block starts, milliseconds. */
  startMs: number
  /** Audible duration on the shot, milliseconds. */
  durationMs?: number
  /** Linear gain 0–1. */
  volume?: number
  loop?: boolean
  /** Inclusive source trim start, milliseconds. */
  sourceInMs?: number
  /** Exclusive source trim end, milliseconds. */
  sourceOutMs?: number
  fadeInMs?: number
  fadeOutMs?: number
}

export type ExportManifestCalloutKind = 'bubble' | 'caption' | 'thought'

/**
 * One comic callout in `storyboards[].shots[].callouts[]` (speech bubble,
 * caption box or thought bubble). Callouts are untimed and tap-to-advance:
 * array order is the read order and `order` equals the array index.
 * Keys are emitted in canonical (sorted) order.
 */
export interface ExportManifestCallout {
  /** Box center in normalized stage space [0,1] (x right, y down). */
  anchor: { x: number; y: number }
  /** `dialogues[].id` when linked. */
  dialogueId?: string
  fontRef?: string
  id: string
  kind: ExportManifestCalloutKind
  /** `dialogues[].nodes[].id` when linked (requires dialogueId). */
  lineId?: string
  /** 0-based read order. Always equals this callout's index in `callouts[]`. */
  order: number
  paletteRef?: string
  /** `characters[].id` of the speaker/thinker. */
  speakerCharacterId?: string
  /** Free-form runtime style key (e.g. "shout"). */
  styleKey?: string
  /** Layer the tail points at (resolved). Omitted for captions. */
  tailLayerId?: string
  /** Authored tail target id: a shot layer id or a character id. Omitted for captions. */
  tailTargetId?: string
  tailTargetKind?: 'layer' | 'character'
  /** Display text (authored text, else the linked dialogue line text). */
  text: string
}

export interface ExportManifestClipBlock {
  id: string
  clipId: string
  clipFile?: string
  role: 'layer' | 'background'
  layerId?: string | null
  t: number
  durationSec: number
  sourceInSec: number
  sourceOutSec: number
}

export interface ExportManifestShot {
  id: string
  name: string
  durationSec: number
  aspectRatio: { width: number; height: number }
  backgroundImage?: string
  backgroundClipId?: string
  backgroundVisualAssetId?: string
  backgroundAssetStateId?: string | null
  /** Package-relative full-resolution image (not thumbnail, not a studio or external source path). */
  backgroundFile?: string
  backgroundKeys?: ExportManifestBackgroundKey[]
  layers: ExportManifestLayer[]
  cameraTrack: ExportManifestCameraKeyframe[]
  effectsTrack: ExportManifestEffectMarker[]
  clipTrack?: ExportManifestClipBlock[]
  /** Studio shot audio, mapped to audioAssetId + millisecond timings. Omitted when empty. */
  audioTrack?: ExportManifestAudioBlock[]
  /** Comic tap-to-advance callouts in read order. Omitted when empty. Not part of contentHash. */
  callouts?: ExportManifestCallout[]
  notes?: string
  thumbnail?: string
}

export interface ExportManifestStoryboard {
  id: string
  name: string
  description?: string
  contactSheet?: string
  shots: ExportManifestShot[]
}

export interface ExportManifest {
  /** Schema version for compatibility checking */
  schemaVersion: number
  /** ISO 8601 timestamp when this manifest was exported */
  exportedAt: string
  /** Game information */
  game: {
    id: string
    name: string
    engine: 'unity' | 'godot'
    /** Forge Game.key, when present (v3). */
    key?: string
    /**
     * Export-only. Derived from the first world by `order` (then name).
     * Omitted when the game has no worlds. Not a studio field.
     */
    startWorldId?: string
  }
  /** Characters with approved poses */
  characters: ExportManifestCharacter[]
  /** Clips for cutscenes and moments */
  clips: ExportManifestClip[]
  /** Scene and camera presets */
  presets: ExportManifestPreset[]
  /** Storyboards (v2+) */
  storyboards?: ExportManifestStoryboard[]
  /** v3: additive minor. This Forge version stamps 1. Omitted from v2 manifests. */
  schemaMinor?: number
  /** v3: git sha of the Forge repo when available, otherwise package version. */
  forgeVersion?: string
  /**
   * v3.1: `sha256:` + sha256 over `rel sha256` / `block:<name> <sha256>` lines,
   * joined by `\n`, sorted by the first field with localeCompare.
   * Packaged files only (manifest.json excluded) plus canonical JSON blocks.
   * See EXPORT.md.
   */
  contentHash?: string
  /** v3: result of the pre-export validator. Unity should re-check and not trust this alone. */
  validation?: ExportManifestValidationStamp
  /**
   * v3: Game.settings (Forge shape). playerLife lives here as
   * settings.playerLife (not a renamed top-level playerLife block).
   */
  settings?: ExportManifestGameSettings
  difficultyProfiles?: import('./assetPipeline').DifficultyProfile[]
  worlds?: import('./assetPipeline').World[]
  stages?: import('./assetPipeline').Stage[]
  regions?: import('./assetPipeline').Region[]
  encounters?: import('./assetPipeline').Encounter[]
  enemies?: import('./assetPipeline').Enemy[]
  attackTables?: import('./assetPipeline').AttackTable[]
  npcs?: import('./assetPipeline').Npc[]
  dialogues?: import('./assetPipeline').Dialogue[]
  flags?: import('./assetPipeline').GameFlag[]
  triggers?: import('./assetPipeline').Trigger[]
  revealTokens?: import('./assetPipeline').RevealToken[]
  shards?: import('./assetPipeline').GameShard[]
  shardSets?: import('./assetPipeline').ShardSet[]
  /**
   * Export-only rule stamp (not a studio field). Each token type is a saved
   * count. Spenders are not modeled yet and will be added later (for example a
   * safe-tile grid module).
   */
  revealTokenRules?: ExportManifestRevealTokenRules
  /** Game definition tuning profiles for this game (Forge TuningProfile shape). */
  tuningProfiles?: import('./assetPipeline').TuningProfile[]
  scenes?: ExportManifestScene[]
  visualAssets?: ExportManifestVisualAsset[]
  audioAssets?: ExportManifestAudioAsset[]
  fonts?: ExportManifestFont[]
  noiseProfiles?: import('./assetPipeline').NoiseProfile[]
  themeSlots?: import('./assetPipeline').ThemeSlot[]
}

/** Pre-export validation stamp (v3). */
export interface ExportManifestValidationStamp {
  ok: boolean
  at: string
  errors: string[]
  warnings: string[]
  checks: ExportManifestValidationCheck[]
}

export interface ExportManifestValidationCheck {
  id: string
  ok: boolean
  level: 'error' | 'warning'
  message: string
}

/** Subset of Game.settings exported in manifest v3 (Forge field names). */
export interface ExportManifestGameSettings {
  poseSlots: import('./assetPipeline').GameSettings['poseSlots']
  assetCategories: import('./assetPipeline').GameSettings['assetCategories']
  encounterTypes: string[]
  modules: import('./assetPipeline').GameSettings['modules']
  revealTokenLabel?: string
  playerLife?: ExportManifestPlayerLife
  playModes?: import('./assetPipeline').PlayMode[]
  commBoard?: import('./assetPipeline').CommBoardSettings
}

/**
 * Game.settings.playerLife plus export-only rule stamps. Studio still uses
 * PlayerLifeSettings (no newContainerArrivesFull field is written to disk).
 */
export interface ExportManifestPlayerLife extends import('./assetPipeline').PlayerLifeSettings {
  /** Export-only. addHeartContainer fills the new container. Always true in v3. */
  newContainerArrivesFull: true
}

export interface ExportManifestRevealTokenRules {
  held: 'savedCountPerType'
  /** Empty until spenders are authored. */
  spenders: string[]
}

export interface ExportManifestScene {
  id: string
  key?: string
  name: string
  storyboardId?: string
}

export interface ExportManifestVisualAsset {
  id: string
  key?: string
  name: string
  category: string
  /**
   * Package-relative path (Forge studio field is `image`).
   * Includes export-only entries for shot-referenced stills that are not
   * studio visual assets; those keep their `library/backgrounds/…` path
   * and a deterministic id (see EXPORT.md).
   */
  image?: string
  sha256?: string
  pixelSize?: { width: number; height: number }
  defaultStateId: string | null
  states?: Array<{
    id: string
    name: string
    file: string
    sha256?: string
  }>
}

export interface ExportManifestAudioAsset {
  id: string
  name: string
  kind: 'music' | 'sfx' | 'noise'
  /** Package-relative path (Forge studio field is `file`). */
  file: string
  sha256?: string
  durationSec: number
}

export interface ExportManifestFont {
  id: string
  name: string
  family: string
  fallback?: string
  weight?: string
  style?: string
  source: 'system' | 'custom'
  file?: string
  sha256?: string
}

/**
 * Validation result for export readiness
 */
export interface ExportValidation {
  /** Whether the export can proceed */
  canExport: boolean
  /** Warning messages (missing approved poses, etc.) */
  warnings: string[]
  /** Error messages (invalid files, etc.) */
  errors: string[]
  /** Characters with incomplete pose sets */
  incompleteCharacters: Array<{
    id: string
    name: string
    missingSlots: string[]
  }>
}

/**
 * Dry-run result showing what would change
 */
export interface ExportDryRun {
  /** Target export directory */
  targetDir: string
  /** Files that would be copied (with source and destination) */
  filesToCopy: Array<{
    source: string
    destination: string
    reason: 'new' | 'modified' | 'unchanged'
  }>
  /** Manifest path */
  manifestPath: string
  /** Total number of files that would be copied */
  totalFiles: number
  /** Total size in bytes */
  totalSize: number
}
