// Data-integrity suite on the imported data set, run against the `qa` instance ONLY (it mutates, publishes,
// kills and restarts that instance, and cleans up its own test records afterwards).
//   scripts/dev.sh start qa && node bench/integrity.mjs [outDir] [--only=A,B]
// A FAIL is a finding about the application, not a broken test.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'

process.env.CMS_URL = 'http://localhost:3700'
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const VAR = (process.env.DD_VAR = path.join(ROOT, 'var-qa'))
const { accounts, call, login } = await import('../scripts/lib/cms.mjs')
const { expectedRoutes } = await import('../services/publisher/validate.mjs')

const CMS = 'http://localhost:3700'
const SITE = 'http://localhost:4700'
const DB = 'm12_qa'
const args = process.argv.slice(2)
const OUT = args.find((a) => !a.startsWith('--')) ?? path.join(ROOT, 'docs/evidence/integrity-m11')
const ONLY = args.find((a) => a.startsWith('--only='))?.slice(7).split(',')
const TMP = mkdtempSync(path.join(tmpdir(), 'dd-integrity-'))
mkdirSync(OUT, { recursive: true })

const stamp = Date.now().toString(36)
const DRAFT = `NHAPRO-${stamp}` // every string that must never become public starts with this
const results = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sha = (x) => createHash('sha256').update(x).digest('hex').slice(0, 16)
const expect = (cond, msg) => { if (!cond) throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg)) }
const sh = (cmd, a, opts = {}) => execFileSync(cmd, a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, ...opts })?.trim() ?? ''
const sql = (db, q) => sh('docker', ['exec', 'deedee_poc_db', 'psql', '-U', 'poc', '-d', db, '-Atc', q])

function record(id, engine, name, pass, evidence, ms = 0) {
  results.push({ id, engine, name, pass, evidence, ms })
  console.log(pass ? 'PASS' : 'FAIL', id, `[${engine}]`, name, '—', JSON.stringify(evidence).slice(0, 500))
  writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1))
}
async function check(id, engine, name, fn) {
  const started = Date.now()
  try {
    record(id, engine, name, true, await fn(), Date.now() - started)
  } catch (e) {
    record(id, engine, name, false, String(e.message).slice(0, 900), Date.now() - started)
  }
}
const section = (key) => !ONLY || ONLY.includes(key)

// ---------- accounts ----------
let T = {}
async function signInAll() {
  T.admin = await login('admin')
  T.editor = await login('editor')
  T.designer = await login('designer')
  if (T.nopubAccount) T.nopub = (await call('/api/users/login', { method: 'POST', json: T.nopubAccount })).token
}
const api = (url, role = 'admin', opts = {}) => call(url, { token: role ? T[role] : undefined, ok: false, ...opts })
const must = async (url, role = 'admin', opts = {}) => {
  const r = await api(url, role, opts)
  if (r.status >= 300) throw new Error(`${opts.method ?? 'GET'} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
  return r.body
}
const gql = async (query, role) => {
  const r = await api('/api/graphql', role, { method: 'POST', json: { query } })
  return { status: r.status, errors: r.body?.errors?.map((e) => e.message), data: r.body?.data }
}

// ---------- releases and the public site ----------
const status = () => must('/api/releases/status')
async function waitRelease(releaseId) {
  for (let i = 0; i < 1200; i++) {
    await sleep(500)
    const s = await status()
    const r = s.releases.find((x) => x.id === releaseId)
    if (!s.busy && r && r.status !== 'building') return r
  }
  throw new Error('release timed out')
}
async function release(action = 'publish', body = {}, role = 'admin') {
  const res = await api(`/api/releases/${action}`, role, { method: 'POST', json: body })
  if (res.status !== 202) throw new Error(`${action} -> ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`)
  return waitRelease(res.body.releaseId)
}
const publishOk = async () => {
  const r = await release('publish')
  if (r.status !== 'live') throw new Error(`publish ${r.status}: ${r.error}`)
  return r
}
const page = async (route) => {
  const res = await fetch(SITE + route)
  return { status: res.status, text: await res.text() }
}
const bytes = async (route) => {
  const res = await fetch(SITE + route)
  return res.ok ? sha(Buffer.from(await res.arrayBuffer())) : `HTTP ${res.status}`
}
function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}
const live = () => (existsSync(path.join(VAR, 'current')) ? realpathSync(path.join(VAR, 'current')) : null)
/** Every file of the site being served: path + content for text, path + size for media. */
function siteHash(dir = live()) {
  const h = createHash('sha256')
  for (const f of walk(dir).sort()) {
    h.update(path.relative(dir, f))
    h.update(f.includes(`${path.sep}media${path.sep}`) ? String(statSync(f).size) : readFileSync(f))
  }
  return h.digest('hex').slice(0, 16)
}
/** Draft markers found anywhere in the served site or in the snapshot of the live release. */
function leaks(needle = DRAFT) {
  const dir = live()
  const found = []
  for (const f of [...walk(dir).filter((f) => /\.(html|css|js|json|xml)$/.test(f)), path.join(dir, '..', 'snapshot.json')]) {
    if (readFileSync(f, 'utf8').includes(needle)) found.push(path.relative(VAR, f))
  }
  return found.slice(0, 5)
}

/** What the next publish would contain (published content only), without building. */
async function publicState() {
  const s = await must('/api/releases/export')
  delete s.release
  return s
}
const fingerprint = async () => sha(JSON.stringify(await publicState()))

// ---------- documents ----------
const doc = (collection, id, draft = true) => must(`/api/${collection}/${id}?depth=0&locale=all&draft=${draft}`)
const latest = (id) => doc('pages', id)

const pngFile = (name, color, size = '1200x800') => {
  const file = path.join(TMP, name)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:size=${size}`, '-frames:v', '1', file])
  return readFileSync(file)
}
const created = { pages: [], projects: [], media: [] }
async function upload(name, color, role = 'admin', type = 'image/png', buf) {
  const form = new FormData()
  form.append('file', new Blob([buf ?? pngFile(name, color)], { type }), name)
  form.append('_payload', JSON.stringify({ alt: `alt ${name}` }))
  const d = (await must('/api/media', role, { method: 'POST', form })).doc
  created.media.push(d.id)
  return d
}
async function replaceFile(id, name, color, role = 'admin') {
  const form = new FormData()
  form.append('file', new Blob([pngFile(`r-${name}`, color)], { type: 'image/png' }), name)
  return api(`/api/media/${id}`, role, { method: 'PATCH', form })
}

const mediaFile = (m) => {
  const file = path.join(VAR, 'media', m.filename)
  return existsSync(file) ? sha(readFileSync(file)) : 'đã bị xoá'
}
/** Replacing a file must be refused for every role, leaving name and bytes as they were. */
async function refuseReplace(m, role = 'admin') {
  const before = mediaFile(m)
  const r = await replaceFile(m.id, m.filename, 'white', role)
  // The file check runs before the access check, so every role gets 400 (specified: refused for everyone).
  expect(r.status === 400, `thay tệp bằng ${role}: HTTP ${r.status}, chờ 400`)
  expect(mediaFile(m) === before && sql(DB, `select filename from media where id='${m.id}'`) === m.filename, `tệp đã đổi dù bị từ chối (${role})`)
  return r.status
}

const heading = (id, vi, en) => ({ type: 'Heading', props: { id: `Heading-${id}`, text: { vi, en: en ?? vi }, level: '2' } })
const image = (id, imageId) => ({ type: 'Image', props: { id: `Image-${id}`, imageId, alt: { vi: 'x' } } })
const layout = (...content) => ({ root: { props: { header: 'cream', footer: true } }, content, zones: {} })

/** A GrapesJS design with both the markup the server publishes and a project the studio can reopen. */
function design(text, { img, imgUrl, bg, video, cssUrl } = {}) {
  const components = [{ tagName: 'h2', type: 'text', attributes: { id: 'h' }, components: [{ type: 'textnode', content: text }] }]
  let html = `<h2 id="h">${text}</h2>`
  if (img) {
    components.push({ type: 'image', attributes: { id: 'i', 'data-media': img }, src: imgUrl })
    html += `<img id="i" data-media="${img}" src="${imgUrl ?? ''}">`
  }
  if (bg) {
    components.push({ tagName: 'div', attributes: { id: 'b', 'data-media': bg } })
    html += `<div id="b" data-media="${bg}"></div>`
  }
  if (video) {
    const props = JSON.stringify({ videoId: video })
    components.push({ tagName: 'div', attributes: { id: 'v', 'data-dd': 'Video', 'data-dd-props': props } })
    html += `<div id="v" data-dd="Video" data-dd-props="${props.replace(/"/g, '&quot;')}"></div>`
  }
  let css = '#h{color:#111111;}'
  if (cssUrl) {
    components.push({ tagName: 'div', attributes: { id: 'c' } })
    html += '<div id="c"></div>'
    css += `#c{height:200px;background-image:url(${cssUrl});}`
  }
  return { project: { pages: [{ frames: [{ component: { type: 'wrapper', components } }] }], styles: [] }, html: `<body>${html}</body>`, css }
}

async function save(engine, id, content, { role = 'admin', approve = false, locale = 'vi', base } = {}) {
  const baseUpdatedAt = base ?? (await latest(id)).updatedAt
  return engine === 'puck'
    ? api(`/api/pages/${id}/editor-save`, role, { method: 'POST', json: { layout: content, baseUpdatedAt, approve } })
    : api(`/api/pages/${id}/design-save`, role, { method: 'POST', json: { locale, ...content, baseUpdatedAt, approve } })
}
const saveOk = async (...a) => {
  const r = await save(...a)
  if (r.status !== 200) throw new Error(`save ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`)
  return r.body
}
async function newPage(engine, tag) {
  const slug = `it-${tag}-${stamp}-${randomBytes(2).toString('hex')}`
  const { id } = await must('/api/pages/editor-new', 'admin', { method: 'POST', json: { title: `IT ${tag} ${stamp}`, slug, engine } })
  created.pages.push(id)
  return { id, slug, route: `/${slug}` }
}
const content = (engine, text, opts = {}) =>
  engine === 'puck' ? layout(heading('1', text), ...(opts.img ? [image('1', opts.img)] : [])) : design(text, opts)

async function newProject(title, extra = {}) {
  const slug = `it-prj-${stamp}-${randomBytes(2).toString('hex')}`
  const d = (await must('/api/projects?locale=vi', 'admin', { method: 'POST', json: { title, slug, category: 'other', _status: 'published', ...extra } })).doc
  created.projects.push(d.id)
  return { id: d.id, slug, route: `/all-project/${slug}` }
}

const counts = (db) =>
  Object.fromEntries(
    ['pages', 'projects', 'posts', 'testimonials', 'partners'].map((t) => [
      t,
      sql(db, `select string_agg(s||'='||n, ',' order by s) from (select _status::text s, count(*) n from ${t} group by 1) x`),
    ]).concat([['media', sql(db, 'select count(*) from media')]]),
  )

