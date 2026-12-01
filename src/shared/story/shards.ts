/**
 * Thin shard catalog and shard sets. State is written by grantShard
 * (and set lock-in) and mirrored on flags. Game-agnostic.
 */

import type {
  AssetPipelineProject,
  AudioAsset,
  Effect,
  GameFlag,
  GameShard,
  ShardSet,
  VisualAsset
} from '../types/assetPipeline'
import { assertRecordKey } from '../worldContent/keys'
import { errorIssue, formatInUseError, warningIssue, type ContentIssue, type NamedUser } from '../worldContent/issues'
import { findRecord, resolveFlagRef, validateEffects } from './conditions'
import { RECORD_SCHEMA_VERSION } from '../worldContent/validate'
import { nowIso } from '../worldContent/keys'

export const SHARD_COLOR_RE = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/
export const SHARDS_LOCKED_FLAG_KEY = 'shards_locked'

export function shardsOf(pipeline: AssetPipelineProject, gameId: string): GameShard[] {
  return (pipeline.shards || []).filter((s) => s.gameId === gameId)
}

export function shardSetsOf(pipeline: AssetPipelineProject, gameId: string): ShardSet[] {
  return (pipeline.shardSets || []).filter((s) => s.gameId === gameId)
}

export function collectedFlagKey(shardKey: string | undefined): string | undefined {
  if (!shardKey) return undefined
  return `shard_${shardKey}`
}

export function lockedFlagKey(shardKey: string | undefined): string | undefined {
  if (!shardKey) return undefined
  return `locked_shard_${shardKey}`
}

export function resolveShardRef(
  pipeline: AssetPipelineProject,
  gameId: string,
  raw: string
): { id?: string; error?: string } {
  const found = findRecord(pipeline.shards || [], raw, gameId)
  if (found) return { id: found.id }
  return { error: `Shard '${raw}' was not found` }
}

export function resolveShardSetRef(
  pipeline: AssetPipelineProject,
  gameId: string,
  raw: string
): { id?: string; error?: string } {
  const found = findRecord(pipeline.shardSets || [], raw, gameId)
  if (found) return { id: found.id }
  return { error: `Shard set '${raw}' was not found` }
}

export function collectGrantShardIds(effects: Effect[] | undefined, into: Set<string>): void {
  for (const effect of effects || []) {
    if ('grantShard' in effect) into.add(effect.grantShard.shardId)
  }
}

export function defaultSetSequence(set: ShardSet, shards: GameShard[]): number[] {
  const pads = set.shardIds
    .map((id) => shards.find((s) => s.id === id)?.padIndex)
    .filter((n): n is number => typeof n === 'number' && n >= 1)
  if (pads.length === 0) return []
  const out: number[] = []
  for (let i = 0; i < set.sequenceLength; i++) out.push(pads[i % pads.length]!)
  return out
}

export function validateShardColor(color: string | undefined, path: string, issues: ContentIssue[]): void {
  if (!color || !SHARD_COLOR_RE.test(color)) {
    issues.push(errorIssue(path, 'color must be #RGB or #RRGGBB'))
  }
}

function visualInGame(pipeline: AssetPipelineProject, gameId: string, id: string): VisualAsset | undefined {
  const assets = (pipeline.visualAssets || []).filter((a) => a.gameId === gameId)
  return assets.find((a) => a.id === id) || assets.find((a) => a.key === id) || assets.find((a) => a.name === id)
}

function audioInGame(pipeline: AssetPipelineProject, gameId: string, id: string): AudioAsset | undefined {
  const assets = (pipeline.audioAssets || []).filter((a) => a.gameId === gameId)
  return assets.find((a) => a.id === id) || assets.find((a) => a.key === id) || assets.find((a) => a.name === id)
}

