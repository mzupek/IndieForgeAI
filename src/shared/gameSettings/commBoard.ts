/**
 * comm_board puzzle module, hover lock-in chain, pattern spec, and miss-life lints.
 * Game-agnostic. No enemy. noiseProfileId and powers stay out of this module.
 */

import type {
  AssetPipelineProject,
  CommPatternRound,
  CommPatternSpec,
  DifficultyProfile,
  Effect,
  Encounter,
  Game,
  GameEncounterModule,
  GameShard,
  ModuleParamSpec,
  PatternSequenceSource,
  ShardSet
} from '../types/assetPipeline'
import { errorIssue, warningIssue, type ContentIssue } from '../worldContent/issues'
import { findRecord } from '../story/conditions'
import { collectGrantShardIds, shardSetsOf, shardsOf } from '../story/shards'

export const COMM_BOARD_MODULE_ID = 'comm_board'
export const HOVER_TEST_MODULE_ID = 'hover_test'
export const BUILTIN_PATTERN_MODES = ['normal', 'reverse'] as const
export const PATTERN_SEQUENCE_SOURCES: PatternSequenceSource[] = ['authored', 'randomized']
export const EXPECTED_MISS_DAMAGES = [10, 20] as const
export const MISS_DAMAGE_MULTIPLE = 10
export const DEFAULT_MISS_FEEDBACK = 'static'

export const COMM_BOARD_PARAM_SPECS: ModuleParamSpec[] = [
  { key: 'padCount', type: 'int', min: 4, default: 4, required: true },
  { key: 'sequenceLengths', type: 'intList', required: true },
  { key: 'playbackStepSec', type: 'float', min: 0 },
  { key: 'missSpendsLife', type: 'bool', default: true },
  { key: 'missDamage', type: 'int', min: 0, default: 10, required: true },
  { key: 'missFeedback', type: 'enum', options: [DEFAULT_MISS_FEEDBACK], default: DEFAULT_MISS_FEEDBACK },
  { key: 'retryAttempts', type: 'int', min: 1 }
]

export function isCommBoardModule(moduleId: string | undefined): boolean {
  return String(moduleId || '').trim() === COMM_BOARD_MODULE_ID
}

export function isHoverTestModule(moduleId: string | undefined): boolean {
  return String(moduleId || '').trim() === HOVER_TEST_MODULE_ID
}

export function patternModesOf(game: Game | undefined): string[] {
  const extra = (game?.settings as { commBoard?: { patternModes?: string[] } } | undefined)?.commBoard
    ?.patternModes
  const modes = new Set<string>(BUILTIN_PATTERN_MODES)
  for (const mode of extra || []) {
    const t = String(mode || '').trim()
    if (t) modes.add(t)
  }
  return [...modes]
}

export function missFeedbackModesOf(game: Game | undefined): string[] {
  const extra = (game?.settings as { commBoard?: { missFeedbackModes?: string[] } } | undefined)?.commBoard
    ?.missFeedbackModes
  const modes = new Set<string>([DEFAULT_MISS_FEEDBACK])
  for (const mode of extra || []) {
    const t = String(mode || '').trim()
    if (t) modes.add(t)
  }
  return [...modes]
}

export function applyCommBoardModuleDefaults(mod: GameEncounterModule): GameEncounterModule {
  if (!isCommBoardModule(mod.id)) return mod
  const next: GameEncounterModule = { ...mod }
  if (!next.winConditions || next.winConditions.length === 0) next.winConditions = ['sequence']
  if (!next.paramSpecs || next.paramSpecs.length === 0) next.paramSpecs = COMM_BOARD_PARAM_SPECS.map((s) => ({ ...s }))
  return next
}

export function lintCommBoardModule(mod: GameEncounterModule, path = `modules.${mod.id}`): ContentIssue[] {
  if (!isCommBoardModule(mod.id)) return []
  const issues: ContentIssue[] = []
  if (!mod.typeIds.includes('puzzle')) {
    issues.push(errorIssue(`${path}.typeIds`, 'comm_board typeIds must include puzzle'))
  }
  const extra = mod.typeIds.filter((t) => t !== 'puzzle')
  if (extra.length) {
    issues.push(errorIssue(`${path}.typeIds`, `comm_board cannot include typeIds other than puzzle (${extra.join(', ')})`))
  }
  return issues
}