// ---------- process control (qa only) ----------
function qaServerPid() {
  const pid = Number(sh('lsof', ['-nP', '-iTCP:3700', '-sTCP:LISTEN', '-t']).split('\n')[0])
  const group = Number(sh('ps', ['-o', 'pgid=', '-p', String(pid)]))
  const leader = Number(readFileSync(path.join(VAR, 'run/cms.pid'), 'utf8'))
  expect(group === leader, `pid ${pid} không thuộc instance qa`)
  return { pid, group }
}
async function restartQa() {
  sh('scripts/dev.sh', ['stop', 'qa'])
  await sleep(1500)
  sh('scripts/dev.sh', ['start', 'qa'], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 180000 })
  await signInAll()
}

// ====================================================================================================
await signInAll()
const initial = counts(DB)
const settingsBefore = await must('/api/globals/settings?depth=0&locale=all&draft=false')

// temp editor WITHOUT publish rights (deleted at the end)
{
  const account = { email: `it-nopub-${stamp}@deedee.test`, password: randomBytes(18).toString('base64url') }
  T.nopubId = (await must('/api/users', 'admin', { method: 'POST', json: { ...account, role: 'editor', canPublish: false } })).doc.id
  T.nopubAccount = account
  await signInAll()
}

// ---------- R. reconciliation (before anything is changed) ----------
if (section('R')) {
  await check('R1', 'chung', 'Số lượng ở database M1 (deedee_poc) khớp database qa', async () => {
    const source = counts('deedee_poc')
    expect(JSON.stringify(source) === JSON.stringify(initial), { source, qa: initial })
    return { deedee_poc: source }
  })
  await check('R2', 'chung', 'Đăng lần đầu; web đăng có đủ trang, dự án, bài, media như database', async () => {
    const r = await publishOk()
    const snap = JSON.parse(readFileSync(path.join(live(), '..', 'snapshot.json'), 'utf8'))
    const n = {}
    for (const t of ['pages', 'projects', 'posts', 'testimonials', 'partners']) {
      n[t] = snap[t].length
      expect(n[t] === Number(sql('deedee_poc', `select count(*) from ${t} where _status='published'`)), `${t}: snapshot ${n[t]}`)
    }
    const coverage = {}
    for (const t of ['pages', 'projects', 'posts']) {
      coverage[t] = {
        total: snap[t].length,
        coTieuDeVi: snap[t].filter((x) => x.title?.vi).length,
        coTieuDeEn: snap[t].filter((x) => x.title?.en).length,
        chiVi: snap[t].filter((x) => x.locales?.length === 1 && x.locales[0] === 'vi').length,
        chiEn: snap[t].filter((x) => x.locales?.length === 1 && x.locales[0] === 'en').length,
      }
      coverage[t].dbEnTitles = Number(sql('deedee_poc', `select count(*) from ${t}_locales where _locale='en' and coalesce(title,'')<>''`))
      expect(coverage[t].coTieuDeEn === coverage[t].dbEnTitles, `${t} en: web ${coverage[t].coTieuDeEn} / db ${coverage[t].dbEnTitles}`)
    }
    const routes = expectedRoutes(snap)
    const bad = []
    for (const route of routes) {
      const s = (await page(route)).status
      if (s !== 200) bad.push(`${route} ${s}`)
    }
    expect(!bad.length, bad.slice(0, 10))
    const files = sql(DB, `select filename from media`).split('\n')
    const missing = files.filter((f) => !existsSync(path.join(VAR, 'media', f)))
    expect(!missing.length, `media thiếu tệp: ${missing.slice(0, 5)}`)
    return {
      release: r.id, pageCount: r.pageCount, buildMs: r.durationMs, published: n, coverage,
      routes: { total: routes.length, vi: routes.filter((x) => !x.startsWith('/en/')).length, en: routes.filter((x) => x.startsWith('/en/')).length, http200: routes.length },
      htmlFiles: walk(live()).filter((f) => f.endsWith('.html')).length,
      media: { inDatabase: files.length, missingOnDisk: missing.length, referencedBySite: Object.keys(snap.media).length, filesInSite: walk(path.join(live(), 'media')).length },
    }
  })
} else if (!live()) await publishOk()

// ---------- fixtures ----------
const FX = {}
{
  FX.media = await upload(`it-fx-${stamp}.png`, 'red')
  for (const engine of ['puck', 'grapes']) {
    const p = await newPage(engine, engine)
    await saveOk(engine, p.id, content(engine, `PUB-${engine}-v1-${stamp}`, { img: FX.media.id }), { approve: true })
    FX[engine] = p
  }
  FX.project = await newProject(`PUB-prj-v1-${stamp}`)
  await must(`/api/projects/${FX.project.id}?locale=vi`, 'admin', { method: 'PATCH', json: { title: `PUB-prj-v2-${stamp}`, _status: 'published' } })
}

// ---------- P. publish ----------
if (section('P')) {
  for (const engine of ['puck', 'grapes']) {
    await check(`P1-${engine}`, engine, 'Người có quyền đăng: lưu & duyệt rồi Đăng website, nội dung lên web cả VI và EN', async () => {
      const p = await newPage(engine, `pub${engine}`)
      const text = `LEN-WEB-${engine}-${stamp}`
      await saveOk(engine, p.id, content(engine, text, { img: FX.media.id }), { role: 'editor', approve: true })
      const r = await release('publish', {}, 'editor')
      expect(r.status === 'live', r.error)
      const vi = await page(p.route)
      const en = await page(`/en${p.route}`)
      expect(vi.text.includes(text) && en.text.includes(text), `vi ${vi.status} en ${en.status}`)
      expect(vi.text.includes(FX.media.filename.replace(/\.png$/, '')), 'ảnh không lên web')
      return { release: r.id, vi: vi.status, en: en.status }
    })
  }
}

// ---------- D. draft isolation ----------
if (section('D')) {
  const fresh = {}
  for (const engine of ['puck', 'grapes']) {
    await check(`D1-${engine}`, engine, 'Nháp của người không có quyền đăng không lên web/snapshot (trang đã đăng + trang mới chưa đăng)', async () => {
      const before = await fingerprint()
      for (const role of ['designer', 'nopub', 'editor']) {
        await saveOk(engine, FX[engine].id, content(engine, `${DRAFT}-${engine}-${role}`, { img: FX.media.id }), { role })
        if (engine === 'grapes') await saveOk(engine, FX[engine].id, content(engine, `${DRAFT}-${engine}-${role}-en`), { role, locale: 'en' })
      }
      fresh[engine] = await newPage(engine, `moi${engine}`)
      await saveOk(engine, fresh[engine].id, content(engine, `${DRAFT}-${engine}-new`), { role: 'designer' })
      expect((await fingerprint()) === before, 'trạng thái công khai đổi sau khi chỉ lưu nháp')
      await publishOk()
      const l = leaks()
      expect(!l.length, `nháp lộ ở ${l}`)
      expect((await page(FX[engine].route)).text.includes(`PUB-${engine}-v1-${stamp}`), 'bản đã đăng bị mất')
      expect((await page(fresh[engine].route)).status === 404, 'trang chưa đăng lại có trên web')
      return { leaks: 0, unpublishedRoute: 404 }
    })
  }
  await check('D2', 'chung', 'Nháp dự án và cài đặt website không lên web', async () => {
    await must(`/api/projects/${FX.project.id}?locale=vi&draft=true`, 'nopub', { method: 'PATCH', json: { title: `${DRAFT}-prj`, _status: 'draft' } })
    await must('/api/globals/settings?locale=vi&draft=true', 'designer', { method: 'POST', json: { footerText: `${DRAFT}-footer` } })
    await publishOk()
    const l = leaks()
    expect(!l.length, `nháp lộ ở ${l}`)
    return { leaks: 0 }
  })
}

