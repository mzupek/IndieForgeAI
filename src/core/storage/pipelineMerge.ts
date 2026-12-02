/**
 * Merge a caller-supplied asset pipeline with the on-disk pipeline so a
 * stale full-pipeline save cannot drop records created on disk after the
 * in-memory copy was loaded.
 *
 * Collections are unioned by `id`. Disk-only records are kept.
 * Incoming-only records are added (incoming order, then disk-only).
 * For the same id, the later `updatedAt` wins; ties prefer incoming.
 * schemaVersion and studio identity stay on the disk values when present.
 */

import type { AssetPipelineProject } from '@shared/types/assetPipeline'

export const PIPELINE_COLLECTION_KEYS = [
  'games',
  'characters',
  'poses',
  'clips',
  'scenePresets',
  'scenes',
  'storyboards',
  'storyboardShots',
  'exportProfiles',
  'gameDefinitions',
  'visualAssets',
  'assetStates',
  'fonts',
  'palettes',
  'eventDefinitions',
  'eventBindings',
  'audioAssets',
  'worlds',
  'stages',
  'encounters',
  'regions',
  'enemies',
  'attackTables',
  'difficultyProfiles',
  'flags',
  'triggers',
  'npcs',
  'dialogues',
  'storyCircles',
  'revealTokens',
  'shards',
  'shardSets'
] as const

export type PipelineCollectionKey = (typeof PIPELINE_COLLECTION_KEYS)[number]

type Identified = { id: string; updatedAt?: string }

export function pickNewerByUpdatedAt<T extends Identified>(incoming: T, disk: T): T {
  const incomingAt = incoming.updatedAt ?? ''
  const diskAt = disk.updatedAt ?? ''
  return diskAt > incomingAt ? disk : incoming
}

export function mergeCollectionById<T extends Identified>(
  incoming: T[] | undefined,
  disk: T[] | undefined
): T[] | undefined {
  if (incoming == null && disk == null) return undefined
  const incomingArr = incoming ?? []
  const diskArr = disk ?? []
  const diskById = new Map(diskArr.map((item) => [item.id, item]))
  const incomingIds = new Set(incomingArr.map((item) => item.id))
  const merged: T[] = incomingArr.map((item) => {
    const fromDisk = diskById.get(item.id)
    return fromDisk ? pickNewerByUpdatedAt(item, fromDisk) : item
  })
  for (const item of diskArr) {
    if (!incomingIds.has(item.id)) merged.push(item)
  }
  return merged
}

export function mergeAssetPipelinePreservingDisk(
  incoming: AssetPipelineProject,
  disk: AssetPipelineProject
): AssetPipelineProject {
  const merged: AssetPipelineProject = { ...disk, ...incoming }
  merged.schemaVersion = disk.schemaVersion ?? incoming.schemaVersion
  merged.id = disk.id ?? incoming.id
  merged.createdAt = disk.createdAt ?? incoming.createdAt
  for (const key of PIPELINE_COLLECTION_KEYS) {
    const value = mergeCollectionById(
      incoming[key] as Identified[] | undefined,
      disk[key] as Identified[] | undefined
    )
    if (value === undefined) {
      delete (merged as unknown as Record<string, unknown>)[key]
    } else {
      ;(merged as unknown as Record<string, unknown>)[key] = value
    }
  }
  const incomingUpdated = incoming.updatedAt ?? ''
  const diskUpdated = disk.updatedAt ?? ''
  merged.updatedAt = diskUpdated > incomingUpdated ? disk.updatedAt : incoming.updatedAt
  return merged
}