function asRecord(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return raw as Record<string, unknown>
}

function intList(raw: unknown): number[] | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return undefined
    if (trimmed.startsWith('[')) {
      try {
        return intList(JSON.parse(trimmed))
      } catch {
        return undefined
      }
    }
    return trimmed.split(',').map((s) => Number(s.trim()))
  }
  if (!Array.isArray(raw)) return undefined
  return raw.map((n) => Number(n))
}

export function parseCommPatternSpec(raw: unknown, path: string, issues: ContentIssue[]): CommPatternSpec | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  const obj = asRecord(raw)
  if (!obj) {
    issues.push(errorIssue(path, 'pattern must be a CommPatternSpec object'))
    return undefined
  }
  const rounds = Number(obj.rounds)
  const spec: CommPatternSpec = { rounds: Number.isFinite(rounds) ? rounds : 0 }
  const defVar = String(obj.defaultVariation ?? '').trim()
  if (defVar) spec.defaultVariation = defVar
  const defSrc = String(obj.defaultSequenceSource ?? '').trim()
  if (defSrc === 'authored' || defSrc === 'randomized') spec.defaultSequenceSource = defSrc
  else if (defSrc) issues.push(errorIssue(`${path}.defaultSequenceSource`, "defaultSequenceSource must be 'authored' or 'randomized'"))
  if (obj.roundsSpec !== undefined) {
    if (!Array.isArray(obj.roundsSpec)) {
      issues.push(errorIssue(`${path}.roundsSpec`, 'roundsSpec must be an array'))
    } else {
      const rows: CommPatternRound[] = []
      for (let i = 0; i < obj.roundsSpec.length; i++) {
        const row = asRecord(obj.roundsSpec[i])
        if (!row) {
          issues.push(errorIssue(`${path}.roundsSpec[${i}]`, 'round must be an object'))
          continue
        }
        const index = Number(row.index)
        const next: CommPatternRound = { index: Number.isFinite(index) ? index : 0 }
        const variation = String(row.variation ?? '').trim()
        if (variation) next.variation = variation
        const src = String(row.sequenceSource ?? '').trim()
        if (src === 'authored' || src === 'randomized') next.sequenceSource = src
        else if (src) {
          issues.push(errorIssue(`${path}.roundsSpec[${i}].sequenceSource`, "sequenceSource must be 'authored' or 'randomized'"))
        }
        if (row.sequence !== undefined) {
          const seq = intList(row.sequence)
          if (!seq || seq.some((n) => !Number.isInteger(n))) {
            issues.push(errorIssue(`${path}.roundsSpec[${i}].sequence`, 'sequence must be an int[] of 1-based pad indexes'))
          } else {
            next.sequence = seq
          }
        }
        rows.push(next)
      }
      spec.roundsSpec = rows
    }
  }
  return spec
}

export function tuningParamsOf(
  pipeline: AssetPipelineProject,
  encounter: Encounter
): Record<string, number | string | boolean | number[]> {
  const raw = String(encounter.tuningProfileId || '').trim()
  if (!raw) return {}
  const def = (pipeline.gameDefinitions || []).find((d) => d.gameId === encounter.gameId)
  const profile = (def?.tuningProfiles || []).find((p) => p.id === raw || p.name === raw)
  return (profile?.params || {}) as Record<string, number | string | boolean | number[]>
}

function paramNumber(params: Record<string, unknown>, key: string): number | undefined {
  const raw = params[key]
  if (raw === undefined || raw === null || raw === '') return undefined
  const n = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(n) ? n : undefined
}

function paramBool(params: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const raw = params[key]
  if (raw === undefined || raw === null || raw === '') return fallback
  if (typeof raw === 'boolean') return raw
  const t = String(raw).trim().toLowerCase()
  if (t === 'true' || t === '1') return true
  if (t === 'false' || t === '0') return false
  return fallback
}