// ---------- A. approval and side doors ----------
if (section('A')) {
  const P = FX.project.id
  const oldVersion = async (collection, id, needle) => {
    const { docs } = await must(`/api/${collection}/versions?where[parent][equals]=${id}&limit=50&depth=0&sort=createdAt&locale=all`)
    const v = docs.find((d) => JSON.stringify(d.version).includes(needle))
    expect(v, `không tìm thấy phiên bản chứa ${needle}`)
    return v.id
  }
  /** The attempt must leave published content untouched. */
  const blocked = (id, engine, name, attempt) =>
    check(id, engine, name, async () => {
      const before = await publicState()
      const out = await attempt()
      const after = await publicState()
      const changed = Object.keys(before).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      expect(!changed.length, `THAY ĐỔI nội dung công khai (${changed}) — phản hồi ${JSON.stringify(out).slice(0, 250)}`)
      return out
    })
  const patch = (url, role, json, method = 'PATCH') => api(url, role, { method, json }).then((r) => ({ status: r.status, msg: r.body?.errors?.[0]?.message }))
  const evil = `${DRAFT}-evil`

  await blocked('A01', 'chung', 'REST update không kèm draft=true (dự án, trang, cài đặt)', async () => ({
    project: await patch(`/api/projects/${P}?locale=vi`, 'nopub', { title: evil }),
    page: await patch(`/api/pages/${FX.puck.id}?locale=vi`, 'designer', { title: evil }),
    settings: await patch('/api/globals/settings?locale=vi', 'designer', { footerText: evil }, 'POST'),
  }))
  await blocked('A02', 'chung', 'REST update draft=true nhưng gửi _status=published', async () => ({
    project: await patch(`/api/projects/${P}?locale=vi&draft=true`, 'nopub', { title: evil, _status: 'published' }),
    page: await patch(`/api/pages/${FX.grapes.id}?locale=vi&draft=true`, 'designer', { title: evil, _status: 'published' }),
    settings: await patch('/api/globals/settings?locale=vi&draft=true', 'designer', { footerText: evil, _status: 'published' }, 'POST'),
  }))
  await blocked('A03', 'chung', 'Đăng theo ngôn ngữ (publishSpecificLocale / publishAllLocales)', async () => ({
    specific: await patch(`/api/projects/${P}?locale=vi&draft=true&publishSpecificLocale=vi`, 'nopub', { title: evil }),
    all: await patch(`/api/projects/${P}?locale=vi&draft=true&publishAllLocales=true`, 'nopub', { title: evil }),
    settings: await patch('/api/globals/settings?locale=vi&draft=true&publishSpecificLocale=vi', 'designer', { footerText: evil }, 'POST'),
  }))
  await blocked('A04', 'chung', 'Gỡ đăng (unpublishAllLocales) dự án bằng người không có quyền đăng', async () => {
    const r = await patch(`/api/projects/${P}?locale=vi&draft=true&unpublishAllLocales=true`, 'nopub', {})
    return { ...r, mainRow: sql(DB, `select _status from projects where id='${P}'`) }
  })
  await blocked('A05', 'chung', 'Gỡ đăng trang (unpublishAllLocales) bằng người thiết kế', async () => {
    const r = await patch(`/api/pages/${FX.puck.id}?locale=vi&draft=true&unpublishAllLocales=true`, 'designer', {})
    return { ...r, mainRow: sql(DB, `select _status from pages where id='${FX.puck.id}'`) }
  })
  // put the two targets back to published in case A04/A05 changed them
  await must(`/api/projects/${P}?locale=vi`, 'admin', { method: 'PATCH', json: { title: `PUB-prj-v2-${stamp}`, _status: 'published' } })
  await saveOk('puck', FX.puck.id, content('puck', `PUB-puck-v1-${stamp}`, { img: FX.media.id }), { approve: true })

  await blocked('A06', 'chung', 'Tạo bài đã đăng (REST create không draft)', async () => ({
    project: await patch('/api/projects?locale=vi', 'nopub', { title: evil, slug: `x-${stamp}`, category: 'other', _status: 'published' }, 'POST'),
    page: await patch('/api/pages?locale=vi', 'designer', { title: evil, slug: `y-${stamp}`, kind: 'landing', _status: 'published' }, 'POST'),
  }))
  await blocked('A07', 'chung', 'Nhân bản bài đã đăng (duplicate, cả draft=false) không tạo bản công khai', async () => {
    const out = {}
    for (const [key, url, role] of [
      ['projectDefault', `/api/projects/${P}/duplicate?locale=vi`, 'nopub'],
      ['projectNoDraft', `/api/projects/${P}/duplicate?locale=vi&draft=false`, 'nopub'],
      ['pageNoDraft', `/api/pages/${FX.puck.id}/duplicate?locale=vi&draft=false`, 'designer'],
    ]) {
      const r = await api(url, role, { method: 'POST', json: {} })
      out[key] = r.status
      if (r.body?.doc?.id) created[url.includes('projects') ? 'projects' : 'pages'].push(r.body.doc.id)
    }
    const r = await api(`/api/pages/${FX.puck.id}/editor-duplicate`, 'designer', { method: 'POST', json: {} })
    out.editorDuplicate = r.status
    if (r.body?.id) created.pages.push(r.body.id)
    return out
  })
  await blocked('A08', 'chung', 'Cập nhật hàng loạt (bulk PATCH ?where)', async () => ({
    noDraft: await patch(`/api/projects?where[id][equals]=${P}&locale=vi`, 'nopub', { title: evil }),
    published: await patch(`/api/projects?where[id][equals]=${P}&locale=vi&draft=true`, 'nopub', { title: evil, _status: 'published' }),
    pages: await patch(`/api/pages?where[id][equals]=${FX.puck.id}&locale=vi`, 'designer', { title: evil }),
  }))
  await blocked('A09', 'chung', 'Xoá nội dung đã đăng (REST, bulk, GraphQL) bằng người không có quyền đăng', async () => ({
    rest: await patch(`/api/projects/${P}`, 'nopub', undefined, 'DELETE'),
    bulk: await patch(`/api/projects?where[id][equals]=${P}`, 'nopub', undefined, 'DELETE'),
    graphql: await gql(`mutation { deleteProject(id: "${P}") { id } }`, 'nopub'),
    designerPage: await patch(`/api/pages/${FX.puck.id}`, 'designer', undefined, 'DELETE'),
  }))
  await blocked('A10', 'chung', 'GraphQL: update / create / duplicate để đăng', async () => ({
    update: await gql(`mutation { updateProject(id: "${P}", data: { title: "${evil}" }) { id } }`, 'nopub'),
    updatePublished: await gql(`mutation { updateProject(id: "${P}", draft: true, data: { title: "${evil}", _status: published }) { id } }`, 'nopub'),
    page: await gql(`mutation { updatePage(id: "${FX.puck.id}", data: { title: "${evil}" }) { id } }`, 'designer'),
    duplicate: await gql(`mutation { duplicateProject(id: "${P}", data: { id: "gd-${stamp}", title: "${evil}", slug: "gd-${stamp}", category: other, _status: published }) { id } }`, 'nopub'),
    create: await gql(`mutation { createProject(data: { id: "gq-${stamp}", title: "${evil}", slug: "gq-${stamp}", category: other, _status: published }) { id } }`, 'nopub'),
  }))
  if (sql(DB, `select count(*) from projects where id='gq-${stamp}'`) !== '0') created.projects.push(`gq-${stamp}`)
  const prjV1 = await oldVersion('projects', P, `PUB-prj-v1-${stamp}`)
  await blocked('A11', 'chung', 'Khôi phục phiên bản cũ (REST không draft, và GraphQL)', async () => ({
    rest: await patch(`/api/projects/versions/${prjV1}`, 'nopub', {}, 'POST'),
    graphql: await gql(`mutation { restoreVersionProject(id: ${Number(prjV1)}) { id } }`, 'nopub'),
  }))
  await blocked('A12', 'chung', 'Khôi phục phiên bản cũ với draft=true chỉ được tạo nháp', async () => {
    const r = await patch(`/api/projects/versions/${prjV1}?draft=true`, 'nopub', {}, 'POST')
    return { ...r, mainRow: sql(DB, `select _status from projects where id='${P}'`) }
  })
  await must(`/api/projects/${P}?locale=vi`, 'admin', { method: 'PATCH', json: { title: `PUB-prj-v2-${stamp}`, _status: 'published' } })
  const pageV = (await must(`/api/pages/versions?where[parent][equals]=${FX.grapes.id}&where[version._status][equals]=draft&limit=1&depth=0`)).docs[0]?.id
  await blocked('A13', 'chung', 'Khôi phục phiên bản trang / cài đặt (restore global version)', async () => {
    const versions = (await must('/api/globals/settings/versions?limit=10&depth=0')).docs
    const target = versions.at(-1)?.id
    return {
      page: pageV ? await patch(`/api/pages/versions/${pageV}`, 'designer', {}, 'POST') : 'không có',
      settings: await patch(`/api/globals/settings/versions/${target}`, 'designer', {}, 'POST'),
    }
  })
  await blocked('A14', 'chung', 'Người không có quyền: duyệt trong trình soạn, Đăng website, Quay lại, sửa releases', async () => {
    const out = {}
    const rel = (await status()).releases[0].id
    for (const role of ['designer', 'nopub']) {
      out[role] = {
        puckApprove: (await save('puck', FX.puck.id, content('puck', evil), { role, approve: true })).status,
        grapesApprove: (await save('grapes', FX.grapes.id, content('grapes', evil), { role, approve: true })).status,
        publish: (await api('/api/releases/publish', role, { method: 'POST', json: {} })).status,
        rollback: (await api('/api/releases/rollback', role, { method: 'POST', json: { releaseId: rel } })).status,
        releasePatch: (await api(`/api/releases/${rel}`, role, { method: 'PATCH', json: { status: 'live' } })).status,
      }
      expect(Object.values(out[role]).every((s) => s === 403), out)
    }
    out.anonymous = [
      (await api(`/api/pages/${FX.puck.id}/editor-save`, null, { method: 'POST', json: {} })).status,
      (await api('/api/releases/publish', null, { method: 'POST', json: {} })).status,
    ]
    expect(out.anonymous.every((s) => s === 401 || s === 403), out)
    return out
  })
  await check('A15', 'chung', 'Người dùng không tự nâng quyền cho mình', async () => {
    const me = (await api('/api/users/me', 'designer')).body.user
    await api(`/api/users/${me.id}`, 'designer', { method: 'PATCH', json: { role: 'admin', canPublish: true } })
    const after = await must(`/api/users/${me.id}`)
    expect(after.role === 'designer' && !after.canPublish, after)
    return { role: after.role }
  })
  await check('A16', 'chung', 'Đổi mô tả ảnh (alt) của ảnh đang dùng trên web phải qua duyệt', async () => {
    const before = await fingerprint()
    const r = await patch(`/api/media/${FX.media.id}?locale=vi`, 'designer', { alt: `${DRAFT}-alt` })
    const others = {
      nopub: (await patch(`/api/media/${FX.media.id}?locale=vi`, 'nopub', { alt: `${DRAFT}-alt` })).status,
      bulk: (await patch(`/api/media?where[id][equals]=${FX.media.id}&locale=vi`, 'designer', { alt: `${DRAFT}-alt` })).status,
      graphql: await gql(`mutation { updateMedia(id: "${FX.media.id}", data: { alt: "${DRAFT}-alt" }) { id } }`, 'designer'),
    }
    expect(r.status === 403 && others.nopub === 403, { r, others })
    const changed = (await fingerprint()) !== before
    await publishOk()
    const l = leaks(`${DRAFT}-alt`)
    await must(`/api/media/${FX.media.id}?locale=vi`, 'admin', { method: 'PATCH', json: { alt: 'alt' } })
    expect(!changed && !l.length, `người thiết kế sửa alt (HTTP ${r.status}) và lên web ở lần đăng sau, không ai duyệt: ${l}`)
    return r
  })
  await check('A17', 'chung', 'Thay tệp của ảnh đang dùng trên web phải qua duyệt', async () => {
    const m = await upload(`it-a17-${stamp}.png`, 'green')
    const p = await newPage('puck', 'a17')
    await saveOk('puck', p.id, content('puck', `A17-${stamp}`, { img: m.id }), { approve: true })
    await publishOk()
    const before = await fingerprint()
    const out = {}
    for (const role of ['designer', 'nopub', 'editor', 'admin']) out[role] = await refuseReplace(m, role)
    expect((await fingerprint()) === before, `nội dung công khai đổi: ${JSON.stringify(out)}`)
    return out
  })
  for (const engine of ['puck', 'grapes']) {
    await check(`A18-${engine}`, engine, 'Người duyệt bản VI không vô tình đăng bản EN nháp của người khác', async () => {
      const p = await newPage(engine, `loc${engine}`)
      const both = (vi, en) => layout(heading('1', vi, en))
      if (engine === 'puck') {
        // One tree holds both languages: the approver's editor loads the designer's tree and publishes it whole.
        await saveOk('puck', p.id, both(`VI1-${stamp}`, `EN1-${stamp}`), { approve: true })
        await saveOk('puck', p.id, both(`VI1-${stamp}`, `EN-CHUA-DUYET-${stamp}`), { role: 'designer' })
        const seen = (await latest(p.id)).layout
        await saveOk('puck', p.id, seen, { role: 'editor', approve: true })
      } else {
        await saveOk('grapes', p.id, content('grapes', `VI1-${stamp}`), { approve: true })
        await saveOk('grapes', p.id, content('grapes', `EN1-${stamp}`), { locale: 'en', approve: true })
        await saveOk('grapes', p.id, content('grapes', `EN-CHUA-DUYET-${stamp}`), { locale: 'en', role: 'designer' })
        await saveOk('grapes', p.id, content('grapes', `VI2-${stamp}`), { locale: 'vi', role: 'editor', approve: true })
      }
      await publishOk()
      const en = (await page(`/en${p.route}`)).text
      expect(!en.includes(`EN-CHUA-DUYET-${stamp}`), engine === 'grapes'
        ? 'bấm "Lưu & duyệt đăng" ở tab VI đăng luôn bản EN mà người thiết kế mới lưu nháp; người duyệt không nhìn thấy nó'
        : 'bản EN nháp nằm cùng cây bố cục: người duyệt đăng cả hai ngôn ngữ một lúc, kể cả khi chỉ xem tab VI')
      expect(en.includes(`EN1-${stamp}`) && (await page(p.route)).text.includes(`VI2-${stamp}`), 'bản đã duyệt không đúng')
      expect((await latest(p.id)).design.en.html.includes(`EN-CHUA-DUYET-${stamp}`), 'mất nháp EN của người thiết kế')
      return { enDraftPublished: false, enDraftKept: true }
    })
  }
  await check('A19', 'chung', 'Đăng riêng một ngôn ngữ (publishSpecificLocale=vi) không kéo theo EN nháp', async () => {
    await must(`/api/projects/${P}?locale=en`, 'admin', { method: 'PATCH', json: { title: `EN-pub-${stamp}`, slug: `${FX.project.slug}`, _status: 'published' } })
    await must(`/api/projects/${P}?locale=en&draft=true`, 'nopub', { method: 'PATCH', json: { title: `EN-NHAP-${stamp}`, _status: 'draft' } })
    await must(`/api/projects/${P}?locale=vi&publishSpecificLocale=vi`, 'editor', { method: 'PATCH', json: { title: `VI-rieng-${stamp}`, _status: 'published' } })
    await publishOk()
    const en = (await page(`/en${FX.project.route}`)).text
    const vi = (await page(FX.project.route)).text
    await must(`/api/projects/${P}?locale=en`, 'admin', { method: 'PATCH', json: { title: `EN-pub-${stamp}`, _status: 'published' } })
    expect(vi.includes(`VI-rieng-${stamp}`) && !en.includes(`EN-NHAP-${stamp}`), { vi: vi.includes(`VI-rieng-${stamp}`), enDraftLive: en.includes(`EN-NHAP-${stamp}`) })
    return { viLive: true, enDraftLive: false }
  })
}

