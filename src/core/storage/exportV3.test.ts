import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { AssetPipelineProject, Effect, Game, Trigger } from '@shared/types/assetPipeline'
import {
  buildSettings,
  buildV3Collections,
  computeContentHash,
  omitEmptyCollections,
  pickStartWorldId,
  validateExportV3
} from './exportV3'

const now = '2026-01-01T00:00:00.000Z'

function game(partial?: Partial<Game>): Game {
  return {
    id: 'game-a',
    name: 'Game A',
    engine: 'unity',
    exportRoot: './exports/a',
    createdAt: now,
    updatedAt: now,
    ...partial
  }
}

function pipeline(over: Partial<AssetPipelineProject> = {}): AssetPipelineProject {
  return {
    schemaVersion: 2,
    id: 'studio',
    name: 'Studio',
    description: '',
    games: [game()],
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
    flags: [],
    triggers: [],
    npcs: [],
    dialogues: [],
    storyCircles: [],
    revealTokens: [],
    difficultyProfiles: [],
    createdAt: now,
    updatedAt: now,
    ...over
  }
}

describe('export v3 helpers', () => {
  it('picks the first world by order, then name', () => {
    const p = pipeline({
      worlds: [
        { id: 'w-b', gameId: 'game-a', name: 'Beta', order: 2, schemaVersion: 2, createdAt: now, updatedAt: now },
        { id: 'w-a', gameId: 'game-a', name: 'Alpha', order: 1, schemaVersion: 2, createdAt: now, updatedAt: now }
      ]
    })
    assert.equal(pickStartWorldId(p, 'game-a'), 'w-a')
    assert.equal(pickStartWorldId(p, 'game-other'), undefined)
  })

  it('computes a stable contentHash and ignores manifest.json', () => {
    const a = computeContentHash([
      { rel: 'poses/a_ready.png', sha256: 'bbb' },
      { rel: 'clips/x.mp4', sha256: 'aaa' },
      { rel: 'manifest.json', sha256: 'fff' }
    ])
    const b = computeContentHash([
      { rel: 'clips/x.mp4', sha256: 'aaa' },
      { rel: 'manifest.json', sha256: 'different' },
      { rel: 'poses/a_ready.png', sha256: 'bbb' }
    ])
    assert.equal(a, b)
    assert.match(a, /^sha256:[0-9a-f]{64}$/)
  })

  it('exports playerLife under settings with Forge field names', () => {
    const settings = buildSettings(
      game({
        settings: {
          poseSlots: [],
          assetCategories: [],
          encounterTypes: ['battle'],
          modules: [],
          playerLife: {
            pointsPerHeart: 20,
            startingHearts: 5,
            maxHearts: 10,
            heartsDisplay: 'half',
            refillOnEncounterStart: true
          }
        }
      })
    )
    assert.ok(settings?.playerLife)
    const life = settings!.playerLife!
    assert.equal(life.pointsPerHeart, 20)
    assert.equal(life.startingHearts, 5)
    assert.equal(life.maxHearts, 10)
    assert.equal(life.heartsDisplay, 'half')
    assert.equal(life.refillOnEncounterStart, true)
    assert.equal(life.newContainerArrivesFull, true)
    assert.equal('startHearts' in life, false)
    assert.equal('halfHearts' in life, false)
  })

  it('keeps effects in Forge keyed shape', () => {
    const p = pipeline({
      flags: [
        {
          id: 'flag-life',
          gameId: 'game-a',
          key: 'life_heart_containers',
          name: 'Containers',
          type: 'int',
          default: 0,
          scope: 'game',
          schemaVersion: 1,
          createdAt: now,
          updatedAt: now
        }
      ],
      worlds: [{ id: 'w1', gameId: 'game-a', name: 'W', order: 1, schemaVersion: 2, createdAt: now, updatedAt: now }],
      stages: [
        {
          id: 'st1',
          gameId: 'game-a',
          worldId: 'w1',
          name: 'S',
          order: 1,
          schemaVersion: 2,
          createdAt: now,
          updatedAt: now
        }
      ],
      encounters: [
        {
          id: 'enc-1',
          gameId: 'game-a',
          stageId: 'st1',
          key: 'enc-one',
          name: 'One',
          typeId: 'battle',
          moduleId: 'pad',
          stars: [],
          order: 1,
          schemaVersion: 2,
          createdAt: now,
          updatedAt: now
        }
      ],
      triggers: [
        {
          id: 'trg-1',
          gameId: 'game-a',
          key: 'trg-win',
          name: 'Win',
          kind: 'onEncounterWin',
          sourceRef: 'enc-1',
          once: false,
          effects: [{ addHeartContainer: { count: 1 } }],
          schemaVersion: 1,
          createdAt: now,
          updatedAt: now
        } satisfies Trigger
      ]
    })
    const collections = buildV3Collections(p, game())
    const trig = collections.triggers![0]!
    const effect = trig.effects[0] as Effect
    assert.ok('addHeartContainer' in effect)
    assert.equal((effect as { addHeartContainer: { count: number } }).addHeartContainer.count, 1)
    assert.equal('do' in effect, false)
  })

  it('treats a missing trigger source as an error and a takeover that is not last as a warning', () => {
    const p = pipeline({
      worlds: [{ id: 'w1', gameId: 'game-a', name: 'W', order: 1, schemaVersion: 2, createdAt: now, updatedAt: now }],
      stages: [
        {
          id: 'st1',
          gameId: 'game-a',
          worldId: 'w1',
          name: 'S',
          order: 1,
          schemaVersion: 2,
          createdAt: now,
          updatedAt: now
        }
      ],
      encounters: [
        {
          id: 'enc-1',
          gameId: 'game-a',
          stageId: 'st1',
          name: 'One',
          typeId: 'battle',
          moduleId: 'pad',
          stars: [],
          order: 1,
          schemaVersion: 2,
          createdAt: now,
          updatedAt: now,
          onWin: [{ startEncounter: { encounterId: 'enc-1' } }, { addHeartContainer: { count: 1 } }]
        }
      ],
      triggers: [
        {
          id: 'trg-missing',
          gameId: 'game-a',
          name: 'Missing',
          kind: 'onEncounterWin',
          sourceRef: 'enc-does-not-exist',
          once: false,
          effects: [],
          schemaVersion: 1,
          createdAt: now,
          updatedAt: now
        }
      ]
    })
    const result = validateExportV3(p, 'game-a')
    assert.ok(result.errors.some((m) => m.includes("enc-does-not-exist")))
    assert.ok(result.warnings.some((m) => m.includes('screen-takeover') && m.includes('onWin')))
  })

  it('stamps reveal token rules as a saved count with spenders left empty', () => {
    const collections = buildV3Collections(pipeline(), game())
    assert.deepEqual(collections.revealTokenRules, { held: 'savedCountPerType', spenders: [] })
  })

  it('treats damage that is not a multiple of 10 as an export error', () => {
    const p = pipeline({
      attackTables: [
        {
          id: 'atk-1',
          gameId: 'game-a',
          name: 'Attacks',
          moduleId: 'pad',
          selection: 'weighted',
          noRepeatInARow: true,
          reveal: 'roundStart',
          skipFinalRound: false,
          rows: [
            { id: 'r1', label: 'Odd', telegraph: 't', kind: 'zap', damage: 15, weight: 1 }
          ],
          schemaVersion: 2,
          createdAt: now,
          updatedAt: now
        }
      ]
    })
    const result = validateExportV3(p, 'game-a')
    assert.ok(result.errors.some((m) => m.includes('15') && m.includes('multiple of 10')), result.errors)
  })

  it('omits empty arrays from v3 collections', () => {
    const slim = omitEmptyCollections({ worlds: [], flags: [{ id: 'f' }], playerLife: undefined })
    assert.deepEqual(slim, { flags: [{ id: 'f' }] })
  })
})
