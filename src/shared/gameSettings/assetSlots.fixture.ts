/**
 * Test-only pipeline for encounter asset slot tests. Generic names, no studio data.
 */

import type { AssetPipelineProject, Encounter, GameShard } from '../types/assetPipeline'

const now = '2026-01-01T00:00:00.000Z'

export type AssetSlotsTestPipeline = AssetPipelineProject & { encounters: Encounter[]; shards: GameShard[] }

export function assetSlotsTestPipeline(): AssetSlotsTestPipeline {
  const visual = (id: string, name: string, gameId = 'game-a', extra: Record<string, unknown> = {}) => ({
    id, gameId, key: id.replace(/^va-/, ''), name, category: 'prop', tags: [], defaultStateId: null,
    image: `/tmp/${id}.png`, pixelSize: { width: 512, height: 512 }, schemaVersion: 1, createdAt: now, updatedAt: now,
    ...extra
  })
  const state = (id: string, assetId: string, name: string) => ({
    id, assetId, name, file: `/tmp/${id}.png`, schemaVersion: 1, createdAt: now, updatedAt: now
  })
  const audio = (id: string, name: string, kind: string, gameId = 'game-a') => ({
    id, gameId, name, kind, tags: [], file: `/tmp/${id}.wav`, durationSec: 1, schemaVersion: 1, createdAt: now, updatedAt: now
  })
  const shard = (id: string, padIndex: number, symbolAssetId?: string) => ({
    id, gameId: 'game-a', key: id.replace(/^sh-/, ''), name: id, color: '#112233', padIndex, symbolAssetId,
    collectedFlagId: `f-${id}`, lockedFlagId: `fl-${id}`, schemaVersion: 1, createdAt: now, updatedAt: now
  })
  const flag = (id: string, key: string, type: 'bool' | 'int') => ({
    id, gameId: 'game-a', key, name: key, type, default: type === 'int' ? 0 : false, scope: 'game',
    schemaVersion: 1, createdAt: now, updatedAt: now
  })
  return {
    schemaVersion: 2,
    id: 'proj',
    name: 'Proj',
    description: '',
    games: [
      {
        id: 'game-a', name: 'Game A', engine: 'unity', exportRoot: './exports', createdAt: now, updatedAt: now,
        settings: {
          poseSlots: ['ride', 'lean_left', 'lean_right', 'jump', 'duck'].map((key) => ({ key, label: key })),
          assetCategories: [],
          encounterTypes: ['minigame'],
          modules: [{ id: 'hover_test', label: 'Hover', typeIds: ['minigame'] }]
        }
      },
      { id: 'game-b', name: 'Game B', engine: 'unity', exportRoot: './exports', createdAt: now, updatedAt: now }
    ],
    characters: [
      { id: 'char-rider', gameId: 'game-a', key: 'rider', name: 'Rider', role: 'player', tags: [], createdAt: now, updatedAt: now },
      { id: 'char-other', gameId: 'game-b', name: 'Other', role: 'player', tags: [], createdAt: now, updatedAt: now }
    ],
    poses: ['ride', 'jump'].map((slot) => ({
      id: `pose-${slot}`, characterId: 'char-rider', slot, file: `/tmp/pose-${slot}.png`,
      status: 'approved', createdAt: now, updatedAt: now
    })),
    clips: [], scenePresets: [], scenes: [], storyboards: [], storyboardShots: [], exportProfiles: [],
    gameDefinitions: [
      {
        id: 'def-a', gameId: 'game-a', stage: 'MVP', pillars: [], puzzleCore: '', storySynopsis: '', cast: [],
        linkedAssets: { poses: [], clips: [], presets: [] },
        themeSlots: [{ id: 'ts-comm', key: 'wrist_comm_hud', name: 'Comm HUD' }],
        interactions: [], tuningProfiles: [], keepCutInvent: { keep: [], cut: [], invent: [] }, mvpBoard: [],
        markdownSource: '', createdAt: now, updatedAt: now
      }
    ],
    visualAssets: [
      visual('va-road', 'Road'),
      visual('va-back1', 'Back one'),
      visual('va-back2', 'Back two'),
      visual('va-btn', 'Button', 'game-a', { defaultStateId: 'st-normal', image: undefined }),
      visual('va-icon256', 'Icon 256', 'game-a', { pixelSize: { width: 256, height: 256 } }),
      visual('va-icon128', 'Icon 128', 'game-a', { pixelSize: { width: 128, height: 128 } }),
      visual('va-other', 'Other game art', 'game-b')
    ],
    assetStates: [state('st-normal', 'va-btn', 'normal'), state('st-pressed', 'va-btn', 'pressed'), state('st-stray', 'va-road', 'stray')],
    fonts: [], palettes: [], eventDefinitions: [], eventBindings: [],
    audioAssets: [
      audio('aud-jump', 'Jump', 'sfx'),
      audio('aud-loop', 'Loop', 'music'),
      audio('aud-other', 'Elsewhere', 'sfx', 'game-b')
    ],
    worlds: [{ id: 'w-a', gameId: 'game-a', name: 'World', order: 1, schemaVersion: 2, createdAt: now, updatedAt: now }],
    stages: [{ id: 'stage-a', gameId: 'game-a', worldId: 'w-a', name: 'Stage', order: 1, schemaVersion: 2, createdAt: now, updatedAt: now }],
    encounters: [
      {
        id: 'enc-hover', gameId: 'game-a', stageId: 'stage-a', key: 'enc-hover', name: 'Hover', typeId: 'minigame',
        moduleId: 'hover_test', stars: [], order: 1, schemaVersion: 2, createdAt: now, updatedAt: now
      }
    ],
    regions: [], enemies: [], attackTables: [], difficultyProfiles: [], triggers: [], npcs: [], dialogues: [],
    storyCircles: [], revealTokens: [],
    flags: [
      flag('shards_locked', 'shards_locked', 'int'),
      ...['a', 'b', 'c'].flatMap((k) => [
        flag(`f-sh-${k}`, `shard_${k}`, 'bool'),
        flag(`fl-sh-${k}`, `locked_shard_${k}`, 'bool')
      ])
    ],
    shards: [shard('sh-a', 1, 'va-back1'), shard('sh-b', 2, 'va-back2'), shard('sh-c', 3)],
    shardSets: [
      {
        id: 'set-1', gameId: 'game-a', key: 'set-1', shardIds: ['sh-b', 'sh-a'], sequenceLength: 2, major: false,
        schemaVersion: 1, createdAt: now, updatedAt: now
      }
    ],
    createdAt: now,
    updatedAt: now
  } as unknown as AssetSlotsTestPipeline
}
