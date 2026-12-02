/**
 * Story circles and reveal tokens on /studio/story/:gameId.
 */

import { useState } from 'react'
import { ConditionBuilder, EffectList } from './ConditionBuilder'
import { HARMON_STEP_LABELS, emptyCircleSteps } from '@shared/story/circles'
import { revealTokenLabel } from '@shared/story/revealTokens'
import type {
  AssetPipelineProject,
  CanonStatus,
  Condition,
  Effect,
  GameShard,
  RevealToken,
  ShardSet,
  StoryCircle,
  StoryCircleScope,
  StoryCircleStep
} from '@shared/types/assetPipeline'

type FormMode = 'idle' | 'new' | 'edit'

function createdRecord<T extends { id: string; gameId: string }>(
  updated: unknown,
  collection: 'storyCircles' | 'revealTokens' | 'shards' | 'shardSets',
  gameId: string,
  knownIds: Set<string>
): T | undefined {
  const rows = ((updated as { assetPipeline?: AssetPipelineProject } | null)?.assetPipeline?.[collection] ||
    []) as unknown as T[]
  return rows.find((row) => row.gameId === gameId && !knownIds.has(row.id))
}

function CanonSelect({
  value,
  onChange,
  disabled
}: {
  value: CanonStatus
  onChange: (v: CanonStatus) => void
  disabled?: boolean
}) {
  return (
    <label>
      Canon
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as CanonStatus)}>
        <option value="draft">draft</option>
        <option value="approved">approved</option>
      </select>
    </label>
  )
}

