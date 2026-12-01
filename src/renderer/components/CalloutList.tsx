/**
 * Ordered callout list for one shot: the main control for tap-to-advance
 * comic callouts. The list order is the read order (and the exported `order`).
 * Select, add (append / after selected), drag or up/down reorder, delete, and
 * a click-to-step preview that shows one callout at a time on the stage.
 */

import { useState } from 'react'
import type { AssetPipelineProject, ShotCallout, ShotCalloutKind } from '@shared/types/assetPipeline'
import { calloutDisplayText, calloutIssues } from '@shared/storyboard/callouts'
import type { StoryboardShot } from '@shared/types/assetPipeline'

const KIND_ICON: Record<ShotCalloutKind, string> = { bubble: '💬', caption: '▭', thought: '💭' }

interface Props {
  shot: StoryboardShot
  callouts: ShotCallout[]
  selectedId: string | null
  /** Index being shown by the stage preview, or null when not previewing. */
  previewIndex: number | null
  pipeline: AssetPipelineProject
  gameId: string
  characterName: (id: string | undefined) => string | undefined
  onSelect: (id: string) => void
  onAdd: (afterSelected: boolean) => void
  onMove: (id: string, toIndex: number) => void
  onDelete: (id: string) => void
  onPreviewStart: () => void
  onPreviewNext: () => void
  onPreviewReset: () => void
  onPreviewStop: () => void
}

const btn = { fontSize: '0.75rem', padding: '0.2rem 0.45rem' }

export function CalloutList(props: Props) {
  const { callouts, selectedId, previewIndex, pipeline, gameId } = props
  const [dragId, setDragId] = useState<string | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const selectedIndex = callouts.findIndex((c) => c.id === selectedId)
  const previewing = previewIndex !== null

  return (
    <div style={{ marginTop: '0.5rem', padding: '0.6rem', background: 'var(--bg)', borderRadius: '4px', fontSize: '0.8rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.4rem' }}>
        <strong>Callouts</strong>
        <span style={{ color: 'var(--muted)' }}>({callouts.length}) read in this order, one tap each</span>
        <span style={{ flex: 1 }} />
        <button type="button" style={btn} onClick={() => props.onAdd(false)}
          title="Add a callout at the end of the read order">
          + Add
        </button>
        <button type="button" style={btn} disabled={selectedIndex < 0} onClick={() => props.onAdd(true)}
          title="Insert a new callout right after the selected one">
          + After selected
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.4rem', marginTop: '0.4rem' }}>
        {!previewing ? (
          <button type="button" style={btn} disabled={callouts.length === 0} onClick={props.onPreviewStart}
            title="Show the callouts on the stage one at a time. Click the stage to advance.">
            ▶ Preview taps
          </button>
        ) : (
          <>
            <span style={{ fontWeight: 'bold' }}>Preview {previewIndex! + 1} / {callouts.length}</span>
            <button type="button" style={btn} onClick={props.onPreviewNext} title="Same as clicking the stage">
              Next ▸
            </button>
            <button type="button" style={btn} onClick={props.onPreviewReset} title="Back to the first callout">
              ↺ Reset
            </button>
            <button type="button" style={btn} onClick={props.onPreviewStop}>
              Stop
            </button>
            <span style={{ color: 'var(--muted)' }}>Click or tap the stage to advance; after the last one it ends.</span>
          </>
        )}
      </div>

      {callouts.length === 0 ? (
        <div style={{ color: 'var(--muted)', marginTop: '0.4rem' }}>
          No callouts on this shot. Add one, then set its text, speaker and tail in the inspector.
        </div>
      ) : (
        <ol style={{ listStyle: 'none', margin: '0.4rem 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {callouts.map((callout, index) => {
            const selected = callout.id === selectedId
            const shown = previewIndex === index
            const issues = calloutIssues(callout, pipeline, props.shot)
            const hasError = issues.some((i) => i.level === 'error')
            const text = calloutDisplayText(callout, pipeline, gameId)
            const speaker = props.characterName(callout.speakerCharacterId)
            return (
              <li
                key={callout.id}
                draggable
                onDragStart={(e) => {
                  setDragId(callout.id)
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', callout.id)
                }}
                onDragOver={(e) => {
                  if (!dragId) return
                  e.preventDefault()
                  setOverIndex(index)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (dragId && dragId !== callout.id) props.onMove(dragId, index)
                  setDragId(null)
                  setOverIndex(null)
                }}
                onDragEnd={() => {
                  setDragId(null)
                  setOverIndex(null)
                }}
                onClick={() => props.onSelect(callout.id)}
                title={issues.length ? issues.map((i) => i.message).join('\n') : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.25rem 0.4rem',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  background: selected ? 'rgba(255,200,0,0.18)' : 'rgba(255,255,255,0.04)',
                  border: shown ? '2px solid #80DEEA' : selected ? '2px solid var(--forge-gold)' : '2px solid transparent',
                  borderTop: overIndex === index && dragId && dragId !== callout.id ? '2px solid #fff' : undefined,
                  opacity: dragId === callout.id ? 0.5 : 1
                }}
              >
                <span style={{ cursor: 'grab', color: 'var(--muted)' }} title="Drag to reorder">⠿</span>
                <span style={{ width: '1.4rem', textAlign: 'right', color: 'var(--muted)' }}>{index + 1}</span>
                <span title={callout.kind}>{KIND_ICON[callout.kind] || '?'}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: hasError ? '#ff8a8a' : undefined }}>
                  {speaker ? <strong>{speaker}: </strong> : null}
                  {text || '(empty)'}
                </span>
                <button type="button" style={btn} disabled={index === 0} title="Read earlier"
                  onClick={(e) => { e.stopPropagation(); props.onMove(callout.id, index - 1) }}>
                  ↑
                </button>
                <button type="button" style={btn} disabled={index === callouts.length - 1} title="Read later"
                  onClick={(e) => { e.stopPropagation(); props.onMove(callout.id, index + 1) }}>
                  ↓
                </button>
                <button type="button" style={{ ...btn, background: 'var(--danger)', color: 'white' }} title="Delete callout"
                  onClick={(e) => { e.stopPropagation(); props.onDelete(callout.id) }}>
                  ✕
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
