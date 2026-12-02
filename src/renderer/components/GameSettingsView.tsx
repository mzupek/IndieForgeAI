/**
 * Per-game pose slots and asset categories (1b).
 * Refreshes the project store after every create/update/remove.
 */

import { useEffect, useState, type CSSProperties } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useProjectStore } from '../state/indieForgeStore'
import { CORE_POSE_SLOTS } from '@shared/gameSettings/poseSlots'
import { CORE_ASSET_CATEGORIES } from '@shared/gameSettings/assetCategories'
import {
  assertWinConditionKey,
  normalizeAttackKind,
  normalizeCounterKind
} from '@shared/gameSettings/encounterSettings'
import { formatParamSpec, MODULE_PARAM_TYPES, normalizeParamSpec } from '@shared/gameSettings/paramSpecs'
import {
  defaultPlayerLife,
  heartRowPreview,
  normalizePlayerLife,
  type HeartFill
} from '@shared/gameSettings/playerLife'
import type { HeartsDisplay, PlayerLifeSettings } from '@shared/types/assetPipeline'
import { attemptSync, plainErrorMessage } from '@shared/studio/formErrors'
import type { GameAssetCategoryDef, GameEncounterModule, GamePoseSlotDef } from '@shared/types/assetPipeline'

export function GameSettingsView() {
  const { projectId, gameId } = useOutletContext<{ projectId: string; gameId: string }>()
  const { activeProject, setActiveProject } = useProjectStore()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [slotKey, setSlotKey] = useState('')
  const [slotLabel, setSlotLabel] = useState('')
  const [slotRequired, setSlotRequired] = useState(false)

  const [catKey, setCatKey] = useState('')
  const [catLabel, setCatLabel] = useState('')
  const [catBase, setCatBase] = useState('')

  const [typeId, setTypeId] = useState('')
  const [modId, setModId] = useState('')
  const [modLabel, setModLabel] = useState('')
  const [modTypeIds, setModTypeIds] = useState('battle')
  const [modStarKinds, setModStarKinds] = useState('')
  const [modWinConditions, setModWinConditions] = useState('')
  const [winDraft, setWinDraft] = useState<Record<string, string>>({})

  if (!activeProject || !gameId) {
    return <p style={{ color: 'var(--muted)' }}>Loading...</p>
  }

  const game = activeProject.assetPipeline?.games.find((g) => g.id === gameId)
  if (!game) {
    return <p style={{ color: 'var(--error)' }}>Game not found</p>
  }

  const gameSlots: GamePoseSlotDef[] = game.settings?.poseSlots || []
  const gameCats: GameAssetCategoryDef[] = game.settings?.assetCategories || []
  const encounterTypes: string[] = game.settings?.encounterTypes || []
  const modules: GameEncounterModule[] = game.settings?.modules || []

  async function refreshAfter(mutator: () => Promise<typeof activeProject>) {
    setBusy(true)
    setError(null)
    try {
      const updated = await mutator()
      if (updated) setActiveProject(updated)
      return updated ?? null
    } catch (err) {
      setError(plainErrorMessage(err))
      return null
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Game Settings</h2>
          <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
            {game.name} • player life, pose slots, asset categories, encounter types, modules
          </p>
        </div>
      </div>

      {error && (
        <div
          style={{
            margin: '0 0 1rem 0',
            padding: '0.75rem',
            background: 'var(--error-bg, #3a1a1a)',
            border: '1px solid var(--error)',
            borderRadius: '4px',
            color: 'var(--error)'
          }}
        >
          {error}
        </div>
      )}

      <PlayerLifePanel
        projectId={projectId}
        gameId={gameId}
        life={game.settings?.playerLife}
        busy={busy}
        refreshAfter={refreshAfter}
      />

      <div className="panel-section" style={{ marginBottom: '2rem' }}>
        <h3>Pose slots</h3>
        <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          Built-ins stay required unless a character turns off core poses. Game slots apply to every
          character in this game. Character-only slots are edited on the character.
        </p>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem', marginTop: '0.75rem' }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--muted)' }}>
              <th style={{ padding: '0.35rem 0' }}>Key</th>
              <th>Label</th>
              <th>Layer</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {CORE_POSE_SLOTS.map((slot) => (
              <tr key={slot.key}>
                <td style={{ padding: '0.35rem 0' }}><code>{slot.key}</code></td>
                <td>{slot.label}</td>
                <td>built-in</td>
                <td></td>
              </tr>
            ))}
            {gameSlots.map((slot) => (
              <tr key={slot.key}>
                <td style={{ padding: '0.35rem 0' }}><code>{slot.key}</code></td>
                <td>
                  {slot.label}
                  {slot.required ? ' (required)' : ''}
                </td>
                <td>game</td>
                <td>
                  <button
                    type="button"
                    className="ghost"
                    disabled={busy}
                    style={{ color: 'var(--error)' }}
                    onClick={() =>
                      refreshAfter(() => window.indieForge.gameSettings.removePoseSlot(projectId, gameId, slot.key))
                    }
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form
          style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem', alignItems: 'center' }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!slotKey.trim() || !slotLabel.trim()) return
            void refreshAfter(async () => {
              const updated = await window.indieForge.gameSettings.addPoseSlot(projectId, gameId, {
                key: slotKey.trim(),
                label: slotLabel.trim(),
                required: slotRequired
              })
              setSlotKey('')
              setSlotLabel('')
              setSlotRequired(false)
              return updated
            })
          }}
        >
          <input
            placeholder="key (e.g. portrait)"
            value={slotKey}
            onChange={(e) => setSlotKey(e.target.value)}
            disabled={busy}
          />
          <input
            placeholder="Label"
            value={slotLabel}
            onChange={(e) => setSlotLabel(e.target.value)}
            disabled={busy}
          />
          <label style={{ fontSize: '0.85rem', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={slotRequired}
              onChange={(e) => setSlotRequired(e.target.checked)}
              disabled={busy}
            />
            Required
          </label>
          <button type="submit" disabled={busy || !slotKey.trim() || !slotLabel.trim()}>
            Add slot
          </button>
        </form>
      </div>

      <div className="panel-section">
        <h3>Asset categories</h3>
        <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          Library pickers and filters use built-ins plus this game&apos;s list. <code>background</code> is a
          built-in (full-frame; no transparency check). Custom categories may set base <code>background</code>.
        </p>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem', marginTop: '0.75rem' }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--muted)' }}>
              <th style={{ padding: '0.35rem 0' }}>Key</th>
              <th>Label</th>
              <th>Layer</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {CORE_ASSET_CATEGORIES.map((cat) => (
              <tr key={cat.key}>
                <td style={{ padding: '0.35rem 0' }}><code>{cat.key}</code></td>
                <td>{cat.label}</td>
                <td>built-in</td>
                <td></td>
              </tr>
            ))}
            {gameCats.map((cat) => (
              <tr key={cat.key}>
                <td style={{ padding: '0.35rem 0' }}><code>{cat.key}</code></td>
                <td>
                  {cat.label}
                  {cat.base ? ` (base: ${cat.base})` : ''}
                </td>
                <td>game</td>
                <td>
                  <button
                    type="button"
                    className="ghost"
                    disabled={busy}
                    style={{ color: 'var(--error)' }}
                    onClick={() =>
                      refreshAfter(() =>
                        window.indieForge.gameSettings.removeAssetCategory(projectId, gameId, cat.key)
                      )
                    }
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form
          style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem', alignItems: 'center' }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!catKey.trim() || !catLabel.trim()) return
            void refreshAfter(async () => {
              const updated = await window.indieForge.gameSettings.addAssetCategory(projectId, gameId, {
                key: catKey.trim(),
                label: catLabel.trim(),
                base: catBase.trim() || undefined
              })
              setCatKey('')
              setCatLabel('')
              setCatBase('')
              return updated
            })
          }}
        >
          <input
            placeholder="key (e.g. map)"
            value={catKey}
            onChange={(e) => setCatKey(e.target.value)}
            disabled={busy}
          />
          <input
            placeholder="Label"
            value={catLabel}
            onChange={(e) => setCatLabel(e.target.value)}
            disabled={busy}
          />
          <input
            placeholder="base (optional)"
            value={catBase}
            onChange={(e) => setCatBase(e.target.value)}
            disabled={busy}
          />
          <button type="submit" disabled={busy || !catKey.trim() || !catLabel.trim()}>
            Add category
          </button>
        </form>
      </div>

      <div className="panel-section" style={{ marginTop: '2rem' }}>
        <h3>Encounter types</h3>
        <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          Used by Encounter.typeId. Defaults are battle, puzzle, minigame, story. Removal is refused while an
          encounter uses the value.
        </p>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {encounterTypes.map((t) => (
            <li key={t} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0' }}>
              <code>{t}</code>
              <button
                type="button"
                className="ghost"
                disabled={busy}
                style={{ color: 'var(--error)' }}
                onClick={() =>
                  refreshAfter(() => window.indieForge.gameSettings.removeEncounterType(projectId, gameId, t))
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!typeId.trim()) return
            void refreshAfter(async () => {
              const updated = await window.indieForge.gameSettings.addEncounterType(projectId, gameId, typeId.trim())
              setTypeId('')
              return updated
            })
          }}
        >
          <input placeholder="type slug" value={typeId} onChange={(e) => setTypeId(e.target.value)} disabled={busy} />
          <button type="submit" disabled={busy || !typeId.trim()}>
            Add type
          </button>
        </form>
      </div>

      <div className="panel-section" style={{ marginTop: '2rem' }}>
        <h3>Encounter modules</h3>
        <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          Each module lists the types it supports, optional star kinds, win conditions, attack kinds, counter kinds,
          and tuning param specs. Removal of a module, win condition, kind, or in-use param spec is refused while an
          encounter, enemy, or attack row uses it.
        </p>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--muted)' }}>
              <th style={{ padding: '0.35rem 0' }}>Id</th>
              <th>Label</th>
              <th>Types</th>
              <th>Star kinds</th>
              <th>Win conditions</th>
              <th>Attack kinds</th>
              <th>Counter kinds</th>
              <th>Tuning params</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => (
              <tr key={m.id} style={{ verticalAlign: 'top' }}>
                <td style={{ padding: '0.35rem 0' }}>
                  <code>{m.id}</code>
                </td>
                <td>{m.label}</td>
                <td>{m.typeIds.join(', ')}</td>
                <td>{(m.starKinds || []).join(', ') || '(any)'}</td>
                <td style={{ minWidth: '16rem' }}>
                  <ModuleWinConditions
                    module={m}
                    draft={winDraft[m.id] || ''}
                    busy={busy}
                    onDraftChange={(value) => setWinDraft((cur) => ({ ...cur, [m.id]: value }))}
                    onSave={(winConditions) =>
                      refreshAfter(() =>
                        window.indieForge.gameSettings.updateModule(projectId, gameId, m.id, { winConditions })
                      )
                    }
                  />
                </td>
                <td style={{ minWidth: '16rem' }}>
                  <ModuleAttackKinds module={m} busy={busy} projectId={projectId} gameId={gameId} onChange={refreshAfter} />
                </td>
                <td style={{ minWidth: '12rem' }}>
                  <ModuleCounterKinds module={m} busy={busy} projectId={projectId} gameId={gameId} onChange={refreshAfter} />
                </td>
                <td style={{ minWidth: '18rem' }}>
                  <ModuleParamSpecs module={m} busy={busy} projectId={projectId} gameId={gameId} onChange={refreshAfter} />
                </td>
                <td>
                  <button
                    type="button"
                    className="ghost"
                    disabled={busy}
                    style={{ color: 'var(--error)' }}
                    onClick={() =>
                      refreshAfter(() => window.indieForge.gameSettings.removeModule(projectId, gameId, m.id))
                    }
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form
          style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem', alignItems: 'center' }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!modId.trim() || !modLabel.trim()) return
            const typeIds = modTypeIds
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
            const starKinds = modStarKinds
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
            const winConditions = modWinConditions
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
            void refreshAfter(async () => {
              const updated = await window.indieForge.gameSettings.addModule(projectId, gameId, {
                id: modId.trim(),
                label: modLabel.trim(),
                typeIds,
                starKinds: starKinds.length ? starKinds : undefined,
                winConditions: winConditions.length ? winConditions : undefined
              })
              setModId('')
              setModLabel('')
              setModStarKinds('')
              setModWinConditions('')
              return updated
            })
          }}
        >
          <input placeholder="id" value={modId} onChange={(e) => setModId(e.target.value)} disabled={busy} />
          <input placeholder="Label" value={modLabel} onChange={(e) => setModLabel(e.target.value)} disabled={busy} />
          <input
            placeholder="type ids (comma)"
            value={modTypeIds}
            onChange={(e) => setModTypeIds(e.target.value)}
            disabled={busy}
          />
          <input
            placeholder="star kinds (optional)"
            value={modStarKinds}
            onChange={(e) => setModStarKinds(e.target.value)}
            disabled={busy}
          />
          <input
            placeholder="win conditions (optional)"
            value={modWinConditions}
            onChange={(e) => setModWinConditions(e.target.value)}
            disabled={busy}
          />
          <button type="submit" disabled={busy || !modId.trim() || !modLabel.trim()}>
            Add module
          </button>
        </form>
      </div>
    </div>
  )
}

