/**
 * Shared test-only pipeline for shot callout tests (generic names, no studio data).
 */

import type { AssetPipelineProject } from '../types/assetPipeline'

const now = '2026-01-01T00:00:00.000Z'

export function calloutTestPipeline(): AssetPipelineProject {
  return {
    schemaVersion: 1,
    id: 'proj',
    name: 'Proj',
    description: '',
    games: [
      { id: 'game-a', name: 'Game A', engine: 'unity', exportRoot: './exports', createdAt: now, updatedAt: now },
      { id: 'game-b', name: 'Game B', engine: 'unity', exportRoot: './exports', createdAt: now, updatedAt: now }
    ],
    characters: [
      { id: 'char-guide', gameId: 'game-a', name: 'Guide', role: 'mentor', createdAt: now, updatedAt: now },
      { id: 'char-hero', gameId: 'game-a', name: 'Hero', role: 'player', createdAt: now, updatedAt: now },
      { id: 'char-other', gameId: 'game-b', name: 'Other', role: 'mentor', createdAt: now, updatedAt: now }
    ] as any,
    poses: [],
    clips: [],
    scenePresets: [],
    scenes: [],
    storyboards: [{ id: 'sb-a', gameId: 'game-a', name: 'SB', shotIds: ['shot-a'], createdAt: now, updatedAt: now }],
    storyboardShots: [
      {
        id: 'shot-a',
        name: 'Shot A',
        durationSec: 4,
        aspectRatio: { width: 16, height: 9 },
        layers: [
          { id: 'layer-guide', zOrder: 1, characterId: 'char-guide', visible: true, x: 0.3, y: 0.6, scale: 1, rotation: 0, flipX: false, opacity: 1 },
          { id: 'layer-guide-top', zOrder: 5, characterId: 'char-guide', visible: true, x: 0.35, y: 0.6, scale: 1, rotation: 0, flipX: false, opacity: 1 },
          { id: 'layer-prop', zOrder: 2, imagePath: 'x.png', visible: true, x: 0.7, y: 0.6, scale: 1, rotation: 0, flipX: false, opacity: 1 }
        ],
        cameraTrack: [],
        effectsTrack: [],
        createdAt: now,
        updatedAt: now
      }
    ],
    npcs: [
      {
        id: 'npc-guide', gameId: 'game-a', key: 'guide', characterId: 'char-guide', displayName: 'Guide',
        role: 'mentor', placements: [], schemaVersion: 1, createdAt: now, updatedAt: now
      }
    ],
    dialogues: [
      {
        id: 'dlg-intro', gameId: 'game-a', key: 'intro', name: 'Intro', startNodeId: 'greet',
        nodes: [
          { id: 'greet', speaker: 'npc-guide', text: 'Stay close.', next: 'reply' },
          { id: 'reply', speaker: 'hero', text: 'Right behind you.' }
        ],
        schemaVersion: 1, createdAt: now, updatedAt: now
      },
      {
        id: 'dlg-b', gameId: 'game-b', name: 'Other game', startNodeId: 'a',
        nodes: [{ id: 'a', speaker: 'narrator', text: 'Elsewhere.' }],
        schemaVersion: 1, createdAt: now, updatedAt: now
      }
    ]
  } as unknown as AssetPipelineProject
}
