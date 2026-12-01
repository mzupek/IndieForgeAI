/**
 * Shard catalog and shard-set CRUD. Auto flags: shard_<key>, locked_shard_<key>, shards_locked.
 * Does not write the live studio unless the caller points at it; tests use dataDirOverride.
 */

import type { AssetPipelineProject, Effect, GameShard, ShardSet } from '@shared/types/assetPipeline'
import { getAssetPipeline, readStudio, updateAssetPipeline } from './studioStorage'
import { requireGame } from '@shared/worldContent/scope'
import { nowIso } from '@shared/worldContent/keys'
import { overlayRecord } from '@shared/worldContent/apply'
import { RECORD_SCHEMA_VERSION, requireIdOrKey } from '@shared/worldContent/validate'
import { errorMessages, type ContentIssue } from '@shared/worldContent/issues'
import { bindEffects } from '@shared/story/conditions'
import {
  assertCanRemoveShard,
  assertCanRemoveShardSet,
  bindGameShard,
  bindShardSet,
  ensureShardFlags,
  shardsOf,
  shardSetsOf,
  validateGameShard,
  validateShardSet,
  lintShardSetMembership
} from '@shared/story/shards'

export interface WriteOptions {
  dataDirOverride?: string
  dryRun?: boolean
}

export interface ShardInput {
  key?: string
  name?: string
  color?: string
  symbolAssetId?: string | null
  padIndex?: number
  toneAudioId?: string | null
}

export interface ShardSetInput {
  key?: string
  name?: string | null
  shardIds?: string[]
  sequenceLength?: number
  sequence?: number[] | null
  major?: boolean
  lockInSceneId?: string | null
  onLockIn?: Effect[] | null
}

function throwIssues(issues: ContentIssue[]): void {
  const errors = issues.filter((i) => i.level === 'error')
  if (errors.length) throw new Error(errorMessages(issues))
}

function newId(): string {
  return globalThis.crypto.randomUUID()
}

async function mutatePipeline<T>(
  options: WriteOptions | undefined,
  mutator: (pipeline: AssetPipelineProject) => T
): Promise<T> {
  const pipeline = await getAssetPipeline(options?.dataDirOverride)
  const value = mutator(pipeline)
  if (!options?.dryRun) await updateAssetPipeline(pipeline, options?.dataDirOverride)
  return value
}

export async function listShards(gameId: string, dataDirOverride?: string): Promise<GameShard[]> {
  const pipeline = (await readStudio(dataDirOverride)).assetPipeline
  requireGame(pipeline, gameId)
  return shardsOf(pipeline, gameId)
    .slice()
    .sort((a, b) => a.padIndex - b.padIndex || a.name.localeCompare(b.name))
}

export async function showShard(gameId: string, idOrKey: string, dataDirOverride?: string): Promise<GameShard> {
  const pipeline = (await readStudio(dataDirOverride)).assetPipeline
  requireGame(pipeline, gameId)
  return requireIdOrKey(pipeline.shards || [], idOrKey, gameId, 'Shard')
}

export async function createShard(
  gameId: string,
  input: ShardInput,
  options?: WriteOptions
): Promise<{ record: GameShard }> {
  const record = await mutatePipeline(options, (pipeline) => {
    requireGame(pipeline, gameId)
    if (!pipeline.shards) pipeline.shards = []
    if (!pipeline.flags) pipeline.flags = []
    const known: GameShard = {
      id: newId(),
      gameId,
      name: String(input.name || '').trim(),
      color: String(input.color || '').trim(),
      padIndex: input.padIndex ?? 0,
      collectedFlagId: '',
      lockedFlagId: '',
      schemaVersion: RECORD_SCHEMA_VERSION,
      createdAt: nowIso(),
      updatedAt: nowIso()
    }
    if (input.key) known.key = input.key
    if (input.symbolAssetId) known.symbolAssetId = input.symbolAssetId
    if (input.toneAudioId) known.toneAudioId = input.toneAudioId
    const flags = ensureShardFlags(pipeline, gameId, known)
    known.collectedFlagId = flags.collected.id
    known.lockedFlagId = flags.locked.id
    const bound = bindGameShard(pipeline, gameId, known)
    throwIssues(validateGameShard(pipeline, bound))
    pipeline.shards.push(bound)
    return bound
  })
  return { record }
}

