/**
 * Comic-style shot callouts (shot.callouts): speech bubbles, caption boxes and
 * thought bubbles with speaker, anchor, tail target, timing and an optional
 * dialogue line link. Shared by storage, CLI, IPC, export and the renderer
 * (no Node APIs). Game-agnostic.
 */

import type {
  AssetPipelineProject,
  Dialogue,
  DialogueNode,
  ShotCallout,
  ShotCalloutKind,
  StoryboardLayer,
  StoryboardShot
} from '../types/assetPipeline'
import { errorIssue, warningIssue, type ContentIssue } from '../worldContent/issues'
import { findRecord } from '../story/conditions'
import { speakerCharacter } from '../story/dialogue'
import { getShotGameId, resolveTextStyle } from './layerValidation'
import { TIMED_KEY_TIME_EPS } from './timedKeys'

export const CALLOUT_KINDS: readonly ShotCalloutKind[] = ['bubble', 'caption', 'thought']
export const CALLOUT_TIME_EPS = TIMED_KEY_TIME_EPS
export const DEFAULT_CALLOUT_DURATION_SEC = 2
export const DEFAULT_CALLOUT_ANCHOR = { x: 0.5, y: 0.2 }

export type CalloutTailKind = 'layer' | 'character'

export interface CalloutInput {
  kind?: string
  text?: string
  speakerCharacterId?: string | null
  anchorX?: number | string
  anchorY?: number | string
  tailTargetId?: string | null
  t?: number | string
  durationSec?: number | string
  styleKey?: string | null
  fontRef?: string | null
  paletteRef?: string | null
  dialogueId?: string | null
  lineId?: string | null
}

export function ensureShotCallouts(shot: StoryboardShot): ShotCallout[] {
  if (!shot.callouts) shot.callouts = []
  return shot.callouts
}

export function sortCallouts(callouts: ShotCallout[]): ShotCallout[] {
  return callouts.sort((a, b) => a.t - b.t || a.id.localeCompare(b.id))
}

export function calloutEnd(callout: Pick<ShotCallout, 't' | 'durationSec'>): number {
  return callout.t + callout.durationSec
}

/** Half-open `[t, t + durationSec)`. */
export function calloutActiveAt(callout: Pick<ShotCallout, 't' | 'durationSec'>, timeSec: number): boolean {
  return timeSec + 1e-9 >= callout.t && timeSec < calloutEnd(callout) - 1e-9
}

export function parseCalloutKind(value: string | undefined): ShotCalloutKind {
  const kind = String(value || '').trim().toLowerCase()
  if (!(CALLOUT_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`Callout kind must be one of ${CALLOUT_KINDS.join(', ')}, got '${value}'`)
  }
  return kind as ShotCalloutKind
}

function parseNumber(value: number | string, label: string): number {
  const n = typeof value === 'number' ? value : Number(String(value).trim())
  if (String(value).trim() === '' || !Number.isFinite(n)) throw new Error(`${label} must be a number, got '${value}'`)
  return n
}

export function parseCalloutTime(value: number | string): number {
  const t = parseNumber(value, 'Callout start time')
  if (t < 0) throw new Error(`Callout start time must be >= 0, got '${value}'`)
  return t
}

export function parseCalloutDuration(value: number | string): number {
  const d = parseNumber(value, 'Callout duration')
  if (d <= 0) throw new Error(`Callout duration must be > 0, got '${value}'`)
  return d
}

export function parseCalloutAnchor(value: number | string, axis: 'x' | 'y'): number {
  const n = parseNumber(value, `Callout anchor ${axis}`)
  if (n < 0 || n > 1) throw new Error(`Callout anchor ${axis} must be in [0, 1] (normalized stage), got '${value}'`)
  return n
}

function optString(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined
  const s = String(value).trim()
  return s ? s : undefined
}

/**
 * Build a callout from CLI/IPC input. `base` supplies current values for update;
 * `null`/'' clears an optional field.
 */
export function buildCallout(id: string, input: CalloutInput, base?: ShotCallout): ShotCallout {
  const pick = <K extends keyof CalloutInput>(key: K): CalloutInput[K] | undefined => input[key]
  const next: ShotCallout = {
    id,
    kind: input.kind !== undefined ? parseCalloutKind(input.kind) : base?.kind ?? 'bubble',
    text: input.text !== undefined ? String(input.text) : base?.text ?? '',
    anchor: {
      x: input.anchorX !== undefined ? parseCalloutAnchor(input.anchorX, 'x') : base?.anchor.x ?? DEFAULT_CALLOUT_ANCHOR.x,
      y: input.anchorY !== undefined ? parseCalloutAnchor(input.anchorY, 'y') : base?.anchor.y ?? DEFAULT_CALLOUT_ANCHOR.y
    },
    t: input.t !== undefined ? parseCalloutTime(input.t) : base?.t ?? 0,
    durationSec:
      input.durationSec !== undefined
        ? parseCalloutDuration(input.durationSec)
        : base?.durationSec ?? DEFAULT_CALLOUT_DURATION_SEC,
    schemaVersion: 1
  }
  const optional: Array<keyof CalloutInput & keyof ShotCallout> = [
    'speakerCharacterId',
    'tailTargetId',
    'styleKey',
    'fontRef',
    'paletteRef',
    'dialogueId',
    'lineId'
  ]
  for (const key of optional) {
    const raw = pick(key) as string | null | undefined
    const value = raw !== undefined ? optString(raw) : (base?.[key] as string | undefined)
    if (value !== undefined) (next as unknown as Record<string, unknown>)[key] = value
  }
  // Clearing the dialogue clears its line too.
  if (input.dialogueId !== undefined && !next.dialogueId) delete next.lineId
  return next
}

