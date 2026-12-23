// Real mouse-and-keyboard trial of the visual editor, recorded to video. Each step is verified against
// the saved layout, not against what the screen seems to show.
// usage: node bench/editor-ui.mjs <outDir>
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { accounts, call, CMS, login } from '../scripts/lib/cms.mjs'

// The browser and the API checks must talk to the same instance: CMS_URL names it, SITE_URL its website.
const SITE = process.env.SITE_URL
if (!process.env.CMS_URL || !SITE) throw new Error('Đặt CMS_URL, SITE_URL và DD_VAR của môi trường muốn kiểm')

const out = process.argv[2]
mkdirSync(out, { recursive: true })
const token = await login('admin')
const results = []
const stamp = Date.now().toString(36)
const slug = `landing-thu-${stamp}`
let pageId

const tree = (items = []) =>
  items.map((b) => {
    const slot = Object.values(b.props).find((v) => Array.isArray(v) && v[0]?.type)
    return b.type + (slot ? `[${tree(slot)}]` : '')
  }).join(',')
const find = (items, type) => {
  for (const b of items ?? []) {
    if (b.type === type) return b
    for (const v of Object.values(b.props)) if (Array.isArray(v) && v[0]?.type) { const hit = find(v, type); if (hit) return hit }
  }
}

const browser = await chromium.launch({ channel: 'chrome' })
const videoDir = path.join(out, 'video')
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, recordVideo: { dir: videoDir, size: { width: 1600, height: 1000 } } })
let page = await context.newPage()
const frame = () => page.frameLocator('iframe').first()

async function step(name, fn) {
  try {
    const evidence = await fn()
    results.push({ name, pass: true, evidence })
  } catch (e) {
    results.push({ name, pass: false, evidence: e.message.split('\n').slice(0, 6).join(' ').slice(0, 600) })
    await page.screenshot({ path: path.join(out, `fail-${results.length}.png`) }).catch(() => {})
  }
  const r = results.at(-1)
  console.log(r.pass ? 'PASS' : 'FAIL', name, JSON.stringify(r.evidence ?? '').slice(0, 260))
  writeFileSync(path.join(out, 'editor-ui.json'), JSON.stringify(results, null, 1))
  // One failed step must not leave the block drawer hidden for the next ones.
  // Clicking the active "Blocks" tab would close the sidebar, so only click when the drawer is hidden.
  if (pageId && !(await page.getByTestId('drawer-item:Section').first().isVisible().catch(() => false)))
    await page.getByText('Blocks', { exact: true }).first().click({ timeout: 3000 }).catch(() => {})
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }

async function saved() {
  const button = page.getByRole('button', { name: 'Lưu nháp' })
  await button.click()
  await page.getByRole('alert').filter({ hasText: 'Đã lưu nháp' }).waitFor({ timeout: 30000 })
  await page.getByRole('alert').getByRole('button', { name: 'Đóng' }).click()
  return (await call(`/api/pages/${pageId}?draft=true&depth=0`, { token })).layout
}

async function dragTo(source, target, at = { x: 0.5, y: 0.5 }) {
  await source.scrollIntoViewIfNeeded()
  const from = await source.boundingBox()
  await target.scrollIntoViewIfNeeded().catch(() => {})
  const to = await target.boundingBox()
  expect(from && to, 'element not visible')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 60, from.y + 10, { steps: 8 })
  const x = to.x + to.width * at.x
  const y = to.y + Math.min(to.height * at.y, 1000 - to.y - 12)
  await page.mouse.move(x, y, { steps: 30 })
  await page.mouse.move(x + 3, y + 3, { steps: 4 })
  await page.waitForTimeout(500)
  await page.mouse.up()
  await page.waitForTimeout(900)
}
const drawer = (name) => page.getByTestId(`drawer-item:${name}`).first()
const openOutline = () => page.getByText('Outline', { exact: true }).first().click()
const openBlocks = () => page.getByText('Blocks', { exact: true }).first().click()
const expandOutline = async () => {
  for (let i = 0; i < 4; i++) {
    const closed = page.getByRole('button', { name: 'Expand', exact: true })
    if (!(await closed.count())) break
    await closed.first().click().catch(() => {})
  }
}
const idOf = async (type) => find((await call(`/api/pages/${pageId}?draft=true&depth=0`, { token })).layout.content, type).props.id.replace(/[^a-zA-Z0-9_-]/g, '')
// Puck lays its own overlay over blocks, so click by coordinates like a person does.
const clickBlock = async (type) => {
  const block = frame().locator('.dd-grid__content .dd-x-' + (await idOf(type)))
  await block.scrollIntoViewIfNeeded()
  const box = await block.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + Math.min(box.height / 2, 30))
  await page.waitForTimeout(800)
}

