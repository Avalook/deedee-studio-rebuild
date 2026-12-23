// Repeatable converter: demo Astro content -> apps/web/fixtures/snapshot.json + var/fixture-media/.
//   node apps/web/scripts/build-fixture.mjs
// Env: DEMO_DIR (converted content), PROD_DIR (site clone, only for the original hero video).
// Reads the sources, never writes to them. Existing media outputs are kept (delete var/fixture-media to redo).
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = resolve(WEB, '../..')
const DEMO = process.env.DEMO_DIR || join(homedir(), 'Documents/Codex/2026-12-10/deedee-rebuild-demo/app')
const PROD = process.env.PROD_DIR || join(homedir(), 'Documents/DeeDee-Rebuild-Audit/work/prod')
const OUT = join(ROOT, 'var/fixture-media')

// yaml and sharp arrive with Astro; no extra dependency.
const fromAstro = createRequire(createRequire(join(WEB, 'package.json')).resolve('astro/package.json'))
const yaml = fromAstro('js-yaml')
const sharp = fromAstro('sharp')

const readYaml = (p) => yaml.load(readFileSync(join(DEMO, 'content', p), 'utf8'), { schema: yaml.JSON_SCHEMA })
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const L = (vi, en) => (en && en !== vi ? { vi, en } : { vi })
const stats = { images: 0, variants: 0, missing: [], skipped: [], unpaired: { projects: 0, posts: 0 }, multiCategory: 0 }

// ---------------------------------------------------------------- media
const media = {}
const jobs = []
const bySrc = new Map()
const WIDTHS = [480, 960, 1600]

/** Register a source image; returns its media id. `src` is a demo path (/media/...). */
function image(src, alt, altEn) {
  if (!src) return ''
  if (bySrc.has(src)) return bySrc.get(src)
  const file = join(DEMO, 'public', src)
  if (!existsSync(file)) { stats.missing.push(src); return '' }
  const rel = src.replace(/^\/media\//, '').replace(/^site\//, '')
  const id = `m-${rel.replace(/\.[a-z0-9]+$/i, '').replace(/[^\p{L}\p{N}]+/gu, '-')}`
  bySrc.set(src, id)
  const item = { id, kind: 'image', url: `/media/${rel}`, alt: L(squash(alt), squash(altEn)) }
  media[id] = item
  jobs.push(async () => {
    const out = join(OUT, rel)
    mkdirSync(dirname(out), { recursive: true })
    if (!existsSync(out)) copyFileSync(file, out)
    const meta = await sharp(out).metadata()
    item.width = meta.width
    item.height = meta.pageHeight || meta.height
    stats.images++
    if ((meta.pages || 1) > 1) return
    const variants = []
    for (const width of WIDTHS.filter((w) => w < meta.width * 0.9)) {
      const name = rel.replace(/\.[a-z0-9]+$/i, `-${width}.webp`)
      if (!existsSync(join(OUT, name))) await sharp(out).resize({ width }).webp({ quality: 78 }).toFile(join(OUT, name))
      variants.push({ url: `/media/${name}`, width })
      stats.variants++
    }
    if (variants.length) item.variants = variants
  })
  return id
}

async function runJobs(limit = 8) {
  let next = 0
  await Promise.all(Array.from({ length: limit }, async () => { while (next < jobs.length) await jobs[next++]() }))
}

/** 44 MB 1080p original -> 720p H.264 without the (silent, never played) audio track, plus a poster frame. */
function heroVideo() {
  const original = join(PROD, 'assets/87183e0ecfb2a5b1be0c9966.mp4')
  const source = existsSync(original) ? original : join(DEMO, 'public/media/videos/hero.mp4')
  const out = join(OUT, 'videos/hero.mp4')
  const poster = join(OUT, 'videos/hero-poster.webp')
  mkdirSync(dirname(out), { recursive: true })
  if (!existsSync(out)) {
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', source, '-an', '-vf', 'scale=1280:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '29', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out])
  }
  if (!existsSync(poster)) {
    const png = join(OUT, 'videos/hero-poster.png')
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', out, '-frames:v', '1', png])
    execFileSync('cwebp', ['-quiet', '-q', '72', png, '-o', poster])
    execFileSync('rm', [png])
  }
  stats.video = { sourceBytes: statSync(source).size, outBytes: statSync(out).size }
  media['m-hero-poster'] = { id: 'm-hero-poster', kind: 'image', url: '/media/videos/hero-poster.webp', width: 1280, height: 720, alt: L('Cảnh phim hoạt hình DeeDee', 'A scene from a DeeDee animated film'), variants: [] }
  jobs.push(async () => {
    const variants = []
    for (const width of [480, 960]) {
      const name = `videos/hero-poster-${width}.webp`
      if (!existsSync(join(OUT, name))) await sharp(poster).resize({ width }).webp({ quality: 72 }).toFile(join(OUT, name))
      variants.push({ url: `/media/${name}`, width })
    }
    media['m-hero-poster'].variants = variants
  })
  media['m-hero-video'] = { id: 'm-hero-video', kind: 'video', url: '/media/videos/hero.mp4', width: 1280, height: 720, alt: L('Video giới thiệu DeeDee', 'DeeDee showreel'), posterId: 'm-hero-poster' }
}

