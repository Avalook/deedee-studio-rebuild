// GrapesJS configuration: blocks, component types, style panel. No editor engine of our own.
import { parseProps, renderBackground, renderBlock } from '@dd/ui/grapes'
import { GRAPES_BLOCKS, type GrapesField, type GrapesSubField } from '@dd/ui/grapes/blocks'
import { puckConfig, type Ctx } from '@dd/ui'
import type { Component, Editor } from 'grapesjs'

import { blockIcon } from './icons'

/** Ask the host (Payload's media drawer) for a file. */
export type PickMedia = (kind: 'image' | 'video' | 'any', done: (id: string) => void) => void

const PROPS = 'data-dd-props'

function options(ctx: Ctx, of: 'projects' | 'posts' | 'testimonials'): [string, string][] {
  const { snapshot } = ctx
  if (of === 'projects') return snapshot.projects.map((p) => [p.id, p.title.vi])
  if (of === 'posts') return snapshot.posts.map((p) => [p.id, p.title.vi])
  return snapshot.testimonials.map((t) => [t.id, `${t.author}: ${t.quote.vi.slice(0, 40)}…`])
}

export const read = (component: Component) => parseProps(component.getAttributes()[PROPS])
export const write = (component: Component, key: string, value: unknown) =>
  component.addAttributes({ [PROPS]: JSON.stringify({ ...read(component), [key]: value }) })

const fallback = (type: string, key: string) => (puckConfig.components[type] as any)?.defaultProps?.[key]

/** A word that may have two languages: what to show for one of them. */
export const wordOf = (value: any, lang: string): string =>
  value && typeof value === 'object' ? String(value[lang] ?? '') : lang === 'vi' ? String(value ?? '') : ''

/** The same word with one language changed. `original` keeps Vietnamese when only English is typed. */
export function withWord(value: any, lang: string, text: string, original?: any) {
  if (lang === 'vi') return value && typeof value === 'object' ? { ...value, vi: text } : text
  return { vi: wordOf(value, 'vi') || wordOf(original, 'vi'), en: text }
}

export const defaultOf = fallback

/** What a block shows for one setting: the stored value, or the block's own default until someone changes it. */
export const shown = (component: Component, key: string): any => read(component)[key] ?? fallback(component.getAttributes()['data-dd'] ?? '', key)

const mediaButton = (text: string, onClick: () => void) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = text
  button.className = 'dd-studio__small'
  button.addEventListener('click', onClick)
  return button
}

const YES_NO: [string, string][] = [['yes', 'Có'], ['no', 'Không']]

/** A setting of a business block, kept inside the data-dd-props attribute. */
function trait(type: string, field: GrapesField, ctx: () => Ctx) {
  const translated = field.type === 'text' && field.translate
  const base = {
    name: field.key,
    label: field.label,
    getValue: ({ component }: { component: Component }) => {
      const value = shown(component, field.key)
      if (field.type === 'refs') return ((value as { ref: string }[]) ?? []).map((r) => r.ref).join(',')
      if (field.type === 'list') return JSON.stringify(value ?? [])
      if (field.type === 'yesno') return value === true ? 'yes' : 'no'
      if (field.type === 'select') return (value as string) || field.options[0]![0]
      if (translated) return wordOf(value, ctx().locale)
      return (value as string) ?? ''
    },
    setValue: ({ component, value }: { component: Component; value: any }) => {
      if (field.type === 'list') return
      if (field.type === 'yesno') return write(component, field.key, value === 'yes')
      if (field.type === 'refs') return write(component, field.key, String(value).split(',').filter(Boolean).map((ref) => ({ ref })))
      write(component, field.key, translated ? withWord(read(component)[field.key], ctx().locale, value, fallback(type, field.key)) : value)
    },
  }
  if (field.type === 'select') return { ...base, type: 'select', options: field.options.map(([id, label]) => ({ id, label })) }
  if (field.type === 'yesno') return { ...base, type: 'select', options: YES_NO.map(([id, label]) => ({ id, label })) }
  if (field.type === 'refs') return { ...base, type: 'dd-refs', of: field.of }
  if (field.type === 'media') return { ...base, type: 'dd-media-prop', kind: field.kind }
  if (field.type === 'list') return { ...base, type: 'dd-list', field }
  return { ...base, type: field.long ? 'dd-long' : 'text' }
}

