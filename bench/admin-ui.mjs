// Content management and the remaining editor controls, driven through the real UI and recorded.
// Every step is verified against the CMS or the published site, not against what the screen seems to show.
// usage: node bench/admin-ui.mjs <outDir> <scratchDir>
import { execFileSync } from 'node:child_process'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { accounts, call, login } from '../scripts/lib/cms.mjs'

const [out, scratch] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
mkdirSync(scratch, { recursive: true })
const CMS = 'http://localhost:3400'
const SITE = 'http://localhost:4400'
const token = await login('admin')
const stamp = Date.now().toString(36)
const title = `Du an thu ${stamp}`
const slug = `du-an-thu-${stamp}`
const results = []

// Test media generated here, so the upload path is exercised with a new file every run.
const picture = path.join(scratch, `anh-${stamp}.jpg`)
const clip = path.join(scratch, `phim-${stamp}.mp4`)
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720', '-frames:v', '1', picture])
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=2', '-pix_fmt', 'yuv420p', clip])

const browser = await chromium.launch({ channel: 'chrome' })
const videoDir = path.join(out, 'video')
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } })
const page = await context.newPage()
page.on('dialog', (d) => d.accept())

const expect = (cond, msg) => { if (!cond) throw new Error(msg) }
async function step(name, fn) {
  try {
    results.push({ name, pass: true, evidence: await fn() })
  } catch (e) {
    results.push({ name, pass: false, evidence: e.message.split('\n').slice(0, 6).join(' ').slice(0, 600) })
    await page.screenshot({ path: path.join(out, `fail-${results.length}.png`) }).catch(() => {})
  }
  const r = results.at(-1)
  console.log(r.pass ? 'PASS' : 'FAIL', name, JSON.stringify(r.evidence ?? '').slice(0, 260))
  writeFileSync(path.join(out, 'admin-ui.json'), JSON.stringify(results, null, 1))
}
const find = async (collection, where, extra = '') => (await call(`/api/${collection}?where${where}&draft=true&depth=0${extra}`, { token })).docs[0]
const project = (locale = 'vi') => find('projects', `[slug][equals]=${slug}`, `&locale=${locale}`)
const publishDoc = async () => {
  await page.getByRole('button', { name: /Publish/ }).first().click()
  await page.waitForTimeout(2500)
}
const publishSite = async () => {
  await page.goto(`${CMS}/admin`)
  await page.getByRole('button', { name: 'Đăng website' }).click()
  await page.waitForTimeout(1500)
  for (let i = 0; i < 60; i++) {
    const s = await call('/api/releases/status', { token })
    if (!s.busy) { expect(s.releases[0].status === 'live', `release ${s.releases[0].status}: ${s.releases[0].error}`); return s.releases[0] }
    await page.waitForTimeout(500)
  }
  throw new Error('publish did not finish')
}
const upload = async (file) => {
  await page.goto(`${CMS}/admin/collections/media/create`)
  await page.locator('input[type="file"]').first().setInputFiles(file)
  await page.locator('#field-alt').fill(`Tep thu ${stamp}`)
  await page.getByRole('button', { name: /^Save/ }).first().click()
  await page.waitForURL((u) => !u.pathname.endsWith('/create'), { timeout: 30000 })
  const id = page.url().split('/').pop()
  return await call(`/api/media/${id}`, { token })
}

await page.goto(`${CMS}/admin/login`)
await page.fill('#field-email', accounts().admin.email)
await page.fill('#field-password', accounts().admin.password)
await page.click('button[type=submit]')
await page.waitForURL(/\/admin$/)

let image
await step('Tải ảnh mới lên thư viện', async () => {
  image = await upload(picture)
  expect(image.kind === 'image' && image.filename, JSON.stringify(image).slice(0, 200))
  return { id: image.id, filename: image.filename, sizes: Object.keys(image.sizes ?? {}).filter((k) => image.sizes[k]?.filename) }
})
await step('Tải video mới lên thư viện', async () => {
  const video = await upload(clip)
  expect(video.kind === 'video', `kind ${video.kind}`)
  return { id: video.id, filename: video.filename }
})

