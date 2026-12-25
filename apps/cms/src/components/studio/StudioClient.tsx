'use client'

import { useListDrawer } from '@payloadcms/ui'
import type { Ctx } from '@dd/ui'
import { renderChrome, renderDesignPage } from '@dd/ui/grapes'
import { HEADER_ATTR, headerOf, HEADERS, type HeaderLook } from '@dd/ui/grapes/blocks'
import type { Locale, Snapshot } from '@dd/ui/types'
import type { Component, Editor } from 'grapesjs'
import 'grapesjs/dist/css/grapes.min.css'
import React, { useCallback, useEffect, useRef, useState } from 'react'

import { askText } from '../askText'
import { siteLinks, unknownLinks } from './links'
import { DEVICES, PANELS, SECTORS, setup } from './setup'
import { bakeEnglish, collectRows, type Row } from './translations'
import { vi } from './vi'
import './studio.css'

type Stored = { project?: any; html: string; css: string }
type Props = {
  page: { id: string; title: string; updatedAt: string; status: string; design: { vi?: Stored; en?: Stored } }
  snapshot: Snapshot
  userCanPublish: boolean
}
type Version = { id: string; updatedAt: string; status: string; engine?: string }
type Preview = { lang: Locale; width: number; designs: Record<Locale, Stored> }

const time = (iso: string) => new Date(iso).toLocaleString('vi-VN')
const TEMPLATE_CATEGORY = 'Mẫu của DeeDee'
const WIDTHS: [number, string][] = [[1280, 'Máy tính'], [820, 'Máy tính bảng'], [390, 'Điện thoại']]

/** Media documents -> the shape the renderer reads, for files uploaded after the studio was opened. */
function asMedia(doc: any) {
  const variants = Object.values<any>(doc.sizes ?? {})
    .filter((s) => s?.filename && s.width)
    .map((s) => ({ url: `/media/${s.filename}`, width: s.width }))
    .sort((a, b) => a.width - b.width)
  return {
    id: doc.id,
    kind: doc.kind === 'video' ? ('video' as const) : ('image' as const),
    url: `/media/${doc.filename}`,
    width: doc.width,
    height: doc.height,
    alt: { vi: typeof doc.alt === 'string' ? doc.alt : (doc.alt?.vi ?? '') },
    ...(variants.length ? { variants: [...variants, { url: `/media/${doc.filename}`, width: doc.width }] } : {}),
    ...(doc.poster ? { posterId: typeof doc.poster === 'object' ? doc.poster.id : doc.poster } : {}),
  }
}

/** Stored designs keep only the id of a picture; its address is looked up again on every load. */
function refreshImages(editor: Editor, ctx: Ctx) {
  const walk = (component: Component) => {
    const id = component.getAttributes()['data-media']
    if (id && component.is('image')) {
      const item = ctx.snapshot.media[id]
      component.set('src', item ? item.url : '')
    }
    component.components().forEach(walk)
  }
  walk(editor.getWrapper()!)
}

/**
 * Fill the canvas from a stored design. A page written by a script has markup but no editor project: it is read
 * from the markup. (An empty project would open as an empty page, and saving that would wipe the real one.)
 */
function fill(editor: Editor, stored: Stored | undefined) {
  if (stored?.project && Object.keys(stored.project).length) {
    editor.loadProjectData(structuredClone(stored.project))
    return
  }
  const wrapper = editor.getWrapper()!
  const body = new DOMParser().parseFromString(stored?.html ?? '', 'text/html').body
  const only = body.children.length === 1 ? body.children[0]! : null
  const box = only?.classList.contains('dd-design') ? only : null
  const header = box?.getAttribute(HEADER_ATTR)
  if (header) wrapper.addAttributes({ [HEADER_ATTR]: header })
  else wrapper.removeAttributes(HEADER_ATTR)
  editor.setComponents((box ?? body).innerHTML)
  editor.setStyle(stored?.css ?? '')
}

const SAVED = 'Đã lưu nháp.'

/**
 * Text from Word or a website brings its own fonts, colours and boxes. Only the words come in, with bold, italics,
 * links and line breaks, so that they look like the rest of the page.
 */