export function lintMissDamageValue(value: unknown, path: string, required: boolean): ContentIssue[] {
  const issues: ContentIssue[] = []
  if (value === undefined || value === null || value === '') {
    if (required) issues.push(errorIssue(path, 'missDamage is required when missSpendsLife is true and must be a multiple of 10'))
    return issues
  }
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n) || n < 0 || n % MISS_DAMAGE_MULTIPLE !== 0) {
    issues.push(errorIssue(path, 'missDamage must be an integer >= 0 and a multiple of 10'))
    return issues
  }
  if (!(EXPECTED_MISS_DAMAGES as readonly number[]).includes(n)) {
    issues.push(warningIssue(path, `missDamage ${n} is a multiple of 10 but expected 10 or 20`))
  }
  return issues
}

export function lintRetryAttempts(value: unknown, path: string): ContentIssue[] {
  if (value === undefined || value === null || value === '') return []
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n) || n < 1) {
    return [errorIssue(path, 'retryAttempts must be an integer >= 1, or omitted for unlimited')]
  }
  return []
}

export function implicitGrantShardIds(pipeline: AssetPipelineProject, encounter: Encounter): GameShard[] {
  const granted: GameShard[] = []
  const seen = new Set<string>()
  for (const setId of encounter.lockInSetIds || []) {
    const set = findRecord(pipeline.shardSets || [], setId, encounter.gameId)
    if (!set) continue
    for (const shardId of set.shardIds || []) {
      const shard = findRecord(pipeline.shards || [], shardId, encounter.gameId)
      if (shard && !seen.has(shard.id)) {
        seen.add(shard.id)
        granted.push(shard)
      }
    }
  }
  return granted
}

function collectAllGrantShardIds(pipeline: AssetPipelineProject, gameId: string): { shardId: string; path: string }[] {
  const out: { shardId: string; path: string }[] = []
  const add = (effects: Effect[] | undefined, path: string) => {
    const ids = new Set<string>()
    collectGrantShardIds(effects, ids)
    for (const id of ids) out.push({ shardId: id, path })
  }
  for (const enc of pipeline.encounters || []) {
    if (enc.gameId !== gameId) continue
    const base = `encounters.${enc.key || enc.id}`
    add(enc.onWin, `${base}.onWin`)
    add(enc.onLose, `${base}.onLose`)
  }
  for (const set of shardSetsOf(pipeline, gameId)) {
    add(set.onLockIn, `shardSets.${set.key || set.id}.onLockIn`)
  }
  for (const trigger of pipeline.triggers || []) {
    if (trigger.gameId !== gameId) continue
    add(trigger.effects, `triggers.${trigger.key || trigger.id}.effects`)
  }
  for (const dialogue of pipeline.dialogues || []) {
    if (dialogue.gameId !== gameId) continue
    for (const node of dialogue.nodes || []) {
      const base = `dialogues.${dialogue.key || dialogue.id}.nodes.${node.id}`
      add(node.effects, `${base}.effects`)
      for (const choice of node.choices || []) {
        add(choice.effects, `${base}.choices.${choice.id}.effects`)
      }
    }
  }
  return out
}

export function lintDualGrant(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const implicit = new Map<string, string>()
  for (const enc of pipeline.encounters || []) {
    if (enc.gameId !== gameId || !enc.lockInSetIds?.length) continue
    for (const shard of implicitGrantShardIds(pipeline, enc)) {
      implicit.set(shard.id, `encounters.${enc.key || enc.id}.lockInSetIds`)
    }
  }
  if (implicit.size === 0) return issues
  for (const { shardId, path } of collectAllGrantShardIds(pipeline, gameId)) {
    const shard = findRecord(pipeline.shards || [], shardId, gameId)
    const id = shard?.id || shardId
    const hoverPath = implicit.get(id)
    if (!hoverPath) continue
    issues.push(
      errorIssue(
        path,
        `Shard '${shard?.name || shardId}' is granted by grantShard and also implicitly granted by hover ${hoverPath}`
      )
    )
  }
  return issues
}

function commPadsOf(game: Game | undefined): { index: number }[] | undefined {
  const pads = (game?.settings as { commBoard?: { pads?: { index: number }[] } } | undefined)?.commBoard?.pads
  return pads
}

