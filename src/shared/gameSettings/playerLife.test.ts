/**
 * Player life helpers, lints, and derived max points.
 * Isolated (no I/O unless noted). Does not touch real studio data.
 * Run: npx tsx src/shared/gameSettings/playerLife.test.ts
 */

import assert from 'node:assert/strict'
import { emptyGameSettings } from '../studio/schema'
import type { AssetPipelineProject, DifficultyProfile } from '../types/assetPipeline'
import {
  capHeartContainers,
  computeDisplayHearts,
  computeMaxPoints,
  defaultPlayerLife,
  heartRowPreview,
  isDamageMultiple,
  isDamageParamKey,
  lintGrantRevealHeartContainer,
  lintPlayerLife,
  normalizePlayerLife,
  parsePlayerLife,
  validatePlayerLife
} from './playerLife'
import { parseEffect, parseEffects, validateEffects } from '../story/conditions'

const now = '2026-01-01T00:00:00.000Z'

function assertOk(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

function pipeline(life = true): AssetPipelineProject {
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
        exportRoot: './a',
        settings: {
          ...emptyGameSettings(),
          playerLife: life ? defaultPlayerLife() : undefined
        },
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
          { id: 'tune-a', name: 'Tune', params: { damagePerHit: 8, missDamage: 10, hp: 100 } }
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
    worlds: [],
    stages: [],
    encounters: [],
    regions: [],
    enemies: [],
    attackTables: [
      {
        id: 'tbl-a',
        gameId: 'game-a',
        name: 'Attacks',
        moduleId: 'pad',
        selection: 'weighted',
        noRepeatInARow: false,
        reveal: 'roundStart',
        skipFinalRound: false,
        rows: [
          { id: 'r1', label: 'A', telegraph: '', kind: 'damage', weight: 1, damage: 8 },
          { id: 'r2', label: 'B', telegraph: '', kind: 'damage', weight: 1, damage: 10 }
        ],
        schemaVersion: 2,
        createdAt: now,
        updatedAt: now
      }
    ],
    flags: [],
    triggers: [
      {
        id: 't-grant',
        gameId: 'game-a',
        key: 'trg-grant',
        name: 'Grant',
        kind: 'onEncounterWin',
        sourceRef: 'enc-a',
        once: true,
        effects: [{ grantRevealToken: { tokenId: 'tok-a' } }],
        schemaVersion: 2,
        createdAt: now,
        updatedAt: now
      }
    ],
    npcs: [],
    dialogues: [],
    storyCircles: [],
    revealTokens: [
      {
        id: 'tok-a',
        gameId: 'game-a',
        key: 'fragment_gate',
        title: 'Fragment',
        text: 'A fact',
        order: 1,
        flagId: 'flag-rev',
        schemaVersion: 2,
        createdAt: now,
        updatedAt: now
      }
    ],
    createdAt: now,
    updatedAt: now
  }
}

