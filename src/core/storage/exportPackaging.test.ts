import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import type { AssetPipelineProject, Game, StoryboardShot, VisualAsset } from '@shared/types/assetPipeline'
import {
  collectPackagedFiles,
  lintPackagedShotMedia,
  planExportFile,
  validateExportV3
} from './exportV3'

const now = '2026-01-01T00:00:00.000Z'
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
)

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

function shot(partial: Partial<StoryboardShot> & Pick<StoryboardShot, 'id' | 'name'>): StoryboardShot {
  return {
    durationSec: 2,
    aspectRatio: { width: 16, height: 9 },
    layers: [],
    cameraTrack: [],
    effectsTrack: [],
    createdAt: now,
    updatedAt: now,
    ...partial
  }
}

function writePng(path: string): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, PNG)
}

describe('export packaging for shot media', () => {
  it('maps library backgrounds to library/visuals and packages loose stills under library/backgrounds', () => {
    const root = mkdtempSync(join(tmpdir(), 'forge-pack-'))
    try {
      const assetPath = join(root, 'assets', 'asset-1', 'image.png')
      const stillPath = join(root, 'backgrounds', '01_establish.png')
      const layerPath = join(root, 'backgrounds', 'layer-still.png')
      writePng(assetPath)
      writePng(stillPath)
      writePng(layerPath)
      const asset: VisualAsset = {
        id: 'asset-1',
        gameId: 'game-a',
        name: 'Stage',
        category: 'background',
        tags: [],
        defaultStateId: null,
        image: assetPath,
        schemaVersion: 2,
        createdAt: now,
        updatedAt: now
      }
      const p = pipeline({
        visualAssets: [asset],
        storyboards: [
          {
            id: 'sb-1',
            gameId: 'game-a',
            name: 'Board',
            shotIds: ['shot-lib', 'shot-legacy', 'shot-layer'],
            createdAt: now,
            updatedAt: now
          }
        ],
        storyboardShots: [
          shot({ id: 'shot-lib', name: 'Lib', backgroundVisualAssetId: 'asset-1' }),
          shot({ id: 'shot-legacy', name: 'Legacy', backgroundImage: 'backgrounds/01_establish.png' }),
          shot({
            id: 'shot-layer',
            name: 'Layer',
            layers: [
              {
                id: 'ly-1',
                zOrder: 1,
                imagePath: layerPath,
                x: 0,
                y: 0,
                scale: 1,
                rotation: 0,
                flipX: false,
                opacity: 1,
                visible: true
              }
            ]
          })
        ]
      })
      const lib = planExportFile(p, 'game-a', root, assetPath)
      const loose = planExportFile(p, 'game-a', root, stillPath)
      const layer = planExportFile(p, 'game-a', root, layerPath)
      assert.equal(lib?.rel, 'library/visuals/asset-1.png')
      assert.equal(loose?.rel, 'library/backgrounds/01_establish.png')
      assert.equal(layer?.rel, 'library/backgrounds/layer-still.png')
      const packaged = collectPackagedFiles(p, 'game-a', root)
      const rels = packaged.map((f) => f.rel).sort()
      assert.deepEqual(rels, [
        'library/backgrounds/01_establish.png',
        'library/backgrounds/layer-still.png',
        'library/visuals/asset-1.png'
      ])
      const result = { errors: [] as string[], warnings: [] as string[], checks: [] }
      lintPackagedShotMedia(p, 'game-a', root, result)
      assert.deepEqual(result.errors, [])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('errors when a referenced still is missing or would not be packaged', () => {
    const root = mkdtempSync(join(tmpdir(), 'forge-pack-miss-'))
    try {
      const p = pipeline({
        storyboards: [
          {
            id: 'sb-1',
            gameId: 'game-a',
            name: 'Board',
            shotIds: ['shot-miss'],
            createdAt: now,
            updatedAt: now
          }
        ],
        storyboardShots: [
          shot({ id: 'shot-miss', name: 'Miss', backgroundImage: 'backgrounds/does-not-exist.png' })
        ]
      })
      const result = validateExportV3(p, 'game-a', root)
      assert.ok(
        result.errors.some((m) => m.includes('backgroundFile') && m.includes('missing')),
        result.errors
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
