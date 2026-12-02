/**
 * Phase C: comm board growth, Echo, continues, noise, phases, world start, replay.
 * Isolated and game-agnostic. Run: npx tsx src/shared/gameSettings/commCampaign.test.ts
 */
import assert from 'node:assert/strict'
import { emptyGameSettings } from '../studio/schema'
import type { AssetPipelineProject, Encounter, GamePower, NoiseProfile } from '../types/assetPipeline'
import { applyMemoryPadAttackKindDefaults, MEMORY_PAD_ATTACK_KINDS } from './memoryPad'
import { normalizeModule } from './encounterSettings'
import { parseEffects, validateEffects } from '../story/conditions'
import {
  applyAddPad,
  alreadyLockedSetIds,
  defaultPadsForBoard,
  derivePadShardIds,
  lintCommCampaign,
  remainingLockInSetIds,
  stampWorldMapNodesForExport
} from './commCampaign'
import { lintCommBoardAndChains } from './commBoard'

const now = '2026-01-01T00:00:00.000Z'

function base(): AssetPipelineProject {
  const modules = [
    normalizeModule({ id: 'comm_board', label: 'Comm board', typeIds: ['puzzle'] }),
    normalizeModule({ id: 'hover_test', label: 'Hover test', typeIds: ['minigame'] }),
    normalizeModule({ id: 'memory_pad', label: 'Memory pad', typeIds: ['battle'] })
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
        settings: {
          ...emptyGameSettings(),
          modules,
          playModes: [
            { key: 'adventure', name: 'Adventure', default: true },
            { key: 'classic', name: 'Classic' }
          ],
          playerLife: {
            pointsPerHeart: 20,
            startingHearts: 5,
            heartsDisplay: 'half',
            refillOnEncounterStart: true,
            continuePolicy: { adventure: 'unlimited', classic: 'gameOver' }
          },
          commBoard: {
            startingPadCount: 4,
            maxPadCount: 6,
            pads: defaultPadsForBoard(4, 6),
            powers: [],
            missFeedbackAudio: { static: 'aud-static' }
          }
        },
        createdAt: now,
        updatedAt: now
      }
    ],
    characters: [],
    poses: [],
    clips: [],
    scenePresets: [],
    scenes: [
      {
        id: 'scene-start',
        gameId: 'game-a',
        key: 'world-start',
        name: 'World start',
        cast: [],
        poseRefs: [],
        clipRefs: [],
        audioRefs: [],
        interactionHooks: [],
        attachedPresets: [],
        createdAt: now,
        updatedAt: now
      }
    ],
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
    audioAssets: [
      {
        id: 'aud-static',
        gameId: 'game-a',
        name: 'Static miss',
        kind: 'sfx',
        tags: [],
        file: 'static.wav',
        durationSec: 0.2,
        schemaVersion: 1,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'aud-noise',
        gameId: 'game-a',
        name: 'Comm noise',
        kind: 'noise',
        tags: [],
        file: 'noise.wav',
        durationSec: 1,
        schemaVersion: 1,
        createdAt: now,
        updatedAt: now
      }
    ],
    worlds: [
      {
        id: 'world-a',
        gameId: 'game-a',
        key: 'world-a',
        name: 'World A',
        order: 1,
        entrySceneId: 'scene-start',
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
        key: 'stage-a',
        name: 'Stage A',
        order: 1,
        entrySceneId: 'scene-start',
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
    shards: [
      { id: 'sh-a', gameId: 'game-a', key: 'alpha', name: 'Alpha', color: '#2EC4B6', padIndex: 1, collectedFlagId: 'fc-a', lockedFlagId: 'fl-a', schemaVersion: 2, createdAt: now, updatedAt: now },
      { id: 'sh-b', gameId: 'game-a', key: 'beta', name: 'Beta', color: '#FF6B6B', padIndex: 2, collectedFlagId: 'fc-b', lockedFlagId: 'fl-b', schemaVersion: 2, createdAt: now, updatedAt: now },
      { id: 'sh-c', gameId: 'game-a', key: 'gamma', name: 'Gamma', color: '#FFD166', padIndex: 3, collectedFlagId: 'fc-c', lockedFlagId: 'fl-c', schemaVersion: 2, createdAt: now, updatedAt: now },
      { id: 'sh-d', gameId: 'game-a', key: 'delta', name: 'Delta', color: '#118AB2', padIndex: 4, collectedFlagId: 'fc-d', lockedFlagId: 'fl-d', schemaVersion: 2, createdAt: now, updatedAt: now }
    ],
    shardSets: [
      { id: 'set-a', gameId: 'game-a', key: 'pair', shardIds: ['sh-a', 'sh-b'], sequenceLength: 2, major: false, schemaVersion: 2, createdAt: now, updatedAt: now },
      { id: 'set-b', gameId: 'game-a', key: 'duo', shardIds: ['sh-c', 'sh-d'], sequenceLength: 2, major: false, schemaVersion: 2, createdAt: now, updatedAt: now }
    ],
    noiseProfiles: [],
    createdAt: now,
    updatedAt: now
  }
}

