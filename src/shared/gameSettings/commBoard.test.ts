/**
 * Phase B: comm_board module, hover lock-in chain, pattern, miss life.
 * Isolated and game-agnostic. Run: npx tsx src/shared/gameSettings/commBoard.test.ts
 */
import assert from 'node:assert/strict'
import { emptyGameSettings } from '../studio/schema'
import type { AssetPipelineProject, Encounter, GameEncounterModule, ShardSet } from '../types/assetPipeline'
import { normalizeModule } from './encounterSettings'
import { applyContentBundleIsolated } from '../worldContent/apply'
import { ContentApplyError } from '../worldContent/issues'
import { ensureShardFlags } from '../story/shards'
import {
  COMM_BOARD_MODULE_ID,
  implicitGrantShardIds,
  lintCommBoardAndChains,
  lintDualGrant,
  lintMissDamageValue,
  lintRetryAttempts,
  stampCommBoardExportFields
} from './commBoard'

const now = '2026-01-01T00:00:00.000Z'

function base(): AssetPipelineProject {
  const modules: GameEncounterModule[] = [
    normalizeModule({
      id: COMM_BOARD_MODULE_ID,
      label: 'Comm board',
      typeIds: ['puzzle']
    }),
    normalizeModule({
      id: 'hover_test',
      label: 'Hover test',
      typeIds: ['minigame'],
      paramSpecs: [{ key: 'lanes', type: 'int', min: 1, default: 3 }]
    })
  ]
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
        settings: { ...emptyGameSettings(), modules },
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
    gameDefinitions: [
      {
        id: 'def-a',
        gameId: 'game-a',
        stage: 'MVP',
        pillars: [],
        puzzleCore: '',
        storySynopsis: '',
        cast: [],
        linkedAssets: { poses: [], clips: [], presets: [] },
        themeSlots: [],
        interactions: [],
        tuningProfiles: [
          {
            id: 'tune-comm',
            name: 'Comm default',
            params: {
              padCount: 4,
              sequenceLengths: [2, 3],
              missSpendsLife: true,
              missDamage: 10,
              missFeedback: 'static'
            }
          }
        ],
        keepCutInvent: { keep: [], cut: [], invent: [] },
        mvpBoard: [],
        markdownSource: '',
        createdAt: now,
        updatedAt: now
      }
    ],
    visualAssets: [],
    assetStates: [],
    fonts: [],
    palettes: [],
    eventDefinitions: [],
    eventBindings: [],
    audioAssets: [],
    worlds: [
      {
        id: 'world-a',
        gameId: 'game-a',
        name: 'World A',
        order: 1,
        schemaVersion: 2,
        createdAt: now,
        updatedAt: now
      }
    ],
    stages: [
      {
        id: 'stage-a',
        gameId: 'game-a',
        worldId: 'world-a',
        name: 'Stage A',
        order: 1,
        schemaVersion: 2,
        createdAt: now,
        updatedAt: now
      }
    ],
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

function addShard(pipeline: AssetPipelineProject, id: string, key: string, pad: number) {
  const shard = {
    id,
    gameId: 'game-a',
    key,
    name: key,
    color: '#2EC4B6',
    padIndex: pad,
    collectedFlagId: '',
    lockedFlagId: '',
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  }
  const flags = ensureShardFlags(pipeline, 'game-a', shard)
  shard.collectedFlagId = flags.collected.id
  shard.lockedFlagId = flags.locked.id
  pipeline.shards = pipeline.shards || []
  pipeline.shards.push(shard)
  return shard
}

function testModuleDefaults(): void {
  const mod = normalizeModule({ id: 'comm_board', label: 'Comm board', typeIds: ['puzzle'] })
  assert.ok(mod.paramSpecs?.some((s) => s.key === 'padCount' && s.type === 'int' && s.min === 4))
  assert.ok(mod.paramSpecs?.some((s) => s.key === 'sequenceLengths' && s.type === 'intList'))
  const retry = mod.paramSpecs?.find((s) => s.key === 'retryAttempts')
  assert.equal(retry?.type, 'int')
  assert.equal(retry?.min, 1)
  assert.equal(retry?.required, undefined)
  assert.deepEqual(mod.winConditions, ['sequence'])
  assert.throws(
    () => normalizeModule({ id: 'comm_board', label: 'Comm board', typeIds: ['battle'] }),
    /puzzle/
  )
  console.log('✓ comm_board defaults and typeIds')
}

function testMissAndRetry(): void {
  assert.equal(lintMissDamageValue(undefined, 'p', true).some((i) => i.level === 'error'), true)
  assert.equal(lintMissDamageValue(15, 'p', true).some((i) => i.level === 'error'), true)
  assert.equal(lintMissDamageValue(10, 'p', true).length, 0)
  assert.equal(lintMissDamageValue(20, 'p', true).length, 0)
  assert.ok(lintMissDamageValue(30, 'p', true).some((i) => i.level === 'warning'))
  assert.equal(lintRetryAttempts(undefined, 'p').length, 0)
  assert.equal(lintRetryAttempts(null, 'p').length, 0)
  assert.ok(lintRetryAttempts(0, 'p').some((i) => i.level === 'error'))
  assert.equal(lintRetryAttempts(1, 'p').length, 0)
  console.log('✓ missDamage 10/20 and retryAttempts')
}

function testHoverChainAndDualGrant(): void {
  const pipeline = base()
  const a = addShard(pipeline, 'sh-a', 'alpha', 1)
  const b = addShard(pipeline, 'sh-b', 'beta', 2)
  const c = addShard(pipeline, 'sh-c', 'gamma', 3)
  const d = addShard(pipeline, 'sh-d', 'delta', 4)
  const e = addShard(pipeline, 'sh-e', 'epsilon', 1)
  const setA: ShardSet = {
    id: 'set-a',
    gameId: 'game-a',
    key: 'pair',
    shardIds: [a.id, b.id],
    sequenceLength: 2,
    major: false,
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  }
  const setB: ShardSet = {
    id: 'set-b',
    gameId: 'game-a',
    key: 'trio',
    shardIds: [c.id, d.id, e.id],
    sequenceLength: 3,
    major: false,
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  }
  pipeline.shardSets = [setA, setB]
  const comm: Encounter = {
    id: 'enc-comm',
    gameId: 'game-a',
    stageId: 'stage-a',
    key: 'enc-comm-lockin',
    name: 'Lock-in',
    typeId: 'puzzle',
    moduleId: 'comm_board',
    tuningProfileId: 'tune-comm',
    pattern: {
      rounds: 2,
      defaultVariation: 'normal',
      defaultSequenceSource: 'authored',
      roundsSpec: [
        { index: 1, variation: 'normal', sequenceSource: 'authored', sequence: [1, 2] },
        { index: 2, variation: 'reverse', sequenceSource: 'authored', sequence: [1, 2, 3] }
      ]
    },
    stars: [],
    order: 1,
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  }
  const hover: Encounter = {
    id: 'enc-hover',
    gameId: 'game-a',
    stageId: 'stage-a',
    key: 'enc-hover-test',
    name: 'Hover',
    typeId: 'minigame',
    moduleId: 'hover_test',
    lockInEncounterId: comm.id,
    lockInSetIds: [setA.id, setB.id],
    onWin: [{ setFlag: { flagId: 'flag-x', value: true } }],
    stars: [],
    order: 2,
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  }
  pipeline.encounters = [comm, hover]
  const issues = lintCommBoardAndChains(pipeline, 'game-a')
  assert.equal(issues.filter((i) => i.level === 'error').length, 0, issues.map((i) => i.message).join('; '))
  const implicit = implicitGrantShardIds(pipeline, hover)
  assert.deepEqual(implicit.map((s) => s.key).sort(), ['alpha', 'beta', 'delta', 'epsilon', 'gamma'])

  pipeline.encounters[1] = {
    ...hover,
    onWin: [...(hover.onWin || []), { grantShard: { shardId: a.id } }]
  }
  const dual = lintDualGrant(pipeline, 'game-a')
  assert.ok(dual.some((i) => i.level === 'error' && /implicitly granted/.test(i.message)), dual.map((i) => i.message).join('; '))

  const stamped = stampCommBoardExportFields(pipeline, comm)
  assert.equal(stamped.missDamage, 10)
  assert.equal(stamped.missFeedback, 'static')
  assert.equal(stamped.missSpendsLife, true)
  assert.equal(stamped.retryAttempts, undefined)

  pipeline.gameDefinitions[0]!.tuningProfiles.push({
    id: 'tune-hover',
    name: 'Hover lanes',
    params: { lanes: 2 }
  })
  pipeline.encounters[1] = { ...hover, tuningProfileId: 'tune-hover' }
  const lanesIssues = lintCommBoardAndChains(pipeline, 'game-a')
  assert.equal(
    lanesIssues.filter((i) => i.level === 'error').length,
    0,
    lanesIssues.filter((i) => i.level === 'error').map((i) => i.message).join('; ')
  )
  pipeline.encounters[1] = hover

  console.log('✓ hover chain, implicit grant, dual-grant lint, export stamp')
}

function testEnemyRefusedAndApply(): void {
  const pipeline = base()
  addShard(pipeline, 'sh-a', 'alpha', 1)
  const { pipeline: next } = applyContentBundleIsolated(pipeline, 'game-a', {
    shards: [{ key: 'beta', name: 'Beta', color: '#FF6B6B', padIndex: 2 }],
    shardSets: [{ key: 'pair', shardIds: ['@alpha', '@beta'], sequenceLength: 2, major: false }],
    encounters: [
      {
        key: 'enc-comm-lockin',
        name: 'Lock-in',
        stageId: 'stage-a',
        typeId: 'puzzle',
        moduleId: 'comm_board',
        tuningProfileId: 'tune-comm',
        pattern: { rounds: 1, defaultVariation: 'normal', roundsSpec: [{ index: 1, sequence: [1, 2] }] }
      },
      {
        key: 'enc-hover-test',
        name: 'Hover',
        stageId: 'stage-a',
        typeId: 'minigame',
        moduleId: 'hover_test',
        lockInEncounterId: '@enc-comm-lockin',
        lockInSetIds: ['@pair']
      }
    ]
  })
  const hover = next.encounters.find((e) => e.key === 'enc-hover-test')!
  const comm = next.encounters.find((e) => e.key === 'enc-comm-lockin')!
  assert.equal(hover.lockInEncounterId, comm.id)
  assert.equal(hover.lockInSetIds?.[0], next.shardSets?.find((s) => s.key === 'pair')?.id)
  assert.equal(comm.pattern?.rounds, 1)

  const commWithEnemy = { ...comm, enemies: [{ enemyId: 'en-scout' }] }
  next.encounters = next.encounters.map((e) => (e.id === comm.id ? commWithEnemy : e))
  next.enemies = [
    {
      id: 'en-scout',
      gameId: 'game-a',
      name: 'Scout',
      characterId: 'char-a',
      moduleId: 'comm_board',
      winCondition: { kind: 'locks', params: { count: 3 } },
      stats: {},
      poses: {},
      schemaVersion: 2,
      createdAt: now,
      updatedAt: now
    }
  ]
  const enemyIssues = lintCommBoardAndChains(next, 'game-a')
  assert.ok(
    enemyIssues.some((i) => i.level === 'error' && /cannot have enemies/.test(i.message)),
    enemyIssues.map((i) => i.message).join('; ')
  )
  console.log('✓ content apply lock-in refs and enemy refusal')
}

function main(): void {
  testModuleDefaults()
  testMissAndRetry()
  testHoverChainAndDualGrant()
  testEnemyRefusedAndApply()
  console.log('\n✓ comm_board tests passed')
}

main()
