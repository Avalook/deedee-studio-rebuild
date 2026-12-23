// The same promotion page for both editors: same words, same files, same projects (docs/PROMO-TASK.md).
// Creates a finished example and an empty page for the person to build, then publishes the local site.
//   CMS_URL=http://localhost:3500 DD_VAR=$PWD/var-puck    SITE_URL=http://localhost:4500 node bench/promo.mjs puck <outDir>
//   CMS_URL=http://localhost:3600 DD_VAR=$PWD/var-grapes  SITE_URL=http://localhost:4600 node bench/promo.mjs grapes <outDir>
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { accounts, call, CMS, login } from '../scripts/lib/cms.mjs'

const [engine, out] = process.argv.slice(2)
const SITE = process.env.SITE_URL
mkdirSync(out, { recursive: true })
const token = await login('admin')

const HERO = 'm-posts-e730862c70f96110b859a8'
const CARDS = ['m-projects-25e9cc6c305689ca92fc66', 'm-projects-3588492bece3b28dd6513a', 'm-projects-8aafd558e35f49082c87c7']
const BANNER = 'm-projects-212f79f26122c55824558b'
const VIDEO = 'm-hero-video'
const PROJECTS = ['project-jellys-bean', 'project-sunny-side-down']
const QUOTES = ['testimonial-1', 'testimonial-2']

const L = (vi, en) => ({ vi, en })
const T = {
  title: L('Ưu đãi Tết 2027', 'Lunar New Year 2027 offer'),
  lead: L('Giảm 15% cho dự án hoạt hình đặt trước ngày 15/01/2027.', '15% off animation projects booked before 15 January 2027.'),
  cta: L('Nhận báo giá', 'Get a quote'),
  offers: [
    [L('TVC 15 giây', '15-second TVC'), L('Kịch bản, thiết kế và diễn hoạt trọn gói.', 'Script, design and animation in one package.')],
    [L('MV ca nhạc', 'Music video'), L('Phong cách 2D riêng cho từng nghệ sĩ.', 'A 2D style made for each artist.')],
    [L('Video giáo dục', 'Educational video'), L('Giải thích điều khó bằng hình dễ hiểu.', 'Hard ideas, clear pictures.')],
  ],
  banner: L('Đặt lịch sớm, nhận thêm một vòng chỉnh sửa', 'Book early, get one extra revision round'),
}
const paths = { example: `khuyen-mai-mau`, blank: `khuyen-mai-tu-dung` }

/** Removes an earlier run's page so the script can be repeated. */
async function removeOld(slug) {
  const { docs } = await call(`/api/pages?draft=true&depth=0&locale=vi&where[slug][equals]=${slug}`, { token })
  for (const doc of docs) await call(`/api/pages/${doc.id}`, { method: 'DELETE', token })
}

async function create(title, slug) {
  await removeOld(slug)
  const { id } = await call('/api/pages/editor-new', { method: 'POST', token, json: { title, slug, engine } })
  return id
}
const doc = (id) => call(`/api/pages/${id}?draft=true&depth=0`, { token })

