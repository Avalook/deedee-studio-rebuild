// Hero video after the early-start script: plays by itself, and stays still for reduced motion.
//   SITE_URL=http://localhost:4500 node bench/video-check.mjs
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: 'chrome' })
const result = {}
for (const reducedMotion of ['no-preference', 'reduce']) {
  const page = await browser.newPage({ reducedMotion, viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(process.env.SITE_URL, { waitUntil: 'load' })
  await page.waitForTimeout(2500)
  const state = () => page.evaluate(() => {
    const v = document.querySelector('video[data-src]')
    return { src: Boolean(v.getAttribute('src')), paused: v.paused }
  })
  result[reducedMotion] = { ...(await state()), errors }
  await page.close()
}
console.log(JSON.stringify(result))
await browser.close()
