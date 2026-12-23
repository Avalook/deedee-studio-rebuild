// The public site's stylesheet, for the GrapesJS canvas (an iframe inside the admin, whose own CSS must not
// leak in). Same files the Astro build imports, so canvas and site match.
import { readFile } from 'fs/promises'
import path from 'path'

import { REPO_ROOT } from '../../../paths'

const SRC = path.join(/*turbopackIgnore: true*/ REPO_ROOT, 'packages/ui/src')
const TYPES: Record<string, string> = { '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png' }

export async function GET(_req: Request, { params }: { params: Promise<{ file: string[] }> }) {
  const name = (await params).file.join('/')
  const reply = (body: BodyInit, ext: string) => new Response(body, { headers: { 'Content-Type': TYPES[ext] } })
  try {
    if (name === 'site.css') {
      const parts = await Promise.all(
        ['tokens', 'base', 'chrome', 'home', 'work'].map((f) => readFile(path.join(SRC, 'styles', `${f}.css`), 'utf8')),
      )
      return reply(parts.join('\n').replaceAll('../assets/', '/design-assets/'), '.css')
    }
    if (/^(fonts|art)\/[a-z0-9-]+\.(woff2|webp|png)$/.test(name)) {
      return reply(new Uint8Array(await readFile(path.join(SRC, 'assets', name))), path.extname(name))
    }
  } catch {}
  return new Response('Not found', { status: 404 })
}