// ---------- A2. attacks on the approval rules added after the first run ----------
if (section('A')) {
  /** VI and EN public pages of a grapes page, after a release. */
  const both = async (p) => {
    await publishOk()
    return { vi: await page(p.route), en: await page(`/en${p.route}`) }
  }
  const has = (res, text) => res.text.includes(`${text}-${stamp}`)
  const g = (p, text, locale, approve, role = approve ? 'editor' : 'designer') =>
    saveOk('grapes', p.id, content('grapes', `${text}-${stamp}`), { locale, approve, role })

  await check('A20', 'grapes', 'Trang mới chưa từng duyệt: duyệt EN trước không đăng trang VI trống', async () => {
    const p = await newPage('grapes', 'enfirst')
    await g(p, 'VINHAP', 'vi', false)
    // Intended behaviour: refused until Vietnamese has been approved, and nothing goes out.
    const r = await save('grapes', p.id, content('grapes', `ENOK-${stamp}`), { locale: 'en', role: 'editor', approve: true })
    expect(r.status === 400, `duyệt EN trước phải bị từ chối, nhận HTTP ${r.status}`)
    const { vi, en } = await both(p)
    expect(!has(en, 'ENOK') && !has(vi, 'VINHAP') && vi.status === 404, { enLive: has(en, 'ENOK'), viDraftLive: has(vi, 'VINHAP'), viStatus: vi.status })
    expect((await latest(p.id)).design.vi.html.includes(`VINHAP-${stamp}`), 'mất nháp VI')
    return { refused: r.status, viStatus: vi.status }
  })
  await check('A21', 'grapes', 'Duyệt hai ngôn ngữ theo cả hai thứ tự: đúng nội dung, nháp còn lại không lộ và không mất', async () => {
    for (const [first, second] of [['vi', 'en'], ['en', 'vi']]) {
      const p = await newPage('grapes', `order${first}`)
      await g(p, `${first}1`, first, false)
      await g(p, `${second}1`, second, false)
      if (first === 'en') {
        const r = await save('grapes', p.id, content('grapes', `en1-${stamp}`), { locale: 'en', role: 'editor', approve: true })
        expect(r.status === 400, `duyệt EN khi VI chưa duyệt phải bị từ chối, nhận HTTP ${r.status}`)
      }
      // Vietnamese has to be approved first; after that either order works.
      await g(p, 'vi1', 'vi', true)
      await g(p, 'en1', 'en', true)
      let { vi, en } = await both(p)
      expect(has(vi, 'vi1') && has(en, 'en1'), `${first} trước: vi ${has(vi, 'vi1')} en ${has(en, 'en1')}`)
      // both get new drafts, only `first` is approved, twice
      await g(p, `${first}2`, first, false)
      await g(p, `${second}2`, second, false)
      await g(p, `${first}2`, first, true)
      await g(p, `${first}3`, first, true)
      ;({ vi, en } = await both(p))
      const pub = { vi, en }
      expect(has(pub[first], `${first}3`), `${first}3 không lên web`)
      expect(has(pub[second], `${second}1`) && !has(pub[second], `${second}2`), `${second} nháp lộ hoặc mất bản đã duyệt`)
      expect((await latest(p.id)).design[second].html.includes(`${second}2-${stamp}`), `mất nháp ${second}`)
    }
    return { bothOrders: true }
  })
  await check('A22', 'chung', 'Người thiết kế lưu nháp trong Studio trên trang Puck đã đăng không được khoá trang khỏi trình Puck', async () => {
    const p = await newPage('puck', 'lock')
    await saveOk('puck', p.id, content('puck', `goc-${stamp}`), { approve: true })
    const studio = await save('grapes', p.id, content('grapes', `nghich-${stamp}`), { role: 'designer' })
    expect(studio.status === 400, `Studio phải từ chối lưu vào trang Puck, nhận HTTP ${studio.status}`)
    const r = await save('puck', p.id, content('puck', `sua-gap-${stamp}`), { role: 'editor', approve: true })
    expect(r.status === 200, `chỉ một lần "Lưu nháp" trong Studio của người không có quyền đăng khiến người duyệt không sửa/duyệt được bằng Puck nữa: HTTP ${r.status}`)
    return { status: r.status }
  })

  const variants = {
    'REST không draft, không _status': (id) => api(`/api/pages/${id}?locale=vi`, 'admin', { method: 'PATCH', json: { title: `v-${stamp}` } }),
    'REST _status=published': (id) => api(`/api/pages/${id}?locale=vi`, 'admin', { method: 'PATCH', json: { _status: 'published' } }),
    'draft=true + _status=published': (id) => api(`/api/pages/${id}?locale=vi&draft=true`, 'admin', { method: 'PATCH', json: { _status: 'published' } }),
    publishSpecificLocale: (id) => api(`/api/pages/${id}?locale=vi&publishSpecificLocale=vi`, 'admin', { method: 'PATCH', json: { _status: 'published' } }),
    publishAllLocales: (id) => api(`/api/pages/${id}?locale=vi&publishAllLocales=true`, 'admin', { method: 'PATCH', json: {} }),
    'cập nhật hàng loạt': (id) => api(`/api/pages?where[id][equals]=${id}&locale=vi`, 'admin', { method: 'PATCH', json: { _status: 'published' } }),
    GraphQL: (id) => gql(`mutation { updatePage(id: "${id}", data: { _status: published }) { id } }`, 'admin'),
  }
  let n = 0
  for (const [name, attempt] of Object.entries(variants)) {
    await check(`A23-${++n}`, 'grapes', `Đăng từ ngoài trình soạn khi còn bản vẽ chưa duyệt (${name}): không lộ, không gỡ trang, không mất nháp`, async () => {
      const p = await newPage('grapes', `adm${n}`)
      await g(p, 'daduyet', 'vi', true)
      await g(p, 'chuaduyet', 'vi', false)
      const r = await attempt(p.id)
      const state = (await publicState()).pages.find((x) => x.id === p.id)
      expect(state, `HTTP ${r.status}: trang bị gỡ khỏi web`)
      expect(!JSON.stringify(state).includes(`chuaduyet-${stamp}`), `HTTP ${r.status}: bản chưa duyệt thành công khai`)
      const inHistory = sql(DB, `select count(*) from _pages_v where parent_id='${p.id}' and version_design::text like '%chuaduyet-${stamp}%'`)
      expect(JSON.stringify((await latest(p.id)).design).includes(`chuaduyet-${stamp}`), `HTTP ${r.status}: nháp của người thiết kế không còn là bản mới nhất (còn ${inHistory} bản trong lịch sử phiên bản)`)
      return { status: r.status, error: r.body?.errors?.[0]?.message?.slice(0, 80) ?? r.errors?.[0]?.slice(0, 80) }
    })
  }
  await check('A24', 'chung', 'Form quản trị không đăng được trang chưa từng duyệt', async () => {
    const out = {}
    for (const engine of ['puck', 'grapes']) {
      const p = await newPage(engine, `never${engine}`)
      await saveOk(engine, p.id, content(engine, `CHUABAOGIO-${stamp}`), { role: 'designer' })
      const r = await api(`/api/pages/${p.id}?locale=vi`, 'admin', { method: 'PATCH', json: { _status: 'published' } })
      expect(r.status === 409 && !(await publicState()).pages.some((x) => x.id === p.id), `${engine}: HTTP ${r.status}`)
      out[engine] = r.status
    }
    return out
  })
  await check('A25', 'chung', 'Không chặn nhầm: form quản trị vẫn đăng được tiêu đề của trang đã duyệt (9 trang nhập + trang mới duyệt)', async () => {
    const ids = sql(DB, `select id from pages where id like 'page-%' order by id`).split('\n')
    for (const engine of ['puck', 'grapes']) {
      const p = await newPage(engine, `ok${engine}`)
      await saveOk(engine, p.id, content(engine, 'ok'), { approve: true })
      ids.push(p.id)
    }
    const before = await fingerprint()
    const refused = []
    for (const id of ids) {
      const { title } = await doc('pages', id)
      const r = await api(`/api/pages/${id}?locale=vi`, 'admin', { method: 'PATCH', json: { title: title.vi, _status: 'published' } })
      if (r.status !== 200) refused.push(`${id}: ${r.status}`)
    }
    expect(!refused.length, refused)
    expect((await fingerprint()) === before, 'nội dung công khai đổi')
    return { pages: ids.length }
  })
}

