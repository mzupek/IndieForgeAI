/**
 * Encounter asset slots: a data-driven slot template on a module
 * (`modules[].assetSlotSpecs`) and id bindings on an encounter
 * (`encounters[].assetSlots`). All 2D (images and audio). Game-agnostic: slot
 * keys come from data; only the default template for the built-in `hover_test`
 * module is seeded. Bindings hold ids, never file paths. Empty slots are
 * warnings, not errors. Not part of contentHash (ids only; the referenced files
 * are already hashed via visualAssets / audioAssets / poses).
 */

import type {
  AssetPipelineProject,
  AssetSlotBind,
  AssetSlotSpec,
  Encounter,
  EncounterArraySlotItem,
  EncounterAssetSlot,
  EncounterAudioSlot,
  EncounterCharacterSlot,
  EncounterVisualSlot,
  Game,
  GameEncounterModule,
  GameShard
} from '../types/assetPipeline'
import { errorIssue, warningIssue, type ContentIssue, type NamedUser } from '../worldContent/issues'
import { findRecord } from '../story/conditions'
import { resolveCharacterRef, resolveVisualAssetRef } from '../enemies/validate'
import { resolveAudioRef } from '../attackTables/validate'
import { assertKnownPoseSlot, isKnownPoseSlot } from './poseSlots'
import { shardSetsOf, shardsOf } from '../story/shards'

export const ASSET_SLOT_KEY_RE = /^[a-z][A-Za-z0-9_]*$/
export const ASSET_SLOT_BINDS: AssetSlotBind[] = ['visual', 'audio', 'character', 'array']
export const DEFAULT_ICON_SIZE = 256
const HOVER_MODULE_ID = 'hover_test'

function visualSpec(key: string, label: string, extra: Partial<AssetSlotSpec> = {}): AssetSlotSpec {
  return { key, label, bind: 'visual', ...extra }
}
function sfxSpec(key: string, label: string): AssetSlotSpec {
  return { key, label, bind: 'audio', audioKind: 'sfx' }
}
function musicSpec(key: string, label: string): AssetSlotSpec {
  return { key, label, bind: 'audio', audioKind: 'music' }
}

/** Default slot template for the built-in hover module. Authors can replace it with their own specs. */
export const DEFAULT_HOVER_ASSET_SLOT_SPECS: AssetSlotSpec[] = [
  visualSpec('road', 'Road'),
  { key: 'backdrop', label: 'Backdrop layers (back to front)', bind: 'array', parallax: true },
  visualSpec('laneMarking', 'Lane marking', { required: false }),
  {
    key: 'rider',
    label: 'Rider',
    bind: 'character',
    poses: ['ride', 'leanLeft', 'leanRight', 'jump', 'duck']
  },
  {
    key: 'shardSymbols',
    label: 'Shard symbols',
    bind: 'array',
    icon: true,
    iconSize: DEFAULT_ICON_SIZE,
    minCount: 5,
    fallback: 'shards'
  },
  visualSpec('obstacleLow', 'Low obstacle'),
  visualSpec('obstacleHigh', 'High obstacle'),
  visualSpec('laneBlock', 'Lane block'),
  visualSpec('buttonLeft', 'Button left', { states: ['normal', 'pressed'] }),
  visualSpec('buttonRight', 'Button right', { states: ['normal', 'pressed'] }),
  visualSpec('buttonJump', 'Button jump', { states: ['normal', 'pressed'] }),
  visualSpec('buttonDuck', 'Button duck', { states: ['normal', 'pressed'] }),
  visualSpec('heartsHud', 'Hearts HUD', { states: ['full', 'half', 'empty'], fallback: 'themeSlot:hearts_hud' }),
  visualSpec('patternEchoButton', 'Pattern echo button', { states: ['ready', 'used'] }),
  visualSpec('approachShard', 'Approach shard'),
  visualSpec('commFrame', 'Comm frame', { fallback: 'themeSlot:wrist_comm_hud' }),
  visualSpec('padFace', 'Pad face', { states: ['normal', 'lit', 'correct'] }),
  visualSpec('mentorPortrait', 'Mentor portrait', { required: false }),
  sfxSpec('jump', 'SFX jump'),
  sfxSpec('duck', 'SFX duck'),
  sfxSpec('laneSwitch', 'SFX lane switch'),
  sfxSpec('shardPickup', 'SFX shard pickup'),
  sfxSpec('debrisHit', 'SFX debris hit'),
  sfxSpec('runClear', 'SFX run clear'),
  sfxSpec('runFail', 'SFX run fail'),
  sfxSpec('padTap', 'SFX pad tap'),
  sfxSpec('lockInSuccess', 'SFX lock-in success'),
  sfxSpec('lockInFail', 'SFX lock-in fail'),
  sfxSpec('patternEcho', 'SFX pattern echo'),
  sfxSpec('approachShardPickup', 'SFX approach shard pickup'),
  musicSpec('hoverLoop', 'Music hover loop'),
  musicSpec('approachLoop', 'Music approach loop'),
  musicSpec('lockInSting', 'Music lock-in sting'),
  musicSpec('encounterStartSting', 'Music encounter start sting')
]

