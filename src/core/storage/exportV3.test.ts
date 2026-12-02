import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { AssetPipelineProject, Effect, Game, Trigger } from '@shared/types/assetPipeline'
import {
  buildSettings,
  buildV3Collections,
  canonicalJson,
  collectContentHashBlocks,
  computeContentHash,
  finalizeV3Collections,
  hashCanonicalJson,
  omitEmptyCollections,
  pickStartWorldId,
  stampValidation,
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

  it('canonicalJson sorts keys recursively, keeps array order, and uses JS numbers', () => {
    assert.equal(canonicalJson({ z: 1.5, a: 1.0, b: [2, { d: null, c: 0 }] }), '{"a":1,"b":[2,{"c":0,"d":null}],"z":1.5}')
    assert.equal(canonicalJson({ b: 1, a: undefined }), '{"b":1}')
  })

  it('omits absent contentHash blocks and includes empty arrays', () => {
    const none = collectContentHashBlocks({})
    assert.deepEqual(none, [])
    const empty = collectContentHashBlocks({ shards: [], themeSlots: [] })
    assert.deepEqual(
      empty.map((e) => e.rel).sort((a, b) => a.localeCompare(b)),
      ['block:shards', 'block:themeSlots']
    )
    assert.equal(empty.find((e) => e.rel === 'block:shards')?.sha256, hashCanonicalJson([]))
  })

  it('builds deterministic encounterPhases, attackKinds, and entryScenes blocks', () => {
    const blocks = collectContentHashBlocks({
      settings: {
        modules: [
          { id: 'memory_pad', attackKinds: [{ key: 'damage' }, { key: 'patternSwap' }] },
          { id: 'comm_board' }
        ],
        commBoard: { startingPadCount: 4, powers: [{ key: 'power_pattern_echo' }] },
        playModes: [{ key: 'adventure' }]
      },
      encounters: [
        { id: 'enc-b', phases: [{ key: 'hack' }] },
        { id: 'enc-a', phases: [{ key: 'open' }, { key: 'hack' }] },
        { id: 'enc-c' }
      ],
      worlds: [
        { id: 'world-b', entrySceneId: 'scene-2' },
        { id: 'world-a', entrySceneId: 'scene-1' }
      ],
      stages: [{ id: 'stage-a', entrySceneId: 'scene-1' }]
    })
    const byName = Object.fromEntries(blocks.map((e) => [e.rel, e.sha256]))
    assert.equal(
      byName['block:encounterPhases'],
      hashCanonicalJson({ 'enc-a': [{ key: 'open' }, { key: 'hack' }], 'enc-b': [{ key: 'hack' }] })
    )
    assert.equal(
      byName['block:attackKinds'],
      hashCanonicalJson({ memory_pad: [{ key: 'damage' }, { key: 'patternSwap' }] })
    )
    assert.equal(
      byName['block:entryScenes'],
      hashCanonicalJson({
        stages: { 'stage-a': 'scene-1' },
        worlds: { 'world-a': 'scene-1', 'world-b': 'scene-2' }
      })
    )
    assert.ok(byName['block:settings.commBoard'])
    assert.ok(byName['block:powers'])
    assert.ok(byName['block:playModes'])
    assert.equal(byName['block:comm_board'], undefined)
  })

  it('merges block lines into the same localeCompare-sorted contentHash list', () => {
    const files = [
      { rel: 'library/audio/x.wav', sha256: 'aaa' },
      { rel: 'clips/x.mp4', sha256: 'bbb' }
    ]
    const blocks = collectContentHashBlocks({ shards: [{ key: 'alpha' }], themeSlots: [] })
    const merged = computeContentHash([...files, ...blocks])
    const lines = [
      `block:shards ${hashCanonicalJson([{ key: 'alpha' }])}`,
      `block:themeSlots ${hashCanonicalJson([])}`,
      'clips/x.mp4 bbb',
      'library/audio/x.wav aaa'
    ].sort((a, b) => a.localeCompare(b))
    const expected = computeContentHash(
      lines.map((line) => {
        const i = line.indexOf(' ')
        return { rel: line.slice(0, i), sha256: line.slice(i + 1) }
      })
    )
    assert.equal(merged, expected)
    const changed = computeContentHash([...files, ...collectContentHashBlocks({ shards: [{ key: 'beta' }], themeSlots: [] })])
    assert.notEqual(changed, merged)
  })

  it('finalizeV3Collections always emits themeSlots, even when empty', () => {
    const out = finalizeV3Collections({ worlds: [], flags: [{ id: 'f' }], themeSlots: [] })
    assert.deepEqual(out.themeSlots, [])
    assert.equal('worlds' in out, false)
    assert.ok(Array.isArray(out.flags))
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

  it('resolves @key and bare-key flag refs to flags[].id and does not mutate the studio', () => {
    const flag = {
      id: 'flag-passed-id',
      gameId: 'game-a',
      key: 'hover_passed',
      name: 'Hover passed',
      type: 'bool' as const,
      default: false,
      scope: 'game' as const,
      schemaVersion: 2,
      createdAt: now,
      updatedAt: now
    }
    const set = {
      id: 'set-pair-id',
      gameId: 'game-a',
      key: 'pair',
      shardIds: [] as string[],
      sequenceLength: 1,
      major: true,
      onLockIn: [{ setFlag: { flagId: '@hover_passed', value: true } }],
      schemaVersion: 2,
      createdAt: now,
      updatedAt: now
    }
    const g = game({
      settings: {
        poseSlots: [],
        assetCategories: [],
        encounterTypes: [],
        modules: [],
        commBoard: {
          startingPadCount: 1,
          maxPadCount: 2,
          pads: [
            { index: 1, unlockedByDefault: true },
            { index: 2, unlockedByDefault: false, unlocksOn: { setId: '@pair' } }
          ],
          powers: [
            {
              id: 'pow-1',
              gameId: 'game-a',
              key: 'boost',
              name: 'Boost',
              chargesPerEncounter: 1,
              unlocksOn: { flagId: '@hover_passed' },
              flagId: 'hover_passed',
              schemaVersion: 2,
              createdAt: now,
              updatedAt: now
            }
          ]
        }
      }
    })
    const p = pipeline({
      games: [g],
      flags: [flag],
      shardSets: [set],
      triggers: [
        {
          id: 'trg-1',
          gameId: 'game-a',
          name: 'On lock',
          kind: 'onShardLockIn',
          sourceRef: '@pair',
          once: false,
          condition: { flag: { flagId: '@hover_passed', op: 'eq', value: true } },
          effects: [{ setFlag: { flagId: '@hover_passed', value: true } }],
          schemaVersion: 1,
          createdAt: now,
          updatedAt: now
        }
      ]
    })
    const collections = buildV3Collections(p, g)
    const board = collections.settings?.commBoard
    const power = board?.powers[0]
    assert.equal(power?.flagId, 'flag-passed-id')
    assert.equal(power?.unlocksOn?.flagId, 'flag-passed-id')
    assert.equal(board?.pads[1]?.unlocksOn && 'setId' in board.pads[1]!.unlocksOn! && board.pads[1]!.unlocksOn.setId, 'set-pair-id')
    assert.equal(collections.shardSets![0]!.onLockIn?.[0] && 'setFlag' in collections.shardSets![0]!.onLockIn![0]
      ? collections.shardSets![0]!.onLockIn![0].setFlag.flagId
      : '', 'flag-passed-id')
    const trig = collections.triggers![0]!
    assert.equal(trig.sourceRef, 'set-pair-id')
    assert.equal(
      trig.condition && 'flag' in trig.condition ? trig.condition.flag.flagId : '',
      'flag-passed-id'
    )
    assert.equal(
      'setFlag' in trig.effects[0]! ? trig.effects[0].setFlag.flagId : '',
      'flag-passed-id'
    )
    assert.equal(g.settings?.commBoard?.powers[0]?.unlocksOn?.flagId, '@hover_passed')
    assert.equal(g.settings?.commBoard?.powers[0]?.flagId, 'hover_passed')
    assert.equal(set.onLockIn && 'setFlag' in set.onLockIn[0]! ? set.onLockIn[0].setFlag.flagId : '', '@hover_passed')
    assert.equal(p.triggers[0]!.sourceRef, '@pair')
    const result = validateExportV3(p, 'game-a')
    assert.equal(result.errors.filter((m) => m.includes('exported flag ref') || m.includes("starts with '@'")).length, 0, result.errors)
  })

  it('errors when an exported flag ref still starts with @ or does not resolve to an id', () => {
    const g = game({
      settings: {
        poseSlots: [],
        assetCategories: [],
        encounterTypes: [],
        modules: [],
        commBoard: {
          startingPadCount: 1,
          maxPadCount: 1,
          pads: [{ index: 1, unlockedByDefault: true }],
          powers: [
            {
              id: 'pow-1',
              gameId: 'game-a',
              key: 'boost',
              name: 'Boost',
              chargesPerEncounter: 1,
              unlocksOn: { flagId: '@missing_flag' },
              flagId: 'also_missing',
              schemaVersion: 2,
              createdAt: now,
              updatedAt: now
            }
          ]
        }
      }
    })
    const p = pipeline({
      games: [g],
      shardSets: [
        {
          id: 'set-1',
          gameId: 'game-a',
          key: 'pair',
          shardIds: [],
          sequenceLength: 1,
          major: true,
          onLockIn: [{ setFlag: { flagId: '@still_alias', value: true } }],
          schemaVersion: 2,
          createdAt: now,
          updatedAt: now
        }
      ]
    })
    const result = validateExportV3(p, 'game-a')
    assert.ok(result.errors.some((m) => m.includes('@missing_flag') && m.includes("starts with '@'")), result.errors)
    assert.ok(result.errors.some((m) => m.includes('also_missing') && m.includes('did not resolve to a flag id')), result.errors)
    assert.ok(result.errors.some((m) => m.includes('@still_alias')), result.errors)
  })

  it('dedupes repeated validation warnings on the manifest stamp', () => {
    const stamp = stampValidation(
      { errors: ['boom', 'boom'], warnings: ['art missing', 'overlap', 'art missing'], checks: [] },
      { errors: ['boom'], warnings: ['art missing', 'overlap'] }
    )
    assert.deepEqual(stamp.errors, ['boom'])
    assert.deepEqual(stamp.warnings, ['art missing', 'overlap'])
    assert.equal(stamp.ok, false)
  })
})