export function validateGameShard(
  pipeline: AssetPipelineProject,
  shard: GameShard,
  path = 'shard'
): ContentIssue[] {
  const issues: ContentIssue[] = []
  if (!String(shard.name || '').trim()) {
    issues.push(errorIssue(`${path}.name`, 'Shard name is required'))
  }
  try {
    assertRecordKey(shard.key, 'Shard')
  } catch (err) {
    issues.push(errorIssue(`${path}.key`, err instanceof Error ? err.message : String(err)))
  }
  if (!shard.key) {
    issues.push(errorIssue(`${path}.key`, 'Shard key is required (auto flags are shard_<key> and locked_shard_<key>)'))
  } else {
    const clash = shardsOf(pipeline, shard.gameId).find((s) => s.key === shard.key && s.id !== shard.id)
    if (clash) issues.push(errorIssue(`${path}.key`, `Shard key '${shard.key}' is already used by '${clash.name}'`))
    const tokenClash = (pipeline.revealTokens || []).find(
      (t) => t.gameId === shard.gameId && t.key === shard.key
    )
    if (tokenClash) {
      issues.push(
        errorIssue(`${path}.key`, `Shard key '${shard.key}' collides with reveal token '${tokenClash.title}'`)
      )
    }
  }
  validateShardColor(shard.color, `${path}.color`, issues)
  if (!Number.isInteger(shard.padIndex) || shard.padIndex < 1) {
    issues.push(errorIssue(`${path}.padIndex`, 'padIndex must be a unique integer >= 1'))
  } else {
    const clash = shardsOf(pipeline, shard.gameId).find(
      (s) => s.padIndex === shard.padIndex && s.id !== shard.id
    )
    if (clash) {
      issues.push(
        errorIssue(`${path}.padIndex`, `padIndex ${shard.padIndex} is already used by '${clash.name}'`)
      )
    }
  }
  if (shard.symbolAssetId) {
    if (!visualInGame(pipeline, shard.gameId, shard.symbolAssetId)) {
      issues.push(errorIssue(`${path}.symbolAssetId`, `Visual asset '${shard.symbolAssetId}' was not found`))
    }
  } else {
    issues.push(warningIssue(`${path}.symbolAssetId`, 'symbolAssetId is omitted; art may land later'))
  }
  if (shard.toneAudioId) {
    const audio = audioInGame(pipeline, shard.gameId, shard.toneAudioId)
    if (!audio) issues.push(errorIssue(`${path}.toneAudioId`, `Audio asset '${shard.toneAudioId}' was not found`))
    else if (audio.kind && audio.kind !== 'sfx') {
      issues.push(errorIssue(`${path}.toneAudioId`, `Audio asset '${audio.name}' must be kind sfx`))
    }
  }
  const checkFlag = (flagId: string, expectedKey: string | undefined, label: string, type: 'bool' | 'int') => {
    if (!flagId) {
      issues.push(errorIssue(`${path}.${label}`, `Shard is missing its auto ${label}`))
      return
    }
    const flag = findRecord(pipeline.flags || [], flagId, shard.gameId)
    if (!flag) issues.push(errorIssue(`${path}.${label}`, `Auto flag '${flagId}' was not found`))
    else if (flag.type !== type) {
      issues.push(errorIssue(`${path}.${label}`, `Auto flag '${flag.name}' must be ${type}`))
    } else if (expectedKey && flag.key && flag.key !== expectedKey) {
      issues.push(errorIssue(`${path}.${label}`, `Auto flag key must be '${expectedKey}'`))
    }
  }
  checkFlag(shard.collectedFlagId, collectedFlagKey(shard.key), 'collectedFlagId', 'bool')
  checkFlag(shard.lockedFlagId, lockedFlagKey(shard.key), 'lockedFlagId', 'bool')
  const lockedCount = (pipeline.flags || []).find(
    (f) => f.gameId === shard.gameId && f.key === SHARDS_LOCKED_FLAG_KEY
  )
  if (!lockedCount) {
    issues.push(errorIssue(`${path}.shards_locked`, 'shards_locked int flag is required once any shard exists'))
  } else if (lockedCount.type !== 'int' || lockedCount.default !== 0) {
    issues.push(errorIssue(`flags.${SHARDS_LOCKED_FLAG_KEY}`, 'shards_locked must be an int flag with default 0'))
  }
  return issues
}

