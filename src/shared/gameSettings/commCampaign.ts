/**
 * Phase C: settings.commBoard, pad growth, powers, play modes, continues,
 * noise profiles, encounter phases, world-start scenes, and idempotent replay.
 * Game-agnostic. Pattern Echo keys stay data (behavior echo_replay).
 */
import type {
  AssetPipelineProject,
  CommBoardPad,
  CommBoardSettings,
  CommPatternSpec,
  Condition,
  ContinuePolicyValue,
  ContinueReset,
  Encounter,
  EncounterPhase,
  Game,
  GamePower,
  GameSettings,
  NoiseProfile,
  NoiseStage,
  PlayMode,
  Stage,
  World
} from '../types/assetPipeline'
import { errorIssue, warningIssue, type ContentIssue } from '../worldContent/issues'
import { findRecord } from '../story/conditions'
import { shardSetsOf, shardsOf } from '../story/shards'
import { isCommBoardModule, lintMissDamageValue, parseCommPatternSpec, validateCommPatternSpec } from './commBoard'
import { RECORD_SCHEMA_VERSION } from '../worldContent/validate'
import { findModule } from './encounterSettings'

export const COMM_PADS_FLAG_KEY = 'comm_pads'
export const BUILTIN_NOISE_PROGRESSES_ON = ['round', 'miss', 'lock', 'encounter'] as const
export const BUILTIN_POWER_BEHAVIORS = ['echo_replay'] as const
export const CONTINUE_POLICY_VALUES: ContinuePolicyValue[] = ['unlimited', 'gameOver']
export const CONTINUE_RESET_WORLD_START: ContinueReset = 'worldStart'
export const PAD_SOURCE_UNLOCKED_SHARDS = 'unlockedShards' as const
export const DEFAULT_PLAY_MODES: PlayMode[] = [
  { key: 'adventure', name: 'Adventure', default: true },
  { key: 'classic', name: 'Classic' }
]

function newId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function nowIso(): string {
  return new Date().toISOString()
}

function asRecord(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return raw as Record<string, unknown>
}

export function commBoardOf(game: Game | undefined): CommBoardSettings | undefined {
  return game?.settings?.commBoard
}

export function playModesOf(game: Game | undefined): PlayMode[] {
  return game?.settings?.playModes || []
}

export function defaultPlayModeKey(game: Game | undefined): string | undefined {
  const modes = playModesOf(game)
  return modes.find((m) => m.default)?.key || modes[0]?.key
}

export function encounterPlayModeKey(game: Game | undefined, encounter: Encounter): string | undefined {
  const raw = String(encounter.playModeKey || '').trim()
  return raw || defaultPlayModeKey(game)
}

export function continuePolicyForMode(game: Game | undefined, modeKey: string | undefined): ContinuePolicyValue | undefined {
  const map = game?.settings?.playerLife?.continuePolicy
  if (!map || !modeKey) return undefined
  const value = map[modeKey]
  if (value === 'unlimited' || value === 'gameOver') return value
  return undefined
}

export function powerFlagKey(key: string | undefined): string | undefined {
  const k = String(key || '').trim()
  if (!k) return undefined
  return k.startsWith('power_') ? k : `power_${k}`
}

export function findPower(pipeline: AssetPipelineProject, gameId: string, idOrKey: string): GamePower | undefined {
  const raw = String(idOrKey || '').trim().replace(/^@/, '')
  const board = commBoardOf((pipeline.games || []).find((g) => g.id === gameId))
  if (!board || !raw) return undefined
  return board.powers.find((p) => p.id === raw || p.key === raw || p.key === raw.replace(/^power:/, ''))
}

export function noiseProfilesOf(pipeline: AssetPipelineProject, gameId: string): NoiseProfile[] {
  return (pipeline.noiseProfiles || []).filter((p) => p.gameId === gameId)
}

export function findNoiseProfile(pipeline: AssetPipelineProject, gameId: string, idOrKey: string): NoiseProfile | undefined {
  return findRecord(noiseProfilesOf(pipeline, gameId), idOrKey, gameId)
}

export function ensureFlagLike(
  pipeline: AssetPipelineProject,
  gameId: string,
  fields: { key: string; name: string; type: 'bool' | 'int'; default: boolean | number; description?: string }
): import('../types/assetPipeline').GameFlag {
  if (!pipeline.flags) pipeline.flags = []
  const existing = pipeline.flags.find((f) => f.gameId === gameId && f.key === fields.key)
  if (existing) return existing
  const now = nowIso()
  const flag = {
    id: newId(),
    gameId,
    key: fields.key,
    name: fields.name,
    type: fields.type,
    default: fields.default,
    scope: 'game' as const,
    description: fields.description,
    schemaVersion: RECORD_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now
  }
  pipeline.flags.push(flag)
  return flag
}

