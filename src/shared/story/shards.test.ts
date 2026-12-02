/**
 * Phase A shard catalog, sets, grantShard, lock-in lint, and flag mirrors.
 * Isolated and game-agnostic. Run: npx tsx src/shared/story/shards.test.ts
 */
import assert from 'node:assert/strict'
import { emptyGameSettings } from '../studio/schema'
import type { AssetPipelineProject, Effect, GameShard, ShardSet } from '../types/assetPipeline'
import { parseEffects, validateEffects } from './conditions'
import { validateTrigger } from './triggers'
import { applyContentBundleIsolated } from '../worldContent/apply'
import { ContentApplyError } from '../worldContent/issues'
import {
  applyGrantShard,
  defaultSetSequence,
  exportFlagRef,
  exportShardRecord,
  ensureShardFlags,
  lintShardSetMembership,
  lintShardsAndSets,
  SHARDS_LOCKED_FLAG_KEY,
  validateGameShard,
  validateShardSet
} from './shards'

const now = '2026-01-01T00:00:00.000Z'

function base(): AssetPipelineProject {
  return {
    schemaVersion: 2,
    id: 'studio',
    name: 'Studio',
    description: '',
    games: [
      {
        id: 'game-a',
        name: 'Game A',
        engine: 'unity',
        exportRoot: './exports/a',
        settings: emptyGameSettings(),
        createdAt: now,
        updatedAt: now
      }
    ],
    characters: [],
    poses: [],
    clips: [],
    scenePresets: [],
    scenes: [],
    storyboards: [],
    storyboardShots: [],
    exportProfiles: [],
    gameDefinitions: [],
    visualAssets: [],
    assetStates: [],
    fonts: [],
    palettes: [],
    eventDefinitions: [],
    eventBindings: [],
    audioAssets: [],
    worlds: [],
    stages: [],
    encounters: [],
    regions: [],
    enemies: [],
    attackTables: [],
    difficultyProfiles: [],
    flags: [],
    triggers: [],
    npcs: [],
    dialogues: [],
    storyCircles: [],
    revealTokens: [],
    shards: [],
    shardSets: [],
    createdAt: now,
    updatedAt: now
  }
}

function addShard(pipeline: AssetPipelineProject, partial: Partial<GameShard> & Pick<GameShard, 'id' | 'key' | 'name' | 'color' | 'padIndex'>): GameShard {
  const known: GameShard = {
    gameId: 'game-a',
    collectedFlagId: '',
    lockedFlagId: '',
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now,
    ...partial
  }
  const flags = ensureShardFlags(pipeline, 'game-a', known)
  known.collectedFlagId = flags.collected.id
  known.lockedFlagId = flags.locked.id
  pipeline.shards = pipeline.shards || []
  pipeline.shards.push(known)
  return known
}