export function cloneSlotSpec(spec: AssetSlotSpec): AssetSlotSpec {
  return {
    ...spec,
    states: spec.states ? [...spec.states] : undefined,
    poses: spec.poses ? [...spec.poses] : undefined
  } as AssetSlotSpec
}

function stripUndefined<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v
  return out as T
}

/** Seeded default template for a module id, or undefined when the module has none. */
export function defaultAssetSlotSpecs(moduleId: string | undefined): AssetSlotSpec[] | undefined {
  if (String(moduleId || '').trim() === HOVER_MODULE_ID) {
    return DEFAULT_HOVER_ASSET_SLOT_SPECS.map((s) => stripUndefined(cloneSlotSpec(s)))
  }
  return undefined
}

/** The module's own specs, else the seeded default for its id, else []. Read-only; never writes the studio. */
export function effectiveAssetSlotSpecs(mod: GameEncounterModule | undefined | null): AssetSlotSpec[] {
  if (!mod) return []
  if (Array.isArray(mod.assetSlotSpecs)) return mod.assetSlotSpecs
  return defaultAssetSlotSpecs(mod.id) || []
}

export function findSlotSpec(specs: AssetSlotSpec[], key: string): AssetSlotSpec | undefined {
  return specs.find((s) => s.key === key)
}

function stringList(raw: unknown, label: string): string[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) throw new Error(`${label} must be an array of strings`)
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const v = String(item ?? '').trim()
    if (!v) throw new Error(`${label} must not contain empty names`)
    if (seen.has(v.toLowerCase())) throw new Error(`${label} has duplicate '${v}'`)
    seen.add(v.toLowerCase())
    out.push(v)
  }
  return out.length ? out : undefined
}

