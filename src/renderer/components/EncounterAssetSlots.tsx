/**
 * Assets section of the Worlds > Encounters form. Slots come from the module's
 * assetSlotSpecs template; bindings are stored as ids on encounter.assetSlots.
 * Every change saves on its own (the encounter form's Save does not touch assetSlots).
 */
import { useState } from 'react'
import { useLocalFilePreview } from '../hooks/useLocalFilePreview'
import { resolveLibraryPreviewPath } from '@shared/storyboard/layerValidation'
import { describeEncounterSlots, lintEncounterAssetSlots, type AssetSlotRow } from '@shared/gameSettings/assetSlots'
import type {
  AssetPipelineProject,
  AudioAsset,
  Encounter,
  EncounterArraySlotItem,
  EncounterAssetSlot,
  VisualAsset
} from '@shared/types/assetPipeline'

type SlotMap = Record<string, EncounterAssetSlot>

function Thumb({ pipeline, gameId, assetId }: { pipeline: AssetPipelineProject; gameId: string; assetId?: string }) {
  const asset = assetId ? (pipeline.visualAssets || []).find((a) => a.id === assetId) : undefined
  const path = asset ? resolveLibraryPreviewPath(asset, pipeline.assetStates || [], { gameId }).path : undefined
  const src = useLocalFilePreview(path)
  return (
    <div
      style={{
        width: 36, height: 36, flex: '0 0 auto', borderRadius: 4, border: '1px solid var(--border)',
        background: 'var(--bg-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden'
      }}
    >
      {src ? <img src={src} alt="" style={{ maxWidth: '100%', maxHeight: '100%' }} /> : null}
    </div>
  )
}

