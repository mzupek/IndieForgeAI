/**
 * Studio-level storage - single source of truth for asset pipeline
 * Games, characters, and poses are stored at studio level, not per-project
 */

import { mkdir, readFile } from 'fs/promises'
import { join } from 'path'
import type { AssetPipelineProject, Font, Palette } from '@shared/types/assetPipeline'
import { getDataDir } from './dataDir'
import { scheduleStudioAutoCommit } from './studioAutoCommit'
import { withLock, atomicWriteFile } from './fileLock'
import { listProjects as listLegacyProjects } from './projectStorage'
import {
  STUDIO_SCHEMA_VERSION,
  type StudioFile,
  assertSupportedStudioSchema,
  effectiveSchemaVersion,
  emptyGameSettings,
  normalizeStudioInMemory,
  v1ReadOnlyMessage
} from '../../shared/studio/schema'
import {
  collectAssetLayerUsage,
  collectAssetStateLayerUsage,
  collectFontLayerUsage,
  collectPaletteLayerUsage,
  formatInUseError
} from '../../shared/storyboard/layerValidation'
import {
  collectStateBindingUsage,
  formatBindingInUseError
} from '../../shared/storyboard/eventValidation'
import {
  collectStateTimedKeyUsage,
  formatTimedKeyInUseError
} from '../../shared/storyboard/timedKeys'
import { assertKnownAssetCategory } from '../../shared/gameSettings/assetCategories'

export type StudioData = StudioFile

/**
 * Get studio file path (same directory as schema v1 backups)
 */
export function getStudioFilePath(dataDirOverride?: string): string {
  return join(getDataDir(dataDirOverride), 'studio.json')
}

/**
 * Initialize empty studio data structure
 */
function createEmptyStudioData(): StudioData {
  const now = new Date().toISOString()
  return {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    assetPipeline: {
      schemaVersion: STUDIO_SCHEMA_VERSION,
      id: 'studio',
      name: 'Studio',
      description: '',
      games: [],
      characters: [],
      poses: [],
      clips: [],
      scenePresets: [],
      scenes: [],
      storyboards: [],
      storyboardShots: [],
      exportProfiles: [],
      gameDefinitions: [],
      visualAssets: [],
      assetStates: [],
      fonts: [],
      palettes: [],
      eventDefinitions: [],
      eventBindings: [],
      audioAssets: [],
      worlds: [],
      stages: [],
      encounters: [],
      regions: [],
      enemies: [],
      attackTables: [],
      difficultyProfiles: [],
      flags: [],
      triggers: [],
      npcs: [],
      dialogues: [],
      storyCircles: [],
      revealTokens: [],
      shards: [],
      shardSets: [],
      createdAt: now,
      updatedAt: now
    },
    createdAt: now,
    updatedAt: now
  }
}

/**
 * Seed default games for a brand new studio.
 * GAME-SPECIFIC (flag): Neon Recall + Ring'Em Up. Keep as-is for step 1;
 * move to a seed file later. Do not add more titles here.
 */
function seedDefaultGames(studio: StudioData): void {
  const now = new Date().toISOString()
  studio.assetPipeline.games = [
    {
      id: 'game-neon-recall',
      name: 'Neon Recall',
      engine: 'unity',
      exportRoot: './exports/neon-recall',
      settings: emptyGameSettings(),
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'game-ring-em-up',
      name: "Ring'Em Up",
      engine: 'godot',
      exportRoot: './exports/ring-em-up',
      settings: emptyGameSettings(),
      createdAt: now,
      updatedAt: now
    }
  ]
}

/**
 * Migrate from per-project pipelines to single studio
 * Deduplicates games and merges characters/poses
 */
