// Our-work page, project detail, article and contact form blocks.
import { block } from '../frame'
import { localized, ref, select, text, yesNo } from '../fields'
import { CATEGORY_LABEL, media, postPath, sortedPosts, sortedProjects, t, type Ctx } from '../lib/ctx'
import type { Localized, RichBlock } from '../types'
import { Edge, ProjectCard, TOPICS } from './home'
import { Embed, Img, embedUrl } from './media'
import { Rich } from './rich'

const L = (vi: string, en: string) => ({ vi, en })
const paragraphs = (value: string) => value.split(/\n\s*\n/).filter(Boolean)

export const WorkHero = block('workhero', {
  label: 'Our-work hero',
  fields: {
    highlight: localized('Highlighted word'),
    heading: localized('Title'),
    body: localized('Intro', true),
    bodyPhone: localized('Intro (phones)', true),
    backdropId: ref('image', 'Backdrop'),
    backdropPhoneId: ref('image', 'Backdrop (phones)'),
    laurels: { type: 'array', label: 'Laurels', arrayFields: { imageId: ref('image', 'Laurel') }, getItemSummary: (_: unknown, i?: number) => `Laurel ${(i ?? 0) + 1}` },
    buttonLabel: localized('Button label'),
  },
  defaultProps: { highlight: L('Lĩnh vực', 'Our'), heading: L('Hoạt động', 'Work'), body: L('', ''), bodyPhone: L('', ''), backdropId: '', backdropPhoneId: '', laurels: [], buttonLabel: L('Khám phá thêm', 'Check out our work') },
  render: (p, ctx) => {
    const wide = media(ctx, p.backdropId)
    const phone = media(ctx, p.backdropPhoneId)
    return (
      <section className="owh">
        {wide ? (
          <picture className="owh__bg">
            {phone ? <source media="(max-width: 767.98px)" srcSet={phone.url} width={phone.width} height={phone.height} /> : null}
            <img src={wide.url} alt="" width={wide.width} height={wide.height} fetchPriority="high" decoding="async" />
          </picture>
        ) : null}
        <div className="owh__inner">
          <h1 className="owh__title"><span className="owh__accent">{t(p.highlight, ctx.locale)}</span> <span>{t(p.heading, ctx.locale)}</span></h1>
          <ul className="owh__laurels">{(p.laurels ?? []).map((l: any, i: number) => <li key={i}><Img ctx={ctx} id={l.imageId} sizes="121px" eager /></li>)}</ul>
          <div className="owh__box">
            <div className="owh__text owh__text--wide">{paragraphs(t(p.body, ctx.locale)).map((x, i) => <p key={i}>{x}</p>)}</div>
            <div className="owh__text owh__text--phone">{paragraphs(t(p.bodyPhone, ctx.locale)).map((x, i) => <p key={i}>{x}</p>)}</div>
          </div>
          <a className="owh__button btn" href="#library">{t(p.buttonLabel, ctx.locale)}</a>
        </div>
      </section>
    )
  },
})

