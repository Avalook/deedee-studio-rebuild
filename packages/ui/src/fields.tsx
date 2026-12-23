// Custom Puck fields: localized text, per-breakpoint design, canvas position. Editor-only UI.
import { createUsePuck, FieldLabel } from '@puckeditor/core'
import type { CustomField, Field, Fields } from '@puckeditor/core'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { bpForWidth, FONTS, type Box, type Bp, type Design, type Layer, type Place } from './lib/style'
import { t, type Ctx } from './lib/ctx'
import type { Localized } from './types'

const input: CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '6px 8px', border: '1px solid #dcdcdc', borderRadius: 4, font: 'inherit', fontSize: 13, background: '#fff', color: '#181818' }
const small: CSSProperties = { display: 'grid', gap: 3, fontSize: 11, color: '#5a5a5a' }

export function localized(label: string, multiline = false): CustomField<Localized> {
  return {
    type: 'custom',
    label,
    render: ({ value, onChange, id, readOnly }) => (
      <FieldLabel label={label} el="div">
        {(['vi', 'en'] as const).map((lang) => {
          const props = {
            id: `${id}-${lang}`,
            'aria-label': `${label} (${lang})`,
            style: input,
            readOnly,
            value: value?.[lang] ?? '',
            placeholder: lang === 'en' ? value?.vi ?? '' : '',
            onChange: (e: { currentTarget: { value: string } }) => onChange({ ...(value ?? { vi: '' }), [lang]: e.currentTarget.value }),
          }
          return (
            <label key={lang} style={{ ...small, marginBottom: 6 }}>
              {lang.toUpperCase()}
              {multiline ? <textarea rows={4} {...props} /> : <input type="text" {...props} />}
            </label>
          )
        })}
      </FieldLabel>
    ),
  }
}

const useEditorPuck = createUsePuck()
const BP_LABEL: Record<Bp, string> = { d: 'Desktop', t: 'Tablet', m: 'Mobile' }

/** Breakpoint tabs that follow the editor's current viewport until the user picks one. */
function BpTabs({ children, filled }: { children: (bp: Bp) => ReactNode; filled: (bp: Bp) => boolean }) {
  const width = useEditorPuck((s) => s.appState.ui.viewports.current.width)
  const [chosen, setChosen] = useState<{ bp: Bp; width: unknown } | null>(null)
  const auto: Bp = typeof width === 'number' ? bpForWidth(width) : 'd'
  const bp = chosen && chosen.width === width ? chosen.bp : auto
  return (
    <div>
      <div role="tablist" style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
        {(['d', 't', 'm'] as const).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={bp === key} onClick={() => setChosen({ bp: key, width })}
            style={{ ...input, cursor: 'pointer', fontWeight: bp === key ? 700 : 400, borderColor: bp === key ? '#a139e0' : '#dcdcdc' }}>
            {BP_LABEL[key]}{filled(key) ? ' •' : ''}
          </button>
        ))}
      </div>
      {children(bp)}
    </div>
  )
}

const BOX_TEXT: [keyof Box, string, string][] = [
  ['width', 'Width', 'auto, 50%, 320'],
  ['height', 'Height', 'auto, 400'],
  ['minHeight', 'Min height', '80vh'],
  ['padding', 'Padding', '24 16'],
  ['margin', 'Margin', '0 auto'],
  ['gap', 'Gap', '16'],
  ['size', 'Font size', '32'],
  ['weight', 'Font weight', '400, 700, 900'],
  ['lineHeight', 'Line height', '1.3'],
]
const clean = <T extends object>(o: T): T | undefined => {
  const entries = Object.entries(o).filter(([, v]) => v !== '' && v !== undefined)
  return entries.length ? (Object.fromEntries(entries) as T) : undefined
}

