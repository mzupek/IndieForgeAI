/**
 * Export manifest v3: validation, content hash, and Forge-shaped records
 * already modeled in the studio. Does not invent studio fields or write studio.json.
 */
import { createHash } from 'crypto'
import { extname, dirname, join, basename, isAbsolute, resolve } from 'path'
import { existsSync, readFileSync } from 'fs'
import { execFileSync } from 'child_process'
import type {
  AssetPipelineProject,
  AudioAsset,
  Condition,
  Effect,
  Encounter,
  Font,
  Game,
  GameEncounterModule,
  GameFlag,
  StoryboardShot,
  VisualAsset
} from '@shared/types/assetPipeline'
import type {
  ExportManifestAudioAsset,
  ExportManifestAudioBlock,
  ExportManifestCallout,
  ExportManifestFont,
  ExportManifestGameSettings,
  ExportManifestPlayerLife,
  ExportManifestRevealTokenRules,
  ExportManifestScene,
  ExportManifestValidationCheck,
  ExportManifestValidationStamp,
  ExportManifestVisualAsset
} from '@shared/types/exportManifest'
import { findRecord } from '../../shared/story/conditions'
import { findHotspotSource } from '../../shared/story/triggers'
import { lintPlayerLife } from '../../shared/gameSettings/playerLife'
import { defaultSetSequence, exportFlagRef, exportShardRecord, lintShardsAndSets } from '../../shared/story/shards'
import { lintCommBoardAndChains, stampCommBoardExportFields } from '../../shared/gameSettings/commBoard'
import { effectiveAssetSlotSpecs, exportAssetSlots, lintEncounterAssetSlots } from '../../shared/gameSettings/assetSlots'
import {
  lintCommCampaign,
  stampCommBoardForExport,
  stampContinuePolicyForExport,
  stampWorldMapNodesForExport
} from '../../shared/gameSettings/commCampaign'
import { applyMemoryPadAttackKindDefaults } from '../../shared/gameSettings/memoryPad'
import { DEFAULT_PLAY_MODES } from '../../shared/gameSettings/commCampaign'
import { resolveBackgroundStillRefs, resolveShotBackgroundImagePath } from '../../shared/storyboard/shotBackground'
import { backgroundKeyRefs } from '../../shared/storyboard/backgroundKeys'
import {
  calloutDisplayText,
  calloutIssues,
  findCalloutDialogue,
  resolveCalloutTail
} from '../../shared/storyboard/callouts'

export const KNOWN_EFFECT_KEYS = [
  'setFlag',
  'incFlag',
  'clearFlag',
  'unlockStage',
  'startEncounter',
  'startDialogue',
  'playScene',
  'moveToRegion',
  'returnToWorldMap',
  'grantRevealToken',
  'grantShard',
  'refillLife',
  'addHeartContainer',
  'addPad',
  'unlockPower',
  'addPowerCharges'
] as const

/** Screen-takeover effects must be last in their list (warning if not). */
export const TAKEOVER_EFFECT_KEYS = ['startEncounter', 'moveToRegion', 'returnToWorldMap'] as const

/** v3 export: damage values must be an integer, >= 0, and a multiple of 10. */
export const EXPORT_DAMAGE_MULTIPLE = 10

export const DEFAULT_REVEAL_TOKEN_RULES: ExportManifestRevealTokenRules = {
  held: 'savedCountPerType',
  spenders: []
}

export interface ExportFilePlan {
  source: string
  rel: string
}

export interface V3ValidationResult {
  errors: string[]
  warnings: string[]
  checks: ExportManifestValidationCheck[]
}

export function sha256File(filePath: string): string | undefined {
  try {
    if (!filePath || !existsSync(filePath)) return undefined
    return createHash('sha256').update(readFileSync(filePath)).digest('hex')
  } catch {
    return undefined
  }
}


export function resolveForgeVersion(cwd = process.cwd()): string {
  let dir = cwd
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, '.git'))) {
      try {
        const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: dir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore']
        }).trim()
        if (sha) return sha
      } catch {
        break
      }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return '0.1.0'
}

export function computeContentHash(entries: Array<{ rel: string; sha256: string }>): string {
  const lines = [...entries]
    .filter((e) => e.rel && e.rel !== 'manifest.json' && e.sha256)
    .sort((a, b) => a.rel.localeCompare(b.rel))
    .map((e) => `${e.rel} ${e.sha256}`)
    .join('\n')
  return `sha256:${createHash('sha256').update(lines, 'utf8').digest('hex')}`
}

/**
 * Canonical JSON for contentHash blocks: keys sorted recursively with
 * localeCompare, no whitespace, UTF-8, JS number formatting, array order
 * preserved. Undefined object values are omitted (JSON.stringify rules).
 */
export function canonicalizeForHash(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalizeForHash)
  const obj = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(obj).sort((a, b) => a.localeCompare(b))) {
    const v = obj[key]
    if (v === undefined) continue
    out[key] = canonicalizeForHash(v)
  }
  return out
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalizeForHash(value))
}

export function hashCanonicalJson(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex')
}

/** Loose slice of a v3.1 manifest used to collect contentHash JSON blocks. */
export interface ContentHashManifestSlice {
  shards?: unknown
  shardSets?: unknown
  settings?: {
    commBoard?: { powers?: unknown }
    playModes?: unknown
    modules?: Array<{ id?: string; attackKinds?: unknown }>
  }
  noiseProfiles?: unknown
  themeSlots?: unknown
  encounters?: Array<{ id?: string; phases?: unknown }>
  worlds?: Array<{ id?: string; entrySceneId?: string }>
  stages?: Array<{ id?: string; entrySceneId?: string }>
}

function encounterPhasesBlock(
  encounters?: ContentHashManifestSlice['encounters']
): Record<string, unknown> | undefined {
  if (!encounters?.length) return undefined
  const out: Record<string, unknown> = {}
  for (const enc of encounters) {
    if (!enc?.id || enc.phases === undefined) continue
    out[enc.id] = enc.phases
  }
  return Object.keys(out).length ? out : undefined
}

function attackKindsBlock(
  modules?: NonNullable<ContentHashManifestSlice['settings']>['modules']
): Record<string, unknown> | undefined {
  if (!modules?.length) return undefined
  const out: Record<string, unknown> = {}
  for (const mod of modules) {
    if (!mod?.id || mod.attackKinds === undefined) continue
    out[mod.id] = mod.attackKinds
  }
  return Object.keys(out).length ? out : undefined
}

function entryScenesBlock(
  worlds?: ContentHashManifestSlice['worlds'],
  stages?: ContentHashManifestSlice['stages']
): { worlds: Record<string, string>; stages: Record<string, string> } | undefined {
  const worldsMap: Record<string, string> = {}
  const stagesMap: Record<string, string> = {}
  for (const world of worlds || []) {
    if (world?.id && world.entrySceneId) worldsMap[world.id] = world.entrySceneId
  }
  for (const stage of stages || []) {
    if (stage?.id && stage.entrySceneId) stagesMap[stage.id] = stage.entrySceneId
  }
  if (!Object.keys(worldsMap).length && !Object.keys(stagesMap).length) return undefined
  return { worlds: worldsMap, stages: stagesMap }
}

/**
 * One `block:<name>` entry per present JSON block. Absent or null paths are
 * omitted (no line). Empty arrays and empty objects still emit a line.
 * See EXPORT.md for the path each name covers.
 */
export function collectContentHashBlocks(
  manifest: ContentHashManifestSlice
): Array<{ rel: string; sha256: string }> {
  const pairs: Array<{ name: string; value: unknown }> = [
    { name: 'shards', value: manifest.shards },
    { name: 'shardSets', value: manifest.shardSets },
    { name: 'settings.commBoard', value: manifest.settings?.commBoard },
    { name: 'powers', value: manifest.settings?.commBoard?.powers },
    { name: 'noiseProfiles', value: manifest.noiseProfiles },
    { name: 'themeSlots', value: manifest.themeSlots },
    { name: 'playModes', value: manifest.settings?.playModes },
    { name: 'encounterPhases', value: encounterPhasesBlock(manifest.encounters) },
    { name: 'attackKinds', value: attackKindsBlock(manifest.settings?.modules) },
    { name: 'entryScenes', value: entryScenesBlock(manifest.worlds, manifest.stages) }
  ]
  const entries: Array<{ rel: string; sha256: string }> = []
  for (const { name, value } of pairs) {
    if (value === undefined || value === null) continue
    entries.push({ rel: `block:${name}`, sha256: hashCanonicalJson(value) })
  }
  return entries
}

