'use client'

import { Button } from '@payloadcms/ui'

import { askText } from './askText'
import { useCallback, useEffect, useState } from 'react'

type Release = {
  id: string
  action: 'preview' | 'publish' | 'rollback'
  status: 'building' | 'live' | 'ready' | 'superseded' | 'failed'
  durationMs?: number
  pageCount?: number
  error?: string
  createdAt: string
  kept: boolean
}
type PageRow = { id: string; kind: string; title?: string; slug?: string; _status?: string }
type Status = {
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

/** The menu on the left starts closed on a laptop screen: the everyday places are here too. */
const SECTIONS = [
  ['collections/projects', 'Dự án'],
  ['collections/posts', 'Bài viết'],
  ['collections/testimonials', 'Nhận xét khách hàng'],
  ['collections/partners', 'Đối tác'],
  ['collections/media', 'Thư viện ảnh / video'],
  ['globals/settings', 'Cài đặt website (menu, chân trang)'],
  ['lien-he', 'Khách liên hệ'],
]
const ACTION = { preview: 'Xem trước', publish: 'Đăng website', rollback: 'Quay lại' }
const STATE = {
  building: 'Đang build…',
  live: 'Đang hiển thị trên web',
  ready: 'Xong',
  superseded: 'Đã thay thế',
  failed: 'THẤT BẠI (website cũ vẫn giữ nguyên)',
}

export function PublishPanel() {
  const [data, setData] = useState<Status | null>(null)
  const [message, setMessage] = useState('')
  const [pages, setPages] = useState<PageRow[]>([])

  useEffect(() => {
    fetch('/api/pages?draft=true&depth=0&locale=vi&limit=200&sort=title')
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then(({ docs }: { docs: PageRow[] }) =>
        // The two templates have no page of their own. The home page comes first.
        setPages(docs.filter((p) => !p.kind.endsWith('-template')).sort((a, b) => Number(b.kind === 'home') - Number(a.kind === 'home'))),
      )
      .catch(() => setMessage('Không đọc được danh sách trang. Tải lại trang này.'))
  }, [])

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/releases/status')
      if (!res.ok) throw new Error()
      setData(await res.json())
    } catch {
      setMessage('Không đọc được trạng thái đăng bài. Kiểm tra kết nối tới CMS.')
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(load, data?.busy ? 1000 : 15000)
    return () => clearInterval(timer)
  }, [load, data?.busy])
  const live = data?.releases.find((r) => r.status === 'live')

  const post = async (path: string, body: object = {}) => {
    setMessage('')
    try {
      const res = await fetch(`/api/releases/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) setMessage(json.message ?? json.errors?.[0]?.message ?? `Lỗi ${res.status}`)
    } catch {
      setMessage('Không gửi được yêu cầu. Kiểm tra kết nối tới CMS.')
    }
    await load()
  }

  /** A new page built by drag and drop, opened straight in the studio. */
  const newPage = async () => {
    const title = await askText('Tên trang mới')
    if (!title) return
    const slug = title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    const res = await fetch('/api/pages/editor-new', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, slug: slug || `trang-${Date.now().toString(36)}`, engine: 'grapes' }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) return setMessage(json.errors?.[0]?.message ?? json.message ?? 'Không tạo được trang (tên có thể đã dùng).')
    window.location.assign(`/admin/studio/${json.id}`)
  }

  const busy = Boolean(data?.busy)
  return (
    <section style={{ marginBottom: 32 }}>
      <h2>Sửa nội dung</h2>
      <p style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 24px' }}>
        {SECTIONS.filter(([href]) => data && !(data.desktop && href === 'lien-he')).map(([href, label]) => (
          <a key={href} href={`/admin/${href}`}>{label}</a>
        ))}
      </p>
      <h2>Sửa trang</h2>
      <p>Bấm vào tên trang để mở trình kéo thả.</p>
      <ul style={{ listStyle: 'none', margin: '0 0 12px', padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '6px 24px' }}>
        {pages.map((p) => (
          <li key={p.id}>
            <a href={`/admin/studio/${encodeURIComponent(p.id)}`}>{p.kind === 'home' ? 'Trang chủ' : p.title || p.slug}</a>{' '}
            <small style={{ opacity: 0.7 }}>
              /{p.slug ?? ''}
              {p._status === 'published' ? '' : ' · nháp'}
            </small>
          </li>
        ))}
      </ul>
      <Button onClick={newPage}>Tạo trang mới</Button>
      <h2>Đăng website</h2>
      <p>
        Lưu nháp → <b>Xem trước</b> (gồm cả bản nháp) → <b>Đăng website</b> (chỉ nội dung đã duyệt).
      </p>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button buttonStyle="secondary" disabled={busy} onClick={() => post('preview')}>
          Xem trước
        </Button>
        {data?.canPublish && (
          <Button disabled={busy} onClick={() => confirm('Đăng nội dung đã duyệt lên website?') && post('publish')}>
            Đăng website
          </Button>
        )}
        {data && (
          <>
            <a href={data.previewUrl} target="_blank" rel="noreferrer">
              Mở bản xem trước ↗
            </a>
            <a href={data.siteUrl} target="_blank" rel="noreferrer">
              Mở website ↗
            </a>
          </>
        )}
        {busy && <b role="status">{data?.desktop ? 'Đang chuẩn bị và gửi lên mạng…' : 'Đang build…'}</b>}
      </div>
      {!busy && live && data?.online === true && <p role="status">✓ Khách đang xem bản mới nhất.</p>}
      {!busy && live && data?.online === false && (
        <p role="status">Đã gửi lên mạng. Khách sẽ thấy bản mới sau vài phút, trang này tự báo khi xong.</p>
      )}
      {message && (
        <p role="alert" style={{ color: 'var(--theme-error-500)' }}>
          {message}
        </p>
      )}
      <table style={{ width: '100%', marginTop: 12 }}>
        <thead>
          <tr>
            <th align="left">Lúc</th>
            <th align="left">Việc</th>
            <th align="left">Trạng thái</th>
            <th align="left">Thời gian</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data?.releases.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.createdAt).toLocaleString('vi-VN')}</td>
              <td>{ACTION[r.action]}</td>
              <td>
                {STATE[r.status]}
                {r.error && <div style={{ whiteSpace: 'pre-wrap', maxWidth: 560 }}>{r.error.slice(0, 600)}</div>}
              </td>
              <td>{r.durationMs != null ? `${(r.durationMs / 1000).toFixed(1)} giây` : ''}</td>
              <td>
                {data.canPublish && r.action === 'publish' && r.status === 'superseded' && r.kept && (
                  <Button
                    buttonStyle="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      confirm('Đưa website về bản này?') && post('rollback', { releaseId: r.id })
                    }
                  >
                    Quay lại bản này
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