function padIndexAllowed(
  pad: number,
  padCount: number | undefined,
  pads: { index: number }[] | undefined
): boolean {
  if (!Number.isInteger(pad) || pad < 1) return false
  if (pads && pads.length) return pads.some((p) => p.index === pad)
  if (padCount !== undefined) return pad <= padCount
  return true
}

function sequenceLengthsFromSets(pipeline: AssetPipelineProject, gameId: string, setIds: string[]): number[] {
  const lengths: number[] = []
  for (const id of setIds) {
    const set = findRecord(pipeline.shardSets || [], id, gameId)
    lengths.push(set?.sequenceLength ?? 0)
  }
  return lengths
}

export function validateCommPatternSpec(
  pipeline: AssetPipelineProject,
  encounter: Encounter,
  spec: CommPatternSpec,
  path: string,
  roundLength: (index: number) => number | undefined,
  padCount: number | undefined
): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === encounter.gameId)
  if (!Number.isInteger(spec.rounds) || spec.rounds < 1) {
    issues.push(errorIssue(`${path}.rounds`, 'pattern.rounds must be an integer >= 1'))
  }
  const modes = patternModesOf(game)
  const defaultVar = spec.defaultVariation || 'normal'
  if (!modes.includes(defaultVar)) {
    issues.push(errorIssue(`${path}.defaultVariation`, `variation '${defaultVar}' is not normal, reverse, or listed in patternModes`))
  }
  const seen = new Set<number>()
  for (const row of spec.roundsSpec || []) {
    if (!Number.isInteger(row.index) || row.index < 1 || (spec.rounds >= 1 && row.index > spec.rounds)) {
      issues.push(errorIssue(`${path}.roundsSpec`, `roundsSpec.index ${row.index} must be in 1..${spec.rounds || '?'}`))
    } else if (seen.has(row.index)) {
      issues.push(errorIssue(`${path}.roundsSpec`, `roundsSpec.index ${row.index} is duplicated`))
    } else {
      seen.add(row.index)
    }
    const variation = row.variation || defaultVar
    if (!modes.includes(variation)) {
      issues.push(
        errorIssue(`${path}.roundsSpec[${row.index}].variation`, `variation '${variation}' is not normal, reverse, or listed in patternModes`)
      )
    }
    if (row.sequence) {
      const len = roundLength(row.index)
      if (len !== undefined && row.sequence.length !== len) {
        issues.push(
          errorIssue(
            `${path}.roundsSpec[${row.index}].sequence`,
            `sequence length ${row.sequence.length} must equal this round's length ${len}`
          )
        )
      }
      const pads = commPadsOf(game)
      for (let i = 0; i < row.sequence.length; i++) {
        const pad = row.sequence[i]!
        if (!padIndexAllowed(pad, padCount, pads)) {
          issues.push(
            errorIssue(
              `${path}.roundsSpec[${row.index}].sequence[${i}]`,
              `pad index ${pad} is not a 1-based pad on the board`
            )
          )
        }
      }
    }
  }
  return issues
}