function testMemoryPadRegistry(): void {
  const mod = normalizeModule({ id: 'memory_pad', label: 'Memory pad', typeIds: ['battle'] })
  const keys = (mod.attackKinds || []).map((k) => k.key)
  assert.deepEqual(keys.slice(0, 4), ['damage', 'extendPattern', 'patternSwap', 'glitchObscure'])
  const swap = mod.attackKinds!.find((k) => k.key === 'patternSwap')!
  assert.ok(swap.params?.some((p) => p.key === 'mode' && p.type === 'enum'))
  const again = applyMemoryPadAttackKindDefaults({ ...mod, attackKinds: MEMORY_PAD_ATTACK_KINDS.slice(0, 2) })
  assert.equal(again.attackKinds!.length, 4)
  console.log('✓ memory_pad attack kinds stamped')
}

function testAddPadAndUnlocksOn(): void {
  const board = {
    startingPadCount: 4,
    maxPadCount: 6,
    pads: defaultPadsForBoard(4, 6).map((p) => (p.index === 5 ? { ...p, unlocksOn: { setId: 'set-b' } } : p)),
    powers: [] as GamePower[]
  }
  const byCount = applyAddPad(board, { count: 1 })
  assert.deepEqual(byCount.unlocked, [5])
  const over = applyAddPad(board, { count: 3 })
  assert.ok(over.issues.some((i) => /exceed maxPadCount/.test(i.message)))
  const byIndex = applyAddPad(board, { padIndex: 6 })
  assert.deepEqual(byIndex.unlocked, [6])
  const pipeline = base()
  pipeline.games[0]!.settings!.commBoard = board
  const issues: import('../worldContent/issues').ContentIssue[] = []
  const effects = parseEffects([{ addPad: { count: 1 } }], 'fx', issues)
  assert.equal(issues.filter((i) => i.level === 'error').length, 0)
  pipeline.encounters = [
    {
      id: 'enc-x',
      gameId: 'game-a',
      stageId: 'stage-a',
      name: 'X',
      typeId: 'puzzle',
      moduleId: 'comm_board',
      onWin: effects,
      stars: [],
      order: 1,
      schemaVersion: 2,
      createdAt: now,
      updatedAt: now
    }
  ]
  const campaign = lintCommCampaign(pipeline, 'game-a')
  assert.ok(campaign.some((i) => i.level === 'warning' && /Both unlocksOn and addPad/.test(i.message)), campaign.map((i) => i.message).join('; '))
  console.log('✓ addPad lowest locked index and unlocksOn warning')
}

