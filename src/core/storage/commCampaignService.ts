/**
 * Phase C: settings.commBoard, powers, play modes, and noise profiles.
 */
import type {
  CommBoardPad,
  CommBoardSettings,
  GamePower,
  NoiseProfile,
  NoiseStage,
  PlayMode
} from '@shared/types/assetPipeline'
import { RECORD_SCHEMA_VERSION } from '@shared/worldContent/validate'
import { errorMessages } from '@shared/worldContent/issues'
import {
  DEFAULT_PLAY_MODES,
  defaultPadsForBoard,
  ensureCommPadsFlag,
  ensurePowerFlag,
  findNoiseProfile,
  findPower,
  lintCommCampaign,
  normalizeCommBoardSettings,
  parseNoiseStages,
  powerFlagKey
} from '@shared/gameSettings/commCampaign'
import { getAssetPipeline, updateAssetPipeline } from './studioStorage'
import { requireGame } from './gameSettingsService'
import type { SlotCategoryWriteOptions } from './gameSettingsService'

function nowIso(): string {
  return new Date().toISOString()
}

function newId(): string {
  return globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `id-${Date.now().toString(36)}`
}

function throwCampaign(pipeline: Parameters<typeof lintCommCampaign>[0], gameId: string): void {
  const errors = lintCommCampaign(pipeline, gameId).filter((i) => i.level === 'error')
  if (errors.length) throw new Error(errorMessages(errors))
}

export async function setCommBoard(
  gameId: string,
  patch: { startingPadCount?: number; maxPadCount?: number; patternModes?: string[]; missFeedbackAudioStatic?: string },
  options?: SlotCategoryWriteOptions
): Promise<CommBoardSettings> {
  const pipeline = await getAssetPipeline(options?.dataDirOverride)
  const game = requireGame(pipeline, gameId)
  if (!game.settings) game.settings = { poseSlots: [], assetCategories: [], encounterTypes: [], modules: [] }
  const existing = game.settings.commBoard
  const startingPadCount = patch.startingPadCount ?? existing?.startingPadCount ?? 4
  const maxPadCount = patch.maxPadCount ?? existing?.maxPadCount ?? startingPadCount
  const { board, issues } = normalizeCommBoardSettings(
    {
      startingPadCount,
      maxPadCount,
      pads: defaultPadsForBoard(startingPadCount, maxPadCount, existing?.pads),
      powers: existing?.powers || [],
      patternModes: patch.patternModes ?? existing?.patternModes,
      missFeedbackAudio: patch.missFeedbackAudioStatic
        ? { static: patch.missFeedbackAudioStatic }
        : existing?.missFeedbackAudio
    },
    'settings.commBoard'
  )
  if (!board) throw new Error(issues[0]?.message || 'Invalid commBoard')
  game.settings.commBoard = board
  ensureCommPadsFlag(pipeline, gameId, board.startingPadCount)
  if (options?.dryRun) return board
  game.updatedAt = nowIso()
  await updateAssetPipeline(pipeline, options?.dataDirOverride)
  return board
}

export async function addCommBoardPad(
  gameId: string,
  input: { index: number; unlockedByDefault?: boolean; color?: string; toneAudioId?: string; unlocksOnSet?: string; unlocksOnToken?: string },
  options?: SlotCategoryWriteOptions
): Promise<CommBoardPad> {
  const pipeline = await getAssetPipeline(options?.dataDirOverride)
  const game = requireGame(pipeline, gameId)
  const board = game.settings?.commBoard
  if (!board) throw new Error('Set settings.commBoard first (startingPadCount / maxPadCount)')
  if (board.pads.some((p) => p.index === input.index)) throw new Error(`Pad index ${input.index} already exists`)
  const pad: CommBoardPad = {
    index: input.index,
    unlockedByDefault: Boolean(input.unlockedByDefault)
  }
  if (input.color) pad.color = input.color
  if (input.toneAudioId) pad.toneAudioId = input.toneAudioId
  if (input.unlocksOnSet) pad.unlocksOn = { setId: input.unlocksOnSet }
  if (input.unlocksOnToken) pad.unlocksOn = { tokenId: input.unlocksOnToken }
  board.pads.push(pad)
  board.pads.sort((a, b) => a.index - b.index)
  throwCampaign(pipeline, gameId)
  if (options?.dryRun) return pad
  game.updatedAt = nowIso()
  await updateAssetPipeline(pipeline, options?.dataDirOverride)
  return pad
}

export async function setPlayModes(
  gameId: string,
  modes: PlayMode[],
  options?: SlotCategoryWriteOptions
): Promise<PlayMode[]> {
  const pipeline = await getAssetPipeline(options?.dataDirOverride)
  const game = requireGame(pipeline, gameId)
  if (!game.settings) game.settings = { poseSlots: [], assetCategories: [], encounterTypes: [], modules: [] }
  game.settings.playModes = modes.length ? modes : DEFAULT_PLAY_MODES
  if (options?.dryRun) return game.settings.playModes
  game.updatedAt = nowIso()
  await updateAssetPipeline(pipeline, options?.dataDirOverride)
  return game.settings.playModes
}