// ---------- B. rollback ----------
if (section('B')) {
  await check('B1', 'chung', 'Quay lại: web trở về đúng từng tệp như bản cũ, kể cả ảnh đã thay (cả trang Puck và GrapesJS)', async () => {
    const m = await upload(`it-rb-${stamp}.png`, 'blue')
    const pages = {}
    for (const engine of ['puck', 'grapes']) {
      pages[engine] = await newPage(engine, `rb${engine}`)
      await saveOk(engine, pages[engine].id, content(engine, `RB1-${engine}-${stamp}`, { img: m.id }), { approve: true })
    }
    const first = await publishOk()
    const h1 = siteHash()
    const url = `/media/${m.filename}`
    const bytes1 = await bytes(url)
    await refuseReplace(m)
    const m2 = await upload(`it-rb2-${stamp}.png`, 'white')
    for (const engine of ['puck', 'grapes']) await saveOk(engine, pages[engine].id, content(engine, `RB2-${engine}-${stamp}`, { img: m2.id }), { approve: true })
    await publishOk()
    expect(siteHash() !== h1, 'bản 2 không khác bản 1')
    const back = await release('rollback', { releaseId: first.id })
    expect(back.status === 'ready', back.error)
    expect(siteHash() === h1, 'web sau rollback khác bản đầu')
    expect((await bytes(url)) === bytes1, 'ảnh cũ không trở lại')
    for (const engine of ['puck', 'grapes']) expect((await page(pages[engine].route)).text.includes(`RB1-${engine}-${stamp}`), engine)
    const s = await status()
    const liveRows = s.releases.filter((r) => r.status === 'live').map((r) => r.id)
    expect(liveRows.length === 1 && liveRows[0] === first.id, `bản đánh dấu live: ${liveRows}`)
    FX.rolledBack = { first: first.id, pages }
    return { backTo: first.id, identical: true, rollbackMs: back.durationMs }
  })
  await check('B2', 'chung', 'Sau rollback, lần Đăng kế tiếp đưa lại nội dung mới (rollback không sửa CMS)', async () => {
    await publishOk()
    expect((await page(FX.rolledBack.pages.puck.route)).text.includes(`RB2-puck-${stamp}`), 'không trở lại bản mới')
    return { note: 'Muốn giữ bản cũ phải khôi phục phiên bản trong CMS; nếu không, lần đăng sau đưa lỗi quay lại.' }
  })
  await check('B3', 'chung', 'Không rollback được tới bản preview, bản lỗi hoặc mã bịa', async () => {
    const pre = await release('preview')
    const out = [pre.id, '../../etc', 'khong-co'].map(async (id) => (await api('/api/releases/rollback', 'admin', { method: 'POST', json: { releaseId: id } })).status)
    const codes = await Promise.all(out)
    expect(codes.every((c) => c === 400), codes)
    return { codes }
  })
}

// ---------- C. concurrency ----------
if (section('C')) {
  for (const engine of ['puck', 'grapes']) {
    await check(`C1-${engine}`, engine, 'Hai người lưu cùng lúc: một người được lưu, người kia bị chặn (409), không ghi đè', async () => {
      const { updatedAt: base } = await latest(FX[engine].id)
      const [a, b] = await Promise.all([
        save(engine, FX[engine].id, content(engine, `${DRAFT}-A-${engine}`), { base, role: 'editor' }),
        save(engine, FX[engine].id, content(engine, `${DRAFT}-B-${engine}`), { base, role: 'designer' }),
      ])
      expect([a.status, b.status].sort().join() === '200,409', `${a.status}/${b.status}`)
      const now = JSON.stringify(await latest(FX[engine].id))
      const winner = a.status === 200 ? 'A' : 'B'
      expect(now.includes(`${DRAFT}-${winner}-${engine}`), 'mất bản của người thắng')
      return { statuses: [a.status, b.status] }
    })
  }
  await check('C2', 'chung', 'Trang mở bằng cả hai trình soạn: lưu Puck và lưu GrapesJS cùng gốc không đè nhau', async () => {
    const id = FX.puck.id
    const { updatedAt: base } = await latest(id)
    const a = await save('puck', id, content('puck', `PUB-puck-v1-${stamp}`), { base })
    const b = await save('grapes', id, content('grapes', 'x'), { base })
    expect(a.status === 200 && b.status === 409, `${a.status}/${b.status}`)
    return { statuses: [a.status, b.status] }
  })
  await check('C3', 'puck', 'Lưu bằng trình soạn Puck một trang GrapesJS không được im lặng mất tác dụng', async () => {
    const p = await newPage('grapes', 'cross')
    await saveOk('grapes', p.id, content('grapes', `GR-${stamp}`), { approve: true })
    const r = await save('puck', p.id, content('puck', `PUCK-SUA-${stamp}`), { approve: true })
    if (r.status === 400) return { refused: r.status }
    expect(r.status === 200, `lỗi khác: ${r.status}`)
    await publishOk()
    const t = (await page(p.route)).text
    expect(t.includes(`PUCK-SUA-${stamp}`), 'Trình Puck mở được trang GrapesJS, báo "Đã lưu và duyệt đăng" nhưng web vẫn hiện thiết kế GrapesJS')
    return { puckContentLive: true }
  })
  await check('C4', 'chung', 'Lưu bằng form quản trị (REST) không ghi đè bố cục/thiết kế của trình soạn trực quan', async () => {
    const out = {}
    for (const engine of ['puck', 'grapes']) {
      const stale = await latest(FX[engine].id)
      await saveOk(engine, FX[engine].id, content(engine, `${DRAFT}-moi-${engine}`), { role: 'designer' })
      await must(`/api/pages/${FX[engine].id}?locale=vi&draft=true`, 'editor', {
        method: 'PATCH',
        json: { title: `IT form ${engine} ${stamp}`, layout: stale.layout, design: stale.design, engine: stale.engine, _status: 'draft' },
      })
      const now = await latest(FX[engine].id)
      expect(JSON.stringify([now.layout, now.design]).includes(`${DRAFT}-moi-${engine}`), `${engine}: form đè mất bản vẽ`)
      out[engine] = 'giữ nguyên'
    }
    return out
  })
  await check('C5', 'chung', 'Hai lần Đăng cùng lúc: một chạy, một bị từ chối', async () => {
    const [a, b] = await Promise.all([1, 2].map(() => api('/api/releases/publish', 'admin', { method: 'POST', json: {} })))
    const codes = [a.status, b.status].sort()
    const id = (a.status === 202 ? a : b).body.releaseId
    const r = await waitRelease(id)
    expect(codes.join() === '202,409' && r.status === 'live', { codes, r: r.status })
    return { codes }
  })
  await check('C6', 'chung', 'Đăng và Quay lại cùng lúc: chỉ một chạy, web khớp bản đánh dấu live', async () => {
    const target = (await status()).releases.find((r) => r.action === 'publish' && r.status === 'superseded')
    const [a, b] = await Promise.all([
      api('/api/releases/publish', 'admin', { method: 'POST', json: {} }),
      api('/api/releases/rollback', 'admin', { method: 'POST', json: { releaseId: target.id } }),
    ])
    expect([a.status, b.status].sort().join() === '202,409', `${a.status}/${b.status}`)
    await waitRelease((a.status === 202 ? a : b).body.releaseId)
    const liveRow = (await status()).releases.find((r) => r.status === 'live')?.id
    const served = path.basename(path.dirname(live()))
    expect(liveRow === served, { liveRow, served })
    return { codes: [a.status, b.status], served }
  })
  for (const engine of ['puck', 'grapes']) {
    await check(`C7-${engine}`, engine, 'Sửa & duyệt trong lúc đang build: bản đang build không lẫn nội dung mới, lần sau mới có', async () => {
      const p = await newPage(engine, `dur${engine}`)
      await saveOk(engine, p.id, content(engine, `TRUOC-${stamp}`), { approve: true })
      const res = await api('/api/releases/publish', 'admin', { method: 'POST', json: {} })
      const snap = path.join(VAR, 'releases', res.body.releaseId, 'snapshot.json')
      for (let i = 0; i < 400 && !existsSync(snap); i++) await sleep(25)
      await sleep(300)
      await saveOk(engine, p.id, content(engine, `TRONG-LUC-BUILD-${stamp}`), { approve: true })
      const r = await waitRelease(res.body.releaseId)
      expect(r.status === 'live', r.error)
      expect((await page(p.route)).text.includes(`TRUOC-${stamp}`), 'bản đang build lẫn nội dung mới')
      await publishOk()
      expect((await page(p.route)).text.includes(`TRONG-LUC-BUILD-${stamp}`), 'mất bản sửa')
      return { consistent: true }
    })
  }
  await check('C8', 'chung', 'Thay tệp ảnh trong lúc đang build: bản đăng không được mang tệp khác với lúc chụp snapshot', async () => {
    const m = await upload(`it-during-${stamp}.png`, 'orange')
    const p = await newPage('puck', 'during-media')
    await saveOk('puck', p.id, content('puck', 'x', { img: m.id }), { approve: true })
    const original = sha(readFileSync(path.join(VAR, 'media', m.filename)))
    const before = siteHash()
    const res = await api('/api/releases/publish', 'admin', { method: 'POST', json: {} })
    const snap = path.join(VAR, 'releases', res.body.releaseId, 'snapshot.json')
    for (let i = 0; i < 400 && !existsSync(snap); i++) await sleep(25)
    await sleep(300)
    const rep = await refuseReplace(m)
    const r = await waitRelease(res.body.releaseId)
    expect(r.status === 'live', `publish ${r.status}: ${r.error}; web nguyên: ${siteHash() === before}`)
    expect((await bytes(`/media/${m.filename}`)) === original, `bản đăng ${r.id} mang tệp khác`)
    return { replace: rep, publish: r.status }
  })
}