export function lintCommBoardEncounter(
  pipeline: AssetPipelineProject,
  encounter: Encounter,
  path = `encounters.${encounter.key || encounter.id}`
): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === encounter.gameId)
  const mod = (game?.settings?.modules || []).find((m) => m.id === encounter.moduleId)
  const params = tuningParamsOf(pipeline, encounter)

  if (mod && isCommBoardModule(mod.id)) {
    issues.push(...lintCommBoardModule(mod, `modules.${mod.id}`))
    if (encounter.enemies && encounter.enemies.length > 0) {
      issues.push(errorIssue(`${path}.enemies`, 'comm_board encounters cannot have enemies'))
    }
    // attack table via enemies already covered; also flag a leftover attackTableId if present
    const padCount = paramNumber(params, 'padCount')
    const lengths = intList(params.sequenceLengths)
    if (padCount === undefined) {
      issues.push(errorIssue(`${path}.params.padCount`, 'Required param padCount is missing or padCount < 4'))
    } else if (!Number.isInteger(padCount) || padCount < 4) {
      issues.push(errorIssue(`${path}.params.padCount`, 'padCount must be an integer >= 4'))
    }
    if (lengths === undefined && !encounter.lockInSetIds?.length) {
      issues.push(errorIssue(`${path}.params.sequenceLengths`, 'Required param sequenceLengths is missing'))
    } else if (lengths && lengths.some((n) => !Number.isInteger(n) || n < 1)) {
      issues.push(errorIssue(`${path}.params.sequenceLengths`, 'sequenceLengths must be integers >= 1'))
    }
    const spendsLife = paramBool(params, 'missSpendsLife', true)
    issues.push(...lintMissDamageValue(params.missDamage, `${path}.params.missDamage`, spendsLife))
    const feedback = params.missFeedback
    if (feedback === undefined || feedback === null || feedback === '') {
      issues.push(warningIssue(`${path}.params.missFeedback`, 'missFeedback is missing; export will stamp static'))
    } else if (!missFeedbackModesOf(game).includes(String(feedback))) {
      issues.push(errorIssue(`${path}.params.missFeedback`, `missFeedback '${feedback}' is not static or an authored extension`))
    }
    issues.push(...lintRetryAttempts(params.retryAttempts, `${path}.params.retryAttempts`))

    if (encounter.pattern) {
      const roundLength = (index: number): number | undefined => {
        if (lengths && lengths[index - 1] !== undefined) return lengths[index - 1]
        if (lengths && lengths.length === 1) return lengths[0]
        return undefined
      }
      issues.push(
        ...validateCommPatternSpec(pipeline, encounter, encounter.pattern, `${path}.pattern`, roundLength, padCount)
      )
    }
  }

  if (encounter.lockInEncounterId || (encounter.lockInSetIds && encounter.lockInSetIds.length)) {
    const lockId = String(encounter.lockInEncounterId || '').trim()
    if (!lockId) {
      issues.push(errorIssue(`${path}.lockInEncounterId`, 'lockInEncounterId is required when lockInSetIds is set'))
    } else {
      const target = findRecord(pipeline.encounters || [], lockId, encounter.gameId)
      if (!target) {
        issues.push(errorIssue(`${path}.lockInEncounterId`, `lockInEncounterId '${lockId}' was not found`))
      } else if (!isCommBoardModule(target.moduleId)) {
        issues.push(errorIssue(`${path}.lockInEncounterId`, 'lockInEncounterId must point at a comm_board encounter'))
      }
    }
    const setIds = encounter.lockInSetIds || []
    if (setIds.length === 0) {
      issues.push(errorIssue(`${path}.lockInSetIds`, 'lockInSetIds cannot be empty when a lock-in encounter is set'))
    }
    for (let i = 0; i < setIds.length; i++) {
      const set = findRecord(pipeline.shardSets || [], setIds[i]!, encounter.gameId)
      if (!set) {
        issues.push(errorIssue(`${path}.lockInSetIds[${i}]`, `Shard set '${setIds[i]}' was not found`))
        continue
      }
      if (set.major) {
        // hover lock-in sets should be non-major; warning if they grant tokens is handled below
      }
    }
    const hoverLengths = sequenceLengthsFromSets(pipeline, encounter.gameId, setIds)
    const commTarget = lockId ? findRecord(pipeline.encounters || [], lockId, encounter.gameId) : undefined
    if (commTarget && isCommBoardModule(commTarget.moduleId)) {
      const commParams = tuningParamsOf(pipeline, commTarget)
      const standalone = intList(commParams.sequenceLengths)
      if (standalone && standalone.length && hoverLengths.length && standalone.join(',') !== hoverLengths.join(',')) {
        issues.push(
          warningIssue(
            `${path}.lockInSetIds`,
            'Hover sequenceLengths disagrees with the listed sets’ sequenceLengths'
          )
        )
      }
    }
    if (isHoverTestModule(encounter.moduleId)) {
      const lanes = paramNumber(params, 'lanes')
      if (lanes !== undefined && setIds.length > 0 && lanes === setIds.length) {
        issues.push(
          errorIssue(
            `${path}.params.lanes`,
            'hover_test.lanes is the ride lane count, not the hover run count; use lockInSetIds for runs'
          )
        )
      }
    }
  }

  const forbiddenKeys = ['lockInSetIds', 'lockInEncounterId']
  for (const key of forbiddenKeys) {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      issues.push(errorIssue(`${path}.params.${key}`, `${key} is an encounter field, not a module param`))
    }
  }

  return issues
}

