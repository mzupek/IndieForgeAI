/**
 * Phase A shard service. Isolated tmpdir only. Never the live studio.
 * Run: npx tsx --tsconfig tsconfig.node.json src/core/storage/shardService.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { randomUUID } from 'crypto'
import { join } from 'path'
import { tmpdir } from 'os'
import { emptyGameSettings } from '../../shared/studio/schema'
import {
  createShard,
  createShardSet,
  listShards,
  removeShard,
  removeShardSet,
  updateShard
} from './shardService'
import { createTrigger } from './triggerService'
import { buildV3Collections, omitEmptyCollections, validateExportV3 } from './exportV3'
import { getAssetPipeline } from './studioStorage'

const now = '2026-01-01T00:00:00.000Z'

function fixture() {
  return {
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now,
    assetPipeline: {
      schemaVersion: 2,
      id: 'studio',
      name: 'Studio',
      description: '',
      games: [
        {
          id: 'game-a',
          name: 'Game A',
          engine: 'unity' as const,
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
}

async function withDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = join(tmpdir(), `forge-phase-a-shards-${randomUUID()}`)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'studio.json'), JSON.stringify(fixture(), null, 2) + '\n')
  return fn(dir)
}

async function main() {
  await withDir(async (dir) => {
    const a = await createShard(
      'game-a',
      { key: 'alpha', name: 'Alpha', color: '#2EC4B6', padIndex: 1 },
      { dataDirOverride: dir }
    )
    const b = await createShard(
      'game-a',
      { key: 'beta', name: 'Beta', color: '#FF6B6B', padIndex: 2 },
      { dataDirOverride: dir }
    )
    assert.equal(a.record.collectedFlagId.length > 0, true)
    const listed = await listShards('game-a', dir)
    assert.equal(listed.length, 2)

    await assert.rejects(
      () => createShard('game-a', { key: 'alpha', name: 'Dup', color: '#000', padIndex: 3 }, { dataDirOverride: dir }),
      /already used/
    )
    await assert.rejects(
      () => createShard('game-a', { key: 'gamma', name: 'Bad color', color: 'red', padIndex: 3 }, { dataDirOverride: dir }),
      /#RGB or #RRGGBB/
    )
    await assert.rejects(
      () =>
        createShard('game-a', { key: 'gamma', name: 'Dup pad', color: '#000000', padIndex: 1 }, { dataDirOverride: dir }),
      /padIndex/
    )

    const set = await createShardSet(
      'game-a',
      { key: 'pair', name: 'Pair', shardIds: ['@alpha', '@beta'], sequenceLength: 4, major: false },
      { dataDirOverride: dir }
    )
    assert.equal(set.record.shardIds.length, 2)
    assert.ok(!set.record.shardIds.some((id) => id.startsWith('@')))

    const overlap = await createShardSet(
      'game-a',
      { key: 'other', shardIds: ['@beta'], sequenceLength: 1, major: false },
      { dataDirOverride: dir }
    )
    const overlapNotes = [
      ...((overlap as { warnings?: { message?: string }[] }).warnings || []),
      ...((overlap as { issues?: { message?: string; level?: string }[] }).issues || [])
    ]
    // Overlap is a warning, not a refused write. If the service surfaces it, check the text.
    if (overlapNotes.length) {
      assert.ok(
        overlapNotes.some((i) => /two sets|more than one|already belongs/i.test(String(i.message || i))),
        JSON.stringify(overlapNotes)
      )
    }

    await assert.rejects(() => removeShard('game-a', '@alpha', { dataDirOverride: dir }), /in use/)

    const trigger = await createTrigger(
      'game-a',
      {
        name: 'Pair lock',
        key: 'on_pair_lock',
        kind: 'onShardLockIn',
        sourceRef: '@pair',
        once: true,
        effects: []
      },
      { dataDirOverride: dir }
    )
    assert.equal(trigger.record.kind, 'onShardLockIn')
    assert.equal(trigger.record.once, true)
    assert.equal(trigger.record.sourceRef, set.record.id)

    await assert.rejects(() => removeShardSet('game-a', '@pair', { dataDirOverride: dir }), /in use/)

    const pipeline = await getAssetPipeline(dir)
    const game = pipeline.games.find((g) => g.id === 'game-a')!
    const errors = validateExportV3(pipeline, 'game-a').errors
    assert.equal(errors.length, 0, errors.join('; '))
    const collections = omitEmptyCollections(buildV3Collections(pipeline, game))
    assert.ok(Array.isArray(collections.shards) && (collections.shards as unknown[]).length === 2)
    assert.ok(Array.isArray(collections.shardSets) && (collections.shardSets as unknown[]).length === 2)
    const exportedSets = collections.shardSets as { key?: string; sequence?: number[]; shardIds?: string[] }[]
    const exportedSet = exportedSets.find((s) => s.key === 'pair')
    assert.ok(exportedSet)
    assert.deepEqual(exportedSet!.sequence, [1, 2, 1, 2])
    assert.equal('setId' in ((collections.shards as object[])[0] || {}), false)
    const exportedShards = collections.shards as { key?: string; collectedFlagId?: string; lockedFlagId?: string }[]
    const exportedFlags = (collections.flags || []) as { id: string; key: string }[]
    const flagId = (key: string) => exportedFlags.find((f) => f.key === key)?.id
    const alpha = exportedShards.find((s) => s.key === 'alpha')
    const beta = exportedShards.find((s) => s.key === 'beta')
    assert.equal(alpha?.collectedFlagId, flagId('shard_alpha'))
    assert.equal(alpha?.lockedFlagId, flagId('locked_shard_alpha'))
    assert.equal(beta?.collectedFlagId, flagId('shard_beta'))
    assert.equal(beta?.lockedFlagId, flagId('locked_shard_beta'))
    assert.ok(exportedFlags.some((f) => f.id === alpha?.collectedFlagId))
    assert.ok(exportedFlags.some((f) => f.id === alpha?.lockedFlagId))

    const studio = JSON.parse(await readFile(join(dir, 'studio.json'), 'utf-8'))
    assert.equal(studio.assetPipeline.shards.length, 2)
    const flags = studio.assetPipeline.flags
    assert.ok(flags.some((f: { key: string }) => f.key === 'shard_alpha'))
    assert.ok(flags.some((f: { key: string }) => f.key === 'locked_shard_beta'))
    assert.ok(flags.some((f: { key: string; type: string; default: number }) => f.key === 'shards_locked' && f.type === 'int' && f.default === 0))

    await updateShard('game-a', '@alpha', { name: 'Alpha 2' }, { dataDirOverride: dir })
    const renamed = await listShards('game-a', dir)
    assert.equal(renamed.find((s) => s.key === 'alpha')?.name, 'Alpha 2')

    // dry-run must not write
    const before = await readFile(join(dir, 'studio.json'), 'utf-8')
    await createShard(
      'game-a',
      { key: 'gamma', name: 'Gamma', color: '#111111', padIndex: 3 },
      { dataDirOverride: dir, dryRun: true }
    )
    assert.equal(await readFile(join(dir, 'studio.json'), 'utf-8'), before)
    void b
    void trigger
  })
  console.log('\n✓ shard service tests passed')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