await page.goto(`${CMS}/admin/login`)
await page.fill('#field-email', accounts().admin.email)
await page.fill('#field-password', accounts().admin.password)
await page.click('button[type=submit]')
await page.waitForURL(/\/admin$/)
await page.goto(`${CMS}/editor/page-contact-us`)
await page.getByRole('button', { name: 'Trang mới' }).waitFor({ timeout: 60000 })
await page.waitForTimeout(2500)

await step('Tạo trang trắng từ nút "Trang mới"', async () => {
  page.on('dialog', (d) => d.accept(d.message().startsWith('Tiêu đề') ? 'Landing thử nghiệm' : d.message().startsWith('Đường dẫn') ? slug : undefined))
  await page.getByRole('button', { name: 'Trang mới' }).click()
  await page.waitForURL((u) => !u.pathname.endsWith('page-contact-us'), { timeout: 30000 })
  pageId = page.url().split('/').pop()
  await drawer('Section').waitFor({ timeout: 60000 })
  await page.waitForTimeout(2500)
  return { pageId, slug }
})

await step('Kéo "Section" vào trang trắng', async () => {
  await dragTo(drawer('Section'), page.locator('iframe').first(), { x: 0.5, y: 0.2 })
  const layout = await saved()
  expect(find(layout.content, 'Section'), `layout: ${tree(layout.content)}`)
  return tree(layout.content)
})

await step('Kéo "Columns / Grid" vào trong Section (khối lồng nhau)', async () => {
  await dragTo(drawer('Grid'), frame().locator('.dd-section__content').first())
  const layout = await saved()
  expect(find(find(layout.content, 'Section')?.props.content, 'Grid'), `layout: ${tree(layout.content)}`)
  return tree(layout.content)
})

await step('Kéo chữ, ảnh, nút, video vào các cột', async () => {
  for (const name of ['Heading', 'Image', 'Button', 'Video']) {
    await dragTo(drawer(name), frame().locator('.dd-grid__content').first(), { x: 0.75, y: 0.8 })
  }
  const layout = await saved()
  const inside = find(layout.content, 'Grid')?.props.content.map((b) => b.type) ?? []
  expect(['Heading', 'Image', 'Button', 'Video'].every((t) => inside.includes(t)), `grid has: ${inside} | ${tree(layout.content)}`)
  return tree(layout.content)
})

await step('Đổi số cột từ 2 sang 3 ở bảng thuộc tính', async () => {
  await openOutline()
  await expandOutline()
  await page.getByRole('button', { name: 'Columns / Grid', exact: true }).first().click()
  await page.getByLabel('Columns (desktop)').filter({ visible: true }).first().selectOption({ label: '3' })
  const layout = await saved()
  await openBlocks()
  expect(String(find(layout.content, 'Grid')?.props.colsD) === '3', `colsD=${find(layout.content, 'Grid')?.props.colsD}`)
  return { colsD: 3 }
})

await step('Kéo "Canvas" và đặt chữ chồng lên ảnh', async () => {
  await dragTo(drawer('Canvas'), page.locator('iframe').first(), { x: 0.5, y: 0.85 })
  const canvas = frame().locator('[class*="dd-canvasbox"]').first()
  await dragTo(drawer('Image'), canvas, { x: 0.3, y: 0.4 })
  await dragTo(drawer('Heading'), canvas, { x: 0.35, y: 0.45 })
  const layout = await saved()
  const inside = find(layout.content, 'Canvas')?.props.content?.map((b) => b.type) ?? []
  expect(inside.includes('Image') && inside.includes('Heading'), `canvas has: ${inside} | ${tree(layout.content)}`)
  return tree(layout.content)
})