/** Loose slice used to collect contentHash file lines from manifest asset lists. */
export interface ContentHashFileManifestSlice {
  characters?: Array<{ poses?: Array<{ file?: string }> }>
  clips?: Array<{ file?: string; thumbnail?: string }>
  visualAssets?: Array<{ image?: string; states?: Array<{ file?: string }> }>
  audioAssets?: Array<{ file?: string }>
  fonts?: Array<{ file?: string }>
}

/**
 * Package-relative files that contribute contentHash file lines. Only paths
 * listed on these manifest arrays are included (deduped, first seen wins):
 * characters[].poses[].file, clips[].file, clips[].thumbnail,
 * visualAssets[].image, visualAssets[].states[].file, audioAssets[].file,
 * fonts[].file. Generated contact sheets and shot previews are excluded
 * unless a list entry points at them. manifest.json is never included.
 */
export function collectContentHashFileRels(manifest: ContentHashFileManifestSlice): string[] {
  const rels: string[] = []
  const seen = new Set<string>()
  const add = (rel?: string) => {
    const value = String(rel || '').trim()
    if (!value || seen.has(value)) return
    seen.add(value)
    rels.push(value)
  }
  for (const character of manifest.characters || []) {
    for (const pose of character.poses || []) add(pose.file)
  }
  for (const clip of manifest.clips || []) {
    add(clip.file)
    add(clip.thumbnail)
  }
  for (const asset of manifest.visualAssets || []) {
    add(asset.image)
    for (const state of asset.states || []) add(state.file)
  }
  for (const audio of manifest.audioAssets || []) add(audio.file)
  for (const font of manifest.fonts || []) add(font.file)
  return rels
}

export function collectContentHashFileEntries(
  manifest: ContentHashFileManifestSlice,
  hashOf: (rel: string) => string | undefined
): Array<{ rel: string; sha256: string }> {
  const entries: Array<{ rel: string; sha256: string }> = []
  for (const rel of collectContentHashFileRels(manifest)) {
    const sha256 = hashOf(rel)
    if (sha256) entries.push({ rel, sha256 })
  }
  return entries
}

/** Hash listed files from an export directory (independent of how they were packaged). */
export function collectContentHashFileEntriesFromDir(
  manifest: ContentHashFileManifestSlice,
  exportDir: string
): Array<{ rel: string; sha256: string }> {
  return collectContentHashFileEntries(manifest, (rel) => sha256File(join(exportDir, rel)))
}

/**
 * UUID v5 namespace for export-only shot stills. Documented in EXPORT.md;
 * ids are derived from the package-relative path so re-exports stay stable.
 */
export const EXPORT_STILL_UUID_NAMESPACE = 'e2f0c91a-7b3d-51a4-9c6e-4b0f1a2d3c4e'

