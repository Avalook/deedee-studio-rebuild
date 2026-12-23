// One editor for every ordinary page: moves the pages still built with Puck to the studio (GrapesJS).
//   CMS_URL=http://localhost:8082 DD_VAR=<folder with ACCOUNTS.local.txt> node scripts/pages-to-studio.mjs [--write]
// Without --write it only reports. Running it again changes nothing.
//   - Each Puck block becomes the same DeeDee block with the same settings; the header choice moves along.
//   - The old layout stays in the page, so an admin can go back: "Versions" tab of the page, or engine = puck.
//   - A studio page whose English design is an exact copy of the Vietnamese one gets one shared layout again.
// The two templates (project, post) are not pages and stay as they are. Publish afterwards with "Đăng website".
import { isDeepStrictEqual } from 'node:util'
import { call, login } from './lib/cms.mjs'

const write = process.argv.includes('--write')
const token = await login('admin')
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** { vi, en } remembers the Vietnamese it was translated from, so a later edit can be flagged. */
const remember = (value) => {
  if (Array.isArray(value)) return value.map(remember)
  if (!value || typeof value !== 'object') return value
  if (typeof value.vi === 'string' && typeof value.en === 'string' && value.en) return { ...value, of: value.vi }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remember(v)]))
}

const { docs } = await call('/api/pages?draft=true&depth=0&locale=vi&limit=200', { token })
let moved = 0
for (const page of docs) {
  if (page.kind.endsWith('-template')) continue
  const name = `${page.title} (/${page.slug ?? ''})`
  let design
  if (page.engine === 'grapes') {
    const { vi, en } = page.design ?? {}
    if (!en || !vi || en.html !== vi.html || en.css !== vi.css || !isDeepStrictEqual(en.project, vi.project)) continue
    design = { vi }
    console.log('gộp bản EN trùng:', name)
  } else {
    const blocks = page.layout?.content ?? []
    if (!blocks.length || Object.values(page.layout.zones ?? {}).some((zone) => zone.length)) {
      console.log('BỎ QUA, cần làm tay:', name)
      continue
    }
    const header = page.layout.root?.props?.header ?? 'cream'
    const html = blocks.map(({ type, props: { id, ...props } }) => `<div data-dd="${type}" data-dd-props="${esc(JSON.stringify(remember(props)))}"></div>`).join('')
    design = { vi: { project: {}, html: `<div class="dd-design" data-dd-header="${esc(header)}">${html}</div>`, css: '' } }
    console.log('chuyển:', name, blocks.map((b) => b.type).join(', '), `· đầu trang ${header}`)
  }
  // Approving here must not release a draft nobody has looked at.
  if (page._status !== 'published') {
    console.log('  còn bản nháp chưa duyệt: duyệt hoặc bỏ nháp trước, chưa đổi gì')
    continue
  }
  moved++
  if (write) await call(`/api/pages/${page.id}?layoutWrite=1`, { method: 'PATCH', token, json: { engine: 'grapes', design, _status: 'published' } })
}
console.log(write ? `${moved} trang đã đổi. Bấm "Đăng website" để đưa lên.` : `${moved} trang sẽ đổi. Chạy lại với --write để ghi.`)
