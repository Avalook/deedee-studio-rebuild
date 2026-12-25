// RichBlock[] renderer. Text may carry **bold**, *italic* and [label](url); nothing else is interpreted.
import { Fragment, type ReactNode } from 'react'
import { safeUrl, type Ctx } from '../lib/ctx'
import type { RichBlock } from '../types'
import { Embed, Img, embedUrl } from './media'

const INLINE = /(\*\*(\*[^*]+\*|.+?)\*\*|\[((?:[^\[\]]|\[[^\]]*\])+)\]\(([^()\s]*(?:\([^()]*\)[^()\s]*)*)\)|(?<![\w*])\*(?!\s)([^*]+?)\*(?![\w*]))/

export function inline(value: string): ReactNode[] {
  const out: ReactNode[] = []
  let rest = value
  let key = 0
  while (rest) {
    const hit = INLINE.exec(rest)
    if (!hit) { out.push(rest); break }
    if (hit.index) out.push(rest.slice(0, hit.index))
    if (hit[2] !== undefined) out.push(<strong key={key++}>{inline(hit[2])}</strong>)
    else if (hit[3] !== undefined) out.push(<a key={key++} href={safeUrl(hit[4])}>{inline(hit[3])}</a>)
    else out.push(<em key={key++}>{inline(hit[5])}</em>)
    rest = rest.slice(hit.index + hit[0].length)
  }
  return out
}

/** Keeps the line breaks inside a paragraph. */
const lines = (value: string): ReactNode[] =>
  value.trim().split('\n').flatMap((line, i) => [...(i ? [<br key={`br${i}`} />] : []), <Fragment key={i}>{inline(line)}</Fragment>])

export function Rich({ blocks, ctx, sizes = '100vw' }: { blocks: RichBlock[]; ctx: Ctx; sizes?: string }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === 'heading') { const H = b.level === 3 ? 'h3' : 'h2'; return <H key={i}>{inline(b.text)}</H> }
        if (b.type === 'paragraph') {
          // One box may hold several paragraphs: an empty line between them, or just a new line.
          const parts = b.text.split(/\n\s*\n/).filter((part) => part.trim())
          if (parts.length > 1) return <Fragment key={i}>{parts.map((part, n) => <p key={n}>{lines(part)}</p>)}</Fragment>
          const words = b.text.trim()
          // A paragraph that is one link to a page of this site ("Liên hệ DeeDee!") is a button, as on the live site.
          const button = /^\[[^\]]+\]\(\/(?!\/)[^)\s]*\)$/.test(words)
          // Imported Wix captions are a short paragraph right under the image: all bold, all italic, or without a full stop.
          const caption = !button && blocks[i - 1]?.type === 'image' && words.length < 200 && (/^(\*\*[\s\S]*\*\*|\*[^*]*\*)$/.test(words) || !/[.!?:…]\**$/.test(words))
          return <p key={i} className={caption ? 'pa__cap' : button ? 'pa__cta' : undefined}>{lines(b.text)}</p>
        }
        if (b.type === 'list') return <ul key={i}>{b.items.map((item, n) => <li key={n}>{inline(item)}</li>)}</ul>
        if (b.type === 'image') {
          return (
            <figure key={i}>
              <Img ctx={ctx} id={b.mediaId} sizes={sizes} />
              {b.caption ? <figcaption>{b.caption}</figcaption> : null}
            </figure>
          )
        }
        return embedUrl(b.url)
          ? <Embed key={i} ctx={ctx} url={b.url} title={b.title || b.url} />
          : <p key={i}><a href={safeUrl(b.url)}>{b.title || b.url}</a></p>
      })}
    </>
  )
}
