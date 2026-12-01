/**
 * Export of storyboards[].shots[].callouts[] (comic callouts) and contentHash invariance.
 * Run: npx tsx --tsconfig tsconfig.node.json src/core/storage/exportCallouts.test.ts
 * Regenerate the sample: UPDATE_CALLOUT_SAMPLE=1 npx tsx --tsconfig tsconfig.node.json src/core/storage/exportCallouts.test.ts
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { describe, it } from 'node:test'
import type { AssetPipelineProject } from '@shared/types/assetPipeline'
import { buildCallout } from '../../shared/storyboard/callouts'
import { calloutTestPipeline } from '../../shared/storyboard/callouts.fixture'
import {
  canonicalJson,
  collectContentHashBlocks,
  collectContentHashFileEntriesFromDir,
  computeContentHash,
  lintShotCallouts,
  shotCalloutsForExport
} from './exportV3'
import { EXPECTED_V31_CONTENT_HASH } from './exportManifestV31.fixture.test'

const FIXTURE_DIR = join(process.cwd(), 'docs/samples/export-manifest-v3.1')
const SAMPLE_FILE = join(process.cwd(), 'docs/samples/export-callouts/storyboards-with-callouts.json')

function pipelineWithCallouts(): AssetPipelineProject {
  const p = calloutTestPipeline()
  p.storyboardShots[0].callouts = [
    buildCallout('callout-caption', {
      kind: 'caption', text: 'Meanwhile, across town.', anchorX: 0.5, anchorY: 0.08, t: 0, durationSec: 1.25,
      tailTargetId: 'layer-prop', styleKey: 'narration'
    }),
    buildCallout('callout-bubble', {
      kind: 'bubble', text: '', speakerCharacterId: 'char-guide', anchorX: 0.62, anchorY: 0.18,
      tailTargetId: 'char-guide', t: 0.5, durationSec: 2.5, styleKey: 'shout', dialogueId: '@intro', lineId: 'greet'
    }),
    buildCallout('callout-thought', {
      kind: 'thought', text: 'Is this the right way?', anchorX: 0.8, anchorY: 0.25,
      tailTargetId: 'layer-prop', t: 3.0004, durationSec: 0.9996, fontRef: 'default', paletteRef: 'default'
    })
  ]
  return p
}

describe('shot callouts export', () => {
  it('maps callouts to ms timings, sorted keys, resolved text and tails', () => {
    const p = pipelineWithCallouts()
    const rows = shotCalloutsForExport(p.storyboardShots[0], p, 'game-a')
    assert.deepEqual(rows.map((r) => r.id), ['callout-caption', 'callout-bubble', 'callout-thought'])
    for (const row of rows) {
      const keys = Object.keys(row)
      assert.deepEqual(keys, [...keys].sort(), `keys sorted for ${row.id}`)
      assert.equal(JSON.stringify(row), canonicalJson(row), `already canonical: ${row.id}`)
    }
    const [caption, bubble, thought] = rows
    assert.equal(caption.startMs, 0)
    assert.equal(caption.durationMs, 1250)
    assert.equal(caption.tailTargetId, undefined, 'caption tail not exported')
    assert.equal(caption.tailLayerId, undefined)
    assert.equal(bubble.text, 'Stay close.', 'linked line text used when text is empty')
    assert.equal(bubble.dialogueId, 'dlg-intro', 'dialogue stored/exported by id')
    assert.equal(bubble.lineId, 'greet')
    assert.equal(bubble.tailTargetKind, 'character')
    assert.equal(bubble.tailLayerId, 'layer-guide-top')
    assert.deepEqual(bubble.anchor, { x: 0.62, y: 0.18 })
    assert.equal(thought.startMs, 3000)
    assert.equal(thought.durationMs, 1000)
    assert.equal(thought.tailTargetKind, 'layer')
    assert.equal(thought.tailLayerId, 'layer-prop')
    assert.equal(thought.fontRef, 'default')
  })

  it('returns [] for a shot without callouts (manifest omits the field)', () => {
    const p = calloutTestPipeline()
    assert.deepEqual(shotCalloutsForExport(p.storyboardShots[0], p, 'game-a'), [])
  })

  it('lints unresolved refs and timings with callout: checks', () => {
    const p = pipelineWithCallouts()
    p.storyboardShots[0].callouts!.push(
      { ...buildCallout('bad', { text: 'x', t: 3.5, durationSec: 1 }), speakerCharacterId: 'char-missing', tailTargetId: 'layer-gone', dialogueId: 'dlg-missing' }
    )
    const result = { errors: [] as string[], warnings: [] as string[], checks: [] as any[] }
    lintShotCallouts(p, 'game-a', result)
    const bad = result.errors.filter((e) => e.includes('callouts.bad'))
    assert.ok(bad.some((e) => e.includes('after shot duration 4s')), 'timing error')
    assert.ok(bad.some((e) => e.includes("Speaker character 'char-missing'")), 'speaker error')
    assert.ok(bad.some((e) => e.includes("Tail target 'layer-gone'")), 'tail error')
    assert.ok(bad.some((e) => e.includes("Dialogue 'dlg-missing'")), 'dialogue error')
    assert.ok(result.warnings.some((w) => w.includes('callouts.callout-caption') && w.includes('Caption boxes draw no tail')), 'caption tail warning')
    assert.equal(result.errors.filter((e) => !e.includes('callouts.bad')).length, 0, 'valid callouts lint clean')
    assert.ok(result.checks.every((c) => String(c.id).startsWith('callout:')), 'check ids prefixed')
  })

  it('matches the documented sample storyboards[] with callouts', () => {
    const p = pipelineWithCallouts()
    const shot = p.storyboardShots[0]
    const sample = [
      {
        id: 'sb-a',
        name: 'SB',
        shots: [{ id: shot.id, name: shot.name, durationSec: shot.durationSec, callouts: shotCalloutsForExport(shot, p, 'game-a') }]
      }
    ]
    if (process.env.UPDATE_CALLOUT_SAMPLE === '1' || !existsSync(SAMPLE_FILE)) {
      writeFileSync(SAMPLE_FILE, JSON.stringify(sample, null, 2) + '\n')
    }
    assert.deepEqual(JSON.parse(readFileSync(SAMPLE_FILE, 'utf8')), sample)
  })

  it('keeps the frozen 3.1 contentHash when storyboards carry callouts', () => {
    const manifest = JSON.parse(readFileSync(join(FIXTURE_DIR, 'manifest.json'), 'utf8'))
    const withCallouts = { ...manifest, storyboards: JSON.parse(readFileSync(SAMPLE_FILE, 'utf8')) }
    const hashOf = (m: any) =>
      computeContentHash([...collectContentHashFileEntriesFromDir(m, FIXTURE_DIR), ...collectContentHashBlocks(m)])
    assert.equal(hashOf(manifest), EXPECTED_V31_CONTENT_HASH)
    assert.equal(hashOf(withCallouts), EXPECTED_V31_CONTENT_HASH)
    assert.ok(!collectContentHashBlocks(withCallouts).some((b) => /storyboard|callout/i.test(b.rel)), 'no storyboards/callouts block')
  })
})