export function EncounterAssetSlots({
  projectId,
  gameId,
  pipeline,
  encounter,
  busy,
  refreshAfter
}: {
  projectId: string
  gameId: string
  pipeline: AssetPipelineProject
  encounter: Encounter | null
  busy: boolean
  refreshAfter: (m: () => Promise<any>) => Promise<any>
}) {
  const [addDraft, setAddDraft] = useState<Record<string, { asset: string; icon: string; parallax: string }>>({})

  if (!encounter) {
    return (
      <div className="panel-section" data-testid="encounter-assets">
        <h4 style={{ margin: 0 }}>Assets</h4>
        <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Create the encounter first, then bind its art and audio here.</p>
      </div>
    )
  }

  const game = pipeline.games.find((g) => g.id === gameId)
  const visuals = (pipeline.visualAssets || [])
    .filter((a) => a.gameId === gameId)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name)) as VisualAsset[]
  const audios = (pipeline.audioAssets || [])
    .filter((a) => a.gameId === gameId)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name)) as AudioAsset[]
  const characters = (pipeline.characters || []).filter((c) => c.gameId === gameId)
  const poseSlotKeys = (game?.settings?.poseSlots || []).map((s) => s.key)
  const rows = describeEncounterSlots(pipeline, encounter)
  const current: SlotMap = encounter.assetSlots || {}
  const warnings = lintEncounterAssetSlots(pipeline, encounter, 'encounter').filter((i) => i.level === 'warning')
  const emptyCount = rows.filter((r) => r.empty).length

  function save(next: SlotMap) {
    const cleaned: SlotMap = {}
    for (const [k, v] of Object.entries(next)) {
      if (Array.isArray(v) && v.length === 0) continue
      cleaned[k] = v
    }
    void refreshAfter(() =>
      window.indieForge.worldContent.updateEncounter(projectId, gameId, encounter!.id, { assetSlots: cleaned })
    )
  }
  function setSlot(key: string, value: EncounterAssetSlot | undefined) {
    const next = { ...current }
    if (value === undefined) delete next[key]
    else next[key] = value
    save(next)
  }

  const visualOptions = (
    <>
      <option value="">(empty)</option>
      {visuals.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name} ({a.key || a.id.slice(0, 6)})
        </option>
      ))}
    </>
  )

  function renderVisual(row: AssetSlotRow) {
    const b = current[row.spec.key] as { visualAssetId: string; stateIds?: string[] } | undefined
    const owned = b ? (pipeline.assetStates || []).filter((s) => s.assetId === b.visualAssetId) : []
    return (
      <div style={{ display: 'grid', gap: '0.35rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <Thumb pipeline={pipeline} gameId={gameId} assetId={b?.visualAssetId} />
          <select
            aria-label={`${row.spec.label} image`}
            value={b?.visualAssetId || ''}
            disabled={busy}
            onChange={(e) => setSlot(row.spec.key, e.target.value ? { visualAssetId: e.target.value } : undefined)}
          >
            {visualOptions}
          </select>
        </div>
        {b && row.spec.states && (
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.8rem' }}>
            {owned.length === 0 && <span style={{ color: 'var(--muted)' }}>This asset has no states yet (add them in the library).</span>}
            {owned.map((s) => {
              const on = (b.stateIds || []).includes(s.id)
              return (
                <label key={s.id} style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={busy}
                    onChange={() => {
                      const ids = on ? (b.stateIds || []).filter((id) => id !== s.id) : [...(b.stateIds || []), s.id]
                      setSlot(row.spec.key, ids.length ? { visualAssetId: b.visualAssetId, stateIds: ids } : { visualAssetId: b.visualAssetId })
                    }}
                  />
                  {s.name}
                </label>
              )
            })}
            <span style={{ color: 'var(--muted)' }}>expects: {row.spec.states.join(', ')}</span>
          </div>
        )}
      </div>
    )
  }

  function renderAudio(row: AssetSlotRow) {
    const b = current[row.spec.key] as { audioAssetId: string } | undefined
    const list = row.spec.audioKind ? audios.filter((a) => a.kind === row.spec.audioKind) : audios
    return (
      <select
        aria-label={`${row.spec.label} audio`}
        value={b?.audioAssetId || ''}
        disabled={busy}
        onChange={(e) => setSlot(row.spec.key, e.target.value ? { audioAssetId: e.target.value } : undefined)}
      >
        <option value="">(empty)</option>
        {list.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} [{a.kind}]
          </option>
        ))}
        {b && !list.some((a) => a.id === b.audioAssetId) && <option value={b.audioAssetId}>{b.audioAssetId} (not in list)</option>}
      </select>
    )
  }

  function renderCharacter(row: AssetSlotRow) {
    const b = current[row.spec.key] as { characterId: string; poses: Record<string, string> } | undefined
    return (
      <div style={{ display: 'grid', gap: '0.35rem' }}>
        <select
          aria-label={`${row.spec.label} character`}
          value={b?.characterId || ''}
          disabled={busy}
          onChange={(e) => setSlot(row.spec.key, e.target.value ? { characterId: e.target.value, poses: b?.poses || {} } : undefined)}
        >
          <option value="">(empty)</option>
          {characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {b &&
          (row.spec.poses || []).map((role) => (
            <label key={role} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem' }}>
              <span style={{ width: '6rem' }}>{role}</span>
              <select
                aria-label={`${row.spec.label} ${role} pose`}
                value={b.poses?.[role] || ''}
                disabled={busy}
                onChange={(e) => {
                  const poses = { ...(b.poses || {}) }
                  if (e.target.value) poses[role] = e.target.value
                  else delete poses[role]
                  setSlot(row.spec.key, { characterId: b.characterId, poses })
                }}
              >
                <option value="">(not mapped)</option>
                {poseSlotKeys.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </div>
    )
  }

  function renderArray(row: AssetSlotRow) {
    const key = row.spec.key
    const items = (current[key] as EncounterArraySlotItem[] | undefined) || []
    const draft = addDraft[key] || { asset: '', icon: '', parallax: '0.5' }
    const setDraft = (patch: Partial<typeof draft>) => setAddDraft({ ...addDraft, [key]: { ...draft, ...patch } })
    const write = (list: EncounterArraySlotItem[]) => setSlot(key, list.length ? list : undefined)
    const move = (i: number, d: number) => {
      const j = i + d
      if (j < 0 || j >= items.length) return
      const list = items.slice()
      ;[list[i], list[j]] = [list[j], list[i]]
      write(list)
    }
    return (
      <div style={{ display: 'grid', gap: '0.35rem' }}>
        {items.length === 0 && <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>No items yet.</span>}
        {items.map((item, i) => (
          <div key={`${item.visualAssetId}-${i}`} style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            <span style={{ width: '1.25rem', color: 'var(--muted)' }}>{i + 1}</span>
            <Thumb pipeline={pipeline} gameId={gameId} assetId={item.visualAssetId} />
            <select
              aria-label={`${row.spec.label} item ${i + 1}`}
              value={item.visualAssetId}
              disabled={busy}
              onChange={(e) => write(items.map((it, k) => (k === i ? { ...it, visualAssetId: e.target.value } : it)))}
            >
              {visualOptions}
            </select>
            {row.spec.icon && (
              <select
                aria-label={`${row.spec.label} icon ${i + 1}`}
                value={item.iconVisualAssetId || ''}
                disabled={busy}
                onChange={(e) =>
                  write(
                    items.map((it, k) => {
                      if (k !== i) return it
                      const { iconVisualAssetId: _drop, ...rest } = it
                      return e.target.value ? { ...rest, iconVisualAssetId: e.target.value } : rest
                    })
                  )
                }
              >
                <option value="">(no icon)</option>
                {visuals.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.pixelSize && (a.pixelSize.width !== 256 || a.pixelSize.height !== 256) ? ` (${a.pixelSize.width}x${a.pixelSize.height})` : ''}
                  </option>
                ))}
              </select>
            )}
            {row.spec.parallax && (
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                aria-label={`${row.spec.label} parallax ${i + 1}`}
                style={{ width: '4.5rem' }}
                value={item.parallax ?? 0.5}
                disabled={busy}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  if (Number.isFinite(n) && n >= 0 && n <= 1) write(items.map((it, k) => (k === i ? { ...it, parallax: n } : it)))
                }}
              />
            )}
            <button type="button" className="ghost" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
            <button type="button" className="ghost" disabled={busy || i === items.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
            <button type="button" className="ghost" style={{ color: 'var(--error)' }} disabled={busy} onClick={() => write(items.filter((_, k) => k !== i))} aria-label="Remove item">✕</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <select aria-label={`${row.spec.label} new item`} value={draft.asset} disabled={busy} onChange={(e) => setDraft({ asset: e.target.value })}>
            {visualOptions}
          </select>
          {row.spec.icon && (
            <select aria-label={`${row.spec.label} new icon`} value={draft.icon} disabled={busy} onChange={(e) => setDraft({ icon: e.target.value })}>
              <option value="">(no icon)</option>
              {visuals.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          {row.spec.parallax && (
            <input
              type="number" min={0} max={1} step={0.05} style={{ width: '4.5rem' }} aria-label={`${row.spec.label} new parallax`}
              value={draft.parallax} disabled={busy} onChange={(e) => setDraft({ parallax: e.target.value })}
            />
          )}
          <button
            type="button"
            disabled={busy || !draft.asset}
            onClick={() => {
              const item: EncounterArraySlotItem = { visualAssetId: draft.asset }
              if (row.spec.icon && draft.icon) item.iconVisualAssetId = draft.icon
              if (row.spec.parallax) {
                const n = Number(draft.parallax)
                item.parallax = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5
              }
              setAddDraft({ ...addDraft, [key]: { asset: '', icon: '', parallax: draft.parallax } })
              write([...items, item])
            }}
          >
            Add
          </button>
        </div>
        {row.spec.parallax && (
          <span style={{ color: 'var(--muted)', fontSize: '0.75rem' }}>
            Listed back to front (first is drawn first). Parallax: 0 = fixed, 1 = moves with the road.
          </span>
        )}
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <div className="panel-section" data-testid="encounter-assets">
        <h4 style={{ margin: 0 }}>Assets</h4>
        <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          This encounter&apos;s module has no asset slots. Add a template with <code>forge game module update --asset-slot-specs</code>.
        </p>
      </div>
    )
  }

  return (
    <div data-testid="encounter-assets" style={{ display: 'grid', gap: '0.6rem' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem' }}>
        <h4 style={{ margin: 0 }}>Assets</h4>
        <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>
          {rows.length - emptyCount} of {rows.length} slots bound. Saves as you change them; empty slots only warn.
        </span>
      </div>
      {rows.map((row) => {
        const status = !row.empty
          ? 'bound'
          : row.fallback?.ok
            ? `using fallback: ${row.fallback.detail}`
            : row.fallback?.detail
              ? `empty (${row.fallback.detail})`
              : row.spec.required === false
                ? 'optional, empty'
                : 'empty'
        return (
          <div key={row.spec.key} style={{ display: 'grid', gap: '0.25rem', paddingBottom: '0.5rem', borderBottom: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.9rem' }}>{row.spec.label}</strong>
              <code style={{ color: 'var(--muted)', fontSize: '0.75rem' }}>{row.spec.key}</code>
              <span style={{ fontSize: '0.75rem', color: row.empty && !row.fallback?.ok && row.spec.required !== false ? 'var(--forge-gold)' : 'var(--muted)' }}>
                {status}
              </span>
            </div>
            {row.spec.bind === 'visual' && renderVisual(row)}
            {row.spec.bind === 'audio' && renderAudio(row)}
            {row.spec.bind === 'character' && renderCharacter(row)}
            {row.spec.bind === 'array' && renderArray(row)}
          </div>
        )
      })}
      {warnings.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--forge-gold)', fontSize: '0.8rem' }}>
          {warnings.map((w, i) => (
            <li key={i}>{w.message}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
