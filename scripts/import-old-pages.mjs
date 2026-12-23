// The secondary pages of the old site as GrapesJS pages in the CMS, put together from the shared DeeDee blocks:
// no page has markup or styles of its own, so a change to a block shows on every page that uses it.
//   CMS_URL=http://localhost:8082 DD_VAR=<folder with ACCOUNTS.local.txt> node scripts/import-old-pages.mjs <old-static-site-dir> [--update] [slug…]
// A page that already exists is left alone unless --update is given (its previous version stays in the CMS history).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { call, login } from './lib/cms.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { update: { type: 'boolean' } } })
const old = path.resolve(positionals[0])
const wanted = positionals.slice(1)
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.mp4': 'video/mp4' }
const L = (vi, en = vi) => ({ vi, en })

// ---- pictures: named by the start of their file name in the old site's assets folder ------------------------------
const token = await login('admin')
const files = readdirSync(path.join(old, 'assets'))
const uploaded = new Map()
async function media(prefix, alt) {
  if (uploaded.has(prefix)) return uploaded.get(prefix)
  const file = files.find((n) => n.startsWith(prefix))
  if (!file) throw new Error(`không có tệp ${prefix}`)
  const name = `old-${file}`
  const found = await call(`/api/media?depth=0&limit=1&where[filename][equals]=${encodeURIComponent(name.toLowerCase())}`, { token })
  let id = found.docs[0]?.id
  if (!id) {
    const form = new FormData()
    form.append('file', new Blob([readFileSync(path.join(old, 'assets', file))], { type: MIME[path.extname(file).toLowerCase()] }), name)
    form.append('_payload', JSON.stringify({ alt }))
    id = (await call('/api/media', { method: 'POST', token, form })).doc.id
  }
  uploaded.set(prefix, id)
  return id
}

// ---- building blocks ----------------------------------------------------------------------------------------------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const block = (type, props) => `<div data-dd="${type}" data-dd-props="${esc(JSON.stringify(props))}"></div>`
async function band({ image, logo, ...props }) {
  if (image) props.imageId = await media(image, props.title?.vi ?? '')
  if (logo) props.logoId = await media(logo, 'Garena')
  return block('Band', { tone: 'white', ...props })
}
async function tiles(look, columns, items) {
  const list = []
  for (const [image, label = { vi: '' }, text = { vi: '' }] of items) list.push({ imageId: await media(image, label.vi), label, text })
  return block('Tiles', { look, columns, items: list })
}
const film = async (id, poster) => block('Video', { url: `https://www.youtube.com/watch?v=${id}`, posterId: await media(poster, ''), mode: 'controls' })

/** The game pages: film, name with the client's logo, words on purple, stills. */
const game = async (youtube, title, text, stills) => [
  await film(youtube, stills[0]),
  await band({ title, logoLabel: L('Client'), logo: '97433fa47feabe95e2dd965c' }),
  await band({ tone: 'purple', textSize: 'wide', text }),
  await tiles('stills', '2', stills.map((s) => [s])),
]