export function ensureCommPadsFlag(pipeline: AssetPipelineProject, gameId: string, startingPadCount: number) {
  const existing = (pipeline.flags || []).find((f) => f.gameId === gameId && f.key === COMM_PADS_FLAG_KEY)
  if (existing) return existing
  return ensureFlagLike(pipeline, gameId, {
    key: COMM_PADS_FLAG_KEY,
    name: 'Comm pads',
    type: 'int',
    default: startingPadCount,
    description: 'Mirror of the unlocked wrist-comm pad count'
  })
}

export function ensurePowerFlag(pipeline: AssetPipelineProject, gameId: string, power: Pick<GamePower, 'key' | 'name' | 'flagId'>) {
  const key = powerFlagKey(power.key)
  if (power.flagId) {
    const found = findRecord(pipeline.flags || [], power.flagId, gameId)
    if (found) return found
  }
  if (!key) return ensureFlagLike(pipeline, gameId, {
    key: `power_${power.name || 'unnamed'}`.replace(/\s+/g, '_').toLowerCase(),
    name: power.name || 'Power',
    type: 'bool',
    default: false
  })
  return ensureFlagLike(pipeline, gameId, {
    key,
    name: power.name || key,
    type: 'bool',
    default: false,
    description: `Unlocked mirror for power ${key}`
  })
}

export function defaultPadsForBoard(startingPadCount: number, maxPadCount: number, existing?: CommBoardPad[]): CommBoardPad[] {
  const byIndex = new Map((existing || []).map((p) => [p.index, p]))
  const pads: CommBoardPad[] = []
  for (let i = 1; i <= maxPadCount; i++) {
    const prev = byIndex.get(i)
    pads.push(
      prev || {
        index: i,
        unlockedByDefault: i <= startingPadCount
      }
    )
  }
  return pads
}

export function normalizeCommBoardSettings(raw: unknown, path = 'settings.commBoard'): { board?: CommBoardSettings; issues: ContentIssue[] } {
  const issues: ContentIssue[] = []
  const obj = asRecord(raw)
  if (!obj) {
    issues.push(errorIssue(path, 'commBoard must be an object'))
    return { issues }
  }
  const startingPadCount = Number(obj.startingPadCount ?? 4)
  const maxPadCount = Number(obj.maxPadCount ?? startingPadCount)
  const padsRaw = Array.isArray(obj.pads) ? (obj.pads as CommBoardPad[]) : []
  const powersRaw = Array.isArray(obj.powers) ? (obj.powers as GamePower[]) : []
  const board: CommBoardSettings = {
    startingPadCount,
    maxPadCount,
    pads: defaultPadsForBoard(startingPadCount, Number.isFinite(maxPadCount) ? maxPadCount : startingPadCount, padsRaw),
    powers: powersRaw
  }
  if (Array.isArray(obj.patternModes)) board.patternModes = obj.patternModes.map((m) => String(m))
  if (Array.isArray(obj.missFeedbackModes)) board.missFeedbackModes = obj.missFeedbackModes.map((m) => String(m))
  const audio = asRecord(obj.missFeedbackAudio)
  if (audio) {
    const staticId = audio.static !== undefined ? String(audio.static) : undefined
    board.missFeedbackAudio = staticId ? { static: staticId } : {}
  }
  return { board, issues }
}

export type AddPadSpec = { count: number; padIndex?: undefined } | { padIndex: number; count?: undefined }

export function parseAddPadSpec(raw: unknown, path: string, issues: ContentIssue[]): AddPadSpec | undefined {
  const obj = asRecord(raw)
  if (!obj) {
    issues.push(errorIssue(path, 'addPad must be { count } or { padIndex }'))
    return undefined
  }
  const hasCount = obj.count !== undefined && obj.count !== null && obj.count !== ''
  const hasIndex = obj.padIndex !== undefined && obj.padIndex !== null && obj.padIndex !== ''
  if (hasCount && hasIndex) {
    issues.push(errorIssue(path, 'addPad cannot set both count and padIndex'))
    return undefined
  }
  if (hasCount) {
    const count = Number(obj.count)
    if (!Number.isInteger(count) || count < 1) {
      issues.push(errorIssue(`${path}.count`, 'addPad.count must be an integer >= 1'))
      return undefined
    }
    return { count }
  }
  if (hasIndex) {
    const padIndex = Number(obj.padIndex)
    if (!Number.isInteger(padIndex) || padIndex < 1) {
      issues.push(errorIssue(`${path}.padIndex`, 'addPad.padIndex must be an integer >= 1'))
      return undefined
    }
    return { padIndex }
  }
  issues.push(errorIssue(path, 'addPad must be { count } or { padIndex }'))
  return undefined
}

