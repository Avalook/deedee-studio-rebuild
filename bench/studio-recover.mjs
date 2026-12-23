// Closing the browser without saving must not cost the work, and the dashboard may offer only releases it can bring back.
// Works on a copy of the short contact page and removes it. Exit code 1 on failure.
//   CMS_URL=http://localhost:8082 DD_VAR=$PWD/deploy node bench/studio-recover.mjs
import { chromium } from 'playwright'
import { accounts, call, login } from '../scripts/lib/cms.mjs'

const CMS = process.env.CMS_URL
const token = await login('admin')
const { id } = await call('/api/pages/page-contact-short-form/editor-duplicate', { method: 'POST', token, json: {} })
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({ viewport: { width: 1600, height: 950 } })
const WORDS = 'Câu này chưa kịp lưu'
let failed = 0
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ĐẠT ' : 'LỖI '} ${name} ${detail}`) }
const open = async () => {
  const page = await context.newPage()
  page.on('dialog', (d) => d.accept())
  await page.goto(`${CMS}/admin/studio/${id}`)
  await page.getByRole('button', { name: 'Lưu nháp' }).and(page.locator(':enabled')).waitFor()
  await page.waitForTimeout(1500)
  return page
}
try {
  let page = await context.newPage()
  await page.goto(`${CMS}/admin/login`)
  await page.fill('#field-email', accounts().admin.email)
  await page.fill('#field-password', accounts().admin.password)
  await page.click('button[type=submit]')
  await page.waitForURL(/\/admin$/)

  page = await open()
  check('Chưa sửa gì thì không mời lấy lại', !(await page.getByRole('button', { name: /Lấy lại/ }).count()))
  await page.frameLocator('.gjs-frame').locator('[data-dd="ContactForm"]').click({ position: { x: 60, y: 60 } })
  const field = page.getByLabel('Câu hỏi 1', { exact: true })
  await field.fill(WORDS)
  await field.press('Tab')
  await page.waitForTimeout(5000)
  await page.close({ runBeforeUnload: false })

  page = await open()
  const canvas = page.frameLocator('.gjs-frame').locator('body')
  check('Mở lại: máy chủ chưa có câu đó', !(await canvas.innerText()).includes(WORDS))
  await page.getByRole('button', { name: /Lấy lại bản chưa lưu/ }).click()
  await page.waitForTimeout(1000)
  check('Lấy lại được câu chưa lưu', (await canvas.innerText()).includes(WORDS))
  await page.getByRole('button', { name: 'Lưu nháp' }).click()
  await page.getByRole('status').filter({ hasText: /Đã lưu/ }).waitFor()
  await page.close()
  page = await open()
  check('Lưu xong thì không mời lấy lại nữa', !(await page.getByRole('button', { name: /Lấy lại/ }).count()) && (await page.frameLocator('.gjs-frame').locator('body').innerText()).includes(WORDS))

  await page.goto(`${CMS}/admin`)
  await page.getByText('Đang hiển thị trên web').first().waitFor()
  const { releases } = await call('/api/releases/status', { token })
  const kept = releases.filter((r) => r.action === 'publish' && r.status === 'superseded' && r.kept).length
  const shown = await page.getByRole('button', { name: 'Quay lại bản này' }).count()
  check('Chỉ mời quay lại các bản còn giữ', shown === kept, `${shown} nút, ${releases.filter((r) => r.status === 'superseded').length} bản cũ trong danh sách`)
} catch (error) {
  check('Chạy hết các bước', false, error.message.slice(0, 500))
} finally {
  await browser.close()
  await call(`/api/pages/${id}`, { method: 'DELETE', token })
}
process.exit(failed ? 1 : 0)
