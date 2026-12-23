// Sign-in, roles, exposure and publishing of a running staging stack, from outside, through its addresses.
//   node bench/staging-check.mjs                 (the Mac stack on 127.0.0.1)
//   SITE=… ADMIN=… PREVIEW=… node bench/staging-check.mjs   (other addresses; not a tunnel locked to emails,
//   which lets no script in)
// TEST_VIDEO=<small.mp4> is required. Creates a throwaway page, picture and video and removes them again. Publishes twice and rolls back once.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const deploy = path.join(path.dirname(fileURLToPath(import.meta.url)), '../deploy')
const SITE = process.env.SITE || 'http://localhost:8081'
const ADMIN = process.env.ADMIN || 'http://localhost:8082'
const PREVIEW = process.env.PREVIEW || 'http://localhost:8081'
const accounts = Object.fromEntries(
  readFileSync(path.join(deploy, 'ACCOUNTS.local.txt'), 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.trim().split(/\s+/))
    .map(([role, email, password]) => [role, { email, password }]),
)
const sitePass = /mật khẩu (\S+)/.exec(readFileSync(path.join(deploy, 'site-password.local.txt'), 'utf8'))[1]
const basic = { Authorization: `Basic ${Buffer.from(`deedee:${sitePass}`).toString('base64')}` }

const video_file = process.env.TEST_VIDEO
if (!video_file) throw new Error('Cần TEST_VIDEO=<tệp mp4 nhỏ>')