/** Unlocks the lowest locked index first, `count` times, and must not exceed maxPadCount. */
export function applyAddPad(board: CommBoardSettings, spec: AddPadSpec): { unlocked: number[]; issues: ContentIssue[] } {
  const issues: ContentIssue[] = []
  const locked = board.pads.filter((p) => !p.unlockedByDefault).sort((a, b) => a.index - b.index)
  const unlocked: number[] = []
  if ('padIndex' in spec && spec.padIndex !== undefined) {
    const pad = board.pads.find((p) => p.index === spec.padIndex)
    if (!pad) {
      issues.push(errorIssue('addPad.padIndex', `addPad padIndex ${spec.padIndex} is out of range`))
      return { unlocked, issues }
    }
    if (!pad.unlockedByDefault) unlocked.push(pad.index)
    return { unlocked, issues }
  }
  const count = spec.count || 0
  if (count > locked.length) {
    issues.push(errorIssue('addPad.count', `addPad would exceed maxPadCount ${board.maxPadCount}`))
  }
  for (const pad of locked.slice(0, count)) unlocked.push(pad.index)
  return { unlocked, issues }
}

export function padsUnlockedByUnlocksOn(board: CommBoardSettings): number[] {
  return board.pads.filter((p) => !p.unlockedByDefault && p.unlocksOn).map((p) => p.index)
}

/**
 * After a worldStart continue, skip what's already earned (Matt t328u):
 * replay only hover runs whose sets are not already locked. If every
 * lockInSetIds set is already locked, the hover completes immediately.
 * Implicit grants of shards the player already holds are runtime no-ops,
 * not dual-grant errors.
 */
export function remainingLockInSetIds(lockInSetIds: string[] | undefined, alreadyLockedSetIds: Iterable<string>): string[] {
  const locked = new Set(alreadyLockedSetIds)
  return (lockInSetIds || []).filter((id) => !locked.has(id))
}

export function setIsFullyLocked(
  pipeline: AssetPipelineProject,
  gameId: string,
  setId: string,
  lockedShardIds: Iterable<string>
): boolean {
  const set = findRecord(pipeline.shardSets || [], setId, gameId)
  if (!set || !set.shardIds.length) return false
  const held = new Set(lockedShardIds)
  return set.shardIds.every((id) => held.has(id))
}

export function alreadyLockedSetIds(
  pipeline: AssetPipelineProject,
  gameId: string,
  lockedShardIds: Iterable<string>
): string[] {
  return shardSetsOf(pipeline, gameId)
    .filter((s) => setIsFullyLocked(pipeline, gameId, s.id, lockedShardIds))
    .map((s) => s.id)
}

export function derivePadShardIds(pipeline: AssetPipelineProject, gameId: string, board: CommBoardSettings): { pads: CommBoardPad[]; issues: ContentIssue[] } {
  const issues: ContentIssue[] = []
  const shards = shardsOf(pipeline, gameId)
  const pads = board.pads.map((pad) => {
    const shard = shards.find((s) => s.padIndex === pad.index)
    const derived = shard?.id
    if (pad.shardId && derived && pad.shardId !== derived && pad.shardId !== shard?.key) {
      issues.push(
        errorIssue(
          `settings.commBoard.pads[${pad.index}].shardId`,
          `Authored shardId disagrees with the shard whose padIndex is ${pad.index}`
        )
      )
    }
    return derived ? { ...pad, shardId: derived } : { ...pad }
  })
  return { pads, issues }
}

export function deriveMapNodeSceneId(stage: Stage | undefined): string | undefined {
  return stage?.entrySceneId
}

export function stampWorldMapNodesForExport(pipeline: AssetPipelineProject, world: World): World {
  const out: World = world.map
    ? { ...world, map: { ...world.map, nodes: world.map.nodes.map((n) => ({ ...n })) } }
    : { ...world }
  if (out.noiseProfileId) {
    const found = findRecord(pipeline.noiseProfiles || [], out.noiseProfileId, world.gameId)
    if (found) out.noiseProfileId = found.id
  }
  if (out.map) {
    for (const node of out.map.nodes) {
      const stage = findRecord(pipeline.stages || [], node.stageId, world.gameId)
      const sceneId = deriveMapNodeSceneId(stage)
      if (sceneId) (node as { sceneId?: string }).sceneId = sceneId
    }
  }
  return out
}

export function stampEncounterCampaignFields(encounter: Encounter): Encounter & { continueReset: ContinueReset } {
  const out = { ...encounter, continueReset: (encounter.continueReset || CONTINUE_RESET_WORLD_START) as ContinueReset }
  return out
}