/** Deterministic UUID v5 for an export-only shot still. */
export function exportStillAssetId(rel: string): string {
  const ns = EXPORT_STILL_UUID_NAMESPACE.replace(/-/g, '')
  const hash = createHash('sha1')
    .update(Buffer.concat([Buffer.from(ns, 'hex'), Buffer.from(`export-still:${rel}`, 'utf8')]))
    .digest()
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const h = hash.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

/**
 * Studio visualAssets plus export-only entries for shot-referenced stills
 * that are not already listed (legacy library/backgrounds copies and loose
 * layer images). Export-only rows keep their packaged path and a stable id.
 */
export function listExportVisualAssets(
  pipeline: AssetPipelineProject,
  gameId: string,
  dataDir?: string
): ExportManifestVisualAsset[] {
  const assets = (pipeline.visualAssets || [])
    .filter((a) => a.gameId === gameId)
    .map((a) => visualForExport(a, pipeline))
  if (!dataDir) return assets
  const listed = new Set<string>()
  for (const asset of assets) {
    if (asset.image) listed.add(asset.image)
    for (const state of asset.states || []) {
      if (state.file) listed.add(state.file)
    }
  }
  const usedKeys = new Set(assets.map((a) => a.key).filter((k): k is string => Boolean(k)))
  const extras: ExportManifestVisualAsset[] = []
  for (const plan of collectShotStillFiles(pipeline, gameId, dataDir)) {
    if (listed.has(plan.rel)) continue
    const id = exportStillAssetId(plan.rel)
    if (assets.some((a) => a.id === id) || extras.some((a) => a.id === id)) continue
    const base = basename(plan.rel)
    const ext = extname(base)
    const stem = ext ? base.slice(0, -ext.length) : base
    let key = `export_still_${stem}`.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
    if (!key || usedKeys.has(key)) key = `export_still_${id.slice(0, 8)}`
    usedKeys.add(key)
    extras.push({
      id,
      key,
      name: stem,
      category: 'background',
      defaultStateId: null,
      image: plan.rel,
      sha256: sha256File(plan.source)
    })
    listed.add(plan.rel)
  }
  extras.sort((a, b) => (a.image || '').localeCompare(b.image || '') || a.id.localeCompare(b.id))
  return [...assets, ...extras]
}

/** Drop empty arrays, but always emit themeSlots (possibly []). */
export function finalizeV3Collections<T extends Record<string, unknown>>(collections: T): T & { themeSlots: unknown[] } {
  const out = omitEmptyCollections(collections) as T & { themeSlots: unknown[] }
  if (out.themeSlots === undefined) out.themeSlots = []
  return out
}

export function pickStartWorldId(pipeline: AssetPipelineProject, gameId: string): string | undefined {
  const worlds = (pipeline.worlds || [])
    .filter((w) => w.gameId === gameId)
    .slice()
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return worlds[0]?.id
}

export function libraryRel(kind: 'visuals' | 'audio' | 'fonts', id: string, sourcePath: string): string {
  const ext = extname(sourcePath) || '.bin'
  return `library/${kind}/${id}${ext}`
}

function addCheck(
  checks: ExportManifestValidationCheck[],
  errors: string[],
  warnings: string[],
  id: string,
  level: 'error' | 'warning',
  message: string
): void {
  checks.push({ id, ok: false, level, message })
  if (level === 'error') errors.push(message)
  else warnings.push(message)
}

function effectKeys(effect: object): string[] {
  return Object.keys(effect).filter((k) => (KNOWN_EFFECT_KEYS as readonly string[]).includes(k))
}

function isTakeover(effect: Effect): boolean {
  return TAKEOVER_EFFECT_KEYS.some((k) => k in effect)
}

function lintEffectList(effects: Effect[] | undefined, path: string, result: V3ValidationResult): void {
  if (!effects || effects.length === 0) return
  effects.forEach((effect, index) => {
    const keys = effectKeys(effect as object)
    if (keys.length !== 1) {
      addCheck(
        result.checks,
        result.errors,
        result.warnings,
        `effect-unknown:${path}[${index}]`,
        keys.length === 0 ? 'error' : 'warning',
        `${path}[${index}] must have exactly one known effect key (${KNOWN_EFFECT_KEYS.join(', ')}); got ${keys.join(', ') || '(none)'}`
      )
    }
    if (isTakeover(effect) && index !== effects.length - 1) {
      addCheck(
        result.checks,
        result.errors,
        result.warnings,
        `effect-order:${path}[${index}]`,
        'warning',
        `${path}[${index}] is a screen-takeover effect (${keys.join('/') || 'unknown'}) and should be last in its list`
      )
    }
  })
}

function missingRef(label: string, id: string, path: string, result: V3ValidationResult, level: 'error' | 'warning' = 'error'): void {
  addCheck(result.checks, result.errors, result.warnings, `ref:${path}`, level, `${path}: ${label} '${id}' was not found`)
}

function lintCondition(
  condition: Condition | undefined,
  path: string,
  pipeline: AssetPipelineProject,
  gameId: string,
  result: V3ValidationResult
): void {
  if (!condition) return
  if ('all' in condition) {
    condition.all.forEach((c, i) => lintCondition(c, `${path}.all[${i}]`, pipeline, gameId, result))
    return
  }
  if ('any' in condition) {
    condition.any.forEach((c, i) => lintCondition(c, `${path}.any[${i}]`, pipeline, gameId, result))
    return
  }
  if ('not' in condition) {
    lintCondition(condition.not, `${path}.not`, pipeline, gameId, result)
    return
  }
  if ('flag' in condition) {
    if (!findRecord(pipeline.flags || [], condition.flag.flagId, gameId)) {
      missingRef('flag', condition.flag.flagId, `${path}.flag.flagId`, result)
    }
    return
  }
  if ('stageCleared' in condition) {
    if (!findRecord(pipeline.stages || [], condition.stageCleared.stageId, gameId)) {
      missingRef('stage', condition.stageCleared.stageId, `${path}.stageCleared.stageId`, result)
    }
    return
  }
  if ('encounterWon' in condition) {
    if (!findRecord(pipeline.encounters || [], condition.encounterWon.encounterId, gameId)) {
      missingRef('encounter', condition.encounterWon.encounterId, `${path}.encounterWon.encounterId`, result)
    }
  }
}

function lintEffectsRefs(
  effects: Effect[] | undefined,
  path: string,
  pipeline: AssetPipelineProject,
  gameId: string,
  result: V3ValidationResult
): void {
  if (!effects) return
  lintEffectList(effects, path, result)
  effects.forEach((effect, index) => {
    const p = `${path}[${index}]`
    if ('setFlag' in effect && !findRecord(pipeline.flags || [], effect.setFlag.flagId, gameId)) {
      missingRef('flag', effect.setFlag.flagId, `${p}.setFlag.flagId`, result)
    }
    if ('incFlag' in effect && !findRecord(pipeline.flags || [], effect.incFlag.flagId, gameId)) {
      missingRef('flag', effect.incFlag.flagId, `${p}.incFlag.flagId`, result)
    }
    if ('clearFlag' in effect && !findRecord(pipeline.flags || [], effect.clearFlag.flagId, gameId)) {
      missingRef('flag', effect.clearFlag.flagId, `${p}.clearFlag.flagId`, result)
    }
    if ('unlockStage' in effect && !findRecord(pipeline.stages || [], effect.unlockStage.stageId, gameId)) {
      missingRef('stage', effect.unlockStage.stageId, `${p}.unlockStage.stageId`, result)
    }
    if ('startEncounter' in effect && !findRecord(pipeline.encounters || [], effect.startEncounter.encounterId, gameId)) {
      missingRef('encounter', effect.startEncounter.encounterId, `${p}.startEncounter.encounterId`, result)
    }
    if ('startDialogue' in effect && !findRecord(pipeline.dialogues || [], effect.startDialogue.dialogueId, gameId)) {
      missingRef('dialogue', effect.startDialogue.dialogueId, `${p}.startDialogue.dialogueId`, result)
    }
    if ('playScene' in effect && !findRecord((pipeline.scenes || []).map((s) => ({ ...s, gameId: s.gameId })), effect.playScene.sceneId, gameId)) {
      missingRef('scene', effect.playScene.sceneId, `${p}.playScene.sceneId`, result)
    }
    if ('moveToRegion' in effect) {
      const region = findRecord(pipeline.regions || [], effect.moveToRegion.regionId, gameId)
      if (!region) {
        missingRef('region', effect.moveToRegion.regionId, `${p}.moveToRegion.regionId`, result)
      } else if (effect.moveToRegion.anchorId && !(region.anchors || []).some((a) => a.id === effect.moveToRegion.anchorId)) {
        missingRef('anchor', effect.moveToRegion.anchorId, `${p}.moveToRegion.anchorId`, result, 'warning')
      }
    }
    if ('grantRevealToken' in effect && !findRecord(pipeline.revealTokens || [], effect.grantRevealToken.tokenId, gameId)) {
      missingRef('reveal token', effect.grantRevealToken.tokenId, `${p}.grantRevealToken.tokenId`, result)
    }
    if ('grantShard' in effect && !findRecord(pipeline.shards || [], effect.grantShard.shardId, gameId)) {
      missingRef('shard', effect.grantShard.shardId, `${p}.grantShard.shardId`, result)
    }
  })
}

function resolveTriggerSource(pipeline: AssetPipelineProject, trigger: { kind: string; sourceRef: string; gameId: string }): boolean {
  const { kind, sourceRef, gameId } = trigger
  if (kind === 'onHotspot') return Boolean(findHotspotSource(pipeline, gameId, sourceRef))
  if (kind === 'onEnterRegion') return Boolean(findRecord(pipeline.regions || [], sourceRef, gameId))
  if (kind === 'onStageEnter') return Boolean(findRecord(pipeline.stages || [], sourceRef, gameId))
  if (kind === 'onEncounterWin' || kind === 'onEncounterLose') {
    return Boolean(findRecord(pipeline.encounters || [], sourceRef, gameId))
  }
  if (kind === 'onDialogueEnd') return Boolean(findRecord(pipeline.dialogues || [], sourceRef, gameId))
  if (kind === 'onShardLockIn') return Boolean(findRecord(pipeline.shardSets || [], sourceRef, gameId))
  return false
}

/**
 * v3 pre-export checks for records already in the studio.
 * Broken required refs are errors (clearly invalid). Effect order and
 * odd/unknown effects are warnings unless the effect has no known key.
 */
export function validateExportV3(pipeline: AssetPipelineProject, gameId: string, dataDir?: string): V3ValidationResult {
  const result: V3ValidationResult = { errors: [], warnings: [], checks: [] }

  for (const issue of lintPlayerLife(pipeline, gameId)) {
    if (/not a multiple of/i.test(issue.message)) continue
    const level = issue.level === 'error' ? 'error' : 'warning'
    addCheck(result.checks, result.errors, result.warnings, `life:${issue.path}`, level, issue.message)
  }
  for (const issue of lintShardsAndSets(pipeline, gameId)) {
    const level = issue.level === 'error' ? 'error' : 'warning'
    addCheck(result.checks, result.errors, result.warnings, `shard:${issue.path}`, level, issue.message)
  }
  for (const issue of lintCommBoardAndChains(pipeline, gameId)) {
    addCheck(result.checks, result.errors, result.warnings, `comm:${issue.path}`, issue.level, issue.message)
  }
  for (const issue of lintCommCampaign(pipeline, gameId)) {
    const level = issue.level === 'error' ? 'error' : 'warning'
    addCheck(result.checks, result.errors, result.warnings, `comm:${issue.path}`, level, issue.message)
  }
  lintExportDamageMultiples(pipeline, gameId, result)

  const flags = pipeline.flags || []
  const stages = pipeline.stages || []
  const regions = pipeline.regions || []
  const encounters = pipeline.encounters || []
  const worlds = pipeline.worlds || []
  const dialogues = pipeline.dialogues || []
  const npcs = pipeline.npcs || []
  const enemies = pipeline.enemies || []
  const tokens = pipeline.revealTokens || []

  for (const stage of stages.filter((s) => s.gameId === gameId)) {
    if (!findRecord(worlds, stage.worldId, gameId)) {
      missingRef('world', stage.worldId, `stages.${stage.key || stage.id}.worldId`, result)
    }
    if (stage.entryRegionId && !findRecord(regions, stage.entryRegionId, gameId)) {
      missingRef('region', stage.entryRegionId, `stages.${stage.key || stage.id}.entryRegionId`, result, 'warning')
    }
    lintCondition(stage.unlockCondition, `stages.${stage.key || stage.id}.unlockCondition`, pipeline, gameId, result)
  }

  for (const region of regions.filter((r) => r.gameId === gameId)) {
    if (region.stageId && !findRecord(stages, region.stageId, gameId)) {
      missingRef('stage', region.stageId, `regions.${region.key || region.id}.stageId`, result)
    }
    if (region.backgroundAssetId) {
      const assets = (pipeline.visualAssets || []).filter((a) => a.gameId === gameId)
      if (!findRecord(assets, region.backgroundAssetId, gameId)) {
        missingRef('visual asset', region.backgroundAssetId, `regions.${region.key || region.id}.backgroundAssetId`, result, 'warning')
      }
    }
    for (const hs of region.hotspots || []) {
      if (hs.triggerId && !findRecord(pipeline.triggers || [], hs.triggerId, gameId)) {
        missingRef('trigger', hs.triggerId, `regions.${region.key || region.id}.hotspots.${hs.id}.triggerId`, result, 'warning')
      }
      if (hs.encounterId && !findRecord(encounters, hs.encounterId, gameId)) {
        missingRef('encounter', hs.encounterId, `regions.${region.key || region.id}.hotspots.${hs.id}.encounterId`, result)
      }
    }
  }

  for (const enc of encounters.filter((e) => e.gameId === gameId)) {
    if (!findRecord(stages, enc.stageId, gameId)) {
      missingRef('stage', enc.stageId, `encounters.${enc.key || enc.id}.stageId`, result)
    }
    lintEffectsRefs(enc.onWin, `encounters.${enc.key || enc.id}.onWin`, pipeline, gameId, result)
    lintEffectsRefs(enc.onLose, `encounters.${enc.key || enc.id}.onLose`, pipeline, gameId, result)
    if (enc.difficultyProfileId && !findRecord(pipeline.difficultyProfiles || [], enc.difficultyProfileId, gameId)) {
      missingRef('difficulty profile', enc.difficultyProfileId, `encounters.${enc.key || enc.id}.difficultyProfileId`, result, 'warning')
    }
    if (enc.sceneId) {
      const scenes = (pipeline.scenes || []).filter((s) => s.gameId === gameId)
      if (!findRecord(scenes, enc.sceneId, gameId)) {
        missingRef('scene', enc.sceneId, `encounters.${enc.key || enc.id}.sceneId`, result, 'warning')
      }
    }
    for (const link of enc.enemies || []) {
      if (!findRecord(enemies, link.enemyId, gameId)) {
        missingRef('enemy', link.enemyId, `encounters.${enc.key || enc.id}.enemies`, result)
      }
    }
  }

  for (const trig of (pipeline.triggers || []).filter((t) => t.gameId === gameId)) {
    const path = `triggers.${trig.key || trig.id}`
    if (!resolveTriggerSource(pipeline, trig)) {
      missingRef('source', trig.sourceRef, `${path}.sourceRef`, result)
    }
    lintCondition(trig.condition, `${path}.condition`, pipeline, gameId, result)
    lintEffectsRefs(trig.effects, `${path}.effects`, pipeline, gameId, result)
  }

  for (const npc of npcs.filter((n) => n.gameId === gameId)) {
    const chars = (pipeline.characters || []).filter((c) => c.gameId === gameId)
    if (!findRecord(chars, npc.characterId, gameId)) {
      missingRef('character', npc.characterId, `npcs.${npc.key || npc.id}.characterId`, result)
    }
    if (npc.defaultDialogueId && !findRecord(dialogues, npc.defaultDialogueId, gameId)) {
      missingRef('dialogue', npc.defaultDialogueId, `npcs.${npc.key || npc.id}.defaultDialogueId`, result, 'warning')
    }
  }

  for (const dlg of dialogues.filter((d) => d.gameId === gameId)) {
    const path = `dialogues.${dlg.key || dlg.id}`
    if (!dlg.nodes.some((n) => n.id === dlg.startNodeId)) {
      missingRef('dialogue node', dlg.startNodeId, `${path}.startNodeId`, result)
    }
    for (const node of dlg.nodes) {
      lintEffectsRefs(node.effects, `${path}.nodes.${node.id}.effects`, pipeline, gameId, result)
      for (const ch of node.choices || []) {
        lintCondition(ch.condition, `${path}.nodes.${node.id}.choice`, pipeline, gameId, result)
        lintEffectsRefs(ch.effects, `${path}.nodes.${node.id}.choice.effects`, pipeline, gameId, result)
      }
    }
  }

  for (const enemy of enemies.filter((e) => e.gameId === gameId)) {
    const chars = (pipeline.characters || []).filter((c) => c.gameId === gameId)
    if (!findRecord(chars, enemy.characterId, gameId)) {
      missingRef('character', enemy.characterId, `enemies.${enemy.key || enemy.id}.characterId`, result)
    }
    if (enemy.attackTableId && !findRecord(pipeline.attackTables || [], enemy.attackTableId, gameId)) {
      missingRef('attack table', enemy.attackTableId, `enemies.${enemy.key || enemy.id}.attackTableId`, result, 'warning')
    }
  }

  for (const token of tokens.filter((t) => t.gameId === gameId)) {
    if (token.flagId && !findRecord(flags, token.flagId, gameId)) {
      missingRef('flag', token.flagId, `revealTokens.${token.key || token.id}.flagId`, result, 'warning')
    }
    lintCondition(token.unlockedBy, `revealTokens.${token.key || token.id}.unlockedBy`, pipeline, gameId, result)
  }

  const game = (pipeline.games || []).find((g) => g.id === gameId)
  if (game) {
    lintExportedRefs(buildV3Collections(pipeline, game, dataDir), pipeline, gameId, result)
  }
  lintShotCallouts(pipeline, gameId, result)
  lintEncounterAssetSlotsForExport(pipeline, gameId, result)
  if (dataDir) lintPackagedShotMedia(pipeline, gameId, dataDir, result)

  if (result.errors.length === 0 && result.warnings.length === 0) {
    result.checks.push({ id: 'v3-ok', ok: true, level: 'warning', message: 'v3 ref and effect checks passed' })
  }
  return result
}


function isExportDamageValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function lintOneDamage(path: string, key: string, value: unknown, result: V3ValidationResult): void {
  const k = String(key || '').trim().toLowerCase()
  if (!k || (k !== 'damageperhit' && !k.endsWith('damage') && k !== 'damage')) return
  if (!isExportDamageValue(value)) return
  const ok = Number.isInteger(value) && value >= 0 && value % EXPORT_DAMAGE_MULTIPLE === 0
  if (ok) return
  addCheck(
    result.checks,
    result.errors,
    result.warnings,
    `damage:${path}`,
    'error',
    `${path}: damage value ${value} must be an integer >= 0 and a multiple of ${EXPORT_DAMAGE_MULTIPLE}`
  )
}

function lintExportDamageMultiples(pipeline: AssetPipelineProject, gameId: string, result: V3ValidationResult): void {
  for (const table of pipeline.attackTables || []) {
    if (table.gameId !== gameId) continue
    ;(table.rows || []).forEach((row, i) => {
      if (row.damage === undefined) return
      lintOneDamage(`attackTables.${table.key || table.id}.rows[${i}].damage`, 'damage', row.damage, result)
    })
  }
  const def = (pipeline.gameDefinitions || []).find((d) => d.gameId === gameId)
  for (const profile of def?.tuningProfiles || []) {
    for (const [key, value] of Object.entries(profile.params || {})) {
      lintOneDamage(`tuningProfiles.${profile.id || profile.name}.params.${key}`, key, value, result)
    }
  }
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  for (const mod of game?.settings?.modules || []) {
    for (const spec of mod.paramSpecs || []) {
      if (spec.default === undefined) continue
      lintOneDamage(`settings.modules.${mod.id}.paramSpecs.${spec.key}.default`, spec.key, spec.default, result)
    }
  }
}

export function uniqueMessages(items: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    if (seen.has(item)) continue
    seen.add(item)
    out.push(item)
  }
  return out
}

