/**
 * Shot callout model + validation. Run: npx tsx src/shared/storyboard/callouts.test.ts
 */

import type { AssetPipelineProject, ShotCallout, StoryboardShot } from '../types/assetPipeline'
import {
  buildCallout,
  calloutDisplayText,
  calloutIssues,
  clearCalloutTailsForLayers,
  findCallout,
  insertCalloutAt,
  moveCalloutTo,
  orderedCallouts,
  parseCalloutIndex,
  parseCalloutKind,
  resolveCalloutTail,
  stripLegacyCalloutTiming,
  validateCallout
} from './callouts'
import { collectShotDurationBlockers } from './shotDuration'
import { collectDialogueUsers } from '../story/dialogue'
import { normalizeStudioInMemory } from '../studio/schema'
import { calloutTestPipeline } from './callouts.fixture'

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

function assertThrows(fn: () => void, match: string, message: string): void {
  try {
    fn()
    throw new Error(`Assertion failed: ${message} (no throw)`)
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err)
    if (text.startsWith('Assertion failed:')) throw err
    if (!text.includes(match)) throw new Error(`Assertion failed: ${message} (got: ${text})`)
  }
}

function shotOf(p: AssetPipelineProject): StoryboardShot {
  return p.storyboardShots[0]
}

function messages(c: ShotCallout, p: AssetPipelineProject, level: 'error' | 'warning'): string[] {
  return calloutIssues(c, p, shotOf(p))
    .filter((i) => i.level === level)
    .map((i) => i.message)
}

// --- model ---
{
  const c = buildCallout('c1', { text: 'Hi' })
  assert(c.kind === 'bubble', 'default kind bubble')
  assert(c.anchor.x === 0.5 && c.anchor.y === 0.2, 'default anchor')
  assert(c.schemaVersion === 1, 'schemaVersion')
  assert(!('t' in c) && !('durationSec' in c) && !('startMs' in c) && !('durationMs' in c), 'no timing fields')
  assert(!('speakerCharacterId' in c), 'unset optionals omitted')
  assert(parseCalloutKind('Thought') === 'thought', 'kind case-insensitive')
  assertThrows(() => parseCalloutKind('shout'), 'bubble, caption, thought', 'bad kind')
  assertThrows(() => buildCallout('c', { anchorX: 1.2 }), 'anchor x must be in [0, 1]', 'anchor range')

  const full = buildCallout('c2', {
    kind: 'caption', text: 'Later', speakerCharacterId: 'char-guide', anchorX: '0.1', anchorY: 0.9,
    tailTargetId: 'layer-prop', styleKey: 'whisper', fontRef: 'default',
    paletteRef: 'default', dialogueId: 'dlg-intro', lineId: 'greet'
  })
  assert(full.anchor.x === 0.1, 'string numbers parsed')
  const patched = buildCallout('c2', { text: 'Edited', speakerCharacterId: '', dialogueId: null }, full)
  assert(patched.text === 'Edited' && patched.kind === 'caption', 'patch keeps unchanged fields')
  assert(patched.speakerCharacterId === undefined, "'' clears speaker")
  assert(patched.dialogueId === undefined && patched.lineId === undefined, 'clearing dialogue clears line')
  assert(patched.styleKey === 'whisper', 'style kept')
  console.log('✓ callout model (untimed)')
}

