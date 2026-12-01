/**
 * forge power / noise-profile — Phase C campaign records.
 */
import { Command } from 'commander'
import {
  createNoiseProfile,
  createPower,
  listNoiseProfiles,
  listPowers,
  parseNoiseStages,
  updateNoiseProfile
} from '@core/storage/commCampaignService'
import { output, outputError } from '../utils/output'
import type { ContentIssue } from '@shared/worldContent/issues'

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

export function registerPowerCommands(program: Command): void {
  const cmd = program.command('power').description('Comm board powers (Pattern Echo is data)')
  cmd
    .command('list')
    .requiredOption('--game <id>', 'Game ID')
    .option('--json', 'JSON output')
    .action(async (options, c) => {
      const opts = { ...program.opts(), ...collectOpts(c, options) }
      try {
        const powers = await listPowers(String(opts.game), dir(opts))
        printOrJson({ powers }, opts, () => {
          if (!powers.length) console.log('No powers')
          for (const p of powers) console.log(`  ${p.id}${p.key ? ` @${p.key}` : ''}  ${p.name}  charges=${p.chargesPerEncounter}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  cmd
    .command('create')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Slug (flag power_<key>)')
    .requiredOption('--name <name>', 'Display name')
    .option('--description <text>', 'Description')
    .option('--charges-per-encounter <n>', 'Integer >= 1 (default 1)')
    .option('--behavior <behavior>', 'echo_replay or a game-authored extension')
    .option('--icon-asset <id>', 'visualAssets id')
    .option('--unlocks-on-flag <id>', 'Flag id or @key')
    .option('--dry-run', 'Validate without writing')
    .option('--json', 'JSON output')
    .action(async (options, c) => {
      const opts = { ...program.opts(), ...collectOpts(c, options) }
      try {
        const power = await createPower(
          String(opts.game),
          {
            key: String(options.key),
            name: String(options.name),
            description: options.description,
            chargesPerEncounter: options.chargesPerEncounter !== undefined ? Number(options.chargesPerEncounter) : 1,
            behavior: options.behavior,
            iconAssetId: options.iconAsset,
            unlocksOnFlag: options.unlocksOnFlag
          },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ record: power, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would create' : 'Created'} power ${power.key}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
}

export function registerNoiseProfileCommands(program: Command): void {
  const cmd = program.command('noise-profile').description('Comm noise profiles')
  cmd
    .command('list')
    .requiredOption('--game <id>', 'Game ID')
    .option('--json', 'JSON output')
    .action(async (options, c) => {
      const opts = { ...program.opts(), ...collectOpts(c, options) }
      try {
        const profiles = await listNoiseProfiles(String(opts.game), dir(opts))
        printOrJson({ noiseProfiles: profiles }, opts, () => {
          if (!profiles.length) console.log('No noise profiles')
          for (const p of profiles) console.log(`  ${p.id}${p.key ? ` @${p.key}` : ''}  ${p.name}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  cmd
    .command('create')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--name <name>', 'Name')
    .option('--key <key>', 'Optional slug')
    .option('--progresses-on <mode>', 'round | miss | lock | encounter')
    .option('--stages <json>', 'NoiseStage JSON array')
    .option('--dry-run', 'Validate without writing')
    .option('--json', 'JSON output')
    .action(async (options, c) => {
      const opts = { ...program.opts(), ...collectOpts(c, options) }
      try {
        const issues: ContentIssue[] = []
        const stages = options.stages ? parseNoiseStages(JSON.parse(String(options.stages)), '--stages', issues) : undefined
        if (issues.some((i) => i.level === 'error')) throw new Error(issues.map((i) => i.message).join('; '))
        const profile = await createNoiseProfile(
          String(opts.game),
          {
            name: String(options.name),
            key: options.key,
            progressesOn: options.progressesOn,
            stages
          },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ record: profile, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would create' : 'Created'} noise profile ${profile.key || profile.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  cmd
    .command('update')
    .argument('<id>', 'Noise profile id or @key')
    .requiredOption('--game <id>', 'Game ID')
    .option('--name <name>', 'Name')
    .option('--key <key>', 'Slug')
    .option('--progresses-on <mode>', 'round | miss | lock | encounter')
    .option('--stages <json>', 'NoiseStage JSON array')
    .option('--dry-run', 'Validate without writing')
    .option('--json', 'JSON output')
    .action(async (id, options, c) => {
      const opts = { ...program.opts(), ...collectOpts(c, options) }
      try {
        const issues: ContentIssue[] = []
        const stages = options.stages ? parseNoiseStages(JSON.parse(String(options.stages)), '--stages', issues) : undefined
        if (issues.some((i) => i.level === 'error')) throw new Error(issues.map((i) => i.message).join('; '))
        const profile = await updateNoiseProfile(
          String(opts.game),
          String(id),
          { name: options.name, key: options.key, progressesOn: options.progressesOn, stages },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ record: profile, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would update' : 'Updated'} noise profile ${profile.key || profile.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
}
