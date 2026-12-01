/**
 * Inspector for one comic callout on a storyboard shot: kind, text, speaker,
 * tail target, timing, anchor, style key / font / palette, and an optional
 * dialogue + line link. Commits each field on change/blur through `onCommit`.
 */

import { useEffect, useState } from 'react'
import type {
  AssetPipelineProject,
  Font,
  Palette,
  ShotCallout,
  ShotCalloutKind,
  StoryboardShot
} from '@shared/types/assetPipeline'
import type { ShotCalloutIpcInput } from '@shared/types/provider'
import {
  CALLOUT_KINDS,
  calloutEnd,
  calloutIssues,
  findCalloutDialogue
} from '@shared/storyboard/callouts'
import { dialoguesOf, speakerCharacter } from '@shared/story/dialogue'
import { describeLayerLabel } from '@shared/storyboard/layerRender'

const KIND_LABEL: Record<ShotCalloutKind, string> = {
  bubble: 'Speech bubble',
  caption: 'Caption box',
  thought: 'Thought bubble'
}

interface Props {
  callout: ShotCallout
  shot: StoryboardShot
  pipeline: AssetPipelineProject
  gameId: string
  fonts: Font[]
  palettes: Palette[]
  error: string | null
  onCommit: (patch: ShotCalloutIpcInput) => Promise<void>
  onDelete: () => void
}

const labelStyle = { fontSize: '0.75rem', display: 'flex', flexDirection: 'column' as const, gap: '0.15rem' }
const rowStyle = { display: 'flex', flexWrap: 'wrap' as const, gap: '0.5rem', marginTop: '0.45rem', alignItems: 'flex-end' }