// ---------------------------------------------------------------- markdown -> RichBlock[]
const VIDEO = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com|player\.vimeo\.com)\//
const unescape = (s) => s.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
/** Files that text links point at (e.g. an .mp4 offered as a link) must travel with the media. */
function linkedFiles(s) {
  for (const [, src] of s.matchAll(/\]\((\/media\/[^)\s]+)/g)) {
    const file = join(DEMO, 'public', src)
    const out = join(OUT, src.replace(/^\/media\//, ''))
    if (!existsSync(file)) stats.missing.push(src)
    else if (!existsSync(out)) { mkdirSync(dirname(out), { recursive: true }); copyFileSync(file, out) }
  }
  return s
}
const localLink = (s) => linkedFiles(unescape(s).replace(/__([^_]+)__/g, '**$1**'))

function markdown(body) {
  const blocks = []
  let paragraph = []
  let list = null
  const flush = () => {
    if (paragraph.length) {
      const value = squash(paragraph.join(' '))
      const only = value.match(/^\[([^\]]*)\]\((\S+)\)$/) || (/^https?:\/\/\S+$/.test(value) ? [value, value, value] : null)
      if (only && VIDEO.test(only[2])) blocks.push({ type: 'embed', url: only[2], title: unescape(only[1]) })
      else if (value && !/^(\*\*\s*\*\*|[-*_]{3,}|\\)$/.test(value)) blocks.push({ type: 'paragraph', text: localLink(value) })
      paragraph = []
    }
    if (list) { blocks.push({ type: 'list', items: list }); list = null }
  }
  for (const raw of body.split('\n')) {
    let line = raw.trim()
    if (!line) { if (paragraph.length) flush(); continue }
    // Images (plain or wrapped in a link) become their own block wherever they appear in a line.
    const images = [...line.matchAll(/\[?!\[((?:[^\]\\]|\\.|\[[^\]]*\])*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)(?:\]\([^)]*\))?/g)]
    if (images.length) {
      flush()
      for (const m of images) {
        const mediaId = image(m[2], unescape(m[1]))
        if (mediaId) blocks.push({ type: 'image', mediaId })
        line = line.replace(m[0], '')
      }
      line = line.trim()
      if (!line || /^[*_>\s]+$/.test(line)) continue
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      flush()
      const value = localLink(heading[2].replace(/\*\*/g, '').replace(/^H[1-6]:\s*/, '').trim())
      if (value) blocks.push({ type: 'heading', level: heading[1].length <= 2 ? 2 : 3, text: value })
      continue
    }
    const item = line.match(/^(?:[-*+]|\d+\.)\s+(.*)$/)
    if (item) {
      if (paragraph.length) flush()
      ;(list ||= []).push(localLink(item[1]))
      continue
    }
    if (list) flush()
    paragraph.push(line.replace(/^>\s?/, '').replace(/\\$/, ''))
  }
  flush()
  return blocks
}