export function stampValidation(result: V3ValidationResult, extra?: { errors?: string[]; warnings?: string[] }): ExportManifestValidationStamp {
  const errors = uniqueMessages([...(extra?.errors || []), ...result.errors])
  const warnings = uniqueMessages([...(extra?.warnings || []), ...result.warnings])
  return {
    ok: errors.length === 0,
    at: new Date().toISOString(),
    errors,
    warnings,
    checks: result.checks
  }
}


const FLAG_REF_KEYS = new Set(['flagId', 'collectedFlagId', 'lockedFlagId'])

const SKIP_EXPORT_REF_KEYS = new Set([
  'id',
  'gameId',
  'key',
  'name',
  'typeId',
  'moduleId',
  'kind',
  'slot',
  'category',
  'file',
  'image',
  'notes',
  'text',
  'description',
  'title',
  'message'
])

type ExportRefRecord = { id: string; key?: string; gameId: string }

function recordsForExportRef(
  field: string,
  pipeline: AssetPipelineProject,
  gameId: string,
  ctx?: { triggerKind?: string }
): ExportRefRecord[] | undefined {
  if (FLAG_REF_KEYS.has(field)) return pipeline.flags || []
  if (field === 'setId' || field === 'lockInSetIds') return pipeline.shardSets || []
  if (field === 'shardId' || field === 'shardIds') return pipeline.shards || []
  if (field === 'tokenId') return pipeline.revealTokens || []
  if (field === 'stageId') return pipeline.stages || []
  if (field === 'encounterId' || field === 'lockInEncounterId') return pipeline.encounters || []
  if (field === 'dialogueId' || field === 'defaultDialogueId') return pipeline.dialogues || []
  if (field === 'sceneId' || field === 'lockInSceneId' || field === 'entrySceneId') return pipeline.scenes || []
  if (field === 'regionId' || field === 'entryRegionId') return pipeline.regions || []
  if (field === 'worldId') return pipeline.worlds || []
  if (field === 'audioId' || field === 'toneAudioId') return pipeline.audioAssets || []
  if (field === 'characterId') return pipeline.characters || []
  if (field === 'mediaAssetId' || field === 'iconAssetId' || field === 'symbolAssetId') {
    return pipeline.visualAssets || []
  }
  if (field === 'interactTriggerId') return pipeline.triggers || []
  if (field === 'noiseProfileId') return pipeline.noiseProfiles || []
  if (field === 'powerId') {
    const game = (pipeline.games || []).find((g) => g.id === gameId)
    return (game?.settings?.commBoard?.powers || []) as ExportRefRecord[]
  }
  if (field === 'sourceRef' && ctx?.triggerKind) {
    const kind = ctx.triggerKind
    if (kind === 'onEnterRegion') return pipeline.regions || []
    if (kind === 'onStageEnter') return pipeline.stages || []
    if (kind === 'onEncounterWin' || kind === 'onEncounterLose') return pipeline.encounters || []
    if (kind === 'onDialogueEnd') return pipeline.dialogues || []
    if (kind === 'onShardLockIn') return pipeline.shardSets || []
    return undefined
  }
  return undefined
}