/** Validate and normalize module slot specs. Throws on the first problem. */
export function normalizeAssetSlotSpecs(raw: unknown, moduleId: string): AssetSlotSpec[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) throw new Error(`Module '${moduleId}' assetSlotSpecs must be an array`)
  const seen = new Set<string>()
  const out: AssetSlotSpec[] = []
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i] as Record<string, unknown>
    const where = `Module '${moduleId}' assetSlotSpecs[${i}]`
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error(`${where} must be an object`)
    const key = String(r.key ?? '').trim()
    if (!ASSET_SLOT_KEY_RE.test(key)) {
      throw new Error(`${where}.key must start with a lowercase letter and use only letters, digits and _ (got '${key}')`)
    }
    if (seen.has(key)) throw new Error(`${where}.key '${key}' is duplicated`)
    seen.add(key)
    const label = String(r.label ?? '').trim() || key
    const bind = String(r.bind ?? '') as AssetSlotBind
    if (!ASSET_SLOT_BINDS.includes(bind)) {
      throw new Error(`${where}.bind must be one of ${ASSET_SLOT_BINDS.join(', ')} (got '${r.bind}')`)
    }
    const spec: AssetSlotSpec = { key, label, bind }
    const states = stringList(r.states, `${where}.states`)
    if (states) {
      if (bind !== 'visual' && bind !== 'array') throw new Error(`${where}.states only applies to visual or array slots`)
      spec.states = states
    }
    const poses = stringList(r.poses, `${where}.poses`)
    if (poses) {
      if (bind !== 'character') throw new Error(`${where}.poses only applies to character slots`)
      spec.poses = poses
    }
    if (r.minCount !== undefined && r.minCount !== null) {
      const n = Number(r.minCount)
      if (bind !== 'array') throw new Error(`${where}.minCount only applies to array slots`)
      if (!Number.isInteger(n) || n < 0) throw new Error(`${where}.minCount must be an integer >= 0`)
      spec.minCount = n
    }
    if (r.required !== undefined && r.required !== null) {
      if (typeof r.required !== 'boolean') throw new Error(`${where}.required must be true or false`)
      spec.required = r.required
    }
    if (r.fallback !== undefined && r.fallback !== null && String(r.fallback).trim()) {
      const fb = String(r.fallback).trim()
      if (fb !== 'shards' && !/^themeSlot:[A-Za-z0-9_]+$/.test(fb)) {
        throw new Error(`${where}.fallback must be 'shards' or 'themeSlot:<key>' (got '${fb}')`)
      }
      if (fb === 'shards' && bind !== 'array') throw new Error(`${where}.fallback 'shards' only applies to array slots`)
      spec.fallback = fb
    }
    if (r.audioKind !== undefined && r.audioKind !== null) {
      if (bind !== 'audio') throw new Error(`${where}.audioKind only applies to audio slots`)
      if (r.audioKind !== 'music' && r.audioKind !== 'sfx') throw new Error(`${where}.audioKind must be music or sfx`)
      spec.audioKind = r.audioKind
    }
    if (r.icon !== undefined && r.icon !== null) {
      if (bind !== 'array') throw new Error(`${where}.icon only applies to array slots`)
      if (typeof r.icon !== 'boolean') throw new Error(`${where}.icon must be true or false`)
      if (r.icon) spec.icon = true
    }
    if (r.iconSize !== undefined && r.iconSize !== null) {
      const n = Number(r.iconSize)
      if (!Number.isInteger(n) || n <= 0) throw new Error(`${where}.iconSize must be a positive integer`)
      spec.iconSize = n
    }
    if (r.parallax !== undefined && r.parallax !== null) {
      if (bind !== 'array') throw new Error(`${where}.parallax only applies to array slots`)
      if (typeof r.parallax !== 'boolean') throw new Error(`${where}.parallax must be true or false`)
      if (r.parallax) spec.parallax = true
    }
    out.push(spec)
  }
  return out
}

// ---------- bindings: structural parse (content apply / JSON) ----------

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function str(v: unknown): string | undefined {
  const s = typeof v === 'string' ? v.trim() : ''
  return s || undefined
}