// ---------------------------------------------------------------- entries
function entries(folder) {
  const out = []
  for (const name of readdirSync(join(DEMO, 'content', folder)).filter((n) => n.endsWith('.md')).sort()) {
    const text = readFileSync(join(DEMO, 'content', folder, name), 'utf8')
    const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
    if (!match) { stats.skipped.push(`${folder}/${name}: no front matter`); continue }
    const data = yaml.load(match[1], { schema: yaml.JSON_SCHEMA })
    if (data.status !== 'published') { stats.skipped.push(`${folder}/${name}: ${data.status}`); continue }
    out.push({ file: `content/${folder}/${name}`, data, body: match[2] })
  }
  return out
}

/** [vi, en] pairs through the `translation` link; an entry without a partner stands for both languages. */
function pairs(list, kind) {
  const byFile = new Map(list.map((e) => [e.file, e]))
  const used = new Set()
  const out = []
  for (const vi of list.filter((e) => e.data.lang === 'vi')) {
    let en = byFile.get(vi.data.translation) || list.find((e) => e.data.lang === 'en' && e.data.translation === vi.file)
    if (en && (used.has(en.file) || en.data.lang !== 'en')) en = undefined
    if (en) used.add(en.file)
    else stats.unpaired[kind]++
    out.push([vi, en])
  }
  for (const en of list.filter((e) => e.data.lang === 'en' && !used.has(e.file))) {
    stats.unpaired[kind]++
    out.push([en, en])
  }
  return out
}

/** An entry without a partner exists in its own language only (extra `locales` property, see report). */
const only = (vi, en) => (en && en !== vi ? {} : { locales: [vi.data.lang] })

/** Slugs must be unique per language, also against the fallback slug of the other language. */
function uniqueSlug(taken, slug) {
  const clean = String(slug).normalize('NFC')
  let value = clean
  for (let n = 2; taken.has(value); n++) value = `${clean}-${n}`
  taken.add(value)
  return value
}

const CATEGORY = { 'Long-form': 'series', 'Short-form': 'tvc', Games: 'game', Originals: 'other' }

function projects() {
  const taken = { vi: new Set(), en: new Set() }
  const ids = new Set()
  return pairs(entries('projects'), 'projects').map(([vi, en]) => {
    const a = vi.data
    const b = en?.data
    const id = uniqueSlug(ids, `project-${String(a.slug).normalize('NFC')}`)
    const slugVi = uniqueSlug(taken.vi, a.slug)
    const slugEn = uniqueSlug(taken.en, b?.slug ?? a.slug)
    if (a.categories.length > 1) stats.multiCategory++
    const credits = (e) => (e?.data.credits ?? []).filter((c) => c.name).map((c) => (c.role ? `**${c.role}:** ${c.name}` : c.name))
    const body = (e) => {
      const list = credits(e)
      return [...markdown(e.body), ...(list.length ? [{ type: 'heading', level: 3, text: 'Credit' }, { type: 'list', items: list }] : [])]
    }
    const clients = (d) => (d?.clients ?? []).filter(Boolean).join(' | ')
    return {
      id,
      ...only(vi, en),
      slug: L(slugVi, slugEn),
      title: L(a.title, b?.title),
      // The type has no `clients` field: summary is the client line shown on cards and project pages.
      summary: L(clients(a), clients(b)),
      coverId: image(a.cover.src, a.title),
      galleryIds: (a.gallery ?? []).map((g) => image(g.src, g.alt)).filter(Boolean),
      ...(a.videoUrl ? { trailerUrl: a.videoUrl } : {}),
      category: CATEGORY[a.categories[0]] ?? 'other',
      featured: Boolean(a.featured),
      order: a.order ?? 999,
      body: en && en !== vi ? { vi: body(vi), en: body(en) } : { vi: body(vi) },
      seo: { description: L(squash(a.description), squash(b?.description)) },
    }
  })
}

