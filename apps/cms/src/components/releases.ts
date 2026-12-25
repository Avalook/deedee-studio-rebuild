'use client'

import { useSyncExternalStore } from 'react'

export type Release = {
  id: string
  action: 'preview' | 'publish' | 'rollback'
  status: 'building' | 'live' | 'ready' | 'superseded' | 'failed'
  error?: string
  createdAt: string
  kept: boolean
}
export type Status = {
  busy: string | null
  /** Running inside the DeeDee Studio app. */
  desktop?: boolean
  /** Do visitors already get the newest release? null when there is no way to tell. */
  online?: boolean | null
  canPublish: boolean
  previewUrl: string
  siteUrl: string
  releases: Release[]
}

// One copy for the whole page: the home screen, the bell and the messages must never disagree.
let state: { data: Status | null; problem: boolean } = { data: null, problem: false }
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined

export async function refresh() {
  clearTimeout(timer)
  try {
    const res = await fetch('/api/releases/status')
    if (!res.ok) throw new Error()
    state = { data: await res.json(), problem: false }
  } catch {
    state = { ...state, problem: true }
  }
  listeners.forEach((tell) => tell())
  clearTimeout(timer)
  if (listeners.size) timer = setTimeout(refresh, state.data?.busy ? 1000 : 10_000)
}

function subscribe(tell: () => void) {
  listeners.add(tell)
  if (listeners.size === 1) void refresh()
  return () => {
    listeners.delete(tell)
    if (!listeners.size) clearTimeout(timer)
  }
}
export const useReleases = () => useSyncExternalStore(subscribe, () => state, () => state)

/** The newest thing done to the website: a publish or a return to an earlier copy. */
export const newest = (data: Status | null) => data?.releases.find((r) => r.action !== 'preview')

/**
 * GitHub shows a new copy within minutes. Much later it is not "on its way" any more: another machine has published
 * since, or this Mac has no network.
 */
export const overdue = (data: Status | null) => {
  const last = newest(data)
  return Boolean(last) && data?.online === false && Date.now() - new Date(last!.createdAt).getTime() > 30 * 60_000
}
