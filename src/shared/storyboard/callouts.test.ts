/**
 * Shot callout model + validation. Run: npx tsx src/shared/storyboard/callouts.test.ts
 */

import type { AssetPipelineProject, ShotCallout, StoryboardShot } from '../types/assetPipeline'
import {
  buildCallout,
  calloutActiveAt,
  calloutDisplayText,
  calloutIssues,
  calloutsOutsideDuration,
  clearCalloutTailsForLayers,
  findCallout,
  parseCalloutKind,
  resolveCalloutTail,
  sortCallouts,
  validateCallout
} from './callouts'
import { collectShotDurationBlockers } from './shotDuration'
import { collectDialogueUsers } from '../story/dialogue'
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
  assert(c.t === 0 && c.durationSec === 2, 'default timing')
  assert(c.schemaVersion === 1, 'schemaVersion')
  assert(!('speakerCharacterId' in c), 'unset optionals omitted')
  assert(parseCalloutKind('Thought') === 'thought', 'kind case-insensitive')
  assertThrows(() => parseCalloutKind('shout'), 'bubble, caption, thought', 'bad kind')
  assertThrows(() => buildCallout('c', { anchorX: 1.2 }), 'anchor x must be in [0, 1]', 'anchor range')
  assertThrows(() => buildCallout('c', { durationSec: 0 }), 'duration must be > 0', 'duration > 0')
  assertThrows(() => buildCallout('c', { t: -1 }), 'start time must be >= 0', 't >= 0')
  assertThrows(() => buildCallout('c', { t: 'abc' }), 'must be a number', 't numeric')

  const full = buildCallout('c2', {
    kind: 'caption', text: 'Later', speakerCharacterId: 'char-guide', anchorX: '0.1', anchorY: 0.9,
    tailTargetId: 'layer-prop', t: '1', durationSec: '1.5', styleKey: 'whisper', fontRef: 'default',
    paletteRef: 'default', dialogueId: 'dlg-intro', lineId: 'greet'
  })
  assert(full.anchor.x === 0.1 && full.t === 1 && full.durationSec === 1.5, 'string numbers parsed')
  const patched = buildCallout('c2', { text: 'Edited', speakerCharacterId: '', dialogueId: null }, full)
  assert(patched.text === 'Edited' && patched.kind === 'caption', 'patch keeps unchanged fields')
  assert(patched.speakerCharacterId === undefined, "'' clears speaker")
  assert(patched.dialogueId === undefined && patched.lineId === undefined, 'clearing dialogue clears line')
  assert(patched.styleKey === 'whisper', 'style kept')

  assert(calloutActiveAt({ t: 1, durationSec: 1 }, 1), 'active at start')
  assert(calloutActiveAt({ t: 1, durationSec: 1 }, 1.999), 'active before end')
  assert(!calloutActiveAt({ t: 1, durationSec: 1 }, 2), 'half-open end')
  assert(!calloutActiveAt({ t: 1, durationSec: 1 }, 0.5), 'inactive before')

  const sorted = sortCallouts([buildCallout('b', { t: 2 }), buildCallout('a', { t: 2 }), buildCallout('z', { t: 0 })])
  assert(sorted.map((c) => c.id).join(',') === 'z,a,b', 'sorted by t then id')
  console.log('✓ callout model')
}

// --- validation ---
{
  const p = calloutTestPipeline()
  const ok = buildCallout('ok', {
    text: 'Hello', speakerCharacterId: 'char-guide', tailTargetId: 'char-guide', t: 0.5, durationSec: 2,
    dialogueId: 'dlg-intro', lineId: 'greet'
  })
  assert(calloutIssues(ok, p, shotOf(p)).length === 0, `valid callout has no issues: ${JSON.stringify(calloutIssues(ok, p, shotOf(p)))}`)
  assert(validateCallout(ok, p, shotOf(p)).warnings.length === 0, 'no warnings')

  const tooLong = buildCallout('long', { text: 'x', t: 3, durationSec: 1.5 })
  assert(messages(tooLong, p, 'error').some((m) => m.includes('after shot duration 4s')), 'ends after shot')
  const exact = buildCallout('exact', { text: 'x', t: 3, durationSec: 1 })
  assert(messages(exact, p, 'error').length === 0, 'ending exactly at shot end ok')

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

  assertThrows(() => validateCallout(tooLong, p, shotOf(p)), 'after shot duration', 'validate throws on error')
  console.log('✓ callout validation')
}

// --- tail resolution, duration guard, removal guards ---
{
  const p = calloutTestPipeline()
  const shot = shotOf(p)
  const byChar = resolveCalloutTail({ tailTargetId: 'char-guide' }, shot)
  assert(!!byChar && !('error' in byChar) && byChar.kind === 'character' && byChar.layer.id === 'layer-guide-top', 'character resolves to top-most layer')
  const byLayer = resolveCalloutTail({ tailTargetId: 'layer-prop' }, shot)
  assert(!!byLayer && !('error' in byLayer) && byLayer.kind === 'layer', 'layer id resolves as layer')
  assert(resolveCalloutTail({}, shot) === undefined, 'no tail')

  shot.callouts = [
    buildCallout('c-a', { text: 'a', tailTargetId: 'layer-prop', t: 1, durationSec: 2.5, dialogueId: 'dlg-intro' }),
    buildCallout('c-b', { text: 'b', tailTargetId: 'char-guide', t: 0, durationSec: 1 })
  ]
  const blockers = collectShotDurationBlockers(shot, 3)
  assert(blockers.some((b) => b.kind === 'callout' && b.id === 'c-a'), 'shrink blocked by callout')
  assert(calloutsOutsideDuration(shot, 3).map((c) => c.id).join(',') === 'c-a', 'outside duration helper')
  assert(!collectShotDurationBlockers(shot, 3.5).some((b) => b.kind === 'callout'), 'exact end allowed')

  assert(clearCalloutTailsForLayers(shot, ['layer-prop']) === 1, 'tail cleared for removed layer')
  assert(shot.callouts[0].tailTargetId === undefined && shot.callouts[1].tailTargetId === 'char-guide', 'other tails kept')

  assert(findCallout(p, 'c-b')?.shot.id === 'shot-a', 'findCallout')
  const users = collectDialogueUsers(p, 'dlg-intro')
  assert(users.some((u) => u.kind === 'shot callout' && u.id === 'c-a'), 'dialogue delete guard sees callout')
  console.log('✓ callout tails, duration guard, dialogue guard')
}

console.log('All callout tests passed')
