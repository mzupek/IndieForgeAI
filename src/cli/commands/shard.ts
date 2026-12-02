/**
 * forge shard / forge shard-set — catalog and lock-in sets.
 */

import { Command } from 'commander'
import {
  createShard,
  createShardSet,
  listShards,
  listShardSets,
  removeShard,
  removeShardSet,
  showShard,
  showShardSet,
  updateShard,
  updateShardSet,
  type ShardInput,
  type ShardSetInput
} from '@core/storage/shardService'
import { output, outputError } from '../utils/output'
import type { Effect } from '@shared/types/assetPipeline'

interface CommonOpts {
  dataDir?: string
  json?: boolean
  game?: string
  dryRun?: boolean
}

function collectOpts(cmd: Command, options: Record<string, unknown>): CommonOpts {
  const collected: Record<string, unknown> = {}
  let current: Command | null = cmd
  while (current) {
    Object.assign(collected, current.opts())
    current = current.parent
  }
  return { ...collected, ...options } as CommonOpts
}

function dir(opts: CommonOpts): string | undefined {
  return opts.dataDir
}

function printOrJson(data: unknown, opts: CommonOpts, text: () => void): void {
  if (opts.json) output(data, opts)
  else text()
}

function parseJsonFlag(raw: unknown, flag: string): unknown {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (typeof raw !== 'string') return raw
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error(`${flag} must be JSON`)
  }
}