function posts() {
  const taken = { vi: new Set(), en: new Set() }
  const ids = new Set()
  return pairs(entries('posts'), 'posts').map(([vi, en]) => {
    const a = vi.data
    const b = en?.data
    const id = uniqueSlug(ids, `post-${String(a.slug).normalize('NFC')}`)
    return {
      id,
      ...only(vi, en),
      slug: L(uniqueSlug(taken.vi, a.slug), uniqueSlug(taken.en, b?.slug ?? a.slug)),
      title: L(a.title, b?.title),
      excerpt: L(squash(a.description), squash(b?.description)),
      coverId: image(a.cover.src, a.title, b?.title),
      date: String(a.date).slice(0, 10),
      body: en && en !== vi ? { vi: markdown(vi.body), en: markdown(en.body) } : { vi: markdown(vi.body) },
      ...(a.seoTitle ? { seo: { title: L(a.seoTitle, b?.seoTitle) } } : {}),
    }
  })
}

// ---------------------------------------------------------------- site data and page layouts
heroVideo()
const site = readYaml('settings/site.yml')
const home = readYaml('pages/home.yml')
const ourWork = readYaml('pages/our-work.yml')
const contact = readYaml('pages/contact.yml')
const quotesData = readYaml('pages/testimonials.yml')
const partnerData = readYaml('settings/partners.yml').items
const awardData = readYaml('settings/awards.yml').items

const projectList = projects()
const postList = posts()

const partners = partnerData.map((p, i) => ({ id: `partner-${i + 1}`, name: p.name, logoId: image(p.image.src, p.image.alt), order: i + 1 }))
const testimonials = quotesData.vi.items.map((q, i) => {
  const en = quotesData.en.items[i]
  return { id: `testimonial-${i + 1}`, quote: L(squash(q.quote), squash(en?.quote)), author: q.name, role: L(q.role, en?.role), avatarId: image(q.image.src, q.image.alt, en?.image.alt), order: i + 1 }
})

const settings = {
  siteName: site.siteName,
  logoId: image(site.logo.src, site.logo.alt),
  nav: site.nav.map((n) => ({ label: L(n.vi, n.en), href: { vi: `/${n.path}`, en: n.path ? `/en/${n.path}` : '/en/' } })),
  cta: { label: L(home.vi.contactButton, home.en.contactButton), href: { vi: '/contact-short-form', en: '/en/contact-short-form' } },
  footerText: L(...['vi', 'en'].map((l) => [site.phone, ...site[l].offices, site.email, site[l].copyright].join('\n'))),
  footerLinks: [{ label: L(site.vi.privacy, site.en.privacy), href: { vi: '/privacy-policy', en: '/en/privacy-policy' } }],
  social: site.social.map((s) => ({ label: s.name, href: s.url })),
  tokens: { colorPrimary: '#a139e0', colorAccent: '#de1095', colorText: '#000000', colorBg: '#f8f9e9', fontHeading: 'Neulis', fontBody: 'Graphit' },
  formEndpoint: process.env.FORM_ENDPOINT || 'http://127.0.0.1:4410/submit',
}

let seq = 0
const b = (type, props) => ({ type, props: { id: `${type}-${++seq}`, ...props } })
const layout = (root, ...content) => ({ root: { props: root }, content, zones: {} })
const both = (key) => L(home.vi[key], home.en[key])
const link = (vi, en) => ({ vi, en: en ?? `/en${vi}` })
const bySlug = new Map(projectList.map((p) => [p.slug.vi, p.id]))

const featuredIds = home.featuredProjects.map((f) => bySlug.get(String(f.slug).normalize('NFC'))).filter(Boolean)
const newsProps = { titleTop: L('Tin tức &', 'News &'), titleBig: L('Hoạt động', 'Activities'), source: 'latest', posts: [], readLabel: both('readPost'), moreLabel: both('more') }