function resolveExportRef(
  field: string,
  raw: string,
  pipeline: AssetPipelineProject,
  gameId: string,
  ctx?: { triggerKind?: string }
): string {
  const value = String(raw || '').trim()
  if (!value) return raw
  if (FLAG_REF_KEYS.has(field)) return exportFlagRef(pipeline, gameId, value)
  const records = recordsForExportRef(field, pipeline, gameId, ctx)
  if (!records) return value
  const found = findRecord(records, value, gameId)
  return found?.id || value
}

function isExportRefKey(key: string): boolean {
  if (SKIP_EXPORT_REF_KEYS.has(key)) return false
  if (FLAG_REF_KEYS.has(key) || key === 'sourceRef') return true
  return /(?:Id|Ids|Ref)$/.test(key)
}

function triggerKindFrom(value: Record<string, unknown>, ctx?: { triggerKind?: string }): { triggerKind?: string } {
  if (typeof value.kind === 'string' && 'sourceRef' in value) return { triggerKind: value.kind }
  return ctx || {}
}

/** Resolve @key / key aliases to record ids on a copied export tree. Does not mutate studio records. */
export function rewriteExportRefs<T>(
  pipeline: AssetPipelineProject,
  gameId: string,
  value: T,
  ctx?: { triggerKind?: string }
): T {
  const walk = (input: unknown, inner?: { triggerKind?: string }): unknown => {
    if (input === null || input === undefined) return input
    if (Array.isArray(input)) return input.map((item) => walk(item, inner))
    if (typeof input !== 'object') return input
    const obj = input as Record<string, unknown>
    const nextCtx = triggerKindFrom(obj, inner)
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(obj)) {
      if (typeof val === 'string' && isExportRefKey(key)) {
        out[key] = resolveExportRef(key, val, pipeline, gameId, nextCtx)
      } else if (Array.isArray(val) && val.every((item) => typeof item === 'string') && isExportRefKey(key)) {
        out[key] = val.map((item) => resolveExportRef(key, item, pipeline, gameId, nextCtx))
      } else {
        out[key] = walk(val, nextCtx)
      }
    }
    return out
  }
  return walk(value, ctx) as T
}

function isResolvedFlagId(pipeline: AssetPipelineProject, gameId: string, raw: string): boolean {
  const found = findRecord(pipeline.flags || [], raw, gameId)
  return Boolean(found && found.id === raw)
}

/** Reject leftover @ aliases and flag refs that are not flags[].id on the exported tree. */
export function lintExportedRefs(
  exported: unknown,
  pipeline: AssetPipelineProject,
  gameId: string,
  result: V3ValidationResult,
  path = ''
): void {
  if (exported === null || exported === undefined) return
  if (Array.isArray(exported)) {
    exported.forEach((item, i) => lintExportedRefs(item, pipeline, gameId, result, `${path}[${i}]`))
    return
  }
  if (typeof exported !== 'object') return
  for (const [key, val] of Object.entries(exported as Record<string, unknown>)) {
    const nextPath = path ? `${path}.${key}` : key
    const checkOne = (value: unknown, valuePath: string) => {
      if (typeof value !== 'string') return
      const raw = value.trim()
      if (!raw) return
      if (FLAG_REF_KEYS.has(key) && !isResolvedFlagId(pipeline, gameId, raw)) {
        const kind = raw.startsWith('@') ? "still starts with '@'" : 'did not resolve to a flag id'
        addCheck(
          result.checks,
          result.errors,
          result.warnings,
          `exportRef:${valuePath}`,
          'error',
          `${valuePath}: exported flag ref '${raw}' ${kind}`
        )
        return
      }
      if (isExportRefKey(key) && raw.startsWith('@')) {
        addCheck(
          result.checks,
          result.errors,
          result.warnings,
          `exportRef:${valuePath}`,
          'error',
          `${valuePath}: exported ref '${raw}' still starts with '@'`
        )
      }
    }
    if (Array.isArray(val) && val.every((item) => typeof item === 'string')) {
      val.forEach((item, i) => checkOne(item, `${nextPath}[${i}]`))
    } else {
      checkOne(val, nextPath)
      lintExportedRefs(val, pipeline, gameId, result, nextPath)
    }
  }
}

/**
 * Stamp the effective slot template on a module: its own assetSlotSpecs, else the
 * seeded default for its id. Export only; not written to the studio. Not hashed.
 */
function withAssetSlotSpecs<T extends GameEncounterModule>(mod: T): T {
  const specs = effectiveAssetSlotSpecs(mod)
  if (!specs.length) return mod
  return { ...mod, assetSlotSpecs: specs }
}

/** Canonical `assetSlots` on an exported encounter; empty maps are omitted. */
function withExportedAssetSlots<T extends Encounter>(enc: T): T {
  if (enc.assetSlots === undefined) return enc
  const { assetSlots, ...rest } = enc
  const slots = exportAssetSlots(assetSlots)
  return (slots ? { ...rest, assetSlots: slots } : rest) as T
}

/** Reference problems are errors; empty slots and short arrays are warnings (never block export). */
export function lintEncounterAssetSlotsForExport(
  pipeline: AssetPipelineProject,
  gameId: string,
  result: V3ValidationResult
): void {
  for (const enc of (pipeline.encounters || []).filter((e) => e.gameId === gameId)) {
    const path = `encounters.${enc.key || enc.id}`
    for (const issue of lintEncounterAssetSlots(pipeline, enc, path, { includeEmpty: true })) {
      addCheck(result.checks, result.errors, result.warnings, `slots:${issue.path}`, issue.level, `${issue.path}: ${issue.message}`)
    }
  }
}

