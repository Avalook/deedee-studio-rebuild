// Opens the links handed to the person trying the editors and screenshots them.
//   CMS_URL=… DD_VAR=… node bench/open-check.mjs <promo-engine.json> <outPrefix>
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { accounts, CMS } from '../scripts/lib/cms.mjs'

const { engine, urls } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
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
for (const key of ['editExample', 'editBlank']) {
  await page.goto(urls[key])
  await page.waitForSelector(engine === 'puck' ? 'iframe' : '.gjs-frame', { timeout: 30000 })
  await page.waitForTimeout(3500)
  await page.screenshot({ path: `${process.argv[3]}-${key}.png` })
}
console.log(JSON.stringify({ engine, errors }))
await browser.close()