const PAGES = {
  studio: { title: L('Về chúng tôi', 'About us'), blocks: async () => [
    await band({
      tone: 'purple', title: L('VỀ CHÚNG TÔI', 'ABOUT US'),
      text: L(
        'DeeDee Animation Studio (thuộc BRIDEA., JSC), được thành lập vào năm 2017 tại Hà Nội, Việt Nam bắt nguồn từ niềm đam mê dành cho nghệ thuật animation và kể chuyện. Tại DeeDee, những câu chuyện được kể qua hoạt hình 2D một cách sáng tạo và thu hút qua tất cả các khâu từ lên ý tưởng, concept, vẽ storyboard, diễn hoạt và cả hậu kỳ,... chúng tôi yêu vẽ! Chúng tôi có kinh nghiệm sản xuất đa dạng các thể loại gồm series hoạt hình, TVC, music video, phim hoạt hình ngắn,…\n\nNgoài việc thực hiện dự án hoạt hình 2D cho các bên đối tác, sứ mệnh lớn hơn của chúng tôi là đem hoạt hình Việt Nam và nghệ sĩ hoạt hình Việt Nam đến với thế giới bằng việc phát triển những dự án phim độc lập có dấu ấn Đông Nam Á, và có thể chạm tới trái tim của khán giả trên toàn thế giới.',
        "DeeDee Animation Studio (a BRIDEA., JSC company), was founded in 2017 in Hanoi, Vietnam from a passion for the art of animation and storytelling. At DeeDee we bring 2D-animated stories to life in a creative and artistic way from concept and storyboard to animation and post-production…and we love to draw! We are experienced with a wide range of formats including animated Films, Series, Shorts, Educational Videos, Music Videos, and TV Commercials.\n\nApart from helping others with their 2D-animated projects, we also aim at bringing Vietnam's animation and animators onto the world’s stage by developing international-appeal IPs with a Southeast-Asian touch.",
      ),
    }),
    await band({
      title: L('KHÁCH HÀNG', 'CLIENTS'), image: '45ccc68e01aa657d3e383e47',
      text: L('Với dịch vụ sản xuất animation chất lượng quốc tế, DeeDee đã nhận được sự tin tưởng từ các đối tác uy tín, đi đầu các lĩnh vực, cả trong nước và quốc tế, như:', 'DeeDee Animation Studio is trusted by influential, industry-leading partners, both locally and internationally:'),
    }),
    await band({ title: L('GIẢI THƯỞNG', 'AWARDS AND ACHIEVEMENT'), image: '29172162b7b1d76aa4105c8b' }),
    await band({ title: L('ĐỘI NGŨ QUẢN LÝ', 'MANAGEMENT TEAM') }),
    await tiles('people', '4', [
      ['123bbade9e749d34addab3ca', L('Dang Hai Quang'), L('Founder/CEO')],
      ['2dbc40fdccb5d235de109121', L('Le Quynh Nhu'), L('Co-Founder/Studio Manager')],
      ['947c1989653a3afaea66bd4e', L('Doan Anh Kiet'), L('Co-Founder/Head Of Animation')],
      ['a048de6261d10adfa917dedf', L('Ha Huy Hoang'), L('Co-Founder/Art Director/ Animation Supervisor')],
      ['cf534697ee346e598afab7fd', L('Sylvain Grisollet'), L('Business Development Director')],
      ['c9fc36cba53443d731a9a906', L('Trinh Nguy'), L('Project Manager')],
      ['41281d9fcc69060f4501f05e', L('Do Thanh Trung'), L('Animation Director')],
    ]),
  ] },

  carrers: { title: L('Tuyển dụng', 'Careers'), blocks: async () => [
    block('PageHero', {
      look: 'cream', titleTop: L('BẠN ĐÃ SẴN SÀNG GIA NHẬP', 'READY\nTO BE A PART OF'), titleBig: L('ĐỘI NGŨ DEEDEE', 'DEEDEE TEAM?'), titleEnd: L('CHƯA?', ' '),
      imageId: await media('992df3adc9169ca292aecb4f', 'Nhân vật hoạt hình DeeDee'),
    }),
    block('Jobs', { title: L('CƠ HỘI VIỆC LÀM', 'CURRENT JOBS'), imageId: await media('16bc075e1ba7aeeec133e26d', 'Nhân vật hoạt hình DeeDee'), moreLabel: L('Xem thêm', 'See more') }),
    block('NewsList', { look: 'strip', source: 'activity', count: '3', titleTop: { vi: '' }, titleBig: L('HOẠT ĐỘNG', 'OUR ACTIVITIES'), moreLabel: L('Xem thêm', 'See more'), moreHref: L('/news', '/en/news') }),
  ] },

  service: { title: L('Dịch vụ', 'Services'), blocks: async () => [
    await band({
      tone: 'purple', textSize: 'large',
      text: L('DeeDee Animation Studio cung cấp dịch vụ sản xuất hoạt hình chất lượng cao với tất cả các khâu từ lên ý tưởng, concept, vẽ storyboard, diễn hoạt và cả hậu kỳ.', 'DeeDee Animation studio offers high-quality animation production services from concept and storyboard to animation and postproduction.'),
    }),
    await tiles('articles', '3', [
      ['e2543dc625ef0c0787e188ef', L('SÁNG TẠO', 'TRULY CREATIVE SERVICES'), L(
        'Tại DeeDee Studio, chúng tôi kiên định với cam kết lấy sự sáng tạo làm một trong các nền tảng cho phong cách làm việc của mình, cũng là yếu tố khiến khách hàng ngạc nhiên và đánh giá cao khi làm việc với chúng tôi. Chúng tôi không ngừng phấn đấu vượt ra khỏi vùng an toàn và thử nghiệm các kỹ thuật mới, thúc đẩy sự sáng tạo của bản thân lên mức cao nhất. Nhờ đó các sản phẩm của DeeDee Studio luôn khiến khách hàng vô cùng hài lòng.',
        'DeeDee Animation Studio is recognized by its partners as a truly artistic and creative studio. Our team of passionate and experienced storytellers, artists, and animators bring your stories to life like no others. We love drawing and taking part into the creative process to help our partners get the best of their animated projects.',
      )],
      ['c0a667afc43815a4d80dfe0c', L('QUY TRÌNH SẢN XUẤT CHUẨN QUỐC TẾ', 'INTERNATIONAL STANDARD PIPELINE'), L(
        'Tại DeeDee Studio, chúng tôi tuân thủ quy trình làm việc chuyên nghiệp nghiêm ngặt và hiệu quả cao. Quy trình này đã được áp dụng bởi các Studio uy tín trên thế giới và được chứng minh là hiệu quả và tối ưu (chi tiết các bạn có thể xem bên dưới). Đội ngũ lãnh đạo của chúng tôi, với kiến thức chuyên môn cao và sự nhiệt tình, luôn giám sát tỉ mỉ mỗi một khung hình, đảm bảo chất lượng đầu ra cao nhất.',
        'DeeDee’s management team communicates fluently in English and French ensuring straightforward and effective communication with our international partners. Our production pipeline aligns with international standards of quality and security, using up to date and compliant animation technology including Toon Boom Storyboard Pro, Toon Boom Harmony, Adobe After Effects and Clip Studio Paint.',
      )],
      ['445ac8a009d622d70027fdf3', L('KHẢ NĂNG QUẢN LÝ CHUYÊN NGHIỆP', 'EXCELLENT PROJECT MANAGEMENT'), L(
        'Chúng tôi tuân thủ quy trình kiểm soát chất lượng nội bộ nghiêm ngặt trong tất cả các khâu. Với tư duy coi chính đánh giá từ khách hàng cũng là một phần của quy trình sản xuất, khách hàng của chúng tôi cũng sẽ tham gia vào khâu đánh giá chất lượng theo từng giai đoạn cụ thể, thông qua các nền tảng đánh giá thời gian thực như Syncsketch, Ftrack.',
        'DeeDee’s excellent project management ensures that we are always meeting our partners’ most demanding requirements. We follow a strict internal quality insurance procedure at all stages of production. Our clients are also invited to review production assets in real time through collaborative platforms such as Syncsketch and Ftrack and be part of the process.',
      )],
    ]),
    await band({ title: L('TIỀN KỲ', 'PRE-PRODUCTION') }),
    await tiles('services', '3', [['fd47f6c3e84536b496e0ae4b', L('SCRIPT WRITING')], ['8f67744c16e9c5734ad8b162', L('STORYBOARD')], ['346f26deab1bb90937a6ffe1', L('DIALOGUE RECORDING')]]),
    await tiles('services', '2', [['97afc878228d55c5c9a6e814', L('CHARACTER DESIGN')], ['0e151bac8ab64f621900e9a4', L('VISUAL DEVELOPMENT')]]),
    await band({ title: L('SẢN XUẤT', 'PRODUCTION') }),
    await tiles('services', '3', [['f185abaa10b6fee84eae3b51', L('HAND-DRAWN ANIMATION')], ['52c2b5fb57643df3778b2bc8', L('CUT-OUT ANIMATION')], ['df6b23b0eb2f493ee5e3f927', L('HYBRID ANIMATION')]]),
    await band({ title: L('HẬU KỲ', 'POST-PRODUCTION') }),
    await tiles('services', '3', [['e59160092a0f86faded1ec9b', L('COMPOSITING')], ['ad0babb816d5183675b4a14f', L('SOUND DESIGN')], ['be8df158304c9e209352f191', L('EDITING')]]),
  ] },

  freefire: { title: L('Free Fire'), blocks: () => game('YT0BG5Q647E', L('FREE FIRE'), L(
    "'Free Fire' là một video quảng cáo dạng animation 2D mà DeeDee Animation Studio hợp tác sản xuất cùng Garena Vietnam vào năm 2019, nhằm mục đích quảng bá cho trò chơi di động Free Fire nhân dịp 2 năm tuổi.\n\nĐược thiết kế với phong cách hoạt hình đáng yêu và ngộ nghĩnh, người xem được các nhân vật giới thiệu qua những hướng dẫn cơ bản của trò chơi Free Fire.\n\nChỉ sau một tuần được trình chiếu, video đã đạt được hơn 3 triệu tổng lượt xem trên kênh YouTube.",
    "'Free Fire' is an animation commercial video that DeeDee Animation Studio produced for Garena Vietnam in 2019, for the promotion of the mobile game Free Fire.\n\nDesigned with a lovable and goofy animation style, the characters walk the audiences (new players) through the basic instructions of the mobile game Garena Free Fire.\n\nThe video accumulated over 3 million views on YouTube only after one week upon its release.",
  ), ['6577551e02095b59ba488c16', '17d04663daa641832c56448c', '4ca6260d1110454682b9e8f7', '31ceb5d35cef9cc4c4ed50f2']) },

  freefirehack: { title: L('Nên làm gì khi gặp hack?'), blocks: () => game('I8aDHqsLAGE', L('NÊN LÀM GÌ KHI GẶP HACK?'), L(
    'Cách đây 1 năm, nhà DeeDee có làm một chiếc clip “Free Fire là gì?” cho nhà phát hành game Garena.\n\nThật bất ngờ là tuy có phong cách chibi dễ thương khác hẳn với tính chất của một game bắn súng, nhưng clip đã được đón nhận nồng nhiệt khi được chuyển ngữ, phụ đề và đăng đồng loạt trên khắp các kênh của Garena Tây Ban Nha, Singapore, Thái Lan, Indonesia, Ấn Độ,…\n\nNăm nay, DeeDee lại tiếp tục sáng tạo một sản phẩm mới hài hước nữa cho Free Fire với tên gọi "Nên làm gì khi gặp hack?" với nội dung hướng dẫn người chơi các bước báo cáo hacker, đem lại môi trường vui chơi lành mạnh, công bằng cho các game thủ.',
  ), ['project-a6879a16d9abff76217f00a3', 'source-24b85ab129a6247c370254a0', 'project-15acb2adb2a1bee81433ce89', 'project-49c77faecf7f5b6780336ea7', 'project-2613b13c69a4e16b2f47b9b9', 'project-d95d6b55d9f3314086a01f26']) },

  // One long campaign page with effects of its own on the old site: here its words and pictures in the same order.
  'home-again': { title: L('Home Again'), blocks: async () => {
    const stills = ['3c5bbfecdbf037ae6417b83d', 'c42ca33e0dded2109f5c7e62', 'b7c5f82f239626654f570b62', '08d08bcfe149786bb2331193', 'dd1fc7627528179679d1b4c0', 'f9c9abfe418d2d9b272079ca', '247bc7351c4a10a825017f87', '46498e70670b40a19e2c85ee', 'd2f38269bd94db9f9656a774', 'a0990f295768415111cf445a', '89887b1ad09571c66326214b', '7ac726264c41425872b9fd55']
    const crew = ['77a75f0aeeb76c8f293ff020', 'fc90d70a0d10d808eb6ee0a5', '3e4fb753b1cf4dd6e45eadb4', '13497419e715dc396f81c44c', '5ecd7193cf9b5e770f0a85c6', '164f6da11169732ce919599a', '713d2a2c3afb7e1a07dd865e', '33d92021c9663654184f4ae2', 'a8d401bf4de2c335482dd346', '2e60dd72bd0025f236c8141d', '546a4657b10ab5982cbe2ce1', '25e0013aebbdf7c8368f0386', '6be28cc5e70d42bd6f38f116', 'b3bd52b73aa67b3a60917ccb']
    return [
      block('Video', { videoId: await media('e9a70b01968777312635b7d3', 'Home Again'), posterId: await media('76a2f1b2bb18d10c97e88dbc', 'Home Again'), mode: 'ambient' }),
      await band({ title: L('Home Again'), text: L('A film by DeeDee Animation Studio') }),
      await band({ textSize: 'large', text: L('"Going to the battlefield without regretting the prime of life"\n\nIn 1971\n\n10,000 Hanoi students enlisted in the army and marched to the Binh-Tri-Thien front.') }),
      await band({ tone: 'cream', text: L('"I’m making this film for my grandfather and the dwindling generation of veterans, before time runs out for them to pass down their war stories."\n\nLinh Hoang, Scriptwriter'), image: 'd9cba9b2b73f75d0223854ef' }),
      await band({ title: L('"But Home Again is not just about the war…"'), text: L('“Set against the backdrop of the war, I would like to deep dive into the inner thoughts of a young man heading to the battlefield with a haunting thought still weighing on his mind.”\n\nKiet Doan, Director') }),
      await band({ tone: 'purple', title: L('Teaser'), text: L('Home Again to unfulfilled dreams') }),
      await film('7uXQwzZ8Tb4', 'c42ca33e0dded2109f5c7e62'),
      await tiles('stills', '4', stills.map((s) => [s])),
      await band({ title: L('Animation'), image: '97233ba9fd886ecf45a65f82', text: L('The film is entirely hand-drawn, a deliberate choice to let our team of animators fully express their artistry especially in dynamic, expressive action scenes. The character designs are intentionally simple yet rooted in Vietnamese identity, allowing personality and culture to shine through movements and expressions.\n\nWe dedicated an entire year to hand-drawing the whole 8 minutes\n\nOne of the scenes was in the making for nearly 6 month') }),
      await band({ title: L('Background'), image: '821c1522aaeef03a3dc1f7a5', text: L('The backgrounds are rendered in a realistic style, deeply inspired by the textures of post-war Vietnam: the yellow-stained walls of old houses, narrow alleyways lined with memories, the distant calls of street vendors, the morning routines of elders in the park. These are not just backdrops- they are emotional landscapes.\n\nChoosing a challenging artistic route, the film features gouache-inspired backgrounds that require a profound understanding of color and a wealth of traditional handcrafting techniques\n\nThe artists went on many field trips to capture the most realistic and relatable details for every single frame') }),
      await band({ tone: 'cream', title: L('Achievements'), text: L('The film was honored at several domestic & international film festivals\n\nSilver Lotus Award, 24th Vietnam Film Festival, 2025\n\nBest Director\n\nBest Animator\n\nSilver Kite Awards, Kite Awards\n\nThe Animated Thrills and Chills, Annecy Festival, 2026') }),
      await band({ title: L('The team'), text: L('With a proven track record of delivering high-quality animation across acclaimed feature films and projects featuring globally recognized brands and characters of Marvel, DC Comics, and Disney, DeeDee Animation Studio has established itself as one of Vietnam’s leading 2D animation studios. Beyond fostering long-term partnerships with international clients and producing animated advertising campaigns for major domestic brands, DeeDee has also built a distinctive creative identity through original IP-driven projects. These works have earned prestigious accolades, including the Vietnam Film Festival and the Golden Kite Awards, while also receiving recognition and awards at international film festivals.\n\nAt this year’s Annecy International Animation Film Festival, DeeDee Animation Studio is proud not only to participate in the Vietnam Pavilion but also to see its animated short film Home Again selected for The Animated Thrills and Chills program. This achievement marks a significant milestone in the studio’s journey to bring Vietnamese animation closer to global audiences and further showcase the creative potential of Vietnam’s animation industry on the international stage.') }),
      await tiles('stills', '2', crew.map((s) => [s])),
    ]
  } },

  'privacy-policy': { title: L('Chính sách quyền riêng tư', 'Privacy policy') },
  webinar: { title: L('Webinar') },
  'webinar-popular-types-animation': { title: L('Webinar') },
}

