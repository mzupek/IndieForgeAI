/**
 * Gameplay life and hearts (Game.settings.playerLife).
 * Max points are derived; they are not stored. Game-agnostic.
 */

import type { AssetPipelineProject, DifficultyProfile, Effect, GameFlag, PlayerLifeSettings } from '../types/assetPipeline'
import { errorIssue, warningIssue, type ContentIssue } from '../worldContent/issues'
import { nowIso } from '../worldContent/keys'

/** Same as world-content record schema; inlined to avoid an import cycle with validate.ts. */
const FLAG_SCHEMA_VERSION = 1

export const DEFAULT_POINTS_PER_HEART = 20
export const DEFAULT_STARTING_HEARTS = 5
export const DEFAULT_HEARTS_DISPLAY = 'half' as const
export const DEFAULT_REFILL_ON_ENCOUNTER_START = true
export const HEART_CONTAINERS_FLAG_KEY = 'life_heart_containers'
export const HEART_CONTAINERS_FLAG_NAME = 'Heart containers'

export type HeartsDisplay = 'whole' | 'half'
export type HeartFill = 'full' | 'half' | 'empty'

export function isHeartsDisplay(value: unknown): value is HeartsDisplay {
  return value === 'whole' || value === 'half'
}

function asInt(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n) || !Number.isInteger(n)) return undefined
  return n
}

function asBool(raw: unknown): boolean | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (typeof raw === 'boolean') return raw
  if (raw === 'true' || raw === '1') return true
  if (raw === 'false' || raw === '0') return false
  return undefined
}

/** Fill missing fields with defaults. Does not invent a playerLife object. */
export function normalizePlayerLife(raw: PlayerLifeSettings | undefined | null): PlayerLifeSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const pointsPerHeart = asInt(raw.pointsPerHeart) ?? DEFAULT_POINTS_PER_HEART
  const startingHearts = asInt(raw.startingHearts) ?? DEFAULT_STARTING_HEARTS
  const heartsDisplay = isHeartsDisplay(raw.heartsDisplay) ? raw.heartsDisplay : DEFAULT_HEARTS_DISPLAY
  const refillOnEncounterStart =
    asBool(raw.refillOnEncounterStart) ?? DEFAULT_REFILL_ON_ENCOUNTER_START
  const normalized: PlayerLifeSettings = {
    pointsPerHeart,
    startingHearts,
    heartsDisplay,
    refillOnEncounterStart
  }
  const maxHearts = asInt(raw.maxHearts)
  if (maxHearts !== undefined) normalized.maxHearts = maxHearts
  if (raw.continuePolicy && typeof raw.continuePolicy === 'object' && !Array.isArray(raw.continuePolicy)) {
    normalized.continuePolicy = { ...raw.continuePolicy }
  }
  return normalized
}

export function defaultPlayerLife(): PlayerLifeSettings {
  return {
    pointsPerHeart: DEFAULT_POINTS_PER_HEART,
    startingHearts: DEFAULT_STARTING_HEARTS,
    heartsDisplay: DEFAULT_HEARTS_DISPLAY,
    refillOnEncounterStart: DEFAULT_REFILL_ON_ENCOUNTER_START
  }
}

export function parsePlayerLife(raw: unknown, path = 'settings.playerLife', issues?: ContentIssue[]): PlayerLifeSettings | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    issues?.push(errorIssue(path, 'playerLife must be an object'))
    return undefined
  }
  const obj = raw as Record<string, unknown>
  const parsed: PlayerLifeSettings = {
    pointsPerHeart: asInt(obj.pointsPerHeart) ?? DEFAULT_POINTS_PER_HEART,
    startingHearts: asInt(obj.startingHearts) ?? DEFAULT_STARTING_HEARTS,
    heartsDisplay: isHeartsDisplay(obj.heartsDisplay) ? obj.heartsDisplay : DEFAULT_HEARTS_DISPLAY,
    refillOnEncounterStart: asBool(obj.refillOnEncounterStart) ?? DEFAULT_REFILL_ON_ENCOUNTER_START
  }
  if (obj.maxHearts !== undefined && obj.maxHearts !== null && obj.maxHearts !== '') {
    const maxHearts = asInt(obj.maxHearts)
    if (maxHearts === undefined) {
      issues?.push(errorIssue(`${path}.maxHearts`, 'maxHearts must be an integer'))
    } else {
      parsed.maxHearts = maxHearts
    }
  }
  if (obj.continuePolicy && typeof obj.continuePolicy === 'object' && !Array.isArray(obj.continuePolicy)) {
    parsed.continuePolicy = obj.continuePolicy as PlayerLifeSettings['continuePolicy']
  }
  const more = validatePlayerLife(parsed, path)
  issues?.push(...more)
  if (more.some((i) => i.level === 'error')) return undefined
  return parsed
}