export function lintPlayModesAndContinue(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  if (!game) return issues
  const modes = playModesOf(game)
  const modeKeys = new Set(modes.map((m) => m.key))
  const defaults = modes.filter((m) => m.default)
  if (defaults.length > 1) {
    issues.push(errorIssue('settings.playModes', 'Only one play mode can be default'))
  }
  const life = game.settings?.playerLife
  const policy = life?.continuePolicy
  if (life && !policy) {
    issues.push(warningIssue('settings.playerLife.continuePolicy', 'continuePolicy is missing; export will stamp defaults'))
  }
  if (policy) {
    for (const [key, value] of Object.entries(policy)) {
      if (!modeKeys.has(key) && modes.length > 0) {
        issues.push(errorIssue(`settings.playerLife.continuePolicy.${key}`, `continuePolicy key '${key}' is not in playModes`))
      }
      if (value !== 'unlimited' && value !== 'gameOver') {
        issues.push(errorIssue(`settings.playerLife.continuePolicy.${key}`, `continuePolicy value must be unlimited or gameOver`))
      }
    }
    for (const mode of modes) {
      if (policy[mode.key] === undefined) {
        issues.push(warningIssue(`settings.playerLife.continuePolicy.${mode.key}`, `play mode '${mode.key}' has no continuePolicy entry; export will stamp gameOver`))
      }
    }
  }
  for (const enc of pipeline.encounters || []) {
    if (enc.gameId !== gameId) continue
    const path = `encounters.${enc.key || enc.id}`
    const reset = enc.continueReset
    if (reset !== undefined && reset !== CONTINUE_RESET_WORLD_START) {
      issues.push(errorIssue(`${path}.continueReset`, `continueReset must be worldStart; resumeCurrentLock is dropped`))
    }
    const raw = enc as Encounter & { refillOnLockIn?: unknown; continueReset?: string }
    if (raw.refillOnLockIn !== undefined && raw.refillOnLockIn !== null) {
      issues.push(errorIssue(`${path}.refillOnLockIn`, 'refillOnLockIn is reserved and must be omitted; a lock-in is not an encounter start'))
    }
    if (typeof raw.continueReset === 'string' && raw.continueReset === 'resumeCurrentLock') {
      issues.push(errorIssue(`${path}.continueReset`, 'resumeCurrentLock is dropped; use worldStart'))
    }
    if (enc.playModeKey) {
      if (modes.length && !modeKeys.has(enc.playModeKey)) {
        issues.push(errorIssue(`${path}.playModeKey`, `playModeKey '${enc.playModeKey}' was not found in playModes`))
      }
    }
    const modeKey = encounterPlayModeKey(game, enc)
    const modePolicy = continuePolicyForMode(game, modeKey)
    if (modePolicy === 'unlimited') {
      const hasOnLose = Array.isArray(enc.onLose) && enc.onLose.length > 0
      if (hasOnLose) {
        issues.push(warningIssue(`${path}.onLose`, 'onLose effects are dead data when this mode continuePolicy is unlimited'))
      }
    }
  }
  for (const trg of pipeline.triggers || []) {
    if (trg.gameId !== gameId) continue
    if (trg.kind !== 'onEncounterLose') continue
    const enc = trg.sourceRef ? findRecord(pipeline.encounters || [], trg.sourceRef, gameId) : undefined
    if (!enc) continue
    const modeKey = encounterPlayModeKey(game, enc)
    if (continuePolicyForMode(game, modeKey) === 'unlimited') {
      issues.push(
        warningIssue(
          `triggers.${trg.key || trg.id}`,
          'onEncounterLose is dead data when this encounter mode continuePolicy is unlimited'
        )
      )
    }
  }
  return issues
}

