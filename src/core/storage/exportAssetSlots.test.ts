/**
 * Encounter asset slots: service round trip (isolated tmpdir), export shape, validation
 * (errors vs warnings), contentHash invariance.
 * Run: npx tsx --tsconfig tsconfig.node.json src/core/storage/exportAssetSlots.test.ts
 * Regenerate the sample: UPDATE_SLOT_SAMPLE=1 npx tsx --tsconfig tsconfig.node.json src/core/storage/exportAssetSlots.test.ts
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { randomUUID } from 'crypto'
import { join } from 'path'
import { tmpdir } from 'os'
import { describe, it } from 'node:test'
import { assetSlotsTestPipeline } from '../../shared/gameSettings/assetSlots.fixture'
import { effectiveAssetSlotSpecs } from '../../shared/gameSettings/assetSlots'
import { addEncounterModule, listEncounterModules, updateEncounterModule } from './gameSettingsService'
import {
  clearEncounterSlot,
  listEncounterSlots,
  setEncounterSlot,
  updateEncounter
} from './worldContentService'
import {
  buildV3Collections,
  collectContentHashBlocks,
  collectContentHashFileEntriesFromDir,
  computeContentHash,
  validateExportV3
} from './exportV3'
import { getAssetPipeline } from './studioStorage'
import { EXPECTED_V31_CONTENT_HASH } from './exportManifestV31.fixture.test'

const FIXTURE_DIR = join(process.cwd(), 'docs/samples/export-manifest-v3.1')
const SAMPLE_FILE = join(process.cwd(), 'docs/samples/hover-asset-slots/encounter-and-template.json')

async function withDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = join(tmpdir(), `forge-asset-slots-${randomUUID()}`)
  await mkdir(dir, { recursive: true })
  const now = '2026-01-01T00:00:00.000Z'
  await writeFile(
    join(dir, 'studio.json'),
    JSON.stringify({ schemaVersion: 2, createdAt: now, updatedAt: now, assetPipeline: assetSlotsTestPipeline() }, null, 2) + '\n'
  )
  return fn(dir)
}

const hashOf = (m: any) =>
  computeContentHash([...collectContentHashFileEntriesFromDir(m, FIXTURE_DIR), ...collectContentHashBlocks(m)])

describe('slot service round trip', () => {
  it('sets, replaces, inserts, reorders and clears; array order is draw order', async () => {
    await withDir(async (dir) => {
      const o = { dataDirOverride: dir }
      await setEncounterSlot('game-a', 'enc-hover', 'road', { asset: 'road' }, o)
      await setEncounterSlot('game-a', 'enc-hover', 'jump', { audio: 'Jump' }, o)
      await setEncounterSlot('game-a', 'enc-hover', 'buttonJump', { asset: 'btn', states: ['normal', 'pressed'] }, o)
      await setEncounterSlot('game-a', 'enc-hover', 'rider', { character: 'rider', poses: { ride: 'ride', jump: 'jump' } }, o)
      await setEncounterSlot('game-a', 'enc-hover', 'backdrop', { asset: 'back2', parallax: 0.8 }, o)
      await setEncounterSlot('game-a', 'enc-hover', 'backdrop', { asset: 'back1', parallax: 0.2 }, { ...o, index: 0 })
      let enc = (await getAssetPipeline(dir)).encounters!.find((e) => e.id === 'enc-hover')!
      assert.deepEqual((enc.assetSlots!.backdrop as any[]).map((i) => i.visualAssetId), ['va-back1', 'va-back2'])
      await setEncounterSlot('game-a', 'enc-hover', 'backdrop', { asset: 'road', parallax: 0 }, { ...o, index: 1, replace: true })
      enc = (await getAssetPipeline(dir)).encounters!.find((e) => e.id === 'enc-hover')!
      assert.deepEqual((enc.assetSlots!.backdrop as any[]).map((i) => i.visualAssetId), ['va-back1', 'va-road'])
      assert.deepEqual(enc.assetSlots!.buttonJump, { visualAssetId: 'va-btn', stateIds: ['st-normal', 'st-pressed'] })

      const listing = await listEncounterSlots('game-a', '@enc-hover', dir)
      assert.equal(listing.slots.find((r) => r.spec.key === 'road')!.empty, false)
      assert.ok(listing.warnings.some((w) => /empty asset slot/.test(w.message)))

      // a general encounter update does not wipe slots
      await updateEncounter('game-a', 'enc-hover', { name: 'Hover renamed' }, o)
      enc = (await getAssetPipeline(dir)).encounters!.find((e) => e.id === 'enc-hover')!
      assert.equal(enc.name, 'Hover renamed')
      assert.ok(enc.assetSlots && Object.keys(enc.assetSlots).length === 5)

      // clear one array item, then the whole slot, then a single slot
      await clearEncounterSlot('game-a', 'enc-hover', 'backdrop', { ...o, index: 0 })
      enc = (await getAssetPipeline(dir)).encounters!.find((e) => e.id === 'enc-hover')!
      assert.deepEqual((enc.assetSlots!.backdrop as any[]).map((i) => i.visualAssetId), ['va-road'])
      await clearEncounterSlot('game-a', 'enc-hover', 'backdrop', o)
      await clearEncounterSlot('game-a', 'enc-hover', 'jump', o)
      enc = (await getAssetPipeline(dir)).encounters!.find((e) => e.id === 'enc-hover')!
      assert.deepEqual(Object.keys(enc.assetSlots!).sort(), ['buttonJump', 'rider', 'road'])
      const again = await clearEncounterSlot('game-a', 'enc-hover', 'jump', o)
      assert.equal(again.cleared, false)
    })
  })

  it('refuses bad input without writing, and dry-run writes nothing', async () => {
    await withDir(async (dir) => {
      const o = { dataDirOverride: dir }
      const before = await readFile(join(dir, 'studio.json'), 'utf8')
      await assert.rejects(() => setEncounterSlot('game-a', 'enc-hover', 'road', { asset: 'va-other' }, o), /belongs to game/)
      await assert.rejects(() => setEncounterSlot('game-a', 'enc-hover', 'nope', { asset: 'road' }, o), /Unknown asset slot 'nope'/)
      await assert.rejects(() => setEncounterSlot('game-a', 'enc-hover', 'backdrop', { asset: 'back1' }, o), /needs --parallax/)
      const warned = await setEncounterSlot('game-a', 'enc-hover', 'jump', { audio: 'aud-loop' }, o)
      assert.ok(warned.warnings.some((w) => /expects sfx/.test(w.message)), 'wrong audio kind is a warning, not an error')
      await setEncounterSlot('game-a', 'enc-hover', 'road', { asset: 'road' }, { ...o, dryRun: true })
      const after = await readFile(join(dir, 'studio.json'), 'utf8')
      const parsed = JSON.parse(after)
      assert.equal(parsed.assetPipeline.encounters[0].assetSlots?.jump?.audioAssetId, 'aud-loop', 'warning-only binding persisted')
      assert.equal(parsed.assetPipeline.encounters[0].assetSlots?.road, undefined, 'dry-run wrote nothing')
      assert.notEqual(before, after)
    })
  })

  it('module templates are editable; dropping a still-bound slot key is refused', async () => {
    await withDir(async (dir) => {
      const o = { dataDirOverride: dir }
      const mods = await listEncounterModules('game-a', dir)
      assert.ok(mods[0].assetSlotSpecs!.length > 20, 'hover module lists the effective template')
      await setEncounterSlot('game-a', 'enc-hover', 'road', { asset: 'road' }, o)
      await assert.rejects(
        () => updateEncounterModule('game-a', 'hover_test', { assetSlotSpecs: [{ key: 'bg', label: 'Background', bind: 'visual' }] }, o),
        /Cannot drop asset slot 'road'/
      )
      await clearEncounterSlot('game-a', 'enc-hover', 'road', o)
      await updateEncounterModule('game-a', 'hover_test', { assetSlotSpecs: [{ key: 'bg', label: 'Background', bind: 'visual' }] }, o)
      await setEncounterSlot('game-a', 'enc-hover', 'bg', { asset: 'road' }, o)
      await assert.rejects(() => setEncounterSlot('game-a', 'enc-hover', 'road', { asset: 'road' }, o), /Unknown asset slot 'road'/)
      await assert.rejects(
        () => updateEncounterModule('game-a', 'hover_test', { assetSlotSpecs: [{ key: 'Bad Key', label: 'x', bind: 'visual' }] }, o),
        /key must start with a lowercase letter/
      )
      await addEncounterModule('game-a', {
        id: 'other_mod', label: 'Other', typeIds: ['minigame'],
        assetSlotSpecs: [{ key: 'sting', label: 'Sting', bind: 'audio', audioKind: 'sfx' }]
      }, o)
      const after = await listEncounterModules('game-a', dir)
      assert.deepEqual(after.find((m) => m.id === 'other_mod')!.assetSlotSpecs, [{ key: 'sting', label: 'Sting', bind: 'audio', audioKind: 'sfx' }])
    })
  })
})

describe('export', () => {
  function exportCollections(slots: any) {
    const p = assetSlotsTestPipeline()
    p.encounters[0].assetSlots = slots
    return { p, c: buildV3Collections(p, p.games[0]) }
  }

  it('exports canonical assetSlots by id and the effective module template, matching the sample', () => {
    const { c } = exportCollections({
      road: { visualAssetId: 'va-road' },
      jump: { audioAssetId: 'aud-jump' },
      buttonJump: { visualAssetId: 'va-btn', stateIds: ['st-normal', 'st-pressed'] },
      rider: { characterId: 'char-rider', poses: { jump: 'jump', ride: 'ride' } },
      backdrop: [{ visualAssetId: 'va-back1', parallax: 0.2 }, { visualAssetId: 'va-back2', parallax: 0.8 }],
      shardSymbols: [{ visualAssetId: 'va-back1', iconVisualAssetId: 'va-icon256' }],
      heartsHud: undefined
    })
    const enc = c.encounters![0] as any
    assert.deepEqual(Object.keys(enc.assetSlots), ['backdrop', 'buttonJump', 'jump', 'rider', 'road', 'shardSymbols'])
    assert.deepEqual(enc.assetSlots.backdrop, [
      { parallax: 0.2, visualAssetId: 'va-back1' },
      { parallax: 0.8, visualAssetId: 'va-back2' }
    ])
    assert.ok(!JSON.stringify(enc.assetSlots).includes('/tmp/'), 'ids only, no paths')
    const mod = c.settings!.modules.find((m) => m.id === 'hover_test') as any
    assert.ok(mod.assetSlotSpecs.length > 20)
    const sample = { assetSlotSpecs: mod.assetSlotSpecs, assetSlots: enc.assetSlots }
    if (process.env.UPDATE_SLOT_SAMPLE === '1' || !existsSync(SAMPLE_FILE)) {
      writeFileSync(SAMPLE_FILE, JSON.stringify(sample, null, 2) + '\n')
    }
    assert.deepEqual(JSON.parse(readFileSync(SAMPLE_FILE, 'utf8')), JSON.parse(JSON.stringify(sample)))
  })

  it('omits assetSlots when empty and stamps no template on modules without one', () => {
    const { c } = exportCollections({ shardSymbols: [] })
    assert.ok(!('assetSlots' in (c.encounters![0] as any)))
    const p = assetSlotsTestPipeline()
    p.games[0].settings!.modules = [{ id: 'plain', label: 'Plain', typeIds: ['minigame'] }]
    const c2 = buildV3Collections(p, p.games[0])
    assert.ok(!('assetSlotSpecs' in (c2.settings!.modules[0] as any)))
    assert.equal(effectiveAssetSlotSpecs(p.games[0].settings!.modules![0]).length, 0)
  })

  it('validation: empty slots are one warning, bad refs are errors', () => {
    const { p } = exportCollections(undefined)
    const clean = validateExportV3(p, 'game-a')
    const slotWarnings = clean.warnings.filter((w) => /empty asset slot/.test(w))
    assert.equal(slotWarnings.length, 1)
    assert.equal(clean.errors.filter((e) => /assetSlots|asset slot/i.test(e)).length, 0)

    p.encounters[0].assetSlots = { road: { visualAssetId: 'va-other' }, jump: { audioAssetId: 'aud-missing' } }
    const bad = validateExportV3(p, 'game-a')
    assert.ok(bad.errors.some((e) => /encounters\.enc-hover\.assetSlots\.road/.test(e) && /another game/.test(e)))
    assert.ok(bad.errors.some((e) => /assetSlots\.jump/.test(e) && /not found/.test(e)))
    assert.ok(bad.checks.some((c: any) => String(c.id).startsWith('slots:')))
  })
})

describe('contentHash invariance', () => {
  it('assetSlots and assetSlotSpecs never change the frozen 3.1 hash', () => {
    const manifest = JSON.parse(readFileSync(join(FIXTURE_DIR, 'manifest.json'), 'utf8'))
    assert.equal(hashOf(manifest), EXPECTED_V31_CONTENT_HASH)
    const sample = JSON.parse(readFileSync(SAMPLE_FILE, 'utf8'))
    const withSlots = JSON.parse(JSON.stringify(manifest))
    withSlots.settings = withSlots.settings || { modules: [] }
    withSlots.settings.modules = [
      ...(withSlots.settings.modules || []),
      { id: 'hover_test', label: 'Hover', typeIds: ['minigame'], assetSlotSpecs: sample.assetSlotSpecs }
    ]
    withSlots.encounters = [...(withSlots.encounters || []), { id: 'enc-slots', name: 'Slots', assetSlots: sample.assetSlots }]
    assert.equal(hashOf(withSlots), EXPECTED_V31_CONTENT_HASH)
    assert.ok(!collectContentHashBlocks(withSlots).some((b) => /assetSlot/i.test(b.rel)), 'no slot hash block')
  })
})
