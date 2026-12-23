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

/** Register a picture of the old site by the start of its file name. */
const oldFiles = readdirSync(join(PROD, 'assets'))
function asset(prefix, alt, altEn) {
  const name = oldFiles.find((n) => n.startsWith(prefix))
  if (!name) { stats.missing.push(prefix); return '' }
  return image(`/media/site/${name}`, alt, altEn, join(PROD, 'assets', name))
}

/** Register a source image; returns its media id. `src` is a demo path (/media/...). */
function image(src, alt, altEn, file = join(DEMO, 'public', src || '')) {
  if (!src) return ''
  if (bySrc.has(src)) return bySrc.get(src)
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

/** Group of the news page: the blog category that listed the post on the old site. */
const TOPIC_OF = { 'hoạt-động': 'activity', 'hoạt-động-1': 'activity', knowledge: 'knowledge', 'knowledge-1': 'knowledge', 'talk-interview': 'expert', 'talk-interview-2': 'expert' }
const topics = new Map()
for (const archive of JSON.parse(readFileSync(join(WEB, 'src/data/archives.json'), 'utf8'))) {
  const topic = TOPIC_OF[archive.path.match(/blog\/categories\/(.+)$/)?.[1]]
  if (topic) for (const id of archive.posts) topics.set(id, topic)
}

/** Posts whose converted cover is not the card picture of the old site (start of the address -> old file). */
const COVERS = { 'khóa-đào-tạo-nội-bộ-storyboard-101': 'source-d8953a24f6b3f8bb753d55ff', 'tàn-thể-vũ-trụ': 'news-card-db6d6dd78aaa240537a04a57' }
const oldCover = (slug) => Object.entries(COVERS).find(([start]) => String(slug).normalize('NFC').startsWith(start.normalize('NFC')))?.[1]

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
      coverId: oldCover(a.slug) ? asset(oldCover(a.slug), a.title, b?.title) : image(a.cover.src, a.title, b?.title),
      date: String(a.date).slice(0, 10),
      // The few posts without a category are all articles about the craft.
      topic: topics.get(id) ?? 'expert',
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

// The moving laurels of the old home page, in its order: two rows on desktop, three on phones.
const HOME_LAURELS = `9c7c9ede5964ac0e2ad3fc 35484eb7b942f8a05ee28c ad9554eb81c0e620e88414 94ef16f9e783165347cbae e0a1d25443aaf685caff43 26928447aee2644bba03ce
  acd214621190853a80a551 93140c3cb9ae045717c2a5 ebe4a1ef2e23aa8dcc1855 0f53c71d111d15b217c526 f794173873dadc49e6efb9
  08e5ace0280371c17f3e2e 04940396c93e2589c5754f 80b7b031c9f60b0f8c6260 35132034123b28f02af108 d297a362bee5066dad567f ba3991cd6ae02c50aa0da3
  72c78b87dcb26f211b80fe 02d10d1b6aa56e9372d12c cf91eb27d535a0eae2a655 09cee22a27effc5cdc3e68 b8e3ef68a84be8110f8180 533b93cc64c8622a919da2`.split(/\s+/)
const PHONE_LAURELS = `f8d46af10cc079f13a7e36 a3fee7d22a73e74f18d3d9 7e38d1663311c4d22d71d0 ced1564b5d9bc4911444bc 55578d193cfe9eacd57d74
  c7edb7418767fef57ccaed e68ca03582ba90d3e0d1d4 b1662e49fbc5cadce6ff25 d46b654bea063cf3f5a032 951d8b71e46e22e69b508c
  89602fb58dd217c9658d04 934ec13e0e136dad6f67f6 92cf10d5a0b039f3adfd6b 8314a964d52a7141c43f78 6e8e8675f27b5f4785201e 4a67e9ca6775bc793d584c`.split(/\s+/)

const homeLayout = layout(
  { header: 'overlay', darkPhone: false, footer: true },
  b('Hero', {
    videoId: 'm-hero-video', posterId: '', title: L(home.vi.heroTitle.replace(/\. /g, '.\n'), home.en.heroTitle.replace(/\. /g, '.\n')), subtitle: both('heroSubtitle'), stripes: true,
    playLabel: both('heroPlay'), pauseLabel: both('heroPause'),
    buttons: [{ label: both('heroShort'), href: link('/contact-short-form') }, { label: both('heroLong'), href: link('/contact-long-form') }],
  }),
  b('Partners', { title: both('partnersTitle') }),
  b('Services', {
    titleTop: both('servicesTitleTop'), titleBig: both('servicesTitleBottom'), text: L(squash(home.vi.servicesText), squash(home.en.servicesText)),
    accents: home.vi.servicesAccents.map((p, i) => ({ phrase: L(squash(p), squash(home.en.servicesAccents[i])) })),
    tiles: home.vi.services.map((tile, i) => ({ label: L(tile.label, home.en.services[i].label), href: L(tile.href.replace('/our-work/', '/our-work'), home.en.services[i].href.replace('/our-work/', '/our-work')), imageId: image(tile.image.src, tile.image.alt) })),
  }),
  b('ProjectGrid', { titleBig: both('featuredTitleTop'), titleSmall: both('featuredTitleBottom'), source: 'ids', projects: featuredIds.map((ref) => ({ ref })), category: 'series', limit: '6', moreLabel: both('more'), moreHref: link('/our-work') }),
  b('Awards', {
    titleTop: L('Giải thưởng &', 'Awards &'), titleBig: L('Thành tích', 'Achievements'),
    items: HOME_LAURELS.map((name) => {
      const x = awardData.find((a) => a.image.src === `/media/site/${name}.webp`)
      return { imageId: x ? image(x.image.src, x.vi, x.en) : asset(name) }
    }),
    phoneItems: PHONE_LAURELS.map((name) => ({ imageId: asset(name) })),
  }),
  b('NewsList', { ...newsProps, look: 'home', count: '3', moreHref: link('/news') }),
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

const c = (key) => L(contact.vi[key], contact.en[key])
// Cut-out cards of the old page, in the order of contact.team; name and role are part of the picture.
const TEAM_CARDS = ['a2a4406517690dd4', '38e938479c7e8a50', 'f47c817012a9f831', '79b39e9a42435343', '88abdc44b2fe2088', '97c2d78fe7402251', '1f6a2ebfb6ff1a63']
const landingLayout = layout(
  { header: 'dark', darkPhone: true, footer: true },
  b('PageHero', {
    look: 'street', titleTop: c('heading'), titleBig: c('highlight'), titleEnd: { vi: '' }, note: c('consent'),
    buttons: [{ label: c('short'), href: link('/contact-short-form') }, { label: c('long'), href: link('/contact-long-form') }],
    imageId: image(contact.hero.mascot, contact.vi.mascotAlt, contact.en.mascotAlt),
  }),
  b('Tiles', {
    look: 'cards', titleTop: c('teamTitle'), titleBig: c('teamHighlight'), columns: '4',
    items: contact.team.map((m, i) => ({ imageId: asset(TEAM_CARDS[i], m.name), label: L(m.name), text: L(m.role.vi, m.role.en) })),
  }),
)

const formLayout = (kind) => {
  const forms = readYaml('settings/forms.yml')
  const f = forms[kind]
  const msg = (key) => L(forms.messages.vi[key], forms.messages.en[key])
  return layout({ header: 'cream', darkPhone: false, footer: true }, b('ContactForm', {
    formId: `contact-${kind}-form`, heading: L(f.vi.heading, f.en.heading), submit: kind === 'long' ? L('Gửi', 'Send') : L(f.vi.submit, f.en.submit), consent: c('consent'), choose: { vi: '' },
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
    b('Testimonials', { titleTop: L(quotesData.vi.eyebrow, quotesData.en.eyebrow), titleBig: L(quotesData.vi.heading, quotesData.en.heading), quotes: [], limit: '', moreLabel: L(quotesData.vi.more, quotesData.en.more), lessLabel: L(quotesData.vi.less, quotesData.en.less), contactLabel: L('Liên hệ DeeDee!', 'Contact DeeDee!'), contactHref: link('/contact-us') }))),
  page('page-news', 'landing', 'news', L('Tin tức', 'News'), layout({ header: 'cream', darkPhone: false, footer: true },
    b('NewsList', { ...newsProps, look: 'topics', titleTop: { vi: '' }, titleBig: L('Tin tức', 'News'), count: '9' }))),
  page('page-project', 'project-template', '', L('Dự án', 'Project'), layout({ header: 'cream', darkPhone: true, footer: true },
    b('ProjectDetail', { backLabel: L('Back'), galleryLabel: L('Thư viện hình ảnh', 'Image gallery'), playLabel: L('Phát video', 'Play video') }))),
  page('page-post', 'post-template', '', L('Bài viết', 'Post'), layout({ header: 'cream', darkPhone: false, footer: true },
    b('PostArticle', { recentLabel: L('Bài đăng gần đây', 'Recent Posts'), recentCount: '3' }))),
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