export function validateShardSet(
  pipeline: AssetPipelineProject,
  set: ShardSet,
  path = 'shardSet'
): ContentIssue[] {
  const issues: ContentIssue[] = []
  try {
    assertRecordKey(set.key, 'Shard set')
  } catch (err) {
    issues.push(errorIssue(`${path}.key`, err instanceof Error ? err.message : String(err)))
  }
  if (set.key) {
    const clash = shardSetsOf(pipeline, set.gameId).find((s) => s.key === set.key && s.id !== set.id)
    if (clash) {
      issues.push(errorIssue(`${path}.key`, `Shard set key '${set.key}' is already used`))
    }
  }
  if (!Number.isInteger(set.sequenceLength) || set.sequenceLength < 1) {
    issues.push(errorIssue(`${path}.sequenceLength`, 'sequenceLength must be an integer >= 1'))
  }
  if (set.sequence !== undefined) {
    if (!Array.isArray(set.sequence) || set.sequence.length !== set.sequenceLength) {
      issues.push(
        errorIssue(`${path}.sequence`, 'sequence length must equal sequenceLength')
      )
    } else if (set.sequence.some((n) => !Number.isInteger(n) || n < 1)) {
      issues.push(errorIssue(`${path}.sequence`, 'sequence values must be 1-based pad indexes'))
    }
  }
  if (typeof set.major !== 'boolean') {
    issues.push(errorIssue(`${path}.major`, 'major must be a boolean'))
  }
  if (!Array.isArray(set.shardIds) || set.shardIds.length === 0) {
    issues.push(errorIssue(`${path}.shardIds`, 'shardIds must list at least one shard'))
  } else {
    for (let i = 0; i < set.shardIds.length; i++) {
      const id = set.shardIds[i]!
      const shard = findRecord(pipeline.shards || [], id, set.gameId)
      if (!shard) issues.push(errorIssue(`${path}.shardIds[${i}]`, `Shard '${id}' was not found`))
    }
  }
  if (set.lockInSceneId) {
    const scenes = (pipeline.scenes || []).filter((s) => s.gameId === set.gameId)
    const found =
      scenes.find((s) => s.id === set.lockInSceneId) ||
      scenes.find((s) => s.key === set.lockInSceneId)
    if (!found) issues.push(errorIssue(`${path}.lockInSceneId`, `Scene '${set.lockInSceneId}' was not found`))
  }
  const hasGrantToken = (set.onLockIn || []).some((e) => 'grantRevealToken' in e)
  const hasHeart = (set.onLockIn || []).some((e) => 'addHeartContainer' in e)
  if (set.major === true && !hasGrantToken) {
    issues.push(warningIssue(`${path}.onLockIn`, 'major set is missing grantRevealToken'))
  }
  if (set.major === true && hasGrantToken && !hasHeart) {
    const tokenIds = new Set<string>()
    collectGrantRevealTokenIdsSafe(set.onLockIn, tokenIds)
    const expectsHeart = [...tokenIds].some((id) => {
      const token = findRecord(pipeline.revealTokens || [], id, set.gameId)
      return token ? token.grantsHeartContainer !== false : true
    })
    if (expectsHeart && !hasHeart) {
      issues.push(
        warningIssue(`${path}.onLockIn`, 'major set grants a heart-bearing token without addHeartContainer')
      )
    }
  }
  if (set.major === false && (hasGrantToken || hasHeart)) {
    issues.push(warningIssue(`${path}.onLockIn`, 'non-major set should not grant a reveal token or heart'))
  }
  if (set.onLockIn && set.onLockIn.length) {
    issues.push(...validateEffects(pipeline, set.gameId, set.onLockIn, `${path}.onLockIn`))
  }
  return issues
}

function collectGrantRevealTokenIdsSafe(effects: Effect[] | undefined, into: Set<string>): void {
  for (const effect of effects || []) {
    if ('grantRevealToken' in effect) into.add(effect.grantRevealToken.tokenId)
  }
}