let failed = 0
let passed = 0
function check(name, ok, detail = '') {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : ` — ${String(detail).slice(0, 200)}`}`)
}

async function api(url, { token, method = 'GET', json, form, headers = {}, base = ADMIN } = {}) {
  const res = await fetch(base + url, {
    method,
    redirect: 'manual',
    headers: {
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `JWT ${token}` } : {}),
      ...headers,
    },
    body: form ?? (json ? JSON.stringify(json) : undefined),
  })
  const text = await res.text()
  let body = {}
  try {
    body = JSON.parse(text)
  } catch {}
  return { status: res.status, body, text, headers: res.headers }
}

// ---------- who gets in ----------
let r = await api('/', { base: SITE })
check('Web: không có mật khẩu thì 401', r.status === 401, r.status)
r = await api('/', { base: SITE, headers: basic })
check('Web: có mật khẩu thì xem được', r.status === 200, r.status)
check('Web: chặn lập chỉ mục', /noindex/.test(r.headers.get('x-robots-tag') ?? ''), r.headers.get('x-robots-tag'))
r = await api('/robots.txt', { base: SITE })
check('Web: robots.txt cấm mọi trang', /Disallow: \//.test(r.text), r.text)
r = await api('/', { base: SITE, headers: basic })
check('Web: không gắn analytics', !/googletagmanager|google-analytics|gtag\(/.test(r.text))

r = await api('/api/users/first-register', { method: 'POST', json: { email: 'intruder@example.com', password: 'x'.repeat(20) } })
check('Người lạ không tự đăng ký quản trị được', r.status === 403, r.status)
r = await api('/api/users', { method: 'POST', json: { email: 'intruder@example.com', password: 'x'.repeat(20), role: 'admin' } })
check('Người lạ không tạo được tài khoản', r.status === 403, r.status)
r = await api('/api/graphql', { method: 'POST', json: { query: '{ __typename }' } })
check('GraphQL đóng', r.status >= 400, `${r.status} ${r.text}`)
for (const url of ['/api/users', '/api/media', '/api/pages?draft=true', '/api/releases', '/api/globals/settings', '/api/templates', '/api/releases/status']) {
  r = await api(url)
  check(`Chưa đăng nhập không đọc được ${url}`, r.status === 401 || r.status === 403, `${r.status} ${r.text}`)
}
r = await api('/api/users/login', { method: 'POST', json: { email: accounts.admin.email, password: 'sai-mat-khau' } })
check('Sai mật khẩu bị từ chối', r.status === 401, r.status)

async function login(role) {
  const res = await api('/api/users/login', { method: 'POST', json: accounts[role], headers: { Origin: ADMIN } })
  if (!res.body.token) throw new Error(`Không đăng nhập được ${role}: ${res.status} ${res.text}`)
  return { token: res.body.token, user: res.body.user, cookie: res.headers.get('set-cookie') ?? '' }
}
const admin = await login('admin')
const editor = await login('editor')
const designer = await login('designer')
check('Cookie đăng nhập là HttpOnly', /HttpOnly/i.test(admin.cookie), admin.cookie.replace(/=[^;]+/, '=…'))
check('Cookie có Secure khi chạy HTTPS', !ADMIN.startsWith('https') || /Secure/i.test(admin.cookie), admin.cookie.replace(/=[^;]+/, '=…'))

const cookie = admin.cookie.split(';')[0]
r = await api('/api/users/me', { headers: { Cookie: cookie, Origin: ADMIN } })
check('Cookie dùng được từ đúng địa chỉ quản trị', Boolean(r.body.user), r.text)
r = await api('/api/users/me', { headers: { Cookie: cookie, Origin: 'https://evil.example' } })
check('CSRF: cookie gửi từ trang khác bị bỏ qua', !r.body.user, r.text)
check('CORS không mở cho trang khác', r.headers.get('access-control-allow-origin') !== 'https://evil.example' && r.headers.get('access-control-allow-origin') !== '*')

// ---------- roles ----------
for (const [name, who] of [['biên tập', editor], ['thiết kế', designer]]) {
  r = await api('/api/users', { token: who.token, method: 'POST', json: { email: `x-${Date.now()}@example.com`, password: 'x'.repeat(20), role: 'admin' } })
  check(`${name}: không tạo được tài khoản`, r.status === 403, r.status)
  await api(`/api/users/${who.user.id}`, { token: who.token, method: 'PATCH', json: { role: 'admin', canPublish: true } })
  r = await api(`/api/users/${who.user.id}?depth=0`, { token: admin.token })
  check(`${name}: không tự nâng quyền`, r.body.role !== 'admin' && !(r.body.role === 'designer' && r.body.canPublish), JSON.stringify({ role: r.body.role, canPublish: r.body.canPublish }))
}
r = await api('/api/releases/publish', { token: designer.token, method: 'POST', json: {} })
check('Thiết kế không đăng web được', r.status === 403, `${r.status} ${r.text}`)

// ---------- upload, draft, preview, publish, rollback ----------
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUqwAAAABJRU5ErkJggg==', 'base64')
const form = new FormData()
form.append('file', new Blob([png], { type: 'image/png' }), 'thu-staging.png')
form.append('_payload', JSON.stringify({ alt: 'thử' }))
r = await api('/api/media', { token: editor.token, method: 'POST', form })
const media = r.body.doc
check('Tải ảnh lên được', r.status === 201 && media?.url, `${r.status} ${r.text}`)
if (media?.url) {
  r = await api(new URL(media.url, ADMIN).pathname)
  check('Tệp ảnh mở được theo tên', r.status === 200, r.status)
}

const mp4 = readFileSync(video_file)
const videoForm = new FormData()
videoForm.append('file', new Blob([mp4], { type: 'video/mp4' }), 'thu-staging.mp4')
videoForm.append('_payload', JSON.stringify({ alt: 'thử video' }))
r = await api('/api/media', { token: editor.token, method: 'POST', form: videoForm })
const video = r.body.doc
check('Tải video lên được', r.status === 201 && video?.kind === 'video', `${r.status} ${r.text}`)
if (video?.url) {
  r = await api(new URL(video.url, ADMIN).pathname, { headers: { Range: 'bytes=0-99' } })
  check('Tệp video mở được', r.status === 200 || r.status === 206, r.status)
}

const slug = `thu-staging-${Date.now().toString(36)}`
r = await api('/api/pages/editor-new', { token: admin.token, method: 'POST', json: { title: 'Thử staging', slug, engine: 'grapes' } })
const id = r.body.id
check('Tạo trang mới', Boolean(id), `${r.status} ${r.text}`)
const current = await api(`/api/pages/${id}?draft=true&depth=0`, { token: admin.token })
const html = `<section><h1>Trang thử ${slug}</h1></section>`
r = await api(`/api/pages/${id}/design-save`, { token: admin.token, method: 'POST', json: { locale: 'vi', project: {}, html, css: '', baseUpdatedAt: current.body.updatedAt } })
check('Lưu nháp', r.status === 200, `${r.status} ${r.text}`)

async function run(action, json = {}) {
  const start = await api(`/api/releases/${action}`, { token: admin.token, method: 'POST', json })
  if (!start.body.releaseId) throw new Error(`${action}: ${start.status} ${start.text}`)
  for (let i = 0; i < 180; i++) {
    const status = await api('/api/releases/status', { token: admin.token })
    const release = status.body.releases.find((x) => x.id === start.body.releaseId)
    if (release && release.status !== 'building') return { release, status: status.body }
    await new Promise((done) => setTimeout(done, 1000))
  }
  throw new Error(`${action}: quá 3 phút`)
}
const preview = await run('preview')
check('Dựng bản xem trước', preview.release.status === 'ready', preview.release.error)
const token = new URL(preview.status.previewUrl).searchParams.get('token')
check('Địa chỉ xem trước đúng cấu hình', preview.status.previewUrl.startsWith(PREVIEW), preview.status.previewUrl.split('?')[0])
r = await api(`/${slug}/`, { base: PREVIEW, headers: basic })
check('Xem trước: không có mã thì không thấy bản nháp', [401, 404].includes(r.status) && !r.text.includes(`Trang thử ${slug}`), r.status)
r = await api(`/${slug}/?token=${token}`, { base: PREVIEW, headers: basic })
const previewCookie = (r.headers.get('set-cookie') ?? '').split(';')[0]
r = await api(`/${slug}/`, { base: PREVIEW, headers: { ...basic, Cookie: previewCookie } })
check('Xem trước: thấy bản nháp, có nhãn bản nháp', r.status === 200 && r.text.includes(slug) && r.text.includes('BẢN NHÁP'), r.status)
r = await api('/thoat-xem-truoc', { base: PREVIEW, headers: { ...basic, Cookie: previewCookie } })
check('Xem trước: thoát được', r.status === 302 && /dd_preview=;/.test(r.headers.get('set-cookie') ?? ''), r.status)
r = await api(`/${slug}/`, { base: SITE, headers: basic })
check('Bản nháp chưa lên web', r.status === 404, r.status)

const before = await run('publish')
check('Đăng web (trang chưa duyệt không lên)', before.release.status === 'live', before.release.error)
const again = await api(`/api/pages/${id}?draft=true&depth=0`, { token: admin.token })
await api(`/api/pages/${id}/design-save`, { token: admin.token, method: 'POST', json: { locale: 'vi', project: {}, html, css: '', baseUpdatedAt: again.body.updatedAt, approve: true } })
const after = await run('publish')
check('Duyệt rồi đăng web', after.release.status === 'live', after.release.error)
r = await api(`/${slug}/`, { base: SITE, headers: basic })
check('Trang đã duyệt hiện trên web', r.status === 200 && r.text.includes(slug), r.status)
const back = await run('rollback', { releaseId: before.release.id })
check('Quay lại bản trước', back.release.status !== 'failed', back.release.error)
r = await api(`/${slug}/`, { base: SITE, headers: basic })
check('Sau khi quay lại, trang mới không còn', r.status === 404, r.status)

// ---------- contact form and old addresses ----------
const send = (headers) =>
  api('/contact', { base: SITE, method: 'POST', headers: { ...basic, ...headers }, json: { form: 'contact-short-form', locale: 'vi', fields: { ho_ten: 'Thử', email_6a7e: 'thu@example.com', sdt_zalo_whats_app_telegram: '0900000000', ghi_chu: slug } } })
r = await send({ Origin: SITE })
check('Form liên hệ gửi được', r.status === 201, `${r.status} ${r.text}`)
r = await send({ Origin: 'https://evil.example' })
check('Form từ trang khác bị từ chối', r.status === 403, `${r.status} ${r.text}`)
r = await api("/all-project/bartali's-bicycle", { base: SITE, headers: basic })
check('Địa chỉ cũ chuyển sang địa chỉ mới', r.status === 301 && r.headers.get('location') === '/all-project/bartalis-bicycle', `${r.status} ${r.headers.get('location')}`)
r = await api('/..%2f..%2fapp/apps/cms/.env', { base: SITE, headers: basic })
check('Không đọc được tệp ngoài web', r.status === 404 && !/SECRET/.test(r.text), r.status)

// ---------- clean up ----------
await api(`/api/pages/${id}`, { token: admin.token, method: 'DELETE' })
if (video?.id) await api(`/api/media/${video.id}`, { token: admin.token, method: 'DELETE' })
if (media?.id) await api(`/api/media/${media.id}`, { token: admin.token, method: 'DELETE' })
const last = await run('publish')
check('Dọn trang thử và đăng lại', last.release.status === 'live', last.release.error)
console.log(`\n${passed} đạt, ${failed} lỗi`)
process.exit(failed ? 1 : 0)