export const ProjectLibrary = block('library', {
  label: 'Project library (tabs)',
  fields: {
    title: localized('Title'),
    tabs: {
      type: 'array', label: 'Tabs (URL ?tab=1,2,3…)',
      arrayFields: {
        label: localized('Label'),
        category: select('Category', [['all', 'All'], ['other', 'Originals'], ['series', 'Long-form'], ['tvc', 'Short-form (with music videos)'], ['game', 'Games'], ['mv', 'Music videos only']]),
      },
      getItemSummary: (i: { label?: Localized }) => i.label?.vi ?? 'Tab',
    },
    step: text('Cards per "See more"'),
    moreLabel: localized('Button label'),
  },
  defaultProps: { title: L('Thư viện dự án', 'Gallery'), tabs: [{ label: L('Originals', 'Originals'), category: 'other' }, { label: L('Long-form', 'Long-form'), category: 'series' }, { label: L('Short-form', 'Short-form'), category: 'tvc' }, { label: L('Game', 'Game'), category: 'game' }], step: '6', moreLabel: L('Xem thêm', 'See more') },
  render: ({ title, tabs, step, moreLabel }, ctx) => {
    const size = Number(step) || 6
    const list = tabs ?? []
    const first = list[0]?.category ?? 'all'
    const matches = (category: string, tab: string) => tab === 'all' || tab === category || (tab === 'tvc' && category === 'mv')
    const all = sortedProjects(ctx)
    // The editor runs no script: show what a visitor sees first.
    const projects = ctx.editing ? all.filter((p) => matches(p.category, first)).slice(0, size) : all
    return (
      <section className="dd-sec dd-sec--lilac">
        <div className="owl" id="library" data-filter="" data-step={size} data-query-tab="">
          <h2 className="owl__title">{t(title, ctx.locale)}</h2>
          <div className="owl__tabs" role="tablist">
            {list.map((tab: any, i: number) => <button key={i} className="owl__tab" type="button" role="tab" data-tab={tab.category} aria-selected={i === 0}>{t(tab.label, ctx.locale)}</button>)}
          </div>
          <ul className="owl__grid">
            {projects.map((p) => (
              <li key={p.id} data-item="" data-cats={p.category === 'mv' ? 'mv|tvc' : p.category}>
                <ProjectCard ctx={ctx} project={p} library />
              </li>
            ))}
          </ul>
          <p className="owl__foot"><button className="owl__more btn" type="button" data-more hidden={!ctx.editing}>{t(moreLabel, ctx.locale)}</button></p>
        </div>
      </section>
    )
  },
})

function currentProject(ctx: Ctx) {
  return ctx.snapshot.projects.find((p) => p.id === ctx.currentProjectId) ?? (ctx.editing ? sortedProjects(ctx).find((p) => p.featured) : undefined)
}