// ---------- Puck: block data ----------
async function puckLayout() {
  const find = async (pageId, type) => {
    const stack = [...(await doc(pageId)).layout.content]
    while (stack.length) {
      const b = stack.shift()
      if (b.type === type) return b.props
      for (const v of Object.values(b.props)) if (Array.isArray(v) && v[0]?.type) stack.push(...v)
    }
    throw new Error(`Không thấy khối ${type} trong ${pageId}`)
  }
  let n = 0
  const b = (type, props) => ({ type, props: { id: `${type}-promo-${++n}`, ...props } })
  const section = (content, extra = {}) =>
    b('Section', { background: '#f8f9e9', imageId: '', videoId: '', overlay: '', edge: '', maxWidth: '1264', design: { d: { padding: '80 24', gap: '24' }, m: { padding: '48 16' } }, content, ...extra })
  const heading = (text, extra = {}) => b('Heading', { text, level: '2', tone: 'pink', uppercase: true, ...extra })
  const text = (value) => b('Text', { text: value })
  const image = (imageId) => b('Image', { imageId, alt: L('', ''), ratio: '16/9', fit: 'cover', radius: '12', link: L('', '') })
  const form = await find('page-contact-short-form', 'ContactForm')
  const home = await find('page-home', 'Testimonials').catch(() => ({}))
  return {
    root: { props: { header: 'cream', darkPhone: false, footer: true } },
    content: [
      section(
        [heading(T.title, { level: '1', design: { m: { size: '32' } } }), text(T.lead), b('Button', { label: T.cta, href: L('/contact-us', '/en/contact-us'), variant: 'solid' })],
        { imageId: HERO, overlay: 'rgba(248,249,233,.82)' },
      ),
      section([
        b('Grid', {
          colsD: '3', colsT: '2', colsM: '1', valign: 'stretch', design: { d: { gap: '24' } },
          content: T.offers.map(([h, p], i) =>
            b('Stack', { direction: 'column', stackOnMobile: true, justify: 'flex-start', items: 'stretch', design: { d: { gap: '12' } }, content: [image(CARDS[i]), heading(h, { level: '3', tone: 'purple' }), text(p)] })),
        }),
      ]),
      b('Canvas', {
        background: '#37254f', design: { d: { height: '480' }, m: { height: '320' } },
        content: [
          b('Image', { imageId: BANNER, alt: L('', ''), ratio: '', fit: 'cover', radius: '0', link: L('', ''), layer: { d: { x: '0', y: '0', w: '100', h: '100' } } }),
          heading(T.banner, { tone: 'plain', level: '2', design: { d: { color: '#ffffff' }, m: { size: '24' } }, layer: { d: { x: '6', y: '58', w: '60', z: '2' }, m: { x: '6', y: '50', w: '88' } } }),
        ],
      }),
      b('ProjectGrid', { titleBig: L('Dự án', 'Featured'), titleSmall: L('tiêu biểu', 'projects'), source: 'ids', projects: PROJECTS.map((ref) => ({ ref })), category: 'series', limit: '2', moreLabel: L('Xem thêm', 'See more'), moreHref: L('/our-work', '/en/our-work') }),
      section([b('Video', { videoId: VIDEO, url: '', posterId: '', mode: 'controls' })]),
      b('Testimonials', { ...home, titleTop: L('Khách hàng nói gì', 'What clients say'), titleBig: L('', ''), quotes: QUOTES.map((ref) => ({ ref })), limit: '', moreLabel: L('Xem thêm', 'Show more'), lessLabel: L('Thu gọn', 'Show less') }),
      b('ContactForm', form),
    ],
  }
}

// ---------- GrapesJS: markup and styles, as the studio itself saves them ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const block = (type, props = {}) => `<div data-dd="${type}" data-dd-props="${esc(JSON.stringify(props))}"></div>`

function grapesDesign(locale) {
  const t = (v) => v[locale]
  const contact = locale === 'en' ? '/en/contact-us' : '/contact-us'
  const html = [
    `<section class="p-hero" data-media="${HERO}"><h1 class="dd-title dd-title--pink dd-title--upper" id="p-title">${t(T.title)}</h1><p>${t(T.lead)}</p><a class="dd-btn dd-btn--solid" href="${contact}">${t(T.cta)}</a></section>`,
    `<div class="dd-cols dd-cols--3">${T.offers.map(([h, p], i) => `<div><img data-media="${CARDS[i]}" src="/media/x" class="p-card"/><h3 class="dd-title dd-title--purple dd-title--upper">${t(h)}</h3><p>${t(p)}</p></div>`).join('')}</div>`,
    `<section class="dd-free p-banner" data-dd-free="1" data-media="${BANNER}"><h2 class="dd-title dd-title--upper" id="p-banner-text">${t(T.banner)}</h2></section>`,
    block('ProjectGrid', { titleBig: locale === 'en' ? 'Featured' : 'Dự án', titleSmall: locale === 'en' ? 'projects' : 'tiêu biểu', source: 'ids', projects: PROJECTS.map((ref) => ({ ref })), limit: '2', moreLabel: locale === 'en' ? 'See more' : 'Xem thêm', moreHref: '/our-work' }),
    `<section class="p-video">${block('Video', { videoId: VIDEO, mode: 'controls' })}</section>`,
    block('Testimonials', { titleTop: locale === 'en' ? 'What clients say' : 'Khách hàng nói gì', titleBig: '', quotes: QUOTES.map((ref) => ({ ref })), moreLabel: locale === 'en' ? 'Show more' : 'Xem thêm', lessLabel: locale === 'en' ? 'Show less' : 'Thu gọn' }),
    block('ContactForm'),
  ].join('')
  const css = [
    '.p-hero{padding:80px 24px;}',
    '.p-hero::after{content:"";position:absolute;inset:0;background:rgba(248,249,233,.82);z-index:-1;}',
    '.p-card{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:12px;}',
    '.p-banner{min-height:480px;background-color:#37254f;}',
    '#p-banner-text{position:absolute;left:6%;top:58%;width:60%;color:#ffffff;}',
    '.p-video{padding:80px 24px;max-width:1264px;margin:0 auto;}',
    '@media (max-width: 767.98px){#p-title{font-size:32px;}.p-banner{min-height:320px;}#p-banner-text{width:88%;top:50%;font-size:24px;}}',
  ].join('')
  return { project: { pages: [{ component: html, styles: css }] }, html, css }
}