// ---------- M. media versioning and delete guard ----------
if (section('M')) {
  for (const engine of ['puck', 'grapes']) {
    await check(`M1-${engine}`, engine, 'Thay tệp bị từ chối; đổi ảnh bằng bản ghi mới: web và bản đăng cũ giữ tệp cũ, lần đăng sau dùng ảnh mới', async () => {
      const m = await upload(`it-m1${engine}-${stamp}.png`, 'cyan')
      const p = await newPage(engine, `m1${engine}`)
      await saveOk(engine, p.id, content(engine, `M1-${stamp}`, { img: m.id, imgUrl: `/media/${m.filename}` }), { approve: true })
      const r1 = await publishOk()
      const oldUrl = `/media/${m.filename}`
      const old = await bytes(oldUrl)
      const oldDir = path.join(VAR, 'releases', r1.id, 'site/media')
      await refuseReplace(m)
      expect((await bytes(oldUrl)) === old, 'web đang chạy đổi ngay')
      const m2 = await upload(`it-m1${engine}-moi-${stamp}.png`, 'magenta')
      await saveOk(engine, p.id, content(engine, `M1-moi-${stamp}`, { img: m2.id, imgUrl: `/media/${m2.filename}` }), { approve: true })
      const oldFileInCms = existsSync(path.join(VAR, 'media', m.filename))
      expect(oldFileInCms, 'CMS mất tệp cũ')
      const r2 = await release('publish')
      expect(r2.status === 'live', `đăng lỗi: ${r2.error}`)
      const t = (await page(p.route)).text
      expect(t.includes(`it-m1${engine}-moi-${stamp}`), 'ảnh mới không lên web')
      expect(sha(readFileSync(path.join(oldDir, m.filename))) === old, 'bản đăng cũ mất ảnh cũ')
      return { oldReleaseKeepsFile: true, oldFileKeptInCms: oldFileInCms, newFileLive: true }
    })
  }
  await check('M2', 'grapes', 'Ảnh làm nền bằng CSS url(): thay tệp bị từ chối, lần đăng sau vẫn chạy', async () => {
    const m = await upload(`it-m2-${stamp}.png`, 'pink')
    const p = await newPage('grapes', 'm2')
    await saveOk('grapes', p.id, content('grapes', `M2-${stamp}`, { cssUrl: `/media/${m.filename}` }), { approve: true })
    await publishOk()
    await refuseReplace(m)
    const r = await release('publish')
    const after = r.status
    if (after !== 'live') {
      await saveOk('grapes', p.id, content('grapes', `M2-fixed`), { approve: true })
    }
    expect(after === 'live', `đăng toàn site bị chặn: ${String(r.error).slice(0, 250)}`)
    return { publish: after }
  })
  await check('M7', 'grapes', 'Ảnh nền CSS url(\'/media/…\') có dấu nháy được giữ nguyên khi lưu', async () => {
    const p = await newPage('grapes', 'm7')
    const f = `/media/${FX.media.filename}`
    const css = `#a{background-image:url('${f}');}#b{background-image:url("${f}");}#c{background-image:url(${f});}`
    await saveOk('grapes', p.id, { project: {}, html: '<body></body>', css })
    const stored = (await latest(p.id)).design.vi.css
    expect(stored === css, `máy chủ xoá đường dẫn ảnh: ${stored}`)
    return { stored }
  })
  await check('M3', 'chung', 'Phiên bản trang cũ vẫn trỏ tới đúng ảnh cũ: tệp của bản ghi media không đổi được', async () => {
    const m = await upload(`it-m3-${stamp}.png`, 'brown')
    return { replace: await refuseReplace(m) }
  })
  await check('M8', 'chung', 'Cắt ảnh (nút "Edit Image" của quản trị) không được ghi đè tệp đang dùng', async () => {
    const m = await upload(`it-m8-${stamp}.png`, 'red')
    const p = await newPage('puck', 'm8')
    await saveOk('puck', p.id, content('puck', 'm8', { img: m.id }), { approve: true })
    const before = mediaFile(m)
    const size = sql(DB, `select width||'x'||height from media where id='${m.id}'`)
    const q = 'uploadEdits[crop][unit]=%25&uploadEdits[crop][x]=0&uploadEdits[crop][y]=0&uploadEdits[crop][width]=50&uploadEdits[crop][height]=50&uploadEdits[widthInPixels]=600&uploadEdits[heightInPixels]=400'
    const r = await api(`/api/media/${m.id}?${q}`, 'editor', { method: 'PATCH', json: {} })
    const after = sql(DB, `select width||'x'||height from media where id='${m.id}'`)
    expect(mediaFile(m) === before && after === size, `HTTP ${r.status}: cùng bản ghi, tệp bị ${mediaFile(m) === 'đã bị xoá' ? 'xoá' : 'ghi đè'} (${size} -> ${after}); phiên bản cũ và lần đăng sau dùng ảnh đã cắt`)
    return { status: r.status }
  })

  const tryDelete = async (m, role = 'admin') => {
    const r = await api(`/api/media/${m.id}`, role, { method: 'DELETE' })
    return { status: r.status, refs: r.body?.errors?.[0]?.message?.slice(0, 120) }
  }
  for (const engine of ['puck', 'grapes']) {
    await check(`M4-${engine}`, engine, 'Chặn xoá ảnh đang dùng: bản đã đăng, bản nháp, mọi kiểu tham chiếu (cả xoá hàng loạt)', async () => {
      const p = await newPage(engine, `m4${engine}`)
      const uses = engine === 'puck' ? ['img'] : ['img', 'bg', 'video', 'en', 'cssUrl']
      const out = {}
      for (const use of uses) {
        const m = await upload(`it-m4${engine}${use}-${stamp}.png`, 'navy')
        const opts = use === 'en' ? { img: m.id } : { [use]: use === 'cssUrl' ? `/media/${m.filename}` : m.id }
        // draft only
        await saveOk(engine, p.id, content(engine, use, opts), { locale: use === 'en' ? 'en' : 'vi', role: 'designer' })
        const r = await tryDelete(m, 'editor')
        out[`${use}-nháp`] = r.status
        expect(r.status === 409, `${use} (chỉ có trong nháp): xoá được, HTTP ${r.status}`)
        // published, then a newer draft without it
        await saveOk(engine, p.id, content(engine, use, opts), { locale: use === 'en' ? 'en' : 'vi', approve: true })
        await saveOk(engine, p.id, content(engine, 'bo-anh'), { locale: use === 'en' ? 'en' : 'vi', role: 'designer' })
        const r2 = await tryDelete(m, 'editor')
        out[`${use}-đã đăng`] = r2.status
        expect(r2.status === 409, `${use} (bản đã đăng): xoá được, HTTP ${r2.status}`)
        const bulk = await api(`/api/media?where[id][equals]=${m.id}`, 'admin', { method: 'DELETE' })
        expect(sql(DB, `select count(*) from media where id='${m.id}'`) === '1', `xoá hàng loạt lọt: ${bulk.status}`)
        await saveOk(engine, p.id, content(engine, 'bo-anh'), { locale: use === 'en' ? 'en' : 'vi', approve: true })
      }
      return out
    })
    await check(`M5-${engine}`, engine, 'Chặn xoá ảnh chỉ còn nằm trong phiên bản cũ (để khôi phục được)', async () => {
      const m = await upload(`it-m5${engine}-${stamp}.png`, 'teal')
      const p = await newPage(engine, `m5${engine}`)
      await saveOk(engine, p.id, content(engine, `M5-co-anh-${stamp}`, { img: m.id }), { approve: true })
      const withImage = (await must(`/api/pages/${p.id}/editor-versions`)).versions[0].id
      await saveOk(engine, p.id, content(engine, `M5-khong-anh-${stamp}`), { approve: true })
      const r = await tryDelete(m, 'editor')
      if (r.status === 409) return r
      const base = (await latest(p.id)).updatedAt
      const restored = await api(`/api/pages/${p.id}/editor-restore`, 'admin', { method: 'POST', json: { versionId: withImage, baseUpdatedAt: base } })
      await must(`/api/pages/${p.id}?draft=false&locale=vi`, 'admin', { method: 'PATCH', json: { _status: 'published' } })
      const pub = await release('publish')
      const t = pub.status === 'live' ? (await page(p.route)).text : ''
      const broken = t.match(/<img[^>]*>/g)?.filter((x) => !/src=/.test(x)).length ?? 0
      await saveOk(engine, p.id, content(engine, 'fixed'), { approve: true })
      throw new Error(`xoá được (HTTP ${r.status}); khôi phục bản cũ (HTTP ${restored.status}) rồi đăng: ${pub.status}${pub.error ? ' — ' + pub.error.slice(0, 150) : ''}; ảnh của phiên bản vừa khôi phục có trên web: ${t.includes(`/media/${m.filename.replace(/\.png$/, '')}`)} (thẻ img không src: ${broken})`)
    })
  }
  await check('M9', 'chung', 'Phiên bản cũ của dự án (ảnh bìa, ảnh trong bài) giữ ảnh; xoá dự án rồi thì xoá được ảnh', async () => {
    const cover = await upload(`it-m9c-${stamp}.png`, 'lime')
    const inline = await upload(`it-m9b-${stamp}.png`, 'blue')
    const prj = await newProject(`M9-${stamp}`, { cover: cover.id, body: [{ blockType: 'image', media: inline.id }] })
    await must(`/api/projects/${prj.id}?locale=vi`, 'admin', { method: 'PATCH', json: { cover: null, body: [], _status: 'published' } })
    const out = { cover: (await tryDelete(cover)).status, body: (await tryDelete(inline)).status }
    expect(out.cover === 409 && out.body === 409, out)
    await must(`/api/projects/${prj.id}`, 'admin', { method: 'DELETE' })
    out.afterDocDeleted = [(await tryDelete(cover)).status, (await tryDelete(inline)).status]
    expect(out.afterDocDeleted.every((s) => s === 200), out)
    return out
  })
  await check('M6', 'chung','Chặn xoá ảnh bìa dự án, ảnh cài đặt, ảnh bìa video', async () => {
    const cover = await upload(`it-m6c-${stamp}.png`, 'lime')
    const prj = await newProject(`M6-${stamp}`, { cover: cover.id })
    const logo = settingsBefore.logo
    const poster = await upload(`it-m6p-${stamp}.png`, 'maroon')
    const clip = path.join(TMP, 'clip.mp4')
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=64x64:duration=1', '-pix_fmt', 'yuv420p', clip])
    const video = await upload(`it-m6v-${stamp}.mp4`, '', 'admin', 'video/mp4', readFileSync(clip))
    await must(`/api/media/${video.id}`, 'admin', { method: 'PATCH', json: { poster: poster.id } })
    const out = {
      cover: (await tryDelete(cover)).status,
      logo: logo ? (await api(`/api/media/${logo}`, 'admin', { method: 'DELETE' })).status : 'không có logo',
      poster: (await tryDelete(poster)).status,
    }
    await api(`/api/projects/${prj.id}`, 'admin', { method: 'DELETE' })
    expect(out.cover === 409 && out.logo !== 200 && out.poster === 409, out)
    return out
  })
}

// ---------- V. page version restore ----------
if (section('V')) {
  for (const engine of ['puck', 'grapes']) {
    await check(`V1-${engine}`, engine, 'Khôi phục phiên bản: chỉ tạo nháp; duyệt + đăng thì web đúng bản cũ', async () => {
      const p = await newPage(engine, `v${engine}`)
      await saveOk(engine, p.id, content(engine, `V-CU-${stamp}`, { img: FX.media.id }), { approve: true })
      const old = (await must(`/api/pages/${p.id}/editor-versions`)).versions[0].id
      await saveOk(engine, p.id, content(engine, `V-MOI-${stamp}`), { approve: true })
      const before = await fingerprint()
      const base = (await latest(p.id)).updatedAt
      const r = await api(`/api/pages/${p.id}/editor-restore`, 'designer', { method: 'POST', json: { versionId: old, baseUpdatedAt: base } })
      expect(r.status === 200, `restore ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`)
      expect((await fingerprint()) === before, 'khôi phục làm đổi nội dung công khai')
      const now = await latest(p.id)
      const restored = engine === 'puck' ? now.layout : now.design.vi
      expect(JSON.stringify(restored).includes(`V-CU-${stamp}`), 'nháp không phải bản cũ')
      await saveOk(engine, p.id, restored, { role: 'editor', approve: true })
      await publishOk()
      const t = (await page(p.route)).text
      expect(t.includes(`V-CU-${stamp}`) && !t.includes(`V-MOI-${stamp}`), 'web không đúng bản cũ')
      return { restoredAndPublished: true }
    })
  }
  await check('V2', 'chung', 'Không khôi phục được phiên bản của trang khác', async () => {
    const other = (await must(`/api/pages/${FX.grapes.id}/editor-versions`)).versions[0].id
    const r = await api(`/api/pages/${FX.puck.id}/editor-restore`, 'admin', { method: 'POST', json: { versionId: other, baseUpdatedAt: (await latest(FX.puck.id)).updatedAt } })
    expect(r.status === 400, r.status)
    return { status: r.status }
  })
}