/** Structural parse of one binding against its spec. Pushes errors; ids are not resolved here. */
export function parseSlotBinding(
  spec: AssetSlotSpec,
  raw: unknown,
  path: string,
  issues: ContentIssue[]
): EncounterAssetSlot | undefined {
  if (spec.bind === 'array') {
    if (!Array.isArray(raw)) {
      issues.push(errorIssue(path, `Slot '${spec.key}' is an array slot: expected a list of { visualAssetId }`))
      return undefined
    }
    const items: EncounterArraySlotItem[] = []
    raw.forEach((r, i) => {
      const p = `${path}[${i}]`
      if (!isObj(r) || !str(r.visualAssetId)) {
        issues.push(errorIssue(p, 'Array item needs a visualAssetId'))
        return
      }
      const item: EncounterArraySlotItem = { visualAssetId: str(r.visualAssetId)! }
      if (r.iconVisualAssetId !== undefined && r.iconVisualAssetId !== null && r.iconVisualAssetId !== '') {
        if (!spec.icon) issues.push(errorIssue(`${p}.iconVisualAssetId`, `Slot '${spec.key}' does not take icons`))
        else if (str(r.iconVisualAssetId)) item.iconVisualAssetId = str(r.iconVisualAssetId)
        else issues.push(errorIssue(`${p}.iconVisualAssetId`, 'iconVisualAssetId must be a string'))
      }
      if (r.parallax !== undefined && r.parallax !== null && r.parallax !== '') {
        const n = Number(r.parallax)
        if (!spec.parallax) issues.push(errorIssue(`${p}.parallax`, `Slot '${spec.key}' does not take parallax`))
        else if (!Number.isFinite(n) || n < 0 || n > 1) {
          issues.push(errorIssue(`${p}.parallax`, `parallax must be a number from 0 to 1, got '${r.parallax}'`))
        } else item.parallax = n
      } else if (spec.parallax) {
        issues.push(errorIssue(`${p}.parallax`, `Slot '${spec.key}' needs parallax (0 to 1) on every item`))
      }
      items.push(item)
    })
    return items
  }
  if (!isObj(raw)) {
    issues.push(errorIssue(path, `Slot '${spec.key}' expects an object binding`))
    return undefined
  }
  if (spec.bind === 'visual') {
    const id = str(raw.visualAssetId)
    if (!id) {
      issues.push(errorIssue(`${path}.visualAssetId`, `Slot '${spec.key}' needs a visualAssetId`))
      return undefined
    }
    const out: EncounterVisualSlot = { visualAssetId: id }
    if (raw.stateIds !== undefined && raw.stateIds !== null) {
      if (!Array.isArray(raw.stateIds) || raw.stateIds.some((s) => !str(s))) {
        issues.push(errorIssue(`${path}.stateIds`, 'stateIds must be a list of state ids'))
      } else if (raw.stateIds.length) out.stateIds = raw.stateIds.map((s) => String(s).trim())
    }
    return out
  }
  if (spec.bind === 'audio') {
    const id = str(raw.audioAssetId)
    if (!id) {
      issues.push(errorIssue(`${path}.audioAssetId`, `Slot '${spec.key}' needs an audioAssetId`))
      return undefined
    }
    return { audioAssetId: id } as EncounterAudioSlot
  }
  const characterId = str(raw.characterId)
  if (!characterId) {
    issues.push(errorIssue(`${path}.characterId`, `Slot '${spec.key}' needs a characterId`))
    return undefined
  }
  const poses: Record<string, string> = {}
  if (raw.poses !== undefined && raw.poses !== null) {
    if (!isObj(raw.poses)) issues.push(errorIssue(`${path}.poses`, 'poses must be an object of role -> pose slot key'))
    else {
      for (const [role, slot] of Object.entries(raw.poses)) {
        if (!str(slot)) issues.push(errorIssue(`${path}.poses.${role}`, 'pose slot key must be a string'))
        else poses[role] = String(slot).trim().toLowerCase()
      }
    }
  }
  return { characterId, poses } as EncounterCharacterSlot
}

/** Parse a whole `assetSlots` object against the module's specs. Unknown keys are errors. */
export function parseAssetSlots(
  specs: AssetSlotSpec[],
  raw: unknown,
  path: string,
  issues: ContentIssue[]
): Record<string, EncounterAssetSlot> | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (!isObj(raw)) {
    issues.push(errorIssue(path, 'assetSlots must be an object of slotKey -> binding'))
    return undefined
  }
  const out: Record<string, EncounterAssetSlot> = {}
  for (const [key, value] of Object.entries(raw)) {
    const spec = findSlotSpec(specs, key)
    if (!spec) {
      issues.push(errorIssue(`${path}.${key}`, `Unknown asset slot '${key}' for this module`))
      continue
    }
    const parsed = parseSlotBinding(spec, value, `${path}.${key}`, issues)
    if (parsed === undefined) continue
    if (Array.isArray(parsed) && parsed.length === 0) continue
    out[key] = parsed
  }
  return Object.keys(out).length ? out : undefined
}

// ---------- bindings: resolve from author input (CLI / UI) ----------

export interface SlotBindingInput {
  /** visual / array item: VisualAsset id, @key, key or name */
  asset?: string
  /** visual: state ids or names owned by the asset */
  states?: string[]
  /** audio: AudioAsset id or name */
  audio?: string
  /** character: Character id, @key or name */
  character?: string
  /** character: role -> pose slot key */
  poses?: Record<string, string>
  /** array item: icon VisualAsset ref */
  icon?: string
  /** array item: 0..1 */
  parallax?: number | string
}

function resolveStateIds(pipeline: AssetPipelineProject, assetId: string, names: string[]): string[] {
  const owned = (pipeline.assetStates || []).filter((s) => s.assetId === assetId)
  return names.map((raw) => {
    const v = raw.trim()
    const hit =
      owned.find((s) => s.id === v) ||
      owned.find((s) => s.name === v) ||
      owned.find((s) => s.name.toLowerCase() === v.toLowerCase())
    if (!hit) throw new Error(`Visual asset has no state '${v}'. States: ${owned.map((s) => s.name).join(', ') || '(none)'}`)
    return hit.id
  })
}