export async function updateShard(
  gameId: string,
  idOrKey: string,
  patch: ShardInput,
  options?: WriteOptions
): Promise<{ record: GameShard }> {
  const record = await mutatePipeline(options, (pipeline) => {
    requireGame(pipeline, gameId)
    const existing = requireIdOrKey(pipeline.shards || [], idOrKey, gameId, 'Shard')
    const next: GameShard = overlayRecord(existing, {
      ...existing,
      name: patch.name !== undefined ? String(patch.name).trim() : existing.name,
      color: patch.color !== undefined ? String(patch.color).trim() : existing.color,
      key: patch.key !== undefined ? patch.key : existing.key,
      padIndex: patch.padIndex !== undefined ? Number(patch.padIndex) : existing.padIndex,
      updatedAt: nowIso()
    })
    if (patch.key === '') delete next.key
    if (patch.symbolAssetId !== undefined) {
      if (!patch.symbolAssetId) delete next.symbolAssetId
      else next.symbolAssetId = patch.symbolAssetId
    }
    if (patch.toneAudioId !== undefined) {
      if (!patch.toneAudioId) delete next.toneAudioId
      else next.toneAudioId = patch.toneAudioId
    }
    const flags = ensureShardFlags(pipeline, gameId, next)
    next.collectedFlagId = flags.collected.id
    next.lockedFlagId = flags.locked.id
    const bound = bindGameShard(pipeline, gameId, next)
    throwIssues(validateGameShard(pipeline, bound))
    const idx = (pipeline.shards || []).findIndex((s) => s.id === existing.id)
    if (idx >= 0) pipeline.shards![idx] = bound
    return bound
  })
  return { record }
}

export async function removeShard(
  gameId: string,
  idOrKey: string,
  options?: WriteOptions
): Promise<{ removed: string }> {
  return mutatePipeline(options, (pipeline) => {
    requireGame(pipeline, gameId)
    const shard = requireIdOrKey(pipeline.shards || [], idOrKey, gameId, 'Shard')
    assertCanRemoveShard(pipeline, shard.id, shard.name)
    pipeline.shards = (pipeline.shards || []).filter((s) => s.id !== shard.id)
    const autoIds = new Set([shard.collectedFlagId, shard.lockedFlagId])
    pipeline.flags = (pipeline.flags || []).filter((f) => {
      if (!autoIds.has(f.id)) return true
      const stillUsed = (pipeline.shards || []).some(
        (s) => s.collectedFlagId === f.id || s.lockedFlagId === f.id
      )
      return stillUsed
    })
    return { removed: shard.id }
  })
}

export async function listShardSets(gameId: string, dataDirOverride?: string): Promise<ShardSet[]> {
  const pipeline = (await readStudio(dataDirOverride)).assetPipeline
  requireGame(pipeline, gameId)
  return shardSetsOf(pipeline, gameId)
    .slice()
    .sort((a, b) => (a.key || a.id).localeCompare(b.key || b.id))
}

export async function showShardSet(gameId: string, idOrKey: string, dataDirOverride?: string): Promise<ShardSet> {
  const pipeline = (await readStudio(dataDirOverride)).assetPipeline
  requireGame(pipeline, gameId)
  return requireIdOrKey(pipeline.shardSets || [], idOrKey, gameId, 'Shard set')
}