export function lintEntryScenes(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  if (!game) return issues
  const adventureKey = playModesOf(game).find((m) => m.default)?.key || playModesOf(game).find((m) => m.key === 'adventure')?.key
  const adventureUnlimited = continuePolicyForMode(game, adventureKey) === 'unlimited' || (
    !game.settings?.playerLife?.continuePolicy && !!game.settings?.playerLife
  )
  const scenes = (pipeline.scenes || []).filter((s) => s.gameId === gameId)
  const resolveScene = (id?: string) => {
    if (!id) return undefined
    return scenes.find((s) => s.id === id || s.key === id)
  }
  for (const world of pipeline.worlds || []) {
    if (world.gameId !== gameId) continue
    const path = `worlds.${world.key || world.id}`
    // worlds[].entrySceneId is the world intro, played once before the map on first entry (runtime owns "once").
    // (a) A world with a map must have a resolving startNodeId whose stage has entrySceneId.
    //     worlds[].entrySceneId is optional there; when set it must resolve.
    // (b) An Adventure world with unlimited continues and no map must have entrySceneId (it is also the world start).
    if (world.map) {
      if (world.entrySceneId && !resolveScene(world.entrySceneId)) {
        issues.push(errorIssue(`${path}.entrySceneId`, `entrySceneId '${world.entrySceneId}' was not found`))
      }
      const startId = world.map.startNodeId
      if (!startId) {
        issues.push(errorIssue(`${path}.map.startNodeId`, 'startNodeId is required when a map is present'))
      } else {
        const node = world.map.nodes.find((n) => n.id === startId)
        if (!node) {
          issues.push(errorIssue(`${path}.map.startNodeId`, `startNodeId '${startId}' was not found`))
        } else {
          const stage = findRecord(pipeline.stages || [], node.stageId, gameId)
          if (!stage) {
            issues.push(errorIssue(`${path}.map.nodes.${node.id}.stageId`, `stage '${node.stageId}' was not found`))
          } else if (!stage.entrySceneId || !resolveScene(stage.entrySceneId)) {
            issues.push(errorIssue(`stages.${stage.key || stage.id}.entrySceneId`, 'start node stage requires a resolving entrySceneId'))
          }
        }
      }
      for (const node of world.map.nodes) {
        const authored = (node as { sceneId?: string }).sceneId
        if (!authored) continue
        const stage = findRecord(pipeline.stages || [], node.stageId, gameId)
        const derived = deriveMapNodeSceneId(stage)
        if (derived && authored !== derived) {
          issues.push(
            warningIssue(
              `${path}.map.nodes.${node.id}.sceneId`,
              'authored nodes[].sceneId disagrees with the stage entrySceneId; derived value wins'
            )
          )
        }
      }
    } else if (adventureUnlimited) {
      if (!world.entrySceneId) {
        issues.push(errorIssue(`${path}.entrySceneId`, 'Adventure world with unlimited continues requires entrySceneId'))
      } else if (!resolveScene(world.entrySceneId)) {
        issues.push(errorIssue(`${path}.entrySceneId`, `entrySceneId '${world.entrySceneId}' was not found`))
      }
    } else if (world.entrySceneId && !resolveScene(world.entrySceneId)) {
      issues.push(errorIssue(`${path}.entrySceneId`, `entrySceneId '${world.entrySceneId}' was not found`))
    }
  }
  for (const stage of pipeline.stages || []) {
    if (stage.gameId !== gameId) continue
    if (stage.entrySceneId && !resolveScene(stage.entrySceneId)) {
      issues.push(errorIssue(`stages.${stage.key || stage.id}.entrySceneId`, `entrySceneId '${stage.entrySceneId}' was not found`))
    }
  }
  return issues
}

