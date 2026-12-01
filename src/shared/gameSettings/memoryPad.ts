/**
 * Phase C: stamp the memory_pad attack-kind registry and widen kind params.
 * Data, not app enums. `number` remains an alias for float.
 */
import type { GameEncounterModule, ModuleAttackKind, ModuleKindParamDef } from '../types/assetPipeline'

export const MEMORY_PAD_MODULE_ID = 'memory_pad'

export const MEMORY_PAD_ATTACK_KINDS: ModuleAttackKind[] = [
  { key: 'damage', label: 'Damage' },
  {
    key: 'extendPattern',
    label: 'Extend pattern',
    params: [{ key: 'by', type: 'int', min: 1, required: true }]
  },
  {
    key: 'patternSwap',
    label: 'Pattern swap',
    params: [
      { key: 'afterStep', type: 'int', min: 0, required: true },
      { key: 'mode', type: 'enum', options: ['swap', 'randomizeRemaining'], required: true }
    ]
  },
  {
    key: 'glitchObscure',
    label: 'Glitch obscure',
    params: [
      { key: 'durationSec', type: 'float', min: 0, required: true },
      { key: 'target', type: 'enum', options: ['pads', 'screen'], required: true },
      { key: 'afterStep', type: 'int', min: 0, required: true }
    ]
  }
]

export function isMemoryPadModule(moduleId: string | undefined): boolean {
  return String(moduleId || '').trim() === MEMORY_PAD_MODULE_ID
}

export function normalizeKindParamType(type: string | undefined): ModuleKindParamDef['type'] {
  const t = String(type || 'number').trim()
  if (t === 'number' || t === 'float' || t === 'int' || t === 'bool' || t === 'enum' || t === 'string' || t === 'intList') {
    return t as ModuleKindParamDef['type']
  }
  throw new Error(`Attack kind param type must be int, float, bool, enum, string, or number (alias for float), got '${type}'`)
}

/** Merge the shipped memory_pad registry without wiping authored labels or extra kinds. */
export function applyMemoryPadAttackKindDefaults(mod: GameEncounterModule): GameEncounterModule {
  if (!isMemoryPadModule(mod.id)) return mod
  const existing = mod.attackKinds || []
  const byKey = new Map(existing.map((k) => [k.key, k]))
  const merged: ModuleAttackKind[] = []
  const seen = new Set<string>()
  for (const shipped of MEMORY_PAD_ATTACK_KINDS) {
    const prev = byKey.get(shipped.key)
    if (!prev) {
      merged.push({ ...shipped, params: shipped.params?.map((p) => ({ ...p })) })
    } else {
      const params = prev.params && prev.params.length ? prev.params : shipped.params?.map((p) => ({ ...p }))
      merged.push({ ...prev, params })
    }
    seen.add(shipped.key)
  }
  for (const kind of existing) {
    if (!seen.has(kind.key)) merged.push(kind)
  }
  return { ...mod, attackKinds: merged }
}