export async function createShardSet(
  gameId: string,
  input: ShardSetInput,
  options?: WriteOptions
): Promise<{ record: ShardSet }> {
  const record = await mutatePipeline(options, (pipeline) => {
    requireGame(pipeline, gameId)
    if (!pipeline.shardSets) pipeline.shardSets = []
    const known: ShardSet = {
      id: newId(),
      gameId,
      shardIds: input.shardIds ? [...input.shardIds] : [],
      sequenceLength: input.sequenceLength ?? 0,
      major: input.major ?? false,
      schemaVersion: RECORD_SCHEMA_VERSION,
      createdAt: nowIso(),
      updatedAt: nowIso()
    }
    if (input.key) known.key = input.key
    if (input.name) known.name = input.name
    if (input.sequence) known.sequence = input.sequence
    if (input.lockInSceneId) known.lockInSceneId = input.lockInSceneId
    if (input.onLockIn) known.onLockIn = bindEffects(pipeline, gameId, input.onLockIn)
    const bound = bindShardSet(pipeline, gameId, known)
    const membershipPipeline = { ...pipeline, shardSets: [...(pipeline.shardSets || []), bound] }
    throwIssues([
      ...validateShardSet(membershipPipeline, bound),
      ...lintShardSetMembership(membershipPipeline, gameId)
    ])
    pipeline.shardSets.push(bound)
    return bound
  })
  return { record }
}

export async function updateShardSet(
  gameId: string,
  idOrKey: string,
  patch: ShardSetInput,
  options?: WriteOptions
): Promise<{ record: ShardSet }> {
  const record = await mutatePipeline(options, (pipeline) => {
    requireGame(pipeline, gameId)
    const existing = requireIdOrKey(pipeline.shardSets || [], idOrKey, gameId, 'Shard set')
    const next: ShardSet = overlayRecord(existing, {
      ...existing,
      key: patch.key !== undefined ? patch.key : existing.key,
      shardIds: patch.shardIds !== undefined ? [...patch.shardIds] : existing.shardIds,
      sequenceLength: patch.sequenceLength !== undefined ? Number(patch.sequenceLength) : existing.sequenceLength,
      major: patch.major !== undefined ? Boolean(patch.major) : existing.major,
      updatedAt: nowIso()
    })
    if (patch.key === '') delete next.key
    if (patch.name !== undefined) {
      if (!patch.name) delete next.name
      else next.name = patch.name
    }
    if (patch.sequence !== undefined) {
      if (!patch.sequence) delete next.sequence
      else next.sequence = patch.sequence
    }
    if (patch.lockInSceneId !== undefined) {
      if (!patch.lockInSceneId) delete next.lockInSceneId
      else next.lockInSceneId = patch.lockInSceneId
    }
    if (patch.onLockIn !== undefined) {
      if (!patch.onLockIn) delete next.onLockIn
      else next.onLockIn = bindEffects(pipeline, gameId, patch.onLockIn)
    }
    const bound = bindShardSet(pipeline, gameId, next)
    const membershipPipeline: AssetPipelineProject = {
      ...pipeline,
      shardSets: (pipeline.shardSets || []).map((s) => (s.id === existing.id ? bound : s))
    }
    throwIssues([
      ...validateShardSet(membershipPipeline, bound),
      ...lintShardSetMembership(membershipPipeline, gameId)
    ])
    const idx = (pipeline.shardSets || []).findIndex((s) => s.id === existing.id)
    if (idx >= 0) pipeline.shardSets![idx] = bound
    return bound
  })
  return { record }
}

export async function removeShardSet(
  gameId: string,
  idOrKey: string,
  options?: WriteOptions
): Promise<{ removed: string }> {
  return mutatePipeline(options, (pipeline) => {
    requireGame(pipeline, gameId)
    const set = requireIdOrKey(pipeline.shardSets || [], idOrKey, gameId, 'Shard set')
    assertCanRemoveShardSet(pipeline, set.id, set.name || set.key || set.id)
    pipeline.shardSets = (pipeline.shardSets || []).filter((s) => s.id !== set.id)
    return { removed: set.id }
  })
}