/**
 * Turn author input into a binding (or one array item) with every ref resolved to an id.
 * Throws a readable error on a bad ref, a state the asset lacks, or an unknown pose slot.
 */
export function buildSlotBinding(
  pipeline: AssetPipelineProject,
  gameId: string,
  spec: AssetSlotSpec,
  input: SlotBindingInput
): EncounterVisualSlot | EncounterAudioSlot | EncounterCharacterSlot | EncounterArraySlotItem {
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  const visual = (ref: string | undefined, label: string): string => {
    const r = resolveVisualAssetRef(pipeline, gameId, ref)
    if (r.error || !r.id) throw new Error(`${label}: ${r.error || 'not found'}`)
    return r.id
  }
  if (spec.bind === 'visual') {
    if (!input.asset) throw new Error(`Slot '${spec.key}' is a visual slot: pass --asset`)
    const id = visual(input.asset, 'asset')
    const out: EncounterVisualSlot = { visualAssetId: id }
    if (input.states?.length) out.stateIds = resolveStateIds(pipeline, id, input.states)
    return out
  }
  if (spec.bind === 'audio') {
    if (!input.audio) throw new Error(`Slot '${spec.key}' is an audio slot: pass --audio`)
    const r = resolveAudioRef(pipeline, gameId, input.audio)
    if (r.error || !r.id) throw new Error(`audio: ${r.error || 'not found'}`)
    return { audioAssetId: r.id }
  }
  if (spec.bind === 'character') {
    if (!input.character) throw new Error(`Slot '${spec.key}' is a character slot: pass --character`)
    const r = resolveCharacterRef(pipeline, gameId, input.character)
    if (r.error || !r.id || !r.character) throw new Error(`character: ${r.error || 'not found'}`)
    const poses: Record<string, string> = {}
    for (const [role, slot] of Object.entries(input.poses || {})) {
      poses[role] = assertKnownPoseSlot(slot, game, r.character)
    }
    return { characterId: r.id, poses }
  }
  if (!input.asset) throw new Error(`Slot '${spec.key}' is an array slot: pass --asset`)
  const item: EncounterArraySlotItem = { visualAssetId: visual(input.asset, 'asset') }
  if (input.icon) {
    if (!spec.icon) throw new Error(`Slot '${spec.key}' does not take an icon`)
    item.iconVisualAssetId = visual(input.icon, 'icon')
  }
  if (spec.parallax) {
    if (input.parallax === undefined || input.parallax === '') {
      throw new Error(`Slot '${spec.key}' needs --parallax (0 to 1)`)
    }
    const n = Number(input.parallax)
    if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error(`parallax must be a number from 0 to 1, got '${input.parallax}'`)
    item.parallax = n
  } else if (input.parallax !== undefined && input.parallax !== '') {
    throw new Error(`Slot '${spec.key}' does not take parallax`)
  }
  return item
}

// ---------- fallbacks ----------

export interface ShardSymbolEntry {
  shardId: string
  shardName: string
  symbolAssetId?: string
}

/**
 * The runtime fallback for a `shards` slot: shards in lock-in set order (sets in
 * `lockInSetIds` order, shards in each set's `shardIds` order, first use wins),
 * else every game shard by `padIndex`. Read-only.
 */
export function resolveShardSymbolFallback(pipeline: AssetPipelineProject, encounter: Encounter): ShardSymbolEntry[] {
  const shards = shardsOf(pipeline, encounter.gameId)
  const sets = shardSetsOf(pipeline, encounter.gameId)
  const ordered: GameShard[] = []
  const seen = new Set<string>()
  for (const setRef of encounter.lockInSetIds || []) {
    const set = findRecord(sets, setRef, encounter.gameId)
    if (!set) continue
    for (const shardId of set.shardIds || []) {
      if (seen.has(shardId)) continue
      const shard = shards.find((s) => s.id === shardId)
      if (!shard) continue
      seen.add(shardId)
      ordered.push(shard)
    }
  }
  const list = ordered.length ? ordered : [...shards].sort((a, b) => a.padIndex - b.padIndex)
  return list.map((s) => ({ shardId: s.id, shardName: s.name, symbolAssetId: s.symbolAssetId }))
}