export async function createPower(
  gameId: string,
  input: { key: string; name: string; description?: string; chargesPerEncounter?: number; behavior?: string; iconAssetId?: string; unlocksOnFlag?: string },
  options?: SlotCategoryWriteOptions
): Promise<GamePower> {
  const pipeline = await getAssetPipeline(options?.dataDirOverride)
  const game = requireGame(pipeline, gameId)
  if (!game.settings) game.settings = { poseSlots: [], assetCategories: [], encounterTypes: [], modules: [] }
  if (!game.settings.commBoard) {
    game.settings.commBoard = {
      startingPadCount: 4,
      maxPadCount: 4,
      pads: defaultPadsForBoard(4, 4),
      powers: []
    }
    ensureCommPadsFlag(pipeline, gameId, 4)
  }
  const key = String(input.key || '').trim()
  if (!key) throw new Error('Power key is required')
  if (game.settings.commBoard.powers.some((p) => p.key === key)) throw new Error(`Power key '${key}' is already used`)
  const now = nowIso()
  const power: GamePower = {
    id: newId(),
    gameId,
    key,
    name: String(input.name || key).trim(),
    chargesPerEncounter: input.chargesPerEncounter ?? 1,
    flagId: '',
    schemaVersion: RECORD_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now
  }
  if (input.description) power.description = input.description
  if (input.behavior) power.behavior = input.behavior
  if (input.iconAssetId) power.iconAssetId = input.iconAssetId
  if (input.unlocksOnFlag) power.unlocksOn = { flagId: input.unlocksOnFlag }
  const flag = ensurePowerFlag(pipeline, gameId, power)
  power.flagId = flag.id
  game.settings.commBoard.powers.push(power)
  if (options?.dryRun) return power
  game.updatedAt = now
  await updateAssetPipeline(pipeline, options?.dataDirOverride)
  return power
}

export async function listPowers(gameId: string, dataDir?: string): Promise<GamePower[]> {
  const pipeline = await getAssetPipeline(dataDir)
  const game = requireGame(pipeline, gameId)
  return game.settings?.commBoard?.powers || []
}

export async function createNoiseProfile(
  gameId: string,
  input: { key?: string; name: string; progressesOn?: string; stages?: NoiseStage[] },
  options?: SlotCategoryWriteOptions
): Promise<NoiseProfile> {
  const pipeline = await getAssetPipeline(options?.dataDirOverride)
  requireGame(pipeline, gameId)
  if (!pipeline.noiseProfiles) pipeline.noiseProfiles = []
  const now = nowIso()
  const profile: NoiseProfile = {
    id: newId(),
    gameId,
    name: String(input.name || '').trim(),
    stages: input.stages && input.stages.length ? input.stages : [{ index: 1 }],
    schemaVersion: RECORD_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now
  }
  if (input.key) profile.key = input.key
  if (input.progressesOn) profile.progressesOn = input.progressesOn
  if (options?.dryRun) return profile
  pipeline.noiseProfiles.push(profile)
  await updateAssetPipeline(pipeline, options?.dataDirOverride)
  return profile
}

export async function updateNoiseProfile(
  gameId: string,
  idOrKey: string,
  patch: { name?: string; key?: string; progressesOn?: string | null; stages?: NoiseStage[] },
  options?: SlotCategoryWriteOptions
): Promise<NoiseProfile> {
  const pipeline = await getAssetPipeline(options?.dataDirOverride)
  requireGame(pipeline, gameId)
  const profile = findNoiseProfile(pipeline, gameId, idOrKey)
  if (!profile) throw new Error(`Noise profile '${idOrKey}' was not found`)
  if (patch.name !== undefined) profile.name = String(patch.name).trim()
  if (patch.key !== undefined) {
    if (patch.key) profile.key = patch.key
    else delete profile.key
  }
  if (patch.progressesOn !== undefined) {
    if (patch.progressesOn) profile.progressesOn = patch.progressesOn
    else delete profile.progressesOn
  }
  if (patch.stages) profile.stages = patch.stages
  profile.updatedAt = nowIso()
  throwCampaign(pipeline, gameId)
  if (options?.dryRun) return profile
  await updateAssetPipeline(pipeline, options?.dataDirOverride)
  return profile
}

export async function listNoiseProfiles(gameId: string, dataDir?: string): Promise<NoiseProfile[]> {
  const pipeline = await getAssetPipeline(dataDir)
  requireGame(pipeline, gameId)
  return (pipeline.noiseProfiles || []).filter((p) => p.gameId === gameId)
}

export { findPower, powerFlagKey, parseNoiseStages }
