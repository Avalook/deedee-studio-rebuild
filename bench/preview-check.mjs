// Builds a preview and compares the promo page with the published one, byte for byte.
//   CMS_URL=… DD_VAR=… SITE_URL=… PREVIEW_URL=… node bench/preview-check.mjs
import { call, login } from '../scripts/lib/cms.mjs'

const token = await login('admin')
const { releaseId } = await call('/api/releases/preview', { method: 'POST', token, json: {} })
let release
for (;;) {
  const status = await call('/api/releases/status', { token })
  release = status.releases.find((r) => r.id === releaseId)
  if (release.status === 'failed') throw new Error(release.error)
  if (release.status === 'ready') {
    var previewUrl = status.previewUrl
    break
  }
  await new Promise((r) => setTimeout(r, 2000))
}
const first = await fetch(previewUrl, { redirect: 'manual' })
const cookie = first.headers.get('set-cookie')?.split(';')[0]
const route = '/khuyen-mai-mau/'
const preview = await (await fetch(process.env.PREVIEW_URL + route, { headers: { cookie } })).text()
const live = await (await fetch(process.env.SITE_URL + route)).text()
const stranger = (await fetch(process.env.PREVIEW_URL + route)).status
// List the tags that differ, so an intended difference (a preview banner, noindex) can be told from a real one.
const tags = (html) => html.split(/(?=<)/)
const count = (list) => list.reduce((map, t) => map.set(t, (map.get(t) ?? 0) + 1), new Map())
const only = (a, b) => { const other = count(tags(b)); return tags(a).filter((t) => (other.get(t) ? (other.set(t, other.get(t) - 1), false) : true)).map((t) => t.slice(0, 200)) }
console.log(JSON.stringify({ identical: preview === live, previewBytes: preview.length, liveBytes: live.length, withoutToken: stranger, onlyPreview: only(preview, live), onlyLive: only(live, preview) }))
