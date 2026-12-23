// Payload admin view /admin/lien-he: what visitors sent through the contact forms. Read only.
// The messages live in the database of the forms service, so the public form works while this app is down.
import { DefaultTemplate } from '@payloadcms/next/templates'
import { redirect } from 'next/navigation'
import type { AdminViewServerProps } from 'payload'
import pg from 'pg'
import React from 'react'

const SHOWN = 200
type Row = { id: string; form: string; fields: Record<string, string>; locale: string; page: string | null; created_at: Date }

/** "ho_ten" -> "Ho ten"; the end of an old Wix key ("email_6a7e") or a question's number says nothing to a reader. */
const label = (key: string) => {
  const words = key.replace(/_([0-9a-f]{4}|\d{1,2})$/, '').replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

async function read(): Promise<{ rows: Row[]; total: number }> {
  const url = process.env.FORMS_DATABASE_URL
  if (!url) throw new Error('FORMS_DATABASE_URL')
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 })
  await client.connect()
  try {
    const { rows } = await client.query('SELECT *, count(*) OVER () AS total FROM form_submissions ORDER BY created_at DESC LIMIT $1', [SHOWN])
    return { rows, total: Number(rows[0]?.total ?? 0) }
  } finally {
    await client.end()
  }
}

export async function ContactsView({ initPageResult, params, searchParams }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult
  // Custom views are not protected by themselves. These are customers' names and numbers: not for designers.
  if (!req.user) redirect('/admin/login?redirect=%2Fadmin%2Flien-he')
  const allowed = ['admin', 'editor'].includes((req.user as { role?: string }).role ?? '')

  let body: React.ReactNode = <p>Tài khoản này không xem được thông tin khách.</p>
  if (allowed) {
    try {
      const { rows, total } = await read()
      body = (
        <>
          <p>{total === 0 ? 'Chưa có ai gửi.' : total > SHOWN ? `${total} lượt gửi, đang hiện ${SHOWN} lượt mới nhất.` : `${total} lượt gửi, mới nhất ở trên.`}</p>
          {rows.map((row) => (
            <article key={row.id} style={{ borderTop: '1px solid var(--theme-elevation-150)', padding: '16px 0' }}>
              <strong>{new Date(row.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</strong>{' '}
              <small>
                {row.form} · {row.locale === 'en' ? 'tiếng Anh' : 'tiếng Việt'}
              </small>
              <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 240px) 1fr', gap: '4px 16px', margin: '8px 0 0' }}>
                {Object.entries(row.fields)
                  .filter(([, value]) => value)
                  .map(([key, value]) => (
                    <React.Fragment key={key}>
                      <dt style={{ opacity: 0.7 }}>{label(key)}</dt>
                      <dd style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{value}</dd>
                    </React.Fragment>
                  ))}
              </dl>
            </article>
          ))}
        </>
      )
    } catch (error) {
      req.payload.logger.error({ err: error, msg: 'contacts view' })
      body = <p>Chưa đọc được danh sách. Kiểm tra dịch vụ database của form.</p>
    }
  }

  return (
    <DefaultTemplate
      i18n={req.i18n}
      locale={locale}
      params={params}
      payload={req.payload}
      permissions={permissions}
      req={req}
      searchParams={searchParams}
      user={req.user}
      visibleEntities={visibleEntities}
    >
      <div className="gutter--left gutter--right" style={{ paddingBottom: 60 }}>
        <h1>Khách liên hệ</h1>
        {body}
      </div>
    </DefaultTemplate>
  )
}