function gameThemeSlotKeys(pipeline: AssetPipelineProject, gameId: string): Set<string> {
  const keys = new Set<string>()
  for (const def of pipeline.gameDefinitions || []) {
    if (def.gameId !== gameId) continue
    for (const slot of def.themeSlots || []) if (slot.key) keys.add(slot.key)
  }
  return keys
}

export interface SlotFallbackStatus {
  /** true when the fallback covers the slot, false when it does not, undefined when there is no fallback */
  ok?: boolean
  detail?: string
}

export function slotFallbackStatus(
  pipeline: AssetPipelineProject,
  encounter: Encounter,
  spec: AssetSlotSpec
): SlotFallbackStatus {
  if (!spec.fallback) return {}
  if (spec.fallback === 'shards') {
    const withArt = resolveShardSymbolFallback(pipeline, encounter).filter((s) => s.symbolAssetId).length
    const need = spec.minCount ?? 1
    return {
      ok: withArt >= need,
      detail: `${withArt} of ${need}${spec.minCount ? '+' : ''} shard symbol(s) via shards[].symbolAssetId`
    }
  }
  const key = spec.fallback.slice('themeSlot:'.length)
  const has = gameThemeSlotKeys(pipeline, encounter.gameId).has(key)
  return { ok: has, detail: has ? `theme slot '${key}'` : `theme slot '${key}' is not defined` }
}

// ---------- lint ----------

function inGame<T extends { gameId: string }>(rows: T[] | undefined, gameId: string): T[] {
  return (rows || []).filter((r) => r.gameId === gameId)
}

function moduleOf(game: Game | undefined, moduleId: string): GameEncounterModule | undefined {
  return (game?.settings?.modules || []).find((m) => m.id === moduleId)
}

/** Specs that apply to an encounter (its module's own or seeded default). */
export function encounterSlotSpecs(pipeline: AssetPipelineProject, encounter: Pick<Encounter, 'gameId' | 'moduleId'>): AssetSlotSpec[] {
  const game = (pipeline.games || []).find((g) => g.id === encounter.gameId)
  const mod = moduleOf(game, encounter.moduleId)
  if (mod) return effectiveAssetSlotSpecs(mod)
  return defaultAssetSlotSpecs(encounter.moduleId) || []
}

function expectedStateWarnings(
  pipeline: AssetPipelineProject,
  assetId: string,
  expected: string[] | undefined,
  path: string,
  issues: ContentIssue[]
): void {
  if (!expected?.length) return
  const owned = (pipeline.assetStates || []).filter((s) => s.assetId === assetId)
  for (const name of expected) {
    const found = owned.some((s) => s.name.toLowerCase() === name.toLowerCase() || s.id === name)
    if (!found) issues.push(warningIssue(path, `Visual asset has no '${name}' state (expected by this slot)`))
  }
}

function iconSizeWarning(
  pipeline: AssetPipelineProject,
  iconId: string,
  size: number,
  path: string,
  issues: ContentIssue[]
): void {
  const asset = (pipeline.visualAssets || []).find((a) => a.id === iconId)
  const px = asset?.pixelSize
  if (px && (px.width !== size || px.height !== size)) {
    issues.push(warningIssue(path, `Icon is ${px.width}x${px.height}, expected ${size}x${size}`))
  }
}

export interface AssetSlotLintOptions {
  /** Add the empty-required-slot summary warning (export). Off for edit-time validation. */
  includeEmpty?: boolean
}