export function buildSettings(game: Game, pipeline?: AssetPipelineProject): ExportManifestGameSettings | undefined {
  const settings = game.settings
  if (!settings) return undefined
  const out: ExportManifestGameSettings = {
    poseSlots: settings.poseSlots || [],
    assetCategories: settings.assetCategories || [],
    encounterTypes: settings.encounterTypes || [],
    modules: (settings.modules || []).map((m) => withAssetSlotSpecs(applyMemoryPadAttackKindDefaults(m)))
  }
  if (settings.revealTokenLabel !== undefined) out.revealTokenLabel = settings.revealTokenLabel
  const life = stampContinuePolicyForExport(game)
  if (life) {
    const stamped: ExportManifestPlayerLife = {
      ...life,
      newContainerArrivesFull: true
    }
    out.playerLife = stamped
  }
  if (settings.playModes?.length) out.playModes = settings.playModes
  else if (life) out.playModes = DEFAULT_PLAY_MODES
  if (settings.commBoard) {
    out.commBoard = pipeline ? stampCommBoardForExport(pipeline, game) : settings.commBoard
  }
  return out
}

export function collectLibraryFiles(pipeline: AssetPipelineProject, gameId: string): ExportFilePlan[] {
  const files: ExportFilePlan[] = []
  const seen = new Set<string>()
  const add = (source: string | undefined, rel: string) => {
    if (!source || seen.has(rel)) return
    seen.add(rel)
    files.push({ source, rel })
  }

  for (const asset of (pipeline.visualAssets || []).filter((a) => a.gameId === gameId)) {
    if (asset.image) add(asset.image, libraryRel('visuals', asset.id, asset.image))
    for (const state of (pipeline.assetStates || []).filter((s) => s.assetId === asset.id)) {
      if (state.file) add(state.file, libraryRel('visuals', `${asset.id}_${state.id}`, state.file))
    }
  }
  for (const audio of (pipeline.audioAssets || []).filter((a) => a.gameId === gameId)) {
    if (audio.file) add(audio.file, libraryRel('audio', audio.id, audio.file))
  }
  for (const font of (pipeline.fonts || []).filter((f) => f.gameId === gameId)) {
    if (font.file) add(font.file, libraryRel('fonts', font.id, font.file))
  }
  return files
}

export function resolveDataDirFile(raw: string, dataDir: string): string {
  const value = String(raw || '').trim()
  if (!value) return value
  if (isAbsolute(value)) return resolve(value)
  return resolve(dataDir, value)
}

function sameResolvedPath(a: string | undefined, b: string): boolean {
  if (!a) return false
  try {
    return resolve(a) === resolve(b)
  } catch {
    return a.replace(/\\/g, '/') === b.replace(/\\/g, '/')
  }
}

/** Package-relative path for a studio file that already has a standard export mapping. */
export function findPackagedRelForSource(
  pipeline: AssetPipelineProject,
  gameId: string,
  sourcePath: string
): string | undefined {
  const source = resolve(sourcePath)
  for (const asset of (pipeline.visualAssets || []).filter((a) => a.gameId === gameId)) {
    if (asset.image && sameResolvedPath(asset.image, source)) return libraryRel('visuals', asset.id, asset.image)
    for (const state of (pipeline.assetStates || []).filter((s) => s.assetId === asset.id)) {
      if (state.file && sameResolvedPath(state.file, source)) {
        return libraryRel('visuals', `${asset.id}_${state.id}`, state.file)
      }
    }
  }
  for (const audio of (pipeline.audioAssets || []).filter((a) => a.gameId === gameId)) {
    if (audio.file && sameResolvedPath(audio.file, source)) return libraryRel('audio', audio.id, audio.file)
  }
  for (const font of (pipeline.fonts || []).filter((f) => f.gameId === gameId)) {
    if (font.file && sameResolvedPath(font.file, source)) return libraryRel('fonts', font.id, font.file)
  }
  for (const clip of pipeline.clips || []) {
    if (sameResolvedPath(clip.file, source)) return `clips/${basename(clip.file)}`
    if (clip.thumbnail && sameResolvedPath(clip.thumbnail, source)) return `clips/${basename(clip.thumbnail)}`
  }
  const characters = (pipeline.characters || []).filter((c) => c.gameId === gameId)
  for (const character of characters) {
    for (const pose of (pipeline.poses || []).filter((p) => p.characterId === character.id && p.status === 'approved')) {
      if (sameResolvedPath(pose.file, source)) return `poses/${character.id}_${pose.slot}.png`
    }
  }
  return undefined
}

function looseStillRel(sourcePath: string, used: Map<string, string>): string {
  const base = basename(sourcePath) || 'still.bin'
  let rel = `library/backgrounds/${base}`
  const existing = used.get(rel)
  if (!existing || sameResolvedPath(existing, sourcePath)) return rel
  const ext = extname(base)
  const stem = ext ? base.slice(0, -ext.length) : base
  const tag = createHash('sha256').update(resolve(sourcePath)).digest('hex').slice(0, 8)
  rel = `library/backgrounds/${stem}-${tag}${ext}`
  return rel
}

/**
 * Package-relative path for a studio file. Library visuals/audio/fonts, poses,
 * and clips keep their standard export paths. Other shot stills (legacy
 * backgrounds/ copies, layer imagePath) go under library/backgrounds/.
 * Returns undefined when the source is missing.
 */
export function planExportFile(
  pipeline: AssetPipelineProject,
  gameId: string,
  dataDir: string,
  rawPath: string | undefined,
  usedLoose?: Map<string, string>
): ExportFilePlan | undefined {
  const raw = String(rawPath || '').trim()
  if (!raw) return undefined
  const source = resolveDataDirFile(raw, dataDir)
  if (!existsSync(source)) return undefined
  const mapped = findPackagedRelForSource(pipeline, gameId, source)
  const used = usedLoose || new Map<string, string>()
  const rel = mapped || looseStillRel(source, used)
  used.set(rel, source)
  return { source, rel }
}

function addPlan(files: ExportFilePlan[], seen: Set<string>, plan: ExportFilePlan | undefined): void {
  if (!plan || seen.has(plan.rel)) return
  seen.add(plan.rel)
  files.push(plan)
}

/** Pose and clip files already copied/hashed by the existing export loops. */
export function collectPoseAndClipFiles(pipeline: AssetPipelineProject, gameId: string): ExportFilePlan[] {
  const files: ExportFilePlan[] = []
  const seen = new Set<string>()
  for (const character of (pipeline.characters || []).filter((c) => c.gameId === gameId)) {
    for (const pose of (pipeline.poses || []).filter((p) => p.characterId === character.id && p.status === 'approved')) {
      addPlan(files, seen, { source: pose.file, rel: `poses/${character.id}_${pose.slot}.png` })
    }
  }
  for (const clip of pipeline.clips || []) {
    addPlan(files, seen, { source: clip.file, rel: `clips/${basename(clip.file)}` })
    if (clip.thumbnail) addPlan(files, seen, { source: clip.thumbnail, rel: `clips/${basename(clip.thumbnail)}` })
  }
  return files
}

function eachShotOfGame(pipeline: AssetPipelineProject, gameId: string, visit: (shot: StoryboardShot) => void): void {
  const boards = (pipeline.storyboards || []).filter((sb) => sb.gameId === gameId)
  for (const board of boards) {
    for (const shot of (pipeline.storyboardShots || []).filter((s) => board.shotIds.includes(s.id))) {
      visit(shot)
    }
  }
}

/** Shot-referenced stills that are not already in the library/pose/clip maps. */
export function collectShotStillFiles(
  pipeline: AssetPipelineProject,
  gameId: string,
  dataDir: string
): ExportFilePlan[] {
  const files: ExportFilePlan[] = []
  const seen = new Set<string>()
  const used = new Map<string, string>()
  const addRaw = (raw?: string) => addPlan(files, seen, planExportFile(pipeline, gameId, dataDir, raw, used))
  eachShotOfGame(pipeline, gameId, (shot) => {
    const bg = resolveShotBackgroundImagePath(shot, pipeline)
    if (bg.path) addRaw(bg.path)
    for (const key of shot.backgroundKeys || []) {
      const resolved = resolveBackgroundStillRefs(backgroundKeyRefs(key), pipeline, shot.id)
      if (resolved.path) addRaw(resolved.path)
    }
    for (const layer of shot.layers || []) {
      if (layer.imagePath) addRaw(layer.imagePath)
    }
  })
  return files
}