await step('Tạo dự án mới, chọn ảnh bìa, đăng', async () => {
  // The admin remembers the last language; say which one.
  await page.goto(`${CMS}/admin/collections/projects/create?locale=vi`)
  await page.locator('#field-title').fill(title)
  await page.locator('#field-slug').fill(slug)
  await page.locator('#field-summary').fill('Tóm tắt tiếng Việt của dự án thử')
  await page.getByRole('button', { name: /Choose from existing/i }).first().click()
  const drawer = page.locator('.drawer__content, .list-drawer').last()
  await drawer.locator('input').first().fill(image.filename.replace(/\.jpg$/, ''))
  await page.waitForTimeout(1500)
  await drawer.locator('table tbody tr').first().locator('a, button').first().click()
  await page.waitForTimeout(1000)
  await publishDoc()
  const doc = await project()
  expect(doc && doc.cover === image.id && doc._status === 'published', JSON.stringify(doc).slice(0, 300))
  return { id: doc.id, cover: doc.cover, status: doc._status }
})

await step('Nhập bản tiếng Anh và SEO', async () => {
  const doc = await project()
  await page.goto(`${CMS}/admin/collections/projects/${doc.id}?locale=en`)
  await page.locator('#field-title').fill(`Trial project ${stamp}`)
  await page.locator('#field-slug').fill(slug)
  const seo = page.locator('#field-seo__title')
  await seo.scrollIntoViewIfNeeded()
  await seo.fill(`SEO ${stamp}`)
  await publishDoc()
  const [vi, en] = [await project('vi'), await project('en')]
  expect(vi.title === title && en.title === `Trial project ${stamp}`, `vi=${vi.title} en=${en.title}`)
  expect(en.seo?.title === `SEO ${stamp}`, JSON.stringify(en.seo))
  return { vi: vi.title, en: en.title, seo: en.seo.title }
})

await step('Đăng website, dự án mới xuất hiện ở cả hai ngôn ngữ', async () => {
  const release = await publishSite()
  const vi = await (await fetch(`${SITE}/all-project/${slug}`)).text()
  const en = await (await fetch(`${SITE}/en/all-project/${slug}`)).text()
  expect(vi.includes(title) && en.includes(`SEO ${stamp}`), `vi ${vi.includes(title)} en ${en.includes(`SEO ${stamp}`)}`)
  return { release: release.id, seconds: release.durationMs / 1000 }
})

await step('Quay lại bản trước từ bảng đăng bài, dự án biến mất; rồi đăng lại', async () => {
  await page.goto(`${CMS}/admin`)
  await page.getByRole('button', { name: 'Quay lại bản này' }).first().click()
  await page.waitForTimeout(4000)
  const gone = (await fetch(`${SITE}/all-project/${slug}`)).status
  await publishSite()
  const back = (await fetch(`${SITE}/all-project/${slug}`)).status
  expect(gone === 404 && back === 200, `after rollback ${gone}, after republish ${back}`)
  return { afterRollback: gone, afterRepublish: back }
})

// ---- editor controls not covered by editor-ui.mjs
const pageSlug = `khoi-thu-${stamp}`
const section = (id, heading) => ({ type: 'Section', props: { id, background: '#f8f9e9', imageId: '', videoId: '', overlay: '', edge: '', maxWidth: '1264', design: {}, content: [{ type: 'Heading', props: { id: `${id}-h`, text: { vi: heading, en: heading }, level: '2', tone: 'pink', uppercase: false, design: {} } }] } })
const { doc: created } = await call('/api/pages', { method: 'POST', token, json: { title: `Trang thu khoi ${stamp}`, slug: pageSlug, layout: { root: { props: {} }, content: [section('Section-a', 'Khối A'), section('Section-b', 'Khối B')] } } })
const layout = async () => (await call(`/api/pages/${created.id}?draft=true&depth=0`, { token })).layout
const save = async () => {
  await page.getByRole('button', { name: 'Lưu nháp' }).click()
  await page.getByRole('alert').filter({ hasText: 'Đã lưu nháp' }).waitFor({ timeout: 30000 })
  await page.getByRole('alert').getByRole('button', { name: 'Đóng' }).click()
  return layout()
}
await page.goto(`${CMS}/editor/${created.id}`)
await page.getByRole('button', { name: 'Lưu nháp' }).waitFor({ timeout: 60000 })
await page.waitForTimeout(2500)
// Outline rows only: the block drawer has a hidden item with the same text.
const outlineSections = () => page.locator('[class*="Layer-name"]', { hasText: /^Section$/ })
// Clicking the active sidebar tab closes the sidebar, so open it only when the rows are hidden.
const openOutline = async () => {
  if (!(await outlineSections().first().isVisible())) await page.getByText('Outline', { exact: true }).first().click()
}
const field = (label, exact = true) => page.getByLabel(label, { exact }).filter({ visible: true }).first()
const selectSection = async (n) => {
  await openOutline()
  await outlineSections().nth(n).click()
  await page.waitForTimeout(800)
}