export function lintHoverLockInRewards(
  pipeline: AssetPipelineProject,
  encounter: Encounter,
  path: string
): ContentIssue[] {
  const issues: ContentIssue[] = []
  if (!encounter.lockInSetIds?.length) return issues
  const hasTokenOrHeart = (effects: Effect[] | undefined) =>
    (effects || []).some((e) => 'grantRevealToken' in e || 'addHeartContainer' in e)
  if (hasTokenOrHeart(encounter.onWin)) {
    issues.push(
      warningIssue(`${path}.onWin`, 'Hover lock-in onWin should not grant a reveal token or heart (Gate fragment stays on the Gate trigger)')
    )
  }
  for (const setId of encounter.lockInSetIds) {
    const set = findRecord(pipeline.shardSets || [], setId, encounter.gameId)
    if (!set) continue
    if (set.major === false && hasTokenOrHeart(set.onLockIn)) {
      issues.push(
        warningIssue(
          `shardSets.${set.key || set.id}.onLockIn`,
          'non-major set should not grant a reveal token or heart'
        )
      )
    }
  }
  return issues
}

export function lintDifficultyMissDamage(profile: DifficultyProfile, path: string): ContentIssue[] {
  if (profile.missDamage === undefined) return []
  return lintMissDamageValue(profile.missDamage, `${path}.missDamage`, false)
}

export function lintCommBoardAndChains(pipeline: AssetPipelineProject, gameId: string): ContentIssue[] {
  const issues: ContentIssue[] = []
  const game = (pipeline.games || []).find((g) => g.id === gameId)
  for (const mod of game?.settings?.modules || []) {
    issues.push(...lintCommBoardModule(mod))
    for (const spec of mod.paramSpecs || []) {
      if (spec.key === 'lockInSetIds' || spec.key === 'lockInEncounterId') {
        issues.push(errorIssue(`modules.${mod.id}.paramSpecs.${spec.key}`, `${spec.key} is an encounter field, not a module paramSpec`))
      }
    }
  }
  for (const enc of pipeline.encounters || []) {
    if (enc.gameId !== gameId) continue
    const path = `encounters.${enc.key || enc.id}`
    issues.push(...lintCommBoardEncounter(pipeline, enc, path))
    issues.push(...lintHoverLockInRewards(pipeline, enc, path))
  }
  for (const profile of pipeline.difficultyProfiles || []) {
    if (profile.gameId !== gameId) continue
    issues.push(...lintDifficultyMissDamage(profile, `difficultyProfiles.${profile.key || profile.id}`))
  }
  issues.push(...lintDualGrant(pipeline, gameId))
  return issues
}

export function stampCommBoardExportFields(
  pipeline: AssetPipelineProject,
  encounter: Encounter
): Encounter & { missDamage?: number; missFeedback?: string; missSpendsLife?: boolean; retryAttempts?: number } {
  const out: Encounter & {
    missDamage?: number
    missFeedback?: string
    missSpendsLife?: boolean
    retryAttempts?: number
  } = { ...encounter }
  if (!isCommBoardModule(encounter.moduleId) && !encounter.lockInSetIds?.length) return out
  const params = tuningParamsOf(pipeline, encounter)
  if (isCommBoardModule(encounter.moduleId)) {
    const spends = paramBool(params, 'missSpendsLife', true)
    out.missSpendsLife = spends
    const damage = paramNumber(params, 'missDamage')
    if (damage !== undefined) out.missDamage = damage
    const feedback = params.missFeedback
    out.missFeedback = feedback !== undefined && feedback !== null && String(feedback).trim()
      ? String(feedback)
      : DEFAULT_MISS_FEEDBACK
    const retry = paramNumber(params, 'retryAttempts')
    if (retry !== undefined) out.retryAttempts = retry
  }
  return out
}