function testContinueAndReplay(): void {
  const pipeline = base()
  const enc: Encounter = {
    id: 'enc-h',
    gameId: 'game-a',
    stageId: 'stage-a',
    key: 'enc-hover-test',
    name: 'Hover',
    typeId: 'minigame',
    moduleId: 'hover_test',
    lockInEncounterId: 'enc-c',
    lockInSetIds: ['set-a', 'set-b'],
    onLose: [{ refillLife: true }],
    stars: [],
    order: 1,
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  }
  pipeline.encounters = [enc]
  const issues = lintCommCampaign(pipeline, 'game-a')
  assert.ok(issues.some((i) => i.level === 'warning' && /dead data/.test(i.message)))
  const resume = lintCommCampaign(
    { ...pipeline, encounters: [{ ...enc, continueReset: 'resumeCurrentLock' as 'worldStart' }] },
    'game-a'
  )
  assert.ok(resume.some((i) => i.level === 'error' && /resumeCurrentLock/.test(i.message)))
  const refill = lintCommCampaign(
    { ...pipeline, encounters: [{ ...(enc as Encounter & { refillOnLockIn?: boolean }), refillOnLockIn: true }] },
    'game-a'
  )
  assert.ok(refill.some((i) => i.level === 'error' && /refillOnLockIn/.test(i.message)))
  const remaining = remainingLockInSetIds(['set-a', 'set-b'], ['set-a'])
  assert.deepEqual(remaining, ['set-b'])
  assert.deepEqual(remainingLockInSetIds(['set-a', 'set-b'], ['set-a', 'set-b']), [])
  const locked = alreadyLockedSetIds(pipeline, 'game-a', ['sh-a', 'sh-b'])
  assert.deepEqual(locked, ['set-a'])
  console.log('✓ continue lints and idempotent replay helper')
}

function testPhasesAndNoiseAndScenes(): void {
  const pipeline = base()
  const profile: NoiseProfile = {
    id: 'noise-1',
    gameId: 'game-a',
    key: 'noise-world',
    name: 'World noise',
    stages: [{ index: 1, audioId: 'aud-noise', loop: true }],
    progressesOn: 'round',
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now
  }
  pipeline.noiseProfiles = [profile]
  pipeline.worlds![0]!.noiseProfileId = profile.id
  pipeline.encounters = [
    {
      id: 'enc-gate',
      gameId: 'game-a',
      stageId: 'stage-a',
      key: 'enc-gate',
      name: 'Gate',
      typeId: 'battle',
      moduleId: 'memory_pad',
      playModeKey: 'adventure',
      continueReset: 'worldStart',
      phases: [
        { key: 'open-the-gate', moduleId: 'memory_pad' },
        {
          key: 'hack-the-drone',
          moduleId: 'comm_board',
          padSource: 'unlockedShards',
          pattern: { rounds: 2, defaultVariation: 'normal', defaultSequenceSource: 'authored' }
        }
      ],
      stars: [],
      order: 1,
      schemaVersion: 2,
      createdAt: now,
      updatedAt: now
    }
  ]
  const ok = lintCommCampaign(pipeline, 'game-a')
  assert.equal(ok.filter((i) => i.level === 'error').length, 0, ok.filter((i) => i.level === 'error').map((i) => i.message).join('; '))
  const missingPad = lintCommCampaign(
    {
      ...pipeline,
      encounters: [{ ...pipeline.encounters[0]!, phases: [{ key: 'hack', moduleId: 'comm_board' }] }]
    },
    'game-a'
  )
  assert.ok(missingPad.some((i) => /padSource/.test(i.message)))
  pipeline.worlds![0]!.map = {
    backgroundAssetId: 'bg',
    startNodeId: 'node-1',
    nodes: [{ id: 'node-1', stageId: 'stage-a', pos: [0.5, 0.5] }],
    paths: []
  }
  const stamped = stampWorldMapNodesForExport(pipeline, pipeline.worlds![0]!)
  assert.equal((stamped.map!.nodes[0] as { sceneId?: string }).sceneId, 'scene-start')
  const aliased = stampWorldMapNodesForExport(pipeline, { ...pipeline.worlds![0]!, noiseProfileId: '@noise-world' })
  assert.equal(aliased.noiseProfileId, 'noise-1')
  const { pads } = derivePadShardIds(pipeline, 'game-a', pipeline.games[0]!.settings!.commBoard!)
  assert.equal(pads.find((p) => p.index === 1)?.shardId, 'sh-a')
  console.log('✓ phases, noise, derived node sceneId, pad shardId')
}