export const ProjectDetail = block('projectdetail', {
  label: 'Project detail (template)',
  fields: { backLabel: localized('Back link'), galleryLabel: localized('Gallery heading'), playLabel: localized('Play button name') },
  defaultProps: { backLabel: L('Back', 'Back'), galleryLabel: L('Thư viện hình ảnh', 'Image gallery'), playLabel: L('Phát video', 'Play video') },
  render: ({ backLabel, galleryLabel, playLabel }, ctx) => {
    const p = currentProject(ctx)
    if (!p) return <span className="dd-empty">Project detail: shows the project of the page being rendered</span>
    const title = t(p.title, ctx.locale)
    const client = t(p.summary, ctx.locale)
    const body = (ctx.locale === 'en' ? p.body.en ?? p.body.vi : p.body.vi) as RichBlock[]
    const trailer = embedUrl(p.trailerUrl) ? p.trailerUrl! : ''
    // As on the live site: the credits are their own panel below the gallery.
    const at = body?.findIndex((b) => b.type === 'heading' && /^credits?$/i.test(b.text.trim())) ?? -1
    const intro = at < 0 ? body : body.slice(0, at)
    const credits = at < 0 ? [] : body.slice(at + 1)
    return (
      <div className="pt">
        <section className="pi">
          <a className="pi__back" href={ctx.locale === 'en' ? '/en/our-work' : '/our-work'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 4.5 8 12l7.5 7.5" /></svg>
            {t(backLabel, ctx.locale)}
          </a>
          <h1 className="pi__title">{title}</h1>
          <ul className="pi__chips">
            {client ? <li className="pi__chip pi__chip--client">{client}</li> : null}
            <li className="pi__chip">{CATEGORY_LABEL[p.category]}</li>
          </ul>
          <div className="pi__player">
            {trailer
              ? <Embed ctx={ctx} url={trailer} title={title} posterId={p.coverId} play={t(playLabel, ctx.locale)} />
              : <Img ctx={ctx} id={p.coverId} alt={title} sizes="(min-width: 1024px) 40vw, 100vw" eager />}
          </div>
        </section>
        {intro?.length ? <section className="pd"><div className="pd__card"><Rich blocks={intro} ctx={ctx} /></div></section> : null}
        {p.galleryIds.length ? (
          <section className="pg">
            <h2 className="pg__title">{t(galleryLabel, ctx.locale)}</h2>
            <ul className="pg__grid" data-gallery>
              {p.galleryIds.map((id) => {
                const m = media(ctx, id)
                return m ? <li key={id}><a className="pg__item" href={encodeURI(m.url)} data-lightbox><Img ctx={ctx} id={id} sizes="(min-width: 760px) 30vw, 46vw" /></a></li> : null
              })}
            </ul>
          </section>
        ) : null}
        {credits.length ? (
          <section className="dd-sec dd-sec--cream pc">
            <Edge color="var(--c-lilac)" />
            <h2 className="pg__title pc__title">Credit</h2>
            <div className="pd__card"><Rich blocks={credits} ctx={ctx} /></div>
          </section>
        ) : null}
      </div>
    )
  },
})

const SHARE: [string, string, string][] = [
  ['Facebook', 'https://www.facebook.com/sharer/sharer.php?u=', 'M14 8.5V6.6c0-.9.6-1.1 1-1.1h2.6V2h-3.5C10.900 2 9.700 4.300 9.700 6.200v2.300H7v3.700h2.700V22H14v-9.800h3l.5-3.700z'],
  ['X', 'https://x.com/intent/post?url=', 'M17.500 3h3.200l-7 8 8.200 10h-6.400l-5-6.100L4.700 21H1.500l7.500-8.500L1.100 3h6.600l4.500 5.600zm-1.100 16.100h1.800L6.700 4.800H4.800z'],
  ['LinkedIn', 'https://www.linkedin.com/sharing/share-offsite/?url=', 'M3 9h4v12H3zM5 3.200a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400zM9.500 9h3.800v1.700c.6-1 1.900-2 3.900-2 4 0 4.800 2.500 4.800 5.900V21h-4v-5.700c0-1.500 0-3.200-2-3.200s-2.400 1.500-2.400 3.100V21h-4.100z'],
]

export const PostArticle = block('article', {
  label: 'Article (template)',
  fields: { recentLabel: localized('"Recent posts" heading'), recentCount: text('Recent posts shown') },
  defaultProps: { recentLabel: L('Bài đăng gần đây', 'Recent Posts'), recentCount: '3' },
  render: ({ recentLabel, recentCount }, ctx) => {
    const posts = sortedPosts(ctx)
    const post = posts.find((p) => p.id === ctx.currentPostId) ?? (ctx.editing ? posts[0] : undefined)
    if (!post) return <span className="dd-empty">Article: shows the post of the page being rendered</span>
    const body = (ctx.locale === 'en' ? post.body.en ?? post.body.vi : post.body.vi) as RichBlock[]
    const recent = posts.filter((p) => p.id !== post.id).slice(0, Number(recentCount) || 0)
    const en = ctx.locale === 'en'
    const news = en ? '/en/news' : '/news'
    const topic = TOPICS.findIndex(([id]) => id === post.topic)
    return (
      <section className="dd-sec dd-sec--white">
        <article className="pa">
          <h1 className="pa__title">{t(post.title, ctx.locale)}</h1>
          <div className="pa__prose"><Rich blocks={body} ctx={ctx} sizes="(min-width: 800px) 740px, 100vw" /></div>
          {topic >= 0 ? <p className="pa__topic"><a href={`${news}?tab=${topic + 1}`}>{t(TOPICS[topic]![1], ctx.locale)}</a></p> : null}
          {/* client.ts fills in the address of the page and shows the row. */}
          <div className="pa__share" data-share hidden={!ctx.editing}>
            {SHARE.map(([name, address, d]) => (
              <a key={name} href={address} target="_blank" rel="noopener noreferrer" aria-label={en ? `Share on ${name}` : `Chia sẻ lên ${name}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg></a>
            ))}
            <button type="button" aria-label={en ? 'Copy link' : 'Chép đường dẫn'}><svg className="pa__link" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" /></svg></button>
            <span role="status" data-done={en ? 'Link copied' : 'Đã chép đường dẫn'} />
          </div>
        </article>
        {recent.length ? (
          <aside className="pr">
            <div className="pr__head"><h2>{t(recentLabel, ctx.locale)}</h2><a href={news}>{en ? 'See All' : 'Xem tất cả'}</a></div>
            <ul>
              {recent.map((p) => (
                <li key={p.id}>
                  <a href={postPath(p, ctx.locale)}>
                    <Img ctx={ctx} id={p.coverId} alt="" sizes="(min-width: 800px) 291px, 100vw" />
                    <span>{t(p.title, ctx.locale)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
      </section>
    )
  },
})

const field = (key: string, type: string, required: boolean, vi: string, en: string, autocomplete = '', optVi = '', optEn = '') =>
  ({ key, type, required, label: L(vi, en), autocomplete, options: L(optVi, optEn) })

const START_VI = 'Càng sớm càng tốt\nTrong 1 tháng\n1 - 3 tháng\n3 - 6 tháng\nTrên 6 tháng'
const START_EN = 'As soon as possible\nWithin 1 month\n1 - 3 months\n3 - 6 months\nMore than 6 months'

/** Fields of the live /contact-short-form. Keys are the ones the live site stores. */
export const SHORT_FORM_FIELDS = [
  field('ho_ten', 'text', true, 'Họ tên', 'Full name', 'name'),
  field('email_6a7e', 'email', true, 'Email', 'Email', 'email'),
  field('sdt_zalo_whats_app_telegram', 'tel', true, 'SĐT / Zalo / WhatsApp / Telegram', 'WhatsApp / Telegram / Phone number', 'tel'),
  field('website_linkedin', 'url', false, 'Website / Linkedin', 'Website / Linkedin', 'url'),
  field('loai_du_an_1', 'select', true, 'Loại dự án', 'Project type', '', 'Phim ngắn\nTVC / quảng cáo\nMV ca nhạc\nVideo giáo dục\nGame\nKhác', 'Short film\nTVC / commercial\nMusic video\nEducational video\nGame\nOther'),
  field('ngan_sach_du_kien', 'text', true, 'Ngân sách dự kiến', 'Tentative budget'),
  field('thoi_gian_du_kien_bat_dau_1', 'select', true, 'Thời gian dự kiến bắt đầu', 'Estimated start time', '', START_VI, START_EN),
  field('mo_ta_them_ve_du_an', 'textarea', false, 'Mô tả thêm về dự án', 'Message'),
]

export const ContactForm = block('contactform', {
  label: 'Contact form',
  fields: {
    formId: text('Form id sent with the message'),
    heading: localized('Page heading (screen readers)'),
    formFields: {
      type: 'array', label: 'Fields',
      arrayFields: {
        label: localized('Label'),
        key: text('Key in the message'),
        type: select('Type', ['text', 'email', 'tel', 'url', 'select', 'textarea']),
        required: yesNo('Required'),
        options: localized('Options (one per line)', true),
        autocomplete: text('Autofill hint'),
      },
      getItemSummary: (i: { label?: Localized }) => i.label?.vi ?? 'Field',
    },
    submit: localized('Send button'),
    consent: localized('Consent line (shown on phones)', true),
    choose: localized('Empty option'),
    msgRequired: localized('Error: required'),
    msgEmail: localized('Error: email'),
    msgPhone: localized('Error: phone'),
    msgSending: localized('While sending'),
    msgSent: localized('Success', true),
    msgFailed: localized('Failure', true),
  },
  defaultProps: {
    formId: 'contact-short-form',
    heading: L('Liên hệ về dự án phim ngắn', 'Short project inquiry'),
    formFields: SHORT_FORM_FIELDS,
    submit: L('Gửi đến DeeDee team', 'Send to DeeDee team'),
    consent: L('*** Bằng cách nhấp vào "Gửi đến DeeDee team", bạn đồng ý với Thỏa thuận người dùng, Chính sách quyền riêng tư và Chính sách cookie của chúng tôi.', '*** By clicking "Send to DeeDee team", you agree to our User Agreement, Privacy Policy, and Cookie Policy.'),
    choose: L('-- Chọn --', '-- Select --'),
    msgRequired: L('Vui lòng điền thông tin này.', 'This field is required.'),
    msgEmail: L('Email chưa đúng, ví dụ ten@congty.com.', 'Enter a valid email address, for example name@company.com.'),
    msgPhone: L('Chưa đúng: nhập số điện thoại hoặc tên Telegram dạng @ten.', 'Enter a phone number or a Telegram handle such as @name.'),
    msgSending: L('Đang gửi…', 'Sending…'),
    msgSent: L('Cảm ơn bạn! DeeDee đã nhận được thông tin và sẽ liên hệ sớm.', 'Thank you! DeeDee has received your message and will get back to you soon.'),
    msgFailed: L('Không gửi được. Vui lòng thử lại sau hoặc email contact@deedeestudio.net.', 'Could not send. Please try again later or email contact@deedeestudio.net.'),
  },
  render: (p, ctx) => {
    const tr = (v: Localized) => t(v, ctx.locale)
    const uid = `cf-${String(p.id).replace(/[^\w-]/g, '')}`
    const messages = { required: tr(p.msgRequired), email: tr(p.msgEmail), phone: tr(p.msgPhone), sending: tr(p.msgSending), sent: tr(p.msgSent), failed: tr(p.msgFailed), busy: tr(L('Bạn đã gửi quá nhiều lần. Vui lòng thử lại sau 10 phút.', 'Too many attempts. Please try again in 10 minutes.')) }
    return (
      <section className="dd-sec dd-sec--cream">
        <h1 className="sr-only">{tr(p.heading)}</h1>
        <div className="cf">
          <form className="cf__card" method="post" aria-label={tr(p.heading)} noValidate
            data-contact-form data-endpoint={ctx.snapshot.settings.formEndpoint} data-form={p.formId} data-locale={ctx.locale} data-messages={JSON.stringify(messages)}>
            {(p.formFields ?? []).map((f: any, i: number) => {
              const id = `${uid}-${f.key || i}`
              // A question added in the editor has no key: it is stored under its Vietnamese wording, the same in both
              // languages. The forms service knows a contact question by "email" or "sdt" in the name.
              const words = t(f.label, 'vi').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').slice(0, 50).replace(/^_|_$/g, '')
              const name = f.key || `${f.type === 'email' ? 'email_' : f.type === 'tel' ? 'sdt_' : ''}${words}_${i + 1}`
              const common = { id, name, required: Boolean(f.required), className: 'cf__control', 'aria-describedby': `${id}-error` }
              return (
                <div key={i} className="cf__field">
                  <label className="cf__label" htmlFor={id}>{tr(f.label)}{f.required ? <span aria-hidden="true"> *</span> : null}</label>
                  {f.type === 'select' ? (
                    <span className="cf__select">
                      <select {...common} defaultValue="">
                        <option value="">{tr(p.choose)}</option>
                        {tr(f.options).split('\n').filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </span>
                  ) : f.type === 'textarea' ? (
                    <textarea {...common} className="cf__control cf__control--area" rows={4} maxLength={4000} />
                  ) : (
                    <input {...common} type={f.type || 'text'} maxLength={300} autoComplete={f.autocomplete || 'off'} />
                  )}
                  <p className="cf__error" id={`${id}-error`} />
                </div>
              )
            })}
            <div className="cf__hp" aria-hidden="true"><label>Company site <input name="company_site" tabIndex={-1} autoComplete="off" /></label></div>
            <p className="cf__notice" role="status" tabIndex={-1} hidden />
            <button className="cf__submit" type="submit">{tr(p.submit)}</button>
          </form>
          <p className="cf__consent">{tr(p.consent)}</p>
        </div>
      </section>
    )
  },
})
