'use client'

import { Button } from '@payloadcms/ui'

import { askText } from './askText'
import { useCallback, useEffect, useRef, useState } from 'react'
import './publish-panel.css'
import { newest, overdue, refresh, useReleases } from './releases'

type Row = {
  id: string
  title?: string
  slug?: string
  _status?: string
  updatedAt: string
  kind?: string
  category?: string
  onlyIn?: string[]
}
type Entry = Row & { type: string; edit: string; path: string; where?: string }

/** The menu on the left starts closed on a laptop screen: the everyday places are here too. */
const SECTIONS: [href: string, label: string, add?: boolean][] = [
  ['collections/projects', 'Dự án', true],
  ['collections/posts', 'Bài viết', true],
  ['collections/media', 'Ảnh / video', true],
  ['collections/testimonials', 'Nhận xét', true],
  ['collections/partners', 'Đối tác', true],
  ['globals/settings', 'Menu, chân trang'],
  ['lien-he', 'Khách liên hệ'],
]
/** The tabs of the project gallery on the website. */
const TAB: Record<string, string> = { other: 'Originals', series: 'Long-form', tvc: 'Short-form', mv: 'Short-form', game: 'Game' }
const HISTORY = { building: 'Đang làm…', live: 'Đang trên web', ready: 'Xong', superseded: 'Bản cũ', failed: 'Không thành công' }

const pageTitle = (p: Row) => (p.kind === 'home' ? 'Trang chủ' : p.title || p.slug)
const when = (date: string) => new Date(date).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })

export function PublishPanel() {
  const { data, problem } = useReleases()
  const [message, setMessage] = useState('')
  const [pages, setPages] = useState<Row[]>([])
  const [recent, setRecent] = useState<Entry[]>([])

  const loadContent = useCallback(async () => {
    const list = async (query: string): Promise<Row[]> => {
      const res = await fetch(`/api/${query}&draft=true&depth=0&locale=vi`)
      if (!res.ok) throw new Error()
      return (await res.json()).docs
    }
    try {
      const [allPages, projects, posts] = await Promise.all([
        list('pages?limit=200&sort=title'),
        list('projects?limit=5&sort=-updatedAt'),
        list('posts?limit=5&sort=-updatedAt'),
      ])
      // The two templates have no page of their own. The home page comes first.
      const own = allPages.filter((p) => !p.kind?.endsWith('-template'))
      setPages(own.sort((a, b) => Number(b.kind === 'home') - Number(a.kind === 'home')))
      setRecent(
        [
          ...own.map((p) => ({ ...p, title: pageTitle(p), type: 'Trang', edit: `studio/${encodeURIComponent(p.id)}`, path: p.slug ?? '' })),
          ...projects.map((p) => ({ ...p, type: 'Dự án', edit: `collections/projects/${p.id}`, path: `all-project/${p.slug}`, where: TAB[p.category ?? ''] })),
          ...posts.map((p) => ({ ...p, type: 'Bài viết', edit: `collections/posts/${p.id}`, path: `post/${p.slug}` })),
        ]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, 5),
      )
    } catch {
      setMessage('Không đọc được danh sách nội dung. Tải lại trang này.')
    }
  }, [])

  useEffect(() => {
    void loadContent()
    window.addEventListener('focus', loadContent)
    return () => window.removeEventListener('focus', loadContent)
  }, [loadContent])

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
      else if (path === 'preview') asked.current = json.releaseId
    } catch {
      setMessage('Không gửi được yêu cầu. Kiểm tra kết nối tới CMS.')
    }
    await refresh()
  }

  // The preview that was asked for here opens by itself as soon as it is made.
  const asked = useRef<string | null>(null)
  useEffect(() => {
    if (!asked.current || data?.releases.find((r) => r.id === asked.current)?.status !== 'ready') return
    asked.current = null
    window.open(data.previewUrl, '_blank')
  }, [data])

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
  const live = data?.releases.find((r) => r.status === 'live')
  const failed = !busy && data?.releases[0]?.status === 'failed' ? data.releases[0] : undefined
  // Without a release made on this machine there is nothing to compare with.
  const waiting = (e: Row) => Boolean(live) && e._status === 'published' && new Date(e.updatedAt) > new Date(live!.createdAt)
  const count = recent.filter(waiting).length
  const history = data?.releases.filter((r) => r.action !== 'preview') ?? []

  let status: [string, string] | undefined
  if (busy && data?.releases[0]?.action === 'preview') status = ['wait', 'Đang làm bản xem trước, xong sẽ tự mở…']
  else if (busy) status = ['wait', data?.desktop ? 'Đang chuẩn bị và gửi lên mạng…' : 'Đang chuẩn bị…']
  else if (failed) status = ['bad', `${failed.action === 'preview' ? 'Chưa tạo được bản xem trước' : 'Chưa đăng được'}. Website vẫn giữ bản cũ.`]
  else if (live && overdue(data)) status = ['', 'Chưa thấy bản đăng từ máy này trên web: có thể máy khác vừa đăng, hoặc đang mất mạng.']
  else if (live && data?.online === false) status = ['wait', 'Đã gửi lên mạng. Chuông sẽ báo khi web hiện bản mới, thường sau 1–2 phút.']
  // Going back changes the website only: the mistake is still in the content and would go out again.
  else if (newest(data)?.action === 'rollback') status = ['wait', 'Web đang ở bản cũ. Sửa phần bị sai trước khi bấm đăng lại.']
  else if (count) status = ['wait', 'Có nội dung đã duyệt đang chờ đăng.']
  else if (live && data?.online) status = ['ok', 'Khách đang xem bản mới nhất.']

  const tag = (e: Entry): [string, string] => {
    if (e._status !== 'published') return ['', 'Nháp']
    if (!live) return ['', 'Đã duyệt']
    if (waiting(e)) return ['wait', 'Chờ đăng']
    if (overdue(data)) return ['', 'Đã duyệt']
    return data?.online === false ? ['wait', 'Đang lên web'] : ['ok', 'Trên web']
  }

  return (
    <div className="dd-home">
      <section className="dd-home__publish">
        <div className="dd-home__bar">
          <div>
            <h2>Đăng website</h2>
            {status && <p role="status" className={`dd-home__status dd-home__status--${status[0]}`}>{status[1]}</p>}
          </div>
          <div className="dd-home__actions">
            <Button buttonStyle="secondary" disabled={busy} onClick={() => post('preview')}>
              Xem trước
            </Button>
            {data?.canPublish && (
              <Button disabled={busy} onClick={() => confirm('Đăng nội dung đã duyệt lên website?') && post('publish')}>
                Đăng website
              </Button>
            )}
          </div>
        </div>
        {failed?.error && <p className="dd-home__error">{failed.error.slice(0, 600)}</p>}
        {(message || problem) && (
          <p role="alert" className="dd-home__error">{message || 'Không đọc được trạng thái đăng bài. Đợi vài giây rồi thử lại.'}</p>
        )}
        <div className="dd-home__links">
          {data && <a href={data.siteUrl} target="_blank" rel="noreferrer">Mở website ↗</a>}
          {data?.releases.some((r) => r.action === 'preview' && r.status === 'ready') && (
            <a href={data.previewUrl} target="_blank" rel="noreferrer">Mở bản xem trước gần nhất ↗</a>
          )}
          <a href="/admin/huong-dan">Hướng dẫn</a>
        </div>
      </section>

      <section>
        <div className="dd-home__head"><h2>Nội dung</h2></div>
        <ul className="dd-home__tiles">
          {SECTIONS.filter(([href]) => data && !(data.desktop && href === 'lien-he')).map(([href, label, add]) => (
            <li key={href}>
              <a href={`/admin/${href}`}>{label}</a>
              {add && <a className="dd-home__add" href={`/admin/${href}/create?locale=vi`} aria-label={`Thêm ${label.toLowerCase()}`}>+ Thêm</a>}
            </li>
          ))}
        </ul>
      </section>

      {recent.length > 0 && (
        <section>
          <div className="dd-home__head"><h2>Vừa sửa</h2></div>
          <ul className="dd-home__rows">
            {recent.map((e) => {
              const [tone, text] = tag(e)
              return (
                <li key={`${e.type}-${e.id}`}>
                  <a className="dd-home__title" href={`/admin/${e.edit}`}>
                    {e.title || 'Chưa có tên'} <small>{e.type}{e.where ? `, thẻ ${e.where}` : ''}</small>
                  </a>
                  <span className={`dd-home__tag dd-home__tag--${tone}`}>{text}</span>
                  {/* An English-only entry has another address. */}
                  {tone === 'ok' && !(e.onlyIn?.length === 1 && e.onlyIn[0] === 'en') ? (
                    <a href={encodeURI(`${data!.siteUrl}${e.path}`)} target="_blank" rel="noreferrer">Xem trên web ↗</a>
                  ) : (
                    <span className="dd-home__muted">{when(e.updatedAt)}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section>
        <div className="dd-home__head">
          <h2>Bố cục trang</h2>
          <Button buttonStyle="secondary" size="small" onClick={newPage}>Tạo trang mới</Button>
        </div>
        <ul className="dd-home__tiles dd-home__tiles--pages">
          {pages.map((p) => (
            <li key={p.id}>
              <a href={`/admin/studio/${encodeURIComponent(p.id)}`} title={`${pageTitle(p)} (/${p.slug ?? ''})`}>
                <span>{pageTitle(p)}</span>
                {p._status !== 'published' && <span className="dd-home__tag">Nháp</span>}
              </a>
            </li>
          ))}
        </ul>
      </section>

      {history.length > 0 && (
        <details className="dd-home__history">
          <summary>Các lần đăng trước</summary>
          <ul className="dd-home__rows">
            {history.map((r) => (
              <li key={r.id}>
                <span>{when(r.createdAt)}{r.action === 'rollback' ? ' · quay lại bản cũ' : ''}</span>
                <span className="dd-home__muted">{HISTORY[r.status]}</span>
                {data!.canPublish && r.action === 'publish' && r.status === 'superseded' && r.kept ? (
                  <Button
                    buttonStyle="secondary"
                    size="small"
                    disabled={busy}
                    onClick={() => confirm('Đưa website về bản này?\n\nChỉ web quay lại. Nội dung trong app giữ nguyên, nên hãy sửa phần bị sai trước khi đăng lần sau.') && post('rollback', { releaseId: r.id })}
                  >
                    Quay lại bản này
                  </Button>
                ) : (
                  <span />
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