// --- read order: insert, move, parse ---
{
  const mk = (id: string) => buildCallout(id, { text: id })
  const ids = (l: ShotCallout[]) => l.map((c) => c.id).join(',')
  const list: ShotCallout[] = []
  insertCalloutAt(list, mk('a'))
  insertCalloutAt(list, mk('b'))
  insertCalloutAt(list, mk('c'))
  assert(ids(list) === 'a,b,c', 'append by default')
  insertCalloutAt(list, mk('x'), 1)
  assert(ids(list) === 'a,x,b,c', 'insert at index')
  insertCalloutAt(list, mk('y'), 0)
  assert(ids(list) === 'y,a,x,b,c', 'insert at 0')
  insertCalloutAt(list, mk('z'), 99)
  assert(ids(list) === 'y,a,x,b,c,z', 'insert past end appends')
  moveCalloutTo(list, 'z', 0)
  assert(ids(list) === 'z,y,a,x,b,c', 'move to front')
  moveCalloutTo(list, 'z', 5)
  assert(ids(list) === 'y,a,x,b,c,z', 'move to end')
  moveCalloutTo(list, 'a', 3)
  assert(ids(list) === 'y,x,b,a,c,z', 'move forward')
  moveCalloutTo(list, 'a', 1)
  assert(ids(list) === 'y,a,x,b,c,z', 'move back')
  moveCalloutTo(list, 'a', 1)
  assert(ids(list) === 'y,a,x,b,c,z', 'move to same index is a no-op')
  assertThrows(() => moveCalloutTo(list, 'nope', 0), 'Callout not found', 'move unknown id')
  assert(parseCalloutIndex('2', 5, true) === 2, 'parse index')
  assert(parseCalloutIndex(9, 5, true) === 5, 'insert index clamps to length')
  assert(parseCalloutIndex(9, 5, false) === 4, 'move index clamps to last')
  assert(parseCalloutIndex(3, 0, false) === 0, 'empty list clamps to 0')
  assertThrows(() => parseCalloutIndex(-1, 5, true), 'whole number >= 0', 'negative index')
  assertThrows(() => parseCalloutIndex('1.5', 5, true), 'whole number >= 0', 'fractional index')
  assertThrows(() => parseCalloutIndex('x', 5, true), 'whole number >= 0', 'non numeric index')
  const shot = { callouts: list } as StoryboardShot
  const copy = orderedCallouts(shot)
  copy.reverse()
  assert(ids(list) === 'y,a,x,b,c,z', 'orderedCallouts returns a copy')
  console.log('✓ callout read order: insert, move, parse')
}

// --- legacy timing tolerance ---
{
  const legacy = [
    { ...buildCallout('old', { text: 'x' }), t: 1, durationSec: 2, startMs: 1000, durationMs: 2000 }
  ] as unknown as ShotCallout[]
  assert(stripLegacyCalloutTiming(legacy) === 4, 'strips four legacy fields')
  assert(!('t' in legacy[0]) && !('durationMs' in legacy[0]), 'timing gone')
  assert(stripLegacyCalloutTiming(undefined) === 0, 'tolerates undefined')
  const p = calloutTestPipeline()
  p.storyboardShots[0].callouts = [
    { ...buildCallout('old2', { text: 'kept' }), t: 3, durationSec: 9 }
  ] as unknown as ShotCallout[]
  const studio = normalizeStudioInMemory({
    schemaVersion: 2, createdAt: '', updatedAt: '', assetPipeline: p
  } as any)
  const loaded = (studio as any).assetPipeline.storyboardShots[0].callouts[0]
  assert(loaded.text === 'kept' && !('t' in loaded) && !('durationSec' in loaded), 'load strips legacy timing, keeps content')
  assert(calloutIssues(loaded, p, p.storyboardShots[0]).length === 0, 'loaded legacy callout validates')
  console.log('✓ legacy timing fields are stripped on load')
}