/** A shard in more than one set is a warning: hover lock-in runs may reuse the same board shards. */
export function lintShardSetMembership(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const owners = new Map<string, string[]>()
  for (const set of shardSetsOf(pipeline, gameId)) {
    for (const id of set.shardIds || []) {
      const shard = findRecord(pipeline.shards || [], id, gameId)
      const key = shard?.id || id
      const list = owners.get(key) || []
      list.push(set.key || set.id)
      owners.set(key, list)
    }
  }
  for (const [shardId, sets] of owners) {
    if (sets.length > 1) {
      const shard = findRecord(pipeline.shards || [], shardId, gameId)
      issues.push(
        warningIssue(
          `shards.${shard?.key || shardId}`,
          `Shard '${shard?.name || shardId}' appears in more than one set (${sets.join(', ')})`
        )
      )
    }
  }
  return issues
}

/** grantRevealToken must not be given a shard id. */
export function lintGrantRevealTokenNotShard(
  pipeline: AssetPipelineProject,
  gameId: string,
  effects: Effect[] | undefined,
  path: string
): ContentIssue[] {
  const issues: ContentIssue[] = []
  for (let i = 0; i < (effects || []).length; i++) {
    const effect = effects![i]!
    if (!('grantRevealToken' in effect)) continue
    const raw = effect.grantRevealToken.tokenId
    const asShard = findRecord(pipeline.shards || [], raw, gameId)
    const asToken = findRecord(pipeline.revealTokens || [], raw, gameId)
    if (asShard && !asToken) {
      issues.push(
        errorIssue(`${path}[${i}].grantRevealToken.tokenId`, `grantRevealToken was given shard '${asShard.name}'`)
      )
    }
  }
  return issues
}

export function lintShardsAndSets(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  for (const shard of shardsOf(pipeline, gameId)) {
    issues.push(...validateGameShard(pipeline, shard, `shards.${shard.key || shard.id}`))
  }
  for (const set of shardSetsOf(pipeline, gameId)) {
    issues.push(...validateShardSet(pipeline, set, `shardSets.${set.key || set.id}`))
    issues.push(
      ...lintGrantRevealTokenNotShard(pipeline, gameId, set.onLockIn, `shardSets.${set.key || set.id}.onLockIn`)
    )
  }
  for (const trigger of pipeline.triggers || []) {
    if (trigger.gameId !== gameId) continue
    issues.push(
      ...lintGrantRevealTokenNotShard(
        pipeline,
        gameId,
        trigger.effects,
        `triggers.${trigger.key || trigger.id}.effects`
      )
    )
  }
  for (const encounter of pipeline.encounters || []) {
    if (encounter.gameId !== gameId) continue
    const base = `encounters.${encounter.key || encounter.id}`
    issues.push(...lintGrantRevealTokenNotShard(pipeline, gameId, encounter.onWin, `${base}.onWin`))
    issues.push(...lintGrantRevealTokenNotShard(pipeline, gameId, encounter.onLose, `${base}.onLose`))
  }
  for (const dialogue of pipeline.dialogues || []) {
    if (dialogue.gameId !== gameId) continue
    for (const node of dialogue.nodes || []) {
      const base = `dialogues.${dialogue.key || dialogue.id}.nodes.${node.id}`
      issues.push(...lintGrantRevealTokenNotShard(pipeline, gameId, node.effects, `${base}.effects`))
      for (const choice of node.choices || []) {
        issues.push(
          ...lintGrantRevealTokenNotShard(pipeline, gameId, choice.effects, `${base}.choices.${choice.id}.effects`)
        )
      }
    }
  }
  issues.push(...lintShardSetMembership(pipeline, gameId))
  return issues
}

function ensureFlag(
  pipeline: AssetPipelineProject,
  gameId: string,
  fields: { key: string; name: string; type: 'bool' | 'int'; default: boolean | number; description: string }
): GameFlag {
  if (!pipeline.flags) pipeline.flags = []
  const existing = pipeline.flags.find((f) => f.gameId === gameId && f.key === fields.key)
  if (existing) return existing
  const now = nowIso()
  const flag: GameFlag = {
    id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `flag-${Date.now().toString(36)}`,
    gameId,
    key: fields.key,
    name: fields.name,
    type: fields.type,
    default: fields.default,
    scope: 'game',
    description: fields.description,
    schemaVersion: RECORD_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now
  }
  pipeline.flags.push(flag)
  return flag
}