export function lintCommBoardSettings(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  const board = commBoardOf(game)
  if (!board) return issues
  const path = 'settings.commBoard'
  if (!Number.isInteger(board.startingPadCount) || board.startingPadCount < 4) {
    issues.push(errorIssue(`${path}.startingPadCount`, 'startingPadCount must be an integer >= 4'))
  }
  if (!Number.isInteger(board.maxPadCount) || board.maxPadCount < board.startingPadCount) {
    issues.push(errorIssue(`${path}.maxPadCount`, 'maxPadCount must be an integer >= startingPadCount'))
  }
  const seen = new Set<number>()
  for (const pad of board.pads) {
    if (!Number.isInteger(pad.index) || pad.index < 1 || pad.index > board.maxPadCount) {
      issues.push(errorIssue(`${path}.pads`, `pad index ${pad.index} must be unique in 1..maxPadCount`))
      continue
    }
    if (seen.has(pad.index)) {
      issues.push(errorIssue(`${path}.pads`, `pad index ${pad.index} is duplicated`))
    }
    seen.add(pad.index)
    if (pad.unlocksOn) {
      if ('setId' in pad.unlocksOn) {
        const set = findRecord(pipeline.shardSets || [], pad.unlocksOn.setId, gameId)
        if (!set) issues.push(errorIssue(`${path}.pads[${pad.index}].unlocksOn.setId`, `Shard set '${pad.unlocksOn.setId}' was not found`))
      } else if ('tokenId' in pad.unlocksOn) {
        const token = findRecord(pipeline.revealTokens || [], pad.unlocksOn.tokenId, gameId)
        if (!token) issues.push(errorIssue(`${path}.pads[${pad.index}].unlocksOn.tokenId`, `Reveal token '${pad.unlocksOn.tokenId}' was not found`))
      }
    }
    const shard = shardsOf(pipeline, gameId).find((s) => s.padIndex === pad.index)
    const unlocked = pad.unlockedByDefault
    if (unlocked && !shard && (!pad.color || !pad.toneAudioId)) {
      issues.push(errorIssue(`${path}.pads[${pad.index}]`, 'An unlocked pad with no shard must set color and toneAudioId'))
    }
    if (pad.toneAudioId) {
      const audio = (pipeline.audioAssets || []).find((a) => a.gameId === gameId && (a.id === pad.toneAudioId || a.name === pad.toneAudioId))
      if (!audio) issues.push(errorIssue(`${path}.pads[${pad.index}].toneAudioId`, `toneAudioId '${pad.toneAudioId}' was not found`))
    }
  }
  for (let i = 1; i <= board.maxPadCount; i++) {
    if (!seen.has(i)) issues.push(errorIssue(`${path}.pads`, `pads[] must cover 1..maxPadCount (missing ${i})`))
  }
  issues.push(...derivePadShardIds(pipeline, gameId, board).issues)

  const commPads = (pipeline.flags || []).find((f) => f.gameId === gameId && f.key === COMM_PADS_FLAG_KEY)
  if (commPads && (commPads.type !== 'int' || commPads.default !== board.startingPadCount)) {
    // default may lag if pads were grown only in-play; require type int
    if (commPads.type !== 'int') {
      issues.push(errorIssue(`flags.${COMM_PADS_FLAG_KEY}`, 'comm_pads must be an int flag'))
    }
  }

  const extraBehaviors = (game?.settings as { commBoard?: { powerBehaviors?: string[] } } | undefined)?.commBoard?.powerBehaviors
  const behaviors = new Set<string>([...BUILTIN_POWER_BEHAVIORS, ...(extraBehaviors || [])])
  for (const power of board.powers) {
    const ppath = `${path}.powers.${power.key || power.id}`
    if ('chargesPerLock' in (power as GamePower & { chargesPerLock?: unknown })) {
      issues.push(errorIssue(`${ppath}.chargesPerLock`, 'chargesPerLock is dropped; use chargesPerEncounter and addPowerCharges'))
    }
    if (!Number.isInteger(power.chargesPerEncounter) || power.chargesPerEncounter < 1) {
      issues.push(errorIssue(`${ppath}.chargesPerEncounter`, 'chargesPerEncounter must be an integer >= 1'))
    }
    if (power.behavior && !behaviors.has(power.behavior)) {
      issues.push(errorIssue(`${ppath}.behavior`, `behavior '${power.behavior}' is not echo_replay or a game-authored extension`))
    }
    if (power.iconAssetId) {
      const asset = (pipeline.visualAssets || []).find((a) => a.gameId === gameId && (a.id === power.iconAssetId || a.key === power.iconAssetId))
      if (!asset) issues.push(errorIssue(`${ppath}.iconAssetId`, `iconAssetId '${power.iconAssetId}' was not found`))
    }
    if (power.unlocksOn?.flagId) {
      const flag = findRecord(pipeline.flags || [], power.unlocksOn.flagId, gameId)
      if (!flag) issues.push(errorIssue(`${ppath}.unlocksOn.flagId`, `Flag '${power.unlocksOn.flagId}' was not found`))
    }
    const flag = findRecord(pipeline.flags || [], power.flagId, gameId)
    if (!flag) issues.push(errorIssue(`${ppath}.flagId`, `Power flag '${power.flagId}' was not found`))
  }

  const missAudio = board.missFeedbackAudio?.static
  const usesStatic = true
  if (usesStatic) {
    if (!missAudio) {
      issues.push(errorIssue(`${path}.missFeedbackAudio.static`, 'missFeedbackAudio.static is required when missFeedback is static'))
    } else {
      const audio = (pipeline.audioAssets || []).find((a) => a.gameId === gameId && (a.id === missAudio || a.name === missAudio))
      if (!audio) issues.push(errorIssue(`${path}.missFeedbackAudio.static`, `missFeedbackAudio.static '${missAudio}' was not found`))
      else if (audio.kind === 'music') {
        issues.push(errorIssue(`${path}.missFeedbackAudio.static`, 'missFeedbackAudio.static cannot be the music track'))
      }
    }
  }
  return issues
}

export function lintAddPadAndUnlocksOn(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  const board = commBoardOf(game)
  if (!board) return issues
  const auto = new Set(padsUnlockedByUnlocksOn(board))
  const visit = (effects: import('../types/assetPipeline').Effect[] | undefined, path: string) => {
    for (let i = 0; i < (effects || []).length; i++) {
      const effect = effects![i]!
      if (!('addPad' in effect)) continue
      const parsed = parseAddPadSpec(effect.addPad, `${path}[${i}].addPad`, issues)
      if (!parsed) continue
      const result = applyAddPad(board, parsed)
      issues.push(...result.issues.map((issue) => ({ ...issue, path: `${path}[${i}].${issue.path}` })))
      for (const index of result.unlocked) {
        if (auto.has(index)) {
          issues.push(
            warningIssue(`${path}[${i}].addPad`, `Both unlocksOn and addPad would unlock pad ${index}`)
          )
        }
      }
    }
  }
  for (const enc of pipeline.encounters || []) {
    if (enc.gameId !== gameId) continue
    visit(enc.onWin, `encounters.${enc.key || enc.id}.onWin`)
    visit(enc.onLose, `encounters.${enc.key || enc.id}.onLose`)
  }
  for (const set of shardSetsOf(pipeline, gameId)) visit(set.onLockIn, `shardSets.${set.key || set.id}.onLockIn`)
  for (const trg of pipeline.triggers || []) {
    if (trg.gameId === gameId) visit(trg.effects, `triggers.${trg.key || trg.id}.effects`)
  }
  return issues
}