// ---------- create, save, publish ----------
const example = await create('Khuyến mãi Tết — mẫu', paths.example)
const blank = await create('Khuyến mãi Tết — để tự dựng', paths.blank)

const browser = await chromium.launch({ channel: 'chrome' })
if (engine === 'puck') {
  await call(`/api/pages/${example}/editor-save`, { method: 'POST', token, json: { layout: await puckLayout(), baseUpdatedAt: (await doc(example)).updatedAt, approve: true } })
  // The empty page is approved too, so that publishing works before anyone has touched it.
  await call(`/api/pages/${blank}/editor-save`, { method: 'POST', token, json: { layout: { root: { props: {} }, content: [] }, baseUpdatedAt: (await doc(blank)).updatedAt, approve: true } })
} else {
  for (const id of [example, blank]) {
    for (const locale of ['vi', 'en']) {
      const design = id === example ? grapesDesign(locale) : { project: { pages: [{}] }, html: '', css: '' }
      await call(`/api/pages/${id}/design-save`, { method: 'POST', token, json: { locale, ...design, baseUpdatedAt: (await doc(id)).updatedAt, approve: true } })
    }
  }
  // Open the example in the studio and save once, so the stored project is the editor's own form.
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  const account = accounts().admin
  await page.goto(`${CMS}/admin/login`)
  await page.fill('#field-email', account.email)
  await page.fill('#field-password', account.password)
  await page.click('button[type=submit]')
  await page.waitForURL(/\/admin$/)
  await page.goto(`${CMS}/admin/studio/${example}`)
  await page.getByRole('button', { name: 'Lưu nháp' }).and(page.locator(':enabled')).waitFor({ timeout: 30000 })
  for (const locale of ['VI', 'EN']) {
    await page.getByRole('button', { name: locale, exact: true }).click()
    await page.waitForTimeout(3000)
    await page.screenshot({ path: path.join(out, `editor-${engine}-${locale}.png`) })
    await page.getByRole('button', { name: 'Lưu & duyệt đăng' }).click()
    await page.getByRole('status').filter({ hasText: /Đã lưu/ }).waitFor({ timeout: 30000 })
  }
  await page.close()
}

const { releaseId } = await call('/api/releases/publish', { method: 'POST', token, json: {} })
for (;;) {
  const release = (await call('/api/releases/status', { token })).releases.find((r) => r.id === releaseId)
  if (release.status === 'failed') throw new Error(release.error)
  if (release.status === 'live') break
  await new Promise((r) => setTimeout(r, 2000))
}

const report = { engine, example, blank, sizes: {} }
const visitor = await browser.newPage()
const errors = []
visitor.on('pageerror', (e) => errors.push(e.message))
for (const [name, width] of [['desktop', 1280], ['tablet', 820], ['mobile', 390]]) {
  await visitor.setViewportSize({ width, height: 900 })
  await visitor.goto(`${SITE}/${paths.example}/`, { waitUntil: 'networkidle' })
  // Load the lazy images before the full-page picture.
  for (let y = 0; y < 8000; y += 700) await visitor.evaluate((to) => window.scrollTo(0, to), y).then(() => visitor.waitForTimeout(150))
  await visitor.evaluate(() => window.scrollTo(0, 0))
  report.sizes[name] = await visitor.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    height: document.documentElement.scrollHeight,
    brokenImages: [...document.images].filter((i) => i.complete && !i.naturalWidth && i.getAttribute('src')).length,
    projects: document.querySelectorAll('.prj__card').length,
    form: Boolean(document.querySelector('form')),
    video: Boolean(document.querySelector('video')),
  }))
  await visitor.screenshot({ path: path.join(out, `public-${engine}-${name}.png`), fullPage: true })
}
report.errors = errors
report.urls = {
  editExample: `${CMS}/${engine === 'puck' ? 'editor' : 'admin/studio'}/${example}`,
  editBlank: `${CMS}/${engine === 'puck' ? 'editor' : 'admin/studio'}/${blank}`,
  public: `${SITE}/${paths.example}/`,
  publicBlank: `${SITE}/${paths.blank}/`,
}
writeFileSync(path.join(out, `promo-${engine}.json`), JSON.stringify(report, null, 1))
console.log(JSON.stringify(report))
await browser.close()