async function migrateFromProjects(dataDirOverride?: string): Promise<StudioData> {
  const studio = createEmptyStudioData()
  const projects = await listLegacyProjects(dataDirOverride)
  
  const seenGameIds = new Set<string>()
  const seenCharacterIds = new Set<string>()
  const seenPoseIds = new Set<string>()
  
  for (const project of projects) {
    if (!project.assetPipeline) continue
    
    // Merge games (dedupe by ID)
    for (const game of project.assetPipeline.games) {
      if (!seenGameIds.has(game.id)) {
        studio.assetPipeline.games.push(game)
        seenGameIds.add(game.id)
      }
    }
    
    // Merge characters (dedupe by ID)
    for (const character of project.assetPipeline.characters) {
      if (!seenCharacterIds.has(character.id)) {
        studio.assetPipeline.characters.push(character)
        seenCharacterIds.add(character.id)
      }
    }
    
    // Merge poses (dedupe by ID)
    for (const pose of project.assetPipeline.poses) {
      if (!seenPoseIds.has(pose.id)) {
        studio.assetPipeline.poses.push(pose)
        seenPoseIds.add(pose.id)
      }
    }
    
    // Merge clips, presets, profiles similarly
    for (const clip of project.assetPipeline.clips || []) {
      studio.assetPipeline.clips.push(clip)
    }
    for (const preset of project.assetPipeline.scenePresets || []) {
      studio.assetPipeline.scenePresets.push(preset)
    }
    for (const profile of project.assetPipeline.exportProfiles || []) {
      studio.assetPipeline.exportProfiles.push(profile)
    }
    for (const event of (project.assetPipeline as { eventDefinitions?: typeof studio.assetPipeline.eventDefinitions }).eventDefinitions || []) {
      studio.assetPipeline.eventDefinitions.push(event)
    }
    for (const binding of (project.assetPipeline as { eventBindings?: typeof studio.assetPipeline.eventBindings }).eventBindings || []) {
      studio.assetPipeline.eventBindings.push(binding)
    }
    for (const audio of (project.assetPipeline as { audioAssets?: typeof studio.assetPipeline.audioAssets }).audioAssets || []) {
      studio.assetPipeline.audioAssets.push(audio)
    }
  }
  
  return studio
}

function parseStudioJson(raw: string, filePath: string): StudioData {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new Error(
      `studio.json is not valid JSON (${filePath}): ${err instanceof Error ? err.message : String(err)}`
    )
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`studio.json must be an object: ${filePath}`)
  }
  const studio = parsed as StudioData
  assertSupportedStudioSchema(studio)
  return normalizeStudioInMemory(studio)
}

async function studioFromMissingFile(dataDirOverride?: string): Promise<StudioData> {
  const studio = await migrateFromProjects(dataDirOverride)
  if (studio.assetPipeline.games.length === 0) {
    seedDefaultGames(studio)
  }
  return normalizeStudioInMemory(studio)
}

/**
 * Read-only load. Never creates a lock, never mkdir, never writes.
 * In-memory backfill only (missing arrays, layer defaults). Use for list/show/export dry-run/migrate --dry-run.
 */
export async function readStudio(dataDirOverride?: string): Promise<StudioData> {
  const filePath = getStudioFilePath(dataDirOverride)
  try {
    const data = await readFile(filePath, 'utf-8')
    return parseStudioJson(data, filePath)
  } catch (err: unknown) {
    const code = (err as { code?: string }).code
    if (code === 'ENOENT') {
      return studioFromMissingFile(dataDirOverride)
    }
    throw err
  }
}

/**
 * Copy absolute shot background paths into studio storage. Write-path only
 * (runs during loadStudio / first write, not during readStudio).
 */
async function copyAbsoluteBackgrounds(studio: StudioData, dataDirOverride?: string): Promise<boolean> {
  let needsSave = false
  if (!studio.assetPipeline.storyboardShots) return false
  const { existsSync } = await import('fs')
  const { copyFile, mkdir: mkdirAsync } = await import('fs/promises')
  const { join: joinPath, basename: getBasename } = await import('path')

  for (const shot of studio.assetPipeline.storyboardShots) {
    if (shot.backgroundImage && typeof shot.backgroundImage === 'string') {
      const bgPath = shot.backgroundImage
      if (bgPath.startsWith('/') || /^[A-Za-z]:/.test(bgPath)) {
        try {
          if (existsSync(bgPath)) {
            const dataDir = getDataDir(dataDirOverride)
            const backgroundsDir = joinPath(dataDir, 'backgrounds')
            await mkdirAsync(backgroundsDir, { recursive: true })
            const filename = `${Date.now()}-${getBasename(bgPath)}`
            const destPath = joinPath(backgroundsDir, filename)
            await copyFile(bgPath, destPath)
            shot.backgroundImage = `backgrounds/${filename}`
            needsSave = true
          } else {
            shot.backgroundImage = undefined
            needsSave = true
          }
        } catch {
          shot.backgroundImage = undefined
          needsSave = true
        }
      }
    }
  }
  return needsSave
}