function pastePlain(event: ClipboardEvent) {
  const target = event.target as HTMLElement | null
  const data = event.clipboardData
  const holder = target?.closest?.('[contenteditable=true]')
  if (!holder || !data) return
  event.preventDefault()
  event.stopPropagation()
  const safe = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const words = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return safe(node.textContent!.replace(/\s+/g, ' '))
    if (!(node instanceof Element) || /^(style|script|title|meta|link|xml)$/i.test(node.tagName)) return ''
    if (node.tagName === 'BR') return '<br>'
    const inner = [...node.childNodes].map(words).join('')
    if (!inner.trim()) return inner
    if (/^(B|STRONG)$/.test(node.tagName)) return `<strong>${inner}</strong>`
    if (/^(I|EM)$/.test(node.tagName)) return `<em>${inner}</em>`
    const href = node.tagName === 'A' ? (node.getAttribute('href') ?? '') : ''
    if (/^(https?:|mailto:|tel:)/i.test(href)) return `<a href="${safe(href)}">${inner}</a>`
    return /^(P|DIV|LI|TR|H[1-6]|BLOCKQUOTE)$/.test(node.tagName) ? `${inner.trim()}<br>` : inner
  }
  const html = data.getData('text/html')
  const clean = html
    ? words(new DOMParser().parseFromString(html, 'text/html').body).trim()
    : data.getData('text/plain').trim().split(/\r?\n/).map(safe).join('<br>')
  holder.ownerDocument.execCommand('insertHTML', false, clean.replace(/(?:\s*<br>\s*)+$/, ''))
}

/** Show the site's header and footer around the page being built. They are pictures: not selectable, not saved. */
function showChrome(editor: Editor, ctx: Ctx) {
  const root = editor.getWrapper()?.getEl()
  const doc = editor.Canvas.getDocument()
  if (!root || !doc) return
  doc.querySelectorAll('[data-dd-chrome]').forEach((n) => n.remove())
  if (!doc.getElementById('dd-canvas-aids')) {
    const aids = doc.createElement('style')
    aids.id = 'dd-canvas-aids'
    // Editor only. An empty column is zero pixels tall, so nothing could be dropped into it.
    // GrapesJS paints the page white; the website's own background is on <html>.
    aids.textContent =
      'html body{background-color:transparent}.dd-cols>div{min-height:96px;outline:1px dashed #b9b9b9}' +
      '[data-gjs-type=wrapper]>:is(h1,h2,h3,h4,p,ul,ol){padding-inline:24px}[data-gjs-type=wrapper]>a{margin-inline:24px}[data-gjs-type=wrapper]>img{max-width:calc(100% - 48px);margin-inline:24px}'
    doc.head.append(aids)
  }
  const chrome = renderChrome(ctx, editor.getWrapper()!.getAttributes()[HEADER_ATTR])
  const [top, bottom] = [chrome.top, chrome.bottom].map((html) => {
    const box = doc.createElement('div')
    box.setAttribute('data-dd-chrome', '')
    box.style.cssText = 'pointer-events:none;user-select:none'
    box.innerHTML = html
    return box
  })
  if (root === doc.body) {
    root.prepend(top!)
    root.append(bottom!)
  } else {
    root.before(top!)
    root.after(bottom!)
  }
}

