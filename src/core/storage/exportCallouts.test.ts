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
import { buildCallout, insertCalloutAt, moveCalloutTo } from '../../shared/storyboard/callouts'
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
      kind: 'caption', text: 'Narration box.', anchorX: 0.5, anchorY: 0.08,
      tailTargetId: 'layer-prop', styleKey: 'narration'
    }),
    buildCallout('callout-bubble', {
      kind: 'bubble', text: '', speakerCharacterId: 'char-guide', anchorX: 0.62, anchorY: 0.18,
      tailTargetId: 'char-guide', styleKey: 'shout', dialogueId: '@intro', lineId: 'greet'
    }),
    buildCallout('callout-thought', {
      kind: 'thought', text: 'A thought.', anchorX: 0.8, anchorY: 0.25,
      tailTargetId: 'layer-prop', fontRef: 'default', paletteRef: 'default'
    })
  ]
  return p
}

describe('shot callouts export', () => {
  it('maps callouts in array order with order = index, sorted keys, resolved text and tails', () => {
    const p = pipelineWithCallouts()
    const rows = shotCalloutsForExport(p.storyboardShots[0], p, 'game-a')
    assert.deepEqual(rows.map((r) => r.id), ['callout-caption', 'callout-bubble', 'callout-thought'])
    assert.deepEqual(rows.map((r) => r.order), [0, 1, 2], 'order equals array index')
    for (const row of rows) {
      const keys = Object.keys(row)
      assert.deepEqual(keys, [...keys].sort(), `keys sorted for ${row.id}`)
      assert.equal(JSON.stringify(row), canonicalJson(row), `already canonical: ${row.id}`)
      assert.ok(!('startMs' in row) && !('durationMs' in row), 'no timing fields exported')
    }
    const [caption, bubble, thought] = rows
    assert.equal(caption.tailTargetId, undefined, 'caption tail not exported')
    assert.equal(caption.tailLayerId, undefined)
    assert.equal(bubble.text, 'Stay close.', 'linked line text used when text is empty')
    assert.equal(bubble.dialogueId, 'dlg-intro', 'dialogue stored/exported by id')
    assert.equal(bubble.lineId, 'greet')
    assert.equal(bubble.tailTargetKind, 'character')
    assert.equal(bubble.tailLayerId, 'layer-guide-top')
    assert.deepEqual(bubble.anchor, { x: 0.62, y: 0.18 })
    assert.equal(thought.tailTargetKind, 'layer')
    assert.equal(thought.tailLayerId, 'layer-prop')
    assert.equal(thought.fontRef, 'default')
  })

  it('reorder and insert are reflected in exported order', () => {
    const p = pipelineWithCallouts()
    const shot = p.storyboardShots[0]
    moveCalloutTo(shot.callouts!, 'callout-thought', 0)
    insertCalloutAt(shot.callouts!, buildCallout('callout-extra', { text: 'Inserted.' }), 2)
    const rows = shotCalloutsForExport(shot, p, 'game-a')
    assert.deepEqual(rows.map((r) => r.id), ['callout-thought', 'callout-caption', 'callout-extra', 'callout-bubble'])
    assert.deepEqual(rows.map((r) => r.order), [0, 1, 2, 3])
  })

  it('ignores legacy timing fields left on stored callouts', () => {
    const p = pipelineWithCallouts()
    Object.assign(p.storyboardShots[0].callouts![0], { t: 1, durationSec: 2, startMs: 1000, durationMs: 2000 })
    const [first] = shotCalloutsForExport(p.storyboardShots[0], p, 'game-a')
    assert.ok(!('t' in first) && !('durationSec' in first) && !('startMs' in first) && !('durationMs' in first))
    assert.equal(first.order, 0)
  })

  it('returns [] for a shot without callouts (manifest omits the field)', () => {
    const p = calloutTestPipeline()
    assert.deepEqual(shotCalloutsForExport(p.storyboardShots[0], p, 'game-a'), [])
  })

  it('lints unresolved refs with callout: checks', () => {
    const p = pipelineWithCallouts()
    p.storyboardShots[0].callouts!.push(
      { ...buildCallout('bad', { text: 'x' }), speakerCharacterId: 'char-missing', tailTargetId: 'layer-gone', dialogueId: 'dlg-missing' }
    )
    const result = { errors: [] as string[], warnings: [] as string[], checks: [] as any[] }
    lintShotCallouts(p, 'game-a', result)
    const bad = result.errors.filter((e) => e.includes('callouts.bad'))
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
    const reordered = JSON.parse(JSON.stringify(withCallouts))
    const list = reordered.storyboards[0].shots[0].callouts
    list.reverse()
    list.forEach((c: any, i: number) => (c.order = i))
    assert.equal(hashOf(reordered), EXPECTED_V31_CONTENT_HASH, 'reordering callouts never changes the hash')
    assert.ok(!collectContentHashBlocks(withCallouts).some((b) => /storyboard|callout/i.test(b.rel)), 'no storyboards/callouts block')
  })
})