await step('Đổi màu nền, khoảng cách trong/ngoài, màu chữ, cỡ chữ của một khối', async () => {
  await selectSection(0)
  await field('Background color', false).fill('#123456')
  await field('Padding Desktop').fill('40 16')
  await field('Margin Desktop').fill('12 0')
  await field('Color Desktop').fill('#ffffff')
  await field('Font size Desktop').fill('40')
  await page.waitForTimeout(800)
  const s = (await save()).content[0].props
  expect(s.background === '#123456' && s.design?.d?.padding === '40 16' && s.design.d.margin === '12 0' && s.design.d.color === '#ffffff' && s.design.d.size === '40', JSON.stringify([s.background, s.design]))
  return { background: s.background, design: s.design }
})

await step('Ẩn một khối trên máy tính', async () => {
  await selectSection(1)
  await field('Visibility Desktop').selectOption('hide')
  await page.waitForTimeout(800)
  const s = (await save()).content[1].props
  expect(s.design?.d?.hidden === true, JSON.stringify(s.design))
  return s.design
})

await step('Lưu khối thành mẫu rồi chèn lại (lồng khối được sao chép, ID mới)', async () => {
  await selectSection(0)
  await page.getByRole('button', { name: 'Mẫu', exact: true }).click()
  page.removeAllListeners('dialog')
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? `Mau khoi ${stamp}` : undefined))
  await page.getByRole('button', { name: 'Lưu khối đang chọn' }).click()
  const row = page.locator('.dd-panel li', { hasText: `Mau khoi ${stamp}` })
  await row.getByRole('button', { name: 'Chèn' }).click()
  await page.waitForTimeout(1200)
  const l = await save()
  const ids = l.content.map((b) => b.props.id)
  const last = l.content.at(-1).props
  expect(l.content.length === 3 && new Set(ids).size === 3 && last.content[0].props.id !== 'Section-a-h', JSON.stringify(ids))
  return { sections: l.content.length, ids }
})

await step('Kéo đổi thứ tự hai khối trong Outline', async () => {
  const before = (await layout()).content.map((b) => b.props.id)
  await openOutline()
  const items = outlineSections()
  const from = await items.nth(1).boundingBox()
  const to = await items.nth(0).boundingBox()
  await page.mouse.move(from.x + 10, from.y + from.height / 2)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(from.x + 10, from.y + ((to.y - 8 - from.y) * i) / 10)
    await page.waitForTimeout(60)
  }
  await page.mouse.up()
  await page.waitForTimeout(1200)
  const after = (await save()).content.map((b) => b.props.id)
  expect(before.join() !== after.join(), `order unchanged ${after}`)
  return { before, after }
})

await step('Duyệt đăng, đăng web: màu áp dụng, khối ẩn không hiện', async () => {
  await page.getByRole('button', { name: 'Duyệt đăng' }).click()
  await page.getByRole('alert').first().waitFor({ timeout: 30000 })
  await publishSite()
  const view = await context.newPage()
  await view.goto(`${SITE}/${pageSlug}`)
  const state = await view.evaluate(() => [...document.querySelectorAll('h2')].map((h) => ({ text: h.textContent, visible: h.getClientRects().length > 0, color: getComputedStyle(h).color })))
  const bg = await view.evaluate(() => [...document.querySelectorAll('.dd-b')].some((e) => getComputedStyle(e).backgroundColor === 'rgb(18, 52, 86)'))
  await view.screenshot({ path: path.join(out, 'khoi-thu.png'), fullPage: true })
  await view.close()
  expect(bg, 'background colour not on the published page')
  expect(state.some((h) => h.text === 'Khối B' && !h.visible), JSON.stringify(state))
  return state
})

await step('Xoá dự án thử trong quản trị, đăng lại, trang biến mất', async () => {
  const doc = await project()
  await page.goto(`${CMS}/admin/collections/projects/${doc.id}`)
  await page.locator('.doc-controls__popup .popup-button').first().click()
  await page.locator('#action-delete:visible').click()
  await page.getByRole('button', { name: 'Confirm' }).filter({ visible: true }).click()
  await page.waitForTimeout(2500)
  expect(!(await project()), 'project still exists')
  await publishSite()
  const status = (await fetch(`${SITE}/all-project/${slug}`)).status
  expect(status === 404, `status ${status}`)
  return { status }
})

const video = page.video()
await context.close()
renameSync(await video.path(), path.join(out, 'admin-session.webm'))
await browser.close()
const passed = results.filter((r) => r.pass).length
console.log(`${passed}/${results.length} passed`)
process.exit(passed === results.length ? 0 : 1)
