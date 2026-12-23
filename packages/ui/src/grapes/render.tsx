// GrapesJS designs -> final markup. The studio canvas (browser) and the Astro build (server) call the same
// functions, so what the editor shows is what gets published. A design stores only ids; files, sizes, titles and
// links are looked up in the snapshot at render time.
import { parse, type HTMLElement } from 'node-html-parser'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { puckConfig } from '../index'
import { Page } from '../blocks/chrome'
import { BgVideo, Img } from '../blocks/media'
import { href, type Ctx } from '../lib/ctx'
import { safeId } from '../lib/style'
import { cleanProps, GRAPES_BLOCKS, HEADER_ATTR, headerOf } from './blocks'

const attr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** A DeeDee business block, rendered by the same component the Puck editor uses. */
export function renderBlock(type: string, props: Record<string, unknown>, ctx: Ctx, id: string): string {
  // hasOwn, not `in`: "__proto__" and "constructor" are not blocks.
  if (!Object.hasOwn(GRAPES_BLOCKS, type)) return ''
  const config = puckConfig.components[type] as { render: (props: any) => any; defaultProps?: object }
  const Block = config.render
  try {
    return renderToStaticMarkup(
      createElement(Block, {
        ...config.defaultProps,
        ...cleanProps(type, props),
        id: `${type}-${safeId(id || type)}`,
        puck: { dragRef: null, isEditing: false, metadata: ctx },
      }),
    )
  } catch (error) {
    // One broken block must not stop the whole website from being published.
    console.error(`Khối ${type} (${id}) không hiển thị được:`, error)
    return ''
  }
}

export function parseProps(raw: string | undefined): Record<string, unknown> {
  try {
    const value = JSON.parse(raw || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

/** Background picture or video of a section, as markup to put first inside it. */
export function renderBackground(ctx: Ctx, mediaId: string): string {
  const item = ctx.snapshot.media[mediaId]
  if (!item) return ''
  return renderToStaticMarkup(
    item.kind === 'video'
      ? createElement(BgVideo, { ctx, id: mediaId })
      : createElement(Img, { ctx, id: mediaId, className: 'dd-bg', alt: '' }),
  )
}

function fillImage(node: HTMLElement, ctx: Ctx, mediaId: string) {
  const html = renderToStaticMarkup(createElement(Img, { ctx, id: mediaId, sizes: '(min-width: 768px) 50vw, 100vw' }))
  const rendered = html ? parse(html).querySelector('img') : null
  if (!rendered) {
    node.removeAttribute('src')
    return
  }
  const alt = node.getAttribute('alt')
  for (const [name, value] of Object.entries(rendered.attributes)) node.setAttribute(name, attr(value))
  if (alt) node.setAttribute('alt', attr(alt))
}

/** English words kept on the shared layout (data-en). A missing translation stays Vietnamese. */
function translate(root: HTMLElement, ctx: Ctx) {
  if (ctx.locale !== 'en') return
  for (const node of root.querySelectorAll('[data-en]')) {
    const text = node.getAttribute('data-en')
    if (text?.trim()) node.innerHTML = attr(text).replace(/\r?\n/g, '<br>')
  }
  for (const link of root.querySelectorAll('a[href]')) {
    const to = link.getAttribute('href')!
    // Already-prefixed links stay as they are.
    if (to.startsWith('/') && !/^\/en(\/|$)/.test(to)) link.setAttribute('href', attr(href(to, 'en')))
  }
}

export function expandDesign(html: string, ctx: Ctx): string {
  const root = parse(html)
  translate(root, ctx)
  for (const node of root.querySelectorAll('[data-en]')) {
    node.removeAttribute('data-en')
    node.removeAttribute('data-en-of')
  }
  for (const node of root.querySelectorAll('[data-dd]')) {
    node.innerHTML = renderBlock(node.getAttribute('data-dd')!, parseProps(node.getAttribute('data-dd-props')), ctx, node.getAttribute('id') ?? '')
    node.removeAttribute('data-dd-props')
  }
  for (const node of root.querySelectorAll('[data-media]')) {
    const mediaId = node.getAttribute('data-media')!
    if (node.rawTagName.toLowerCase() === 'img') fillImage(node, ctx, mediaId)
    else {
      node.classList.add('dd-has-bg')
      node.insertAdjacentHTML('afterbegin', renderBackground(ctx, mediaId))
    }
  }
  return root.toString()
}

/** Settings of the first block of a type on a page, as stored (another page may borrow its words). */
export function blockProps(html: string, type: string): Record<string, unknown> {
  const node = parse(html).querySelectorAll('[data-dd]').find((n) => n.getAttribute('data-dd') === type)
  return parseProps(node?.getAttribute('data-dd-props'))
}

/** One block as a design holds it. */
export const blockHtml = (type: string, props: object) => `<div data-dd="${attr(type)}" data-dd-props="${attr(JSON.stringify(props))}"></div>`

/** `darkPhone` follows from the choice: the two dark looks are black on phones. */
const frame = (value: unknown) => {
  const header = headerOf(value)
  return { header, darkPhone: header === 'dark' || header === 'overlay-desktop', footer: true }
}

/** The site header and footer as two pieces of markup, for the studio to show around the canvas. */
export function renderChrome(ctx: Ctx, header?: unknown): { top: string; bottom: string } {
  const html = renderToStaticMarkup(createElement(Page, { ctx, ...frame(header), children: createElement('dd-slot') }))
  const [before = '', after = ''] = html.split('<dd-slot></dd-slot>')
  return {
    top: before.replace(/<main[^>]*>$/, '').replace(/^<div[^>]*>/, ''),
    bottom: after.replace(/^<\/main>/, '').replace(/<\/div>$/, ''),
  }
}

/** Whole page body with the site header and footer. html/css must already be sanitised (the CMS does that). */
export function renderDesignPage(design: { html: string; css: string }, ctx: Ctx): string {
  const box = parse(design.html).firstChild as HTMLElement | undefined
  return renderToStaticMarkup(
    createElement(Page, {
      ctx,
      ...frame(box?.getAttribute?.(HEADER_ATTR)),
      children: [
        createElement('style', { key: 'css', dangerouslySetInnerHTML: { __html: design.css } }),
        createElement('div', { key: 'html', dangerouslySetInnerHTML: { __html: expandDesign(design.html, ctx) } }),
      ],
    }),
  )
}