const homeLayout = layout(
  { header: 'overlay', darkPhone: false, footer: true },
  b('Hero', {
    videoId: 'm-hero-video', posterId: '', title: L(home.vi.heroTitle.replace(/\. /g, '.\n'), home.en.heroTitle.replace(/\. /g, '.\n')), subtitle: both('heroSubtitle'), stripes: true,
    playLabel: both('heroPlay'), pauseLabel: both('heroPause'),
    buttons: [{ label: both('heroShort'), href: link('/contact-short-form') }, { label: both('heroLong'), href: link('/contact-long-form') }],
  }),
  b('Partners', { title: both('partnersTitle'), seconds: '90' }),
  b('Services', {
    titleTop: both('servicesTitleTop'), titleBig: both('servicesTitleBottom'), text: L(squash(home.vi.servicesText), squash(home.en.servicesText)),
    accents: home.vi.servicesAccents.map((p, i) => ({ phrase: L(squash(p), squash(home.en.servicesAccents[i])) })),
    tiles: home.vi.services.map((tile, i) => ({ label: L(tile.label, home.en.services[i].label), href: L(tile.href.replace('/our-work/', '/our-work'), home.en.services[i].href.replace('/our-work/', '/our-work')), imageId: image(tile.image.src, tile.image.alt) })),
  }),
  b('ProjectGrid', { titleBig: both('featuredTitleTop'), titleSmall: both('featuredTitleBottom'), source: 'ids', projects: featuredIds.map((ref) => ({ ref })), category: 'series', limit: '6', moreLabel: both('more'), moreHref: link('/our-work') }),
  b('Testimonials', { titleTop: L(quotesData.vi.eyebrow, quotesData.en.eyebrow), titleBig: L(quotesData.vi.heading, quotesData.en.heading), quotes: [], limit: '3', moreLabel: L(quotesData.vi.more, quotesData.en.more), lessLabel: L(quotesData.vi.less, quotesData.en.less) }),
  b('Awards', {
    titleTop: L('Giải thưởng &', 'Awards &'), titleBig: L('Thành tích', 'Achievements'),
    items: awardData.filter((x) => x.homeWide || x.homePhone)
      .sort((x, y) => (x.homeWide ?? 1000 + x.homePhone) - (y.homeWide ?? 1000 + y.homePhone))
      .map((x) => ({
        imageId: image(x.homeWide ? x.image.src : x.homePhoneImage, x.vi, x.en),
        phoneImageId: x.homePhone ? image(x.homePhoneImage, x.vi, x.en) : '',
        phoneOrder: x.homePhone ? String(x.homePhone) : '', wide: Boolean(x.homeWide),
      })),
  }),
  b('NewsList', { ...newsProps, count: '3', loadMore: false, moreHref: link('/news') }),
)

const work = (key) => L(ourWork.vi[key], ourWork.en[key])
const TAB = { Originals: 'other', 'Long-form': 'series', 'Short-form': 'tvc', Games: 'game' }
const workLayout = layout(
  { header: 'overlay-desktop', darkPhone: true, footer: true },
  b('WorkHero', {
    highlight: work('highlight'), heading: work('heading'), body: work('body'), bodyPhone: work('bodyPhone'), buttonLabel: work('explore'),
    backdropId: image(ourWork.backdrop.src, ''), backdropPhoneId: image(ourWork.backdropPhone.src, ''),
    laurels: ourWork.laurels.map((l) => ({ imageId: image(l.image, l.vi, l.en) })),
  }),
  b('ProjectLibrary', { title: work('galleryTitle'), tabs: ourWork.vi.tabs.map((tab, i) => ({ label: L(tab.label, ourWork.en.tabs[i].label), category: TAB[tab.category] })), step: '6', moreLabel: work('more') }),
)