export function ensureShardsLockedFlag(pipeline: AssetPipelineProject, gameId: string): GameFlag {
  return ensureFlag(pipeline, gameId, {
    key: SHARDS_LOCKED_FLAG_KEY,
    name: 'Shards locked',
    type: 'int',
    default: 0,
    description: 'Convenience count of locked shards'
  })
}

export function ensureShardFlags(
  pipeline: AssetPipelineProject,
  gameId: string,
  shard: Pick<GameShard, 'id' | 'key' | 'name' | 'collectedFlagId' | 'lockedFlagId'>
): { collected: GameFlag; locked: GameFlag; shardsLocked: GameFlag } {
  const collected =
    (shard.collectedFlagId ? findRecord(pipeline.flags || [], shard.collectedFlagId, gameId) : undefined) ||
    ensureFlag(pipeline, gameId, {
      key: collectedFlagKey(shard.key) || `shard_${shard.id.slice(0, 8)}`,
      name: shard.name,
      type: 'bool',
      default: false,
      description: `Collected mirror for shard ${shard.key || shard.id}`
    })
  const locked =
    (shard.lockedFlagId ? findRecord(pipeline.flags || [], shard.lockedFlagId, gameId) : undefined) ||
    ensureFlag(pipeline, gameId, {
      key: lockedFlagKey(shard.key) || `locked_shard_${shard.id.slice(0, 8)}`,
      name: `Locked ${shard.name}`,
      type: 'bool',
      default: false,
      description: `Locked mirror for shard ${shard.key || shard.id}`
    })
  return { collected, locked, shardsLocked: ensureShardsLockedFlag(pipeline, gameId) }
}

export function bindGameShard(pipeline: AssetPipelineProject, gameId: string, shard: GameShard): GameShard {
  const next: GameShard = { ...shard }
  if (shard.collectedFlagId) {
    const flag = findRecord(pipeline.flags || [], shard.collectedFlagId, gameId)
    if (flag) next.collectedFlagId = flag.id
  }
  if (shard.lockedFlagId) {
    const flag = findRecord(pipeline.flags || [], shard.lockedFlagId, gameId)
    if (flag) next.lockedFlagId = flag.id
  }
  if (shard.symbolAssetId) {
    const asset = visualInGame(pipeline, gameId, shard.symbolAssetId)
    if (asset) next.symbolAssetId = asset.id
  }
  if (shard.toneAudioId) {
    const asset = audioInGame(pipeline, gameId, shard.toneAudioId)
    if (asset) next.toneAudioId = asset.id
  }
  return next
}

export function bindShardSet(pipeline: AssetPipelineProject, gameId: string, set: ShardSet): ShardSet {
  const next: ShardSet = { ...set, shardIds: [...set.shardIds] }
  next.shardIds = next.shardIds.map((id) => findRecord(pipeline.shards || [], id, gameId)?.id || id)
  if (set.lockInSceneId) {
    const scenes = (pipeline.scenes || []).filter((s) => s.gameId === gameId)
    const found = scenes.find((s) => s.id === set.lockInSceneId) || scenes.find((s) => s.key === set.lockInSceneId)
    if (found) next.lockInSceneId = found.id
  }
  return next
}

export function collectShardUsers(pipeline: AssetPipelineProject, shardId: string): NamedUser[] {
  const users: NamedUser[] = []
  const add = (id: string, name: string, kind: string) => {
    if (!users.some((u) => u.id === id && u.kind === kind)) users.push({ id, name, kind })
  }
  for (const set of pipeline.shardSets || []) {
    if (set.shardIds.includes(shardId)) add(set.id, set.name || set.key || set.id, 'shardSet')
  }
  const uses = (effects: Effect[] | undefined) => {
    const ids = new Set<string>()
    collectGrantShardIds(effects, ids)
    return ids.has(shardId)
  }
  for (const t of pipeline.triggers || []) {
    if (uses(t.effects)) add(t.id, t.name, 'trigger')
  }
  for (const e of pipeline.encounters || []) {
    if (uses(e.onWin) || uses(e.onLose)) add(e.id, e.name, 'encounter')
    const lockIn = (e as { lockInSetIds?: string[] }).lockInSetIds
    if (lockIn) {
      for (const setId of lockIn) {
        const set = (pipeline.shardSets || []).find((s) => s.id === setId)
        if (set?.shardIds.includes(shardId)) add(e.id, e.name, 'encounter')
      }
    }
  }
  for (const d of pipeline.dialogues || []) {
    for (const node of d.nodes || []) {
      if (uses(node.effects)) add(d.id, d.name, 'dialogue')
      for (const choice of node.choices || []) {
        if (uses(choice.effects)) add(d.id, d.name, 'dialogue')
      }
    }
  }
  for (const set of pipeline.shardSets || []) {
    if (uses(set.onLockIn)) add(set.id, set.name || set.key || set.id, 'shardSet')
  }
  return users
}

