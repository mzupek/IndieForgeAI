/**
 * Data directory resolution for both Electron app and CLI
 *
 * Priority: explicit override > FORGE_DATA_DIR (with a desktop-app guard) >
 * Electron userData > platform default.
 *
 * The Electron GUI ignores FORGE_DATA_DIR when that folder has no studio.json.
 * A leftover test env pointing at a deleted or empty temp dir must not hide
 * the real studio (empty Library / missing assets). CLI and unit tests still
 * honor FORGE_DATA_DIR even when studio.json does not exist yet.
 */

import { existsSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

export function isElectronGui(): boolean {
  return Boolean(process.versions?.electron) && process.env.FORGE_CLI !== '1'
}

/** True when FORGE_DATA_DIR should be used as the studio root. */
export function shouldUseEnvDataDir(envDir: string | undefined, opts?: { electronGui?: boolean }): boolean {
  if (!envDir) return false
  const electronGui = opts?.electronGui ?? isElectronGui()
  if (!electronGui) return true
  try {
    return existsSync(join(envDir, 'studio.json'))
  } catch {
    return false
  }
}

function defaultDataDir(): string {
  // Try to use Electron's userData if available (when running in Electron)
  try {
    // @ts-ignore - Electron may not be available in CLI
    const { app } = require('electron')
    if (app && app.getPath) {
      return app.getPath('userData')
    }
  } catch {
    // Electron not available, fall through to default
  }

  // Default: ~/.config/indie-forge-ai (Linux/Mac) or %APPDATA%/indie-forge-ai (Windows)
  const platform = process.platform
  if (platform === 'win32') {
    return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'indie-forge-ai')
  } else if (platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'indie-forge-ai')
  }
  return join(homedir(), '.config', 'indie-forge-ai')
}

/**
 * Get the data directory for Indie Forge
 * Priority: CLI flag / dataDirOverride > FORGE_DATA_DIR env var > default location
 */
export function getDataDir(override?: string): string {
  if (override) {
    return override
  }

  const envDir = process.env.FORGE_DATA_DIR
  if (shouldUseEnvDataDir(envDir)) {
    return envDir as string
  }
  if (envDir && isElectronGui()) {
    console.warn(
      `[indie-forge] Ignoring FORGE_DATA_DIR=${envDir} (no studio.json). Using the default studio data dir.`
    )
  }

  return defaultDataDir()
}

/**
 * Get projects directory
 */
export function getProjectsDir(dataDirOverride?: string): string {
  return join(getDataDir(dataDirOverride), 'projects')
}

/**
 * Get project directory by ID
 */
export function getProjectDir(projectId: string, dataDirOverride?: string): string {
  return join(getProjectsDir(dataDirOverride), projectId)
}

/**
 * Get project file path
 */
export function getProjectFilePath(projectId: string, dataDirOverride?: string): string {
  return join(getProjectDir(projectId, dataDirOverride), 'project.json')
}