function assertAppCanWrite(studio: StudioData): void {
  assertSupportedStudioSchema(studio)
  const electron = typeof process.versions?.electron === 'string'
  const cli = process.env.FORGE_CLI === '1'
  if (electron && !cli && effectiveSchemaVersion(studio) < STUDIO_SCHEMA_VERSION) {
    throw new Error(v1ReadOnlyMessage())
  }
}

/**
 * Write-capable load. May create studio.json on first use and may persist
 * background-path copies. Does not bump schemaVersion (Matt runs `forge migrate`).
 */
export async function loadStudio(dataDirOverride?: string): Promise<StudioData> {
  const filePath = getStudioFilePath(dataDirOverride)
  const lockPath = `${filePath}.lock`

  await mkdir(getDataDir(dataDirOverride), { recursive: true })

  return withLock(lockPath, async () => {
    try {
      const data = await readFile(filePath, 'utf-8')
      const studio = parseStudioJson(data, filePath)
      const needsSave = await copyAbsoluteBackgrounds(studio, dataDirOverride)
      if (needsSave) {
        await saveStudioInternal(studio, dataDirOverride)
      }
      return studio
    } catch (err: unknown) {
      const code = (err as { code?: string }).code
      if (code === 'ENOENT') {
        const studio = await studioFromMissingFile(dataDirOverride)
        await saveStudioInternal(studio, dataDirOverride)
        return studio
      }
      throw err
    }
  })
}

/**
 * Internal save without lock (used by load when creating a new studio)
 */
async function saveStudioInternal(studio: StudioData, dataDirOverride?: string): Promise<void> {
  assertSupportedStudioSchema(studio)
  const filePath = getStudioFilePath(dataDirOverride)
  await mkdir(getDataDir(dataDirOverride), { recursive: true })
  studio.updatedAt = new Date().toISOString()
  const data = JSON.stringify(studio, null, 2)
  await atomicWriteFile(filePath, data)
  scheduleStudioAutoCommit(getDataDir(dataDirOverride))
}

/**
 * Save studio data
 */
export async function saveStudio(studio: StudioData, dataDirOverride?: string): Promise<void> {
  assertAppCanWrite(studio)
  const filePath = getStudioFilePath(dataDirOverride)
  const lockPath = `${filePath}.lock`

  await withLock(lockPath, async () => {
    await saveStudioInternal(studio, dataDirOverride)
  })
}

/**
 * Get asset pipeline (read-only: never writes studio.json).
 */
export async function getAssetPipeline(dataDirOverride?: string): Promise<AssetPipelineProject> {
  const studio = await readStudio(dataDirOverride)
  return studio.assetPipeline
}

/**
 * Update asset pipeline data
 */
export async function updateAssetPipeline(
  pipeline: AssetPipelineProject,
  dataDirOverride?: string
): Promise<void> {
  const studio = await loadStudio(dataDirOverride)
  studio.assetPipeline = pipeline
  await saveStudio(studio, dataDirOverride)
}

/**
 * P1: Visual Assets CRUD
 */

/**
 * Get visual assets for a game
 */
export async function getVisualAssets(gameId: string, dataDirOverride?: string): Promise<import('@shared/types/assetPipeline').VisualAsset[]> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  return (pipeline.visualAssets || []).filter(a => a.gameId === gameId)
}

/**
 * Get a single visual asset by ID
 */
export async function getVisualAsset(assetId: string, dataDirOverride?: string): Promise<import('@shared/types/assetPipeline').VisualAsset | undefined> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  return (pipeline.visualAssets || []).find(a => a.id === assetId)
}

/**
 * Add a new visual asset
 */
export async function addVisualAsset(asset: import('@shared/types/assetPipeline').VisualAsset, dataDirOverride?: string): Promise<void> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  const game = pipeline.games.find((g) => g.id === asset.gameId)
  if (!game) {
    throw new Error(`Game not found: ${asset.gameId}`)
  }
  asset.category = assertKnownAssetCategory(asset.category, game)
  if (!pipeline.visualAssets) pipeline.visualAssets = []
  pipeline.visualAssets.push(asset)
  await updateAssetPipeline(pipeline, dataDirOverride)
}