// The landing page is built only from generic blocks (no DeeDee-specific component): the real /contact-us.
const c = (key) => L(contact.vi[key], contact.en[key])
const heroBg = image(contact.hero.background, '')
const mascot = image(contact.hero.mascot, contact.vi.mascotAlt, contact.en.mascotAlt)
const teamCard = (m) => b('Stack', {
  direction: 'column', stackOnMobile: true, justify: 'flex-start', items: 'stretch', design: { d: { gap: '6', padding: '0 0 16' } },
  content: [
    b('Image', { imageId: image(m.photo, m.name), alt: { vi: '' }, ratio: '1', fit: 'cover', radius: '24', link: { vi: '' } }),
    b('Heading', { text: L(m.name), level: '4', tone: 'pink', uppercase: true, design: { d: { size: '18', textAlign: 'center' } } }),
    b('Text', { text: L(m.role.vi, m.role.en), design: { d: { size: '15', textAlign: 'center' } } }),
  ],
})
const landingLayout = layout(
  { header: 'overlay-desktop', darkPhone: true, footer: true },
  b('Canvas', {
    background: '#37254f', design: { d: { height: '640' }, t: { height: '560' }, m: { height: '600' } },
    content: [
      b('Image', { imageId: heroBg, alt: { vi: '' }, ratio: '', fit: 'cover', radius: '0', link: { vi: '' }, layer: { d: { x: '0', y: '0', w: '100', h: '100', z: '0' } } }),
      b('Stack', {
        direction: 'row', stackOnMobile: false, justify: 'flex-start', items: 'center', design: { d: { gap: '14' }, m: { gap: '8' } }, layer: { d: { x: '6', y: '16', w: '60', z: '2' }, m: { x: '5', y: '14', w: '90' } },
        content: ['heading', 'highlight'].map((key, i) => b('Heading', { text: c(key), level: i ? '2' : '1', tone: 'plain', uppercase: true, design: { d: { color: i ? '#b98cf5' : '#ffffff', size: '64' }, t: { size: '44' }, m: { size: '30' } } })),
      }),
      b('Button', { label: c('short'), href: link('/contact-short-form'), variant: 'white', layer: { d: { x: '7', y: '40', w: '20', z: '2' }, t: { w: '34' }, m: { x: '20', y: '30', w: '60' } } }),
      b('Button', { label: c('long'), href: link('/contact-long-form'), variant: 'white', layer: { d: { x: '7', y: '52', w: '24', z: '2' }, t: { w: '42' }, m: { x: '14', y: '40', w: '72' } } }),
      b('Text', { text: c('consent'), design: { d: { color: '#ffffff', size: '14' }, m: { size: '12', textAlign: 'center' } }, layer: { d: { x: '6', y: '66', w: '36', z: '2' }, t: { w: '50' }, m: { x: '5', y: '50', w: '90' } } }),
      b('Image', { imageId: mascot, alt: { vi: '' }, ratio: '', fit: 'contain', radius: '0', link: { vi: '' }, layer: { d: { x: '60', y: '24', w: '32', h: '70', z: '1' }, m: { x: '22', y: '60', w: '56', h: '38' } } }),
    ],
  }),
  b('Section', {
    background: '#daccec', imageId: '', videoId: '', overlay: '', edge: '', maxWidth: '1264', design: { d: { padding: '96 24 72', gap: '40' }, m: { padding: '48 16', gap: '24' } },
    content: [
      b('Stack', {
        direction: 'column', stackOnMobile: true, justify: 'flex-start', items: 'flex-start', design: { d: { gap: '0' } },
        content: ['teamTitle', 'teamHighlight'].map((key, i) => b('Heading', { text: c(key), level: '2', tone: i ? 'pink' : 'purple', uppercase: true, design: { d: { size: '64' }, m: { size: '36' } } })),
      }),
      b('Grid', { colsD: '4', colsT: '3', colsM: '2', valign: 'start', design: { d: { gap: '20' } }, content: contact.team.map(teamCard) }),
    ],
  }),
)

