/**
 * Recompute the Phase D 3.1 fixture contentHash from packaged files + JSON blocks.
 * Run: npx tsx --tsconfig tsconfig.node.json src/core/storage/exportManifestV31.fixture.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'crypto'
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'
import { describe, it } from 'node:test'
import { collectContentHashBlocks, computeContentHash, sha256File } from './exportV3'

const FIXTURE_DIR = join(process.cwd(), 'docs/samples/export-manifest-v3.1')
/** Frozen expected digest from the scratch pack README. */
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

function listPackagedFiles(dir: string, relBase = dir): Array<{ rel: string; sha256: string }> {
  const entries: Array<{ rel: string; sha256: string }> = []
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    const st = statSync(abs)
    if (st.isDirectory()) {
      entries.push(...listPackagedFiles(abs, relBase))
      continue
    }
    const rel = relative(relBase, abs).split('\\').join('/')
    if (rel === 'manifest.json' || rel === 'README.md') continue
    const sha = sha256File(abs) || createHash('sha256').update(readFileSync(abs)).digest('hex')
    entries.push({ rel, sha256: sha })
  }
  return entries
}

describe('export manifest 3.1 fixture', () => {
  it('recomputes the frozen contentHash from packaged files and JSON blocks', () => {
    const manifest = JSON.parse(readFileSync(join(FIXTURE_DIR, 'manifest.json'), 'utf8')) as {
      schemaVersion: number
      schemaMinor: number
      contentHash: string
    }
    assert.equal(manifest.schemaVersion, 3)
    assert.equal(manifest.schemaMinor, 1)
    const files = listPackagedFiles(FIXTURE_DIR)
    const blocks = collectContentHashBlocks(manifest)
    const names = blocks.map((b) => b.rel).sort((a, b) => a.localeCompare(b))
    assert.deepEqual(names, [...REQUIRED_BLOCKS].sort((a, b) => a.localeCompare(b)))
    const recomputed = computeContentHash([...files, ...blocks])
    assert.equal(recomputed, manifest.contentHash)
    assert.equal(recomputed, EXPECTED_V31_CONTENT_HASH)
  })
})
