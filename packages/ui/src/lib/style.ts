// Per-breakpoint design overrides -> scoped CSS. The same string is emitted by the editor and the public site.

export type Box = {
  width?: string
  height?: string
  minHeight?: string
  padding?: string
  margin?: string
  gap?: string
  font?: string
  size?: string
  weight?: string
  lineHeight?: string
  color?: string
  textAlign?: '' | 'left' | 'center' | 'right' | 'justify'
  align?: '' | 'left' | 'center' | 'right'
  /** undefined = inherit from the wider breakpoint */
  hidden?: boolean
}
export type Design = { d?: Box; t?: Box; m?: Box }
export type Place = { x?: string; y?: string; w?: string; h?: string; z?: string }
export type Layer = { d?: Place; t?: Place; m?: Place }
export type Bp = 'd' | 't' | 'm'

export const BREAKPOINTS = { mobileMax: 767, tabletMax: 1023 }
export const MEDIA: Record<Bp, string> = {
  d: '',
  t: '@media (max-width:1023.98px)',
  m: '@media (max-width:767.98px)',
}
export const bpForWidth = (width: number): Bp => (width <= BREAKPOINTS.mobileMax ? 'm' : width <= BREAKPOINTS.tabletMax ? 't' : 'd')

export const FONTS: Record<string, string> = {
  Graphit: "Graphit, 'Helvetica Neue', Arial, sans-serif",
  Neulis: "Neulis, Graphit, 'Helvetica Neue', Arial, sans-serif",
  Futura: "'DeeDee Futura', Graphit, Arial, sans-serif",
  Brandon: "'DeeDee Brandon Text', Graphit, Arial, sans-serif",
}

/** Editors type CSS values; strip anything that could leave the declaration. Bare numbers mean px. */
export function css(value: string | undefined, unitless = false): string {
  const clean = String(value ?? '').replace(/[;{}<>\\"']|\/\*|url\s*\(/gi, '').trim()
  if (!clean) return ''
  if (unitless) return clean
  return clean.split(/\s+/).map((part) => (/^-?\d+(\.\d+)?$/.test(part) && part !== '0' ? `${part}px` : part)).join(' ')
}

export const safeId = (id: string) => String(id).replace(/[^a-zA-Z0-9_-]/g, '')

function wrap(bp: Bp, rules: string) {
  if (!rules) return ''
  return MEDIA[bp] ? `${MEDIA[bp]}{${rules}}` : rules
}

export function designCss(id: string, design: Design | undefined): string {
  if (!design) return ''
  const sel = `.dd-b.dd-x-${safeId(id)}`
  const textSel = `${sel},${sel} :is(h1,h2,h3,h4,p,a,li,span,button,cite,label,figcaption,blockquote)`
  let out = ''
  for (const bp of ['d', 't', 'm'] as const) {
    const box = design[bp]
    if (!box) continue
    const own: string[] = []
    const text: string[] = []
    const add = (list: string[], prop: string, value: string) => value && list.push(`${prop}:${value}`)
    add(own, 'width', css(box.width))
    if (css(box.width)) own.push('max-width:100%')
    add(own, 'height', css(box.height))
    add(own, 'min-height', css(box.minHeight))
    add(own, 'padding', css(box.padding))
    add(own, 'margin', css(box.margin))
    if (box.align === 'left') own.push('margin-inline:0 auto', 'align-self:flex-start', 'justify-self:start')
    if (box.align === 'center') own.push('margin-inline:auto', 'align-self:center', 'justify-self:center')
    if (box.align === 'right') own.push('margin-inline:auto 0', 'align-self:flex-end', 'justify-self:end')
    add(text, 'text-align', css(box.textAlign, true))
    add(text, 'font-family', box.font ? FONTS[box.font] ?? '' : '')
    add(text, 'font-size', css(box.size))
    add(text, 'font-weight', css(box.weight, true))
    add(text, 'line-height', css(box.lineHeight, true))
    add(text, 'color', css(box.color, true))
    let rules = ''
    if (own.length) rules += `${sel}{${own.join(';')}}`
    if (text.length) rules += `${textSel}{${text.join(';')}}`
    if (css(box.gap)) rules += `${sel} .dd-gap{gap:${css(box.gap)}}`
    out += wrap(bp, rules)
  }
  // Hide/show uses exclusive ranges, so "hidden on tablet only" needs no undo rule.
  const d = design.d?.hidden ?? false
  const tab = design.t?.hidden ?? d
  const mob = design.m?.hidden ?? tab
  const hide = `${sel}{display:none!important}`
  if (d) out += `@media (min-width:1024px){${hide}}`
  if (tab) out += `@media (min-width:768px) and (max-width:1023.98px){${hide}}`
  if (mob) out += `@media (max-width:767.98px){${hide}}`
  return out
}

/** Absolute position of a Canvas child. x/w are % of canvas width, y/h % of canvas height. */
export function layerCss(id: string, layer: Layer | undefined): string {
  const sel = `.dd-b.dd-b.dd-x-${safeId(id)}`
  const pct = (v: string | undefined) => {
    const c = css(v, true)
    return /^-?\d+(\.\d+)?$/.test(c) ? `${c}%` : c
  }
  const base: Place = { x: '5', y: '5', w: '40', z: '1', ...layer?.d }
  let out = ''
  for (const bp of ['d', 't', 'm'] as const) {
    const p = bp === 'd' ? base : layer?.[bp]
    if (!p) continue
    const list: string[] = []
    // !important: the editor's own stylesheet sets position:relative on every block, which would undo the layering.
    if (bp === 'd') list.push('position:absolute!important', 'margin:0')
    if (pct(p.x)) list.push(`left:${pct(p.x)}`)
    if (pct(p.y)) list.push(`top:${pct(p.y)}`)
    if (pct(p.w)) list.push(`width:${pct(p.w)}`)
    if (pct(p.h)) list.push(`height:${pct(p.h)}`)
    if (css(p.z, true)) list.push(`z-index:${css(p.z, true)}`)
    if (list.length) out += wrap(bp, `${sel}{${list.join(';')}}`)
  }
  return out
}