// --- validation ---
{
  const p = calloutTestPipeline()
  const ok = buildCallout('ok', {
    text: 'Hello', speakerCharacterId: 'char-guide', tailTargetId: 'char-guide',
    dialogueId: 'dlg-intro', lineId: 'greet'
  })
  const noText = buildCallout('nt', { text: '' })
  assertThrows(() => validateCallout(noText, p, shotOf(p)), 'Callout text is required', 'validate throws on error')
  assert(calloutIssues(ok, p, shotOf(p)).length === 0, `valid callout has no issues: ${JSON.stringify(calloutIssues(ok, p, shotOf(p)))}`)
  assert(validateCallout(ok, p, shotOf(p)).warnings.length === 0, 'no warnings')

  const badSpeaker = buildCallout('s', { text: 'x', speakerCharacterId: 'char-other' })
  assert(messages(badSpeaker, p, 'error').some((m) => m.includes("Speaker character 'char-other' not found")), 'cross-game speaker')

  const badTail = buildCallout('t', { text: 'x', tailTargetId: 'char-hero' })
  assert(messages(badTail, p, 'error').some((m) => m.includes("Tail target 'char-hero'")), 'character without layer')
  const captionTail = buildCallout('ct', { kind: 'caption', text: 'x', tailTargetId: 'layer-prop' })
  assert(messages(captionTail, p, 'warning').some((m) => m.includes('Caption boxes draw no tail')), 'caption tail warning')
  assert(messages(captionTail, p, 'error').length === 0, 'caption tail not an error')

  const badDialogue = buildCallout('d', { text: 'x', dialogueId: 'dlg-b' })
  assert(messages(badDialogue, p, 'error').some((m) => m.includes("Dialogue 'dlg-b' not found")), 'cross-game dialogue')
  const keyDialogue = buildCallout('dk', { text: 'x', dialogueId: '@intro', lineId: 'reply' })
  assert(messages(keyDialogue, p, 'error').length === 0, 'dialogue by @key resolves')
  const badLine = buildCallout('l', { text: 'x', dialogueId: 'dlg-intro', lineId: 'nope' })
  assert(messages(badLine, p, 'error').some((m) => m.includes("Line 'nope' not found")), 'bad line')
  const orphanLine = buildCallout('ol', { text: 'x', lineId: 'greet' })
  assert(messages(orphanLine, p, 'error').some((m) => m.includes('lineId requires dialogueId')), 'line without dialogue')

  const emptyText = buildCallout('e', { text: '   ' })
  assert(messages(emptyText, p, 'error').some((m) => m.includes('Callout text is required')), 'empty text')
  const inherit = buildCallout('i', { text: '', dialogueId: 'dlg-intro', lineId: 'greet' })
  assert(messages(inherit, p, 'error').length === 0, 'empty text ok with linked line')
  assert(calloutDisplayText(inherit, p, 'game-a') === 'Stay close.', 'display text falls back to line')
  assert(calloutDisplayText(ok, p, 'game-a') === 'Hello', 'authored text wins')

  const mismatch = buildCallout('m', { text: 'x', speakerCharacterId: 'char-guide', dialogueId: 'dlg-intro', lineId: 'reply' })
  assert(messages(mismatch, p, 'warning').some((m) => m.includes("differs from dialogue line speaker 'Hero'")), 'speaker mismatch warning')

  const badFont = buildCallout('f', { text: 'x', fontRef: 'font-missing', paletteRef: 'pal-missing' })
  const fontErrs = messages(badFont, p, 'error')
  assert(fontErrs.some((m) => m.includes("Font 'font-missing'")) && fontErrs.some((m) => m.includes("Palette 'pal-missing'")), 'font/palette refs')

  const badKind = { ...buildCallout('k', { text: 'x' }), kind: 'shout' } as unknown as ShotCallout
  assert(messages(badKind, p, 'error').some((m) => m.includes('kind must be one of')), 'stored bad kind')

  console.log('✓ callout validation')
}

// --- tail resolution, shrink guard gone, removal guards ---
{
  const p = calloutTestPipeline()
  const shot = shotOf(p)
  const byChar = resolveCalloutTail({ tailTargetId: 'char-guide' }, shot)
  assert(!!byChar && !('error' in byChar) && byChar.kind === 'character' && byChar.layer.id === 'layer-guide-top', 'character resolves to top-most layer')
  const byLayer = resolveCalloutTail({ tailTargetId: 'layer-prop' }, shot)
  assert(!!byLayer && !('error' in byLayer) && byLayer.kind === 'layer', 'layer id resolves as layer')
  assert(resolveCalloutTail({}, shot) === undefined, 'no tail')

  shot.callouts = [
    buildCallout('c-a', { text: 'a', tailTargetId: 'layer-prop', dialogueId: 'dlg-intro' }),
    buildCallout('c-b', { text: 'b', tailTargetId: 'char-guide' })
  ]
  assert(collectShotDurationBlockers(shot, 0.5).length === 0, 'callouts never block shrinking the shot')

  assert(clearCalloutTailsForLayers(shot, ['layer-prop']) === 1, 'tail cleared for removed layer')
  assert(shot.callouts[0].tailTargetId === undefined && shot.callouts[1].tailTargetId === 'char-guide', 'other tails kept')

  assert(findCallout(p, 'c-b')?.shot.id === 'shot-a', 'findCallout')
  const users = collectDialogueUsers(p, 'dlg-intro')
  assert(users.some((u) => u.kind === 'shot callout' && u.id === 'c-a'), 'dialogue delete guard sees callout')
  console.log('✓ callout tails, no shrink guard, dialogue guard')
}

console.log('All callout tests passed')