function splitKinds(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function ModuleWinConditions({
  module,
  draft,
  busy,
  onDraftChange,
  onSave
}: {
  module: GameEncounterModule
  draft: string
  busy: boolean
  onDraftChange: (value: string) => void
  onSave: (winConditions: string[]) => Promise<unknown>
}) {
  const [error, setError] = useState<string | null>(null)
  const kinds = module.winConditions || []
  return (
    <div style={{ display: 'grid', gap: '0.35rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
        {kinds.length === 0 && <span style={{ color: 'var(--muted)' }}>(none)</span>}
        {kinds.map((kind) => (
          <span
            key={kind}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.1rem 0.4rem',
              border: '1px solid var(--border)',
              borderRadius: 4,
              fontSize: '0.8rem'
            }}
          >
            {kind}
            <button
              type="button"
              className="ghost"
              disabled={busy}
              style={{ color: 'var(--error)', padding: 0 }}
              onClick={() => {
                setError(null)
                void onSave(kinds.filter((k) => k !== kind))
              }}
              aria-label={`Remove ${kind}`}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <form
        style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}
        onSubmit={(e) => {
          e.preventDefault()
          const added = splitKinds(draft)
          if (!added.length) return
          setError(null)
          for (const kind of added) {
            const preview = attemptSync(() => assertWinConditionKey(kind))
            if (!preview.ok) {
              setError(preview.message)
              return
            }
          }
          const seen = new Set(kinds.map((k) => k.toLowerCase()))
          const next = [...kinds]
          for (const kind of added) {
            if (seen.has(kind.toLowerCase())) continue
            seen.add(kind.toLowerCase())
            next.push(kind)
          }
          void Promise.resolve(onSave(next)).then((updated) => {
            if (updated) onDraftChange('')
          })
        }}
      >
        <input
          placeholder="add kinds (comma)"
          value={draft}
          onChange={(e) => {
            onDraftChange(e.target.value)
            if (error) setError(null)
          }}
          disabled={busy}
        />
        <button type="submit" className="ghost" disabled={busy || !draft.trim()}>
          Add
        </button>
      </form>
      {error && (
        <p style={{ color: 'var(--error)', fontSize: '0.8rem', margin: 0, whiteSpace: 'pre-wrap' }}>{error}</p>
      )}
    </div>
  )
}

function ModuleAttackKinds({
  module,
  busy,
  projectId,
  gameId,
  onChange
}: {
  module: GameEncounterModule
  busy: boolean
  projectId: string
  gameId: string
  onChange: (mutator: () => Promise<unknown>) => Promise<unknown>
}) {
  const [key, setKey] = useState('')
  const [label, setLabel] = useState('')
  const [paramKey, setParamKey] = useState('')
  const [paramMin, setParamMin] = useState('')
  const [paramMax, setParamMax] = useState('')
  const [error, setError] = useState<string | null>(null)
  const kinds = module.attackKinds || []
  return (
    <div style={{ display: 'grid', gap: '0.35rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
        {kinds.length === 0 && <span style={{ color: 'var(--muted)' }}>(none)</span>}
        {kinds.map((kind) => (
          <span
            key={kind.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.1rem 0.4rem',
              border: '1px solid var(--border)',
              borderRadius: 4,
              fontSize: '0.8rem'
            }}
          >
            {kind.label} <code>{kind.key}</code>
            {(kind.params || []).map((p) => (
              <span key={p.key} style={{ color: 'var(--muted)' }}>
                {p.key}
                {p.min !== undefined || p.max !== undefined ? `(${p.min ?? ''}–${p.max ?? ''})` : ''}
              </span>
            ))}
            <button
              type="button"
              className="ghost"
              disabled={busy}
              style={{ color: 'var(--error)', padding: 0 }}
              onClick={() => {
                setError(null)
                void onChange(() =>
                  window.indieForge.gameSettings.removeAttackKind(projectId, gameId, module.id, kind.key)
                )
              }}
              aria-label={`Remove ${kind.key}`}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <form
        style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!key.trim()) return
          const params =
            paramKey.trim()
              ? [
                  {
                    key: paramKey.trim(),
                    type: 'number' as const,
                    min: paramMin.trim() ? Number(paramMin) : undefined,
                    max: paramMax.trim() ? Number(paramMax) : undefined
                  }
                ]
              : undefined
          const input = {
            key: key.trim(),
            label: label.trim() || key.trim(),
            params
          }
          const preview = attemptSync(() => normalizeAttackKind(input, module.id))
          if (!preview.ok) {
            setError(preview.message)
            return
          }
          setError(null)
          void Promise.resolve(
            onChange(() => window.indieForge.gameSettings.addAttackKind(projectId, gameId, module.id, input))
          ).then((updated) => {
            if (!updated) return
            setKey('')
            setLabel('')
            setParamKey('')
            setParamMin('')
            setParamMax('')
          })
        }}
      >
        <input
          placeholder="key"
          value={key}
          onChange={(e) => {
            setKey(e.target.value)
            if (error) setError(null)
          }}
          disabled={busy}
        />
        <input placeholder="label" value={label} onChange={(e) => setLabel(e.target.value)} disabled={busy} />
        <input placeholder="param key" value={paramKey} onChange={(e) => setParamKey(e.target.value)} disabled={busy} />
        <input
          placeholder="min"
          value={paramMin}
          onChange={(e) => setParamMin(e.target.value)}
          disabled={busy}
          style={{ width: '3.5rem' }}
        />
        <input
          placeholder="max"
          value={paramMax}
          onChange={(e) => setParamMax(e.target.value)}
          disabled={busy}
          style={{ width: '3.5rem' }}
        />
        <button type="submit" className="ghost" disabled={busy || !key.trim()}>
          Add
        </button>
      </form>
      {error && (
        <p style={{ color: 'var(--error)', fontSize: '0.8rem', margin: 0, whiteSpace: 'pre-wrap' }}>{error}</p>
      )}
    </div>
  )
}

function ModuleCounterKinds({
  module,
  busy,
  projectId,
  gameId,
  onChange
}: {
  module: GameEncounterModule
  busy: boolean
  projectId: string
  gameId: string
  onChange: (mutator: () => Promise<unknown>) => Promise<unknown>
}) {
  const [key, setKey] = useState('')
  const [label, setLabel] = useState('')
  const [error, setError] = useState<string | null>(null)
  const kinds = module.counterKinds || []
  return (
    <div style={{ display: 'grid', gap: '0.35rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
        {kinds.length === 0 && <span style={{ color: 'var(--muted)' }}>(none)</span>}
        {kinds.map((kind) => (
          <span
            key={kind.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.1rem 0.4rem',
              border: '1px solid var(--border)',
              borderRadius: 4,
              fontSize: '0.8rem'
            }}
          >
            {kind.label} <code>{kind.key}</code>
            <button
              type="button"
              className="ghost"
              disabled={busy}
              style={{ color: 'var(--error)', padding: 0 }}
              onClick={() => {
                setError(null)
                void onChange(() =>
                  window.indieForge.gameSettings.removeCounterKind(projectId, gameId, module.id, kind.key)
                )
              }}
              aria-label={`Remove ${kind.key}`}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <form
        style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!key.trim()) return
          const input = { key: key.trim(), label: label.trim() || key.trim() }
          const preview = attemptSync(() => normalizeCounterKind(input, module.id))
          if (!preview.ok) {
            setError(preview.message)
            return
          }
          setError(null)
          void Promise.resolve(
            onChange(() => window.indieForge.gameSettings.addCounterKind(projectId, gameId, module.id, input))
          ).then((updated) => {
            if (!updated) return
            setKey('')
            setLabel('')
          })
        }}
      >
        <input
          placeholder="key"
          value={key}
          onChange={(e) => {
            setKey(e.target.value)
            if (error) setError(null)
          }}
          disabled={busy}
        />
        <input placeholder="label" value={label} onChange={(e) => setLabel(e.target.value)} disabled={busy} />
        <button type="submit" className="ghost" disabled={busy || !key.trim()}>
          Add
        </button>
      </form>
      {error && (
        <p style={{ color: 'var(--error)', fontSize: '0.8rem', margin: 0, whiteSpace: 'pre-wrap' }}>{error}</p>
      )}
    </div>
  )
}

function ModuleParamSpecs({
  module,
  busy,
  projectId,
  gameId,
  onChange
}: {
  module: GameEncounterModule
  busy: boolean
  projectId: string
  gameId: string
  onChange: (mutator: () => Promise<unknown>) => Promise<unknown>
}) {
  const [key, setKey] = useState('')
  const [type, setType] = useState<(typeof MODULE_PARAM_TYPES)[number]>('int')
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const [enumOptions, setEnumOptions] = useState('')
  const [defaultValue, setDefaultValue] = useState('')
  const [required, setRequired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const specs = module.paramSpecs || []

  function reset() {
    setKey('')
    setType('int')
    setMin('')
    setMax('')
    setEnumOptions('')
    setDefaultValue('')
    setRequired(false)
  }

  return (
    <div style={{ display: 'grid', gap: '0.35rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
        {specs.length === 0 && <span style={{ color: 'var(--muted)' }}>(none)</span>}
        {specs.map((spec) => (
          <span
            key={spec.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.1rem 0.4rem',
              border: '1px solid var(--border)',
              borderRadius: 4,
              fontSize: '0.8rem'
            }}
          >
            {formatParamSpec(spec)}
            <button
              type="button"
              className="ghost"
              disabled={busy}
              style={{ color: 'var(--error)', padding: 0 }}
              onClick={() => {
                setError(null)
                void onChange(() =>
                  window.indieForge.gameSettings.removeParamSpec(projectId, gameId, module.id, spec.key)
                )
              }}
              aria-label={`Remove ${spec.key}`}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <form
        style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!key.trim()) return
          const input = {
            key: key.trim(),
            type,
            min: min.trim() ? Number(min) : undefined,
            max: max.trim() ? Number(max) : undefined,
            options: type === 'enum' ? enumOptions.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
            default: defaultValue === '' ? undefined : defaultValue,
            required: required || undefined
          }
          const preview = attemptSync(() => normalizeParamSpec(input, module.id))
          if (!preview.ok) {
            setError(preview.message)
            return
          }
          setError(null)
          void Promise.resolve(
            onChange(() => window.indieForge.gameSettings.addParamSpec(projectId, gameId, module.id, input))
          ).then((updated) => {
            if (!updated) return
            reset()
          })
        }}
      >
        <input
          placeholder="key"
          value={key}
          onChange={(e) => {
            setKey(e.target.value)
            if (error) setError(null)
          }}
          disabled={busy}
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as (typeof MODULE_PARAM_TYPES)[number])}
          disabled={busy}
        >
          {MODULE_PARAM_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        {(type === 'int' || type === 'float') && (
          <>
            <input
              placeholder="min"
              value={min}
              onChange={(e) => setMin(e.target.value)}
              disabled={busy}
              style={{ width: '3.5rem' }}
            />
            <input
              placeholder="max"
              value={max}
              onChange={(e) => setMax(e.target.value)}
              disabled={busy}
              style={{ width: '3.5rem' }}
            />
          </>
        )}
        {type === 'enum' && (
          <input
            placeholder="options (comma)"
            value={enumOptions}
            onChange={(e) => setEnumOptions(e.target.value)}
            disabled={busy}
          />
        )}
        <input
          placeholder="default"
          value={defaultValue}
          onChange={(e) => setDefaultValue(e.target.value)}
          disabled={busy}
          style={{ width: '5rem' }}
        />
        <label style={{ display: 'inline-flex', gap: '0.25rem', fontSize: '0.8rem', alignItems: 'center' }}>
          <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} disabled={busy} />
          required
        </label>
        <button type="submit" className="ghost" disabled={busy || !key.trim()}>
          Add
        </button>
      </form>
      {error && (
        <p style={{ color: 'var(--error)', fontSize: '0.8rem', margin: 0, whiteSpace: 'pre-wrap' }}>{error}</p>
      )}
    </div>
  )
}


function heartGlyph(kind: HeartFill): { label: string; style: CSSProperties } {
  if (kind === 'full') {
    return { label: '♥', style: { color: 'var(--error, #c0392b)' } }
  }
  if (kind === 'half') {
    return { label: '♥', style: { color: 'var(--error, #c0392b)', opacity: 0.55, clipPath: 'inset(0 50% 0 0)' } }
  }
  return { label: '♡', style: { color: 'var(--muted)' } }
}

export function HeartRow({
  fills,
  label
}: {
  fills: HeartFill[]
  label?: string
}) {
  return (
    <div
      aria-label={label || `${fills.filter((f) => f !== 'empty').length} hearts`}
      style={{ display: 'flex', gap: '0.15rem', fontSize: '1.35rem', lineHeight: 1, alignItems: 'center' }}
    >
      {fills.map((kind, i) => {
        const g = heartGlyph(kind)
        return (
          <span key={`${kind}-${i}`} title={kind} style={g.style}>
            {g.label}
          </span>
        )
      })}
    </div>
  )
}

function PlayerLifePanel({
  projectId,
  gameId,
  life,
  busy,
  refreshAfter
}: {
  projectId: string
  gameId: string
  life: PlayerLifeSettings | undefined
  busy: boolean
  refreshAfter: (mutator: () => Promise<unknown>) => Promise<unknown>
}) {
  const current = normalizePlayerLife(life)
  const defaults = defaultPlayerLife()
  const [pointsPerHeart, setPointsPerHeart] = useState(String(current?.pointsPerHeart ?? defaults.pointsPerHeart))
  const [startingHearts, setStartingHearts] = useState(String(current?.startingHearts ?? defaults.startingHearts))
  const [maxHearts, setMaxHearts] = useState(current?.maxHearts != null ? String(current.maxHearts) : '')
  const [heartsDisplay, setHeartsDisplay] = useState<HeartsDisplay>(current?.heartsDisplay ?? defaults.heartsDisplay)
  const [refillOnEncounterStart, setRefillOnEncounterStart] = useState(
    current?.refillOnEncounterStart ?? defaults.refillOnEncounterStart
  )

  useEffect(() => {
    const next = normalizePlayerLife(life)
    const fallback = defaultPlayerLife()
    setPointsPerHeart(String(next?.pointsPerHeart ?? fallback.pointsPerHeart))
    setStartingHearts(String(next?.startingHearts ?? fallback.startingHearts))
    setMaxHearts(next?.maxHearts != null ? String(next.maxHearts) : '')
    setHeartsDisplay(next?.heartsDisplay ?? fallback.heartsDisplay)
    setRefillOnEncounterStart(next?.refillOnEncounterStart ?? fallback.refillOnEncounterStart)
  }, [life])

  const start = Math.max(1, Math.floor(Number(startingHearts) || defaults.startingHearts))
  const cap = maxHearts.trim() === '' ? undefined : Math.max(start, Math.floor(Number(maxHearts) || start))
  const preview = heartRowPreview(start, heartsDisplay, cap ?? start)

  return (
    <div className="panel-section" style={{ marginBottom: '2rem' }}>
      <h3>Player Life</h3>
      <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
        Hearts and points used by encounters. Max life is derived from starting hearts plus earned
        containers, not stored as a max-points field. Losing at 0 life is a global runtime rule.
        Still poses only: no currency, XP, loot, prices, energy timers, or pay-to-refill.
      </p>
      <div style={{ margin: '0.75rem 0' }}>
        <HeartRow fills={preview} label={`${start} starting hearts`} />
        <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: '0.25rem' }}>
          Preview: {start} starting heart{start === 1 ? '' : 's'}
          {cap != null ? ` (empty slots show the max of ${cap})` : ''}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(10rem, 1fr))', gap: '0.75rem', maxWidth: '40rem' }}>
        <label>
          Points per heart
          <input
            type="number"
            min={1}
            step={1}
            value={pointsPerHeart}
            disabled={busy}
            onChange={(e) => setPointsPerHeart(e.target.value)}
          />
        </label>
        <label>
          Starting hearts
          <input
            type="number"
            min={1}
            step={1}
            value={startingHearts}
            disabled={busy}
            onChange={(e) => setStartingHearts(e.target.value)}
          />
        </label>
        <label>
          Max hearts (optional)
          <input
            type="number"
            min={1}
            step={1}
            value={maxHearts}
            disabled={busy}
            placeholder="no cap"
            onChange={(e) => setMaxHearts(e.target.value)}
          />
        </label>
        <label>
          Display
          <select
            value={heartsDisplay}
            disabled={busy}
            onChange={(e) => setHeartsDisplay(e.target.value as HeartsDisplay)}
          >
            <option value="half">half</option>
            <option value="whole">whole</option>
          </select>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <input
            type="checkbox"
            checked={refillOnEncounterStart}
            disabled={busy}
            onChange={(e) => setRefillOnEncounterStart(e.target.checked)}
          />
          Refill on encounter start
        </label>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            const patch: Partial<PlayerLifeSettings> = {
              pointsPerHeart: Math.max(1, Math.floor(Number(pointsPerHeart) || defaults.pointsPerHeart)),
              startingHearts: start,
              heartsDisplay,
              refillOnEncounterStart
            }
            if (cap != null) patch.maxHearts = cap
            void refreshAfter(() => window.indieForge.gameSettings.setPlayerLife(projectId, gameId, patch))
          }}
        >
          {current ? 'Save life settings' : 'Enable player life'}
        </button>
        {current && (
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={() => {
              void refreshAfter(() => window.indieForge.gameSettings.clearPlayerLife(projectId, gameId))
            }}
          >
            Clear
          </button>
        )}
      </div>
    </div>
  )
}
