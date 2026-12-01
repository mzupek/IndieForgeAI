/**
 * Eight-track timeline hit-test: click selects, empty time scrubs playhead, edges trim.
 * Run: npx tsx src/shared/storyboard/timelinePointer.test.ts
 */

import { hitTestTimeline, timelineTrackAtYRatio, TIMELINE_TRACK_COUNT, TIMELINE_TRACK_ORDER } from './timelinePointer'

/** Band-center y ratios for each track (stays correct if a track is appended). */
const Y = Object.fromEntries(
  TIMELINE_TRACK_ORDER.map((track, i) => [track, (i + 0.5) / TIMELINE_TRACK_COUNT])
) as Record<(typeof TIMELINE_TRACK_ORDER)[number], number>

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

const shot = {
  durationSec: 4,
  cameraTimes: [0.4],
  timedKeys: [{ layerId: 'layer-hero', keyId: 'key-hurt', t: 1.2 }],
  effectTimes: [2],
  clipBlocks: [{ id: 'clip-a', t: 0.5, durationSec: 1, implicit: false }],
  audioBlocks: [{ id: 'aud-a', t: 1, durationSec: 2 }],
  eventCues: [{ id: 'cue-touch', t: 1.2 }],
  callouts: [{ id: 'callout-a', t: 2, durationSec: 1.5 }],
  backgroundKeys: [{ id: 'bgk-1', t: 1.5 }],
  layerRange: { layerId: 'layer-hero', fromSec: 0.5, toSec: 3 }
}

function hit(xRatio: number, yRatio: number) {
  return hitTestTimeline({ ...shot, xRatio, yRatio })
}

function testTrackBands(): void {
  assert(timelineTrackAtYRatio(Y.camera) === 'camera', 'camera band')
  assert(timelineTrackAtYRatio(Y.background) === 'background', 'background band')
  assert(timelineTrackAtYRatio(Y.pose) === 'pose', 'pose band')
  assert(timelineTrackAtYRatio(Y.effects) === 'effects', 'effects band')
  assert(timelineTrackAtYRatio(Y.clips) === 'clips', 'clips band')
  assert(timelineTrackAtYRatio(Y.audio) === 'audio', 'audio band')
  assert(timelineTrackAtYRatio(Y.events) === 'events', 'events band')
  assert(timelineTrackAtYRatio(Y.callouts) === 'callouts', 'callouts band')
  assert(timelineTrackAtYRatio(0.999) === 'callouts', 'bottom edge is callouts')
  console.log('✓ eight timeline track bands')
}

function testMarkerClicksSelect(): void {
  const cam = hit(0.4 / 4, Y.camera)
  assert(cam.kind === 'camera' && cam.index === 0, 'camera key click')
  const bg = hit(1.5 / 4, Y.background)
  assert(bg.kind === 'backgroundKey' && bg.keyId === 'bgk-1', 'background key click')
  const pose = hit(1.2 / 4, Y.pose)
  assert(pose.kind === 'timedKey' && pose.keyId === 'key-hurt', 'pose key click')
  const fx = hit(2 / 4, Y.effects)
  assert(fx.kind === 'effect' && fx.index === 0, 'effect click')
  const clip = hit((0.5 + 0.5) / 4, Y.clips)
  assert(clip.kind === 'clipBlock' && clip.blockId === 'clip-a' && clip.clipDrag === 'move', 'clip body is move')
  const audio = hit((1 + 1) / 4, Y.audio)
  assert(audio.kind === 'audioBlock' && audio.blockId === 'aud-a' && audio.clipDrag === 'move', 'audio body is move')
  const cue = hit(1.2 / 4, Y.events)
  assert(cue.kind === 'eventCue' && cue.cueId === 'cue-touch', 'event cue click')
  const callout = hit((2 + 0.75) / 4, Y.callouts)
  assert(callout.kind === 'callout' && callout.calloutId === 'callout-a' && callout.clipDrag === 'move', 'callout body is move')
  const calloutIn = hit(2.01 / 4, Y.callouts)
  assert(calloutIn.kind === 'callout' && calloutIn.clipDrag === 'trimIn', 'callout left edge trims start')
  const calloutOut = hit(3.49 / 4, Y.callouts)
  assert(calloutOut.kind === 'callout' && calloutOut.clipDrag === 'trimOut', 'callout right edge trims end')
  const calloutEmpty = hit(0.1, Y.callouts)
  assert(calloutEmpty.kind === 'playhead' && calloutEmpty.track === 'callouts', 'empty callouts track → playhead')
  console.log('✓ click on each of 8 tracks selects the item')
}

