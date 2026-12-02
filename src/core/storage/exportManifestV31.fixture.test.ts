/**
 * Recompute the Phase D 3.1 fixture contentHash from listed manifest files + JSON blocks.
 * Run: npx tsx --tsconfig tsconfig.node.json src/core/storage/exportManifestV31.fixture.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, it } from 'node:test'
import {
  collectContentHashBlocks,
  collectContentHashFileEntriesFromDir,
  computeContentHash
} from './exportV3'

const FIXTURE_DIR = join(process.cwd(), 'docs/samples/export-manifest-v3.1')
/** Frozen expected digest from the scratch pack README. Unchanged by the listed-file rule. */
export const EXPECTED_V31_CONTENT_HASH =
  'sha256:19a56287e56cac496db2e0fbf4d86fca69aeef8a90d8fe0f9fe3d62d5cc1cbab'

const REQUIRED_BLOCKS = [
  'block:shards',
  'block:shardSets',
  'block:settings.commBoard',
  'block:powers',
  'block:noiseProfiles',
  'block:themeSlots',
  'block:playModes',
  'block:encounterPhases',
  'block:attackKinds',
  'block:entryScenes'
]

describe('export manifest 3.1 fixture', () => {
  it('recomputes the frozen contentHash from listed manifest files and JSON blocks', () => {
    const manifest = JSON.parse(readFileSync(join(FIXTURE_DIR, 'manifest.json'), 'utf8')) as {
      schemaVersion: number
      schemaMinor: number
      contentHash: string
    }
    assert.equal(manifest.schemaVersion, 3)
    assert.equal(manifest.schemaMinor, 1)
    const files = collectContentHashFileEntriesFromDir(manifest, FIXTURE_DIR)
    const blocks = collectContentHashBlocks(manifest)
    const names = blocks.map((b) => b.rel).sort((a, b) => a.localeCompare(b))
    assert.deepEqual(names, [...REQUIRED_BLOCKS].sort((a, b) => a.localeCompare(b)))
    const recomputed = computeContentHash([...files, ...blocks])
    assert.equal(recomputed, manifest.contentHash)
    assert.equal(recomputed, EXPECTED_V31_CONTENT_HASH)
  })
})
