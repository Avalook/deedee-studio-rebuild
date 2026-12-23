// Side-by-side evidence: live site vs POC at fixed widths, per browser engine.
// usage: node bench/shots.mjs <config.json> <outDir>
// config: { "targets": {"prod": "...", "poc": "..."}, "pages": {"home": "/"}, "widths": [320,390,768,1440,1920], "engines": ["chromium","firefox","webkit"] }
import fs from 'node:fs'
import path from 'node:path'
import * as playwright from 'playwright'

const [configPath, outDir] = process.argv.slice(2)
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))
fs.mkdirSync(outDir, { recursive: true })
const report = []

for (const engine of config.engines ?? ['chromium']) {
  const browser = await playwright[engine].launch(engine === 'chromium' ? { channel: 'chrome' } : {})
  for (const width of config.widths) {
    for (const [target, base] of Object.entries(config.targets)) {
      for (const [name, route] of Object.entries(config.pages)) {
        const context = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 }, reducedMotion: 'reduce' })
        const page = await context.newPage()
        const errors = []
        page.on('pageerror', (e) => errors.push(e.message))
        page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
        const row = { engine, width, target, page: name }
        try {
          await page.goto(base + route, { waitUntil: 'load', timeout: 90000 })
          // Walk the page so lazy images and scroll reveals are all rendered.
          const height = await page.evaluate(() => document.documentElement.scrollHeight)
          for (let y = 0; y < height; y += 600) {
            await page.evaluate((top) => window.scrollTo(0, top), y)
            await page.waitForTimeout(120)
          }
          await page.evaluate(() => window.scrollTo(0, 0))
          await page.waitForTimeout(1500)
          Object.assign(row, await page.evaluate(() => ({
            pageHeight: document.documentElement.scrollHeight,
            horizontalOverflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            brokenImages: [...document.images].filter((i) => i.complete && !i.naturalWidth && i.currentSrc).map((i) => i.currentSrc),
          })))
          row.file = `${engine}-${width}-${name}-${target}.jpg`
          await page.screenshot({ path: path.join(outDir, row.file), fullPage: true, type: 'jpeg', quality: 60, timeout: 60000 })
        } catch (e) {
          row.error = e.message.split('\n')[0]
        }
        row.consoleErrors = errors.slice(0, 5)
        report.push(row)
        await context.close()
        fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1))
        console.log(engine, width, target, name, row.error ?? `h=${row.pageHeight} overflow=${row.horizontalOverflowPx} broken=${row.brokenImages.length}`)
      }
    }
  }
  await browser.close()
}
