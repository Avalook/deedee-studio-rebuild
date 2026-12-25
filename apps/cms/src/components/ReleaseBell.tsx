'use client'

import { toast } from '@payloadcms/ui'
import React, { useEffect, useState } from 'react'

import { newest, overdue, type Release, type Status, useReleases } from './releases'
import './release-bell.css'

const TOLD = 'dd-told-release'
const SEEN = 'dd-seen-release'

/** Settled = visitors have it, or it went wrong. In between there is nothing to announce yet. */
const settled = (data: Status | null): Release | undefined => {
  const last = newest(data)
  if (!last || data!.busy || last.status === 'building') return
  return last.status === 'failed' || data!.online !== false ? last : undefined
}

const describe = (r: Release, data: Status): [string, string] => {
  if (r.status === 'failed') return ['bad', 'Chưa đăng được. Website giữ bản cũ.']
  if (r.status === 'building') return ['wait', 'Đang chuẩn bị và gửi lên mạng…']
  if (r === newest(data) && data.online === false)
    return overdue(data) ? ['', 'Chưa thấy bản này trên web'] : ['wait', 'Đã gửi, đang chờ web hiện bản mới']
  if (r.action === 'rollback') return ['ok', 'Web đã quay lại bản cũ']
  return ['ok', r === newest(data) ? 'Web đã hiện bản mới' : 'Đã đăng website']
}

/** Around every admin page: says so, wherever the person is, once visitors get the new copy. */
export function ReleaseNews({ children }: { children?: React.ReactNode }) {
  const { data } = useReleases()
  const done = settled(data)
  useEffect(() => {
    if (!data) return
    const told = localStorage.getItem(TOLD)
    // First time on this machine: what is online already is no news.
    if (told === null) return localStorage.setItem(TOLD, done?.id ?? '')
    if (!done || told === done.id) return
    localStorage.setItem(TOLD, done.id)
    if (done.status === 'failed') toast.error('Chưa đăng được website. Khách vẫn xem bản cũ.', { duration: 20_000 })
    else
      toast.success(describe(done, data)[1], {
        duration: 20_000,
        action: { label: 'Mở website', onClick: () => window.open(data.siteUrl, '_blank', 'noreferrer') },
      })
  }, [data, done?.id, done?.status])
  return <>{children}</>
}

/** The bell at the top right. */
export function ReleaseBell() {
  const { data } = useReleases()
  const [seen, setSeen] = useState<string | null>('')
  useEffect(() => setSeen(localStorage.getItem(SEEN)), [])
  if (!data) return null
  const done = settled(data)
  const unread = Boolean(done) && seen !== '' && seen !== done!.id
  const news = data.releases.filter((r) => r.action !== 'preview').slice(0, 6)
  const opened = (event: React.ToggleEvent) => {
    if (event.newState !== 'open' || !done) return
    localStorage.setItem(SEEN, done.id)
    setSeen(done.id)
  }
  return (
    <div className="dd-bell">
      <button type="button" popoverTarget="dd-bell-list" aria-label={unread ? 'Thông báo, có tin mới' : 'Thông báo'}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0" />
        </svg>
        {unread && <i />}
      </button>
      {/* Before, not after: opened and closed quickly, the browser tells of only one change afterwards. */}
      <div id="dd-bell-list" popover="auto" onBeforeToggle={opened}>
        <b>Thông báo</b>
        {news.length === 0 && <p>Chưa đăng website lần nào trên máy này.</p>}
        <ul>
          {news.map((r) => {
            const [tone, text] = describe(r, data)
            return (
              <li key={r.id} className={`dd-bell__${tone || 'old'}`}>
                {text}
                <small>{new Date(r.createdAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}</small>
              </li>
            )
          })}
        </ul>
        <a href={data.siteUrl} target="_blank" rel="noreferrer">Mở website ↗</a>
      </div>
    </div>
  )
}