await step('Kéo chuột di chuyển và đổi kích thước một lớp trên Canvas', async () => {
  // Both handles are taken from the Image layer inside the Canvas.
  const layerOf = (layout) => find(find(layout.content, 'Canvas')?.props.content, 'Image')?.props.layer
  const before = JSON.stringify(layerOf(await saved()))
  const canvas = frame().locator('[class*="dd-canvasbox"]').first()
  await canvas.scrollIntoViewIfNeeded()
  const move = frame().locator('.dd-canvas > .dd-image [data-dd-handle="move"]')
  const resize = frame().locator('.dd-canvas > .dd-heading [data-dd-handle="size"]')
  const imageBox = () => frame().locator('.dd-canvas > .dd-image').evaluate((e) => ({ x: e.offsetLeft, y: e.offsetTop }))
  const headingBox = () => frame().locator('.dd-canvas > .dd-heading').evaluate((e) => ({ w: e.offsetWidth, h: e.offsetHeight }))
  const start = { image: await imageBox(), heading: await headingBox() }
  // The toolbar of the selected block floats over its neighbours, so deselect first (click the page header).
  const frameBox = await page.locator('iframe').first().boundingBox()
  await page.mouse.click(frameBox.x + frameBox.width / 2 - 250, frameBox.y + 6)
  await page.waitForTimeout(700)
  for (const [handle, dx, dy] of [[move, 90, 60], [resize, 70, 40]]) {
    const box = await handle.boundingBox({ timeout: 5000 })
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    // Move at a human pace: a burst of synthetic moves inside the iframe is dropped before mouseup.
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(box.x + (dx * i) / 10, box.y + (dy * i) / 10)
      await page.waitForTimeout(60)
    }
    await page.mouse.up()
    await page.waitForTimeout(700)
  }
  const after = JSON.stringify(layerOf(await saved()))
  const layers = find((await saved()).content, 'Canvas').props.content
  const image = find(layers, 'Image').props.layer?.d ?? {}
  const heading = find(layers, 'Heading').props.layer?.d ?? {}
  const end = { image: await imageBox(), heading: await headingBox() }
  const moved = Math.abs(end.image.x - start.image.x) + Math.abs(end.image.y - start.image.y)
  const resized = Math.abs(end.heading.w - start.heading.w) + Math.abs(end.heading.h - start.heading.h)
  expect(moved >= 40 && resized >= 30 && image.x && heading.w && heading.h, `moved ${moved}px resized ${resized}px image ${JSON.stringify(image)} heading ${JSON.stringify(heading)}`)
  return { movedPx: moved, resizedPx: resized, image, heading }
})

await step('Hoàn tác và Làm lại', async () => {
  const count = () => frame().locator('.dd-b').count()
  const start = await count()
  await dragTo(drawer('Spacer'), page.locator('iframe').first(), { x: 0.5, y: 0.95 })
  const added = await count()
  await page.getByRole('button', { name: /undo/i }).click()
  await page.waitForTimeout(600)
  const undone = await count()
  await page.getByRole('button', { name: /redo/i }).click()
  await page.waitForTimeout(600)
  const redone = await count()
  expect(added > start && undone < added && redone === added, `${start}/${added}/${undone}/${redone}`)
  return { start, added, undone, redone }
})

await step('Gõ chữ tiếng Việt và chọn ảnh từ thư viện', async () => {
  await clickBlock('Heading')
  await page.locator('input:visible, textarea:visible').and(page.locator(':not([type=radio]):not([type=hidden])')).first().fill('Ưu đãi mùa hè của DeeDee')
  await page.waitForTimeout(700)
  await clickBlock('Image')
  await page.locator('button:visible', { hasText: 'Chọn ảnh' }).first().click()
  await page.waitForTimeout(1500)
  await page.locator('input[type="search"]:visible, input[placeholder*="Search" i]:visible').last().fill('chivalware')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(out, 'image-picker.png') })
  const rows = page.locator('table:visible tbody tr')
  const count = await rows.count()
  await rows.first().click()
  await page.waitForTimeout(1200)
  const layout = await saved()
  const grid = find(layout.content, 'Grid').props.content
  const heading = grid.find((b) => b.type === 'Heading')
  const image = grid.find((b) => b.type === 'Image')
  expect(JSON.stringify(heading.props).includes('Ưu đãi mùa hè'), `heading ${JSON.stringify(heading.props).slice(0, 160)}`)
  expect(image.props.imageId, `image ${JSON.stringify(image.props).slice(0, 160)}`)
  return { searchResults: count, imageId: image.props.imageId }
})

await step('Chỉnh riêng cho điện thoại: ẩn nút trên mobile, desktop vẫn hiện', async () => {
  await page.getByRole('button', { name: 'Switch to Điện thoại viewport' }).click()
  await page.waitForTimeout(1200)
  const width = await page.locator('iframe').first().evaluate((f) => f.clientWidth)
  await clickBlock('Button')
  await page.locator('button:visible', { hasText: /^Mobile/ }).first().click()
  await page.getByLabel('Visibility Mobile').filter({ visible: true }).first().selectOption('hide')
  await page.waitForTimeout(700)
  const layout = await saved()
  await page.screenshot({ path: path.join(out, 'editor-mobile.png') })
  await page.getByRole('button', { name: 'Switch to Máy tính viewport' }).click()
  await page.waitForTimeout(800)
  const design = find(layout.content, 'Grid').props.content.find((b) => b.type === 'Button').props.design
  expect(width <= 420 && design?.m && JSON.stringify(design.m) !== '{}', `width ${width} design ${JSON.stringify(design)}`)
  return { mobileCanvasWidth: width, design }
})

