'use client'

import { puckConfig, viewports } from '@dd/ui'
import type { Locale, PageKind, RenderContext, Snapshot } from '@dd/ui/types'
import { createUsePuck, Puck, type Data } from '@puckeditor/core'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { askText } from '../../../../components/askText'

type Props = {
  page: { id: string; kind: PageKind; title: string; updatedAt: string; status: string; layout: Data }
  snapshot: Snapshot
  userCanPublish: boolean
}
type Version = { id: string; updatedAt: string; status: string; blocks: number }
type Template = { id: string; name: string; scope: 'section' | 'page'; data: any }

const usePuck = createUsePuck()
const VIEWPORT_LABEL: Record<string, string> = { Mobile: 'Điện thoại', Tablet: 'Máy tính bảng', Desktop: 'Máy tính' }
const localViewports = viewports.map((v) => ({ ...v, label: VIEWPORT_LABEL[v.label] ?? v.label }))

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

async function api<T = any>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method: init?.method ?? 'GET',
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    throw new ApiError(0, 'Không kết nối được tới CMS (mất mạng hoặc máy chủ đã tắt).')
  }
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, json?.message ?? json?.errors?.[0]?.message ?? `Lỗi ${res.status}`)
  return json as T
}

/** Inserted copies need their own block ids, including blocks nested in slots. */
function freshIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map(freshIds) as T
  if (!value || typeof value !== 'object') return value
  const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, freshIds(v)])) as any
  if (typeof out.type === 'string' && out.props?.id) out.props.id = `${out.type}-${crypto.randomUUID()}`
  return out
}

const time = (iso: string) => new Date(iso).toLocaleString('vi-VN')

export function EditorClient({ page, snapshot, userCanPublish }: Props) {
  const [locale, setLocale] = useState<Locale>('vi')
  const [initial, setInitial] = useState({ layout: page.layout, key: 0 })
  const base = useRef(page.updatedAt)
  const saved = useRef<string | null>(null)
  const current = useRef<Data>(page.layout)
  const backupKey = `dd-unsaved-${page.id}`
  const [backup, setBackup] = useState<{ layout: Data; at: string } | null>(null)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(backupKey)
      if (raw) setBackup(JSON.parse(raw))
    } catch {}
  }, [backupKey])

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saved.current !== null && JSON.stringify(current.current) !== saved.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  const reset = useCallback((layout: Data) => {
    saved.current = null
    current.current = layout
    setInitial((s) => ({ layout, key: s.key + 1 }))
  }, [])

  const metadata: RenderContext = useMemo(
    () => ({
      snapshot,
      locale,
      ...(page.kind === 'project-template' ? { currentProjectId: snapshot.projects[0]?.id } : {}),
      ...(page.kind === 'post-template' ? { currentPostId: snapshot.posts[0]?.id } : {}),
    }),
    [snapshot, locale, page.kind],
  )

  const shared = useRef({ locale, setLocale, userCanPublish, page, base, saved, current, backupKey, reset })
  shared.current = { locale, setLocale, userCanPublish, page, base, saved, current, backupKey, reset }
  // Stable component identity, so Puck does not remount the toolbar (and lose its state) on each render.
  const overrides = useMemo(() => ({ headerActions: () => <Toolbar shared={shared} /> }), [])

  return (
    <>
      <Puck
        key={initial.key}
        config={puckConfig}
        data={initial.layout}
        metadata={metadata}
        onChange={(data) => {
          current.current = data
        }}
        headerTitle={`${page.title} — ${locale.toUpperCase()}`}
        viewports={localViewports}
        overrides={overrides}
      />
      {backup && (
        <div className="dd-alert" role="alert">
          Có bản chưa lưu từ {time(backup.at)} trên trình duyệt này.
          <button
            onClick={() => {
              reset(backup.layout)
              // Compare against the server copy so it shows as unsaved.
              saved.current = JSON.stringify(page.layout)
              setBackup(null)
            }}
          >
            Khôi phục
          </button>
          <button
            onClick={() => {
              localStorage.removeItem(backupKey)
              setBackup(null)
            }}
          >
            Bỏ
          </button>
        </div>
      )}
    </>
  )
}

type Shared = React.RefObject<{
  locale: Locale
  setLocale: (l: Locale) => void
  userCanPublish: boolean
  page: Props['page']
  base: React.RefObject<string>
  saved: React.RefObject<string | null>
  current: React.RefObject<Data>
  backupKey: string
  reset: (layout: Data) => void
}>

