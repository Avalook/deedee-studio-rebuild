// Publishing acceptance (part 7 of the M1 brief). Runs against the local stack started by scripts/dev.sh.
// usage: node bench/acceptance.mjs <outDir> <scratchDir>
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { accounts, call, login, ROOT, VAR } from '../scripts/lib/cms.mjs'

const [outDir, scratch] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const results = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sh = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const sql = (db, q) => sh('docker', ['exec', 'deedee_poc_db', 'psql', '-U', 'poc', '-d', db, '-Atc', q]).trim()

async function check(id, name, fn) {
  const started = Date.now()
  try {
    const evidence = await fn()
    results.push({ id, name, pass: true, evidence, ms: Date.now() - started })
  } catch (e) {
    results.push({ id, name, pass: false, evidence: e.message.slice(0, 500), ms: Date.now() - started })
  }
  const r = results.at(-1)
  console.log(r.pass ? 'PASS' : 'FAIL', id, name, '—', JSON.stringify(r.evidence).slice(0, 300))
  writeFileSync(path.join(outDir, 'acceptance.json'), JSON.stringify(results, null, 1))
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }

let token = await login('admin')
const site = async (route) => {
  const res = await fetch('http://localhost:4400' + route)
  return { status: res.status, text: await res.text() }
}
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12)

async function release(action, body) {
  const started = Date.now()
  const { releaseId } = await call(`/api/releases/${action}`, { method: 'POST', token, json: body ?? {} })
  for (let i = 0; i < 600; i++) {
    await sleep(250)
    const s = await call('/api/releases/status', { token })
    const r = s.releases.find((x) => x.id === releaseId)
    if (!s.busy && r && r.status !== 'building') return { ...r, wallMs: Date.now() - started, previewUrl: s.previewUrl }
  }
  throw new Error('release timed out')
}

const bySlug = async (collection, slug) =>
  (await call(`/api/${collection}?where[slug][equals]=${encodeURIComponent(slug)}&limit=1&depth=0&draft=true`, { token })).docs[0]

async function upload(name, type, bytes, alt) {
  const form = new FormData()
  form.append('file', new Blob([bytes], { type }), name)
  form.append('_payload', JSON.stringify({ alt }))
  return call('/api/media', { method: 'POST', token, form, ok: false })
}

const samplePng = () => {
  const file = path.join(scratch, 'acc-cover.png')
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1200x800:rate=1', '-frames:v', '1', file])
  return readFileSync(file)
}

let baseline
await check('P0', 'Xuất bản đầu tiên từ dữ liệu đã nhập', async () => {
  const r = await release('publish')
  expect(r.status === 'live', `status ${r.status}: ${r.error}`)
  baseline = r
  expect((await site('/')).status === 200, 'home not 200')
  return { release: r.id, pages: r.pageCount, wallMs: r.wallMs }
})

const chivalware = await bySlug('projects', 'chivalware')
const originalTitle = chivalware?.title
const draftTitle = `Chivalware NHÁP ${Date.now()}`
const route = '/all-project/chivalware'

await check('1', 'Lưu nháp không đổi website đã xuất bản (kể cả sau khi Publish)', async () => {
  const before = hash((await site(route)).text)
  await call(`/api/projects/${chivalware.id}?locale=vi&draft=true`, { method: 'PATCH', token, json: { title: draftTitle, _status: 'draft' } })
  const afterSave = hash((await site(route)).text)
  const r = await release('publish')
  const page = (await site(route)).text
  expect(before === afterSave, 'live changed on save')
  expect(r.status === 'live' && !page.includes(draftTitle), 'draft leaked into publish')
  return { before, afterSave, publish: r.status, draftVisibleLive: false }
})

await check('2', 'Preview hiển thị bản nháp, đúng bộ dựng thật, và không mở cho người lạ', async () => {
  const r = await release('preview')
  expect(r.status === 'ready', `status ${r.status}: ${r.error}`)
  const open = await fetch('http://localhost:4401' + route)
  expect(open.status >= 400, `preview open without token: ${open.status}`)
  const first = await fetch(r.previewUrl, { redirect: 'manual' })
  const cookie = first.headers.get('set-cookie')?.split(';')[0]
  const html = await (await fetch('http://localhost:4401' + route, { headers: { cookie } })).text()
  expect(html.includes(draftTitle), 'preview misses draft')
  return { wallMs: r.wallMs, withoutToken: open.status, draftInPreview: true }
})

await check('4', 'Build/validate thất bại thì website cũ còn nguyên', async () => {
  const before = hash((await site('/')).text)
  const settings = await call('/api/globals/settings?depth=0&locale=vi', { token, ok: false })
  expect(settings.status === 200, `settings ${settings.status}`)
  const nav = settings.body.nav
  const broken = nav.map((n, i) => (i === 0 ? { ...n, href: '/trang-khong-ton-tai-acc' } : n))
  await call('/api/globals/settings?locale=vi', { method: 'POST', token, json: { nav: broken, _status: 'published' } })
  let r
  try {
    r = await release('publish')
  } finally {
    await call('/api/globals/settings?locale=vi', { method: 'POST', token, json: { nav, _status: 'published' } })
  }
  expect(r.status === 'failed', `expected failure, got ${r.status}`)
  expect(hash((await site('/')).text) === before, 'live site changed')
  return { status: r.status, error: (r.error || '').slice(0, 160), liveUnchanged: true }
})