export function findCallout(
  pipeline: AssetPipelineProject,
  calloutId: string
): { shot: StoryboardShot; callout: ShotCallout } | undefined {
  for (const shot of pipeline.storyboardShots || []) {
    const callout = (shot.callouts || []).find((c) => c.id === calloutId)
    if (callout) return { shot, callout }
  }
  return undefined
}

export function findCalloutDialogue(
  pipeline: AssetPipelineProject,
  gameId: string,
  dialogueId: string | undefined
): Dialogue | undefined {
  if (!dialogueId) return undefined
  return findRecord(pipeline.dialogues || [], dialogueId, gameId)
}

export function findCalloutLine(
  pipeline: AssetPipelineProject,
  gameId: string,
  dialogueId: string | undefined,
  lineId: string | undefined
): DialogueNode | undefined {
  if (!lineId) return undefined
  const dialogue = findCalloutDialogue(pipeline, gameId, dialogueId)
  return dialogue?.nodes.find((n) => n.id === lineId)
}

/** Text the callout displays: its own text, else the linked dialogue line text. */
export function calloutDisplayText(
  callout: ShotCallout,
  pipeline: AssetPipelineProject,
  gameId: string
): string {
  if (callout.text.trim()) return callout.text
  return findCalloutLine(pipeline, gameId, callout.dialogueId, callout.lineId)?.text || ''
}

/**
 * Resolve the tail target: a layer id on the shot wins; otherwise a character id
 * resolves to the top-most layer of that character on the shot.
 */
export function resolveCalloutTail(
  callout: Pick<ShotCallout, 'tailTargetId'>,
  shot: StoryboardShot
): { kind: CalloutTailKind; layer: StoryboardLayer } | { error: string } | undefined {
  const target = callout.tailTargetId
  if (!target) return undefined
  const layer = (shot.layers || []).find((l) => l.id === target)
  if (layer) return { kind: 'layer', layer }
  const charLayers = (shot.layers || [])
    .filter((l) => l.characterId === target)
    .sort((a, b) => b.zOrder - a.zOrder)
  if (charLayers.length > 0) return { kind: 'character', layer: charLayers[0] }
  return { error: `Tail target '${target}' is not a layer on this shot or a character with a layer on this shot` }
}

/**
 * All issues for one callout. Errors block save/export; warnings are advisory.
 * `path` prefixes issue paths (e.g. `storyboards.shots.<id>.callouts.<id>`).
 */
