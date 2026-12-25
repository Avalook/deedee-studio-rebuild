import { spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { existsSync } from 'fs'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import path from 'path'
import type { Payload } from 'payload'
import { pathToFileURL } from 'url'

import { DESKTOP } from '../desktop'
import { REPO_ROOT, VAR_DIR } from '../paths'
import { buildSnapshot } from './snapshot'

// Survives Next's module reloads in dev; one publish/preview/rollback at a time.
const state = globalThis as unknown as { ddBusy?: string | null }
export const busyId = () => state.ddBusy ?? null

export type Action = 'preview' | 'publish' | 'rollback'

const newId = () =>
  `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${randomBytes(3).toString('hex')}`

export async function previewToken(): Promise<string> {
  const file = path.join(VAR_DIR, 'preview-token')
  if (!existsSync(file)) {
    await mkdir(VAR_DIR, { recursive: true })
    await writeFile(file, randomBytes(24).toString('hex'), { mode: 0o600, flag: 'wx' }).catch(() => {})
  }
  return (await readFile(file, 'utf8')).trim()
}

function runCli(args: string[]): Promise<{ ok: boolean; error?: string; pages?: number; log: string }> {
  return new Promise((resolve) => {
    let log = ''
    const services = path.join(/*turbopackIgnore: true*/ REPO_ROOT, 'services')
    // In the app a publish must not go on by itself after the app is gone.
    const lifeline = DESKTOP ? ['--import', pathToFileURL(path.join(services, 'desktop-child.mjs')).href] : []
    const child = spawn(
      process.execPath,
      [...lifeline, path.join(services, 'publisher/cli.mjs'), ...args],
      {
        cwd: REPO_ROOT,
        windowsHide: true,
        env: {
          ...process.env,
          DD_ROOT: REPO_ROOT,
          NODE_OPTIONS: '',
          // Of no use to a build. The lock is already held, see holdContent().
          DD_APP_PASSWORD: undefined,
          PAYLOAD_SECRET: undefined,
          DD_LOCK_HELD: DESKTOP ? '1' : undefined,
        },
      },
    )
    child.stdout.on('data', (d) => (log += d))
    child.stderr.on('data', (d) => (log += d))
    child.on('error', (e) => resolve({ ok: false, error: e.message, log }))
    child.on('close', (code) => {
      const last = log.trim().split('\n').pop() ?? ''
      try {
        resolve({ ...JSON.parse(last), log: log.slice(-8000) })
      } catch {
        resolve({ ok: false, error: `publisher exited with code ${code}`, log: log.slice(-8000) })
      }
    })
  })
}

/**
 * In the app, newer content of another machine can be loaded at any moment. The lock is taken before the content is
 * read, so that what goes online is what is on this machine when the job ends. Resolves with the way to let go.
 */
async function holdContent(): Promise<() => Promise<void>> {
  if (!DESKTOP) return async () => {}
  const file = pathToFileURL(path.join(/*turbopackIgnore: true*/ REPO_ROOT, 'services/publisher/lock.mjs')).href
  const { lock, unlock } = await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ file)
  await lock(VAR_DIR, 120_000)
  return () => unlock(VAR_DIR)
}

/** Starts the job and returns at once; progress is read from the releases collection. */
export async function startJob(
  payload: Payload,
  action: Action,
  userId: number | string,
  target?: string,
): Promise<{ id: string; done: Promise<void> } | null> {
  if (state.ddBusy) return null
  const id = newId()
  state.ddBusy = id
  const started = Date.now()
  try {
    await payload.create({
      collection: 'releases',
      data: { id, action, status: 'building', createdBy: userId as number },
    })
  } catch (e) {
    state.ddBusy = null
    throw e
  }

  const run = async () => {
    let result: Awaited<ReturnType<typeof runCli>>
    let release = async () => {}
    try {
      release = await holdContent()
      if (action === 'rollback') {
        result = await runCli(['rollback', '--id', target!])
      } else {
        const snapshot = await buildSnapshot(payload, { draft: action === 'preview', releaseId: id })
        const dir = path.join(VAR_DIR, action === 'preview' ? 'preview-builds' : 'releases', id)
        await mkdir(dir, { recursive: true })
        await writeFile(path.join(dir, 'snapshot.json'), JSON.stringify(snapshot, null, 1))
        await previewToken()
        result = await runCli([action, '--id', id])
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e)
      // The same words as in services/publisher/cli.mjs.
      const full = /ENOSPC|No space left/i.test(text)
      result = { ok: false, error: full ? 'Ổ đĩa đã đầy. Xoá bớt tệp trên máy rồi thử lại.' : text, log: text }
      await rm(path.join(VAR_DIR, 'preview-builds', id), { recursive: true, force: true })
      if (full) await rm(path.join(VAR_DIR, 'releases', id), { recursive: true, force: true })
    } finally {
      await release()
    }

    if (result.ok && action !== 'preview') {
      // Exactly one release is marked live.
      await payload.update({
        collection: 'releases',
        where: { status: { equals: 'live' } },
        data: { status: 'superseded' },
      })
      if (action === 'rollback') {
        await payload.update({ collection: 'releases', id: target!, data: { status: 'live' } })
      }
    }
    await payload.update({
      collection: 'releases',
      id,
      data: {
        status: !result.ok ? 'failed' : action === 'publish' ? 'live' : 'ready',
        durationMs: Date.now() - started,
        pageCount: result.pages,
        error: result.ok ? null : result.error,
        log: action === 'rollback' && result.ok ? `Quay lại bản ${target}` : result.log,
      },
    })
  }

  const done = run()
    .catch((e) => payload.logger.error(e))
    .finally(() => {
      state.ddBusy = null
    }) as Promise<void>
  return { id, done }
}