function testValidateAndFlags(): void {
  const pipeline = base()
  const shard = addShard(pipeline, {
    id: 'sh-a',
    key: 'alpha',
    name: 'Alpha',
    color: '#2EC',
    padIndex: 1
  })
  const issues = validateGameShard(pipeline, shard)
  assert.equal(issues.filter((i) => i.level === 'error').length, 0, issues.map((i) => i.message).join('; '))
  const collected = pipeline.flags.find((f) => f.key === 'shard_alpha')
  const locked = pipeline.flags.find((f) => f.key === 'locked_shard_alpha')
  const count = pipeline.flags.find((f) => f.key === SHARDS_LOCKED_FLAG_KEY)
  assert.equal(collected?.type, 'bool')
  assert.equal(collected?.default, false)
  assert.equal(locked?.type, 'bool')
  assert.equal(count?.type, 'int')
  assert.equal(count?.default, 0)

  const bad = { ...shard, color: 'teal', padIndex: 0, key: 'alpha' }
  const colorIssues = validateGameShard(pipeline, bad)
  assert.ok(colorIssues.some((i) => /#RGB or #RRGGBB/.test(i.message)))
  assert.ok(colorIssues.some((i) => /padIndex/.test(i.message)))
}

function testMembershipAndDefaults(): void {
  const pipeline = base()
  const a = addShard(pipeline, { id: 'sh-a', key: 'alpha', name: 'Alpha', color: '#2EC4B6', padIndex: 1 })
  const b = addShard(pipeline, { id: 'sh-b', key: 'beta', name: 'Beta', color: '#FF6B6B', padIndex: 2 })
  const set: ShardSet = {
    id: 'set-a',
    gameId: 'game-a',
    key: 'pair',
    shardIds: [a.id, b.id],
    sequenceLength: 4,
    major: false,
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  }
  pipeline.shardSets = [set]
  assert.deepEqual(defaultSetSequence(set, [a, b]), [1, 2, 1, 2])
  assert.equal(validateShardSet(pipeline, set).filter((i) => i.level === 'error').length, 0)
  assert.equal(lintShardSetMembership(pipeline, 'game-a').length, 0)

  const other: ShardSet = {
    ...set,
    id: 'set-b',
    key: 'other',
    shardIds: [b.id]
  }
  pipeline.shardSets = [set, other]
  const membership = lintShardSetMembership(pipeline, 'game-a')
  assert.equal(membership.filter((i) => i.level === 'error').length, 0, membership.map((i) => i.message).join('; '))
  assert.ok(
    membership.some((i) => i.level === 'warning' && /two sets|more than one|already belongs/i.test(i.message)),
    membership.map((i) => i.message).join('; ')
  )
}

function testGrantShardAndTrigger(): void {
  const pipeline = base()
  const shard = addShard(pipeline, { id: 'sh-a', key: 'alpha', name: 'Alpha', color: '#ABC', padIndex: 1 })
  const issues: { level: string; message: string }[] = []
  const effects = parseEffects([{ grantShard: { shardId: '@alpha' } }], 'effects', issues as any)
  assert.equal(issues.length, 0)
  const bound: Effect[] = effects.map((e) =>
    'grantShard' in e ? { grantShard: { shardId: shard.id } } : e
  )
  assert.equal(validateEffects(pipeline, 'game-a', bound, 'effects').length, 0)
  const flags = new Map<string, boolean | number>()
  const granted = applyGrantShard(pipeline, 'game-a', bound, flags)
  assert.equal(granted[0]?.id, shard.id)
  assert.equal(flags.get(shard.collectedFlagId), true)

  pipeline.shardSets = [
    {
      id: 'set-a',
      gameId: 'game-a',
      key: 'pair',
      shardIds: [shard.id],
      sequenceLength: 1,
      major: false,
      schemaVersion: 2,
      createdAt: now,
      updatedAt: now
    }
  ]
  const triggerIssues = validateTrigger(pipeline, {
    id: 'trg-a',
    gameId: 'game-a',
    name: 'On lock',
    key: 'on_lock',
    kind: 'onShardLockIn',
    sourceRef: 'set-a',
    once: true,
    effects: [],
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  })
  assert.equal(triggerIssues.filter((i) => i.level === 'error').length, 0, triggerIssues.map((i) => i.message).join('; '))

  const missing = validateTrigger(pipeline, {
    id: 'trg-b',
    gameId: 'game-a',
    name: 'Missing set',
    kind: 'onShardLockIn',
    sourceRef: 'missing',
    once: true,
    effects: [],
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  })
  assert.ok(missing.some((i) => i.level === 'error' && /shard set/.test(i.message)))
}

function testContentApply(): void {
  const pipeline = base()
  const { pipeline: next, result } = applyContentBundleIsolated(pipeline, 'game-a', {
    shards: [
      { key: 'alpha', name: 'Alpha', color: '#2EC4B6', padIndex: 1 },
      { key: 'beta', name: 'Beta', color: '#FF6B6B', padIndex: 2 }
    ],
    shardSets: [
      { key: 'pair', name: 'Pair', shardIds: ['@alpha', '@beta'], sequenceLength: 3, major: false }
    ],
    triggers: [
      {
        key: 'on_pair_lock',
        name: 'Pair lock',
        kind: 'onShardLockIn',
        sourceRef: '@pair',
        once: true,
        effects: [{ grantShard: { shardId: '@alpha' } }]
      }
    ]
  })
  assert.equal(result.issues.filter((i) => i.level === 'error').length, 0, result.issues.map((i) => i.message).join('; '))
  const shards = next.shards || []
  assert.equal(shards.length, 2)
  assert.ok(next.flags?.some((f) => f.key === 'shard_alpha' && f.type === 'bool'))
  assert.ok(next.flags?.some((f) => f.key === 'locked_shard_beta'))
  assert.ok(next.flags?.some((f) => f.key === SHARDS_LOCKED_FLAG_KEY && f.type === 'int' && f.default === 0))
  const set = next.shardSets?.find((s) => s.key === 'pair')
  assert.ok(set)
  assert.equal(set!.shardIds.length, 2)
  assert.ok(set!.shardIds.every((id) => !id.startsWith('@')))
  const trigger = next.triggers?.find((t) => t.key === 'on_pair_lock')
  assert.equal(trigger?.kind, 'onShardLockIn')
  assert.equal(trigger?.once, true)
  assert.equal(trigger?.sourceRef, set!.id)
  const grant = trigger?.effects.find((e) => 'grantShard' in e)
  assert.ok(grant && 'grantShard' in grant)
  assert.equal(grant.grantShard.shardId, shards.find((s) => s.key === 'alpha')?.id)

  const { result: overlapResult } = applyContentBundleIsolated(next, 'game-a', {
    shardSets: [{ key: 'other', shardIds: ['@beta'], sequenceLength: 1, major: false }]
  })
  assert.equal(overlapResult.issues.filter((i) => i.level === 'error').length, 0, overlapResult.issues.map((i) => i.message).join('; '))
  assert.ok(
    overlapResult.issues.some((i) => i.level === 'warning' && /more than one set/.test(i.message)),
    overlapResult.issues.map((i) => i.message).join('; ')
  )
}

function testLintGrantRevealAsShard(): void {
  const pipeline = base()
  const shard = addShard(pipeline, { id: 'sh-a', key: 'alpha', name: 'Alpha', color: '#ABC', padIndex: 1 })
  const effects: Effect[] = [{ grantRevealToken: { tokenId: shard.id } }]
  const issues = lintShardsAndSets(pipeline, 'game-a')
  // no token grant in catalog yet
  assert.ok(issues.every((i) => !/grantRevealToken cannot target shard/.test(i.message)))
  const effectIssues = validateEffects(pipeline, 'game-a', effects, 'effects')
  assert.ok(effectIssues.some((i) => /grantRevealToken cannot target shard/.test(i.message)))
}

function testExportFlagRefs(): void {
  const pipeline = base()
  const shard = addShard(pipeline, { id: 'sh-a', key: 'alpha', name: 'Alpha', color: '#ABC', padIndex: 1 })
  const exported = exportShardRecord(pipeline, shard)
  assert.equal(exported.collectedFlagId, shard.collectedFlagId)
  assert.equal(exported.lockedFlagId, shard.lockedFlagId)
  const collected = pipeline.flags.find((f) => f.id === exported.collectedFlagId)
  const locked = pipeline.flags.find((f) => f.id === exported.lockedFlagId)
  assert.equal(collected?.key, 'shard_alpha')
  assert.equal(locked?.key, 'locked_shard_alpha')
  assert.equal(exportFlagRef(pipeline, 'game-a', '@shard_alpha'), collected!.id)
  assert.equal(exportFlagRef(pipeline, 'game-a', 'locked_shard_alpha'), locked!.id)
  assert.equal(exportFlagRef(pipeline, 'game-a', '@missing_flag'), '@missing_flag')
}

function main(): void {
  testValidateAndFlags()
  testMembershipAndDefaults()
  testGrantShardAndTrigger()
  testContentApply()
  testLintGrantRevealAsShard()
  testExportFlagRefs()
  console.log('\n✓ shard catalog tests passed')
}

main()