export function setup(editor: Editor, ctx: () => Ctx, pick: PickMedia) {
  const { Components, Traits, Blocks } = editor

  // Words with line breaks: a one-line box would join the lines on the first edit.
  const area = (el: HTMLElement) => (el.matches('textarea') ? el : el.querySelector('textarea')) as HTMLTextAreaElement
  Traits.addType('dd-long', {
    createInput() {
      const box = document.createElement('textarea')
      box.rows = 5
      box.style.cssText = 'width:100%;padding:4px;background:transparent;border:1px solid var(--theme-elevation-250);border-radius:6px;color:inherit;resize:vertical'
      return box
    },
    onEvent({ elInput, component, trait: model }: any) {
      model.get('setValue')({ component, value: area(elInput).value })
    },
    onUpdate({ elInput, component, trait: model }: any) {
      const box = area(elInput)
      if (box !== document.activeElement) box.value = model.get('getValue')({ component })
    },
  })

  Traits.addType('dd-refs', {
    createInput({ trait: model }: any) {
      const box = document.createElement('div')
      box.className = 'dd-refs'
      box.style.cssText = 'max-height:180px;overflow:auto;text-align:left'
      // Seventy projects: type a few letters instead of scrolling.
      const search = document.createElement('input')
      search.placeholder = 'Gõ để tìm…'
      search.setAttribute('aria-label', 'Tìm trong danh sách')
      search.style.cssText = 'width:100%;margin-bottom:4px;padding:4px;background:transparent;border:1px solid var(--theme-elevation-250);border-radius:6px;color:inherit;position:sticky;top:0'
      search.addEventListener('input', (event) => {
        event.stopPropagation()
        // "tro ve" finds "Trở về".
        const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()
        const q = plain(search.value.trim())
        for (const row of box.querySelectorAll('label')) (row as HTMLElement).style.display = plain(row.textContent!).includes(q) ? 'flex' : 'none'
      })
      search.addEventListener('change', (event) => event.stopPropagation())
      box.append(search)
      for (const [id, label] of options(ctx(), model.get('of'))) {
        const row = document.createElement('label')
        row.style.cssText = 'display:flex;gap:6px;padding:2px 0'
        const check = document.createElement('input')
        check.type = 'checkbox'
        check.value = id
        row.append(check, document.createTextNode(label))
        box.append(row)
      }
      return box
    },
    onEvent({ elInput, component, trait: model }: any) {
      const ids = [...elInput.querySelectorAll('input:checked')].map((i: any) => i.value)
      write(component, model.get('name'), ids.map((ref) => ({ ref })))
      // Ticking is choosing by hand: otherwise the ticks would change nothing.
      const source = component.getTrait('source')
      if (source && ids.length) {
        write(component, 'source', 'ids')
        source.targetUpdated()
      }
    },
    onUpdate({ elInput, component, trait: model }: any) {
      const chosen = ((read(component)[model.get('name')] as { ref: string }[]) ?? []).map((r) => r.ref)
      for (const input of elInput.querySelectorAll('input[type=checkbox]')) input.checked = chosen.includes(input.value)
    },
  })

  /** The choice a list item makes, as the id of an option. */
  const chosen = (sub: GrapesSubField, value: unknown): string =>
    sub.type === 'yesno' ? (value === true ? 'yes' : 'no') : sub.type === 'select' ? (sub.options.some(([id]) => id === value) ? String(value) : sub.options[0]![0]) : ''

  /** Buttons, tiles, laurels: a short list with "add" and "remove". */
  const drawList = (box: HTMLElement, component: Component, field: Extract<GrapesField, { type: 'list' }>) => {
    const items = () => [...((shown(component, field.key) as any[]) ?? [])]
    const save = (next: any[]) => {
      write(component, field.key, next)
      drawList(box, component, field)
    }
    // Same number of items: refresh values where they stand. Rebuilding would take the cursor away from the
    // box the person has just clicked into, and what they type next would be lost.
    if (box.dataset.count === String(items().length) && box.dataset.lang === ctx().locale) {
      for (const input of box.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input,textarea,select')) {
        if (input === document.activeElement) continue
        const { index, key, translate } = input.dataset
        const value = items()[Number(index)]?.[key!]
        if (input instanceof HTMLSelectElement) input.value = chosen(field.fields.find((f) => f.key === key)!, value)
        else input.value = translate ? wordOf(value, ctx().locale) : String(value ?? '')
      }
      for (const button of box.querySelectorAll<HTMLButtonElement>('button[data-media-of]')) {
        const [index, key, label] = button.dataset.mediaOf!.split('|')
        button.textContent = `${items()[Number(index)]?.[key!] ? 'Đổi' : 'Chọn'} ${label}`
      }
      return
    }
    box.dataset.count = String(items().length)
    box.dataset.lang = ctx().locale
    box.replaceChildren()
    items().forEach((item, i) => {
      const card = document.createElement('div')
      card.style.cssText = 'border:1px solid var(--theme-elevation-250);border-radius:6px;padding:6px;margin-bottom:6px;text-align:left'
      card.append(`${field.itemName} ${i + 1}`)
      for (const sub of field.fields) {
        const change = (value: unknown) => {
          const next = items()
          next[i] = { ...next[i], [sub.key]: value }
          save(next)
        }
        if (sub.type === 'media') {
          const choose = mediaButton(`${item[sub.key] ? 'Đổi' : 'Chọn'} ${sub.label.toLowerCase()}`, () => pick(sub.kind, change))
          choose.dataset.mediaOf = `${i}|${sub.key}|${sub.label.toLowerCase()}`
          card.append(choose)
          continue
        }
        if (sub.type === 'select' || sub.type === 'yesno') {
          const list = document.createElement('select')
          list.dataset.index = String(i)
          list.dataset.key = sub.key
          list.setAttribute('aria-label', `${sub.label} ${i + 1}`)
          list.style.cssText = 'width:100%;margin-top:4px;padding:4px;background:var(--theme-input-bg);border:1px solid var(--theme-elevation-250);border-radius:6px;color:inherit'
          for (const [id, label] of sub.type === 'yesno' ? YES_NO : sub.options) list.append(new Option(`${sub.label}: ${label}`, id))
          list.value = chosen(sub, item[sub.key])
          list.addEventListener('change', (event) => {
            event.stopPropagation()
            change(sub.type === 'yesno' ? list.value === 'yes' : list.value)
          })
          card.append(list)
          continue
        }
        if (sub.hidden) continue
        const input = document.createElement(sub.long ? 'textarea' : 'input')
        input.dataset.index = String(i)
        input.dataset.key = sub.key
        if (sub.translate) input.dataset.translate = '1'
        // The site's real addresses, offered while typing a link.
        if (sub.key === 'href') input.setAttribute('list', 'dd-links')
        input.placeholder = sub.label
        input.setAttribute('aria-label', `${sub.label} ${i + 1}`)
        input.value = sub.translate ? wordOf(item[sub.key], ctx().locale) : String(item[sub.key] ?? '')
        input.style.cssText = 'width:100%;margin-top:4px;padding:4px;background:transparent;border:1px solid var(--theme-elevation-250);border-radius:6px;color:inherit'
        input.addEventListener('change', (event) => {
          event.stopPropagation()
          change(sub.translate ? withWord(items()[i]?.[sub.key], ctx().locale, input.value) : input.value)
        })
        card.append(input)
      }
      card.append(mediaButton('Xoá mục này', () => save(items().filter((_, n) => n !== i))))
      box.append(card)
    })
    box.append(mediaButton(`Thêm ${field.itemName.toLowerCase()}`, () => save([...items(), {}])))
  }
  Traits.addType('dd-list', {
    createInput({ trait: model, component }: any) {
      const box = document.createElement('div')
      drawList(box, component, model.get('field'))
      return box
    },
    onEvent() {},
    onUpdate({ elInput, component, trait: model }: any) {
      const box = elInput.tagName === 'DIV' ? elInput : elInput.firstElementChild
      if (box) drawList(box, component, model.get('field'))
    },
  })

  Traits.addType('dd-media-prop', {
    createInput({ trait: model, component }: any) {
      return mediaButton('Chọn từ thư viện', () =>
        pick(model.get('kind'), (id) => write(editor.getSelected() ?? component, model.get('name'), id)),
      )
    },
  })
  Traits.addType('dd-bg', {
    createInput() {
      const box = document.createElement('div')
      box.append(
        mediaButton('Chọn ảnh / video nền', () => pick('any', (id) => editor.getSelected()?.addAttributes({ 'data-media': id }))),
        mediaButton('Bỏ nền', () => editor.getSelected()?.removeAttributes('data-media')),
      )
      return box
    },
  })

  // Business block: an empty box in the saved design, filled by the same renderer as the public site.
  Components.addType('dd-block', {
    isComponent: (el) => (el.getAttribute?.('data-dd') ? { type: 'dd-block' } : false),
    model: {
      defaults: { droppable: false, editable: false },
      init(this: Component) {
        const type = this.getAttributes()['data-dd']
        this.set('name', GRAPES_BLOCKS[type]?.label ?? type)
        this.set('traits', (GRAPES_BLOCKS[type]?.fields ?? []).filter((field) => !('hidden' in field && field.hidden)).map((field) => trait(type, field, ctx)) as any)
      },
    },
    view: {
      init() {
        this.listenTo(this.model, 'change:attributes', () => this.render())
      },
      onRender({ el, model }: { el: HTMLElement; model: Component }) {
        const a = model.getAttributes()
        el.innerHTML = renderBlock(a['data-dd'], parseProps(a[PROPS]), ctx(), a.id || model.getId())
        // A block with nothing to show yet must still be there to click.
        if (!el.textContent?.trim() && !el.querySelector('img,video')) el.innerHTML = `<p style="padding:24px;text-align:center;border:1px dashed #999">${GRAPES_BLOCKS[a['data-dd']]?.label}: chưa có nội dung, điền ở "Thiết lập"</p>`
        for (const child of el.children) (child as HTMLElement).style.pointerEvents = 'none'
      },
    },
  })

  // A box that can carry a background picture or video, chosen from the library by id.
  Components.addType('dd-box', {
    isComponent: (el) => (el.tagName === 'SECTION' || el.getAttribute?.('data-dd-free') ? { type: 'dd-box' } : false),
    model: {
      defaults: {
        tagName: 'section',
        name: 'Khối',
        resizable: { tl: 0, tc: 0, tr: 0, cl: 0, cr: 1, bl: 0, bc: 1, br: 1 },
        traits: [{ type: 'dd-bg', name: 'dd-bg', label: 'Nền' } as any],
      },
    },
    view: {
      init() {
        this.listenTo(this.model, 'change:attributes', () => this.render())
      },
      onRender({ el, model }: { el: HTMLElement; model: Component }) {
        const id = model.getAttributes()['data-media']
        el.classList.toggle('dd-has-bg', Boolean(id))
        el.querySelectorAll(':scope > [data-dd-preview]').forEach((n) => n.remove())
        if (!id) return
        const holder = document.createElement('template')
        holder.innerHTML = renderBackground(ctx(), id)
        for (const node of [...holder.content.children]) {
          node.setAttribute('data-dd-preview', '')
          ;(node as HTMLElement).style.pointerEvents = 'none'
          // Canvas only: no script loads the video there, so give it its source directly.
          if (node instanceof HTMLVideoElement) {
            node.src = node.dataset.src ?? ''
            node.autoplay = true
          }
          if (node.tagName !== 'BUTTON') el.prepend(node)
        }
      },
    },
  })

  // Anything put inside a free area is dragged by coordinates instead of flowing with the page.
  editor.on('component:add component:drag:end', (event: any) => {
    const component: Component | undefined = event?.target ?? event
    const parent = component?.parent?.()
    if (!component || !parent?.getAttributes?.()['data-dd-free']) return
    component.set({ dmode: 'absolute' })
    if (component.getStyle().position !== 'absolute') component.addStyle({ position: 'absolute', top: '40px', left: '40px' })
  })
  editor.on('component:selected', (component: Component) => {
    if (component.parent()?.getAttributes()['data-dd-free']) component.set({ dmode: 'absolute' })
    // A DeeDee block is changed in its settings, not by typing on it: open them right away.
    if (component.get('type') === 'dd-block') editor.Panels.getButton('views', 'open-tm')?.set('active', true)
  })

  const layout = 'Bố cục'
  const basic = 'Nội dung'
  const deedee = 'Khối DeeDee'
  const cols = (n: number) => ({
    tagName: 'div',
    name: `${n} cột`,
    classes: ['dd-cols', ...(n === 3 ? ['dd-cols--3'] : [])],
    components: Array.from({ length: n }, () => ({ tagName: 'div', name: 'Cột' })),
  })
  const add = (id: string, label: string, category: string, content: unknown, extra: object = {}) =>
    Blocks.add(id, { label, category, media: blockIcon(id), content: content as any, ...extra })

  add('section', 'Khối (section)', layout, { type: 'dd-box', style: { padding: '48px 24px', 'min-height': '160px' } })
  add('free', 'Vùng tự do', layout, { type: 'dd-box', name: 'Vùng tự do', attributes: { 'data-dd-free': '1' }, classes: ['dd-free'] })
  add('cols2', '2 cột', layout, cols(2))
  add('cols3', '3 cột', layout, cols(3))
  add('heading', 'Tiêu đề', basic, { type: 'text', tagName: 'h2', classes: ['dd-title', 'dd-title--pink'], components: 'Tiêu đề' })
  add('text', 'Đoạn chữ', basic, { type: 'text', tagName: 'p', components: 'Đoạn văn bản' })
  add('image', 'Ảnh', basic, { type: 'image' }, { activate: true })
  add('button', 'Nút', basic, { type: 'link', classes: ['dd-btn', 'dd-btn--solid'], attributes: { href: '/' }, components: 'Xem thêm' })
  for (const [type, info] of Object.entries(GRAPES_BLOCKS)) {
    add(type, info.label, deedee, { type: 'dd-block', attributes: { 'data-dd': type } })
  }
}

