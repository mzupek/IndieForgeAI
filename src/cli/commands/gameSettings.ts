/**
 * forge game slot|category and forge character slots — 1b.
 * Shares gameSettingsService with the app UI.
 */

import type { AssetSlotSpec } from '@shared/types/assetPipeline'
import { Command } from 'commander'
import { readFileSync } from 'fs'
import {
  addCharacterPoseSlot,
  addEncounterModule,
  addEncounterType,
  addModuleAttackKind,
  addModuleCounterKind,
  addModuleParamSpec,
  addGameAssetCategory,
  addGamePoseSlot,
  listCharacterPoseSlots,
  listEncounterModules,
  listEncounterTypes,
  listGameAssetCategories,
  listGamePoseSlots,
  removeCharacterPoseSlot,
  removeEncounterModule,
  removeEncounterType,
  removeModuleAttackKind,
  removeModuleCounterKind,
  removeModuleParamSpec,
  removeGameAssetCategory,
  removeGamePoseSlot,
  setCharacterCorePosesRequired,
  updateEncounterModule,
  updateGameSettingsFromFile,
  getPlayerLife,
  setPlayerLife,
  clearPlayerLife
} from '@core/storage/gameSettingsService'
import { getAssetPipeline } from '@core/storage/studioStorage'
import { requireGame } from '@core/storage/gameSettingsService'
import { addCommBoardPad, setCommBoard, setPlayModes } from '@core/storage/commCampaignService'
import { DEFAULT_PLAY_MODES } from '@shared/gameSettings/commCampaign'
import type { ContinuePolicyValue } from '@shared/types/assetPipeline'

import { emptyGameSettings } from '@shared/studio/schema'
import { output, outputError } from '../utils/output'

interface CommonOpts {
  dataDir?: string
  json?: boolean
  game?: string
  dryRun?: boolean
  key?: string
  label?: string
  group?: string
  required?: boolean
  base?: string
  coreRequired?: boolean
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
  if (opts.json) {
    output(data, opts)
  } else {
    text()
  }
}

async function showGameSettings(opts: CommonOpts): Promise<void> {
  if (!opts.game) throw new Error('--game is required')
  const pipeline = await getAssetPipeline(dir(opts))
  const game = requireGame(pipeline, opts.game)
  const settings = game.settings || emptyGameSettings()
  printOrJson(settings, opts, () => {
    console.log(`\nGame settings: ${game.name} (${game.id})\n`)
    console.log('  Pose slots (game):')
    if (settings.poseSlots.length === 0) console.log('    (none)')
    for (const slot of settings.poseSlots) {
      console.log(`    ${slot.key}  ${slot.label}${slot.required ? '  [required]' : ''}`)
    }
    console.log('  Asset categories (game):')
    if (settings.assetCategories.length === 0) console.log('    (none)')
    for (const cat of settings.assetCategories) {
      console.log(`    ${cat.key}  ${cat.label}${cat.base ? `  (base: ${cat.base})` : ''}`)
    }
    console.log('  Encounter types:')
    if (settings.encounterTypes.length === 0) console.log('    (none)')
    for (const t of settings.encounterTypes) console.log(`    ${t}`)
    console.log('  Modules:')
    if (settings.modules.length === 0) console.log('    (none)')
    for (const m of settings.modules) {
      console.log(
        `    ${m.id}  ${m.label}  types=${m.typeIds.join(',')}  stars=${(m.starKinds || []).join(',') || '(any)'}`
      )
    }
  })
}