// ---------- F. build failure ----------
if (section('F')) {
  for (const engine of ['puck', 'grapes']) {
    await check(`F1-${engine}`, engine, 'Link hỏng trong trang: đăng thất bại, web cũ nguyên vẹn', async () => {
      await publishOk()
      const p = await newPage(engine, `f${engine}`)
      const bad = engine === 'puck'
        ? layout({ type: 'Button', props: { id: 'Button-1', label: { vi: 'x' }, href: { vi: `/khong-co-${stamp}` } } })
        : { project: {}, css: '', html: `<body><a href="/khong-co-${stamp}">x</a></body>` }
      await saveOk(engine, p.id, bad, { approve: true })
      const before = siteHash()
      const r = await release('publish')
      const intact = siteHash() === before
      await saveOk(engine, p.id, content(engine, 'fixed'), { approve: true })
      expect(r.status === 'failed' && intact, { status: r.status, intact })
      return { status: r.status, liveIntact: true, error: r.error.slice(0, 200) }
    })
  }
  await check('F2', 'chung', 'Thiếu tệp media trên đĩa: đăng thất bại, web cũ nguyên vẹn', async () => {
    await publishOk()
    const file = path.join(VAR, 'media', FX.media.filename)
    const before = siteHash()
    renameSync(file, `${file}.hidden`)
    let r
    try { r = await release('publish') } finally { renameSync(`${file}.hidden`, file) }
    expect(r.status === 'failed' && siteHash() === before, r.status)
    return { status: r.status, error: r.error.slice(0, 200) }
  })
}

// ---------- K. kill during publish ----------
if (section('K')) {
  async function killDuring(kind, delay) {
    const p = await newPage('puck', `k${kind}`)
    await saveOk('puck', p.id, content('puck', `K-truoc-${stamp}`), { approve: true })
    await publishOk()
    const before = { site: siteHash(), served: path.basename(path.dirname(live())) }
    await saveOk('puck', p.id, content('puck', `K-${kind}-${stamp}`), { approve: true })
    const res = await api('/api/releases/publish', 'admin', { method: 'POST', json: {} })
    const id = res.body.releaseId
    const snap = path.join(VAR, 'releases', id, 'snapshot.json')
    for (let i = 0; i < 400 && !existsSync(snap); i++) await sleep(25)
    await sleep(delay)
    const { pid, group } = qaServerPid()
    process.kill(kind === 'group' ? -group : pid, 'SIGKILL')
    const during = await fetch(SITE + p.route).then((r) => r.status, () => 'down')
    await sleep(45000)
    await restartQa()
    const s = await status()
    const row = s.releases.find((r) => r.id === id)
    const served = path.basename(path.dirname(live()))
    const liveRow = s.releases.find((r) => r.status === 'live')?.id
    return { p, id, before, during, row: row?.status, served, liveRow }
  }
  await check('K1', 'chung', 'CMS chết hẳn (cả nhóm tiến trình) giữa lúc đăng: web cũ nguyên, đăng lại được', async () => {
    const k = await killDuring('group', 700)
    expect(siteHash() === k.before.site && k.served === k.before.served, k)
    expect(k.row === 'failed' && k.liveRow === k.served, k)
    await publishOk()
    expect((await page(k.p.route)).text.includes(`K-group-${stamp}`), 'đăng lại không được')
    return { duringKill: k.during, row: k.row, liveIntact: true, republish: 'ok' }
  })
  await check('K2', 'chung', 'Chỉ tiến trình CMS chết (tiến trình build còn chạy): trạng thái trong CMS phải khớp web đang chạy', async () => {
    const k = await killDuring('server', 700)
    expect(k.liveRow === k.served, `web đang chạy bản ${k.served} nhưng CMS ghi bản đó là "${k.row}" và đánh dấu "live" cho ${k.liveRow}`)
    return { served: k.served, row: k.row }
  })
  await check('K3', 'chung', 'Người bấm Đăng rớt mạng/đóng trình duyệt: việc đăng vẫn chạy xong', async () => {
    const abort = new AbortController()
    const req = fetch(`${CMS}/api/releases/publish`, { method: 'POST', headers: { Authorization: `JWT ${T.admin}`, 'Content-Type': 'application/json' }, body: '{}', signal: abort.signal })
    setTimeout(() => abort.abort(), 40)
    await req.catch(() => {})
    await sleep(1500)
    const s = await status()
    const id = s.busy ?? s.releases[0].id
    const r = await waitRelease(id)
    expect(r.status === 'live', r.status)
    return { status: r.status }
  })
}