function Toolbar({ shared }: { shared: Shared }) {
  const { locale, setLocale, userCanPublish, page, base, saved, current, backupKey, reset } = shared.current
  const data = usePuck((s) => s.appState.data)
  const selected = usePuck((s) => s.selectedItem)
  const dispatch = usePuck((s) => s.dispatch)
  const json = JSON.stringify(data)
  if (saved.current === null) saved.current = json
  current.current = data
  const dirty = json !== saved.current

  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const [status, setStatus] = useState(page.status)
  const [panel, setPanel] = useState<'versions' | 'templates' | null>(null)
  const [versions, setVersions] = useState<Version[]>([])
  const [templates, setTemplates] = useState<Template[]>([])

  const act = async (fn: () => Promise<void>) => {
    setBusy(true)
    setNote(null)
    try {
      await fn()
    } catch (e) {
      const err = e as ApiError
      setNote({ bad: true, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const save = (approve = false) =>
    act(async () => {
      const body = JSON.stringify(data)
      try {
        const res = await api(`/api/pages/${page.id}/editor-save`, {
          method: 'POST',
          body: { layout: data, baseUpdatedAt: base.current, approve },
        })
        base.current = res.updatedAt
        saved.current = body
        setStatus(res.status)
        localStorage.removeItem(backupKey)
        setNote({ text: approve ? 'Đã lưu và duyệt đăng. Bấm "Đăng website" để đưa lên.' : 'Đã lưu nháp.' })
      } catch (e) {
        localStorage.setItem(backupKey, JSON.stringify({ layout: data, at: new Date().toISOString() }))
        const err = e as ApiError
        throw new ApiError(err.status, `CHƯA LƯU. ${err.message} Thay đổi của bạn vẫn còn nguyên.`)
      }
    })

  const openVersions = () =>
    act(async () => {
      setVersions((await api(`/api/pages/${page.id}/editor-versions`)).versions)
      setPanel('versions')
    })

  const restore = (versionId: string) =>
    act(async () => {
      if (!confirm('Khôi phục phiên bản này thành bản nháp mới?' + (dirty ? ' Thay đổi chưa lưu sẽ mất.' : ''))) return
      const res = await api(`/api/pages/${page.id}/editor-restore`, {
        method: 'POST',
        body: { versionId, baseUpdatedAt: base.current },
      })
      base.current = res.updatedAt
      setPanel(null)
      reset(res.layout)
    })

  const loadTemplates = async () => setTemplates((await api('/api/templates?limit=100&sort=name&depth=0')).docs)
  const openTemplates = () =>
    act(async () => {
      await loadTemplates()
      setPanel('templates')
    })

  const saveTemplate = (scope: 'section' | 'page') =>
    act(async () => {
      const name = await askText(scope === 'section' ? 'Tên mẫu cho khối đang chọn:' : 'Tên mẫu cho cả trang:')
      if (!name?.trim()) return
      await api('/api/templates', {
        method: 'POST',
        body: { name: name.trim(), scope, data: scope === 'section' ? selected : data },
      })
      await loadTemplates()
      setNote({ text: `Đã lưu mẫu "${name.trim()}".` })
    })

  const insert = (t: Template) => {
    if (t.scope === 'page' && !confirm('Thay toàn bộ bố cục trang bằng mẫu này? (Có thể Hoàn tác)')) return
    const copy = freshIds(t.data)
    dispatch({
      type: 'setData',
      recordHistory: true,
      data: (prev) => (t.scope === 'page' ? copy : { ...prev, content: [...prev.content, copy] }),
    })
    setPanel(null)
  }

  const goto = (id: string) => window.location.assign(`/editor/${id}`)

  const newPage = () =>
    act(async () => {
      const title = await askText('Tiêu đề trang mới:')
      if (!title?.trim()) return
      const suggested = title
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      const slug = await askText('Đường dẫn (slug):', suggested)
      if (!slug?.trim()) return
      goto((await api('/api/pages/editor-new', { method: 'POST', body: { title, slug } })).id)
    })

  const duplicate = () =>
    act(async () => {
      if (dirty && !confirm('Bản sao lấy từ bản đã lưu; thay đổi chưa lưu không được chép. Tiếp tục?')) return
      goto((await api(`/api/pages/${page.id}/editor-duplicate`, { method: 'POST', body: {} })).id)
    })

  return (
    <div className="dd-bar">
      <span className={`dd-state ${dirty || note?.bad ? 'bad' : ''}`} role="status">
        {dirty ? 'Chưa lưu' : status === 'published' ? 'Đã duyệt' : 'Bản nháp đã lưu'}
      </span>
      <button onClick={() => window.location.assign('/admin')}>← Quản trị</button>
      <select aria-label="Ngôn ngữ xem" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
        <option value="vi">Tiếng Việt</option>
        <option value="en">English</option>
      </select>
      <button onClick={newPage} disabled={busy}>
        Trang mới
      </button>
      <button onClick={duplicate} disabled={busy}>
        Nhân bản
      </button>
      <button onClick={openTemplates} disabled={busy}>
        Mẫu
      </button>
      <button onClick={openVersions} disabled={busy}>
        Phiên bản
      </button>
      <button className="dd-primary" onClick={() => save(false)} disabled={busy}>
        {busy ? 'Đang xử lý…' : 'Lưu nháp'}
      </button>
      {userCanPublish && (
        <button onClick={() => save(true)} disabled={busy}>
          Duyệt đăng
        </button>
      )}

      {note && (
        <div
          className="dd-alert"
          role="alert"
          style={note.bad ? undefined : { background: '#f1fbf3', color: '#0f5a22', borderColor: '#1c7c35' }}
        >
          {note.text}
          <button onClick={() => setNote(null)}>Đóng</button>
        </div>
      )}

      {panel === 'versions' && (
        <div className="dd-panel">
          <h3>
            Phiên bản đã lưu <button onClick={() => setPanel(null)}>Đóng</button>
          </h3>
          <ul>
            {versions.map((v, i) => (
              <li key={v.id}>
                <span>
                  {time(v.updatedAt)} · {v.status === 'published' ? 'đã duyệt' : 'nháp'} · {v.blocks} khối
                </span>
                {i > 0 && <button onClick={() => restore(v.id)}>Khôi phục</button>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {panel === 'templates' && (
        <div className="dd-panel">
          <h3>
            Mẫu bố cục <button onClick={() => setPanel(null)}>Đóng</button>
          </h3>
          <p>
            <button onClick={() => saveTemplate('section')} disabled={!selected}>
              Lưu khối đang chọn
            </button>{' '}
            <button onClick={() => saveTemplate('page')}>Lưu cả trang làm mẫu</button>
          </p>
          <ul>
            {templates.map((t) => (
              <li key={t.id}>
                <span>
                  {t.name} ({t.scope === 'page' ? 'cả trang' : 'một khối'})
                </span>
                <button onClick={() => insert(t)}>Chèn</button>
              </li>
            ))}
            {!templates.length && <li>Chưa có mẫu nào.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