export function lintNoiseProfiles(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  const extra = (game?.settings as { commBoard?: { noiseProgressesOn?: string[] } } | undefined)?.commBoard?.noiseProgressesOn
  const modes = new Set<string>([...BUILTIN_NOISE_PROGRESSES_ON, ...(extra || [])])
  const resolveAudio = (id: string) =>
    (pipeline.audioAssets || []).find((a) => a.gameId === gameId && (a.id === id || a.name === id))
  for (const profile of noiseProfilesOf(pipeline, gameId)) {
    const path = `noiseProfiles.${profile.key || profile.id}`
    if (!profile.stages || profile.stages.length === 0) {
      issues.push(errorIssue(`${path}.stages`, 'noise stages cannot be empty'))
      continue
    }
    const seen = new Set<number>()
    for (let i = 0; i < profile.stages.length; i++) {
      const stage = profile.stages[i]!
      if (!Number.isInteger(stage.index) || stage.index < 1) {
        issues.push(errorIssue(`${path}.stages[${i}].index`, 'stage index must be a 1-based integer'))
        continue
      }
      if (seen.has(stage.index)) issues.push(errorIssue(`${path}.stages`, `stage index ${stage.index} is duplicated`))
      seen.add(stage.index)
      if (stage.audioId) {
        const audio = resolveAudio(stage.audioId)
        if (!audio) issues.push(errorIssue(`${path}.stages[${i}].audioId`, `audioId '${stage.audioId}' was not found`))
        else if (audio.kind !== 'noise') {
          issues.push(errorIssue(`${path}.stages[${i}].audioId`, `stage audioId must be audioAssets kind "noise", not ${audio.kind}`))
        }
      }
    }
    for (let i = 1; i <= profile.stages.length; i++) {
      if (!seen.has(i)) issues.push(errorIssue(`${path}.stages`, `stage indexes must be unique and contiguous from 1 (missing ${i})`))
    }
    if (profile.progressesOn && !modes.has(profile.progressesOn)) {
      issues.push(errorIssue(`${path}.progressesOn`, `progressesOn '${profile.progressesOn}' is not in the built-in set or a game-authored extension`))
    }
  }
  const resolveProfile = (id?: string) => (id ? findNoiseProfile(pipeline, gameId, id) : undefined)
  for (const world of pipeline.worlds || []) {
    if (world.gameId !== gameId || !world.noiseProfileId) continue
    if (!resolveProfile(world.noiseProfileId)) {
      issues.push(errorIssue(`worlds.${world.key || world.id}.noiseProfileId`, `noiseProfileId '${world.noiseProfileId}' was not found`))
    }
  }
  for (const enc of pipeline.encounters || []) {
    if (enc.gameId !== gameId || !enc.noiseProfileId) continue
    if (!resolveProfile(enc.noiseProfileId)) {
      issues.push(errorIssue(`encounters.${enc.key || enc.id}.noiseProfileId`, `noiseProfileId '${enc.noiseProfileId}' was not found`))
    }
  }
  return issues
}

export function lintEncounterPhases(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  for (const enc of pipeline.encounters || []) {
    if (enc.gameId !== gameId) continue
    const path = `encounters.${enc.key || enc.id}`
    if (enc.phases) {
      if (enc.phases.length === 0) {
        issues.push(errorIssue(`${path}.phases`, 'phases[] cannot be empty when present'))
      }
      if (enc.lockInEncounterId || enc.lockInSetIds?.length) {
        issues.push(errorIssue(`${path}.phases`, 'lockInEncounterId / lockInSetIds cannot chain a phased encounter (that would implicit-grant shards)'))
      }
      for (let i = 0; i < enc.phases.length; i++) {
        const phase = enc.phases[i]!
        const ppath = `${path}.phases[${i}]`
        if (!phase.moduleId || !findModule(game, phase.moduleId)) {
          issues.push(errorIssue(`${ppath}.moduleId`, `phase moduleId '${phase.moduleId || ''}' was not found`))
        }
        if (isCommBoardModule(phase.moduleId)) {
          if (phase.padSource !== PAD_SOURCE_UNLOCKED_SHARDS) {
            issues.push(errorIssue(`${ppath}.padSource`, 'comm_board phase must set padSource unlockedShards (or a pad list)'))
          }
        }
        if (phase.missDamage !== undefined) {
          issues.push(...lintMissDamageValue(phase.missDamage, `${ppath}.missDamage`, true))
        }
        if (phase.pattern) {
          const padCount = commBoardOf(game)?.maxPadCount
          issues.push(
            ...validateCommPatternSpec(pipeline, enc, phase.pattern, `${ppath}.pattern`, () => undefined, padCount)
          )
        }
      }
    }
  }
  for (const enc of pipeline.encounters || []) {
    if (enc.gameId !== gameId || !enc.lockInEncounterId) continue
    const target = findRecord(pipeline.encounters || [], enc.lockInEncounterId, gameId)
    if (target?.phases?.some((p) => isCommBoardModule(p.moduleId))) {
      issues.push(
        errorIssue(
          `encounters.${enc.key || enc.id}.lockInEncounterId`,
          'lockInEncounterId cannot point at a phased Gate hack (that would implicit-grant shards)'
        )
      )
    }
  }
  return issues
}