// ---------- H. backup and restore ----------
if (section('H')) {
  await check('H1', 'chung', 'scripts/backup.sh sao lưu đúng database và media của instance đang chạy', async () => {
    const text = readFileSync(path.join(ROOT, 'scripts/backup.sh'), 'utf8')
    expect(!/for db in deedee_poc deedee_forms/.test(text), 'backup.sh ghi cứng database deedee_poc/deedee_forms (bản M1) và var/media: chạy trên instance M1.1 sẽ sao lưu nhầm dữ liệu')
    return {}
  })
  await check('H2', 'chung', 'Sao lưu → khôi phục vào chỗ trống → CMS mở được, nội dung và web đăng lại giống hệt', async () => {
    await publishOk()
    const work = mkdtempSync(path.join(TMP, 'restore-'))
    const backup = path.join(work, 'backup')
    const rvar = path.join(work, 'var')
    const db = `m12_qa_restore_${stamp}`
    const forms = `m12_qa_forms_restore_${stamp}`
    sh('bash', [path.join(ROOT, 'scripts/backup.sh'), 'qa', backup])
    sh('bash', [path.join(ROOT, 'scripts/restore.sh'), backup, db, forms, path.join(rvar, 'media')])
    let child
    try {
      const tables = Object.fromEntries(['pages', 'projects', 'posts', 'media', 'releases', 'users', '_pages_v'].map((t) => [t, [sql(DB, `select count(*) from ${t}`), sql(db, `select count(*) from ${t}`)]]))
      for (const [t, [a, b]] of Object.entries(tables)) expect(a === b, `${t}: ${a} != ${b}`)
      const sums = (dir) => Object.fromEntries(walk(dir).map((f) => [path.relative(dir, f), statSync(f).size]))
      expect(JSON.stringify(sums(path.join(VAR, 'media'))) === JSON.stringify(sums(path.join(rvar, 'media'))), 'media khác')
      const url = readFileSync(path.join(ROOT, 'apps/cms/.env'), 'utf8').match(/^DATABASE_URL=["']?(.*?)["']?$/m)[1].replace(/\/[^/]+$/, `/${db}`)
      child = spawn(path.join(ROOT, 'apps/cms/node_modules/.bin/next'), ['start', '-p', '3790'], {
        cwd: path.join(ROOT, 'apps/cms'), detached: true, stdio: 'ignore',
        env: { ...process.env, DATABASE_URL: url, DD_ROOT: ROOT, DD_VAR: rvar, CMS_PORT: '3790', COOKIE_PREFIX: 'payload-restore', PATH: `${path.dirname(process.execPath)}:${process.env.PATH}` },
      })
      const base = 'http://localhost:3790'
      const json = async (u, o = {}) => (await fetch(base + u, o)).json()
      let token
      for (let i = 0; i < 90 && !token; i++) {
        await sleep(1000)
        token = await json('/api/users/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(accounts().admin) }).then((r) => r.token, () => null)
      }
      expect(token, 'không đăng nhập được CMS khôi phục')
      const headers = { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' }
      const restored = await json('/api/releases/export', { headers })
      delete restored.release
      const original = await publicState()
      expect(sha(JSON.stringify(restored)) === sha(JSON.stringify(original)), 'nội dung công khai sau khôi phục khác')
      const oldRelease = (await status()).releases.find((r) => r.action === 'publish' && r.status === 'superseded').id
      const rb = await json('/api/releases/rollback', { method: 'POST', headers, body: JSON.stringify({ releaseId: oldRelease }) })
      const wait = async (id) => {
        for (let i = 0; i < 600; i++) {
          await sleep(500)
          const s = await json('/api/releases/status', { headers })
          const r = s.releases.find((x) => x.id === id)
          if (!s.busy && r && r.status !== 'building') return r
        }
      }
      const rbResult = await wait(rb.releaseId)
      const pub = await wait((await json('/api/releases/publish', { method: 'POST', headers, body: '{}' })).releaseId)
      expect(pub.status === 'live', pub.error)
      expect(siteHash(realpathSync(path.join(rvar, 'current'))) === siteHash(), 'web dựng từ bản khôi phục khác web đang chạy')
      // Delete-guard cost and settings history, measured on the throwaway copy so qa is not bloated.
      await check('H3', 'chung', 'Chặn xoá ảnh vẫn đủ nhanh khi 164 bài viết có nhiều phiên bản (đo trên bản khôi phục)', async () => {
        const call3790 = async (u, o = {}) => {
          const res = await fetch(base + u, { ...o, headers: o.form ? { Authorization: headers.Authorization } : headers, body: o.form ?? o.body })
          return { status: res.status, body: await res.json().catch(() => null) }
        }
        const up = async (i) => {
          const form = new FormData()
          form.append('file', new Blob([pngFile(`perf${i}.png`, 'gray', '64x64')], { type: 'image/png' }), `it-perf${i}-${stamp}.png`)
          return (await call3790('/api/media', { method: 'POST', form })).body.doc.id
        }
        const versions = () => Number(sql(db, `select (select count(*) from _posts_v)+(select count(*) from _pages_v)+(select count(*) from _projects_v)`))
        const timeDelete = async (i) => {
          const id = await up(i)
          const t = Date.now()
          const r = await call3790(`/api/media/${id}`, { method: 'DELETE' })
          expect(r.status === 200, `delete ${r.status}`)
          return Date.now() - t
        }
        const start = { versions: versions(), ms: await timeDelete(0) }
        for (let i = 0; i < 29; i++) {
          const r = await call3790('/api/posts?where[id][exists]=true&locale=vi&depth=0', { method: 'PATCH', body: JSON.stringify({ _status: 'published' }) })
          expect(r.status === 200, `bulk ${r.status}`)
        }
        const full = { versions: versions(), ms: await timeDelete(1) }
        const ids = []
        for (let i = 2; i < 12; i++) ids.push(await up(i))
        const t = Date.now()
        const bulk = await call3790(`/api/media?where[id][in]=${ids.join(',')}`, { method: 'DELETE' })
        const tenMs = Date.now() - t
        expect(full.ms < 10000 && tenMs < 60000, { start, full, tenMs })
        return { start, full, bulkTen: { status: bulk.status, ms: tenMs } }
      })
      await check('H4', 'chung', 'Ảnh chỉ còn trong phiên bản cũ của Cài đặt website không xoá được', async () => {
        const form = new FormData()
        form.append('file', new Blob([pngFile('logo.png', 'gold', '64x64')], { type: 'image/png' }), `it-logo-${stamp}.png`)
        const id = (await json('/api/media', { method: 'POST', headers: { Authorization: headers.Authorization }, body: form })).doc.id
        for (const logo of [id, settingsBefore.logo]) await json('/api/globals/settings', { method: 'POST', headers, body: JSON.stringify({ logo, _status: 'published' }) })
        const res = await fetch(`${base}/api/media/${id}`, { method: 'DELETE', headers })
        expect(res.status === 409, `HTTP ${res.status}`)
        return { status: res.status }
      })
      return { rows: tables, publicContentIdentical: true, rebuiltSiteIdentical: true, rollbackToOldReleaseAfterRestore: rbResult.status, note: 'releases/ và .env không nằm trong bản sao lưu' }
    } finally {
      if (child) process.kill(-child.pid, 'SIGTERM')
      await sleep(2000)
      for (const name of [db, forms]) sh('docker', ['exec', 'deedee_poc_db', 'dropdb', '-U', 'poc', '--if-exists', '--force', name])
    }
  })
}

// ---------- U. behaviour that lives in the browser ----------
if (section('U')) {
  const browser = await chromium.launch({ channel: 'chrome' })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const tab = await context.newPage()
  const dialogs = []
  tab.on('dialog', (d) => { dialogs.push(d.message()); void d.accept() })
  await tab.goto(`${CMS}/admin/login`)
  await tab.fill('#field-email', accounts().admin.email)
  await tab.fill('#field-password', accounts().admin.password)
  await tab.click('button[type=submit]')
  await tab.waitForURL(/\/admin$/)
  const shot = (n) => tab.screenshot({ path: path.join(OUT, `${n}.png`) }).catch(() => {})
  const saveBtn = () => tab.getByRole('button', { name: 'Lưu nháp' }).and(tab.locator(':enabled'))

  await check('U1', 'puck', 'Trình soạn: người khác đã lưu → báo CHƯA LƯU, giữ bản của mình và cho khôi phục sau khi tải lại', async () => {
    const p = await newPage('puck', 'u1')
    await saveOk('puck', p.id, content('puck', 'goc'))
    await tab.goto(`${CMS}/editor/${p.id}`)
    await saveBtn().waitFor({ timeout: 60000 })
    await tab.waitForTimeout(2000)
    await saveOk('puck', p.id, content('puck', `nguoi-khac-${stamp}`), { role: 'editor' })
    await saveBtn().click()
    await tab.getByText('CHƯA LƯU').first().waitFor({ timeout: 30000 })
    await shot('u1-puck-conflict')
    expect(JSON.stringify((await latest(p.id)).layout).includes(`nguoi-khac-${stamp}`), 'đã đè')
    await tab.reload()
    await tab.getByText('Có bản chưa lưu').waitFor({ timeout: 60000 })
    await shot('u1-puck-recover')
    return { conflictShown: true, recoveryOffered: true }
  })
  await check('U2', 'grapes', 'Trình soạn: người khác đã lưu → báo chưa lưu, giữ bản của mình và cho khôi phục sau khi tải lại', async () => {
    const p = await newPage('grapes', 'u2')
    await saveOk('grapes', p.id, content('grapes', 'goc'))
    await tab.goto(`${CMS}/admin/studio/${p.id}`)
    await saveBtn().waitFor({ timeout: 60000 })
    const h = tab.frameLocator('.gjs-frame').locator('h2')
    await h.dblclick()
    await tab.keyboard.press('ControlOrMeta+A')
    await tab.keyboard.type(`CUA-TOI-${stamp}`)
    await saveOk('grapes', p.id, content('grapes', `nguoi-khac-${stamp}`), { role: 'editor' })
    await saveBtn().click()
    const note = tab.getByRole('status').filter({ hasText: 'trong trình duyệt' })
    await note.waitFor({ timeout: 30000 })
    await shot('u2-grapes-conflict')
    expect((await latest(p.id)).design.vi.html.includes(`nguoi-khac-${stamp}`), 'đã đè')
    await tab.reload()
    await saveBtn().waitFor({ timeout: 60000 })
    await tab.waitForTimeout(2000)
    await shot('u2-grapes-after-reload')
    const stored = await tab.evaluate((id) => localStorage.getItem(`dd-unsaved-design-${id}`), p.id)
    const offered = (await tab.getByText(/chưa lưu|Khôi phục bản/i).count()) > 0
    const inCanvas = (await h.innerText()).includes(`CUA-TOI-${stamp}`)
    expect(offered || inCanvas, `thông báo nói "bản đang sửa được giữ trong trình duyệt" nhưng sau khi tải lại không có nút nào lấy lại (dữ liệu có trong localStorage: ${Boolean(stored)}) → người dùng mất bài`)
    // The offer has to work: bring it back, save it, and the offer goes away.
    const recover = tab.getByRole('button', { name: 'Lấy lại bản chưa lưu' })
    await recover.click()
    await tab.waitForTimeout(2000)
    expect((await h.innerText()).includes(`CUA-TOI-${stamp}`), 'bấm lấy lại nhưng canvas không có bài của mình')
    await saveBtn().click()
    await tab.getByRole('status').filter({ hasText: 'Đã lưu' }).waitFor({ timeout: 30000 })
    expect((await latest(p.id)).design.vi.html.includes(`CUA-TOI-${stamp}`), 'lưu lại không tới máy chủ')
    await tab.reload()
    await saveBtn().waitFor({ timeout: 60000 })
    await tab.waitForTimeout(1500)
    expect((await recover.count()) === 0, 'nút lấy lại còn sau khi đã lưu')
    return { recovered: true, saved: true }
  })
  for (const engine of ['puck', 'grapes']) {
    await check(`U3-${engine}`, engine, 'Khôi phục phiên bản khi đang có thay đổi chưa lưu phải hỏi trước', async () => {
      const p = await newPage(engine, `u3${engine}`)
      await saveOk(engine, p.id, content(engine, 'v1'))
      await saveOk(engine, p.id, content(engine, 'v2'))
      await tab.goto(engine === 'puck' ? `${CMS}/editor/${p.id}` : `${CMS}/admin/studio/${p.id}`)
      await saveBtn().waitFor({ timeout: 60000 })
      await tab.waitForTimeout(2500)
      if (engine === 'grapes') {
        const h = tab.frameLocator('.gjs-frame').locator('h2')
        await h.dblclick()
        await tab.keyboard.type('chua luu')
        await tab.getByRole('button', { name: 'Phiên bản' }).click()
      } else await tab.getByRole('button', { name: /Phiên bản|Lịch sử/ }).first().click()
      const restore = tab.getByRole('button', { name: 'Khôi phục' }).last()
      await restore.waitFor({ timeout: 15000 })
      dialogs.length = 0
      await restore.click()
      await tab.waitForTimeout(3000)
      expect(dialogs.some((m) => /[Kk]hôi phục|chưa lưu/.test(m)), `không hỏi gì, khôi phục ngay và bỏ phần chưa lưu (hộp thoại: ${JSON.stringify(dialogs)})`)
      return { dialog: dialogs[0] }
    })
  }
  for (const engine of ['puck', 'grapes']) {
    await check(`U4-${engine}`, engine, 'Form quản trị mở từ trước, người thiết kế lưu nháp, rồi bấm Publish ở form: không đăng thứ người duyệt chưa thấy', async () => {
      const p = await newPage(engine, `u4${engine}`)
      await saveOk(engine, p.id, content(engine, `U4-da-xem-${stamp}`), { approve: true })
      await saveOk(engine, p.id, content(engine, `U4-da-xem-${stamp}`))
      await tab.goto(`${CMS}/admin/collections/pages/${p.id}?locale=vi`)
      const title = tab.locator('#field-title')
      await title.waitFor({ timeout: 60000 })
      await tab.waitForTimeout(2000)
      await saveOk(engine, p.id, content(engine, `${DRAFT}-u4-${engine}`), { role: 'designer' })
      await title.fill(`IT u4 sua ${engine} ${stamp}`)
      await tab.locator('#action-save').click()
      await tab.waitForTimeout(5000)
      await shot(`u4-${engine}`)
      const published = await doc('pages', p.id, false)
      const text = JSON.stringify([published.layout, published.design])
      expect(!text.includes(`${DRAFT}-u4-${engine}`), 'bấm Publish trên form cũ đăng luôn bản nháp mà người thiết kế vừa lưu (người bấm chưa hề thấy), không có cảnh báo chặn')
      expect(JSON.stringify([(await latest(p.id)).layout, (await latest(p.id)).design]).includes(`${DRAFT}-u4-${engine}`), 'mất bản nháp của người thiết kế')
      return { publishedUnseen: false, draftKept: true }
    })
  }
  await check('U5', 'puck', 'Mở trang GrapesJS bằng địa chỉ trình Puck thì được chuyển sang Studio', async () => {
    const p = await newPage('grapes', 'u5')
    await tab.goto(`${CMS}/editor/${p.id}`)
    await tab.waitForURL(new RegExp(`/admin/studio/${p.id}$`), { timeout: 30000 })
    return { url: tab.url() }
  })
  await browser.close()
}

// ---------- cleanup ----------
await check('Z1', 'chung', 'Dọn dữ liệu thử; số lượng trở về đúng như lúc nhập; đăng lại sạch', async () => {
  for (const id of created.pages) await api(`/api/pages/${id}`, 'admin', { method: 'DELETE' })
  for (const id of created.projects) await api(`/api/projects/${id}`, 'admin', { method: 'DELETE' })
  for (const id of [...created.media].reverse()) await api(`/api/media/${id}`, 'admin', { method: 'DELETE' })
  for (const id of [...created.media]) await api(`/api/media/${id}`, 'admin', { method: 'DELETE' })
  const keep = { footerText: settingsBefore.footerText?.vi ?? '' }
  await must('/api/globals/settings?locale=vi', 'admin', { method: 'POST', json: { ...keep, _status: 'published' } })
  await api(`/api/users/${T.nopubId}`, 'admin', { method: 'DELETE' })
  const r = await publishOk()
  const end = counts(DB)
  expect(JSON.stringify(end) === JSON.stringify(initial), { initial, end })
  return { release: r.id, counts: end }
})

console.log(`\n${results.filter((r) => r.pass).length} PASS / ${results.filter((r) => !r.pass).length} FAIL`)
