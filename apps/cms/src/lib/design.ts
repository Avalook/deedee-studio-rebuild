// A GrapesJS design is markup written in the browser, so the server treats it as untrusted: it is cleaned when
// saved and again when the snapshot is built. (A Puck layout is plain data and needs none of this.)
import postcss, { type Root } from 'postcss'
import sanitizeHtml from 'sanitize-html'

export type Design = { project?: unknown; html: string; css: string }
export type Designs = { vi?: Design; en?: Design }

const TAGS = [
  'div', 'section', 'article', 'header', 'footer', 'aside', 'main', 'nav',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'a', 'img', 'ul', 'ol', 'li', 'br', 'hr',
  'strong', 'em', 'b', 'i', 'u', 's', 'sub', 'sup', 'small', 'blockquote', 'figure', 'figcaption',
]

export function sanitizeDesignHtml(html: string): string {
  return sanitizeHtml(html.slice(0, 2_000_000), {
    allowedTags: TAGS,
    allowedAttributes: {
      '*': ['id', 'class', 'data-dd', 'data-dd-props', 'data-media', 'data-dd-free', 'data-dd-header', 'data-en', 'data-en-of', 'lang', 'title', 'aria-label'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'loading'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowProtocolRelative: false,
    transformTags: {
      // The editor's <body> becomes a plain box, so styles set on the page itself still apply.
      body: (_tag, attribs) => ({ tagName: 'div', attribs: { ...attribs, class: `dd-design ${attribs.class ?? ''}`.trim() } }),
      // A new tab must not get a handle on this page.
      a: (tagName, attribs) => ({ tagName, attribs: attribs.target ? { ...attribs, rel: 'noopener noreferrer' } : attribs }),
    },
  })
}

const AT_RULES = new Set(['media', 'supports', 'keyframes', '-webkit-keyframes', 'container'])
/** Files of this site or an inline picture: nothing that calls another host. */
const LOCAL_URL = /^url\(\s*(['"]?)(?:\/(?![/\t])[^'"()]*|data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=]*)\1\s*\)$/i

function safeValue(value: string) {
  if (/expression\s*\(|javascript:|-moz-binding|image-set\s*\(/i.test(value)) return false
  const calls = value.match(/url\s*\([^)]*\)?/gi)
  return !calls || calls.every((call) => LOCAL_URL.test(call))
}

/**
 * CSS goes inside a <style> element. It is parsed, not pattern-matched: unknown at-rules (@import, @font-face),
 * escapes, markup characters and requests to other hosts are removed; CSS that does not parse is dropped whole.
 */
export function sanitizeDesignCss(css: string): string {
  let root: Root
  try {
    root = postcss.parse(css.slice(0, 500_000))
  } catch {
    return ''
  }
  const bad = (text: string) => /[<\\]/.test(text)
  root.walkComments((comment) => void comment.remove())
  root.walkAtRules((rule) => {
    if (!AT_RULES.has(rule.name.toLowerCase()) || bad(rule.params)) rule.remove()
  })
  root.walkRules((rule) => {
    if (bad(rule.selector)) rule.remove()
  })
  root.walkDecls((decl) => {
    if (bad(decl.prop) || bad(decl.value) || /^(behavior|-moz-binding)$/i.test(decl.prop) || !safeValue(decl.value)) decl.remove()
  })
  return root.toString()
}

/** The editor's own JSON is reloaded in a signed-in browser: strip anything that could run there. */
export function sanitizeProject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeProject)
  if (typeof value === 'string') return /^\s*(javascript|vbscript|data:text\/html)/i.test(value) ? '' : value
  if (!value || typeof value !== 'object') return value
  const source = value as Record<string, unknown>
  if (/^(script|iframe|object|embed|frame|form|meta|link|base|svg|math)$/i.test(String(source.tagName ?? '')) || /^(script|iframe|video|map)$/.test(String(source.type ?? '')))
    return { tagName: 'div' }
  return Object.fromEntries(
    Object.entries(source)
      .filter(([key]) => !/^(on[a-z]+|script|script-props|script-export|srcdoc)$/i.test(key))
      .map(([key, v]) => [key, sanitizeProject(v)]),
  )
}

/**
 * Every id a design mentions: backgrounds, pictures and the settings of business blocks. Settings are JSON inside
 * an attribute, so each of their words stands between two quotes; ids come in more than one form (UUID, "m-…").
 */
export const mediaIdsIn = (html: string): string[] => [
  ...new Set([...html.matchAll(/data-media="([^"]+)"/g), ...html.matchAll(/&quot;([\w-]+)(?=&quot;)/g)].map((m) => m[1]!)),
]
