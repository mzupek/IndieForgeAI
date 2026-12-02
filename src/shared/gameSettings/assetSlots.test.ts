/**
 * Encounter asset slots: spec normalization, seeded hover template, binding
 * resolution, lint (errors vs warnings), shard fallback order, canonical export, guards.
 * Run: npx tsx --tsconfig tsconfig.node.json src/shared/gameSettings/assetSlots.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { AssetSlotSpec, Encounter } from '../types/assetPipeline'
import {
  buildSlotBinding,
  collectEncounterSlotUsers,
  defaultAssetSlotSpecs,
  describeEncounterSlots,
  effectiveAssetSlotSpecs,
  exportAssetSlots,
  findSlotSpec,
  lintEncounterAssetSlots,
  normalizeAssetSlotSpecs,
  parseAssetSlots,
  resolveShardSymbolFallback
} from './assetSlots'
import { normalizeModule } from './encounterSettings'
import { collectAssetLayerUsage } from '../storyboard/layerValidation'
import { collectAudioUsage } from '../storyboard/audioValidation'
import type { ContentIssue } from '../worldContent/issues'
import { assetSlotsTestPipeline } from './assetSlots.fixture'

const spec = (key: string) => findSlotSpec(defaultAssetSlotSpecs('hover_test')!, key) as AssetSlotSpec
const errors = (i: ContentIssue[]) => i.filter((x) => x.level === 'error').map((x) => x.message)
const warnings = (i: ContentIssue[]) => i.filter((x) => x.level === 'warning').map((x) => x.message)

function withSlots(slots: Encounter['assetSlots']) {
  const p = assetSlotsTestPipeline()
  p.encounters[0].assetSlots = slots
  return { p, enc: p.encounters[0] }
}

describe('slot specs', () => {
  it('seeds the hover template with the approved slots and none for other modules', () => {
    const specs = defaultAssetSlotSpecs('hover_test')!
    const keys = specs.map((s) => s.key)
    for (const k of [
      'road', 'backdrop', 'rider', 'shardSymbols', 'obstacleLow', 'obstacleHigh', 'laneBlock',
      'buttonLeft', 'buttonRight', 'buttonJump', 'buttonDuck', 'heartsHud', 'patternEchoButton',
      'approachShard', 'commFrame', 'padFace', 'mentorPortrait',
      'jump', 'duck', 'laneSwitch', 'shardPickup', 'debrisHit', 'runClear', 'runFail', 'padTap',
      'lockInSuccess', 'lockInFail', 'patternEcho', 'approachShardPickup',
      'hoverLoop', 'approachLoop', 'lockInSting', 'encounterStartSting'
    ]) assert.ok(keys.includes(k), `seeded slot ${k}`)
    assert.equal(new Set(keys).size, keys.length, 'keys unique')
    assert.deepEqual(spec('rider').poses, ['ride', 'leanLeft', 'leanRight', 'jump', 'duck'])
    assert.equal(spec('backdrop').bind, 'array')
    assert.equal(spec('backdrop').parallax, true)
    assert.equal(spec('shardSymbols').minCount, 5)
    assert.equal(spec('shardSymbols').fallback, 'shards')
    assert.equal(spec('commFrame').fallback, 'themeSlot:wrist_comm_hud')
    assert.deepEqual(spec('heartsHud').states, ['full', 'half', 'empty'])
    assert.deepEqual(spec('padFace').states, ['normal', 'lit', 'correct'])
    assert.equal(spec('mentorPortrait').required, false)
    assert.equal(defaultAssetSlotSpecs('comm_board'), undefined)
    // the seeded list is valid against its own normalizer
    assert.equal(normalizeAssetSlotSpecs(specs, 'hover_test')!.length, specs.length)
  })

  it('seeds on normalizeModule only for hover_test, and keeps the author template', () => {
    const hover = normalizeModule({ id: 'hover_test', label: 'Hover', typeIds: ['minigame'] })
    assert.ok(hover.assetSlotSpecs && hover.assetSlotSpecs.length > 20)
    const own = normalizeModule({
      id: 'hover_test', label: 'Hover', typeIds: ['minigame'],
      assetSlotSpecs: [{ key: 'road', label: 'Road', bind: 'visual' }]
    })
    assert.deepEqual(own.assetSlotSpecs, [{ key: 'road', label: 'Road', bind: 'visual' }])
    assert.equal(normalizeModule({ id: 'other_mod', label: 'O', typeIds: ['minigame'] }).assetSlotSpecs, undefined)
    const custom = normalizeModule({
      id: 'other_mod', label: 'O', typeIds: ['minigame'],
      assetSlotSpecs: [{ key: 'bg', label: 'Background', bind: 'visual' }]
    })
    assert.equal(custom.assetSlotSpecs![0].key, 'bg')
    // an unseeded stored hover module still yields the template at read time, without writing it
    assert.ok(effectiveAssetSlotSpecs({ id: 'hover_test', label: 'H', typeIds: ['minigame'] }).length > 20)
    assert.deepEqual(effectiveAssetSlotSpecs({ id: 'hover_test', label: 'H', typeIds: ['minigame'], assetSlotSpecs: [] }), [])
  })

  it('rejects bad specs', () => {
    const bad = (raw: unknown, msg: RegExp) => assert.throws(() => normalizeAssetSlotSpecs(raw, 'm'), msg)
    bad({}, /must be an array/)
    bad([{ key: 'Bad', label: 'x', bind: 'visual' }], /key must start with a lowercase letter/)
    bad([{ key: 'a', label: 'x', bind: 'visual' }, { key: 'a', label: 'y', bind: 'audio' }], /duplicated/)
    bad([{ key: 'a', label: 'x', bind: 'mesh' }], /bind must be one of/)
    bad([{ key: 'a', label: 'x', bind: 'audio', states: ['n'] }], /states only applies/)
    bad([{ key: 'a', label: 'x', bind: 'visual', poses: ['n'] }], /poses only applies/)
    bad([{ key: 'a', label: 'x', bind: 'visual', minCount: 2 }], /minCount only applies/)
    bad([{ key: 'a', label: 'x', bind: 'visual', fallback: 'shards' }], /only applies to array/)
    bad([{ key: 'a', label: 'x', bind: 'visual', fallback: 'elsewhere' }], /fallback must be/)
    bad([{ key: 'a', label: 'x', bind: 'array', parallax: 'yes' }], /parallax must be true or false/)
    bad([{ key: 'a', label: 'x', bind: 'audio', audioKind: 'noise' }], /music or sfx/)
  })
})

describe('binding resolution', () => {
  const p = assetSlotsTestPipeline()
  it('resolves key, name and id refs to ids, and state names to state ids', () => {
    assert.deepEqual(buildSlotBinding(p, 'game-a', spec('road'), { asset: 'road' }), { visualAssetId: 'va-road' })
    assert.deepEqual(buildSlotBinding(p, 'game-a', spec('road'), { asset: 'Road' }), { visualAssetId: 'va-road' })
    assert.deepEqual(buildSlotBinding(p, 'game-a', spec('buttonJump'), { asset: 'va-btn', states: ['normal', 'Pressed'] }), {
      visualAssetId: 'va-btn',
      stateIds: ['st-normal', 'st-pressed']
    })
    assert.deepEqual(buildSlotBinding(p, 'game-a', spec('jump'), { audio: 'Jump' }), { audioAssetId: 'aud-jump' })
    assert.deepEqual(
      buildSlotBinding(p, 'game-a', spec('rider'), { character: '@rider', poses: { ride: 'ride', leanLeft: 'lean_left' } }),
      { characterId: 'char-rider', poses: { ride: 'ride', leanLeft: 'lean_left' } }
    )
  })
  it('refuses other-game refs, unknown states and pose slots, wrong flags', () => {
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('road'), { asset: 'va-other' }), /belongs to game/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('road'), { asset: 'nope' }), /not found/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('buttonJump'), { asset: 'va-btn', states: ['glow'] }), /no state 'glow'/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('jump'), { audio: 'aud-other' }), /belongs to game/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('rider'), { character: 'char-other' }), /belongs to game/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('rider'), { character: 'rider', poses: { ride: 'nope' } }), /Unknown pose slot/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('road'), {}), /pass --asset/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('jump'), {}), /pass --audio/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('rider'), {}), /pass --character/)
  })
  it('array items: icon only where allowed, parallax required 0..1 where allowed', () => {
    assert.deepEqual(buildSlotBinding(p, 'game-a', spec('backdrop'), { asset: 'back1', parallax: '0.25' }), {
      visualAssetId: 'va-back1',
      parallax: 0.25
    })
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('backdrop'), { asset: 'back1' }), /needs --parallax/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('backdrop'), { asset: 'back1', parallax: 2 }), /0 to 1/)
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('backdrop'), { asset: 'back1', parallax: 0.5, icon: 'icon256' }), /does not take an icon/)
    assert.deepEqual(buildSlotBinding(p, 'game-a', spec('shardSymbols'), { asset: 'back1', icon: 'icon256' }), {
      visualAssetId: 'va-back1',
      iconVisualAssetId: 'va-icon256'
    })
    assert.throws(() => buildSlotBinding(p, 'game-a', spec('shardSymbols'), { asset: 'back1', parallax: 0.5 }), /does not take parallax/)
  })
  it('structural parse reports shape errors and drops empty arrays', () => {
    const specs = defaultAssetSlotSpecs('hover_test')!
    const issues: ContentIssue[] = []
    const parsed = parseAssetSlots(
      specs,
      {
        road: { visualAssetId: 'va-road' },
        backdrop: [],
        nope: { visualAssetId: 'x' },
        jump: { visualAssetId: 'x' },
        shardSymbols: [{ visualAssetId: 'va-back1', parallax: 1 }]
      },
      'assetSlots',
      issues
    )
    assert.deepEqual(Object.keys(parsed!), ['road', 'shardSymbols'], 'bad items are reported as errors, empty arrays dropped')
    const msgs = errors(issues).join('\n')
    assert.match(msgs, /Unknown asset slot 'nope'/)
    assert.match(msgs, /needs an audioAssetId/)
    assert.match(msgs, /does not take parallax/)
  })
})

describe('lint', () => {
  it('a clean binding set has no errors and no warnings besides empties', () => {
    const { p, enc } = withSlots({
      road: { visualAssetId: 'va-road' },
      buttonJump: { visualAssetId: 'va-btn', stateIds: ['st-normal', 'st-pressed'] },
      jump: { audioAssetId: 'aud-jump' },
      hoverLoop: { audioAssetId: 'aud-loop' },
      rider: { characterId: 'char-rider', poses: { ride: 'ride', jump: 'jump' } },
      backdrop: [{ visualAssetId: 'va-back1', parallax: 0.2 }, { visualAssetId: 'va-back2', parallax: 0.8 }]
    })
    const issues = lintEncounterAssetSlots(p, enc)
    assert.deepEqual(errors(issues), [])
    // rider is missing three roles and two pose arts; buttonJump has all states
    assert.ok(warnings(issues).some((w) => /Role 'leanLeft' has no pose slot mapped/.test(w)))
    assert.ok(warnings(issues).every((w) => !/empty asset slot/.test(w)), 'empties only with includeEmpty')
  })

  it('reference problems are errors', () => {
    const { p, enc } = withSlots({
      road: { visualAssetId: 'va-other' },
      buttonJump: { visualAssetId: 'va-btn', stateIds: ['st-stray'] },
      jump: { audioAssetId: 'aud-missing' },
      rider: { characterId: 'char-other', poses: {} },
      mystery: { visualAssetId: 'va-road' },
      backdrop: [{ visualAssetId: 'va-back1' }],
      hoverLoop: [{ visualAssetId: 'va-road' }] as any
    })
    const msgs = errors(lintEncounterAssetSlots(p, enc)).join('\n')
    assert.match(msgs, /Visual asset 'Other game art' belongs to another game/)
    assert.match(msgs, /State 'st-stray' does not belong/)
    assert.match(msgs, /Audio 'aud-missing' was not found/)
    assert.match(msgs, /Character 'char-other' was not found in this game/)
    assert.match(msgs, /Unknown asset slot 'mystery'/)
    assert.match(msgs, /parallax must be a number from 0 to 1/)
    assert.match(msgs, /expects a audio binding/)
  })

  it('warnings: wrong audio kind, missing expected state, non-256 icon, short array, no pose art', () => {
    const { p, enc } = withSlots({
      jump: { audioAssetId: 'aud-loop' },
      buttonLeft: { visualAssetId: 'va-btn', stateIds: ['st-normal'] },
      padFace: { visualAssetId: 'va-btn' },
      shardSymbols: [{ visualAssetId: 'va-back1', iconVisualAssetId: 'va-icon128' }, { visualAssetId: 'va-back2', iconVisualAssetId: 'va-icon256' }],
      rider: { characterId: 'char-rider', poses: { ride: 'ride', jump: 'jump', duck: 'duck' } }
    })
    const issues = lintEncounterAssetSlots(p, enc)
    assert.deepEqual(errors(issues), [])
    const w = warnings(issues).join('\n')
    assert.match(w, /is music; this slot expects sfx/)
    assert.match(w, /no 'lit' state/)
    assert.match(w, /no 'correct' state/)
    assert.match(w, /Icon is 128x128, expected 256x256/)
    assert.doesNotMatch(w, /Icon is 256x256/)
    assert.match(w, /2 item\(s\); at least 5 expected/)
    assert.match(w, /has no 'duck' pose art yet/)
    assert.doesNotMatch(w, /no 'normal' state/)
    assert.doesNotMatch(w, /Visual asset has no 'pressed' state[^]*buttonLeft.*normal/)
  })

  it('empty slots are one export warning that skips optional and fallback-covered slots', () => {
    const { p, enc } = withSlots(undefined)
    const issues = lintEncounterAssetSlots(p, enc, 'encounter', { includeEmpty: true })
    assert.deepEqual(errors(issues), [])
    const w = warnings(issues)
    assert.equal(w.length, 1)
    assert.match(w[0], /Encounter 'Hover' has \d+ empty asset slot\(s\)/)
    assert.match(w[0], /road/)
    assert.doesNotMatch(w[0], /mentorPortrait/, 'optional slot is silent')
    assert.doesNotMatch(w[0], /laneMarking/, 'optional slot is silent')
    assert.doesNotMatch(w[0], /commFrame/, 'theme-slot fallback exists in the fixture')
    assert.match(w[0], /\+\d+ more/, 'long lists are truncated')
    assert.match(w[0], /shardSymbols \(2 of 5\+ shard symbol\(s\) via shards\[\]\.symbolAssetId\)/)
  })

  it('shard fallback that covers minCount clears the shardSymbols warning', () => {
    const { p, enc } = withSlots(undefined)
    for (let i = 4; i <= 8; i++) {
      p.shards.push({
        id: `sh-${i}`, gameId: 'game-a', name: `S${i}`, color: '#000000', padIndex: i, symbolAssetId: 'va-back1',
        collectedFlagId: 'f', lockedFlagId: 'f', schemaVersion: 1, createdAt: '', updatedAt: ''
      } as any)
    }
    p.encounters[0].lockInSetIds = undefined
    const w = warnings(lintEncounterAssetSlots(p, enc, 'encounter', { includeEmpty: true })).join('\n')
    assert.doesNotMatch(w, /shardSymbols/)
  })

  it('a module with no template never warns about empties and rejects slot keys', () => {
    const { p, enc } = withSlots({ road: { visualAssetId: 'va-road' } })
    p.games[0].settings!.modules = [{ id: 'hover_test', label: 'Hover', typeIds: ['minigame'], assetSlotSpecs: [] }]
    const issues = lintEncounterAssetSlots(p, enc, 'encounter', { includeEmpty: true })
    assert.equal(warnings(issues).length, 0)
    assert.match(errors(issues).join('\n'), /Unknown asset slot 'road'/)
  })
})

describe('fallback order and listing', () => {
  it('lock-in set order, else padIndex', () => {
    const p = assetSlotsTestPipeline()
    p.encounters[0].lockInSetIds = ['set-1']
    assert.deepEqual(resolveShardSymbolFallback(p, p.encounters[0]).map((s) => s.shardId), ['sh-b', 'sh-a'])
    p.encounters[0].lockInSetIds = undefined
    assert.deepEqual(resolveShardSymbolFallback(p, p.encounters[0]).map((s) => s.shardId), ['sh-a', 'sh-b', 'sh-c'])
    assert.equal(resolveShardSymbolFallback(p, p.encounters[0])[2].symbolAssetId, undefined)
  })
  it('describeEncounterSlots lists every spec in template order with fallback status', () => {
    const { p, enc } = withSlots({ road: { visualAssetId: 'va-road' } })
    const rows = describeEncounterSlots(p, enc)
    assert.equal(rows[0].spec.key, 'road')
    assert.equal(rows[0].empty, false)
    const comm = rows.find((r) => r.spec.key === 'commFrame')!
    assert.equal(comm.empty, true)
    assert.equal(comm.fallback?.ok, true)
    assert.equal(rows.find((r) => r.spec.key === 'heartsHud')!.fallback?.ok, false)
  })
})

describe('export shape and guards', () => {
  it('exportAssetSlots sorts keys, drops empties, keeps array order', () => {
    const out = exportAssetSlots({
      road: { visualAssetId: 'va-road' },
      backdrop: [
        { visualAssetId: 'va-back2', parallax: 0.9 },
        { visualAssetId: 'va-back1', parallax: 0.1 }
      ],
      buttonJump: { visualAssetId: 'va-btn', stateIds: [] },
      shardSymbols: [],
      rider: { characterId: 'char-rider', poses: { jump: 'jump', ride: 'ride' } },
      jump: { audioAssetId: 'aud-jump' }
    })!
    assert.deepEqual(Object.keys(out), ['backdrop', 'buttonJump', 'jump', 'rider', 'road'])
    assert.deepEqual((out.backdrop as any[]).map((i) => i.visualAssetId), ['va-back2', 'va-back1'])
    assert.deepEqual(Object.keys((out.backdrop as any[])[0]), ['parallax', 'visualAssetId'])
    assert.deepEqual(out.buttonJump, { visualAssetId: 'va-btn' })
    for (const v of Object.values(out)) {
      const rows = Array.isArray(v) ? v : [v]
      for (const r of rows) assert.deepEqual(Object.keys(r), Object.keys(r).sort(), 'canonical key order')
    }
    assert.deepEqual(Object.keys((out.rider as any).poses), ['jump', 'ride'])
    assert.equal(exportAssetSlots({}), undefined)
    assert.equal(exportAssetSlots({ shardSymbols: [] }), undefined)
    assert.equal(exportAssetSlots(undefined), undefined)
  })

  it('removal guards see slot bindings', () => {
    const { p } = withSlots({
      road: { visualAssetId: 'va-road' },
      buttonJump: { visualAssetId: 'va-btn', stateIds: ['st-pressed'] },
      jump: { audioAssetId: 'aud-jump' },
      rider: { characterId: 'char-rider', poses: {} },
      shardSymbols: [{ visualAssetId: 'va-back1', iconVisualAssetId: 'va-icon256' }]
    })
    assert.equal(collectEncounterSlotUsers(p, 'visual', 'va-road')[0].name, 'Hover slot road')
    assert.equal(collectEncounterSlotUsers(p, 'visual', 'va-icon256').length, 1, 'icon counts')
    assert.equal(collectEncounterSlotUsers(p, 'state', 'st-pressed').length, 1)
    assert.equal(collectEncounterSlotUsers(p, 'audio', 'aud-jump').length, 1)
    assert.equal(collectEncounterSlotUsers(p, 'character', 'char-rider').length, 1)
    assert.equal(collectEncounterSlotUsers(p, 'visual', 'va-back2').length, 0)
    assert.ok(collectAssetLayerUsage(p, 'va-road').labels.some((l) => l.includes('encounter Hover slot road')))
    assert.ok(collectAudioUsage(p, 'aud-jump').labels.some((l) => l.includes('encounter Hover slot jump')))
  })
})
