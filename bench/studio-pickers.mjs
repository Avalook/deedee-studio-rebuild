// The two things a first-time user got stuck on: choosing projects by ticking, and starting English too early.
//   CMS_URL=http://localhost:3700 DD_VAR=$PWD/var-qa node bench/studio-pickers.mjs <outDir>
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { accounts, call, CMS, login } from '../scripts/lib/cms.mjs'

const out = process.argv[2]
mkdirSync(out, { recursive: true })
const token = await login('admin')
const { id } = await call('/api/pages/editor-new', { method: 'POST', token, json: { title: 'Thử chọn dự án', slug: `thu-chon-${Date.now().toString(36)}`, engine: 'grapes' } })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
const account = accounts().admin
await page.goto(`${CMS}/admin/login`)
await page.fill('#field-email', account.email)
await page.fill('#field-password', account.password)
await page.click('button[type=submit]')
await page.waitForURL(/\/admin$/)
await page.goto(`${CMS}/admin/studio/${id}`)
await page.getByRole('button', { name: 'Lưu nháp' }).and(page.locator(':enabled')).waitFor({ timeout: 30000 })
await page.waitForTimeout(1500)

const from = await page.locator('.gjs-block').filter({ has: page.getByText('Lưới dự án', { exact: true }) }).boundingBox()
const to = await page.locator('.gjs-frame').boundingBox()
await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
await page.mouse.down()
await page.mouse.move(from.x - 80, from.y + 20, { steps: 10 })
await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 25 })
await page.mouse.move(to.x + to.width / 2 + 3, to.y + 123, { steps: 3 })
await page.waitForTimeout(300)
await page.mouse.up()
await page.waitForTimeout(1500)
const frame = page.frameLocator('.gjs-frame')
await frame.locator('[data-dd="ProjectGrid"]').click({ position: { x: 20, y: 20 } })
await page.waitForTimeout(800)
await page.locator('.gjs-pn-btn.fa-cog').click()
const source = page.locator('.gjs-trt-trait', { hasText: 'Chọn dự án theo' }).locator('select')
const sourceBefore = await source.inputValue()
const boxes = page.locator('.dd-refs input[type=checkbox]')
const size = await boxes.first().boundingBox()
const appearance = await boxes.first().evaluate((e) => getComputedStyle(e).appearance)
await boxes.nth(3).check()
await boxes.nth(5).check()
await page.waitForTimeout(1500)
const sourceAfter = await source.inputValue()
await page.screenshot({ path: path.join(out, 'studio-pickers.png') })

// English before Vietnamese is saved: refused, and the work stays on screen.
await page.getByRole('button', { name: 'Tách bố cục EN' }).click()
await page.waitForTimeout(800)
const note = await page.locator('.dd-studio__note').innerText({ timeout: 5000 }).catch(() => '')
const stillThere = await frame.locator('[data-dd="ProjectGrid"]').count()
await page.getByRole('button', { name: 'Lưu nháp' }).click()
await page.getByRole('status').filter({ hasText: /Đã lưu/ }).waitFor({ timeout: 30000 })
const html = (await call(`/api/pages/${id}?draft=true&depth=0`, { token })).design.vi.html

const result = {
  sourceBefore,
  sourceAfter,
  checkbox: { width: size?.width, height: size?.height, appearance },
  savedChoice: /&quot;source&quot;:&quot;ids&quot;/.test(html) && (html.match(/&quot;ref&quot;/g)?.length ?? 0),
  englishBlocked: /"Lưu nháp" trước/.test(note) && stillThere === 1,
  note,
  stillThere,
  errors,
}
writeFileSync(path.join(out, 'studio-pickers.json'), JSON.stringify(result, null, 1))
console.log(JSON.stringify(result))
await call(`/api/pages/${id}`, { method: 'DELETE', token })
await browser.close()