function parseIdList(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (Array.isArray(raw)) return raw.map((v) => String(v))
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function shardInput(options: Record<string, unknown>): ShardInput {
  const input: ShardInput = {}
  if (options.key !== undefined) input.key = String(options.key)
  if (options.name !== undefined) input.name = String(options.name)
  if (options.color !== undefined) input.color = String(options.color)
  if (options.symbolAsset !== undefined) input.symbolAssetId = String(options.symbolAsset)
  if (options.padIndex !== undefined) input.padIndex = Number(options.padIndex)
  if (options.toneAudio !== undefined) input.toneAudioId = String(options.toneAudio)
  return input
}

function setInput(options: Record<string, unknown>): ShardSetInput {
  const input: ShardSetInput = {}
  if (options.key !== undefined) input.key = String(options.key)
  if (options.name !== undefined) input.name = String(options.name)
  if (options.shards !== undefined) input.shardIds = parseIdList(options.shards)
  if (options.sequenceLength !== undefined) input.sequenceLength = Number(options.sequenceLength)
  if (options.sequence !== undefined) {
    const parsed = parseJsonFlag(options.sequence, '--sequence')
    input.sequence = Array.isArray(parsed) ? (parsed as number[]) : undefined
  }
  if (options.major !== undefined) input.major = Boolean(options.major)
  if (options.lockInScene !== undefined) input.lockInSceneId = String(options.lockInScene)
  if (options.onLockIn !== undefined) {
    input.onLockIn = parseJsonFlag(options.onLockIn, '--on-lock-in') as Effect[]
  }
  return input
}

function addGameOption(cmd: Command): Command {
  return cmd.requiredOption('--game <id>', 'Game id or key')
}

export function registerShardCommands(program: Command): void {
  const shard = program.command('shard').description('Shard catalog')

  addGameOption(
    shard
      .command('list')
      .description('List shards in a game')
      .option('--json', 'JSON output')
      .action(async (options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const rows = await listShards(String(opts.game), dir(opts))
          printOrJson({ shards: rows }, opts, () => {
            if (!rows.length) return output('No shards.', opts)
            for (const s of rows) output(`${s.key || s.id}\t${s.name}\tpad ${s.padIndex}\t${s.color}`, opts)
          })
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  addGameOption(
    shard
      .command('show <id>')
      .description('Show one shard')
      .option('--json', 'JSON output')
      .action(async (id: string, options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const record = await showShard(String(opts.game), id, dir(opts))
          printOrJson({ record }, opts, () => output(JSON.stringify(record, null, 2), opts))
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  addGameOption(
    shard
      .command('create')
      .description('Create a shard')
      .requiredOption('--key <key>', 'Slug (auto flags shard_<key> and locked_shard_<key>)')
      .requiredOption('--name <name>', 'Display name')
      .requiredOption('--color <hex>', '#RGB or #RRGGBB')
      .requiredOption('--pad-index <n>', '1-based pad index, unique per game')
      .option('--symbol-asset <id>', 'Visual asset id or @key')
      .option('--tone-audio <id>', 'Audio asset id or @key (sfx)')
      .option('--dry-run', 'Validate without writing')
      .option('--json', 'JSON output')
      .action(async (options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const { record } = await createShard(String(opts.game), shardInput(options), {
            dataDirOverride: dir(opts),
            dryRun: Boolean(opts.dryRun)
          })
          printOrJson({ record }, opts, () => output(`Created shard ${record.key || record.id}`, opts))
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  addGameOption(
    shard
      .command('update <id>')
      .description('Update a shard')
      .option('--key <key>', 'Slug')
      .option('--name <name>', 'Display name')
      .option('--color <hex>', '#RGB or #RRGGBB')
      .option('--pad-index <n>', '1-based pad index')
      .option('--symbol-asset <id>', 'Visual asset id or @key')
      .option('--tone-audio <id>', 'Audio asset id or @key (sfx)')
      .option('--dry-run', 'Validate without writing')
      .option('--json', 'JSON output')
      .action(async (id: string, options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const { record } = await updateShard(String(opts.game), id, shardInput(options), {
            dataDirOverride: dir(opts),
            dryRun: Boolean(opts.dryRun)
          })
          printOrJson({ record }, opts, () => output(`Updated shard ${record.key || record.id}`, opts))
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  addGameOption(
    shard
      .command('remove <id>')
      .description('Remove a shard (refused while a set, trigger, or effect references it)')
      .option('--dry-run', 'Validate without writing')
      .option('--json', 'JSON output')
      .action(async (id: string, options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const { removed } = await removeShard(String(opts.game), id, {
            dataDirOverride: dir(opts),
            dryRun: Boolean(opts.dryRun)
          })
          printOrJson({ removed }, opts, () => output(`Removed shard ${removed}`, opts))
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  const set = program.command('shard-set').description('Shard sets (lock-in units)')

  addGameOption(
    set
      .command('list')
      .description('List shard sets in a game')
      .option('--json', 'JSON output')
      .action(async (options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const rows = await listShardSets(String(opts.game), dir(opts))
          printOrJson({ shardSets: rows }, opts, () => {
            if (!rows.length) return output('No shard sets.', opts)
            for (const s of rows) {
              output(`${s.key || s.id}\tlen ${s.sequenceLength}\t${s.shardIds.length} shards\tmajor=${s.major}`, opts)
            }
          })
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  addGameOption(
    set
      .command('show <id>')
      .description('Show one shard set')
      .option('--json', 'JSON output')
      .action(async (id: string, options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const record = await showShardSet(String(opts.game), id, dir(opts))
          printOrJson({ record }, opts, () => output(JSON.stringify(record, null, 2), opts))
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  addGameOption(
    set
      .command('create')
      .description('Create a shard set')
      .requiredOption('--key <key>', 'Slug')
      .requiredOption('--sequence-length <n>', 'Pattern length >= 1')
      .requiredOption('--shards <ids>', 'Comma-separated shard ids or @keys')
      .option('--name <name>', 'Optional display name')
      .option('--sequence <json>', 'Optional int[] of 1-based pad indexes')
      .option('--major', 'Major set (memory fragment path expected)', false)
      .option('--lock-in-scene <id>', 'Scene id played on lock-in')
      .option('--on-lock-in <json>', 'Forge keyed effects JSON array')
      .option('--dry-run', 'Validate without writing')
      .option('--json', 'JSON output')
      .action(async (options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const { record } = await createShardSet(String(opts.game), setInput(options), {
            dataDirOverride: dir(opts),
            dryRun: Boolean(opts.dryRun)
          })
          printOrJson({ record }, opts, () => output(`Created shard set ${record.key || record.id}`, opts))
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  addGameOption(
    set
      .command('update <id>')
      .description('Update a shard set')
      .option('--key <key>', 'Slug')
      .option('--name <name>', 'Display name')
      .option('--sequence-length <n>', 'Pattern length')
      .option('--shards <ids>', 'Comma-separated shard ids or @keys')
      .option('--sequence <json>', 'Optional int[] of 1-based pad indexes')
      .option('--major', 'Mark as major')
      .option('--lock-in-scene <id>', 'Scene id played on lock-in')
      .option('--on-lock-in <json>', 'Forge keyed effects JSON array')
      .option('--dry-run', 'Validate without writing')
      .option('--json', 'JSON output')
      .action(async (id: string, options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const { record } = await updateShardSet(String(opts.game), id, setInput(options), {
            dataDirOverride: dir(opts),
            dryRun: Boolean(opts.dryRun)
          })
          printOrJson({ record }, opts, () => output(`Updated shard set ${record.key || record.id}`, opts))
        } catch (err) {
          outputError(err, opts)
        }
      })
  )

  addGameOption(
    set
      .command('remove <id>')
      .description('Remove a shard set (refused while a trigger or encounter references it)')
      .option('--dry-run', 'Validate without writing')
      .option('--json', 'JSON output')
      .action(async (id: string, options: Record<string, unknown>, cmd: Command) => {
        const opts = collectOpts(cmd, options)
        try {
          const { removed } = await removeShardSet(String(opts.game), id, {
            dataDirOverride: dir(opts),
            dryRun: Boolean(opts.dryRun)
          })
          printOrJson({ removed }, opts, () => output(`Removed shard set ${removed}`, opts))
        } catch (err) {
          outputError(err, opts)
        }
      })
  )
}
