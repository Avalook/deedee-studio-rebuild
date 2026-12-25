// Payload admin view /admin/studio/:id. Custom views are not protected by themselves: check the user here.
import { redirect } from 'next/navigation'
import type { AdminViewServerProps } from 'payload'
import React from 'react'

import { canPublish } from '../../access'
import { buildSnapshot } from '../../lib/snapshot'
import { StudioClient } from './StudioClient'

export async function StudioView({ initPageResult, params }: AdminViewServerProps) {
  const { req } = initPageResult
  const id = String((params?.segments as string[] | undefined)?.[1] ?? '')
  if (!req.user) redirect(`/admin/login?redirect=${encodeURIComponent(`/admin/studio/${id}`)}`)

  const page = (await req.payload
    .findByID({ collection: 'pages', id, draft: true, depth: 0, locale: 'all', overrideAccess: false, user: req.user })
    .catch(() => null)) as any
  if (!page) return <p style={{ padding: 40 }}>Không tìm thấy trang.</p>
  if (page.engine !== 'grapes') redirect(`/editor/${id}`)

  const snapshot = await buildSnapshot(req.payload, { draft: true, releaseId: 'studio', allMedia: true })
  // The words of every post are most of what would be sent, and only the page that lays out a post shows them.
  if (!String(page.kind ?? '').endsWith('-template')) snapshot.posts = snapshot.posts.map((post) => ({ ...post, body: { vi: [] } }))

  return (
    <StudioClient
      key={id}
      page={{ id, title: page.title?.vi ?? '', updatedAt: page.updatedAt, status: page._status, design: page.design ?? {} }}
      snapshot={snapshot}
      userCanPublish={canPublish(req.user)}
    />
  )
}