export function collectShardSetUsers(pipeline: AssetPipelineProject, setId: string): NamedUser[] {
  const users: NamedUser[] = []
  for (const t of pipeline.triggers || []) {
    if (t.kind === 'onShardLockIn' && t.sourceRef === setId) {
      users.push({ id: t.id, name: t.name, kind: 'trigger' })
    }
  }
  for (const e of pipeline.encounters || []) {
    const lockIn = (e as { lockInSetIds?: string[] }).lockInSetIds
    if (lockIn?.includes(setId)) users.push({ id: e.id, name: e.name, kind: 'encounter' })
  }
  return users
}

export function assertCanRemoveShard(pipeline: AssetPipelineProject, shardId: string, name: string): void {
  const users = collectShardUsers(pipeline, shardId)
  if (users.length > 0) throw new Error(formatInUseError('shard', name, users))
}

export function assertCanRemoveShardSet(pipeline: AssetPipelineProject, setId: string, name: string): void {
  const users = collectShardSetUsers(pipeline, setId)
  if (users.length > 0) throw new Error(formatInUseError('shard set', name, users))
}

export function shardOwnsFlag(pipeline: AssetPipelineProject, flagId: string): GameShard | undefined {
  return (pipeline.shards || []).find((s) => s.collectedFlagId === flagId || s.lockedFlagId === flagId)
}

export function applyGrantShard(
  pipeline: AssetPipelineProject,
  gameId: string,
  effects: Effect[] | undefined,
  flags: Map<string, boolean | number>
): GameShard[] {
  const ids = new Set<string>()
  collectGrantShardIds(effects, ids)
  const granted: GameShard[] = []
  for (const id of ids) {
    const shard = findRecord(pipeline.shards || [], id, gameId)
    if (!shard) continue
    if (shard.collectedFlagId) flags.set(shard.collectedFlagId, true)
    granted.push(shard)
  }
  return granted
}

/**
 * Export a flag ref as the flag record's id, matching flags[].id in the
 * manifest — the same form every other flag ref uses. Studio may store a
 * uuid or a key; Unity resolves refs by the exported flag id, not the key.
 */
export function exportFlagRef(
  pipeline: AssetPipelineProject,
  gameId: string,
  flagId: string | undefined
): string {
  const raw = String(flagId || '').trim()
  if (!raw) return ''
  const resolved = resolveFlagRef(pipeline, gameId, raw)
  return resolved.id || raw
}

export function exportShardRecord(pipeline: AssetPipelineProject, shard: GameShard): GameShard {
  const out: GameShard = {
    ...shard,
    collectedFlagId: exportFlagRef(pipeline, shard.gameId, shard.collectedFlagId),
    lockedFlagId: exportFlagRef(pipeline, shard.gameId, shard.lockedFlagId)
  }
  return out
}

export function exportShardSetRecord(set: ShardSet, shards: GameShard[]): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: set.id,
    gameId: set.gameId,
    shardIds: set.shardIds,
    sequenceLength: set.sequenceLength,
    sequence: set.sequence && set.sequence.length === set.sequenceLength ? set.sequence : defaultSetSequence(set, shards),
    major: set.major,
    onLockIn: set.onLockIn || []
  }
  if (set.key) out.key = set.key
  if (set.name) out.name = set.name
  if (set.lockInSceneId) out.lockInSceneId = set.lockInSceneId
  return out
}