function testEntrySceneLints(): void {
  const pipeline = base()
  const world = pipeline.worlds![0]!
  const stage = pipeline.stages![0]!

  const missingWorldScene = {
    ...pipeline,
    worlds: [{ ...world, entrySceneId: undefined }]
  }
  const missing = lintCommCampaign(missingWorldScene, 'game-a')
  assert.ok(
    missing.some((i) => i.level === 'error' && /unlimited continues requires entrySceneId/.test(i.message)),
    missing.map((i) => i.message).join('; ')
  )

  const mapBase = {
    backgroundAssetId: 'bg-map',
    nodes: [{ id: 'n-start', stageId: 'stage-a', pos: [0.18, 0.72] as [number, number] }],
    paths: [] as []
  }
  const mappedNoStart = {
    ...pipeline,
    worlds: [{ ...world, entrySceneId: undefined, map: { ...mapBase } as typeof world.map }]
  }
  const noStart = lintCommCampaign(mappedNoStart, 'game-a')
  assert.ok(
    noStart.some((i) => i.level === 'error' && /startNodeId is required when a map is present/.test(i.message)),
    noStart.map((i) => i.message).join('; ')
  )
  assert.ok(!noStart.some((i) => /unlimited continues requires entrySceneId/.test(i.message)))

  const mappedNoStageScene = {
    ...pipeline,
    stages: [{ ...stage, entrySceneId: undefined }],
    worlds: [{ ...world, entrySceneId: undefined, map: { ...mapBase, startNodeId: 'n-start' } }]
  }
  const stageMissing = lintCommCampaign(mappedNoStageScene, 'game-a')
  assert.ok(
    stageMissing.some((i) => i.level === 'error' && /start node stage requires a resolving entrySceneId/.test(i.message)),
    stageMissing.map((i) => i.message).join('; ')
  )
  assert.ok(!stageMissing.some((i) => /unlimited continues requires entrySceneId/.test(i.message)))

  const mappedOk = {
    ...pipeline,
    worlds: [{ ...world, entrySceneId: undefined, map: { ...mapBase, startNodeId: 'n-start' } }]
  }
  const ok = lintCommCampaign(mappedOk, 'game-a')
  assert.equal(
    ok.filter((i) => i.level === 'error' && /entrySceneId|startNodeId/.test(i.message)).length,
    0,
    ok.map((i) => i.message).join('; ')
  )
  console.log('✓ entrySceneId lints: no-map Adventure world; mapped startNode + stage scene')
}

function testEffectsParse(): void {
  const issues: import('../worldContent/issues').ContentIssue[] = []
  const effects = parseEffects(
    [
      { addPad: { count: 1 } },
      { unlockPower: { powerId: '@power_pattern_echo' } },
      { addPowerCharges: { powerId: '@power_pattern_echo', count: 1 } }
    ],
    'fx',
    issues
  )
  assert.equal(issues.filter((i) => i.level === 'error').length, 0, issues.map((i) => i.message).join('; '))
  assert.equal(effects.length, 3)
  const bothIssues: import('../worldContent/issues').ContentIssue[] = []
  parseEffects([{ addPad: { count: 1, padIndex: 5 } }], 'fx', bothIssues)
  assert.ok(bothIssues.some((i) => /count/.test(i.message) && /padIndex/.test(i.message)), bothIssues.map((i) => i.message).join('; '))
  console.log('✓ addPad / unlockPower / addPowerCharges parse')
}

function main(): void {
  testMemoryPadRegistry()
  testAddPadAndUnlocksOn()
  testContinueAndReplay()
  testPhasesAndNoiseAndScenes()
  testEntrySceneLints()
  testEffectsParse()
  console.log('\n✓ comm campaign tests passed')
}

main()
