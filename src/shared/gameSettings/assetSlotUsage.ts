/**
 * Which encounters bind a visual asset, asset state, audio asset or character in
 * `assetSlots`. Dependency-free so delete guards can use it without import cycles.
 */

import type { AssetPipelineProject } from '../types/assetPipeline'
import type { NamedUser } from '../worldContent/issues'

export function collectEncounterSlotUsers(
  pipeline: AssetPipelineProject,
  kind: 'visual' | 'audio' | 'character' | 'state',
  id: string
): NamedUser[] {
  const users: NamedUser[] = []
  for (const enc of pipeline.encounters || []) {
    for (const [key, binding] of Object.entries(enc.assetSlots || {})) {
      let hit = false
      if (Array.isArray(binding)) {
        hit = binding.some((i) => (kind === 'visual' ? i.visualAssetId === id || i.iconVisualAssetId === id : false))
      } else if (binding && typeof binding === 'object') {
        if (kind === 'visual' && 'visualAssetId' in binding) hit = binding.visualAssetId === id
        if (kind === 'state' && 'stateIds' in binding) hit = !!binding.stateIds?.includes(id)
        if (kind === 'audio' && 'audioAssetId' in binding) hit = binding.audioAssetId === id
        if (kind === 'character' && 'characterId' in binding) hit = binding.characterId === id
      }
      if (hit) users.push({ id: enc.id, name: `${enc.name} slot ${key}`, kind: 'encounter' })
    }
  }
  return users
}
