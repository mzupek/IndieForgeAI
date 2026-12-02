/**
 * Unit tests for stale-store pipeline merge.
 * Isolated (no I/O). Does not touch real studio data.
 * Run: npx tsx src/core/storage/pipelineMerge.test.ts
 */

import type { AssetPipelineProject, Storyboard } from '@shared/types/assetPipeline'
import {
  mergeAssetPipelinePreservingDisk,
  mergeCollectionById,
  pickNewerByUpdatedAt
} from './pipelineMerge'

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

function board(
  id: string,
  name: string,
  updatedAt: string,
  extras: Partial<Storyboard> = {}
): Storyboard {
  return {
    id,
    gameId: 'game-test',
    name,
    shotIds: extras.shotIds ?? [],
    sceneId: extras.sceneId,
    createdAt: extras.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt
  }
}

function pipeline(
  partial: Partial<AssetPipelineProject> & Pick<AssetPipelineProject, 'storyboards'>
): AssetPipelineProject {
  const now = '2026-01-01T00:00:00.000Z'
  return {
    schemaVersion: 2,
    id: 'studio',
    name: 'Studio',
    description: '',
    games: [],
    characters: [],
    poses: [],
    clips: [],
    scenePresets: [],
    scenes: [],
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
    createdAt: now,
    updatedAt: now,
    ...partial
  }
}

function main(): void {
  const older = '2026-11-01T00:00:00.000Z'
  const newer = '2026-11-27T20:00:00.000Z'

  const kept = pickNewerByUpdatedAt(
    { id: 'a', name: 'stale', updatedAt: older },
    { id: 'a', name: 'disk', updatedAt: newer }
  )
  assert(kept.name === 'disk', 'later updatedAt on disk wins')

  const tied = pickNewerByUpdatedAt(
    { id: 'a', name: 'incoming', updatedAt: older },
    { id: 'a', name: 'disk', updatedAt: older }
  )
  assert(tied.name === 'incoming', 'equal updatedAt prefers incoming')

  const collection = mergeCollectionById(
    [board('a', 'incoming-a', newer), board('c', 'incoming-c', newer)],
    [board('a', 'disk-a', older), board('b', 'disk-b', newer)]
  )
  assert(!!collection && collection.length === 3, 'union keeps disk-only and incoming-only')
  assert(collection![0].id === 'a' && collection![0].name === 'incoming-a', 'incoming order first; newer incoming wins')
  assert(collection![1].id === 'c', 'incoming-only follows')
  assert(collection![2].id === 'b' && collection![2].name === 'disk-b', 'disk-only appended')

  assert(mergeCollectionById(undefined, undefined) === undefined, 'both missing stays undefined')
  const diskOnly = mergeCollectionById(undefined, [board('b', 'disk-b', newer)])
  assert(!!diskOnly && diskOnly.length === 1 && diskOnly[0].id === 'b', 'undefined incoming keeps disk collection')

  const disk = pipeline({
    schemaVersion: 2,
    id: 'studio',
    name: 'Studio',
    description: 'disk',
    storyboards: [
      board('sb-1', 'Gate', older, { shotIds: ['sh-1', 'sh-2'] }),
      board('sb-2', 'Results', newer, { shotIds: ['sh-3'] }),
      board('sb-3', 'Intro', newer, { shotIds: [], sceneId: 'scene-intro' })
    ],
    scenes: [
      {
        id: 'scene-intro',
        gameId: 'game-test',
        name: 'Intro',
        description: '',
        cast: [],
        poseRefs: [],
        clipRefs: [],
        audioRefs: [],
        interactionHooks: [],
        attachedPresets: [],
        createdAt: newer,
        updatedAt: newer
      }
    ],
    storyCircles: [{ id: 'circle-1', gameId: 'game-test', updatedAt: newer } as never],
    updatedAt: newer
  })

  const incoming = pipeline({
    schemaVersion: 1,
    id: 'stale-studio',
    name: 'Stale Studio',
    description: 'stale',
    storyboards: [
      board('sb-1', 'Gate renamed', newer, { shotIds: ['sh-1', 'sh-2'] }),
      board('sb-2', 'Results stale', older, { shotIds: [] })
    ],
    // stale copy never learned about storyCircles or the new scene
    storyCircles: undefined,
    scenes: [],
    updatedAt: older
  })

  const merged = mergeAssetPipelinePreservingDisk(incoming, disk)

  assert(merged.schemaVersion === 2, 'schemaVersion stays on disk')
  assert(merged.id === 'studio', 'studio id stays on disk')
  assert(merged.storyboards.length === 3, 'disk-only storyboard is preserved')
  const byId = Object.fromEntries(merged.storyboards.map((sb) => [sb.id, sb]))
  assert(byId['sb-1'].name === 'Gate renamed', 'newer incoming update wins')
  assert(byId['sb-2'].shotIds.length === 1 && byId['sb-2'].shotIds[0] === 'sh-3', 'older incoming cannot drop disk shotIds')
  assert(byId['sb-3'].name === 'Intro' && byId['sb-3'].sceneId === 'scene-intro', 'new disk storyboard kept')
  assert((merged.storyCircles ?? []).length === 1, 'optional disk-only collection preserved')
  assert(merged.scenes.some((s) => s.id === 'scene-intro'), 'disk-only scene preserved')
  assert(merged.updatedAt === newer, 'pipeline updatedAt keeps later disk value')

  const added = mergeAssetPipelinePreservingDisk(
    pipeline({
      storyboards: [
        board('sb-1', 'Gate', older),
        board('sb-4', 'New in memory', newer)
      ]
    }),
    pipeline({
      storyboards: [board('sb-1', 'Gate', older)]
    })
  )
  assert(added.storyboards.some((sb) => sb.id === 'sb-4'), 'incoming-only storyboard is added')

  console.log('pipeline merge tests passed')
}

main()