const formLayout = (kind) => {
  const forms = readYaml('settings/forms.yml')
  const f = forms[kind]
  const msg = (key) => L(forms.messages.vi[key], forms.messages.en[key])
  return layout({ header: 'cream', darkPhone: true, footer: true }, b('ContactForm', {
    // As on the live site the consent line sits on /contact-us, not under the form.
    formId: `contact-${kind}-form`, heading: L(f.vi.heading, f.en.heading), submit: L(f.vi.submit, f.en.submit), consent: { vi: '' }, choose: msg('choose'),
    formFields: f.vi.fields.map((field, i) => ({ key: field.key, type: field.type, required: Boolean(field.required), autocomplete: field.autocomplete ?? '', label: L(field.label, f.en.fields[i].label), options: L((field.options ?? []).join('\n'), (f.en.fields[i].options ?? []).join('\n')) })),
    msgRequired: msg('required'), msgEmail: msg('email'), msgPhone: msg('phone'), msgSending: msg('sending'), msgSent: msg('sent'), msgFailed: msg('failed'),
  }))
}

const page = (id, kind, slug, title, pageLayout, description) => ({ id, kind, slug: { vi: slug, en: slug }, title, ...(description ? { seo: { description } } : {}), layout: pageLayout })
const pages = [
  page('page-home', 'home', '', L('DeeDee Animation Studio'), homeLayout, both('description')),
  page('page-our-work', 'portfolio', 'our-work', work('title'), workLayout, work('description')),
  page('page-contact-us', 'landing', 'contact-us', c('title'), landingLayout, c('description')),
  page('page-contact-short-form', 'landing', 'contact-short-form', L('Liên hệ phim ngắn', 'Short project inquiry'), formLayout('short')),
  page('page-contact-long-form', 'landing', 'contact-long-form', L('Liên hệ phim dài', 'Long-form inquiry'), formLayout('long')),
  page('page-testimonials', 'landing', 'testimonials', L('Testimonials'), layout({ header: 'cream', darkPhone: false, footer: true },
    b('Testimonials', { titleTop: L(quotesData.vi.eyebrow, quotesData.en.eyebrow), titleBig: L(quotesData.vi.heading, quotesData.en.heading), quotes: [], limit: '', moreLabel: L(quotesData.vi.more, quotesData.en.more), lessLabel: L(quotesData.vi.less, quotesData.en.less) }))),
  page('page-news', 'landing', 'news', L('Tin tức', 'News'), layout({ header: 'cream', darkPhone: false, footer: true },
    b('NewsList', { ...newsProps, count: '9', loadMore: true, moreHref: link('/news') }))),
  page('page-project', 'project-template', '', L('Dự án', 'Project'), layout({ header: 'cream', darkPhone: true, footer: true },
    b('ProjectDetail', { backLabel: L('Back'), galleryLabel: L('Thư viện hình ảnh', 'Image gallery'), playLabel: L('Phát video', 'Play video') }))),
  page('page-post', 'post-template', '', L('Bài viết', 'Post'), layout({ header: 'cream', darkPhone: false, footer: true },
    b('PostArticle', { recentLabel: L('Bài viết gần đây', 'Recent Posts'), recentCount: '3' }))),
]

await runJobs()

const snapshot = {
  schemaVersion: 1,
  release: { id: 'fixture', createdAt: '2026-12-22T00:00:00.000Z', preview: false },
  settings,
  media: Object.fromEntries(Object.entries(media).sort(([x], [y]) => x.localeCompare(y))),
  projects: projectList.sort((x, y) => x.order - y.order || x.id.localeCompare(y.id)),
  posts: postList.sort((x, y) => y.date.localeCompare(x.date) || x.id.localeCompare(y.id)),
  testimonials,
  partners,
  pages,
}
mkdirSync(join(WEB, 'fixtures'), { recursive: true })
writeFileSync(join(WEB, 'fixtures/snapshot.json'), JSON.stringify(snapshot, null, 1))
console.log(JSON.stringify({ projects: projectList.length, posts: postList.length, media: Object.keys(media).length, ...stats, missing: stats.missing.slice(0, 10), missingCount: stats.missing.length }, null, 1))
