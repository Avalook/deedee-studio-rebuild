import config from '@payload-config'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { getPayload } from 'payload'

import { canPublish } from '../../../../access'
import { buildSnapshot } from '../../../../lib/snapshot'
import { EditorClient } from './EditorClient'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Trình soạn trang · DeeDee CMS' }

export default async function EditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  if (!user) redirect(`/admin/login?redirect=${encodeURIComponent(`/editor/${id}`)}`)

  const page = (await payload
    .findByID({ collection: 'pages', id, draft: true, depth: 0, locale: 'all', overrideAccess: false, user })
    .catch(() => null)) as any
  if (!page) notFound()
  if (page.engine === 'grapes') redirect(`/admin/studio/${page.id}`)

  const snapshot = await buildSnapshot(payload, { draft: true, releaseId: 'editor', allMedia: true })
  const fromSnapshot = snapshot.pages.find((p) => p.id === page.id)

  return (
    <EditorClient
      key={page.id}
      page={{
        id: String(page.id),
        kind: page.kind,
        title: page.title?.vi ?? '',
        updatedAt: page.updatedAt,
        status: page._status,
        layout: fromSnapshot!.layout,
      }}
      snapshot={snapshot}
      userCanPublish={canPublish(user)}
    />
  )
}