function parseAssetSlotSpecsArg(raw: unknown): AssetSlotSpec[] | undefined {
  if (raw === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(String(raw))
  } catch (err) {
    throw new Error(`Invalid JSON for --asset-slot-specs: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (!Array.isArray(parsed)) throw new Error('--asset-slot-specs must be a JSON array')
  return parsed as AssetSlotSpec[]
}

export function registerGameSettingsCommands(gamesCmd: Command, characterCmd: Command, program: Command): void {
  const settingsCmd = gamesCmd.command('settings').description('Show or update per-game settings')
  settingsCmd
    .command('show')
    .description('Show game.settings (read-only)')
    .requiredOption('--game <id>', 'Game ID')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        await showGameSettings(opts)
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  settingsCmd
    .command('update')
    .description('Merge a settings JSON file (encounterTypes, modules, poseSlots, assetCategories)')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--file <path>', 'JSON file')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const parsed = JSON.parse(readFileSync(String(options.file), 'utf-8'))
        const settings = await updateGameSettingsFromFile(opts.game!, parsed, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ settings, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would update' : 'Updated'} game settings for ${opts.game}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const slotCmd = gamesCmd.command('slot').description('Manage game-level pose slots')

  slotCmd
    .command('list')
    .description('List built-in and game pose slots')
    .requiredOption('--game <id>', 'Game ID')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const listed = await listGamePoseSlots(opts.game!, dir(opts))
        printOrJson(listed, opts, () => {
          console.log('\nBuilt-in pose slots:')
          for (const s of listed.core) console.log(`  ${s.key}  ${s.label}`)
          console.log('\nGame pose slots:')
          if (listed.game.length === 0) console.log('  (none)')
          for (const s of listed.game) {
            console.log(`  ${s.key}  ${s.label}${s.required ? '  [required]' : ''}`)
          }
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  slotCmd
    .command('add')
    .description('Add a game pose slot')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Slot slug (lowercase, e.g. portrait)')
    .requiredOption('--label <label>', 'Display label')
    .option('--group <group>', 'Optional group label')
    .option('--required', 'Count toward pose completeness')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const def = await addGamePoseSlot(
          opts.game!,
          { key: opts.key!, label: opts.label!, group: opts.group, required: Boolean(opts.required) },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ slot: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would add' : 'Added'} game pose slot: ${def.key} (${def.label})`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  slotCmd
    .command('remove')
    .description('Remove a game pose slot (refused if any pose uses it)')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Slot slug to remove')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const result = await removeGamePoseSlot(opts.game!, opts.key!, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ ...result, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would remove' : 'Removed'} game pose slot: ${result.removed}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const categoryCmd = gamesCmd.command('category').description('Manage game-level asset categories')

  categoryCmd
    .command('list')
    .description('List built-in and game asset categories')
    .requiredOption('--game <id>', 'Game ID')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const listed = await listGameAssetCategories(opts.game!, dir(opts))
        printOrJson(listed, opts, () => {
          console.log('\nBuilt-in asset categories:')
          for (const c of listed.core) console.log(`  ${c.key}  ${c.label}`)
          console.log('\nGame asset categories:')
          if (listed.game.length === 0) console.log('  (none)')
          for (const c of listed.game) {
            console.log(`  ${c.key}  ${c.label}${c.base ? `  (base: ${c.base})` : ''}`)
          }
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  categoryCmd
    .command('add')
    .description('Add a game asset category')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Category slug')
    .requiredOption('--label <label>', 'Display label')
    .option('--base <base>', 'Built-in this category behaves like (e.g. background)')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const def = await addGameAssetCategory(
          opts.game!,
          { key: opts.key!, label: opts.label!, base: opts.base },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ category: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would add' : 'Added'} asset category: ${def.key} (${def.label})`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  categoryCmd
    .command('remove')
    .description('Remove a game asset category (refused if any asset uses it)')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Category slug to remove')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const result = await removeGameAssetCategory(opts.game!, opts.key!, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ ...result, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would remove' : 'Removed'} asset category: ${result.removed}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const slotsCmd = characterCmd.command('slots').description('Manage per-character pose slots')

  slotsCmd
    .command('list')
    .description('List effective pose slots for a character')
    .argument('<character-id>', 'Character ID')
    .requiredOption('--game <id>', 'Game ID')
    .action(async (characterId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const listed = await listCharacterPoseSlots(characterId, opts.game!, dir(opts))
        printOrJson(listed, opts, () => {
          console.log(`\nCore poses required: ${listed.corePosesRequired ? 'yes' : 'no'}`)
          console.log('\nBuilt-in:')
          for (const s of listed.core) console.log(`  ${s.key}  ${s.label}`)
          console.log('\nGame:')
          if (listed.game.length === 0) console.log('  (none)')
          for (const s of listed.game) console.log(`  ${s.key}  ${s.label}`)
          console.log('\nCharacter:')
          if (listed.character.length === 0) console.log('  (none)')
          for (const s of listed.character) {
            console.log(`  ${s.key}  ${s.label}${s.required ? '  [required]' : ''}`)
          }
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  slotsCmd
    .command('add')
    .description('Add a character pose slot')
    .argument('<character-id>', 'Character ID')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Slot slug (lowercase, unique vs built-in and game slots)')
    .requiredOption('--label <label>', 'Display label')
    .option('--group <group>', 'Optional group label')
    .option('--required', 'Count toward pose completeness')
    .option('--dry-run', 'Validate without writing')
    .action(async (characterId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const def = await addCharacterPoseSlot(
          characterId,
          opts.game!,
          { key: opts.key!, label: opts.label!, group: opts.group, required: Boolean(opts.required) },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ slot: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would add' : 'Added'} character pose slot: ${def.key} (${def.label})`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  slotsCmd
    .command('core-required')
    .description('Set whether built-in five poses are required for this character')
    .argument('<character-id>', 'Character ID')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--value <bool>', 'true or false')
    .option('--dry-run', 'Validate without writing')
    .action(async (characterId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const value = String(options.value ?? opts.coreRequired).toLowerCase()
        if (value !== 'true' && value !== 'false') {
          throw new Error('--value must be true or false')
        }
        const character = await setCharacterCorePosesRequired(characterId, opts.game!, value === 'true', {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson(
          { characterId: character.id, corePosesRequired: character.corePosesRequired, dryRun: Boolean(opts.dryRun) },
          opts,
          () => {
            console.log(
              `${opts.dryRun ? 'Would set' : 'Set'} corePosesRequired=${character.corePosesRequired} on ${character.name}`
            )
          }
        )
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  slotsCmd
    .command('remove')
    .description('Remove a character pose slot (refused if a pose uses it)')
    .argument('<character-id>', 'Character ID')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Slot slug to remove')
    .option('--dry-run', 'Validate without writing')
    .action(async (characterId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const result = await removeCharacterPoseSlot(characterId, opts.game!, opts.key!, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ ...result, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would remove' : 'Removed'} character pose slot: ${result.removed}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const typeCmd = gamesCmd.command('type').description('Manage game encounter types')
  typeCmd
    .command('list')
    .description('List encounter types')
    .requiredOption('--game <id>', 'Game ID')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const types = await listEncounterTypes(opts.game!, dir(opts))
        printOrJson({ encounterTypes: types }, opts, () => {
          console.log('\nEncounter types:')
          for (const t of types) console.log(`  ${t}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  typeCmd
    .command('add')
    .description('Add an encounter type')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--id <id>', 'Type slug (e.g. battle)')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const typeId = await addEncounterType(opts.game!, String(options.id), {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ typeId, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would add' : 'Added'} encounter type: ${typeId}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  typeCmd
    .command('remove')
    .description('Remove an encounter type (refused if an encounter uses it)')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--id <id>', 'Type slug')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const result = await removeEncounterType(opts.game!, String(options.id), {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ ...result, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would remove' : 'Removed'} encounter type: ${result.removed}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const moduleCmd = gamesCmd.command('module').description('Manage game encounter modules')
  moduleCmd
    .command('list')
    .description('List encounter modules')
    .requiredOption('--game <id>', 'Game ID')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const modules = await listEncounterModules(opts.game!, dir(opts))
        printOrJson({ modules }, opts, () => {
          console.log('\nModules:')
          if (modules.length === 0) console.log('  (none)')
          for (const m of modules) {
            const wins = (m.winConditions || []).join(',')
            const attacks = (m.attackKinds || []).map((k) => k.key).join(',')
            const counters = (m.counterKinds || []).map((k) => k.key).join(',')
            const params = (m.paramSpecs || []).map((s) => s.key).join(',')
            const slotCount = (m.assetSlotSpecs || []).length
            console.log(
              `  ${m.id}  ${m.label}  types=${m.typeIds.join(',')}${wins ? `  win=${wins}` : ''}${attacks ? `  attack=${attacks}` : ''}${counters ? `  counter=${counters}` : ''}${params ? `  params=${params}` : ''}${slotCount ? `  slots=${slotCount}` : ''}`
            )
          }
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  moduleCmd
    .command('add')
    .description('Add an encounter module')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--id <id>', 'Module slug')
    .requiredOption('--label <label>', 'Display label')
    .requiredOption('--type-ids <ids>', 'Comma-separated type ids this module supports')
    .option('--star-kinds <kinds>', 'Comma-separated star kinds (optional; omit = any)')
    .option('--win-conditions <kinds>', 'Comma-separated win condition kinds (optional)')
    .option('--asset-slot-specs <json>', 'JSON array of asset slot specs (omit = seeded template where the module has one)')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const typeIds = String(options.typeIds)
          .split(',')
          .map((s: string) => s.trim())
          .filter(Boolean)
        const starKinds = options.starKinds
          ? String(options.starKinds)
              .split(',')
              .map((s: string) => s.trim())
              .filter(Boolean)
          : undefined
        const winConditions = options.winConditions
          ? String(options.winConditions)
              .split(',')
              .map((s: string) => s.trim())
              .filter(Boolean)
          : undefined
        const def = await addEncounterModule(
          opts.game!,
          {
            id: String(options.id),
            label: String(options.label),
            typeIds,
            starKinds,
            winConditions,
            assetSlotSpecs: parseAssetSlotSpecsArg(options.assetSlotSpecs)
          },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ module: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would add' : 'Added'} module: ${def.id} (${def.label})`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  moduleCmd
    .command('update')
    .description('Update an encounter module')
    .argument('[moduleId]', 'Module slug')
    .requiredOption('--game <id>', 'Game ID')
    .option('--id <id>', 'Module slug')
    .option('--label <label>', 'Display label')
    .option('--type-ids <ids>', 'Comma-separated type ids')
    .option('--star-kinds <kinds>', 'Comma-separated star kinds (empty string clears the list)')
    .option('--win-conditions <kinds>', 'Comma-separated win condition kinds (empty string clears)')
    .option('--asset-slot-specs <json>', 'JSON array of asset slot specs (replaces the list; [] = no slots)')
    .option('--dry-run', 'Validate without writing')
    .action(async (moduleId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const id = String(moduleId || options.id || '').trim()
        if (!id) throw new Error('Module id is required')
        const patch: {
          label?: string
          typeIds?: string[]
          starKinds?: string[]
          winConditions?: string[]
          assetSlotSpecs?: AssetSlotSpec[]
        } = {}
        if (options.label !== undefined) patch.label = String(options.label)
        if (options.typeIds !== undefined) {
          patch.typeIds = String(options.typeIds)
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean)
        }
        if (options.starKinds !== undefined) {
          patch.starKinds = String(options.starKinds)
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean)
        }
        if (options.winConditions !== undefined) {
          patch.winConditions = String(options.winConditions)
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean)
        }
        if (options.assetSlotSpecs !== undefined) patch.assetSlotSpecs = parseAssetSlotSpecsArg(options.assetSlotSpecs)
        const def = await updateEncounterModule(opts.game!, id, patch, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ module: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would update' : 'Updated'} module: ${def.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  moduleCmd
    .command('remove')
    .description('Remove an encounter module (refused if an encounter uses it)')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--id <id>', 'Module slug')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const result = await removeEncounterModule(opts.game!, String(options.id), {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ ...result, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would remove' : 'Removed'} module: ${result.removed}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const attackKindCmd = moduleCmd.command('attack-kind').description('Manage module attack kinds (2b)')
  attackKindCmd
    .command('add')
    .description('Add an attack kind to a module')
    .argument('<moduleId>', 'Module slug')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Kind key (camelCase)')
    .option('--label <label>', 'Display label')
    .option('--param <spec>', 'Param spec key:number[:min[:max]] (repeatable)', collect, [])
    .option('--dry-run', 'Validate without writing')
    .action(async (moduleId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const params = (options.param as string[] | undefined || []).map(parseParamSpec)
        const def = await addModuleAttackKind(
          opts.game!,
          String(moduleId),
          { key: String(options.key), label: options.label ? String(options.label) : undefined, params },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ module: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would add' : 'Added'} attack kind '${options.key}' on ${def.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  attackKindCmd
    .command('remove')
    .description('Remove an attack kind (refused while a row uses it)')
    .argument('<moduleId>', 'Module slug')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Kind key')
    .option('--dry-run', 'Validate without writing')
    .action(async (moduleId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const def = await removeModuleAttackKind(opts.game!, String(moduleId), String(options.key), {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ module: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would remove' : 'Removed'} attack kind '${options.key}' from ${def.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const counterKindCmd = moduleCmd.command('counter-kind').description('Manage module counter kinds (2b)')
  counterKindCmd
    .command('add')
    .description('Add a counter kind to a module')
    .argument('<moduleId>', 'Module slug')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Kind key (camelCase)')
    .option('--label <label>', 'Display label')
    .option('--dry-run', 'Validate without writing')
    .action(async (moduleId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const def = await addModuleCounterKind(
          opts.game!,
          String(moduleId),
          { key: String(options.key), label: options.label ? String(options.label) : undefined },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ module: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would add' : 'Added'} counter kind '${options.key}' on ${def.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  counterKindCmd
    .command('remove')
    .description('Remove a counter kind (refused while a row uses it)')
    .argument('<moduleId>', 'Module slug')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Kind key')
    .option('--dry-run', 'Validate without writing')
    .action(async (moduleId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const def = await removeModuleCounterKind(opts.game!, String(moduleId), String(options.key), {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ module: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would remove' : 'Removed'} counter kind '${options.key}' from ${def.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const paramCmd = moduleCmd.command('param').description('Manage module tuning param specs (2d)')
  paramCmd
    .command('list')
    .description('List param specs on a module')
    .argument('<moduleId>', 'Module slug')
    .requiredOption('--game <id>', 'Game ID')
    .action(async (moduleId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const modules = await listEncounterModules(opts.game!, dir(opts))
        const mod = modules.find((m) => m.id === String(moduleId).trim() || m.id === String(moduleId).trim().toLowerCase())
        if (!mod) throw new Error(`Module not found: ${moduleId}`)
        const paramSpecs = mod.paramSpecs || []
        printOrJson({ paramSpecs }, opts, () => {
          console.log(`\nParam specs (${mod.id}):`)
          if (paramSpecs.length === 0) console.log('  (none)')
          for (const s of paramSpecs) {
            const range =
              s.min !== undefined || s.max !== undefined ? ` ${s.min ?? ''}–${s.max ?? ''}` : ''
            const optionsText = s.options?.length ? ` [${s.options.join(', ')}]` : ''
            const req = s.required ? ' required' : ''
            const def = s.default !== undefined ? ` default=${String(s.default)}` : ''
            console.log(`  ${s.key}  ${s.type}${range}${optionsText}${req}${def}`)
          }
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  paramCmd
    .command('add')
    .description('Add a tuning param spec to a module')
    .argument('<moduleId>', 'Module slug')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Param key (camelCase)')
    .requiredOption('--type <type>', 'int | float | bool | enum | string | intList')
    .option('--min <n>', 'Minimum (int/float)')
    .option('--max <n>', 'Maximum (int/float)')
    .option('--options <list>', 'Comma-separated enum options')
    .option('--default <value>', 'Default value')
    .option('--required', 'Required on the encounter tuning row')
    .option('--dry-run', 'Validate without writing')
    .action(async (moduleId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const input = {
          key: String(options.key),
          type: String(options.type),
          min: options.min !== undefined ? Number(options.min) : undefined,
          max: options.max !== undefined ? Number(options.max) : undefined,
          options: options.options
            ? String(options.options)
                .split(',')
                .map((s: string) => s.trim())
                .filter(Boolean)
            : undefined,
          default: options.default !== undefined ? String(options.default) : undefined,
          required: Boolean(options.required)
        }
        const def = await addModuleParamSpec(opts.game!, String(moduleId), input, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ module: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would add' : 'Added'} param '${options.key}' on ${def.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  paramCmd
    .command('remove')
    .description('Remove a param spec (refused while an encounter tuning row uses it)')
    .argument('<moduleId>', 'Module slug')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--key <key>', 'Param key')
    .option('--dry-run', 'Validate without writing')
    .action(async (moduleId, options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const def = await removeModuleParamSpec(opts.game!, String(moduleId), String(options.key), {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ module: def, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would remove' : 'Removed'} param '${options.key}' from ${def.id}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const lifeCmd = settingsCmd.command('life').description('Gameplay life and hearts (playerLife)')
  lifeCmd
    .command('show')
    .description('Show playerLife for a game (empty if not set)')
    .requiredOption('--game <id>', 'Game ID')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        if (!opts.game) throw new Error('--game is required')
        const life = await getPlayerLife(opts.game, { dataDirOverride: dir(opts) })
        printOrJson({ playerLife: life || null }, opts, () => {
          if (!life) {
            console.log('playerLife is not set')
            return
          }
          console.log(`pointsPerHeart: ${life.pointsPerHeart}`)
          console.log(`startingHearts: ${life.startingHearts}`)
          if (life.maxHearts !== undefined) console.log(`maxHearts: ${life.maxHearts}`)
          console.log(`heartsDisplay: ${life.heartsDisplay}`)
          console.log(`refillOnEncounterStart: ${life.refillOnEncounterStart}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  lifeCmd
    .command('set')
    .description('Set or update playerLife (defaults: 20 points, 5 hearts, half display, refill on encounter start)')
    .requiredOption('--game <id>', 'Game ID')
    .option('--points-per-heart <n>', 'Integer > 0 (default 20)', (v: string) => Number(v))
    .option('--starting-hearts <n>', 'Integer > 0 (default 5)', (v: string) => Number(v))
    .option('--max-hearts <n>', 'Integer >= startingHearts', (v: string) => Number(v))
    .option('--display <mode>', "whole or half (default half)")
    .option('--refill-on-encounter-start <bool>', 'true or false (default true)')
    .option('--continue-policy <mode=value>', 'Repeatable playMode=unlimited|gameOver (e.g. adventure=unlimited)', collect, [])
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        if (!opts.game) throw new Error('--game is required')
        const patch: Record<string, unknown> = {}
        if (options.pointsPerHeart !== undefined) patch.pointsPerHeart = options.pointsPerHeart
        if (options.startingHearts !== undefined) patch.startingHearts = options.startingHearts
        if (options.maxHearts !== undefined) patch.maxHearts = options.maxHearts
        if (options.display !== undefined) patch.heartsDisplay = options.display
        if (options.refillOnEncounterStart !== undefined) {
          const raw = String(options.refillOnEncounterStart).toLowerCase()
          if (raw !== 'true' && raw !== 'false') {
            throw new Error('--refill-on-encounter-start must be true or false')
          }
          patch.refillOnEncounterStart = raw === 'true'
        }
        const policyArgs = (options.continuePolicy as string[] | undefined) || []
        if (policyArgs.length) {
          const policy: Record<string, ContinuePolicyValue> = {}
          for (const raw of policyArgs) {
            const eq = String(raw).indexOf('=')
            if (eq <= 0) throw new Error('--continue-policy must be mode=unlimited|gameOver')
            const mode = String(raw).slice(0, eq).trim()
            const value = String(raw).slice(eq + 1).trim()
            if (value !== 'unlimited' && value !== 'gameOver') {
              throw new Error(`--continue-policy value must be unlimited or gameOver, got '${value}'`)
            }
            policy[mode] = value
          }
          patch.continuePolicy = policy
        }
        const life = await setPlayerLife(opts.game, patch, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ playerLife: life, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would set' : 'Set'} playerLife: ${life.startingHearts} hearts × ${life.pointsPerHeart} points (${life.heartsDisplay})`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  lifeCmd
    .command('clear')
    .description('Remove playerLife from a game (does not delete the heart-containers flag)')
    .requiredOption('--game <id>', 'Game ID')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        if (!opts.game) throw new Error('--game is required')
        const result = await clearPlayerLife(opts.game, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ ...result, dryRun: Boolean(opts.dryRun) }, opts, () => {
          if (!result.cleared) console.log('playerLife was not set')
          else console.log(`${opts.dryRun ? 'Would clear' : 'Cleared'} playerLife`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const commCmd = settingsCmd.command('comm-board').description('Campaign wrist-comm board (settings.commBoard)')
  commCmd
    .command('set')
    .description('Set starting and max pad counts (creates default pads and comm_pads)')
    .requiredOption('--game <id>', 'Game ID')
    .option('--starting-pad-count <n>', 'Integer >= 4 (default 4)')
    .option('--max-pad-count <n>', 'Integer >= startingPadCount')
    .option('--pattern-modes <list>', 'Comma-separated extra pattern mode strings')
    .option('--miss-feedback-audio-static <id>', 'audioAssets id for static miss feedback')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const board = await setCommBoard(
          String(opts.game),
          {
            startingPadCount: options.startingPadCount !== undefined ? Number(options.startingPadCount) : undefined,
            maxPadCount: options.maxPadCount !== undefined ? Number(options.maxPadCount) : undefined,
            patternModes: options.patternModes
              ? String(options.patternModes).split(',').map((s: string) => s.trim()).filter(Boolean)
              : undefined,
            missFeedbackAudioStatic: options.missFeedbackAudioStatic ? String(options.missFeedbackAudioStatic) : undefined
          },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ commBoard: board, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would set' : 'Set'} commBoard pads ${board.startingPadCount}..${board.maxPadCount}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  commCmd
    .command('pad')
    .command('add')
    .description('Add a comm board pad')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--index <n>', '1-based pad index')
    .option('--unlocked-by-default', 'Unlocked at campaign start')
    .option('--color <hex>', 'Required when unlocked with no shard')
    .option('--tone-audio <id>', 'Required when unlocked with no shard')
    .option('--unlocks-on-set <id>', 'Auto-unlock when this shard set locks')
    .option('--unlocks-on-token <id>', 'Auto-unlock when this reveal token is granted')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const pad = await addCommBoardPad(
          String(opts.game),
          {
            index: Number(options.index),
            unlockedByDefault: Boolean(options.unlockedByDefault),
            color: options.color,
            toneAudioId: options.toneAudio,
            unlocksOnSet: options.unlocksOnSet,
            unlocksOnToken: options.unlocksOnToken
          },
          { dataDirOverride: dir(opts), dryRun: Boolean(opts.dryRun) }
        )
        printOrJson({ pad }, opts, () => console.log(`${opts.dryRun ? 'Would add' : 'Added'} pad ${pad.index}`))
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })

  const playCmd = settingsCmd.command('play-modes').description('Game play modes (adventure / classic)')
  playCmd
    .command('set-defaults')
    .description('Stamp adventure (default, unlimited) and classic play modes')
    .requiredOption('--game <id>', 'Game ID')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        const modes = await setPlayModes(String(opts.game), DEFAULT_PLAY_MODES, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ playModes: modes }, opts, () => {
          console.log(`${opts.dryRun ? 'Would set' : 'Set'} play modes: ${modes.map((m) => m.key).join(', ')}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
  playCmd
    .command('set')
    .description('Replace settings.playModes with a JSON array of { key, name, default? }')
    .requiredOption('--game <id>', 'Game ID')
    .requiredOption('--modes <json>', 'JSON array of play modes')
    .option('--dry-run', 'Validate without writing')
    .action(async (options, cmd) => {
      const opts = { ...program.opts(), ...collectOpts(cmd, options) }
      try {
        let parsed: unknown
        try {
          parsed = JSON.parse(String(options.modes))
        } catch {
          throw new Error('--modes must be a JSON array of { key, name, default? }')
        }
        if (!Array.isArray(parsed) || parsed.length === 0) {
          throw new Error('--modes must be a non-empty JSON array of { key, name, default? }')
        }
        const modes = parsed.map((raw, i) => {
          const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
          if (!obj) throw new Error(`--modes[${i}] must be an object`)
          const key = String(obj.key || '').trim()
          const name = String(obj.name || key).trim()
          if (!key) throw new Error(`--modes[${i}].key is required`)
          const mode: { key: string; name: string; default?: boolean } = { key, name }
          if (obj.default !== undefined) mode.default = Boolean(obj.default)
          return mode
        })
        const saved = await setPlayModes(String(opts.game), modes, {
          dataDirOverride: dir(opts),
          dryRun: Boolean(opts.dryRun)
        })
        printOrJson({ playModes: saved, dryRun: Boolean(opts.dryRun) }, opts, () => {
          console.log(`${opts.dryRun ? 'Would set' : 'Set'} play modes: ${saved.map((m) => m.key).join(', ')}`)
        })
      } catch (err) {
        outputError(err, opts)
        process.exit(1)
      }
    })
}

function collect(value: string, previous: string[]): string[] {
  return [...previous, value]
}

function parseParamSpec(raw: string): { key: string; type: 'int' | 'float' | 'bool' | 'enum' | 'string' | 'number'; min?: number; max?: number; options?: string[] } {
  const parts = String(raw || '').split(':')
  const key = (parts[0] || '').trim()
  const type = (parts[1] || 'number').trim()
  if (!key) throw new Error('--param must be key:type[:min[:max]] or key:enum:opt1|opt2')
  const allowed = ['number', 'int', 'float', 'bool', 'enum', 'string']
  if (!allowed.includes(type)) throw new Error(`--param type must be ${allowed.join('|')}, got '${type}'`)
  const def: { key: string; type: 'int' | 'float' | 'bool' | 'enum' | 'string' | 'number'; min?: number; max?: number; options?: string[] } = {
    key,
    type: type as 'int' | 'float' | 'bool' | 'enum' | 'string' | 'number'
  }
  if (type === 'enum') {
    def.options = (parts[2] || '').split('|').map((s) => s.trim()).filter(Boolean)
    if (!def.options.length) throw new Error('--param enum requires options: key:enum:a|b')
    return def
  }
  if (parts[2] !== undefined && parts[2] !== '') {
    const min = Number(parts[2])
    if (!Number.isFinite(min)) throw new Error(`--param min must be a number, got '${parts[2]}'`)
    def.min = min
  }
  if (parts[3] !== undefined && parts[3] !== '') {
    const max = Number(parts[3])
    if (!Number.isFinite(max)) throw new Error(`--param max must be a number, got '${parts[3]}'`)
    def.max = max
  }
  return def
}