/** The four tabs of the panel on the right, in words. */
const tab = (command: string, label: string) => ({ id: command, command, label, className: 'dd-studio__tab', togglable: false })
export const PANELS = [
  { id: 'views', buttons: [tab('open-blocks', 'Khối'), tab('open-tm', 'Thiết lập'), tab('open-sm', 'Kiểu'), tab('open-layers', 'Lớp')] },
]

/** Device widths follow the breakpoints of the site's own stylesheet. */
export const DEVICES = [
  { id: 'desktop', name: 'Máy tính', width: '' },
  { id: 'tablet', name: 'Máy tính bảng', width: '820px', widthMedia: '1023.98px' },
  { id: 'mobile', name: 'Điện thoại', width: '390px', widthMedia: '767.98px' },
]

const FONT_OPTIONS = [
  ['var(--f-body)', 'Graphit (thân bài)'],
  ['var(--f-head)', 'Neulis (tiêu đề)'],
  ["'DeeDee Futura', sans-serif", 'Futura'],
  ["'DeeDee Brandon Text', sans-serif", 'Brandon'],
].map(([id, label]) => ({ id, label }))

export const SECTORS = [
  { name: 'Kích thước & khoảng cách', open: true, properties: ['width', 'height', 'min-height', 'max-width', 'margin', 'padding', 'gap'] },
  { name: 'Chữ', open: false, properties: [{ property: 'font-family', type: 'select', options: FONT_OPTIONS }, 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'text-align'] },
  { name: 'Vị trí', open: false, properties: ['position', 'top', 'left', 'z-index'] },
  { name: 'Nền & viền', open: false, properties: ['background-color', 'border-radius', 'border', 'box-shadow', 'opacity'] },
  { name: 'Sắp xếp', open: false, properties: ['display', 'flex-direction', 'justify-content', 'align-items', 'order'] },
]
