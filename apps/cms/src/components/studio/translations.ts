// English words on the shared layout: collect every sentence of a page, then write the answers back.
// Free text keeps its English in data-en; a business block keeps { vi, en } in its settings.
import { GRAPES_BLOCKS } from '@dd/ui/grapes/blocks'
import type { Component, Editor } from 'grapesjs'

import { defaultOf, read, shown, withWord, wordOf, write } from './setup'

export type Row = { key: string; where: string; vi: string; en: string; stale: boolean; apply: (en: string) => void }

/** `of` remembers which Vietnamese sentence a translation was made from, so a later edit can be flagged. */
const outdated = (en: string, of: unknown, vi: string) => Boolean(en && typeof of === 'string' && of !== vi)

export function collectRows(editor: Editor): Row[] {
  const rows: Row[] = []
  const walk = (component: Component) => {
    const attributes = component.getAttributes()
    const type = attributes['data-dd']
    if (type) return blockRows(component, type, rows)
    if (component.is('text') || component.is('link')) {
      const vi = (component.getEl()?.innerText ?? '').trim()
      if (vi)
        rows.push({
          key: component.getId(),
          where: component.getName(),
          vi,
          en: attributes['data-en'] ?? '',
          stale: outdated(attributes['data-en'] ?? '', attributes['data-en-of'], vi),
          apply: (en) => (en.trim() ? component.addAttributes({ 'data-en': en, 'data-en-of': vi }) : component.removeAttributes(['data-en', 'data-en-of'])),
        })
      // The words inside (bold, italic) belong to this row.
      return
    }
    component.components().forEach(walk)
  }
  walk(editor.getWrapper()!)
  return rows
}

function blockRows(component: Component, type: string, rows: Row[]) {
  const info = GRAPES_BLOCKS[type]
  for (const field of info?.fields ?? []) {
    if (field.type === 'text' && field.translate) {
      const value = read(component)[field.key] ?? defaultOf(type, field.key)
      // Links follow /en by themselves: only ask for words.
      if (!field.key.toLowerCase().endsWith('href') && wordOf(value, 'vi'))
        rows.push({
          key: `${component.getId()}.${field.key}`,
          where: `${info!.label} · ${field.label}`,
          vi: wordOf(value, 'vi'),
          en: wordOf(value, 'en'),
          stale: outdated(wordOf(value, 'en'), (value as any)?.of, wordOf(value, 'vi')),
          apply: (en) => write(component, field.key, { ...(withWord(read(component)[field.key], 'en', en, defaultOf(type, field.key)) as object), of: wordOf(value, 'vi') }),
        })
    }
    if (field.type === 'list') {
      const items = (shown(component, field.key) as any[]) ?? []
      items.forEach((item, i) => {
        for (const sub of field.fields) {
          if (sub.type !== 'text' || !sub.translate || sub.key === 'href' || !wordOf(item[sub.key], 'vi')) continue
          rows.push({
            key: `${component.getId()}.${field.key}.${i}.${sub.key}`,
            where: `${info!.label} · ${field.itemName} ${i + 1}`,
            vi: wordOf(item[sub.key], 'vi'),
            en: wordOf(item[sub.key], 'en'),
            stale: outdated(wordOf(item[sub.key], 'en'), item[sub.key]?.of, wordOf(item[sub.key], 'vi')),
            apply: (en) => {
              const next = [...((shown(component, field.key) as any[]) ?? [])]
              next[i] = { ...next[i], [sub.key]: { ...(withWord(next[i]?.[sub.key], 'en', en) as object), of: wordOf(item[sub.key], 'vi') } }
              write(component, field.key, next)
            },
          })
        }
      })
    }
  }
}

/** Starting a separate English layout: the translations become the words of the copy. */
export function bakeEnglish(editor: Editor) {
  const walk = (component: Component) => {
    const en = component.getAttributes()['data-en']
    if (en) {
      component.components(en.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>'))
      component.removeAttributes('data-en')
      return
    }
    component.components().forEach(walk)
  }
  walk(editor.getWrapper()!)
}