export function validatePlayerLife(settings: PlayerLifeSettings, path = 'settings.playerLife'): ContentIssue[] {
  const issues: ContentIssue[] = []
  if (!Number.isInteger(settings.pointsPerHeart) || settings.pointsPerHeart <= 0) {
    issues.push(errorIssue(`${path}.pointsPerHeart`, 'pointsPerHeart must be an integer > 0'))
  }
  if (!Number.isInteger(settings.startingHearts) || settings.startingHearts <= 0) {
    issues.push(errorIssue(`${path}.startingHearts`, 'startingHearts must be an integer > 0'))
  }
  if (settings.maxHearts !== undefined) {
    if (!Number.isInteger(settings.maxHearts) || settings.maxHearts < settings.startingHearts) {
      issues.push(errorIssue(`${path}.maxHearts`, 'maxHearts must be an integer >= startingHearts'))
    }
  }
  if (!isHeartsDisplay(settings.heartsDisplay)) {
    issues.push(errorIssue(`${path}.heartsDisplay`, "heartsDisplay must be 'whole' or 'half'"))
  }
  if (typeof settings.refillOnEncounterStart !== 'boolean') {
    issues.push(errorIssue(`${path}.refillOnEncounterStart`, 'refillOnEncounterStart must be a boolean'))
  }
  return issues
}

/**
 * Derived max life points: (startingHearts + earned containers), capped at
 * maxHearts, times pointsPerHeart, times the difficulty heroHpMultiplier (default 1).
 */
export function computeMaxPoints(
  settings: PlayerLifeSettings | undefined | null,
  heartContainers = 0,
  difficultyProfile?: Pick<DifficultyProfile, 'heroHpMultiplier'> | number | null
): number {
  const life = normalizePlayerLife(settings) ?? defaultPlayerLife()
  const containers = Math.max(0, Math.floor(Number(heartContainers) || 0))
  let hearts = life.startingHearts + containers
  if (life.maxHearts !== undefined) hearts = Math.min(hearts, life.maxHearts)
  const multiplier =
    typeof difficultyProfile === 'number'
      ? difficultyProfile
      : Number(difficultyProfile?.heroHpMultiplier ?? 1)
  const scale = Number.isFinite(multiplier) ? multiplier : 1
  return hearts * life.pointsPerHeart * scale
}

export function computeDisplayHearts(
  settings: PlayerLifeSettings | undefined | null,
  heartContainers = 0,
  difficultyProfile?: Pick<DifficultyProfile, 'heroHpMultiplier'> | number | null
): number {
  const life = normalizePlayerLife(settings) ?? defaultPlayerLife()
  const hearts = computeMaxPoints(settings, heartContainers, difficultyProfile) / life.pointsPerHeart
  return roundHearts(hearts, life.heartsDisplay)
}

export function roundHearts(hearts: number, display: HeartsDisplay = DEFAULT_HEARTS_DISPLAY): number {
  if (!Number.isFinite(hearts)) return 0
  if (display === 'whole') return Math.round(hearts)
  return Math.round(hearts * 2) / 2
}

export function heartRowPreview(
  hearts: number,
  display: HeartsDisplay = DEFAULT_HEARTS_DISPLAY,
  slotCount?: number
): HeartFill[] {
  const shown = roundHearts(hearts, display)
  const slots = Math.max(1, Math.ceil(slotCount ?? shown))
  const row: HeartFill[] = []
  for (let i = 0; i < slots; i++) {
    const fill = shown - i
    if (fill >= 1) row.push('full')
    else if (display === 'half' && fill >= 0.5) row.push('half')
    else row.push('empty')
  }
  return row
}

export function damageQuantum(pointsPerHeart: number): number {
  return pointsPerHeart / 2
}

export function isDamageMultiple(value: number, pointsPerHeart: number): boolean {
  if (!Number.isFinite(value) || !Number.isFinite(pointsPerHeart) || pointsPerHeart <= 0) return false
  const steps = (value * 2) / pointsPerHeart
  return Math.abs(steps - Math.round(steps)) < 1e-9
}

export function isDamageParamKey(key: string): boolean {
  const k = String(key || '').trim().toLowerCase()
  if (!k) return false
  return k === 'damageperhit' || k.endsWith('damage')
}

export function heartContainersFlag(pipeline: AssetPipelineProject, gameId: string): GameFlag | undefined {
  return (pipeline.flags || []).find(
    (f) => f.gameId === gameId && (f.key === HEART_CONTAINERS_FLAG_KEY || f.id === HEART_CONTAINERS_FLAG_KEY)
  )
}

export function readHeartContainers(pipeline: AssetPipelineProject, gameId: string, flags?: Map<string, boolean | number>): number {
  const flag = heartContainersFlag(pipeline, gameId)
  if (!flag) return 0
  if (flags && flags.has(flag.id)) {
    const raw = flags.get(flag.id)
    return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0
  }
  const fallback = flag.default
  return typeof fallback === 'number' && Number.isFinite(fallback) ? Math.max(0, Math.floor(fallback)) : 0
}

export function capHeartContainers(settings: PlayerLifeSettings, count: number): number {
  const life = normalizePlayerLife(settings) ?? defaultPlayerLife()
  const wanted = Math.max(0, Math.floor(count))
  if (life.maxHearts === undefined) return wanted
  return Math.min(wanted, Math.max(0, life.maxHearts - life.startingHearts))
}

