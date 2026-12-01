import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  STUDIO_AUTO_COMMIT_CONFIG_KEY,
  clearStudioAutoCommitTimers,
  commitStudioAutosave,
  formatStudioAutosaveMessage,
  isGitRepo,
  isStudioAutoCommitEnabled,
  scheduleStudioAutoCommit
} from './studioAutoCommit'

function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf-8' }).trim()
}

async function withRepo(
  enabled: boolean,
  fn: (dir: string) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'forge-auto-commit-'))
  try {
    execFileSync('git', ['init', '-b', 'main'], { cwd: dir })
    git(dir, ['config', 'user.name', 'Test User'])
    git(dir, ['config', 'user.email', 'test@example.com'])
    await writeFile(
      join(dir, 'config.json'),
      JSON.stringify({ [STUDIO_AUTO_COMMIT_CONFIG_KEY]: enabled, openaiApiKey: 'should-not-be-committed' }, null, 2)
    )
    await writeFile(join(dir, 'studio.json'), '{"schemaVersion":2}\n', 'utf-8')
    git(dir, ['add', 'studio.json'])
    git(dir, ['commit', '-m', 'seed'])
    await fn(dir)
  } finally {
    clearStudioAutoCommitTimers()
    await rm(dir, { recursive: true, force: true })
  }
}

async function testSkipsWhenNotARepo(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'forge-auto-commit-norepo-'))
  try {
    assert.equal(isGitRepo(dir), false)
    const result = await commitStudioAutosave(dir)
    assert.equal(result.committed, false)
    assert.equal(result.skipped, 'not a git repo')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function testSkipsWhenSettingOff(): Promise<void> {
  await withRepo(false, async (dir) => {
    assert.equal(await isStudioAutoCommitEnabled(dir), false)
    await writeFile(join(dir, 'studio.json'), '{"schemaVersion":2,"changed":true}\n', 'utf-8')
    const result = await commitStudioAutosave(dir)
    assert.equal(result.committed, false)
    assert.equal(result.skipped, 'setting off')
    assert.equal(git(dir, ['log', '--oneline']).split('\n').length, 1)
  })
}

async function testCommitsStudioAndNewMediaOnlyWhenChanged(): Promise<void> {
  await withRepo(true, async (dir) => {
    assert.equal(await isStudioAutoCommitEnabled(dir), true)
    const unchanged = await commitStudioAutosave(dir)
    assert.equal(unchanged.committed, false)
    assert.equal(unchanged.skipped, 'no changes')

    await writeFile(join(dir, 'studio.json'), '{"schemaVersion":2,"changed":true}\n', 'utf-8')
    await mkdir(join(dir, 'assets', 'new-art'), { recursive: true })
    await writeFile(join(dir, 'assets', 'new-art', 'image.png'), 'png-bytes')
    await writeFile(join(dir, 'config.json'), JSON.stringify({
      [STUDIO_AUTO_COMMIT_CONFIG_KEY]: true,
      openaiApiKey: 'still-should-not-be-committed'
    }), 'utf-8')

    const result = await commitStudioAutosave(dir)
    assert.equal(result.committed, true, result.skipped)
    assert.ok(result.hash && /^[0-9a-f]{40}$/.test(result.hash), result.hash)
    assert.ok(result.message && result.message.startsWith('Studio autosave '), result.message)
    const files = git(dir, ['show', '--name-only', '--pretty=format:', 'HEAD']).split('\n').filter(Boolean)
    assert.ok(files.includes('studio.json'), files.join(','))
    assert.ok(files.some((f) => f.startsWith('assets/')), files.join(','))
    assert.ok(!files.includes('config.json'), 'config.json must not be auto-committed')
    assert.equal(git(dir, ['remote']), '')
  })
}

async function testDebounceCoalescesWrites(): Promise<void> {
  await withRepo(true, async (dir) => {
    await writeFile(join(dir, 'studio.json'), '{"n":1}\n', 'utf-8')
    scheduleStudioAutoCommit(dir, 80)
    await writeFile(join(dir, 'studio.json'), '{"n":2}\n', 'utf-8')
    scheduleStudioAutoCommit(dir, 80)
    await new Promise((resolve) => setTimeout(resolve, 250))
    const log = git(dir, ['log', '--oneline'])
    assert.equal(log.split('\n').length, 2, log)
    const body = await readFile(join(dir, 'studio.json'), 'utf-8')
    assert.equal(body.includes('"n":2'), true)
  })
}

async function testMessageFormat(): Promise<void> {
  const msg = formatStudioAutosaveMessage(new Date('2026-11-30T21:59:12-06:00'))
  assert.match(msg, /^Studio autosave 2026-11-30 /)
}

async function main(): Promise<void> {
  await testSkipsWhenNotARepo()
  console.log('✓ skips when the folder is not a git repo')
  await testSkipsWhenSettingOff()
  console.log('✓ skips when studioAutoCommit is off')
  await testCommitsStudioAndNewMediaOnlyWhenChanged()
  console.log('✓ commits studio.json and new media; leaves config.json uncommitted')
  await testDebounceCoalescesWrites()
  console.log('✓ debounce coalesces a burst of writes into one commit')
  await testMessageFormat()
  console.log('✓ autosave message shape')
  console.log('\n✓ studio auto-commit tests passed')
}

void main()