/** All files the v3 package should copy and hash (library + loose shot stills). */
export function collectPackagedFiles(
  pipeline: AssetPipelineProject,
  gameId: string,
  dataDir: string
): ExportFilePlan[] {
  const files: ExportFilePlan[] = []
  const seen = new Set<string>()
  for (const plan of [...collectLibraryFiles(pipeline, gameId), ...collectShotStillFiles(pipeline, gameId, dataDir)]) {
    addPlan(files, seen, plan)
  }
  return files
}

export function packagedRelSet(
  pipeline: AssetPipelineProject,
  gameId: string,
  dataDir: string
): Set<string> {
  return new Set(
    [
      ...collectPackagedFiles(pipeline, gameId, dataDir),
      ...collectPoseAndClipFiles(pipeline, gameId)
    ].map((plan) => plan.rel)
  )
}

function missingOrUnpackaged(
  label: string,
  raw: string | undefined,
  pipeline: AssetPipelineProject,
  gameId: string,
  dataDir: string,
  packaged: Set<string>,
  used: Map<string, string>
): string | undefined {
  const value = String(raw || '').trim()
  if (!value) return undefined
  const source = resolveDataDirFile(value, dataDir)
  if (!existsSync(source)) {
    return `${label}: referenced file is missing (${value})`
  }
  const plan = planExportFile(pipeline, gameId, dataDir, value, used)
  if (!plan || !packaged.has(plan.rel)) {
    return `${label}: referenced file was not packaged (${value})`
  }
  return undefined
}

/**
 * Export errors for shot-referenced files that are missing on disk or not in
 * the packaged file set. Does not write studio.json.
 */
/** Convert a studio time in seconds to a whole millisecond value. */
export function secToMs(sec: number): number {
  return Math.round(Number(sec) * 1000)
}

/**
 * Map a shot's studio audioTrack to the export shape: audioAssetId plus
 * millisecond timings. Blocks keep their authored role (`music` | `sfx`).
 */
export function shotAudioTrackForExport(
  shot: StoryboardShot,
  pipeline: AssetPipelineProject,
  gameId: string
): ExportManifestAudioBlock[] {
  const blocks: ExportManifestAudioBlock[] = []
  for (const block of shot.audioTrack || []) {
    const asset = (pipeline.audioAssets || []).find((a) => a.id === block.audioId && a.gameId === gameId)
    const row: ExportManifestAudioBlock = {
      id: block.id,
      audioAssetId: block.audioId,
      role: block.role,
      startMs: secToMs(block.t),
      durationMs: secToMs(block.durationSec),
      volume: block.volume,
      loop: block.loop,
      sourceInMs: secToMs(block.sourceInSec),
      sourceOutMs: secToMs(block.sourceOutSec),
      fadeInMs: secToMs(block.fadeInSec),
      fadeOutMs: secToMs(block.fadeOutSec)
    }
    if (asset?.file) row.audioFile = libraryRel('audio', asset.id, asset.file)
    blocks.push(row)
  }
  return blocks
}

/**
 * Map a shot's studio callouts to `storyboards[].shots[].callouts[]` in read
 * order (the array order): `order` equals the array index, display text and tail
 * layer are resolved, keys are in canonical (sorted) order. Captions carry no tail fields.
 */
export function shotCalloutsForExport(
  shot: StoryboardShot,
  pipeline: AssetPipelineProject,
  gameId: string
): ExportManifestCallout[] {
  const rows: ExportManifestCallout[] = []
  for (const [index, callout] of (shot.callouts || []).entries()) {
    const dialogueId = callout.dialogueId
      ? findCalloutDialogue(pipeline, gameId, callout.dialogueId)?.id || callout.dialogueId
      : undefined
    const row: Record<string, unknown> = {
      anchor: { x: callout.anchor.x, y: callout.anchor.y },
      dialogueId,
      fontRef: callout.fontRef,
      id: callout.id,
      kind: callout.kind,
      lineId: dialogueId ? callout.lineId : undefined,
      order: index,
      paletteRef: callout.paletteRef,
      speakerCharacterId: callout.speakerCharacterId,
      styleKey: callout.styleKey,
      text: calloutDisplayText(callout, pipeline, gameId)
    }
    if (callout.kind !== 'caption') {
      const tail = resolveCalloutTail(callout, shot)
      if (tail && !('error' in tail)) {
        row.tailLayerId = tail.layer.id
        row.tailTargetId = callout.tailTargetId
        row.tailTargetKind = tail.kind
      }
    }
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(row).sort()) {
      if (row[key] !== undefined) sorted[key] = row[key]
    }
    rows.push(sorted as unknown as ExportManifestCallout)
  }
  return rows
}

/** Export lint for shot callouts: refs resolve and fields are valid. */
export function lintShotCallouts(pipeline: AssetPipelineProject, gameId: string, result: V3ValidationResult): void {
  eachShotOfGame(pipeline, gameId, (shot) => {
    for (const callout of shot.callouts || []) {
      const path = `storyboards.shots.${shot.id}.callouts.${callout.id}`
      for (const issue of calloutIssues(callout, pipeline, shot, path)) {
        addCheck(result.checks, result.errors, result.warnings, `callout:${issue.path}`, issue.level, `${issue.path}: ${issue.message}`)
      }
    }
  })
}

export function lintPackagedShotMedia(
  pipeline: AssetPipelineProject,
  gameId: string,
  dataDir: string,
  result: V3ValidationResult
): void {
  const packaged = packagedRelSet(pipeline, gameId, dataDir)
  const used = new Map<string, string>()
  const fail = (message: string) => {
    addCheck(result.checks, result.errors, result.warnings, `packaged:${message}`, 'error', message)
  }

  eachShotOfGame(pipeline, gameId, (shot) => {
    const pathLabel = `storyboards.shots.${shot.id}`
    const bg = resolveShotBackgroundImagePath(shot, pipeline)
    if (shot.backgroundVisualAssetId || shot.backgroundImage) {
      if (bg.error) fail(`${pathLabel}.backgroundFile: ${bg.error}`)
      else if (!bg.path) fail(`${pathLabel}.backgroundFile: background still did not resolve to a file`)
      else {
        const err = missingOrUnpackaged(`${pathLabel}.backgroundFile`, bg.path, pipeline, gameId, dataDir, packaged, used)
        if (err) fail(err)
      }
    }
    for (const key of shot.backgroundKeys || []) {
      const resolved = resolveBackgroundStillRefs(backgroundKeyRefs(key), pipeline, shot.id)
      const keyLabel = `${pathLabel}.backgroundKeys.${key.id}`
      if (key.backgroundVisualAssetId || key.backgroundImage) {
        if (resolved.error) fail(`${keyLabel}.backgroundFile: ${resolved.error}`)
        else if (!resolved.path) fail(`${keyLabel}.backgroundFile: background still did not resolve to a file`)
        else {
          const err = missingOrUnpackaged(`${keyLabel}.backgroundFile`, resolved.path, pipeline, gameId, dataDir, packaged, used)
          if (err) fail(err)
        }
      }
    }
    if (shot.backgroundClipId) {
      const clip = (pipeline.clips || []).find((c) => c.id === shot.backgroundClipId)
      if (!clip) fail(`${pathLabel}.backgroundClipId: clip '${shot.backgroundClipId}' was not found`)
      else {
        const err = missingOrUnpackaged(`${pathLabel}.backgroundClipId`, clip.file, pipeline, gameId, dataDir, packaged, used)
        if (err) fail(err)
      }
    }
    for (const block of shot.clipTrack || []) {
      const clip = (pipeline.clips || []).find((c) => c.id === block.clipId)
      const label = `${pathLabel}.clipTrack.${block.id}`
      if (!clip) fail(`${label}: clip '${block.clipId}' was not found`)
      else {
        const err = missingOrUnpackaged(label, clip.file, pipeline, gameId, dataDir, packaged, used)
        if (err) fail(err)
      }
    }
    for (const layer of shot.layers || []) {
      const label = `${pathLabel}.layers.${layer.id}`
      if (layer.imagePath) {
        const err = missingOrUnpackaged(`${label}.imagePath`, layer.imagePath, pipeline, gameId, dataDir, packaged, used)
        if (err) fail(err)
      }
      if (layer.clipId) {
        const clip = (pipeline.clips || []).find((c) => c.id === layer.clipId)
        if (!clip) fail(`${label}.clipId: clip '${layer.clipId}' was not found`)
        else {
          const err = missingOrUnpackaged(`${label}.clipFile`, clip.file, pipeline, gameId, dataDir, packaged, used)
          if (err) fail(err)
        }
      }
      if (layer.poseId) {
        const pose = (pipeline.poses || []).find((p) => p.id === layer.poseId)
        if (!pose) fail(`${label}.poseId: pose '${layer.poseId}' was not found`)
        else if (pose.status !== 'approved' || !pose.file) {
          fail(`${label}.poseFile: pose '${layer.poseId}' is not an approved packaged pose`)
        } else {
          const err = missingOrUnpackaged(`${label}.poseFile`, pose.file, pipeline, gameId, dataDir, packaged, used)
          if (err) fail(err)
        }
      }
      if (layer.visualAssetId) {
        const asset = (pipeline.visualAssets || []).find((a) => a.id === layer.visualAssetId)
        if (!asset || asset.gameId !== gameId) {
          fail(`${label}.visualAssetId: visual asset '${layer.visualAssetId}' was not found`)
        } else {
          const raw = asset.image ||
            (pipeline.assetStates || []).find((s) => s.assetId === asset.id && (!layer.assetStateId || s.id === layer.assetStateId))?.file
          if (!raw) fail(`${label}.visualAssetId: visual asset '${asset.name}' has no packaged image`)
          else {
            const err = missingOrUnpackaged(`${label}.visualAssetId`, raw, pipeline, gameId, dataDir, packaged, used)
            if (err) fail(err)
          }
        }
      }
    }
    for (const block of shot.audioTrack || []) {
      const audio = (pipeline.audioAssets || []).find((a) => a.id === block.audioId && a.gameId === gameId)
      const label = `${pathLabel}.audioTrack.${block.id}`
      if (!audio) {
        fail(`${label}: audioAssetId '${block.audioId}' was not found in exported audioAssets`)
      } else {
        const err = missingOrUnpackaged(label, audio.file, pipeline, gameId, dataDir, packaged, used)
        if (err) fail(err)
      }
    }
  })
}


