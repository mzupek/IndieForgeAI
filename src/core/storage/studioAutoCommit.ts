/**
 * Opt-in, local-only git autosave for a studio data directory.
 * Never adds a remote. Skips silently when the folder is not a repo or the setting is off.
 */
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

export const STUDIO_AUTO_COMMIT_DEBOUNCE_MS = 30_000
export const STUDIO_AUTO_COMMIT_CONFIG_KEY = 'studioAutoCommit'

const MEDIA_DIRS = ['assets', 'audio', 'backgrounds', 'clips', 'poses', 'projects', 'images'] as const

const timers = new Map<string, ReturnType<typeof setTimeout>>()

export type StudioAutoCommitResult = {
  committed: boolean
  hash?: string
  message?: string
  skipped?: string
}

function gitEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  // Never invent remotes or ask for credentials.
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  return env
}

async function git(dataDir: string, args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', ['-C', dataDir, ...args], {
      env: gitEnv(),
      timeout: 60_000,
      windowsHide: true
    })
    return { stdout: String(stdout || ''), stderr: String(stderr || ''), code: 0 }
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string }
    return { stdout: String(e.stdout || ''), stderr: String(e.stderr || ''), code: typeof e.code === 'number' ? e.code : 1 }
  }
}

export function isGitRepo(dataDir: string): boolean {
  if (!dataDir) return false
  return existsSync(join(dataDir, '.git'))
}

export async function isStudioAutoCommitEnabled(dataDir: string): Promise<boolean> {
  const path = join(dataDir, 'config.json')
  if (!existsSync(path)) return false
  try {
    const raw = await readFile(path, 'utf-8')
    const config = JSON.parse(raw) as { [STUDIO_AUTO_COMMIT_CONFIG_KEY]?: unknown }
    return config[STUDIO_AUTO_COMMIT_CONFIG_KEY] === true
  } catch {
    return false
  }
}

export function formatStudioAutosaveMessage(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const offMin = -now.getTimezoneOffset()
  const sign = offMin >= 0 ? '+' : '-'
  const abs = Math.abs(offMin)
  const ts = [
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
    `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`
  ].join(' ')
  return `Studio autosave ${ts}`
}

export function clearStudioAutoCommitTimers(): void {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
}

/**
 * After a successful studio save: no-op when the setting is off or the folder is not a repo.
 * Debounced so a burst of writes becomes one commit.
 */
export function scheduleStudioAutoCommit(
  dataDir: string,
  delayMs = STUDIO_AUTO_COMMIT_DEBOUNCE_MS
): void {
  if (!isGitRepo(dataDir)) return
  const existing = timers.get(dataDir)
  if (existing) clearTimeout(existing)
  const timer = setTimeout(() => {
    timers.delete(dataDir)
    void commitStudioAutosave(dataDir)
  }, delayMs)
  timers.set(dataDir, timer)
}

export async function commitStudioAutosave(dataDir: string): Promise<StudioAutoCommitResult> {
  if (!isGitRepo(dataDir)) return { committed: false, skipped: 'not a git repo' }
  if (!(await isStudioAutoCommitEnabled(dataDir))) return { committed: false, skipped: 'setting off' }

  const paths = ['studio.json']
  for (const dir of MEDIA_DIRS) {
    if (existsSync(join(dataDir, dir))) paths.push(dir)
  }

  const add = await git(dataDir, ['add', '--', ...paths])
  if (add.code !== 0) return { committed: false, skipped: 'git add failed' }

  const diff = await git(dataDir, ['diff', '--cached', '--quiet'])
  // git diff --cached --quiet: 0 = no changes, 1 = changes, other = error
  if (diff.code === 0) return { committed: false, skipped: 'no changes' }
  if (diff.code !== 1) return { committed: false, skipped: 'git diff failed' }

  const message = formatStudioAutosaveMessage()
  const committed = await git(dataDir, ['commit', '-m', message])
  if (committed.code !== 0) return { committed: false, skipped: 'git commit failed' }

  const rev = await git(dataDir, ['rev-parse', 'HEAD'])
  return { committed: true, hash: rev.stdout.trim() || undefined, message }
}