function main(): void {
  const issues: Parameters<typeof parsePlayerLife>[2] = []
  const parsed = parsePlayerLife({}, 'settings.playerLife', issues)
  assert.equal(issues.length, 0)
  assert.equal(parsed?.pointsPerHeart, 20)
  assert.equal(parsed?.startingHearts, 5)
  assert.equal(parsed?.heartsDisplay, 'half')
  assert.equal(parsed?.refillOnEncounterStart, true)
  assert.equal(parsed?.maxHearts, undefined)

  const bad = parsePlayerLife({ pointsPerHeart: 0, startingHearts: 5, heartsDisplay: 'half', refillOnEncounterStart: true }, 'p', [])
  assert.equal(bad, undefined)
  const errs = validatePlayerLife({
    pointsPerHeart: 20,
    startingHearts: 5,
    maxHearts: 3,
    heartsDisplay: 'half',
    refillOnEncounterStart: true
  })
  assert.ok(errs.some((i) => i.message.includes('maxHearts')))

  const life = defaultPlayerLife()
  assert.equal(computeMaxPoints(life, 0, 1), 100)
  assert.equal(computeMaxPoints(life, 0, 1.5), 150)
  assert.equal(computeMaxPoints(life, 0, 0.7), 70)
  assert.equal(computeDisplayHearts(life, 0, 1.5), 7.5)
  assert.equal(computeDisplayHearts(life, 0, 1), 5)
  assert.equal(computeDisplayHearts(life, 0, 0.7), 3.5)
  const capped = { ...life, maxHearts: 6 }
  assert.equal(computeMaxPoints(capped, 10, 1), 120)
  assert.equal(capHeartContainers(capped, 10), 1)

  assert.deepEqual(heartRowPreview(5, 'half'), ['full', 'full', 'full', 'full', 'full'])
  assert.deepEqual(heartRowPreview(7.5, 'half'), ['full', 'full', 'full', 'full', 'full', 'full', 'full', 'half'])
  assert.deepEqual(heartRowPreview(3.5, 'half', 5), ['full', 'full', 'full', 'half', 'empty'])
  assert.deepEqual(heartRowPreview(3.5, 'whole', 5), ['full', 'full', 'full', 'full', 'empty'])

  assert.equal(isDamageParamKey('missDamage'), true)
  assert.equal(isDamageParamKey('debrisDamage'), true)
  assert.equal(isDamageParamKey('damagePerHit'), true)
  assert.equal(isDamageParamKey('hp'), false)
  assert.equal(isDamageMultiple(10, 20), true)
  assert.equal(isDamageMultiple(20, 20), true)
  assert.equal(isDamageMultiple(8, 20), false)
  assert.equal(isDamageMultiple(12, 20), false)

  const none = lintPlayerLife(pipeline(false), 'game-a')
  assert.equal(none.length, 0, 'no lints when playerLife is unset')

  const lints = lintPlayerLife(pipeline(true), 'game-a')
  const blob = lints.map((i) => `${i.path}: ${i.message}`).join('\n')
  assert.ok(lints.every((i) => i.level === 'warning'))
  assert.match(blob, /8 is not a multiple/)
  assert.match(blob, /damagePerHit/)
  assert.ok(!blob.includes('missDamage') || !blob.includes('missDamage 10 is not'))
  assert.match(blob, /reveal token without addHeartContainer/)

  const silenced = pipeline(true)
  silenced.revealTokens![0]!.grantsHeartContainer = false
  const quiet = lintGrantRevealHeartContainer(silenced, 'game-a', silenced.triggers![0]!.effects, 't.effects')
  assert.equal(quiet.length, 0)

  const withHeart = pipeline(true)
  withHeart.triggers![0]!.effects = [
    { grantRevealToken: { tokenId: 'tok-a' } },
    { addHeartContainer: { count: 1 } }
  ]
  assert.equal(lintGrantRevealHeartContainer(withHeart, 'game-a', withHeart.triggers![0]!.effects, 't').length, 0)

  const parseIssues: Parameters<typeof parseEffects>[2] = []
  const effects = parseEffects(
    [{ refillLife: true }, { addHeartContainer: { count: 2 } }],
    'effects',
    parseIssues
  )
  assert.equal(parseIssues.length, 0)
  assert.equal(effects.length, 2)

  const lose = validateEffects(
    pipeline(true),
    'game-a',
    [{ refillLife: true }],
    'onLose',
    { location: 'encounterOnLose' }
  )
  assert.ok(lose.some((i) => i.level === 'error' && i.message.includes('not allowed')))
  const win = validateEffects(
    pipeline(true),
    'game-a',
    [{ refillLife: true }],
    'onWin',
    { location: 'encounterOnWin' }
  )
  assert.equal(win.filter((i) => i.level === 'error').length, 0)

  const badCount = parseEffect({ addHeartContainer: { count: 0 } }, 'e', [])
  assert.equal(badCount, undefined)

  assert.equal(normalizePlayerLife(undefined), undefined)
  console.log('player life unit tests passed')
}

main()
