import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import type { AssetPipelineProject, AudioAsset, Game, StoryboardShot, VisualAsset } from '@shared/types/assetPipeline'
import {
  collectContentHashFileEntriesFromDir,
  collectContentHashFileRels,
  collectPackagedFiles,
  computeContentHash,
  exportStillAssetId,
  listExportVisualAssets,
  lintPackagedShotMedia,
  planExportFile,
  secToMs,
  shotAudioTrackForExport,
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


describe('contentHash listed files and export-only stills', () => {
  it('adds loose shot stills to visualAssets with a stable id and hashes only listed files', () => {
    const root = mkdtempSync(join(tmpdir(), 'forge-hash-lists-'))
    try {
      const assetPath = join(root, 'assets', 'asset-1', 'image.png')
      const stillPath = join(root, 'backgrounds', '01_establish.png')
      writePng(assetPath)
      writePng(stillPath)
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
            shotIds: ['shot-lib', 'shot-legacy'],
            createdAt: now,
            updatedAt: now
          }
        ],
        storyboardShots: [
          shot({ id: 'shot-lib', name: 'Lib', backgroundVisualAssetId: 'asset-1' }),
          shot({ id: 'shot-legacy', name: 'Legacy', backgroundImage: 'backgrounds/01_establish.png' })
        ]
      })
      const visuals = listExportVisualAssets(p, 'game-a', root)
      const looseRel = 'library/backgrounds/01_establish.png'
      const studio = visuals.find((v) => v.id === 'asset-1')
      const loose = visuals.find((v) => v.image === looseRel)
      assert.equal(studio?.image, 'library/visuals/asset-1.png')
      assert.ok(loose, 'expected an export-only visual for the loose still')
      assert.equal(loose?.id, exportStillAssetId(looseRel))
      assert.equal(listExportVisualAssets(p, 'game-a', root).find((v) => v.image === looseRel)?.id, loose?.id)
      assert.equal(loose?.category, 'background')
      assert.equal(loose?.name, '01_establish')
      assert.ok(loose?.sha256)

      const manifest = {
        characters: [{ poses: [{ file: 'poses/hero_ready.png' }] }],
        clips: [{ file: 'clips/intro.mp4', thumbnail: 'clips/intro_thumb.png' }],
        visualAssets: visuals,
        audioAssets: [{ file: 'library/audio/a.wav' }],
        fonts: []
      }
      const rels = collectContentHashFileRels(manifest)
      assert.ok(rels.includes('library/visuals/asset-1.png'))
      assert.ok(rels.includes(looseRel))
      assert.ok(rels.includes('poses/hero_ready.png'))
      assert.ok(rels.includes('clips/intro.mp4'))
      assert.ok(rels.includes('clips/intro_thumb.png'))
      assert.equal(
        rels.includes('storyboards/sb-1-contact-sheet.png'),
        false,
        'generated contact sheets must not be hashed'
      )

      const exportDir = join(root, 'export')
      mkdirSync(join(exportDir, 'library', 'backgrounds'), { recursive: true })
      mkdirSync(join(exportDir, 'library', 'visuals'), { recursive: true })
      mkdirSync(join(exportDir, 'storyboards'), { recursive: true })
      writePng(join(exportDir, looseRel))
      writePng(join(exportDir, 'library/visuals/asset-1.png'))
      writePng(join(exportDir, 'storyboards/sb-1-contact-sheet.png'))
      const hashed = collectContentHashFileEntriesFromDir(
        { visualAssets: visuals },
        exportDir
      )
      const hashedRels = hashed.map((e) => e.rel).sort()
      assert.deepEqual(hashedRels, [looseRel, 'library/visuals/asset-1.png'].sort())
      const withSheet = computeContentHash([
        ...hashed,
        { rel: 'storyboards/sb-1-contact-sheet.png', sha256: 'deadbeef' }
      ])
      assert.notEqual(withSheet, computeContentHash(hashed))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})


function audio(partial: Partial<AudioAsset> & Pick<AudioAsset, 'id' | 'name' | 'file'>): AudioAsset {
  return {
    gameId: 'game-a',
    kind: 'sfx',
    tags: [],
    durationSec: 1,
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    ...partial
  }
}

describe('shot audioTrack export', () => {
  it('maps studio seconds and audioId to audioAssetId and millisecond fields', () => {
    const asset = audio({
      id: 'audio-hit',
      name: 'Hit Crunch',
      file: '/tmp/hit.wav',
      durationSec: 0.698
    })
    const s = shot({
      id: 'shot-hit',
      name: 'Hit',
      durationSec: 3.042,
      audioTrack: [
        {
          id: 'block-hit',
          audioId: 'audio-hit',
          role: 'sfx',
          t: 0.7404565784074324,
          durationSec: 0.698,
          sourceInSec: 0,
          sourceOutSec: 0.698,
          loop: false,
          volume: 1,
          fadeInSec: 0,
          fadeOutSec: 0,
          schemaVersion: 1
        }
      ]
    })
    const p = pipeline({ audioAssets: [asset], storyboardShots: [s] })
    const track = shotAudioTrackForExport(s, p, 'game-a')
    assert.equal(track.length, 1)
    assert.equal(track[0].audioAssetId, 'audio-hit')
    assert.equal(track[0].role, 'sfx')
    assert.equal(track[0].startMs, secToMs(0.7404565784074324))
    assert.equal(track[0].startMs, 740)
    assert.equal(track[0].durationMs, 698)
    assert.equal(track[0].loop, false)
    assert.equal(track[0].volume, 1)
    assert.equal(track[0].sourceInMs, 0)
    assert.equal(track[0].sourceOutMs, 698)
    assert.equal(track[0].audioFile, 'library/audio/audio-hit.wav')
    assert.equal(shotAudioTrackForExport(shot({ id: 'empty', name: 'Empty' }), p, 'game-a').length, 0)
  })

  it('errors when a shot audioAssetId is not in exported audioAssets', () => {
    const root = mkdtempSync(join(tmpdir(), 'forge-audio-miss-'))
    try {
      const p = pipeline({
        storyboards: [
          {
            id: 'sb-1',
            gameId: 'game-a',
            name: 'Board',
            shotIds: ['shot-hit'],
            createdAt: now,
            updatedAt: now
          }
        ],
        storyboardShots: [
          shot({
            id: 'shot-hit',
            name: 'Hit',
            audioTrack: [
              {
                id: 'block-hit',
                audioId: 'missing-audio',
                role: 'sfx',
                t: 0,
                durationSec: 1,
                sourceInSec: 0,
                sourceOutSec: 1,
                loop: false,
                volume: 1,
                fadeInSec: 0,
                fadeOutSec: 0,
                schemaVersion: 1
              }
            ]
          })
        ]
      })
      const result = validateExportV3(p, 'game-a', root)
      assert.ok(
        result.errors.some(
          (m) => m.includes("audioAssetId 'missing-audio'") && m.includes('was not found in exported audioAssets')
        ),
        result.errors
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