/**
 * Update an existing visual asset
 */
export async function updateVisualAsset(asset: import('@shared/types/assetPipeline').VisualAsset, dataDirOverride?: string): Promise<void> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  if (!pipeline.visualAssets) pipeline.visualAssets = []
  const index = pipeline.visualAssets.findIndex(a => a.id === asset.id)
  if (index === -1) {
    throw new Error(`Visual asset not found: ${asset.id}`)
  }
  
  // Guard: prevent changing gameId (cross-game modification)
  const existing = pipeline.visualAssets[index]
  if (existing.gameId !== asset.gameId) {
    throw new Error(`Cannot change gameId of asset '${asset.name}'. Cross-game moves are not allowed.`)
  }

  const game = pipeline.games.find((g) => g.id === asset.gameId)
  if (!game) {
    throw new Error(`Game not found: ${asset.gameId}`)
  }
  asset.category = assertKnownAssetCategory(asset.category, game)
  
  pipeline.visualAssets[index] = asset
  await updateAssetPipeline(pipeline, dataDirOverride)
}

/**
 * Delete a visual asset
 * Returns the count of cascade-deleted states
 */
export async function deleteVisualAsset(assetId: string, dataDirOverride?: string, force: boolean = false): Promise<{ statesDeleted: number }> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  if (!pipeline.visualAssets) pipeline.visualAssets = []
  if (!pipeline.assetStates) pipeline.assetStates = []
  
  // Check if asset exists
  const assetIndex = pipeline.visualAssets.findIndex(a => a.id === assetId)
  if (assetIndex === -1) {
    throw new Error(`Visual asset not found: ${assetId}`)
  }
  
  // P2: Check if asset is in use by any layer
  if (!force) {
    const usage = collectAssetLayerUsage(pipeline, assetId)
    if (usage.labels.length > 0) {
      const asset = pipeline.visualAssets[assetIndex]
      throw new Error(formatInUseError('asset', asset.name, usage.labels))
    }
  }
  
  // Remove asset
  pipeline.visualAssets.splice(assetIndex, 1)
  
  // Cascade delete owned states
  const statesBefore = pipeline.assetStates.length
  pipeline.assetStates = pipeline.assetStates.filter(s => s.assetId !== assetId)
  const statesDeleted = statesBefore - pipeline.assetStates.length
  
  await updateAssetPipeline(pipeline, dataDirOverride)
  
  return { statesDeleted }
}

/**
 * P1: Asset States CRUD
 */

/**
 * Get asset states for an asset
 */
export async function getAssetStates(assetId: string, dataDirOverride?: string): Promise<import('@shared/types/assetPipeline').AssetState[]> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  return (pipeline.assetStates || []).filter(s => s.assetId === assetId)
}

/**
 * Asset states whose parent visual asset belongs to the selected Game.
 * One pipeline read — used by Library grid previews.
 */
export async function getAssetStatesForGame(
  gameId: string,
  dataDirOverride?: string
): Promise<import('@shared/types/assetPipeline').AssetState[]> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  const ids = new Set(
    (pipeline.visualAssets || []).filter((a) => a.gameId === gameId).map((a) => a.id)
  )
  return (pipeline.assetStates || []).filter((s) => ids.has(s.assetId))
}

/**
 * Get a single asset state by ID
 */
export async function getAssetState(stateId: string, dataDirOverride?: string): Promise<import('@shared/types/assetPipeline').AssetState | undefined> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  return (pipeline.assetStates || []).find(s => s.id === stateId)
}

/**
 * Add a new asset state
 */
export async function addAssetState(state: import('@shared/types/assetPipeline').AssetState, dataDirOverride?: string): Promise<void> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  if (!pipeline.visualAssets) pipeline.visualAssets = []
  if (!pipeline.assetStates) pipeline.assetStates = []
  
  // Guard: validate parent asset exists
  const parentAsset = pipeline.visualAssets.find(a => a.id === state.assetId)
  if (!parentAsset) {
    throw new Error(`Cannot add state '${state.name}': parent asset '${state.assetId}' not found`)
  }
  
  pipeline.assetStates.push(state)
  await updateAssetPipeline(pipeline, dataDirOverride)
}

/**
 * Update an existing asset state
 */