export function designField(): CustomField<Design> {
  return {
    type: 'custom',
    label: 'Design (per device)',
    render: ({ value, onChange }) => (
      <FieldLabel label="Design (per device)" el="div">
        <BpTabs filled={(bp) => Boolean(value?.[bp])}>
          {(bp) => {
            const box: Box = value?.[bp] ?? {}
            const set = (key: keyof Box, v: unknown) => onChange({ ...value, [bp]: clean({ ...box, [key]: v }) })
            const sel = (key: 'font' | 'textAlign' | 'align', label: string, options: string[]) => (
              <label style={small}>
                {label}
                <select aria-label={`${label} ${BP_LABEL[bp]}`} style={input} value={box[key] ?? ''} onChange={(e) => set(key, e.currentTarget.value)}>
                  {['', ...options].map((o) => <option key={o} value={o}>{o || 'inherit'}</option>)}
                </select>
              </label>
            )
            return (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {BOX_TEXT.map(([key, label, hint]) => (
                  <label key={key} style={small}>
                    {label}
                    <input aria-label={`${label} ${BP_LABEL[bp]}`} style={input} value={String(box[key] ?? '')} placeholder={hint} onChange={(e) => set(key, e.currentTarget.value)} />
                  </label>
                ))}
                <label style={small}>
                  Color
                  <span style={{ display: 'flex', gap: 4 }}>
                    <input aria-label={`Color picker ${BP_LABEL[bp]}`} type="color" value={/^#[0-9a-f]{6}$/i.test(box.color ?? '') ? box.color : '#000000'} onChange={(e) => set('color', e.currentTarget.value)} style={{ width: 34, height: 30, padding: 0, border: 0 }} />
                    <input aria-label={`Color ${BP_LABEL[bp]}`} style={input} value={box.color ?? ''} placeholder="#de1095" onChange={(e) => set('color', e.currentTarget.value)} />
                  </span>
                </label>
                {sel('font', 'Font', Object.keys(FONTS))}
                {sel('textAlign', 'Text align', ['left', 'center', 'right', 'justify'])}
                {sel('align', 'Block align', ['left', 'center', 'right'])}
                <label style={small}>
                  Visibility
                  <select aria-label={`Visibility ${BP_LABEL[bp]}`} style={input} value={box.hidden === undefined ? '' : box.hidden ? 'hide' : 'show'}
                    onChange={(e) => set('hidden', e.currentTarget.value === '' ? undefined : e.currentTarget.value === 'hide')}>
                    <option value="">inherit</option>
                    <option value="show">show</option>
                    <option value="hide">hide</option>
                  </select>
                </label>
              </div>
            )
          }}
        </BpTabs>
      </FieldLabel>
    ),
  }
}

export function layerField(): CustomField<Layer> {
  return {
    type: 'custom',
    label: 'Position on canvas (%)',
    render: ({ value, onChange }) => (
      <FieldLabel label="Position on canvas (%)" el="div">
        <BpTabs filled={(bp) => Boolean(value?.[bp])}>
          {(bp) => (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
              {(['x', 'y', 'w', 'h', 'z'] as (keyof Place)[]).map((key) => (
                <label key={key} style={small}>
                  {key}
                  <input aria-label={`${key} ${BP_LABEL[bp]}`} style={input} inputMode="decimal" value={value?.[bp]?.[key] ?? ''}
                    onChange={(e) => onChange({ ...value, [bp]: clean({ ...value?.[bp], [key]: e.currentTarget.value }) })} />
                </label>
              ))}
            </div>
          )}
        </BpTabs>
      </FieldLabel>
    ),
  }
}

// ---- reference pickers. Options come from puck.metadata.snapshot through resolveFields. -----------------------
export type Source = 'image' | 'video' | 'project' | 'post' | 'testimonial'
export function options(ctx: Ctx, source: Source): { label: string; value: string }[] {
  const s = ctx.snapshot
  const list =
    source === 'project' ? s.projects.map((p) => ({ value: p.id, label: t(p.title, ctx.locale) }))
    : source === 'post' ? s.posts.map((p) => ({ value: p.id, label: t(p.title, ctx.locale) }))
    : source === 'testimonial' ? s.testimonials.map((q) => ({ value: q.id, label: q.author }))
    : Object.values(s.media).filter((m) => m.kind === source).map((m) => ({ value: m.id, label: t(m.alt, ctx.locale) || m.url.split('/').pop()! }))
  return [{ label: '—', value: '' }, ...list]
}

/** A select whose options are filled by resolveRefs from the snapshot. */
export const ref = (source: Source, label: string) => ({ type: 'select', label, options: [{ label: '—', value: '' }], dd: source }) as unknown as Field

/** Media libraries run to thousands of files: a searchable list with thumbnails instead of a select. */
function mediaPicker(ctx: Ctx, kind: 'image' | 'video', label: string) {
  const all = Object.values(ctx.snapshot.media).filter((m) => m.kind === kind)
  const name = (m: (typeof all)[number]) => t(m.alt, ctx.locale) || m.url.split('/').pop()!
  return {
    type: 'external',
    label,
    dd: kind,
    showSearch: true,
    placeholder: kind === 'image' ? 'Chọn ảnh' : 'Chọn video',
    fetchList: async ({ query }: { query?: string }) => {
      const q = (query ?? '').trim().toLowerCase()
      return all
        .filter((m) => !q || `${name(m)} ${m.url}`.toLowerCase().includes(q))
        .slice(0, 60)
        .map((m) => ({ value: m.id, title: name(m), url: m.variants?.[0]?.url ?? m.url }))
    },
    mapRow: (item: { title: string; url: string }) => ({
      'Xem trước': kind === 'image' ? <img src={item.url} alt="" loading="lazy" style={{ width: 96, height: 64, objectFit: 'cover' }} /> : '▶',
      'Tên tệp': item.title,
    }),
    mapProp: (item: { value: string }) => item.value,
    getItemSummary: (value: string) => {
      const found = ctx.snapshot.media[value]
      return found ? name(found) : value
    },
  }
}

export function resolveRefs(fields: Fields, ctx: Ctx): Fields {
  const out: Record<string, any> = {}
  for (const [name, field] of Object.entries(fields as Record<string, any>)) {
    if (field.dd === 'image' || field.dd === 'video') out[name] = mediaPicker(ctx, field.dd, field.label)
    else if (field.dd) out[name] = { ...field, options: options(ctx, field.dd) }
    else if (field.type === 'array') {
      out[name] = { ...field, arrayFields: resolveRefs(field.arrayFields, ctx) }
      const picker = field.arrayFields.ref?.dd
      if (picker) {
        // Rows of a pick list show the title of the entry, not its id.
        const names = new Map(options(ctx, picker).map((o) => [o.value, o.label]))
        out[name].getItemSummary = (item: { ref?: string }, i?: number) => (item.ref && names.get(item.ref)) || `${field.label} ${(i ?? 0) + 1}`
      }
    }
    else out[name] = field
  }
  return out as Fields
}

export const text = (label: string): Field => ({ type: 'text', label })
export const select = (label: string, values: (string | [string, string])[]): Field => ({
  type: 'select', label, options: values.map((v) => (Array.isArray(v) ? { value: v[0], label: v[1] } : { value: v, label: v })),
})
export const yesNo = (label: string): Field => ({ type: 'radio', label, options: [{ label: 'Yes', value: true }, { label: 'No', value: false }] })
export const refList = (source: Source, label: string): Field => ({ type: 'array', label, arrayFields: { ref: ref(source, label) }, getItemSummary: (item: { ref?: string }, i?: number) => item.ref || `${label} ${(i ?? 0) + 1}` }) as unknown as Field
