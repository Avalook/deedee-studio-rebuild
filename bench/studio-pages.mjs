// Does every ordinary page open in the studio with its real content, and does "save" keep all of it?
// Works on a copy of each page and removes the copy afterwards; the real pages are only read. Exit code 1 on failure.
//   CMS_URL=http://localhost:8082 DD_VAR=$PWD/deploy node bench/studio-pages.mjs [slug…]
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import { accounts, call, login } from '../scripts/lib/cms.mjs'

const { parse } = createRequire(new URL('../packages/ui/package.json', import.meta.url))('node-html-parser')

const CMS = process.env.CMS_URL
const token = await login('admin')
const only = process.argv.slice(2)
const { docs } = await call('/api/pages?draft=true&depth=0&locale=vi&limit=200', { token })
const pages = docs.filter((p) => !p.kind.endsWith('-template') && (!only.length || only.includes(p.slug ?? '')))
if (!pages.length) throw new Error(`Không có trang nào để kiểm${only.length ? `: ${only.join(', ')}` : ''}`)

/** What must survive: the header choice, each DeeDee block with its settings, and every word outside the blocks. */
const content = (html = '') => {
  const root = parse(html)
  return JSON.stringify({
    header: root.querySelector('[data-dd-header]')?.getAttribute('data-dd-header') ?? 'cream',
    blocks: root.querySelectorAll('[data-dd]').map((n) => [n.getAttribute('data-dd'), JSON.parse(n.getAttribute('data-dd-props') || '{}')]),
    words: root.textContent.replace(/\s+/g, ''),
    media: root.querySelectorAll('[data-media]').map((n) => n.getAttribute('data-media')),
  })
}

const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({ viewport: { width: 1500, height: 950 } })
const first = await context.newPage()
await first.goto(`${CMS}/admin/login`)
await first.fill('#field-email', accounts().admin.email)
await first.fill('#field-password', accounts().admin.password)
await first.click('button[type=submit]')
await first.waitForURL(/\/admin$/)

let failed = 0
async function check(page) {
  const name = `/${page.slug ?? ''}`
  const tab = await context.newPage()
  const errors = []
  tab.on('pageerror', (e) => errors.push(e.message))
  let copy
  try {
    if (page.engine !== 'grapes') throw new Error('chưa chuyển sang trình kéo thả')
    copy = (await call(`/api/pages/${page.id}/editor-duplicate`, { method: 'POST', token, json: {} })).id
    await tab.goto(`${CMS}/admin/studio/${copy}`)
    const save = tab.getByRole('button', { name: 'Lưu nháp' }).and(tab.locator(':enabled'))
    await save.waitFor({ timeout: 40000 })
    await tab.waitForTimeout(800)
    const canvas = tab.frameLocator('.gjs-frame')
    const drawn = await canvas.locator('body').evaluate((body) => ({
      blocks: body.querySelectorAll('[data-dd]').length,
      empty: [...body.querySelectorAll('[data-dd]')].filter((el) => !el.innerHTML.trim() || /chưa có nội dung/.test(el.textContent)).map((el) => el.dataset.dd),
      header: body.querySelector('[data-dd-chrome] .hdr')?.className ?? '',
    }))
    await save.click()
    await tab.getByRole('status').filter({ hasText: /Đã lưu/ }).waitFor({ timeout: 30000 })
    const saved = await call(`/api/pages/${copy}?draft=true&depth=0`, { token })
    const before = content(page.design?.vi?.html)
    const after = content(saved.design?.vi?.html)
    if (drawn.empty.length) throw new Error(`khối trống: ${drawn.empty}`)
    if (before !== after) throw new Error(`lưu xong khác trước:\n  ${before.slice(0, 400)}\n  ${after.slice(0, 400)}`)
    if (errors.length) throw new Error(`lỗi JS: ${errors[0]}`)
    console.log('ĐẠT ', name, `${drawn.blocks} khối`, drawn.header)
  } catch (error) {
    failed++
    console.log('LỖI ', name, error.message.slice(0, 1200))
  } finally {
    await tab.close()
    if (copy) await call(`/api/pages/${copy}`, { method: 'DELETE', token })
  }
}
const queue = [...pages]
await Promise.all([0, 1, 2].map(async () => { while (queue.length) await check(queue.shift()) }))
await browser.close()
console.log(`${pages.length - failed}/${pages.length} trang mở và lưu đúng`)
process.exit(failed ? 1 : 0)
