// Does every moving or clickable part of the public site still work? Exit code 1 if anything fails.
//   SITE_PASS=… node bench/effects.mjs        SITE=http://… to check another address
import { chromium } from 'playwright'

const SITE = process.env.SITE ?? 'http://localhost:8081'
const httpCredentials = process.env.SITE_PASS ? { username: process.env.SITE_USER ?? 'deedee', password: process.env.SITE_PASS } : undefined
const browser = await chromium.launch({ channel: 'chrome' })
const results = []
const jsErrors = []

async function on(path, name, run, { width = 1440, height = 900, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, httpCredentials, ...options })
  const page = await context.newPage()
  page.on('pageerror', (e) => jsErrors.push(`${path}: ${e.message}`))
  try {
    await page.goto(SITE + path, { waitUntil: 'load' })
    const detail = await run(page, context)
    results.push([detail !== false, name, detail === false ? '' : String(detail ?? '')])
  } catch (error) {
    results.push([false, name, error.message.split('\n')[0]])
  }
  await context.close()
}
const need = (ok, message) => { if (!ok) throw new Error(message) }
const style = (page, selector, property) => page.locator(selector).first().evaluate((el, p) => getComputedStyle(el)[p], property)
const left = (page) => page.locator('[data-marquee] > *').first().evaluate((el) => el.getBoundingClientRect().x)

/** Background or colour before and while the mouse is on it. */
const hover = (selector, property = 'backgroundColor', on = selector) => async (page) => {
  await page.locator(on).first().scrollIntoViewIfNeeded()
  const before = await style(page, selector, property)
  await page.locator(on).first().hover()
  await page.waitForTimeout(700)
  const after = await style(page, selector, property)
  need(before !== after, `không đổi: ${before}`)
  return `${before} → ${after}`
}

