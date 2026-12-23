// The finished sample page for people to look at (one layout, English words attached) and an empty one to build,
// then a responsive check of the published sample in Chromium and in WebKit (Safari's engine).
//   scripts/dev.sh start studio && CMS_URL=http://localhost:3900 DD_VAR=$PWD/var-studio SITE_URL=http://localhost:4900 node bench/sample-m12.mjs <outDir>
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium, webkit } from 'playwright'
import { call, login } from '../scripts/lib/cms.mjs'

const SITE = process.env.SITE_URL
const out = process.argv[2]
mkdirSync(out, { recursive: true })
const token = await login('admin')

const HERO = 'm-posts-e730862c70f96110b859a8'
const CARDS = ['m-projects-25e9cc6c305689ca92fc66', 'm-projects-3588492bece3b28dd6513a', 'm-projects-8aafd558e35f49082c87c7']
const PROJECTS = ['project-jellys-bean', 'project-sunny-side-down']

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const block = (type, props = {}) => `<div data-dd="${type}" data-dd-props="${esc(JSON.stringify(props))}"></div>`
const words = (tag, vi, en, attrs = '') => `<${tag} data-en="${esc(en)}" ${attrs}>${vi}</${tag}>`
const L = (vi, en) => ({ vi, en })

const offers = [
  [L('TVC 15 giây', '15-second TVC'), L('Kịch bản, thiết kế và diễn hoạt trọn gói.', 'Script, design and animation in one package.')],
  [L('MV ca nhạc', 'Music video'), L('Phong cách 2D riêng cho từng nghệ sĩ.', 'A 2D style made for each artist.')],
  [L('Video giáo dục', 'Educational video'), L('Giải thích điều khó bằng hình dễ hiểu.', 'Hard ideas, clear pictures.')],
]
const html = [
  `<section class="p-hero" data-media="${HERO}">${words('h1', 'Ưu đãi Tết 2027', 'Lunar New Year 2027 offer', 'class="dd-title dd-title--pink dd-title--upper" id="p-title"')}${words('p', 'Giảm 15% cho dự án hoạt hình đặt trước ngày 15/01/2027.', '15% off animation projects booked before 15 January 2027.')}${words('a', 'Nhận báo giá', 'Get a quote', 'class="dd-btn dd-btn--solid" href="/contact-us"')}</section>`,
  `<div class="dd-cols dd-cols--3">${offers.map(([h, p], i) => `<div><img data-media="${CARDS[i]}" src="/media/x" class="p-card"/>${words('h3', h.vi, h.en, 'class="dd-title dd-title--purple dd-title--upper"')}${words('p', p.vi, p.en)}</div>`).join('')}</div>`,
  block('ProjectGrid', { titleBig: L('Dự án', 'Featured'), titleSmall: L('tiêu biểu', 'projects'), source: 'ids', projects: PROJECTS.map((ref) => ({ ref })), limit: '2', moreLabel: L('Xem thêm', 'See more'), moreHref: '/our-work' }),
  `<section class="p-video">${block('Video', { videoId: 'm-hero-video', mode: 'controls' })}</section>`,
  block('Testimonials', { titleTop: L('Khách hàng nói gì', 'What clients say'), titleBig: L(' ', ' '), quotes: [{ ref: 'testimonial-1' }, { ref: 'testimonial-2' }] }),
  block('ContactForm'),
].join('')
const css = [
  '.p-hero{padding:80px 24px;}',
  '.p-hero::after{content:"";position:absolute;inset:0;background:rgba(248,249,233,.82);z-index:-1;}',
  '.p-card{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:12px;}',
  '.p-video{padding:80px 24px;max-width:1264px;margin:0 auto;}',
  '@media (max-width: 767.98px){#p-title{font-size:32px;}}',
].join('')

async function create(title, slug, design) {
  const { docs } = await call(`/api/pages?draft=true&depth=0&locale=vi&where[slug][equals]=${slug}`, { token })
  for (const doc of docs) await call(`/api/pages/${doc.id}`, { method: 'DELETE', token })
  const { id } = await call('/api/pages/editor-new', { method: 'POST', token, json: { title, slug, engine: 'grapes' } })
  const current = await call(`/api/pages/${id}?draft=true&depth=0`, { token })
  await call(`/api/pages/${id}/design-save`, { method: 'POST', token, json: { locale: 'vi', ...design, baseUpdatedAt: current.updatedAt, approve: true } })
  return id
}
const example = await create('Khuyến mãi Tết — mẫu', 'khuyen-mai-mau', { project: { pages: [{ component: html, styles: css }] }, html, css })
// Approved while empty, so publishing works before anyone has touched it.
const blank = await create('Khuyến mãi Tết — để tự dựng', 'khuyen-mai-tu-dung', { project: { pages: [{}] }, html: '', css: '' })

const { releaseId } = await call('/api/releases/publish', { method: 'POST', token, json: {} })
for (;;) {
  const release = (await call('/api/releases/status', { token })).releases.find((r) => r.id === releaseId)
  if (release.status === 'live') break
  if (release.status === 'failed') throw new Error(release.error)
  await new Promise((r) => setTimeout(r, 2000))
}

const results = []
for (const [engine, launch] of [['chromium', () => chromium.launch({ channel: 'chrome' })], ['webkit', () => webkit.launch()]]) {
  const browser = await launch()
  for (const [size, width, height] of [['desktop', 1280, 900], ['tablet', 820, 1100], ['mobile', 390, 844]]) {
    for (const [lang, url] of [['vi', `${SITE}/khuyen-mai-mau/`], ['en', `${SITE}/en/khuyen-mai-mau/`]]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: size !== 'desktop' })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
      await page.goto(url, { waitUntil: 'load' })
      // Scroll through, so lazy pictures load before they are judged.
      for (let y = 0; y < 9000; y += 600) await page.evaluate((to) => window.scrollTo(0, to), y).then(() => page.waitForTimeout(120))
      await page.waitForTimeout(1500)
      const seen = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        broken: [...document.images].filter((i) => i.offsetParent && i.getAttribute('src') && !(i.complete && i.naturalWidth)).length,
        projects: document.querySelectorAll('.projects a, .prj a').length,
        form: Boolean(document.querySelector('form')),
        title: document.querySelector('main h1')?.textContent ?? '',
      }))
      let menu = true
      if (size === 'mobile') {
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.locator('[data-menu-button]').tap()
        menu = await page.locator('[data-nav] a').first().isVisible()
      }
      await page.screenshot({ path: path.join(out, `${engine}-${size}-${lang}.png`) })
      const ok = seen.overflow <= 0 && seen.broken === 0 && seen.form && menu && errors.length === 0 && seen.title.includes(lang === 'en' ? 'Lunar' : 'Tết')
      results.push({ engine, size, lang, ok, ...seen, menu, errors })
      console.log(`${ok ? 'OK  ' : 'FAIL'} ${engine} ${size} ${lang} ${JSON.stringify({ ...seen, menu, errors: errors.length })}`)
      await page.close()
    }
  }
  await browser.close()
}
writeFileSync(path.join(out, 'responsive-m12.json'), JSON.stringify({ example, blank, results }, null, 1))
console.log(JSON.stringify({ example, blank, passed: `${results.filter((r) => r.ok).length}/${results.length}` }))