export function StudioClient({ page, snapshot, userCanPublish }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const editorRef = useRef<Editor | null>(null)
  const [ready, setReady] = useState(false)
  const [device, setDevice] = useState('desktop')
  const more = useRef<HTMLDetailsElement>(null)
  const [locale, setLocale] = useState<Locale>('vi')
  const [header, setHeader] = useState<HeaderLook>('cream')
  /** The website is being rebuilt with what has been approved. */
  const [publishing, setPublishing] = useState(false)
  const [status, setStatus] = useState(page.status)
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [versions, setVersions] = useState<Version[] | null>(null)
  /** English has its own layout (saved, or being started). Otherwise it follows the Vietnamese one. */
  const [separate, setSeparate] = useState(Boolean(page.design.en))
  const [rows, setRows] = useState<Row[] | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const base = useRef(page.updatedAt)
  const designs = useRef(page.design)
  const dirty = useRef(false)
  const library = useRef(snapshot)
  const pickDone = useRef<((id: string) => void) | null>(null)
  const ctx = useRef<Ctx>({ snapshot, locale: 'vi', editing: false })
  const backupKey = `dd-unsaved-design-${page.id}`
  /** Work left in this browser by a failed save or a closed window, waiting to be brought back. */
  const [recoverable, setRecoverable] = useState<{ locale: Locale; project: any; at: string } | null>(null)
  useEffect(() => {
    try {
      setRecoverable(JSON.parse(localStorage.getItem(backupKey) ?? 'null'))
    } catch {
      localStorage.removeItem(backupKey)
    }
  }, [backupKey])

  // Payload's own media list: search, paging, upload and access rules come with it.
  const [MediaDrawer, , drawer] = useListDrawer({ collectionSlugs: ['media'], uploads: true })
  const drawerRef = useRef(drawer)
  drawerRef.current = drawer

  const pick = useCallback((kind: 'image' | 'video' | 'any', done: (id: string) => void) => {
    pickDone.current = (id) => {
      const item = library.current.media[id]
      if (kind !== 'any' && item && item.kind !== kind) {
        setNote({ bad: true, text: kind === 'video' ? 'Hãy chọn một video.' : 'Hãy chọn một ảnh.' })
        return
      }
      setNote(null)
      done(id)
    }
    drawerRef.current.openDrawer()
  }, [])

  const load = useCallback((editor: Editor, lang: Locale) => {
    ctx.current.locale = lang
    fill(editor, designs.current[lang] ?? designs.current.vi)
    setHeader(headerOf(editor.getWrapper()!.getAttributes()[HEADER_ATTR]))
    refreshImages(editor, ctx.current)
    editor.UndoManager.clear()
    dirty.current = false
  }, [])

  /** Saved templates appear in the block panel next to the built-in blocks. */
  const loadTemplates = useCallback(async (editor: Editor) => {
    const res = await fetch('/api/templates?limit=200&sort=name&depth=0')
    if (!res.ok) return
    for (const doc of (await res.json()).docs) {
      if (doc.data?.engine !== 'grapes') continue
      editor.Blocks.add(`tpl-${doc.id}`, {
        label: doc.name,
        category: TEMPLATE_CATEGORY,
        content: `${doc.data.html}${doc.data.css ? `<style>${doc.data.css}</style>` : ''}`,
      })
    }
  }, [])

  useEffect(() => {
    let editor: Editor | undefined
    let cancelled = false
    void import('grapesjs').then(({ default: grapesjs }) => {
      if (cancelled || !host.current) return
      editor = grapesjs.init({
        container: host.current,
        height: '100%',
        width: 'auto',
        storageManager: false,
        i18n: { locale: 'vi', localeFallback: 'en', detectLocale: false, messages: { vi } },
        // Devices, undo and saving are in our own bar above.
        deviceManager: { devices: DEVICES },
        showDevices: false,
        panels: { defaults: PANELS as any },
        // Style the selected element only. By default a change goes to its class: one heading restyles them all.
        selectorManager: { componentFirst: true },
        styleManager: { sectors: SECTORS as any },
        canvas: { styles: ['/design-assets/site.css'] },
        assetManager: {
          custom: {
            open(props: any) {
              pick(props.types?.includes('video') ? 'video' : 'image', (id) => {
                const item = library.current.media[id]
                const target = editor!.getSelected()
                if (target?.is('image')) {
                  target.addAttributes({ 'data-media': id })
                  target.set('src', item.url)
                } else props.select?.(item.url, true)
                props.close()
              })
            },
            close() {},
          },
        },
      })
      editorRef.current = editor
      setup(editor, () => ctx.current, pick)
      // Same wrapper classes as the public page, so site styles and tokens apply. On <html>, and on every new
      // frame: loading a design replaces the canvas document, and <body> attributes belong to GrapesJS.
      const dress = (doc?: Document | null) => doc?.documentElement.classList.add('dd-page', 'dd-page--cream')
      const frame = () => {
        dress(editor!.Canvas.getDocument())
        showChrome(editor!, ctx.current)
      }
      editor.on('canvas:frame:load', ({ window: inner }: { window: Window }) => {
        dress(inner.document)
        // The wrapper is drawn just after the frame reports ready.
        setTimeout(() => editorRef.current && showChrome(editorRef.current, ctx.current), 300)
      })
      editor.on('load', () => {
        load(editor!, 'vi')
        setTimeout(frame, 300)
        editor!.Panels.getButton('views', 'open-blocks')?.set('active', true)
        editor!.runCommand('sw-visibility')
        // The settings on the right follow an undo as well.
        // (A box that has shown the old words twice in a row sees no change by itself, so each is told to look again.)
        editor!.on('undo redo', () => {
          for (const trait of editor!.getSelected()?.getTraits() ?? []) {
            trait.targetUpdated()
            trait.trigger('change:value', trait, trait.get('value'), { fromTarget: 1 })
          }
          setHeader(headerOf(editor!.getWrapper()?.getAttributes()[HEADER_ATTR]))
          showChrome(editor!, ctx.current)
        })
        editor!.on('update', () => {
          dirty.current = true
          setNote((now) => (now?.text === SAVED ? null : now))
        })
        void loadTemplates(editor!)
        setReady(true)
      })
    })
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      cancelled = true
      window.removeEventListener('beforeunload', warn)
      editorRef.current = null
      editor?.destroy()
    }
  }, [load, loadTemplates, pick])

  const onSelect = useCallback(async ({ doc }: { doc: any }) => {
    drawerRef.current.closeDrawer()
    if (!library.current.media[doc.id]) library.current.media[doc.id] = asMedia(doc)
    pickDone.current?.(String(doc.id))
  }, [])

  /** Text being typed reaches the model only when editing ends, so end it before reading. */
  const read = async (editor: Editor) => {
    const editing = editor.getEditing()
    if (editing) await (editing.view as any)?.disableEditing?.()
    return { project: editor.getProjectData(), html: editor.getHtml(), css: editor.getCss({ avoidProtected: true }) ?? '' }
  }

  const post = async (body: object) => {
    const res = await fetch(`/api/pages/${page.id}/design-save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, baseUpdatedAt: base.current }),
      signal: AbortSignal.timeout(30_000),
    })
    const json = await res.json().catch(() => null)
    if (!res.ok) throw new Error(json?.message ?? json?.errors?.[0]?.message ?? `Lỗi ${res.status}`)
    base.current = json.updatedAt
    setStatus(json.status)
  }

  const save = async (approve = false) => {
    const editor = editorRef.current!
    if (approve && !separate) {
      const rows = collectRows(editor)
      const stale = rows.filter((r) => r.stale).length
      const empty = rows.filter((r) => !r.en.trim()).length
      const warning = [stale && `${stale} dòng tiếng Việt đã sửa sau khi dịch`, empty && `${empty} dòng chưa dịch (sẽ hiện tiếng Việt)`].filter(Boolean).join(', ')
      if (!window.confirm(`Duyệt đăng cả tiếng Việt và bản dịch tiếng Anh của trang này?${warning ? `\n\nLưu ý: ${warning}.` : ''}`)) return
    }
    setBusy(true)
    setNote(null)
    const design = await read(editor)
    const broken = unknownLinks(design.html, library.current)
    try {
      await post({ locale, ...design, approve })
      designs.current = { ...designs.current, [locale]: design }
      dirty.current = false
      // A backup that has not been brought back yet stays until the person decides.
      if (!recoverable) localStorage.removeItem(backupKey)
      const what = separate ? `bản ${locale.toUpperCase()}` : 'trang (cả VI và EN)'
      const done = approve ? `Đã lưu và duyệt đăng ${what}. Bấm "Đăng website" để đưa lên.` : SAVED
      setNote(
        broken.length
          ? { bad: true, text: `${done} NHƯNG có link không dẫn tới trang nào: ${broken.join(', ')}. Sửa trước khi đăng, nếu không cả lần đăng sẽ bị dừng.` }
          : { text: done },
      )
    } catch (e) {
      localStorage.setItem(backupKey, JSON.stringify({ locale, project: design.project, at: new Date().toISOString() }))
      setNote({ bad: true, text: `${(e as Error).message} Bản đang sửa được giữ trong trình duyệt này.` })
    } finally {
      setBusy(false)
    }
  }

  // Cmd+S or Ctrl+S saves the draft, also while the page itself has the focus.
  const saveNow = useRef(() => {})
  saveNow.current = () => {
    if (!busy) void save(false)
  }
  useEffect(() => {
    if (!ready) return
    const press = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      saveNow.current()
    }
    const editor = editorRef.current!
    const inside = () => {
      editor.Canvas.getDocument()?.addEventListener('keydown', press)
      editor.Canvas.getDocument()?.addEventListener('paste', pastePlain, true)
    }
    document.addEventListener('keydown', press)
    inside()
    editor.on('canvas:frame:load', inside)
    return () => document.removeEventListener('keydown', press)
  }, [ready])

  // A crash or a closed browser must not cost the work: unsaved changes are kept in this browser every few seconds.
  // A backup still waiting for an answer is not overwritten.
  useEffect(() => {
    if (recoverable) return
    const timer = setInterval(() => {
      if (!dirty.current || !editorRef.current) return
      try {
        localStorage.setItem(backupKey, JSON.stringify({ locale, project: editorRef.current.getProjectData(), at: new Date().toISOString() }))
      } catch {
        // The browser's storage is full or off: saving still works.
      }
    }, 4000)
    return () => clearInterval(timer)
  }, [recoverable, locale, backupKey])

  const changeHeader = (value: string) => {
    const editor = editorRef.current!
    editor.getWrapper()!.addAttributes({ [HEADER_ATTR]: headerOf(value) })
    setHeader(headerOf(value))
    dirty.current = true
    showChrome(editor, ctx.current)
  }

  /** The same button as on the dashboard: puts everything approved on the website, not only this page. */
  const publish = async () => {
    const left = dirty.current ? 'Trang này còn thay đổi CHƯA LƯU, sẽ không lên web.\n\n' : status !== 'published' ? 'Bản nháp mới nhất của trang này CHƯA DUYỆT, sẽ không lên web.\n\n' : ''
    if (!window.confirm(`${left}Đưa mọi nội dung đã duyệt lên website?`)) return
    setPublishing(true)
    setNote({ text: 'Đang đăng website, thường mất dưới một phút…' })
    try {
      const res = await fetch('/api/releases/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.message ?? json.errors?.[0]?.message ?? `Lỗi ${res.status}`)
      for (;;) {
        await new Promise((done) => setTimeout(done, 1500))
        const state = await fetch('/api/releases/status').then((r) => r.json())
        const release = state.releases?.find((r: { id: string }) => r.id === json.releaseId)
        if (!release || release.status === 'building') continue
        if (release.status === 'failed') throw new Error(`Đăng không thành công, website cũ vẫn giữ nguyên. ${String(release.error ?? '').slice(0, 300)}`)
        // Sent is not the same as seen: GitHub needs a minute or two, and the bell tells when visitors have it.
        setNote({ text: state.online === false ? 'Đã gửi lên mạng. Chuông sẽ báo khi web hiện bản mới, thường sau 1–2 phút.' : 'Website đã cập nhật.' })
        break
      }
    } catch (e) {
      setNote({ bad: true, text: (e as Error).message })
    } finally {
      setPublishing(false)
    }
  }

  const goTo = (next: Locale, fresh = false) => {
    setLocale(next)
    load(editorRef.current!, next)
    setTimeout(() => {
      if (!editorRef.current) return
      showChrome(editorRef.current, ctx.current)
      // Putting the saved page on the canvas is not a change by the person.
      if (!fresh) dirty.current = false
    }, 300)
  }

  const switchLocale = (next: Locale) => {
    if (next === locale) return
    if (dirty.current && !window.confirm('Có thay đổi chưa lưu. Chuyển ngôn ngữ sẽ bỏ thay đổi đó?')) return
    goTo(next)
  }

  const split = () => {
    if (dirty.current) return setNote({ bad: true, text: 'Hãy bấm "Lưu nháp" trước, rồi mới tách bố cục tiếng Anh.' })
    if (!window.confirm('Tạo bố cục riêng cho tiếng Anh? Từ đó sửa bố cục tiếng Việt sẽ không tự đổi bản tiếng Anh.')) return
    setSeparate(true)
    goTo('en', true)
    bakeEnglish(editorRef.current!)
    dirty.current = true
    setNote({ text: 'Đang soạn bố cục riêng cho tiếng Anh. Bấm "Lưu nháp" để giữ lại.' })
  }

  const merge = async () => {
    // Unsaved Vietnamese work would be replaced by the saved page. Unsaved English work is being thrown away anyway.
    if (dirty.current && locale === 'vi') return setNote({ bad: true, text: 'Hãy bấm "Lưu nháp" trước, rồi mới dùng chung bố cục.' })
    if (!window.confirm('Bỏ bố cục riêng của tiếng Anh, quay về dùng chung bố cục tiếng Việt? Bố cục riêng còn lấy lại được ở "Phiên bản".')) return
    try {
      if (designs.current.en) await post({ locale: 'en', remove: true })
      designs.current = { vi: designs.current.vi }
      setSeparate(false)
      goTo('vi')
      setNote({ text: 'Tiếng Anh đã dùng chung bố cục. Kiểm lại "Bản dịch EN".' })
    } catch (e) {
      setNote({ bad: true, text: (e as Error).message })
    }
  }

  const applyRows = () => {
    for (const row of rows ?? []) row.apply(row.en)
    setRows(null)
    setNote({ text: 'Đã ghi bản dịch vào trang. Bấm "Xem thử" để kiểm, rồi "Lưu nháp".' })
  }

  const openPreview = async () => {
    const current = await read(editorRef.current!)
    const viDesign = locale === 'vi' ? current : (designs.current.vi ?? current)
    const enDesign = locale === 'en' ? current : separate ? (designs.current.en ?? viDesign) : viDesign
    setPreview({ lang: locale, width: 1280, designs: { vi: viDesign, en: enDesign } })
  }

  const previewDoc = (p: Preview) =>
    `<!doctype html><html lang="${p.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="${location.origin}/design-assets/site.css"><base href="${location.origin}/"></head><body>${renderDesignPage(asPublished(p.designs[p.lang]), { ...ctx.current, snapshot: library.current, locale: p.lang })}</body></html>`

  /** The server turns the editor's <body> into <div class="dd-design">; the preview must do the same. */
  const asPublished = (d: Stored) => ({ ...d, html: d.html.replace(/^<body/, '<div class="dd-design"').replace(/<\/body>$/, '</div>') })

  const saveTemplate = async () => {
    const editor = editorRef.current!
    const wrapper = editor.getWrapper()!
    const selected = editor.getSelected()
    const whole = !selected || selected === wrapper
    const name = await askText(whole ? 'Đặt tên mẫu cho CẢ TRANG' : `Đặt tên mẫu cho phần đang chọn (${selected!.getName()})`)
    if (!name) return
    const html = whole ? editor.getHtml().replace(/^<body[^>]*>|<\/body>$/g, '') : selected!.toHTML()
    const css = (whole ? editor.getCss({ avoidProtected: true }) : editor.getCss({ component: selected, avoidProtected: true } as any)) ?? ''
    const res = await fetch('/api/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, scope: whole ? 'page' : 'section', data: { engine: 'grapes', html, css } }),
    })
    if (!res.ok) return setNote({ bad: true, text: 'Không lưu được mẫu.' })
    await loadTemplates(editor)
    setNote({ text: `Đã lưu mẫu "${name}". Mẫu nằm trong bảng khối, nhóm "${TEMPLATE_CATEGORY}".` })
  }

  /** A linked copy: change one, the others on this page follow. */
  const linkedCopy = () => {
    const editor = editorRef.current!
    const selected = editor.getSelected()
    const parent = selected?.parent()
    if (!selected || !parent) return setNote({ bad: true, text: 'Hãy chọn một phần trên trang trước.' })
    const { Components } = editor
    if (!Components.getSymbolInfo(selected).isSymbol) Components.addSymbol(selected)
    const copy = Components.addSymbol(selected)
    if (copy) parent.append(copy, { at: selected.index() + 1 })
    setNote({ text: 'Đã thêm một bản liên kết ngay bên dưới. Sửa một bản, bản kia đổi theo (trong trang này).' })
  }

  const showVersions = async () => {
    if (versions) return setVersions(null)
    const res = await fetch(`/api/pages/${page.id}/editor-versions`)
    // A version from before the page moved to this studio cannot be opened here (admins: "Versions" tab of the page).
    setVersions((await res.json()).versions.filter((v: Version) => v.engine === 'grapes'))
  }

  const recover = () => {
    const editor = editorRef.current!
    if (!recoverable || !window.confirm('Thay bản đang hiện bằng bản chưa lưu được trước đó?')) return
    if (recoverable.locale === 'en') setSeparate(true)
    setLocale(recoverable.locale)
    ctx.current.locale = recoverable.locale
    editor.loadProjectData(recoverable.project)
    refreshImages(editor, ctx.current)
    setHeader(headerOf(editor.getWrapper()!.getAttributes()[HEADER_ATTR]))
    setTimeout(() => editorRef.current && showChrome(editorRef.current, ctx.current), 300)
    dirty.current = true
    setRecoverable(null)
    setNote({ text: 'Đã lấy lại bản chưa lưu. Xem kỹ rồi bấm lưu.' })
  }

  const restore = async (versionId: string) => {
    if (!window.confirm(dirty.current ? 'Có thay đổi chưa lưu. Khôi phục phiên bản sẽ bỏ phần đó. Tiếp tục?' : 'Đưa bản nháp của trang về phiên bản này?')) return
    const res = await fetch(`/api/pages/${page.id}/editor-restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId, baseUpdatedAt: base.current }),
    })
    const json = await res.json()
    if (!res.ok) return setNote({ bad: true, text: json.message ?? 'Không khôi phục được.' })
    dirty.current = false
    if (!recoverable) localStorage.removeItem(backupKey)
    window.location.reload()
  }

  const button = (label: string, onClick: () => void, disabled = false, look = '') => (
    <button type="button" className={look} disabled={!ready || disabled} onClick={onClick}>{label}</button>
  )
  const icon = (label: string, path: string, onClick: () => void) => (
    <button type="button" className="dd-studio__icon" aria-label={label} title={label} disabled={!ready} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
    </button>
  )
  /** In the "Thêm" menu, which closes once something in it was chosen. */
  const item = (label: string, onClick: () => void) => button(label, () => {
    if (more.current) more.current.open = false
    onClick()
  })

  // The "Thêm" menu closes on a click anywhere else, and with Escape.
  useEffect(() => {
    const close = (event: Event) => {
      const menu = more.current
      if (!menu?.open) return
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menu.contains(event.target as Node)) menu.open = false
    }
    // A click on the page being built happens in another document: this one only loses the focus.
    const away = () => more.current && (more.current.open = false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    window.addEventListener('blur', away)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
      window.removeEventListener('blur', away)
    }
  }, [])

  return (
    <div className="dd-studio">
      <div className="dd-studio__bar">
        <a href="/admin">← Trang chính</a>
        <strong className="dd-studio__title" title={page.title}>{page.title}</strong>
        <span className="dd-studio__state">{status === 'published' ? 'Đã duyệt' : 'Nháp'}</span>
        <span className="dd-studio__gap" />
        <span className="dd-studio__group" role="group" aria-label="Cỡ màn hình">
          {DEVICES.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-pressed={device === d.id}
              disabled={!ready}
              onClick={() => {
                editorRef.current!.Devices.select(d.id)
                setDevice(d.id)
              }}
            >
              {d.name}
            </button>
          ))}
        </span>
        <span className="dd-studio__gap" />
        {icon('Hoàn tác', 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', () => editorRef.current?.UndoManager.undo())}
        {icon('Làm lại', 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', () => editorRef.current?.UndoManager.redo())}
        {separate ? (
          <>
            {(['vi', 'en'] as const).map((l) => (
              <button key={l} type="button" aria-pressed={locale === l} disabled={!ready} onClick={() => switchLocale(l)}>{l.toUpperCase()}</button>
            ))}
          </>
        ) : (
          button('Bản dịch EN', () => setRows(collectRows(editorRef.current!)))
        )}
        {button('Xem thử', openPreview)}
        <details className="dd-studio__more" ref={more}>
          <summary>Thêm</summary>
          <div>
            <label>
              Đầu trang
              <select value={header} disabled={!ready} onChange={(e) => changeHeader(e.target.value)}>
                {HEADERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            {item('Lưu làm mẫu', saveTemplate)}
            {item('Bản liên kết', linkedCopy)}
            {separate ? item('Dùng chung bố cục', merge) : item('Tách bố cục EN', split)}
            {item('Phiên bản', showVersions)}
          </div>
        </details>
        {recoverable && button(`Lấy lại bản chưa lưu (${time(recoverable.at)})`, recover)}
        {recoverable && button('Bỏ bản đó', () => {
          if (!window.confirm('Bỏ hẳn bản chưa lưu? Không lấy lại được nữa.')) return
          localStorage.removeItem(backupKey)
          setRecoverable(null)
        })}
        {button('Lưu nháp', () => save(false), busy)}
        {userCanPublish && button('Lưu & duyệt đăng', () => save(true), busy, 'dd-studio__main')}
        {userCanPublish && button('Đăng website', publish, busy || publishing)}
      </div>
      {note && <div className={`dd-studio__note${note.bad ? ' dd-studio__note--bad' : ''}`} role="status">{note.text}</div>}
      {versions && (
        <ul className="dd-studio__versions" aria-label="Phiên bản">
          <li><strong>Phiên bản</strong><button type="button" onClick={() => setVersions(null)}>Đóng</button></li>
          {versions.map((v) => (
            <li key={v.id}>
              {time(v.updatedAt)} · {v.status === 'published' ? 'đã duyệt' : 'nháp'}
              <button type="button" onClick={() => restore(v.id)}>Khôi phục</button>
            </li>
          ))}
        </ul>
      )}
      <div className="dd-studio__canvas">
        <div ref={host} />
      </div>
      {rows && (
        <div className="dd-studio__overlay" role="dialog" aria-label="Bản dịch tiếng Anh">
          <div className="dd-studio__bar">
            <strong>Bản dịch tiếng Anh (bố cục dùng chung)</strong>
            <span>Còn trống {rows.filter((r) => !r.en.trim()).length}/{rows.length} dòng. Dòng trống sẽ hiện tiếng Việt.</span>
            <span className="dd-studio__gap" />
            <button type="button" onClick={() => setRows(null)}>Huỷ</button>
            <button type="button" onClick={applyRows}>Ghi bản dịch</button>
          </div>
          <div className="dd-studio__rows">
            {rows.map((row, i) => (
              <label key={row.key}>
                <span><small>{row.where}{row.stale ? ' · ⚠ tiếng Việt đã sửa sau khi dịch' : ''}</small>{row.vi}</span>
                <textarea aria-label={`EN: ${row.vi}`} rows={2} value={row.en} onChange={(e) => setRows(rows.map((r, n) => (n === i ? { ...r, en: e.target.value } : r)))} />
              </label>
            ))}
            {!rows.length && <p>Trang chưa có chữ nào.</p>}
          </div>
        </div>
      )}
      {preview && (
        <div className="dd-studio__overlay" role="dialog" aria-label="Xem thử">
          <div className="dd-studio__bar">
            <strong>Xem thử bản đang sửa (chưa chạy hiệu ứng)</strong>
            <span className="dd-studio__gap" />
            {(['vi', 'en'] as const).map((l) => (
              <button key={l} type="button" aria-pressed={preview.lang === l} onClick={() => setPreview({ ...preview, lang: l })}>{l.toUpperCase()}</button>
            ))}
            {WIDTHS.map(([width, label]) => (
              <button key={width} type="button" aria-pressed={preview.width === width} onClick={() => setPreview({ ...preview, width })}>{label}</button>
            ))}
            <button type="button" onClick={() => setPreview(null)}>Đóng</button>
          </div>
          <div className="dd-studio__frame">
            <iframe title="Xem thử" sandbox="allow-same-origin" style={{ width: preview.width }} srcDoc={previewDoc(preview)} />
          </div>
        </div>
      )}
      <datalist id="dd-links">
        {siteLinks(snapshot).map((url) => (
          <option key={url} value={url} />
        ))}
      </datalist>
      <MediaDrawer onSelect={onSelect} />
    </div>
  )
}