/** Lint an encounter's asset slots. Reference problems are errors; empty or short slots are warnings. */
export function lintEncounterAssetSlots(
  pipeline: AssetPipelineProject,
  encounter: Encounter,
  path = 'encounter',
  options: AssetSlotLintOptions = {}
): ContentIssue[] {
  const issues: ContentIssue[] = []
  const gameId = encounter.gameId
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  const specs = encounterSlotSpecs(pipeline, encounter)
  const slots = encounter.assetSlots || {}
  const visuals = inGame(pipeline.visualAssets, gameId)

  const visualOk = (id: string | undefined, p: string): boolean => {
    if (!id) {
      issues.push(errorIssue(p, 'Visual asset id is required'))
      return false
    }
    if (visuals.some((a) => a.id === id)) return true
    const other = (pipeline.visualAssets || []).find((a) => a.id === id)
    issues.push(
      errorIssue(p, other ? `Visual asset '${other.name}' belongs to another game` : `Visual asset '${id}' was not found`)
    )
    return false
  }

  for (const [key, binding] of Object.entries(slots)) {
    const p = `${path}.assetSlots.${key}`
    const spec = findSlotSpec(specs, key)
    if (!spec) {
      issues.push(errorIssue(p, `Unknown asset slot '${key}' for module '${encounter.moduleId}'`))
      continue
    }
    if (spec.bind === 'array') {
      if (!Array.isArray(binding)) {
        issues.push(errorIssue(p, `Slot '${key}' is an array slot`))
        continue
      }
      binding.forEach((item, i) => {
        const ip = `${p}[${i}]`
        if (!visualOk(item?.visualAssetId, `${ip}.visualAssetId`)) return
        if (item.iconVisualAssetId !== undefined) {
          if (!spec.icon) issues.push(errorIssue(`${ip}.iconVisualAssetId`, `Slot '${key}' does not take icons`))
          else if (visualOk(item.iconVisualAssetId, `${ip}.iconVisualAssetId`)) {
            iconSizeWarning(pipeline, item.iconVisualAssetId, spec.iconSize ?? DEFAULT_ICON_SIZE, `${ip}.iconVisualAssetId`, issues)
          }
        }
        if (spec.parallax) {
          const n = item.parallax
          if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1) {
            issues.push(errorIssue(`${ip}.parallax`, 'parallax must be a number from 0 to 1'))
          }
        } else if (item.parallax !== undefined) {
          issues.push(errorIssue(`${ip}.parallax`, `Slot '${key}' does not take parallax`))
        }
        expectedStateWarnings(pipeline, item.visualAssetId, spec.states, ip, issues)
      })
      if (spec.minCount !== undefined && binding.length < spec.minCount) {
        issues.push(warningIssue(p, `Slot '${key}' has ${binding.length} item(s); at least ${spec.minCount} expected`))
      }
      continue
    }
    if (Array.isArray(binding) || !binding || typeof binding !== 'object') {
      issues.push(errorIssue(p, `Slot '${key}' expects a ${spec.bind} binding`))
      continue
    }
    if (spec.bind === 'visual') {
      const b = binding as EncounterVisualSlot
      if (!visualOk(b.visualAssetId, `${p}.visualAssetId`)) continue
      const owned = (pipeline.assetStates || []).filter((s) => s.assetId === b.visualAssetId)
      for (const sid of b.stateIds || []) {
        if (!owned.some((s) => s.id === sid)) {
          issues.push(errorIssue(`${p}.stateIds`, `State '${sid}' does not belong to that visual asset`))
        }
      }
      expectedStateWarnings(pipeline, b.visualAssetId, spec.states, p, issues)
      continue
    }
    if (spec.bind === 'audio') {
      const b = binding as EncounterAudioSlot
      const audio = inGame(pipeline.audioAssets, gameId).find((a) => a.id === b.audioAssetId)
      if (!audio) {
        const other = (pipeline.audioAssets || []).find((a) => a.id === b.audioAssetId)
        issues.push(
          errorIssue(
            `${p}.audioAssetId`,
            other ? `Audio '${other.name}' belongs to another game` : `Audio '${b.audioAssetId}' was not found`
          )
        )
      } else if (spec.audioKind && audio.kind !== spec.audioKind) {
        issues.push(warningIssue(`${p}.audioAssetId`, `Audio '${audio.name}' is ${audio.kind}; this slot expects ${spec.audioKind}`))
      }
      continue
    }
    const b = binding as EncounterCharacterSlot
    const character = inGame(pipeline.characters, gameId).find((c) => c.id === b.characterId)
    if (!character) {
      issues.push(errorIssue(`${p}.characterId`, `Character '${b.characterId}' was not found in this game`))
      continue
    }
    const poses = b.poses || {}
    for (const [role, slot] of Object.entries(poses)) {
      const rp = `${p}.poses.${role}`
      if (spec.poses && !spec.poses.includes(role)) {
        issues.push(warningIssue(rp, `Role '${role}' is not in this slot's expected roles (${spec.poses.join(', ')})`))
      }
      if (!isKnownPoseSlot(slot, game, character)) {
        issues.push(errorIssue(rp, `Pose slot '${slot}' is not one of ${character.name}'s pose slots`))
        continue
      }
      const hasArt = (pipeline.poses || []).some((x) => x.characterId === character.id && x.slot === slot && x.file)
      if (!hasArt) issues.push(warningIssue(rp, `${character.name} has no '${slot}' pose art yet`))
    }
    for (const role of spec.poses || []) {
      if (!poses[role]) issues.push(warningIssue(`${p}.poses.${role}`, `Role '${role}' has no pose slot mapped`))
    }
  }

  if (options.includeEmpty) {
    const missing: string[] = []
    for (const spec of specs) {
      if (spec.required === false) continue
      const bound = slots[spec.key]
      const empty = bound === undefined || (Array.isArray(bound) && bound.length === 0)
      if (!empty) continue
      const fb = slotFallbackStatus(pipeline, encounter, spec)
      if (fb.ok) continue
      missing.push(fb.ok === false && fb.detail ? `${spec.key} (${fb.detail})` : spec.key)
    }
    if (missing.length) {
      const shown = missing.slice(0, 10).join(', ')
      const more = missing.length > 10 ? `, +${missing.length - 10} more` : ''
      issues.push(
        warningIssue(
          `${path}.assetSlots`,
          `Encounter '${encounter.name}' has ${missing.length} empty asset slot(s); the runtime uses placeholders: ${shown}${more}`
        )
      )
    }
  }
  return issues
}