await Promise.all([
  on('/', 'Dải logo đối tác chạy', async (page) => {
    await page.locator('[data-marquee]').first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    const a = await left(page)
    await page.waitForTimeout(1000)
    const speed = a - (await left(page))
    need(speed > 25 && speed < 60, `${speed.toFixed(1)}px/giây`)
    return `${speed.toFixed(0)}px/giây`
  }),
  on('/', 'Giảm chuyển động: dải logo đứng yên', async (page) => {
    await page.locator('[data-marquee]').first().scrollIntoViewIfNeeded()
    const a = await left(page)
    await page.waitForTimeout(700)
    need(a === (await left(page)), 'vẫn chạy')
  }, { reducedMotion: 'reduce' }),
  on('/', 'Giải thưởng: hai dòng chạy ngược chiều', async (page) => {
    const rows = page.locator('.aw [data-marquee]:visible > *')
    await page.locator('.aw').scrollIntoViewIfNeeded()
    await page.mouse.move(2, 2)
    await page.waitForTimeout(1500)
    const at = () => rows.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x))
    const a = await at()
    await page.waitForTimeout(1000)
    const moved = (await at()).map((x, i) => Math.round(x - a[i]))
    need(moved.length === 2 && moved[0] > 25 && moved[1] < -25, moved.join(' '))
    const blank = await rows.evaluateAll((all) => all.flatMap((el) => [...el.querySelectorAll('img')]).filter((img) => !img.complete || !img.naturalWidth).length)
    need(!blank, `${blank} ảnh chưa tải`)
    return `${moved.join(' và ')} px/giây`
  }),
  on('/', 'Video đầu trang tự phát và lặp lại, không có nút dừng', async (page) => {
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && !v.paused && v.currentTime > 0 }, undefined, { timeout: 15000 })
    const back = await page.locator('video').first().evaluate(async (v) => { v.currentTime = v.duration - 0.5; await new Promise((ok) => setTimeout(ok, 2500)); return !v.paused && v.currentTime < 10 })
    need(back, 'không lặp lại')
    need(!(await page.locator('.masthead button').count()), 'có nút trên video')
  }),
  on('/', 'Rê chuột: nút', hover('.btn')),
  on('/', 'Rê chuột: tên bài viết', hover('.nw__name', 'color', '.nw__card')),
  on('/contact-us', 'Rê chuột: nút trang Liên hệ', hover('.ph__button')),
  on('/our-work', 'Tab dự án và nút Xem thêm', async (page) => {
    const count = () => page.locator('[data-item]:visible').count()
    const first = await count()
    await page.locator('[data-tab]').nth(2).click()
    need(/tab=3/.test(page.url()), 'địa chỉ không đổi')
    const before = await count()
    if (await page.locator('[data-more]').isVisible()) await page.locator('[data-more]').click()
    need((await count()) > before, 'không hiện thêm')
    await page.goBack()
    need((await count()) === first, 'nút Quay lại sai')
    return `${before} → ${await count()}`
  }),
  on('/all-project/chivalware', 'Ảnh dự án phóng to, phím mũi tên, Esc', async (page) => {
    await page.locator('a[data-lightbox]').first().click()
    const image = page.locator('.lb__image')
    const a = await image.getAttribute('src')
    need((await image.boundingBox()).width > 1000, 'ảnh không to ra')
    await page.keyboard.press('ArrowRight')
    need((await image.getAttribute('src')) !== a, 'không sang ảnh')
    await page.keyboard.press('Escape')
    need(!(await page.locator('dialog.lb').evaluate((d) => d.open)), 'không đóng')
  }),
  on('/news', 'Trang Tin tức: tab và số trang', async (page) => {
    const names = () => page.locator('[data-item]:visible h3').allInnerTexts()
    const a = await names()
    await page.locator('[data-pager] button', { hasText: /^2$/ }).click()
    const b = await names()
    need(a[0] !== b[0], 'trang 2 giống trang 1')
    await page.locator('[data-tab]').nth(1).click()
    need((await names())[0] !== b[0], 'tab không đổi bài')
    return `${a.length} bài mỗi trang`
  }),
  on('/post/chia-khoa-cho-mot-quy-trinh-hop-tac-quoc-te', 'Bài viết: nút liên hệ, chia sẻ, chép đường dẫn', async (page, context) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    need((await page.locator('.pa__cta a').getAttribute('href')).includes('contact'), 'nút liên hệ sai chỗ')
    const links = await page.locator('[data-share] a').evaluateAll((all) => all.map((a) => a.href))
    need(links.length === 3 && links.every((l) => l.includes(encodeURIComponent('/post/'))), links.join(' '))
    await page.locator('[data-share] button').click()
    need((await page.evaluate(() => navigator.clipboard.readText())).includes('/post/'), 'không chép')
    need((await page.locator('.pr li').count()) === 3, 'thiếu bài gần đây')
  }),
  on('/testimonials', 'Nút tròn nổi lên xuống', async (page) => {
    const y = () => page.locator('.fb').evaluate((el) => el.getBoundingClientRect().y)
    const seen = []
    for (let i = 0; i < 6; i++) { seen.push(await y()); await page.waitForTimeout(250) }
    need(Math.max(...seen) - Math.min(...seen) > 2, 'đứng yên')
  }),
  on('/', 'Điện thoại: menu mở, Esc đóng', async (page) => {
    await page.locator('[data-menu-button]').click()
    need(await page.locator('[data-nav] a').first().isVisible(), 'không mở')
    need((await page.locator('[data-menu-button]').getAttribute('aria-label')) === 'Đóng menu', 'nút không đổi tên')
    await page.locator('[data-menu-button]').click()
    need(!(await page.locator('[data-nav] a').first().isVisible()), 'nút X không đóng')
    await page.locator('[data-menu-button]').click()
    await page.keyboard.press('Escape')
    need((await page.locator('[data-menu-button]').getAttribute('aria-expanded')) === 'false', 'không đóng')
  }, { width: 390, height: 844 }),
  on('/our-work', 'Đổi ngôn ngữ: mở danh sách, sang đúng trang tiếng Anh', async (page) => {
    await page.locator('[data-lang-button]').click()
    const names = (await page.locator('[data-lang-menu] li').allInnerTexts()).join(' / ')
    need(names === 'Tiếng Việt / English', names)
    await page.locator('[data-lang-menu] a').click()
    await page.waitForURL(/\/en\/our-work/)
    return names
  }),
  on('/our-work', 'Địa chỉ báo cho Google và ảnh chia sẻ có đủ tên miền', async (page) => {
    const urls = await page.locator('link[rel=canonical], link[hreflang], meta[property="og:image"]').evaluateAll((all) => all.map((e) => e.getAttribute('href') ?? e.getAttribute('content')))
    need(urls.length >= 3 && urls.every((u) => /^https?:\/\/[^/]+\//.test(u)), urls.join(' '))
  }),
  on('/en/carrers', 'Trang tiếng Anh không lẫn tiêu đề tiếng Việt', async (page) => {
    const title = (await page.locator('h1').innerText()).replace(/\s+/g, ' ').trim()
    need(title === 'READY TO BE A PART OF DEEDEE TEAM?', title)
  }),
  on('/contact-short-form', 'Mẫu liên hệ trống không gửi được, báo lỗi từng ô', async (page) => {
    await page.locator('.cf__submit').click()
    const bad = await page.locator('[aria-invalid="true"]').count()
    need(bad > 0, 'không báo lỗi')
    return `${bad} ô báo lỗi`
  }),
])
await browser.close()

for (const [ok, name, detail] of results) console.log(ok ? 'ĐẠT ' : 'HỎNG', name, detail && `(${detail})`)
for (const line of jsErrors) console.log('LỖI JS', line)
const failed = results.filter(([ok]) => !ok).length + jsErrors.length
console.log(`${results.length - results.filter(([ok]) => !ok).length}/${results.length} đạt, ${jsErrors.length} lỗi JS`)
process.exit(failed ? 1 : 0)