export async function updateAssetState(state: import('@shared/types/assetPipeline').AssetState, dataDirOverride?: string): Promise<void> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  if (!pipeline.assetStates) pipeline.assetStates = []
  const index = pipeline.assetStates.findIndex(s => s.id === state.id)
  if (index === -1) {
    throw new Error(`Asset state not found: ${state.id}`)
  }
  
  // Guard: prevent changing assetId (cross-asset move)
  const existing = pipeline.assetStates[index]
  if (existing.assetId !== state.assetId) {
    throw new Error(`Cannot change assetId of state '${state.name}'. Cross-asset moves are not allowed.`)
  }
  
  pipeline.assetStates[index] = state
  await updateAssetPipeline(pipeline, dataDirOverride)
}

/**
 * Delete an asset state
 * Rejects if this is the asset's default state
 */
export async function deleteAssetState(stateId: string, dataDirOverride?: string, force: boolean = false): Promise<void> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  if (!pipeline.visualAssets) pipeline.visualAssets = []
  if (!pipeline.assetStates) pipeline.assetStates = []
  
  // Check if state exists
  const state = pipeline.assetStates.find(s => s.id === stateId)
  if (!state) {
    throw new Error(`Asset state not found: ${stateId}`)
  }
  
  // Check if this is the default state for its asset
  const asset = pipeline.visualAssets.find(a => a.id === state.assetId)
  if (asset && asset.defaultStateId === stateId) {
    throw new Error(`Cannot delete default state '${state.name}' for asset '${asset.name}'. Set a different default state first.`)
  }
  
  // P2: Check if state is in use by any layer
  if (!force) {
    const usage = collectAssetStateLayerUsage(pipeline, stateId)
    if (usage.labels.length > 0) {
      throw new Error(formatInUseError('state', state.name, usage.labels))
    }
    const bindingUsage = collectStateBindingUsage(pipeline, stateId)
    if (bindingUsage.labels.length > 0) {
      throw new Error(formatBindingInUseError('state', state.name, bindingUsage.labels))
    }
    const keyUsage = collectStateTimedKeyUsage(pipeline, stateId)
    if (keyUsage.labels.length > 0) {
      throw new Error(formatTimedKeyInUseError('state', state.name, keyUsage.labels))
    }
  }
  
  // Remove state
  pipeline.assetStates = pipeline.assetStates.filter(s => s.id !== stateId)
  
  await updateAssetPipeline(pipeline, dataDirOverride)
}

/**
 * P2: Fonts / palettes — resolution + in-use deletion only (no library UI).
 */
export async function getFonts(gameId: string, dataDirOverride?: string): Promise<Font[]> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  return (pipeline.fonts || []).filter((f) => f.gameId === gameId)
}

export async function getPalettes(gameId: string, dataDirOverride?: string): Promise<Palette[]> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  return (pipeline.palettes || []).filter((p) => p.gameId === gameId)
}

export async function deleteFont(fontId: string, dataDirOverride?: string): Promise<void> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  if (!pipeline.fonts) pipeline.fonts = []
  const font = pipeline.fonts.find((f) => f.id === fontId)
  if (!font) {
    throw new Error(`Font not found: ${fontId}`)
  }
  const usage = collectFontLayerUsage(pipeline, fontId)
  if (usage.labels.length > 0) {
    throw new Error(formatInUseError('font', font.name, usage.labels))
  }
  pipeline.fonts = pipeline.fonts.filter((f) => f.id !== fontId)
  await updateAssetPipeline(pipeline, dataDirOverride)
}

export async function deletePalette(paletteId: string, dataDirOverride?: string): Promise<void> {
  const pipeline = await getAssetPipeline(dataDirOverride)
  if (!pipeline.palettes) pipeline.palettes = []
  const palette = pipeline.palettes.find((p) => p.id === paletteId)
  if (!palette) {
    throw new Error(`Palette not found: ${paletteId}`)
  }
  const usage = collectPaletteLayerUsage(pipeline, paletteId)
  if (usage.labels.length > 0) {
    throw new Error(formatInUseError('palette', palette.name, usage.labels))
  }
  pipeline.palettes = pipeline.palettes.filter((p) => p.id !== paletteId)
  await updateAssetPipeline(pipeline, dataDirOverride)
}