// ---------- listing (CLI / UI) ----------

export interface AssetSlotRow {
  spec: AssetSlotSpec
  binding?: EncounterAssetSlot
  empty: boolean
  fallback?: SlotFallbackStatus
}

export function describeEncounterSlots(pipeline: AssetPipelineProject, encounter: Encounter): AssetSlotRow[] {
  const slots = encounter.assetSlots || {}
  return encounterSlotSpecs(pipeline, encounter).map((spec) => {
    const binding = slots[spec.key]
    const empty = binding === undefined || (Array.isArray(binding) && binding.length === 0)
    return { spec, binding: empty ? undefined : binding, empty, fallback: slotFallbackStatus(pipeline, encounter, spec) }
  })
}

// ---------- export ----------

/**
 * Canonical export form of `assetSlots`: keys sorted, empty bindings dropped, array order kept.
 * Returns undefined when nothing is bound (the key is then omitted).
 */
export function exportAssetSlots(slots: Encounter['assetSlots']): Record<string, EncounterAssetSlot> | undefined {
  if (!slots) return undefined
  const out: Record<string, EncounterAssetSlot> = {}
  for (const key of Object.keys(slots).sort()) {
    const v = slots[key]
    if (Array.isArray(v)) {
      if (!v.length) continue
      out[key] = v.map((item) => {
        const row: Record<string, unknown> = {}
        if (item.iconVisualAssetId) row.iconVisualAssetId = item.iconVisualAssetId
        if (item.parallax !== undefined) row.parallax = item.parallax
        row.visualAssetId = item.visualAssetId
        return row as unknown as EncounterArraySlotItem
      })
    } else if (v && typeof v === 'object') {
      if ('visualAssetId' in v) {
        const row: Record<string, unknown> = {}
        if (v.stateIds?.length) row.stateIds = [...v.stateIds]
        row.visualAssetId = v.visualAssetId
        out[key] = row as unknown as EncounterVisualSlot
      } else if ('audioAssetId' in v) {
        out[key] = { audioAssetId: v.audioAssetId }
      } else if ('characterId' in v) {
        const poses: Record<string, string> = {}
        for (const role of Object.keys(v.poses || {}).sort()) poses[role] = v.poses[role]!
        out[key] = { characterId: v.characterId, poses }
      }
    }
  }
  return Object.keys(out).length ? out : undefined
}

export { collectEncounterSlotUsers } from './assetSlotUsage'
