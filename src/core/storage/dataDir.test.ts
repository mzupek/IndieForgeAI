/**
 * Data dir resolution: leftover FORGE_DATA_DIR must not hide a real studio
 * from the Electron GUI. Isolated tmpdirs only. Does not touch the live studio.
 * Run: npx tsx --tsconfig tsconfig.node.json src/core/storage/dataDir.test.ts
 */

import assert from 'node:assert/strict'
import { mkdir, writeFile, rm } from 'fs/promises'
import { existsSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { randomUUID } from 'crypto'
import { getDataDir, shouldUseEnvDataDir } from './dataDir'
import { getVisualAssets, readStudio } from './studioStorage'

const now = '2026-01-01T00:00:00.000Z'

function liveShapedStudio() {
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
          engine: 'unity',
          exportRoot: './exports/a',
          settings: {
            poseSlots: [],
            assetCategories: [],
            encounterTypes: ['battle', 'puzzle', 'minigame', 'story'],
            modules: []
          },
          createdAt: now,
          updatedAt: now
        }
      ],
      characters: [
        {
          id: 'char-hero',
          gameId: 'game-a',
          name: 'Hero',
          role: 'player',
          tags: [],
          createdAt: now,
          updatedAt: now
        }
      ],
      poses: [
        {
          id: 'pose-1',
          characterId: 'char-hero',
          slot: 'ready',
          status: 'approved',
          createdAt: now,
          updatedAt: now
        }
      ],
      clips: [{ id: 'clip-1', name: 'Idle', createdAt: now, updatedAt: now }],
      scenePresets: [],
      scenes: [],
      storyboards: [{ id: 'sb-1', gameId: 'game-a', name: 'Board', shotIds: [], createdAt: now, updatedAt: now }],
      storyboardShots: [],
      exportProfiles: [],
      gameDefinitions: [],
      visualAssets: [
        {
          id: 'va-1',
          gameId: 'game-a',
          name: 'Alley',
          category: 'background',
          tags: [],
          defaultStateId: null,
          schemaVersion: 2,
          createdAt: now,
          updatedAt: now
        },
        {
          id: 'va-2',
          gameId: 'game-a',
          name: 'Keypad',
          category: 'prop',
          tags: [],
          defaultStateId: null,
          schemaVersion: 2,
          createdAt: now,
          updatedAt: now
        }
      ],
      assetStates: [],
      fonts: [],
      palettes: [],
      eventDefinitions: [],
      eventBindings: [],
      audioAssets: [
        {
          id: 'au-1',
          gameId: 'game-a',
          name: 'Theme',
          kind: 'music',
          createdAt: now,
          updatedAt: now
        }
      ],
      worlds: [],
      stages: [],
      encounters: [],
      regions: [],
      createdAt: now,
      updatedAt: now
    }
  }
}

async function withDirs<T>(fn: (dirs: { real: string; stale: string }) => Promise<T>): Promise<T> {
  const root = join(tmpdir(), `forge-data-dir-${randomUUID()}`)
  const real = join(root, 'real-studio')
  const stale = join(root, 'stale-empty')
  await mkdir(real, { recursive: true })
  await mkdir(stale, { recursive: true })
  await writeFile(join(real, 'studio.json'), JSON.stringify(liveShapedStudio(), null, 2) + '\n')
  try {
    return await fn({ real, stale })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

function testShouldUseEnvDataDir() {
  assert.equal(shouldUseEnvDataDir(undefined, { electronGui: true }), false)
  assert.equal(shouldUseEnvDataDir(undefined, { electronGui: false }), false)
  assert.equal(shouldUseEnvDataDir('/tmp/does-not-exist-forge', { electronGui: false }), true)
  assert.equal(shouldUseEnvDataDir('/tmp/does-not-exist-forge', { electronGui: true }), false)
  console.log('✓ shouldUseEnvDataDir: CLI honors missing dir; Electron GUI does not')
}

async function testElectronGuiIgnoresStaleEnvAndLoaderSeesAssets() {
  await withDirs(async ({ real, stale }) => {
    assert.equal(shouldUseEnvDataDir(stale, { electronGui: true }), false)
    assert.equal(shouldUseEnvDataDir(real, { electronGui: true }), true)
    assert.equal(existsSync(join(stale, 'studio.json')), false)

    const previous = process.env.FORGE_DATA_DIR
    const previousElectron = process.versions.electron
    const previousCli = process.env.FORGE_CLI
    try {
      process.env.FORGE_DATA_DIR = stale
      delete process.env.FORGE_CLI
      Object.defineProperty(process.versions, 'electron', { value: '32.0.0', configurable: true })

      // Explicit override (what tests and CLI flags use) still loads the real copy.
      const studio = await readStudio(real)
      assert.equal(studio.assetPipeline.visualAssets?.length, 2)
      assert.equal(studio.assetPipeline.poses?.length, 1)
      assert.equal(studio.assetPipeline.clips?.length, 1)
      assert.equal(studio.assetPipeline.audioAssets?.length, 1)
      assert.equal(studio.assetPipeline.storyboards?.length, 1)
      const listed = await getVisualAssets('game-a', real)
      assert.equal(listed.length, 2)
      assert.equal(listed.map((a) => a.name).sort().join(','), 'Alley,Keypad')

      // The stale env dir is not treated as the GUI data dir.
      const resolved = getDataDir()
      assert.notEqual(resolved, stale)
      assert.equal(shouldUseEnvDataDir(process.env.FORGE_DATA_DIR, { electronGui: true }), false)
    } finally {
      if (previous === undefined) delete process.env.FORGE_DATA_DIR
      else process.env.FORGE_DATA_DIR = previous
      if (previousCli === undefined) delete process.env.FORGE_CLI
      else process.env.FORGE_CLI = previousCli
      Object.defineProperty(process.versions, 'electron', { value: previousElectron, configurable: true })
    }
  })
  console.log('✓ Electron GUI ignores stale FORGE_DATA_DIR; loader still sees the live-shaped studio copy')
}

async function testCliStillHonorsEmptyEnvDir() {
  await withDirs(async ({ stale }) => {
    const previous = process.env.FORGE_DATA_DIR
    const previousElectron = process.versions.electron
    const previousCli = process.env.FORGE_CLI
    try {
      process.env.FORGE_DATA_DIR = stale
      process.env.FORGE_CLI = '1'
      Object.defineProperty(process.versions, 'electron', { value: undefined, configurable: true })
      assert.equal(shouldUseEnvDataDir(stale, { electronGui: false }), true)
      assert.equal(getDataDir(), stale)
    } finally {
      if (previous === undefined) delete process.env.FORGE_DATA_DIR
      else process.env.FORGE_DATA_DIR = previous
      if (previousCli === undefined) delete process.env.FORGE_CLI
      else process.env.FORGE_CLI = previousCli
      Object.defineProperty(process.versions, 'electron', { value: previousElectron, configurable: true })
    }
  })
  console.log('✓ CLI still honors FORGE_DATA_DIR when studio.json is not created yet')
}

async function main() {
  testShouldUseEnvDataDir()
  await testElectronGuiIgnoresStaleEnvAndLoaderSeesAssets()
  await testCliStillHonorsEmptyEnvDir()
  console.log('\n✓ dataDir tests passed')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