export function calloutIssues(
  callout: ShotCallout,
  pipeline: AssetPipelineProject,
  shot: StoryboardShot,
  path = 'callout'
): ContentIssue[] {
  const issues: ContentIssue[] = []
  let gameId: string | undefined
  try {
    gameId = getShotGameId(pipeline, shot.id)
  } catch (err) {
    issues.push(errorIssue(path, err instanceof Error ? err.message : String(err)))
    return issues
  }

  if (!(CALLOUT_KINDS as readonly string[]).includes(callout.kind)) {
    issues.push(errorIssue(`${path}.kind`, `Callout kind must be one of ${CALLOUT_KINDS.join(', ')}, got '${callout.kind}'`))
  }
  for (const axis of ['x', 'y'] as const) {
    const v = callout.anchor?.[axis]
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
      issues.push(errorIssue(`${path}.anchor.${axis}`, `anchor.${axis} must be in [0, 1] (normalized stage), got '${v}'`))
    }
  }
  if (!Number.isFinite(callout.t) || callout.t < 0) {
    issues.push(errorIssue(`${path}.t`, `start must be >= 0, got '${callout.t}'`))
  }
  if (!Number.isFinite(callout.durationSec) || callout.durationSec <= 0) {
    issues.push(errorIssue(`${path}.durationSec`, `duration must be > 0, got '${callout.durationSec}'`))
  } else if (Number.isFinite(callout.t) && calloutEnd(callout) > shot.durationSec + CALLOUT_TIME_EPS) {
    issues.push(
      errorIssue(
        `${path}.durationSec`,
        `Callout ends at ${+calloutEnd(callout).toFixed(3)}s, after shot duration ${shot.durationSec}s`
      )
    )
  }

  let speakerName: string | undefined
  if (callout.speakerCharacterId) {
    const speaker = (pipeline.characters || []).find(
      (c) => c.id === callout.speakerCharacterId && c.gameId === gameId
    )
    if (!speaker) {
      issues.push(errorIssue(`${path}.speakerCharacterId`, `Speaker character '${callout.speakerCharacterId}' not found in this game`))
    } else {
      speakerName = speaker.name
    }
  }

  const tail = resolveCalloutTail(callout, shot)
  if (tail && 'error' in tail) issues.push(errorIssue(`${path}.tailTargetId`, tail.error))
  if (tail && callout.kind === 'caption') {
    issues.push(warningIssue(`${path}.tailTargetId`, 'Caption boxes draw no tail; tailTargetId is ignored for kind caption'))
  }

  let lineText: string | undefined
  if (callout.lineId && !callout.dialogueId) {
    issues.push(errorIssue(`${path}.lineId`, 'lineId requires dialogueId'))
  }
  if (callout.dialogueId) {
    const dialogue = findCalloutDialogue(pipeline, gameId, callout.dialogueId)
    if (!dialogue) {
      issues.push(errorIssue(`${path}.dialogueId`, `Dialogue '${callout.dialogueId}' not found in this game`))
    } else if (callout.lineId) {
      const line = dialogue.nodes.find((n) => n.id === callout.lineId)
      if (!line) {
        issues.push(errorIssue(`${path}.lineId`, `Line '${callout.lineId}' not found in dialogue '${dialogue.name}'`))
      } else {
        lineText = line.text
        const lineSpeaker = speakerCharacter(pipeline, gameId, line.speaker)
        if (callout.speakerCharacterId && lineSpeaker && lineSpeaker.id !== callout.speakerCharacterId) {
          issues.push(
            warningIssue(
              `${path}.speakerCharacterId`,
              `Speaker '${speakerName || callout.speakerCharacterId}' differs from dialogue line speaker '${lineSpeaker.name}'`
            )
          )
        }
      }
    }
  }

  if (!callout.text.trim() && !(lineText || '').trim()) {
    issues.push(errorIssue(`${path}.text`, 'Callout text is required (or link a dialogue line with text)'))
  }

  const style = resolveTextStyle(
    { fontRef: callout.fontRef, paletteRef: callout.paletteRef } as StoryboardLayer,
    pipeline,
    gameId
  )
  if (style.fontError) issues.push(errorIssue(`${path}.fontRef`, style.fontError))
  if (style.paletteError) issues.push(errorIssue(`${path}.paletteRef`, style.paletteError))

  return issues
}

/** Throw the first error; return warning messages. */
export function validateCallout(
  callout: ShotCallout,
  pipeline: AssetPipelineProject,
  shot: StoryboardShot
): { warnings: string[] } {
  const issues = calloutIssues(callout, pipeline, shot)
  const errors = issues.filter((i) => i.level === 'error')
  if (errors.length > 0) throw new Error(errors.map((e) => e.message).join('; '))
  return { warnings: issues.filter((i) => i.level === 'warning').map((i) => i.message) }
}

/** Callouts that would be cut by shrinking the shot to `durationSec`. */
export function calloutsOutsideDuration(shot: StoryboardShot, durationSec: number): ShotCallout[] {
  return (shot.callouts || []).filter((c) => durationSec + CALLOUT_TIME_EPS < calloutEnd(c))
}

/** Drop tail targets that point at a removed layer (keeps the callout). Returns touched count. */
export function clearCalloutTailsForLayers(shot: StoryboardShot, layerIds: string[]): number {
  const ids = new Set(layerIds)
  let touched = 0
  for (const callout of shot.callouts || []) {
    if (callout.tailTargetId && ids.has(callout.tailTargetId)) {
      delete callout.tailTargetId
      touched++
    }
  }
  return touched
}

export function describeCallout(callout: ShotCallout): string {
  const bits = [
    `${callout.id}`,
    `${callout.kind}`,
    `t=${callout.t}s..${+calloutEnd(callout).toFixed(3)}s`,
    `anchor=(${callout.anchor.x}, ${callout.anchor.y})`
  ]
  if (callout.speakerCharacterId) bits.push(`speaker=${callout.speakerCharacterId}`)
  if (callout.tailTargetId) bits.push(`tail=${callout.tailTargetId}`)
  if (callout.styleKey) bits.push(`style=${callout.styleKey}`)
  if (callout.dialogueId) bits.push(`dialogue=${callout.dialogueId}${callout.lineId ? `#${callout.lineId}` : ''}`)
  bits.push(JSON.stringify(callout.text))
  return bits.join('  ')
}