// ---- pages that are only text: read from the saved page, one shared look (.dd-words) ------------------------------
async function readWords(slug) {
  const browser = await chromium.launch({ channel: 'chrome' })
  // The saved pages carry live trackers: no scripts and nothing from the network.
  const context = await browser.newContext({ javaScriptEnabled: false })
  await context.route(/^https?:/, (route) => route.abort())
  const tab = await context.newPage()
  const read = async (file) => {
    // A file that only forwards to another address has no content of its own.
    if (!existsSync(file) || /http-equiv="?refresh/i.test(readFileSync(file, 'utf8').slice(0, 3000))) return null
    await tab.goto(`file://${file}`, { waitUntil: 'domcontentloaded' })
    return tab.evaluate(() => {
      const root = document.querySelector('#PAGES_CONTAINER') || document.querySelector('main') || document.body
      const items = []
      const seen = new Set()
      for (const el of root.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li')) {
        if (el.closest('header,footer,nav,noscript') || (el.matches('p') && el.closest('li'))) continue
        const text = el.textContent.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim()
        if (text && !seen.has(text)) items.push({ tag: el.tagName.toLowerCase(), text })
        seen.add(text)
      }
      return items
    })
  }
  const en = await read(path.join(old, 'en', slug, 'index.html'))
  const vi = (await read(path.join(old, slug, 'index.html'))) ?? en
  await browser.close()
  return vi && { vi, en: en ?? vi }
}
function wordsHtml(items) {
  const out = []
  let list = false
  let heading = 0
  for (const { tag, text } of items) {
    if (list && tag !== 'li') out.push('</ul>'), (list = false)
    if (tag === 'li') {
      if (!list) out.push('<ul>'), (list = true)
      out.push(`<li>${esc(text)}</li>`)
    } else if (tag === 'p') out.push(`<p>${esc(text)}</p>`)
    else out.push(heading++ ? `<h2>${esc(text)}</h2>` : `<h1>${esc(text)}</h1>`)
  }
  if (list) out.push('</ul>')
  return `<section class="dd-words">${out.join('')}</section>`
}

// ---- save ---------------------------------------------------------------------------------------------------------
let made = 0
for (const [slug, page] of Object.entries(PAGES)) {
  if (wanted.length && !wanted.includes(slug)) continue
  const found = (await call(`/api/pages?draft=true&depth=0&limit=1&where[slug][equals]=${slug}`, { token })).docs[0]
  if (found && !values.update) {
    console.log('đã có, bỏ qua:', slug)
    continue
  }
  let html
  if (page.blocks) {
    // Blocks hold both languages themselves.
    const both = (await page.blocks()).join('')
    html = { vi: both, en: both }
  } else {
    const words = await readWords(slug)
    if (!words) {
      console.log('web cũ không có nội dung:', slug)
      continue
    }
    html = { vi: wordsHtml(words.vi), en: wordsHtml(words.en) }
  }
  const id = found?.id ?? (await call('/api/pages/editor-new', { method: 'POST', token, json: { title: page.title.vi, slug, engine: 'grapes' } })).id
  // Half a new page would be skipped on the next run, so a failure removes it.
  try {
    if (!found) await call(`/api/pages/${id}?locale=en&draft=true`, { method: 'PATCH', token, json: { title: page.title.en } })
    for (const locale of ['vi', 'en']) {
      const { updatedAt } = await call(`/api/pages/${id}?draft=true&depth=0`, { token })
      await call(`/api/pages/${id}/design-save`, { method: 'POST', token, json: { locale, project: {}, html: html[locale], css: '', baseUpdatedAt: updatedAt, approve: true } })
    }
  } catch (error) {
    if (!found) await call(`/api/pages/${id}`, { method: 'DELETE', token })
    throw error
  }
  made++
  console.log(found ? 'đã cập nhật:' : 'đã tạo:', slug)
}
console.log(`${made} trang. Bấm "Đăng website" để đưa lên.`)