export function CalloutInspector({ callout, shot, pipeline, gameId, fonts, palettes, error, onCommit, onDelete }: Props) {
  const [text, setText] = useState(callout.text)
  const [start, setStart] = useState(callout.t.toFixed(2))
  const [duration, setDuration] = useState(callout.durationSec.toFixed(2))
  const [ax, setAx] = useState(callout.anchor.x.toFixed(3))
  const [ay, setAy] = useState(callout.anchor.y.toFixed(3))
  const [styleKey, setStyleKey] = useState(callout.styleKey || '')

  useEffect(() => {
    setText(callout.text)
    setStart(callout.t.toFixed(2))
    setDuration(callout.durationSec.toFixed(2))
    setAx(callout.anchor.x.toFixed(3))
    setAy(callout.anchor.y.toFixed(3))
    setStyleKey(callout.styleKey || '')
  }, [callout.id, callout.text, callout.t, callout.durationSec, callout.anchor.x, callout.anchor.y, callout.styleKey])

  const characters = (pipeline.characters || []).filter((c) => c.gameId === gameId)
  const dialogues = dialoguesOf(pipeline, gameId)
  const dialogue = findCalloutDialogue(pipeline, gameId, callout.dialogueId)
  const line = dialogue?.nodes.find((n) => n.id === callout.lineId)
  const issues = calloutIssues(callout, pipeline, shot)
  const themeSlots = (pipeline.gameDefinitions || [])
    .filter((d) => d.gameId === gameId)
    .flatMap((d) => d.themeSlots || [])
  const charLayerIds = new Set(shot.layers.map((l) => l.characterId).filter(Boolean) as string[])

  const commitNumber = (raw: string, current: number, key: 't' | 'durationSec' | 'anchorX' | 'anchorY') => {
    const n = Number(raw)
    if (!Number.isFinite(n) || Math.abs(n - current) < 1e-6) return
    void onCommit({ [key]: n } as ShotCalloutIpcInput)
  }

  const chooseLine = (lineId: string) => {
    const patch: ShotCalloutIpcInput = { lineId: lineId || null }
    const node = dialogue?.nodes.find((n) => n.id === lineId)
    if (node && !callout.speakerCharacterId) {
      const speaker = speakerCharacter(pipeline, gameId, node.speaker)
      if (speaker) patch.speakerCharacterId = speaker.id
    }
    void onCommit(patch)
  }

  return (
    <div style={{ marginTop: '0.5rem', padding: '0.6rem', background: 'var(--bg)', borderRadius: '4px', fontSize: '0.8rem' }}>
      <div>
        <strong>Callout</strong>
        {' · '}
        {KIND_LABEL[callout.kind] || callout.kind}
        {' · '}
        {callout.t.toFixed(2)}s–{calloutEnd(callout).toFixed(2)}s
      </div>
      <div style={{ fontSize: '0.7rem', color: 'var(--muted)', marginTop: '0.25rem' }}>
        Comic dialog/narration over the stage for [start, start+duration). Drag the box on the stage (Layout) to
        place it; drag the bar on the Callouts track to retime. Exported as storyboards[].shots[].callouts[].
      </div>

      {issues.map((issue) => (
        <div
          key={`${issue.path}:${issue.message}`}
          style={{ color: issue.level === 'error' ? '#ff8a8a' : '#e6b800', fontSize: '0.75rem', marginTop: '0.3rem' }}
        >
          {issue.message}
        </div>
      ))}

      <div style={rowStyle}>
        <label style={labelStyle}>
          Kind
          <select value={callout.kind} onChange={(e) => void onCommit({ kind: e.target.value as ShotCalloutKind })}>
            {CALLOUT_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Speaker
          <select
            value={callout.speakerCharacterId || ''}
            onChange={(e) => void onCommit({ speakerCharacterId: e.target.value || null })}
          >
            <option value="">(none / narrator)</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Tail points at
          <select
            value={callout.tailTargetId || ''}
            disabled={callout.kind === 'caption'}
            title={callout.kind === 'caption' ? 'Caption boxes have no tail' : 'A layer on this shot, or a character with a layer here'}
            onChange={(e) => void onCommit({ tailTargetId: e.target.value || null })}
          >
            <option value="">(no tail)</option>
            <optgroup label="Characters on this shot">
              {characters
                .filter((c) => charLayerIds.has(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Layers">
              {[...shot.layers]
                .sort((a, b) => b.zOrder - a.zOrder)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {describeLayerLabel(l, pipeline)} (z{l.zOrder})
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
      </div>

      <label style={{ ...labelStyle, marginTop: '0.45rem' }}>
        Text{line && !callout.text.trim() ? ' (using the linked line text)' : ''}
        <textarea
          value={text}
          rows={2}
          placeholder={line ? line.text : 'What is said, thought, or narrated'}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (text !== callout.text) void onCommit({ text })
          }}
          style={{ width: '100%', fontSize: '0.8rem', resize: 'vertical' }}
        />
      </label>

      <div style={rowStyle}>
        <label style={labelStyle}>
          Start (s)
          <input type="number" step="0.05" min="0" value={start} style={{ width: '4.5rem' }}
            onChange={(e) => setStart(e.target.value)} onBlur={() => commitNumber(start, callout.t, 't')} />
        </label>
        <label style={labelStyle}>
          Duration (s)
          <input type="number" step="0.05" min="0.05" value={duration} style={{ width: '4.5rem' }}
            onChange={(e) => setDuration(e.target.value)} onBlur={() => commitNumber(duration, callout.durationSec, 'durationSec')} />
        </label>
        <label style={labelStyle}>
          Anchor x
          <input type="number" step="0.01" min="0" max="1" value={ax} style={{ width: '4.5rem' }}
            onChange={(e) => setAx(e.target.value)} onBlur={() => commitNumber(ax, callout.anchor.x, 'anchorX')} />
        </label>
        <label style={labelStyle}>
          Anchor y
          <input type="number" step="0.01" min="0" max="1" value={ay} style={{ width: '4.5rem' }}
            onChange={(e) => setAy(e.target.value)} onBlur={() => commitNumber(ay, callout.anchor.y, 'anchorY')} />
        </label>
      </div>

      <div style={rowStyle}>
        <label style={labelStyle}>
          Style key
          <input type="text" value={styleKey} placeholder="e.g. shout, whisper" style={{ width: '7rem' }}
            onChange={(e) => setStyleKey(e.target.value)}
            onBlur={() => {
              if (styleKey !== (callout.styleKey || '')) void onCommit({ styleKey: styleKey || null })
            }} />
        </label>
        <label style={labelStyle}>
          Font
          <select value={callout.fontRef || ''} onChange={(e) => void onCommit({ fontRef: e.target.value || null })}>
            <option value="">default</option>
            {fonts.map((f) => (
              <option key={f.id} value={f.id}>{f.name || f.family}</option>
            ))}
            {themeSlots.map((s) => (
              <option key={`slot-${s.id}`} value={s.id}>slot: {s.name || s.id}</option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Palette
          <select value={callout.paletteRef || ''} onChange={(e) => void onCommit({ paletteRef: e.target.value || null })}>
            <option value="">default</option>
            {palettes.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
            {themeSlots.map((s) => (
              <option key={`slot-${s.id}`} value={s.id}>slot: {s.name || s.id}</option>
            ))}
          </select>
        </label>
      </div>

      <div style={rowStyle}>
        <label style={labelStyle}>
          Dialogue
          <select value={callout.dialogueId || ''} onChange={(e) => void onCommit({ dialogueId: e.target.value || null })}>
            <option value="">(not linked)</option>
            {dialogues.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Line
          <select value={callout.lineId || ''} disabled={!dialogue} onChange={(e) => chooseLine(e.target.value)}>
            <option value="">(none)</option>
            {(dialogue?.nodes || []).map((n) => (
              <option key={n.id} value={n.id}>
                {n.id}: {n.speaker} — {n.text.slice(0, 40)}
              </option>
            ))}
          </select>
        </label>
        {line && (
          <button type="button" style={{ fontSize: '0.75rem' }} title="Copy the line text into this callout"
            onClick={() => void onCommit({ text: line.text })}>
            Copy line text
          </button>
        )}
        {line && callout.text.trim() && (
          <button type="button" style={{ fontSize: '0.75rem' }} title="Clear the callout text so it shows the linked line text"
            onClick={() => void onCommit({ text: '' })}>
            Use line text
          </button>
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.55rem' }}>
        <button type="button" onClick={onDelete} style={{ fontSize: '0.75rem', background: 'var(--danger)', color: 'white' }}>
          Delete callout
        </button>
      </div>
      {error && <div style={{ color: '#ff8a8a', fontSize: '0.75rem', marginTop: '0.35rem' }}>{error}</div>}
    </div>
  )
}
