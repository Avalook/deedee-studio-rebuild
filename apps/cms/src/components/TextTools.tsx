'use client'

import { useField } from '@payloadcms/ui'
import React from 'react'

import { askText } from './askText'
import './publish-panel.css'

/** Bold, italic and links for the plain text boxes. The marks are what the website reads: **bold**, *italic*, [words](link). */
export function TextTools({ path }: { path?: string }) {
  const { value, setValue, path: own } = useField<string>({ potentiallyStalePath: path })
  const box = () => document.getElementById(`field-${own.replace(/\./g, '__')}`) as HTMLTextAreaElement | null

  const wrap = async (before: string, after: string, ask?: string) => {
    const area = box()
    const text = value ?? ''
    const [from, to] = [area?.selectionStart ?? text.length, area?.selectionEnd ?? text.length]
    const picked = text.slice(from, to) || (ask ? 'chữ của link' : 'chữ')
    // A link typed without "https://" would lead to a page of this website that does not exist.
    const typed = ask ? await askText(ask) : ''
    if (ask && !typed) return
    const link = typed && !/^(?:https?:|mailto:|tel:|\/|#)/i.test(typed) ? `https://${typed}` : typed
    // Marks do not reach across lines: each line gets its own.
    const done = ask ? `[${picked}](${link})` : picked.split('\n').map((line) => (line.trim() ? `${before}${line.trim()}${after}` : line)).join('\n')
    setValue(text.slice(0, from) + done + text.slice(to))
    requestAnimationFrame(() => {
      area?.focus()
      area?.setSelectionRange(from, from + done.length)
    })
  }

  return (
    <div className="dd-tools">
      <button type="button" onClick={() => wrap('**', '**')}><b>Đậm</b></button>
      <button type="button" onClick={() => wrap('*', '*')}><i>Nghiêng</i></button>
      <button type="button" onClick={() => wrap('', '', 'Dán link vào đây')}>Gắn link</button>
      <span>Bôi đen chữ rồi bấm. Xuống dòng hai lần để tách đoạn.</span>
    </div>
  )
}