export function ensureHeartContainersFlag(pipeline: AssetPipelineProject, gameId: string): GameFlag {
  if (!pipeline.flags) pipeline.flags = []
  const existing = heartContainersFlag(pipeline, gameId)
  if (existing) return existing
  const now = nowIso()
  const flag: GameFlag = {
    id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `flag-${Date.now().toString(36)}`,
    gameId,
    key: HEART_CONTAINERS_FLAG_KEY,
    name: HEART_CONTAINERS_FLAG_NAME,
    type: 'int',
    default: 0,
    scope: 'game',
    description: 'Auto number flag for earned life heart containers',
    schemaVersion: FLAG_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now
  }
  pipeline.flags.push(flag)
  return flag
}

export function lintDamageValues(
  path: string,
  key: string,
  value: unknown,
  pointsPerHeart: number
): ContentIssue[] {
  if (!isDamageParamKey(key)) return []
  if (typeof value !== 'number' || !Number.isFinite(value)) return []
  if (isDamageMultiple(value, pointsPerHeart)) return []
  const step = damageQuantum(pointsPerHeart)
  return [
    warningIssue(
      path,
      `Damage value ${value} is not a multiple of pointsPerHeart/2 (${step})`
    )
  ]
}


function hasAddHeartContainer(effects: Effect[] | undefined): boolean {
  return (effects || []).some((e) => 'addHeartContainer' in e)
}

function grantedTokens(pipeline: AssetPipelineProject, gameId: string, effects: Effect[] | undefined) {
  const tokens = (pipeline.revealTokens || []).filter((t) => t.gameId === gameId)
  const out = []
  for (const effect of effects || []) {
    if (!('grantRevealToken' in effect)) continue
    const raw = effect.grantRevealToken.tokenId
    const found =
      tokens.find((t) => t.id === raw) ||
      tokens.find((t) => t.key === raw.replace(/^@/, '')) ||
      tokens.find((t) => t.title === raw)
    if (found) out.push(found)
  }
  return out
}

/** Warn when grantRevealToken is present without addHeartContainer, unless silenced. */
export function lintGrantRevealHeartContainer(
  pipeline: AssetPipelineProject,
  gameId: string,
  effects: Effect[] | undefined,
  path: string
): ContentIssue[] {
  const granted = grantedTokens(pipeline, gameId, effects)
  if (!granted.length) return []
  if (hasAddHeartContainer(effects)) return []
  const silenced = granted.every((t) => t.grantsHeartContainer === false)
  if (silenced) return []
  return [
    warningIssue(
      path,
      'Trigger grants a reveal token without addHeartContainer (set RevealToken.grantsHeartContainer to false to silence)'
    )
  ]
}

/**
 * Game-level playerLife warnings: damage quanta and reveal-token heart grants.
 * No-ops when playerLife is not set. Encounter.onLose / onEncounterLose may
 * startEncounter the same encounter (self-restart) without a loop error.
 */
export function lintPlayerLife(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  const life = normalizePlayerLife(game?.settings?.playerLife)
  if (!life) return []
  const issues: ContentIssue[] = []
  issues.push(...validatePlayerLife(life, `games.${gameId}.settings.playerLife`))

  for (const table of pipeline.attackTables || []) {
    if (table.gameId !== gameId) continue
    for (let i = 0; i < (table.rows || []).length; i++) {
      const row = table.rows[i]!
      if (row.damage === undefined) continue
      const path = `attackTables.${table.key || table.id}.rows[${i}].damage`
      issues.push(...lintDamageValues(path, 'damage', row.damage, life.pointsPerHeart))
    }
  }

  const def = (pipeline.gameDefinitions || []).find((d) => d.gameId === gameId)
  for (const profile of def?.tuningProfiles || []) {
    for (const [key, value] of Object.entries(profile.params || {})) {
      const path = `gameDefinitions.tuningProfiles.${profile.id || profile.name}.params.${key}`
      issues.push(...lintDamageValues(path, key, value, life.pointsPerHeart))
    }
  }

  for (const mod of game?.settings?.modules || []) {
    for (const spec of mod.paramSpecs || []) {
      if (spec.default === undefined) continue
      const path = `games.${gameId}.settings.modules.${mod.id}.paramSpecs.${spec.key}.default`
      issues.push(...lintDamageValues(path, spec.key, spec.default, life.pointsPerHeart))
    }
  }

  for (const trigger of pipeline.triggers || []) {
    if (trigger.gameId !== gameId) continue
    const path = `triggers.${trigger.key || trigger.id}.effects`
    issues.push(...lintGrantRevealHeartContainer(pipeline, gameId, trigger.effects, path))
  }
  return issues
}

export function effectsIncludeStartEncounter(effects: Effect[] | undefined, encounterId: string): boolean {
  return (effects || []).some((e) => 'startEncounter' in e && e.startEncounter.encounterId === encounterId)
}