await check('5', 'Hai người cùng sửa: người lưu sau bị chặn, không ghi đè', async () => {
  const editorToken = await login('editor')
  const page = await call('/api/pages/page-contact-us?depth=0&draft=true&locale=all', { token })
  const save = (tk, marker) => call('/api/pages/page-contact-us/editor-save', {
    method: 'POST', token: tk, ok: false,
    json: { layout: { ...page.layout, root: { props: { ...(page.layout.root.props || {}), accMarker: marker } } }, baseUpdatedAt: page.updatedAt },
  })
  const [a, b] = [await save(token, 'A'), await save(editorToken, 'B')]
  const now = await call('/api/pages/page-contact-us?depth=0&draft=true&locale=all', { token })
  expect(a.status === 200 && b.status === 409, `statuses ${a.status}/${b.status}`)
  expect(now.layout.root.props.accMarker === 'A', 'second writer overwrote')
  return { first: a.status, second: b.status, kept: 'A' }
})

await check('7', 'Upload ảnh lỗi: bị từ chối, không tạo bản ghi rác', async () => {
  const count = async () => (await call('/api/media?limit=1&depth=0', { token })).totalDocs
  const before = await count()
  const corrupt = await upload('hong.png', 'image/png', Buffer.from('not an image at all'), 'hỏng')
  const wrongType = await upload('script.html', 'text/html', Buffer.from('<script>1</script>'), 'sai loại')
  const after = await count()
  expect(corrupt.status >= 400 && wrongType.status >= 400, `statuses ${corrupt.status}/${wrongType.status}`)
  expect(before === after, `media count ${before} -> ${after}`)
  return { corrupt: corrupt.status, wrongType: wrongType.status, count: after }
})

await check('8', 'Xoá media đang được tham chiếu bị chặn', async () => {
  const id = chivalware.cover
  const res = await call(`/api/media/${id}`, { method: 'DELETE', token, ok: false })
  expect(res.status === 409, `status ${res.status}`)
  return { status: res.status, message: res.body?.errors?.[0]?.message?.slice(0, 160) }
})

let coverRelease
await check('C', 'Đổi ảnh bìa Chivalware một lần, mọi nơi dùng đổi theo', async () => {
  await call(`/api/projects/${chivalware.id}?locale=vi`, { method: 'PATCH', token, json: { title: originalTitle, _status: 'published' } })
  const media = await upload('acc-anh-moi.png', 'image/png', samplePng(), 'Ảnh thử nghiệm thu')
  expect(media.status === 201, `upload ${media.status}`)
  await call(`/api/projects/${chivalware.id}`, { method: 'PATCH', token, json: { cover: media.body.doc.id, _status: 'published' } })
  const r = await release('publish')
  expect(r.status === 'live', `status ${r.status}: ${r.error}`)
  coverRelease = r
  const seen = {}
  for (const p of ['/', '/our-work', route, '/en/all-project/chivalware']) seen[p] = (await site(p)).text.includes('acc-anh-moi')
  expect(seen['/our-work'] && seen[route], `not propagated: ${JSON.stringify(seen)}`)
  return { wallMs: r.wallMs, pagesShowingNewImage: seen }
})

await check('9', 'Khôi phục phiên bản đã xuất bản trước đó', async () => {
  const r = await release('rollback', { releaseId: baseline.id })
  expect(r.status === 'ready' || r.status === 'live', `status ${r.status}: ${r.error}`)
  expect(!(await site(route)).text.includes('acc-anh-moi'), 'new image still live')
  return { backTo: baseline.id, wallMs: r.wallMs }
})

await check('10', 'Publish lại sau rollback', async () => {
  const r = await release('publish')
  expect(r.status === 'live', `status ${r.status}: ${r.error}`)
  expect((await site(route)).text.includes('acc-anh-moi'), 'republish lost change')
  return { wallMs: r.wallMs }
})

await check('R', 'Phân quyền: designer không publish được, không sửa dự án; khách vô danh không đọc được', async () => {
  const designer = await login('designer')
  const publish = await call('/api/releases/publish', { method: 'POST', token: designer, ok: false, json: {} })
  const direct = await call(`/api/projects/${chivalware.id}`, { method: 'PATCH', token: designer, ok: false, json: { featured: false } })
  const anon = await call('/api/projects?limit=1', { ok: false })
  expect(publish.status === 403 && direct.status === 403 && anon.status === 403, `${publish.status}/${direct.status}/${anon.status}`)
  return { designerPublish: publish.status, designerEditProject: direct.status, anonymousRead: anon.status }
})