export function CirclesPanel({
  projectId,
  gameId,
  pipeline,
  busy,
  refreshAfter
}: {
  projectId: string
  gameId: string
  pipeline: AssetPipelineProject
  busy: boolean
  refreshAfter: (m: () => Promise<any>) => Promise<any>
}) {
  const circles = ((pipeline.storyCircles || []) as StoryCircle[])
    .filter((c) => c.gameId === gameId)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
  const worlds = (pipeline.worlds || []).filter((w) => w.gameId === gameId)
  const stages = (pipeline.stages || []).filter((s) => s.gameId === gameId)
  const encounters = (pipeline.encounters || []).filter((e) => e.gameId === gameId)
  const dialogues = (pipeline.dialogues || []).filter((d) => d.gameId === gameId)
  const flags = (pipeline.flags || []).filter((f) => f.gameId === gameId)
  const [formMode, setFormMode] = useState<FormMode>('idle')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const [scope, setScope] = useState<StoryCircleScope>('game')
  const [refId, setRefId] = useState('')
  const [surfaceGoal, setSurfaceGoal] = useState('')
  const [hiddenGoal, setHiddenGoal] = useState('')
  const [notes, setNotes] = useState('')
  const [canonStatus, setCanonStatus] = useState<CanonStatus>('draft')
  const [steps, setSteps] = useState<StoryCircleStep[]>(emptyCircleSteps())
  const selected = formMode === 'edit' ? circles.find((c) => c.id === selectedId) || null : null

  function load(circle: StoryCircle) {
    setFormMode('edit')
    setSelectedId(circle.id)
    setName(circle.name)
    setKey(circle.key || '')
    setScope(circle.scope)
    setRefId(circle.refId || '')
    setSurfaceGoal(circle.surfaceGoal || '')
    setHiddenGoal(circle.hiddenGoal || '')
    setNotes(circle.notes || '')
    setCanonStatus(circle.canonStatus === 'approved' ? 'approved' : 'draft')
    const filled = emptyCircleSteps()
    for (const step of circle.steps || []) {
      const i = step.index - 1
      if (i >= 0 && i < 8) filled[i] = { ...filled[i]!, ...step }
    }
    setSteps(filled)
  }

  function hide() {
    setFormMode('idle')
    setSelectedId(null)
    setName('')
    setKey('')
    setScope('game')
    setRefId('')
    setSurfaceGoal('')
    setHiddenGoal('')
    setNotes('')
    setCanonStatus('draft')
    setSteps(emptyCircleSteps())
  }

  function patchStep(index: number, patch: Partial<StoryCircleStep>) {
    setSteps((prev) => prev.map((s) => (s.index === index ? { ...s, ...patch } : s)))
  }

  const refs = scope === 'world' ? worlds : scope === 'stage' ? stages : []

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '1.5rem' }}>
      <div className="panel-section">
        <h3>Circles</h3>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {circles.map((c) => (
            <li
              key={c.id}
              style={{
                padding: '0.4rem',
                cursor: 'pointer',
                background: c.id === selectedId ? 'var(--bg-secondary)' : 'transparent',
                display: 'flex',
                justifyContent: 'space-between'
              }}
              onClick={() => (c.id === selectedId && formMode === 'edit' ? hide() : load(c))}
            >
              <span>
                {c.name}{' '}
                <span style={{ color: 'var(--muted)' }}>
                  {c.scope} {c.canonStatus || 'draft'}
                </span>
              </span>
              <button
                type="button"
                className="ghost"
                disabled={busy}
                style={{ color: 'var(--error)' }}
                onClick={(e) => {
                  e.stopPropagation()
                  void refreshAfter(async () => {
                    const updated = await window.indieForge.storyCircles.remove(projectId, gameId, c.id)
                    if (c.id === selectedId) hide()
                    return updated
                  })
                }}
              >
                Remove
              </button>
            </li>
          ))}
          {circles.length === 0 && <li style={{ color: 'var(--muted)' }}>No circles</li>}
        </ul>
        <button
          type="button"
          className="ghost"
          disabled={busy}
          onClick={() => {
            hide()
            setFormMode('new')
          }}
        >
          + New circle
        </button>
      </div>
      {formMode !== 'idle' && (
        <form
          className="panel-section"
          style={{ display: 'grid', gap: '0.5rem', maxWidth: '44rem' }}
          onSubmit={(e) => {
            e.preventDefault()
            const body = {
              name: name.trim(),
              key: key.trim() || undefined,
              scope,
              refId: refId || null,
              surfaceGoal: surfaceGoal.trim() || null,
              hiddenGoal: hiddenGoal.trim() || null,
              notes: notes.trim() || null,
              canonStatus,
              steps
            }
            void refreshAfter(async () => {
              if (selected) return window.indieForge.storyCircles.update(projectId, gameId, selected.id, body)
              const known = new Set(circles.map((c) => c.id))
              const updated = await window.indieForge.storyCircles.create(projectId, gameId, body)
              const created = createdRecord<StoryCircle>(updated, 'storyCircles', gameId, known)
              if (created) load(created)
              return updated
            })
          }}
        >
          <h3>{selected ? 'Edit circle' : 'New circle'}</h3>
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} disabled={busy} required />
          </label>
          <label>
            Key
            <input value={key} onChange={(e) => setKey(e.target.value)} disabled={busy} />
          </label>
          <label>
            Scope
            <select
              value={scope}
              disabled={busy}
              onChange={(e) => {
                setScope(e.target.value as StoryCircleScope)
                setRefId('')
              }}
            >
              <option value="game">game</option>
              <option value="world">world</option>
              <option value="stage">stage</option>
            </select>
          </label>
          {scope !== 'game' && (
            <label>
              {scope}
              <select value={refId} disabled={busy} onChange={(e) => setRefId(e.target.value)}>
                <option value="">Select {scope}</option>
                {refs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Surface goal
            <input value={surfaceGoal} onChange={(e) => setSurfaceGoal(e.target.value)} disabled={busy} />
          </label>
          <label>
            Hidden goal
            <input value={hiddenGoal} onChange={(e) => setHiddenGoal(e.target.value)} disabled={busy} />
          </label>
          <CanonSelect value={canonStatus} onChange={setCanonStatus} disabled={busy} />
          {steps.map((step) => (
            <div key={step.index} style={{ border: '1px solid var(--border)', borderRadius: 4, padding: '0.5rem' }}>
              <strong>
                {step.index}. {HARMON_STEP_LABELS[step.index - 1]}
              </strong>
              <textarea
                value={step.beat || ''}
                disabled={busy}
                rows={2}
                placeholder="Beat"
                onChange={(e) => patchStep(step.index, { beat: e.target.value })}
              />
              {step.index === 6 && (
                <label>
                  Encounter (Step 6 Take)
                  <select
                    value={step.encounterId || ''}
                    disabled={busy}
                    onChange={(e) => patchStep(step.index, { encounterId: e.target.value || undefined })}
                  >
                    <option value="">(none)</option>
                    {encounters
                      .filter((enc) => scope !== 'stage' || !refId || enc.stageId === refId)
                      .map((enc) => (
                        <option key={enc.id} value={enc.id}>
                          {enc.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {step.index !== 6 && (
                <label>
                  Encounter
                  <select
                    value={step.encounterId || ''}
                    disabled={busy}
                    onChange={(e) => patchStep(step.index, { encounterId: e.target.value || undefined })}
                  >
                    <option value="">(none)</option>
                    {encounters.map((enc) => (
                      <option key={enc.id} value={enc.id}>
                        {enc.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Dialogue
                <select
                  value={step.dialogueId || ''}
                  disabled={busy}
                  onChange={(e) => patchStep(step.index, { dialogueId: e.target.value || undefined })}
                >
                  <option value="">(none)</option>
                  {dialogues.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Flag
                <select
                  value={step.flagId || ''}
                  disabled={busy}
                  onChange={(e) => patchStep(step.index, { flagId: e.target.value || undefined })}
                >
                  <option value="">(none)</option>
                  {flags.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                      {f.key ? ` @${f.key}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ))}
          <label>
            Notes
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} disabled={busy} rows={2} />
          </label>
          <button type="submit" disabled={busy}>
            Save
          </button>
        </form>
      )}
    </div>
  )
}

export function TokensPanel({
  projectId,
  gameId,
  pipeline,
  busy,
  refreshAfter
}: {
  projectId: string
  gameId: string
  pipeline: AssetPipelineProject
  busy: boolean
  refreshAfter: (m: () => Promise<any>) => Promise<any>
}) {
  const game = pipeline.games.find((g) => g.id === gameId)
  const label = revealTokenLabel(game)
  const tokens = ((pipeline.revealTokens || []) as RevealToken[])
    .filter((t) => t.gameId === gameId)
    .slice()
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
  const [formMode, setFormMode] = useState<FormMode>('idle')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [key, setKey] = useState('')
  const [text, setText] = useState('')
  const [order, setOrder] = useState('0')
  const [chapter, setChapter] = useState('')
  const [canonStatus, setCanonStatus] = useState<CanonStatus>('draft')
  const [unlockedBy, setUnlockedBy] = useState<Condition | undefined>(undefined)
  const selected = formMode === 'edit' ? tokens.find((t) => t.id === selectedId) || null : null

  function load(token: RevealToken) {
    setFormMode('edit')
    setSelectedId(token.id)
    setTitle(token.title)
    setKey(token.key || '')
    setText(token.text)
    setOrder(String(token.order))
    setChapter(token.chapter || '')
    setCanonStatus(token.canonStatus === 'approved' ? 'approved' : 'draft')
    setUnlockedBy(token.unlockedBy)
  }

  function hide() {
    setFormMode('idle')
    setSelectedId(null)
    setTitle('')
    setKey('')
    setText('')
    setOrder(String(tokens.length))
    setChapter('')
    setCanonStatus('draft')
    setUnlockedBy(undefined)
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '1.5rem' }}>
      <div className="panel-section">
        <h3>{label}s</h3>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {tokens.map((t) => (
            <li
              key={t.id}
              style={{
                padding: '0.4rem',
                cursor: 'pointer',
                background: t.id === selectedId ? 'var(--bg-secondary)' : 'transparent',
                display: 'flex',
                justifyContent: 'space-between'
              }}
              onClick={() => (t.id === selectedId && formMode === 'edit' ? hide() : load(t))}
            >
              <span>
                {t.title}{' '}
                <span style={{ color: 'var(--muted)' }}>
                  {t.key ? `@${t.key}` : ''} {t.canonStatus || 'draft'}
                </span>
              </span>
              <button
                type="button"
                className="ghost"
                disabled={busy}
                style={{ color: 'var(--error)' }}
                onClick={(e) => {
                  e.stopPropagation()
                  void refreshAfter(async () => {
                    const updated = await window.indieForge.revealTokens.remove(projectId, gameId, t.id)
                    if (t.id === selectedId) hide()
                    return updated
                  })
                }}
              >
                Remove
              </button>
            </li>
          ))}
          {tokens.length === 0 && <li style={{ color: 'var(--muted)' }}>No {label.toLowerCase()}s</li>}
        </ul>
        <button
          type="button"
          className="ghost"
          disabled={busy}
          onClick={() => {
            hide()
            setFormMode('new')
          }}
        >
          + New {label.toLowerCase()}
        </button>
      </div>
      {formMode !== 'idle' && (
        <form
          className="panel-section"
          style={{ display: 'grid', gap: '0.5rem', maxWidth: '36rem' }}
          onSubmit={(e) => {
            e.preventDefault()
            const body = {
              title: title.trim(),
              key: key.trim() || undefined,
              text,
              order: Number(order) || 0,
              chapter: chapter.trim() || null,
              canonStatus,
              unlockedBy: unlockedBy || null
            }
            void refreshAfter(async () => {
              if (selected) return window.indieForge.revealTokens.update(projectId, gameId, selected.id, body)
              const known = new Set(tokens.map((t) => t.id))
              const updated = await window.indieForge.revealTokens.create(projectId, gameId, body)
              const created = createdRecord<RevealToken>(updated, 'revealTokens', gameId, known)
              if (created) load(created)
              return updated
            })
          }}
        >
          <h3>
            {selected ? 'Edit' : 'New'} {label.toLowerCase()}
          </h3>
          <label>
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} required />
          </label>
          <label>
            Key
            <input value={key} onChange={(e) => setKey(e.target.value)} disabled={busy} required={!selected} />
          </label>
          <label>
            Text
            <textarea value={text} onChange={(e) => setText(e.target.value)} disabled={busy} rows={4} />
          </label>
          <label>
            Order
            <input value={order} onChange={(e) => setOrder(e.target.value)} disabled={busy} />
          </label>
          <label>
            Chapter
            <input value={chapter} onChange={(e) => setChapter(e.target.value)} disabled={busy} />
          </label>
          <CanonSelect value={canonStatus} onChange={setCanonStatus} disabled={busy} />
          <div>
            <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>Unlocked by</div>
            <ConditionBuilder
              pipeline={pipeline}
              gameId={gameId}
              value={unlockedBy}
              onChange={setUnlockedBy}
              disabled={busy}
            />
          </div>
          {selected?.flagId && (
            <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Auto flag: {selected.flagId}</p>
          )}
          <button type="submit" disabled={busy}>
            Save
          </button>
        </form>
      )}
    </div>
  )
}


export function ShardsPanel({
  projectId,
  gameId,
  pipeline,
  busy,
  refreshAfter
}: {
  projectId: string
  gameId: string
  pipeline: AssetPipelineProject
  busy: boolean
  refreshAfter: (m: () => Promise<any>) => Promise<any>
}) {
  const shards = ((pipeline.shards || []) as GameShard[])
    .filter((s) => s.gameId === gameId)
    .slice()
    .sort((a, b) => a.padIndex - b.padIndex || a.name.localeCompare(b.name))
  const sets = ((pipeline.shardSets || []) as ShardSet[])
    .filter((s) => s.gameId === gameId)
    .slice()
    .sort((a, b) => (a.key || a.id).localeCompare(b.key || b.id))
  const scenes = (pipeline.scenes || []).filter((s) => s.gameId === gameId)
  const [formMode, setFormMode] = useState<FormMode>('idle')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const [color, setColor] = useState('#2EC4B6')
  const [padIndex, setPadIndex] = useState('1')
  const [symbolAssetId, setSymbolAssetId] = useState('')
  const [toneAudioId, setToneAudioId] = useState('')
  const [setMode, setSetMode] = useState<FormMode>('idle')
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null)
  const [setDisplayName, setSetDisplayName] = useState('')
  const [setSlug, setSetSlug] = useState('')
  const [sequenceLength, setSequenceLength] = useState('4')
  const [setShardIds, setSetShardIds] = useState<string[]>([])
  const [sequence, setSequence] = useState('')
  const [major, setMajor] = useState(false)
  const [lockInSceneId, setLockInSceneId] = useState('')
  const [onLockIn, setOnLockIn] = useState<Effect[]>([])
  const selected = formMode === 'edit' ? shards.find((s) => s.id === selectedId) || null : null
  const selectedSet = setMode === 'edit' ? sets.find((s) => s.id === selectedSetId) || null : null

  function loadShard(shard: GameShard) {
    setFormMode('edit')
    setSelectedId(shard.id)
    setName(shard.name)
    setKey(shard.key || '')
    setColor(shard.color)
    setPadIndex(String(shard.padIndex))
    setSymbolAssetId(shard.symbolAssetId || '')
    setToneAudioId(shard.toneAudioId || '')
  }

  function hideShard() {
    setFormMode('idle')
    setSelectedId(null)
    setName('')
    setKey('')
    setColor('#2EC4B6')
    setPadIndex(String((shards[shards.length - 1]?.padIndex || 0) + 1))
    setSymbolAssetId('')
    setToneAudioId('')
  }

  function loadSet(set: ShardSet) {
    setSetMode('edit')
    setSelectedSetId(set.id)
    setSetDisplayName(set.name || '')
    setSetSlug(set.key || '')
    setSequenceLength(String(set.sequenceLength))
    setSetShardIds([...set.shardIds])
    setSequence((set.sequence || []).join(', '))
    setMajor(set.major)
    setLockInSceneId(set.lockInSceneId || '')
    setOnLockIn(set.onLockIn || [])
  }

  function hideSet() {
    setSetMode('idle')
    setSelectedSetId(null)
    setSetDisplayName('')
    setSetSlug('')
    setSequenceLength('4')
    setSetShardIds([])
    setSequence('')
    setMajor(false)
    setLockInSceneId('')
    setOnLockIn([])
  }

  function toggleSetShard(id: string) {
    setSetShardIds((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]))
  }

  return (
    <div style={{ display: 'grid', gap: '2rem' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '1.5rem' }}>
        <div className="panel-section">
          <h3>Shards</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {shards.map((s) => (
              <li
                key={s.id}
                style={{
                  padding: '0.4rem',
                  cursor: 'pointer',
                  background: s.id === selectedId ? 'var(--bg-secondary)' : 'transparent',
                  display: 'flex',
                  justifyContent: 'space-between'
                }}
                onClick={() => (s.id === selectedId && formMode === 'edit' ? hideShard() : loadShard(s))}
              >
                <span>
                  {s.name}{' '}
                  <span style={{ color: 'var(--muted)' }}>
                    {s.key ? `@${s.key}` : ''} pad {s.padIndex}
                  </span>
                </span>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy}
                  style={{ color: 'var(--error)' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    void refreshAfter(async () => {
                      const updated = await window.indieForge.shards.remove(projectId, gameId, s.id)
                      if (s.id === selectedId) hideShard()
                      return updated
                    })
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
            {shards.length === 0 && <li style={{ color: 'var(--muted)' }}>No shards</li>}
          </ul>
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={() => {
              hideShard()
              setFormMode('new')
            }}
          >
            + New shard
          </button>
        </div>
        {formMode !== 'idle' && (
          <form
            className="panel-section"
            style={{ display: 'grid', gap: '0.5rem', maxWidth: '36rem' }}
            onSubmit={(e) => {
              e.preventDefault()
              const body = {
                name: name.trim(),
                key: key.trim() || undefined,
                color: color.trim(),
                padIndex: Number(padIndex),
                symbolAssetId: symbolAssetId.trim() || null,
                toneAudioId: toneAudioId.trim() || null
              }
              void refreshAfter(async () => {
                if (selected) return window.indieForge.shards.update(projectId, gameId, selected.id, body)
                const known = new Set(shards.map((s) => s.id))
                const updated = await window.indieForge.shards.create(projectId, gameId, body)
                const created = createdRecord<GameShard>(updated, 'shards', gameId, known)
                if (created) loadShard(created)
                return updated
              })
            }}
          >
            <h3>{selected ? 'Edit' : 'New'} shard</h3>
            <label>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} disabled={busy} required />
            </label>
            <label>
              Key
              <input value={key} onChange={(e) => setKey(e.target.value)} disabled={busy} required={!selected} />
            </label>
            <label>
              Color
              <input value={color} onChange={(e) => setColor(e.target.value)} disabled={busy} required />
            </label>
            <label>
              Pad index
              <input value={padIndex} onChange={(e) => setPadIndex(e.target.value)} disabled={busy} required />
            </label>
            <label>
              Symbol asset (id or @key)
              <input value={symbolAssetId} onChange={(e) => setSymbolAssetId(e.target.value)} disabled={busy} />
            </label>
            <label>
              Tone audio (id or @key, sfx)
              <input value={toneAudioId} onChange={(e) => setToneAudioId(e.target.value)} disabled={busy} />
            </label>
            {selected && (
              <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
                Auto flags: collected {selected.collectedFlagId}, locked {selected.lockedFlagId}
              </p>
            )}
            <button type="submit" disabled={busy}>
              Save
            </button>
          </form>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '1.5rem' }}>
        <div className="panel-section">
          <h3>Shard sets</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {sets.map((s) => (
              <li
                key={s.id}
                style={{
                  padding: '0.4rem',
                  cursor: 'pointer',
                  background: s.id === selectedSetId ? 'var(--bg-secondary)' : 'transparent',
                  display: 'flex',
                  justifyContent: 'space-between'
                }}
                onClick={() => (s.id === selectedSetId && setMode === 'edit' ? hideSet() : loadSet(s))}
              >
                <span>
                  {s.name || s.key || s.id}{' '}
                  <span style={{ color: 'var(--muted)' }}>
                    {s.key ? `@${s.key}` : ''} len {s.sequenceLength}
                    {s.major ? ' major' : ''}
                  </span>
                </span>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy}
                  style={{ color: 'var(--error)' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    void refreshAfter(async () => {
                      const updated = await window.indieForge.shardSets.remove(projectId, gameId, s.id)
                      if (s.id === selectedSetId) hideSet()
                      return updated
                    })
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
            {sets.length === 0 && <li style={{ color: 'var(--muted)' }}>No shard sets</li>}
          </ul>
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={() => {
              hideSet()
              setSetMode('new')
            }}
          >
            + New shard set
          </button>
        </div>
        {setMode !== 'idle' && (
          <form
            className="panel-section"
            style={{ display: 'grid', gap: '0.5rem', maxWidth: '36rem' }}
            onSubmit={(e) => {
              e.preventDefault()
              const seq = sequence
                .split(',')
                .map((n) => Number(n.trim()))
                .filter((n) => Number.isInteger(n) && n >= 1)
              const body = {
                name: setDisplayName.trim() || null,
                key: setSlug.trim() || undefined,
                sequenceLength: Number(sequenceLength),
                shardIds: setShardIds,
                sequence: seq.length ? seq : null,
                major,
                lockInSceneId: lockInSceneId.trim() || null,
                onLockIn: onLockIn.length ? onLockIn : null
              }
              void refreshAfter(async () => {
                if (selectedSet) return window.indieForge.shardSets.update(projectId, gameId, selectedSet.id, body)
                const known = new Set(sets.map((s) => s.id))
                const updated = await window.indieForge.shardSets.create(projectId, gameId, body)
                const created = createdRecord<ShardSet>(updated, 'shardSets', gameId, known)
                if (created) loadSet(created)
                return updated
              })
            }}
          >
            <h3>{selectedSet ? 'Edit' : 'New'} shard set</h3>
            <label>
              Name
              <input value={setDisplayName} onChange={(e) => setSetDisplayName(e.target.value)} disabled={busy} />
            </label>
            <label>
              Key
              <input value={setSlug} onChange={(e) => setSetSlug(e.target.value)} disabled={busy} required={!selectedSet} />
            </label>
            <label>
              Sequence length
              <input value={sequenceLength} onChange={(e) => setSequenceLength(e.target.value)} disabled={busy} required />
            </label>
            <fieldset style={{ border: '1px solid var(--border)', padding: '0.5rem' }}>
              <legend>Shards (one set only)</legend>
              {shards.map((s) => (
                <label key={s.id} style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={setShardIds.includes(s.id)}
                    disabled={busy}
                    onChange={() => toggleSetShard(s.id)}
                  />
                  {s.name}
                  {s.key ? ` @${s.key}` : ''}
                </label>
              ))}
              {shards.length === 0 && <p style={{ color: 'var(--muted)' }}>Create shards first</p>}
            </fieldset>
            <label>
              Sequence (optional 1-based pads, comma-separated)
              <input value={sequence} onChange={(e) => setSequence(e.target.value)} disabled={busy} />
            </label>
            <label style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <input type="checkbox" checked={major} disabled={busy} onChange={(e) => setMajor(e.target.checked)} />
              Major set
            </label>
            <label>
              Lock-in scene
              <select value={lockInSceneId} onChange={(e) => setLockInSceneId(e.target.value)} disabled={busy}>
                <option value="">None</option>
                {scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>On lock-in</div>
              <EffectList
                pipeline={pipeline}
                gameId={gameId}
                value={onLockIn}
                onChange={setOnLockIn}
                disabled={busy}
              />
            </div>
            <button type="submit" disabled={busy}>
              Save
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