await step('Nhân đôi, xoá một section', async () => {
  await openOutline()
  const n = async () => (await saved()).content.length
  const start = await n()
  await page.getByRole('button', { name: 'Section', exact: true }).first().click()
  await frame().getByRole('button', { name: 'Duplicate' }).first().click()
  await page.waitForTimeout(700)
  const dup = await n()
  await page.getByRole('button', { name: 'Section', exact: true }).last().click()
  await frame().getByRole('button', { name: 'Delete' }).first().click()
  await page.waitForTimeout(700)
  const del = await n()
  await openBlocks()
  expect(dup === start + 1 && del === start, `${start}/${dup}/${del}`)
  return { start, afterDuplicate: dup, afterDelete: del }
})

let beforeClose
await step('Đóng trình duyệt chỉnh sửa rồi mở lại, bố cục còn nguyên', async () => {
  beforeClose = tree((await saved()).content)
  await page.screenshot({ path: path.join(out, 'editor-desktop.png') })
  await page.close()
  page = await context.newPage()
  page.on('dialog', (d) => d.accept('Mẫu thử'))
  await page.goto(`${CMS}/editor/${pageId}`)
  await page.getByRole('button', { name: 'Lưu nháp' }).waitFor({ timeout: 60000 })
  await frame().locator('.dd-b').first().waitFor()
  const again = tree((await call(`/api/pages/${pageId}?draft=true&depth=0`, { token })).layout.content)
  expect(again === beforeClose, `${again} != ${beforeClose}`)
  return again
})

await step('Lưu cả trang thành mẫu dùng lại', async () => {
  await page.getByRole('button', { name: 'Mẫu', exact: true }).click()
  await page.getByRole('button', { name: 'Lưu cả trang làm mẫu' }).click()
  await page.getByRole('alert').filter({ hasText: 'Đã lưu mẫu' }).waitFor({ timeout: 15000 })
  return (await call('/api/templates?limit=1', { token })).totalDocs
})

await step('Khôi phục phiên bản cũ từ nút "Phiên bản"', async () => {
  const before = tree((await call(`/api/pages/${pageId}?draft=true&depth=0`, { token })).layout.content)
  await page.goto(`${CMS}/editor/${pageId}`)
  await page.getByRole('button', { name: 'Phiên bản' }).click()
  const rows = page.locator('.dd-panel li')
  await rows.first().waitFor()
  const total = await rows.count()
  await rows.last().getByRole('button', { name: 'Khôi phục' }).click()
  await page.waitForTimeout(2500)
  const after = tree((await call(`/api/pages/${pageId}?draft=true&depth=0`, { token })).layout.content)
  expect(before !== after, 'layout did not change')
  // Put the finished layout back so it can be published below.
  await page.getByRole('button', { name: 'Phiên bản' }).click()
  await rows.nth(1).getByRole('button', { name: 'Khôi phục' }).click()
  await page.waitForTimeout(2500)
  const back = tree((await call(`/api/pages/${pageId}?draft=true&depth=0`, { token })).layout.content)
  return { versions: total, restoredOldest: after, restoredPrevious: back }
})

await step('Duyệt đăng rồi Đăng website, trang mới xuất hiện trên web', async () => {
  await page.getByRole('button', { name: 'Duyệt đăng' }).click()
  await page.getByRole('alert').filter({ hasText: 'duyệt đăng' }).waitFor({ timeout: 15000 })
  await page.goto(`${CMS}/admin`)
  await page.getByRole('button', { name: /Đăng website/ }).first().click()
  let res
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(1000)
    res = await fetch(`${SITE}/${slug}`)
    if (res.status === 200) break
  }
  expect(res.status === 200, `public ${res.status}`)
  await page.screenshot({ path: path.join(out, 'publish-panel.png') })
  for (const width of [1440, 390]) {
    const viewer = await browser.newPage({ viewport: { width, height: 900 } })
    await viewer.goto(`${SITE}/${slug}`)
    await viewer.screenshot({ path: path.join(out, `landing-${width}.png`), fullPage: true })
    await viewer.close()
  }
  return { url: `/${slug}` }
})

const video = page.video()
await context.close()
if (video) renameSync(await video.path(), path.join(out, 'editor-session.webm'))
await browser.close()
console.log(`${results.filter((r) => r.pass).length}/${results.length} passed`)
