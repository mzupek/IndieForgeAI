#!/usr/bin/env node
/**
 * Independently recompute a v3.1 export contentHash from manifest.json.
 *
 * Rule (EXPORT.md): file lines come only from these manifest arrays:
 *   characters[].poses[].file
 *   clips[].file, clips[].thumbnail
 *   visualAssets[].image, visualAssets[].states[].file
 *   audioAssets[].file
 *   fonts[].file
 * plus block:<name> lines for the documented JSON blocks.
 * Generated storyboard previews are not hashed unless listed.
 * manifest.json is excluded.
 *
 * Usage: node scripts/recompute-export-content-hash.mjs <export-dir>
 */
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

function sha256Bytes(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const out = {}
  for (const key of Object.keys(value).sort((a, b) => a.localeCompare(b))) {
    if (value[key] === undefined) continue
    out[key] = canonicalize(value[key])
  }
  return out
}

function hashCanonicalJson(value) {
  return sha256Bytes(Buffer.from(JSON.stringify(canonicalize(value)), 'utf8'))
}

function addRel(rels, seen, rel) {
  const value = typeof rel === 'string' ? rel.trim() : ''
  if (!value || seen.has(value)) return
  seen.add(value)
  rels.push(value)
}

function collectFileRels(manifest) {
  const rels = []
  const seen = new Set()
  for (const character of manifest.characters || []) {
    for (const pose of character.poses || []) addRel(rels, seen, pose.file)
  }
  for (const clip of manifest.clips || []) {
    addRel(rels, seen, clip.file)
    addRel(rels, seen, clip.thumbnail)
  }
  for (const asset of manifest.visualAssets || []) {
    addRel(rels, seen, asset.image)
    for (const state of asset.states || []) addRel(rels, seen, state.file)
  }
  for (const audio of manifest.audioAssets || []) addRel(rels, seen, audio.file)
  for (const font of manifest.fonts || []) addRel(rels, seen, font.file)
  return rels
}

function encounterPhasesBlock(encounters) {
  if (!encounters?.length) return undefined
  const out = {}
  for (const enc of encounters) {
    if (!enc?.id || enc.phases === undefined) continue
    out[enc.id] = enc.phases
  }
  return Object.keys(out).length ? out : undefined
}

function attackKindsBlock(modules) {
  if (!modules?.length) return undefined
  const out = {}
  for (const mod of modules) {
    if (!mod?.id || mod.attackKinds === undefined) continue
    out[mod.id] = mod.attackKinds
  }
  return Object.keys(out).length ? out : undefined
}

function entryScenesBlock(worlds, stages) {
  const worldsMap = {}
  const stagesMap = {}
  for (const world of worlds || []) {
    if (world?.id && world.entrySceneId) worldsMap[world.id] = world.entrySceneId
  }
  for (const stage of stages || []) {
    if (stage?.id && stage.entrySceneId) stagesMap[stage.id] = stage.entrySceneId
  }
  if (!Object.keys(worldsMap).length && !Object.keys(stagesMap).length) return undefined
  return { worlds: worldsMap, stages: stagesMap }
}

function collectBlockEntries(manifest) {
  const pairs = [
    ['shards', manifest.shards],
    ['shardSets', manifest.shardSets],
    ['settings.commBoard', manifest.settings?.commBoard],
    ['powers', manifest.settings?.commBoard?.powers],
    ['noiseProfiles', manifest.noiseProfiles],
    ['themeSlots', manifest.themeSlots],
    ['playModes', manifest.settings?.playModes],
    ['encounterPhases', encounterPhasesBlock(manifest.encounters)],
    ['attackKinds', attackKindsBlock(manifest.settings?.modules)],
    ['entryScenes', entryScenesBlock(manifest.worlds, manifest.stages)]
  ]
  const entries = []
  for (const [name, value] of pairs) {
    if (value === undefined || value === null) continue
    entries.push({ rel: `block:${name}`, sha256: hashCanonicalJson(value) })
  }
  return entries
}

function computeContentHash(entries) {
  const lines = [...entries]
    .filter((e) => e.rel && e.rel !== 'manifest.json' && e.sha256)
    .sort((a, b) => a.rel.localeCompare(b.rel))
    .map((e) => `${e.rel} ${e.sha256}`)
    .join('\n')
  return `sha256:${sha256Bytes(Buffer.from(lines, 'utf8'))}`
}

const exportDir = resolve(process.argv[2] || '')
if (!process.argv[2]) {
  console.error('Usage: node scripts/recompute-export-content-hash.mjs <export-dir>')
  process.exit(2)
}
const manifestPath = join(exportDir, 'manifest.json')
if (!existsSync(manifestPath)) {
  console.error(`No manifest.json in ${exportDir}`)
  process.exit(2)
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const fileRels = collectFileRels(manifest)
const missing = []
const fileEntries = []
for (const rel of fileRels) {
  const abs = join(exportDir, rel)
  if (!existsSync(abs)) {
    missing.push(rel)
    continue
  }
  fileEntries.push({ rel, sha256: sha256Bytes(readFileSync(abs)) })
}
const blocks = collectBlockEntries(manifest)
const recomputed = computeContentHash([...fileEntries, ...blocks])
const declared = manifest.contentHash
const ok = recomputed === declared && missing.length === 0

const report = {
  exportDir,
  declared,
  recomputed,
  match: recomputed === declared,
  fileCount: fileEntries.length,
  listedCount: fileRels.length,
  missing,
  blockCount: blocks.length
}
console.log(JSON.stringify(report, null, 2))
if (!ok) process.exit(1)