await check('6', 'Mất mạng khi lưu: báo CHƯA LƯU và giữ nguyên thay đổi', async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const page = await context.newPage()
  try {
    await page.goto('http://localhost:3400/admin/login')
    await page.fill('#field-email', accounts().admin.email)
    await page.fill('#field-password', accounts().admin.password)
    await page.click('button[type=submit]')
    await page.waitForURL(/\/admin$/)
    await page.goto('http://localhost:3400/editor/page-contact-us')
    await page.getByRole('button', { name: 'Lưu nháp' }).waitFor({ timeout: 60000 })
    await page.waitForTimeout(3000)
    await context.setOffline(true)
    await page.getByRole('button', { name: 'Lưu nháp' }).click()
    const alert = page.getByRole('alert').filter({ hasText: 'CHƯA LƯU' })
    await alert.waitFor({ timeout: 40000 })
    await page.screenshot({ path: path.join(outDir, 'offline-save.png') })
    const kept = await page.evaluate(() => Boolean(localStorage.getItem('dd-unsaved-page-contact-us')))
    expect(kept, 'no local backup')
    return { message: (await alert.innerText()).slice(0, 140), localCopy: kept }
  } finally {
    await browser.close()
  }
})

await check('3', 'Tắt CMS và database, website đã xuất bản vẫn chạy', async () => {
  const cmsPid = readFileSync(path.join(VAR, 'run/cms.pid'), 'utf8').trim()
  process.kill(-Number(cmsPid), 'SIGTERM')
  sh('docker', ['stop', 'deedee_poc_db'])
  await sleep(1500)
  const cms = await fetch('http://localhost:3400/api/users/init').then((r) => r.status, () => 'down')
  const pages = {}
  for (const p of ['/', '/our-work', route, '/en/']) pages[p] = (await site(p)).status
  expect(cms === 'down' && Object.values(pages).every((s) => s === 200), JSON.stringify({ cms, pages }))
  return { cms, database: 'stopped', pages }
})

await check('11', 'Khởi động lại toàn bộ, dữ liệu còn nguyên', async () => {
  sh('scripts/dev.sh', ['stop'])
  sh('scripts/dev.sh', ['start'])
  token = await login('admin')
  const doc = await bySlug('projects', 'chivalware')
  const releases = (await call('/api/releases?limit=1', { token })).totalDocs
  expect(doc?.cover && doc.cover !== chivalware.cover && releases >= 4, `cover ${doc?.cover} releases ${releases}`)
  return { coverStillNew: true, releases }
})

await check('12', 'Sao lưu rồi khôi phục vào môi trường trống, CMS chạy được trên bản khôi phục', async () => {
  const stamp = Date.now()
  const backup = path.join(scratch, `backup-${stamp}`)
  const root = path.join(scratch, `restore-${stamp}`)
  const media = path.join(root, 'var/media')
  const db = `deedee_restore_${stamp}`
  const forms = `deedee_forms_restore_${stamp}`
  sh('scripts/backup.sh', [backup])
  sh('scripts/restore.sh', [backup, db, forms, media])
  const counts = {}
  for (const t of ['projects', 'posts', 'media', 'pages', 'releases']) {
    counts[t] = [sql('deedee_poc', `select count(*) from ${t}`), sql(db, `select count(*) from ${t}`)]
    expect(counts[t][0] === counts[t][1], `${t}: ${counts[t]}`)
  }
  const url = readFileSync(path.join(ROOT, 'apps/cms/.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)[1].replace(/deedee_poc$/, db)
  const child = spawn(path.join(ROOT, 'apps/cms/node_modules/.bin/next'), ['start', '-p', '3401'], {
    cwd: path.join(ROOT, 'apps/cms'), detached: true, stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: url, DD_ROOT: root },
  })
  try {
    let loggedIn
    for (let i = 0; i < 60 && !loggedIn; i++) {
      await sleep(1000)
      loggedIn = await fetch('http://localhost:3401/api/users/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(accounts().admin),
      }).then((r) => (r.ok ? r.json() : null), () => null)
    }
    expect(loggedIn?.token, 'cannot log in on restored CMS')
    const headers = { Authorization: `JWT ${loggedIn.token}` }
    const doc = (await (await fetch(`http://localhost:3401/api/projects/${chivalware.id}?depth=1`, { headers })).json())
    const file = await fetch('http://localhost:3401' + doc.cover.url.replace(/^https?:\/\/[^/]+/, ''))
    expect(file.status === 200, `media on restore: ${file.status}`)
    return { rowCounts: counts, restoredLogin: true, restoredCover: file.status, files: readdirSync(media).length }
  } finally {
    process.kill(-child.pid, 'SIGTERM')
  }
})

// Put the demo data back to the real cover so the site the reviewers open looks right.
await call(`/api/projects/${chivalware.id}`, { method: 'PATCH', token, json: { cover: chivalware.cover, title: originalTitle, _status: 'published' }, ok: false })
await release('publish').catch((e) => console.log('final republish failed', e.message))
console.log(`${results.filter((r) => r.pass).length}/${results.length} passed`)
