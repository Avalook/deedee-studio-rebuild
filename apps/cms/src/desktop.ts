// The same admin also runs inside the DeeDee Studio app (desktop/): one person, one Mac, no server.
// The app starts it with DD_DESKTOP=1 and a password that changes on every start and that nobody has to know.
import type { Payload } from 'payload'

export const DESKTOP = process.env.DD_DESKTOP === '1'
export const APP_USER = 'app@deedee.local'

/** Makes sure the app's own account exists and answers to this start's password. */
export async function ensureAppUser(payload: Payload): Promise<void> {
  const password = process.env.DD_APP_PASSWORD
  if (!DESKTOP || !password) return
  const { docs } = await payload.find({ collection: 'users', where: { email: { equals: APP_USER } }, limit: 1, depth: 0 })
  const data = { password, role: 'admin' as const, canPublish: true }
  if (docs[0]) await payload.update({ collection: 'users', id: docs[0].id, data })
  else await payload.create({ collection: 'users', data: { email: APP_USER, ...data } })
}

let last: { id: string; at: number; online: boolean } | undefined

/**
 * Is this release the one visitors get? null = the app has no public address.
 * GitHub needs a minute or two after a push, so "sent" and "visible" are different things.
 */
export async function isOnline(id: string): Promise<boolean | null> {
  const site = process.env.SITE_URL
  if (!DESKTOP || !process.env.DD_PAGES_REMOTE || !site) return null
  if (last?.id === id && (last.online || Date.now() - last.at < 8000)) return last.online
  const online = await fetch(`${site}/release.json?${Date.now()}`, { signal: AbortSignal.timeout(4000), cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((json) => (json as { id?: string } | null)?.id === id)
    .catch(() => false)
  last = { id, at: Date.now(), online }
  return online
}