function testEmptyTrackIsPlayhead(): void {
  const camEmpty = hit(0.9, Y.camera)
  assert(camEmpty.kind === 'playhead' && camEmpty.track === 'camera', 'empty camera → playhead')
  const bgEmpty = hit(0.05, Y.background)
  assert(bgEmpty.kind === 'playhead' && bgEmpty.track === 'background', 'empty background → playhead')
  const poseEmpty = hit(0.05, Y.pose)
  assert(poseEmpty.kind === 'playhead' && poseEmpty.track === 'pose', 'empty pose → playhead')
  const fxEmpty = hit(0.1, Y.effects)
  assert(fxEmpty.kind === 'playhead' && fxEmpty.track === 'effects', 'empty effects → playhead')
  const clipEmpty = hit(0.95, Y.clips)
  assert(clipEmpty.kind === 'playhead' && clipEmpty.track === 'clips', 'empty clips → playhead')
  const audioEmpty = hit(0.05, Y.audio)
  assert(audioEmpty.kind === 'playhead' && audioEmpty.track === 'audio', 'empty audio → playhead')
  const eventsEmpty = hit(0.9, Y.events)
  assert(eventsEmpty.kind === 'playhead' && eventsEmpty.track === 'events', 'empty events → playhead')
  console.log('✓ empty track time scrubs playhead (click, not item drag)')
}

function testTrimEdgesVsMove(): void {
  const clipStart = 0.5 / 4
  const clipEnd = 1.5 / 4
  const trimIn = hit(clipStart + 0.002, Y.clips)
  assert(trimIn.kind === 'clipBlock' && trimIn.clipDrag === 'trimIn', 'clip left edge trimIn')
  const trimOut = hit(clipEnd - 0.002, Y.clips)
  assert(trimOut.kind === 'clipBlock' && trimOut.clipDrag === 'trimOut', 'clip right edge trimOut')
  const audioStart = 1 / 4
  const audioEnd = 3 / 4
  const aIn = hit(audioStart + 0.001, Y.audio)
  assert(aIn.kind === 'audioBlock' && aIn.clipDrag === 'trimIn', 'audio left edge trimIn')
  const aOut = hit(audioEnd - 0.001, Y.audio)
  assert(aOut.kind === 'audioBlock' && aOut.clipDrag === 'trimOut', 'audio right edge trimOut')
  console.log('✓ clip/audio edges trim; body moves')
}

function testLayerRangeEdges(): void {
  const from = 0.5 / 4
  const to = 3 / 4
  const left = hit(from + 0.001, Y.pose)
  assert(left.kind === 'layerRange' && left.clipDrag === 'trimIn' && left.layerId === 'layer-hero', 'range left trim')
  const right = hit(to - 0.001, Y.pose)
  assert(right.kind === 'layerRange' && right.clipDrag === 'trimOut', 'range right trim')
  const body = hit((0.5 + 1.5) / 4, Y.pose)
  assert(body.kind === 'playhead' && body.track === 'pose', 'range body does not steal playhead')
  const poseWins = hit(1.2 / 4, Y.pose)
  assert(poseWins.kind === 'timedKey', 'pose key still wins over range')
  console.log('✓ selected-layer range edges trim; body scrubs; pose keys win')
}

function testImplicitClipSelectsWithoutTrim(): void {
  const result = hitTestTimeline({
    ...shot,
    clipBlocks: [{ id: 'imp', t: 0, durationSec: 2, implicit: true }],
    xRatio: 0.002,
    yRatio: Y.clips
  })
  assert(result.kind === 'clipBlock' && result.implicit && result.clipDrag === 'move', 'implicit clip is select, not trim')
  console.log('✓ implicit clip click selects without starting a trim')
}

function testTopmostBlockWins(): void {
  const result = hitTestTimeline({
    durationSec: 4,
    xRatio: 0.5,
    yRatio: Y.audio,
    cameraTimes: [],
    timedKeys: [],
    effectTimes: [],
    clipBlocks: [],
    audioBlocks: [
      { id: 'under', t: 0, durationSec: 4 },
      { id: 'over', t: 1.5, durationSec: 1 }
    ]
  })
  assert(result.kind === 'audioBlock' && result.blockId === 'over', 'later overlapping audio wins')
  console.log('✓ overlapping blocks: last (top) wins')
}

function testInsertedBackgroundTrackKeepsNeighbors(): void {
  assert(hit(0.4 / 4, Y.camera).kind === 'camera', 'camera still top band')
  assert(hit(1.5 / 4, Y.background).kind === 'backgroundKey', 'new background band under camera')
  assert(hit(1.2 / 4, Y.pose).kind === 'timedKey', 'pose sits under background')
  const midClip = hit((0.5 + 0.5) / 4, Y.clips)
  assert(midClip.kind === 'clipBlock', 'clip band at its mid-band ratio')
  const midAudio = hit((1 + 1) / 4, Y.audio)
  assert(midAudio.kind === 'audioBlock', 'audio band at its mid-band ratio')
  console.log('✓ inserting background keeps camera/pose/clip/audio unambiguous at mid-band ratios')
}

function main(): void {
  testTrackBands()
  testMarkerClicksSelect()
  testEmptyTrackIsPlayhead()
  testTrimEdgesVsMove()
  testLayerRangeEdges()
  testImplicitClipSelectsWithoutTrim()
  testTopmostBlockWins()
  testInsertedBackgroundTrackKeepsNeighbors()
  console.log('\nAll timeline pointer hit tests passed')
}

main()