export function lintCommCampaign(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  return [
    ...lintPlayModesAndContinue(pipeline, gameId),
    ...lintEntryScenes(pipeline, gameId),
    ...lintCommBoardSettings(pipeline, gameId),
    ...lintAddPadAndUnlocksOn(pipeline, gameId),
    ...lintNoiseProfiles(pipeline, gameId),
    ...lintEncounterPhases(pipeline, gameId)
  ]
}

export function stampContinuePolicyForExport(game: Game): GameSettings['playerLife'] | undefined {
  const life = game.settings?.playerLife
  if (!life) return undefined
  const modes = playModesOf(game).length ? playModesOf(game) : DEFAULT_PLAY_MODES
  const policy: Record<string, ContinuePolicyValue> = { ...(life.continuePolicy || {}) }
  if (!life.continuePolicy) {
    for (const mode of modes) {
      policy[mode.key] = mode.key === 'adventure' || mode.default ? 'unlimited' : 'gameOver'
    }
  } else {
    for (const mode of modes) {
      if (policy[mode.key] === undefined) policy[mode.key] = 'gameOver'
    }
  }
  return { ...life, continuePolicy: policy }
}

export function stampCommBoardForExport(pipeline: AssetPipelineProject, game: Game): CommBoardSettings | undefined {
  const board = commBoardOf(game)
  if (!board) return undefined
  const { pads } = derivePadShardIds(pipeline, game.id, board)
  return {
    ...board,
    pads,
    powers: board.powers.map((p) => {
      const { grantedBy: _granted, ...rest } = p as GamePower & { chargesPerLock?: unknown }
      const clean = { ...rest }
      delete (clean as { chargesPerLock?: unknown }).chargesPerLock
      return clean
    })
  }
}

export function parseEncounterPhases(raw: unknown, path: string, issues: ContentIssue[]): EncounterPhase[] | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (!Array.isArray(raw)) {
    issues.push(errorIssue(path, 'phases must be an array of EncounterPhase'))
    return undefined
  }
  const out: EncounterPhase[] = []
  for (let i = 0; i < raw.length; i++) {
    const obj = asRecord(raw[i])
    if (!obj) {
      issues.push(errorIssue(`${path}[${i}]`, 'phase must be an object'))
      continue
    }
    const moduleId = String(obj.moduleId || '').trim()
    const phase: EncounterPhase = { moduleId }
    if (obj.key) phase.key = String(obj.key)
    if (obj.padSource) phase.padSource = String(obj.padSource) as EncounterPhase['padSource']
    if (obj.pattern !== undefined) {
      const spec = parseCommPatternSpec(obj.pattern, `${path}[${i}].pattern`, issues)
      if (spec) phase.pattern = spec
    }
    if (obj.missDamage !== undefined && obj.missDamage !== null && obj.missDamage !== '') {
      phase.missDamage = Number(obj.missDamage)
    }
    out.push(phase)
  }
  return out
}

export function parseNoiseStages(raw: unknown, path: string, issues: ContentIssue[]): NoiseStage[] {
  if (!Array.isArray(raw)) {
    issues.push(errorIssue(path, 'stages must be an array'))
    return []
  }
  const out: NoiseStage[] = []
  for (let i = 0; i < raw.length; i++) {
    const obj = asRecord(raw[i])
    if (!obj) {
      issues.push(errorIssue(`${path}[${i}]`, 'stage must be an object'))
      continue
    }
    const stage: NoiseStage = { index: Number(obj.index ?? i + 1) }
    if (obj.audioId) stage.audioId = String(obj.audioId)
    if (obj.visualPresetId) stage.visualPresetId = String(obj.visualPresetId)
    if (obj.intensity !== undefined) stage.intensity = Number(obj.intensity)
    if (obj.label) stage.label = String(obj.label)
    if (obj.loop !== undefined) stage.loop = Boolean(obj.loop)
    out.push(stage)
  }
  return out
}

export type { CommBoardSettings, GamePower, NoiseProfile, PlayMode, EncounterPhase, ContinuePolicyValue }