function visualForExport(asset: VisualAsset, pipeline: AssetPipelineProject): ExportManifestVisualAsset {
  const states = (pipeline.assetStates || [])
    .filter((s) => s.assetId === asset.id)
    .map((s) => ({
      id: s.id,
      name: s.name,
      file: s.file ? libraryRel('visuals', `${asset.id}_${s.id}`, s.file) : s.file,
      sha256: s.file ? sha256File(s.file) : undefined
    }))
  const image = asset.image ? libraryRel('visuals', asset.id, asset.image) : undefined
  const out: ExportManifestVisualAsset = {
    id: asset.id,
    name: asset.name,
    category: asset.category,
    defaultStateId: asset.defaultStateId,
    image,
    sha256: asset.image ? sha256File(asset.image) : undefined,
    pixelSize: asset.pixelSize,
    states: states.length > 0 ? states : undefined
  }
  if (asset.key) out.key = asset.key
  return out
}

function audioForExport(asset: AudioAsset): ExportManifestAudioAsset {
  return {
    id: asset.id,
    name: asset.name,
    kind: asset.kind,
    file: libraryRel('audio', asset.id, asset.file),
    sha256: sha256File(asset.file),
    durationSec: asset.durationSec
  }
}

function fontForExport(font: Font): ExportManifestFont {
  const out: ExportManifestFont = {
    id: font.id,
    name: font.name,
    family: font.family,
    source: font.source
  }
  if (font.fallback) out.fallback = font.fallback
  if (font.weight) out.weight = font.weight
  if (font.style) out.style = font.style
  if (font.file) {
    out.file = libraryRel('fonts', font.id, font.file)
    out.sha256 = sha256File(font.file)
  }
  return out
}

export function buildV3Collections(pipeline: AssetPipelineProject, game: Game, dataDir?: string): {
  settings?: ExportManifestGameSettings
  difficultyProfiles?: AssetPipelineProject['difficultyProfiles']
  worlds?: AssetPipelineProject['worlds']
  stages?: AssetPipelineProject['stages']
  regions?: AssetPipelineProject['regions']
  encounters?: AssetPipelineProject['encounters']
  enemies?: AssetPipelineProject['enemies']
  attackTables?: AssetPipelineProject['attackTables']
  npcs?: AssetPipelineProject['npcs']
  dialogues?: AssetPipelineProject['dialogues']
  flags?: GameFlag[]
  triggers?: AssetPipelineProject['triggers']
  revealTokens?: AssetPipelineProject['revealTokens']
  shards?: AssetPipelineProject['shards']
  shardSets?: AssetPipelineProject['shardSets']
  revealTokenRules?: ExportManifestRevealTokenRules
  tuningProfiles?: AssetPipelineProject['gameDefinitions'][number]['tuningProfiles']
  scenes?: ExportManifestScene[]
  visualAssets?: ExportManifestVisualAsset[]
  audioAssets?: ExportManifestAudioAsset[]
  fonts?: ExportManifestFont[]
  noiseProfiles?: AssetPipelineProject['noiseProfiles']
  themeSlots?: AssetPipelineProject['gameDefinitions'][number]['themeSlots']
} {
  const gameId = game.id
  const inGame = <T extends { gameId: string }>(rows: T[] | undefined): T[] =>
    (rows || []).filter((r) => r.gameId === gameId)

  const definition = (pipeline.gameDefinitions || []).find((d) => d.gameId === gameId)
  const scenes: ExportManifestScene[] = inGame(pipeline.scenes).map((s) => {
    const row: ExportManifestScene = { id: s.id, name: s.name }
    if (s.key) row.key = s.key
    if (s.storyboardId) row.storyboardId = s.storyboardId
    return row
  })

  return rewriteExportRefs(pipeline, gameId, {
    settings: buildSettings(game, pipeline),
    difficultyProfiles: inGame(pipeline.difficultyProfiles),
    worlds: inGame(pipeline.worlds).map((w) => stampWorldMapNodesForExport(pipeline, w)),
    stages: inGame(pipeline.stages),
    regions: inGame(pipeline.regions),
    encounters: inGame(pipeline.encounters).map((enc) => withExportedAssetSlots(stampCommBoardExportFields(pipeline, enc))),
    enemies: inGame(pipeline.enemies),
    attackTables: inGame(pipeline.attackTables),
    npcs: inGame(pipeline.npcs),
    dialogues: inGame(pipeline.dialogues),
    flags: inGame(pipeline.flags),
    triggers: inGame(pipeline.triggers),
    revealTokens: inGame(pipeline.revealTokens),
    shards: inGame(pipeline.shards).map((shard) => exportShardRecord(pipeline, shard)),
    shardSets: inGame(pipeline.shardSets).map((set) => {
      const rec = { ...set }
      if (!rec.sequence || rec.sequence.length === 0) {
        rec.sequence = defaultSetSequence(set, inGame(pipeline.shards))
      }
      return rec
    }),
    revealTokenRules: DEFAULT_REVEAL_TOKEN_RULES,
    tuningProfiles: definition?.tuningProfiles,
    scenes: scenes.length > 0 ? scenes : undefined,
    visualAssets: listExportVisualAssets(pipeline, gameId, dataDir),
    noiseProfiles: inGame(pipeline.noiseProfiles),
    themeSlots: definition?.themeSlots,
    audioAssets: inGame(pipeline.audioAssets).map(audioForExport),
    fonts: inGame(pipeline.fonts).map(fontForExport)
  })
}

export function omitEmptyCollections<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue
    if (Array.isArray(v) && v.length === 0) continue
    out[k] = v
  }
  return out as T
}

