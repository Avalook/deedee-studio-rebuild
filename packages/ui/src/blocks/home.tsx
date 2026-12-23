// Home page blocks. They reference media / projects / posts by id or query, never by copied titles or images.
import { block } from '../frame'
import { localized, ref, refList, select, text, yesNo } from '../fields'
import { CATEGORY_LABEL, href, pick, postPath, projectPath, sortedPosts, sortedProjects, t, type Ctx } from '../lib/ctx'
import type { Localized, Project } from '../types'
import { BgVideo, Img } from './media'

const L = (vi: string, en: string) => ({ vi, en })

export const Hero = block('hero', {
  label: 'Hero video',
  fields: {
    videoId: ref('video', 'Video'),
    posterId: ref('image', 'Poster (empty: the video poster)'),
    title: localized('Title (one line per row)', true),
    subtitle: localized('Line under the title'),
    buttons: { type: 'array', label: 'Buttons', arrayFields: { label: localized('Label'), href: localized('Link') }, getItemSummary: (i: { label?: Localized }) => i.label?.vi ?? 'Button' },
    playLabel: localized('Play button name'),
    pauseLabel: localized('Pause button name'),
    stripes: yesNo('Striped tint'),
  },
  defaultProps: { videoId: '', posterId: '', title: L('Direction.\nProduction.\nAnimation.', 'Direction.\nProduction.\nAnimation.'), subtitle: L('', ''), buttons: [], playLabel: L('Phát video', 'Play video'), pauseLabel: L('Tạm dừng video', 'Pause video'), stripes: true },
  render: ({ videoId, posterId, title, subtitle, buttons, playLabel, pauseLabel, stripes }, ctx) => (
    <section className="masthead">
      <BgVideo ctx={ctx} id={videoId} posterId={posterId} eager playLabel={t(playLabel, ctx.locale)} pauseLabel={t(pauseLabel, ctx.locale)} />
      {stripes ? <div className="masthead__tint" aria-hidden="true" /> : null}
      <div className="masthead__copy">
        <h1 className="masthead__title">{t(title, ctx.locale).split('\n').map((line, i) => <span key={i}>{line} </span>)}</h1>
        <p className="masthead__lead">{t(subtitle, ctx.locale)}</p>
        <div className="masthead__actions">
          {(buttons ?? []).map((b: any, i: number) => <a key={i} className="masthead__button" href={href(b.href, ctx.locale)}>{t(b.label, ctx.locale)}</a>)}
        </div>
      </div>
    </section>
  ),
})

export const Partners = block('partnersbox', {
  label: 'Partner logos',
  fields: { title: localized('Title'), seconds: text('Seconds per loop') },
  defaultProps: { title: L('ĐỐI TÁC', 'PARTNERS'), seconds: '90' },
  render: ({ title, seconds }, ctx) => {
    const logos = [...ctx.snapshot.partners].sort((a, b) => a.order - b.order)
    return (
      <section className="partners">
        <h2 className="partners__title">{t(title, ctx.locale)}</h2>
        <div className="partners__marquee" data-marquee>
          <ul className="partners__track" style={{ animationDuration: `${Number(seconds) || 90}s` }}>
            {[0, 1, 2].flatMap((copy) => logos.map((p) => {
              const m = ctx.snapshot.media[p.logoId]
              if (!m) return null
              const fit = Math.min(1, 80 / (m.height || 80))
              return (
                <li key={`${copy}-${p.id}`} className="partners__item" aria-hidden={copy ? true : undefined}>
                  <img src={encodeURI(m.url)} alt={copy ? '' : p.name} width={m.width} height={m.height} loading="lazy" decoding="async"
                    style={{ ['--w' as string]: Math.round((m.width || 80) * fit), ['--h' as string]: Math.round((m.height || 80) * fit) }} />
                </li>
              )
            }))}
          </ul>
        </div>
      </section>
    )
  },
})

/** Phrases listed in `accents` are purple inside the paragraph (as on the live site). */
function accented(value: string, accents: string[]) {
  const out: (string | { accent: string })[] = []
  let rest = value
  while (rest) {
    const hit = accents.map((phrase) => ({ phrase, at: rest.indexOf(phrase) })).filter((h) => h.phrase && h.at >= 0).sort((a, b) => a.at - b.at)[0]
    if (!hit) { out.push(rest); break }
    if (hit.at) out.push(rest.slice(0, hit.at))
    out.push({ accent: hit.phrase })
    rest = rest.slice(hit.at + hit.phrase.length)
  }
  return out.map((piece, i) => (typeof piece === 'string' ? piece : <span key={i} className="svc__accent">{piece.accent}</span>))
}

export const Services = block('services', {
  label: 'Areas of work (tiles)',
  fields: {
    titleTop: localized('Title, small line'),
    titleBig: localized('Title, big line'),
    text: localized('Intro', true),
    accents: { type: 'array', label: 'Purple phrases', arrayFields: { phrase: localized('Phrase') }, getItemSummary: (i: { phrase?: Localized }) => i.phrase?.vi ?? 'Phrase' },
    tiles: { type: 'array', label: 'Tiles', arrayFields: { label: localized('Label'), href: localized('Link'), imageId: ref('image', 'Tile art') }, getItemSummary: (i: { label?: Localized }) => i.label?.vi ?? 'Tile' },
  },
  defaultProps: { titleTop: L('Lĩnh vực', 'Area of'), titleBig: L('Hoạt động', 'Expertise'), text: L('', ''), accents: [], tiles: [] },
  render: ({ titleTop, titleBig, text: intro, accents, tiles }, ctx) => (
    <section className="dd-sec dd-sec--cream">
      <Edge color="var(--c-lilac)" phone />
      <div className="svc">
        <div className="svc__inner">
          <div className="svc__head">
            <h2 className="svc__title"><span className="svc__title-top">{t(titleTop, ctx.locale)}</span><span className="svc__title-big">{t(titleBig, ctx.locale)}</span></h2>
            <p className="svc__text">{accented(t(intro, ctx.locale), (accents ?? []).map((a: any) => t(a.phrase, ctx.locale)))}</p>
          </div>
          <ul className="svc__tiles">
            {(tiles ?? []).map((tile: any, i: number) => (
              <li key={i}>
                <a className="svc__tile" href={href(tile.href, ctx.locale)}>
                  <Img ctx={ctx} id={tile.imageId} alt="" sizes="(min-width: 1280px) 292px, (min-width: 760px) 21vw, 46vw" />
                  <span className="svc__label">{t(tile.label, ctx.locale)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  ),
})

export function Edge({ color, phone }: { color: string; phone?: boolean }) {
  return (
    <>
      <svg className="dd-edge dd-edge--wide" viewBox="0 0 1440 128" preserveAspectRatio="none" aria-hidden="true" style={{ fill: color }}>
        <path d="M0 0H1440V128L1424 83L1408 59L1392 42L1376 30L1360 22L1344 15L1328 11L1312 7L1296 5L1264 4L1216 3L1120 2L1104 1L928 1L832 2L784 3L752 4L704 5L672 6L640 7L608 8L576 10L544 11L512 12L480 14L448 15L416 17L384 19L352 20L320 22L288 24L256 26L224 29L192 31L160 33L128 36L112 37L96 39L80 43L64 48L48 56L32 67L16 83L0 108Z" />
      </svg>
      {phone ? (
        <svg className="dd-edge dd-edge--narrow" viewBox="0 0 375 36" preserveAspectRatio="none" aria-hidden="true" style={{ fill: color }}>
          <path d="M0 0H375V29L355 28L345 22L340 16L270 16L260 17L200 17L195 18L185 20L165 20L150 22L135 23L120 22L115 22L110 23L100 25L90 26L70 26L60 27L50 28L40 30L30 31L25 32L20 34L10 34L0 36Z" />
        </svg>
      ) : null}
    </>
  )
}

export function queryProjects(ctx: Ctx, source: string, refs: any[], category: string): Project[] {
  const all = sortedProjects(ctx)
  if (source === 'ids') return pick(all, refs)
  if (source === 'category') return all.filter((p) => p.category === category)
  return all.filter((p) => p.featured)
}

export const ProjectGrid = block('projects', {
  label: 'Project grid',
  fields: {
    titleBig: localized('Title, big line'),
    titleSmall: localized('Title, small line'),
    source: select('Which projects', [['featured', 'marked "featured"'], ['ids', 'chosen below'], ['category', 'by category']]),
    projects: refList('project', 'Project'),
    category: select('Category', [['series', 'Long-form'], ['tvc', 'Short-form (TVC)'], ['mv', 'Music video'], ['game', 'Games'], ['other', 'Originals']]),
    limit: text('How many'),
    moreLabel: localized('Button label'),
    moreHref: localized('Button link'),
  },
  defaultProps: { titleBig: L('Dự án', 'Featured'), titleSmall: L('tiêu biểu', 'Projects'), source: 'featured', projects: [], category: 'series', limit: '6', moreLabel: L('Xem thêm', 'See more'), moreHref: L('/our-work', '/en/our-work') },
  render: ({ titleBig, titleSmall, source, projects, category, limit, moreLabel, moreHref }, ctx) => (
    <section className="dd-sec dd-sec--lilac">
      <Edge color="var(--c-cream)" />
      <div className="prj">
        <div className="prj__inner">
          <h2 className="prj__title"><span className="prj__title-big">{t(titleBig, ctx.locale)}</span><span className="prj__title-top">{t(titleSmall, ctx.locale)}</span></h2>
          <ul className="prj__grid">
            {queryProjects(ctx, source, projects, category).slice(0, Number(limit) || 6).map((p) => (
              <li key={p.id}>
                <a className="prj__card" href={projectPath(p, ctx.locale)}>
                  <Img ctx={ctx} id={p.coverId} className="prj__thumb" alt={t(p.title, ctx.locale)} sizes="(min-width: 1024px) 31vw, (min-width: 700px) 46vw, 100vw" />
                  <h3 className="prj__name">{t(p.title, ctx.locale)}</h3>
                  <p className="prj__meta">{[t(p.summary, ctx.locale), CATEGORY_LABEL[p.category]].filter(Boolean).join(' | ')}</p>
                </a>
              </li>
            ))}
          </ul>
          {t(moreLabel, ctx.locale) ? <p className="prj__more-row"><a className="prj__more" href={href(moreHref, ctx.locale)}>{t(moreLabel, ctx.locale)}</a></p> : null}
        </div>
      </div>
    </section>
  ),
})

export const Awards = block('awards', {
  label: 'Awards (laurels)',
  fields: {
    titleTop: localized('Title, small line'),
    titleBig: localized('Title, big line'),
    items: {
      type: 'array', label: 'Laurels',
      arrayFields: { imageId: ref('image', 'Laurel (desktop)'), phoneImageId: ref('image', 'Laurel (phone)'), phoneOrder: text('Order on phones (empty: not shown)'), wide: yesNo('Show on desktop') },
      getItemSummary: (i: { imageId?: string }, n?: number) => i.imageId || `Laurel ${(n ?? 0) + 1}`,
    },
  },
  defaultProps: { titleTop: L('Giải thưởng &', 'Awards &'), titleBig: L('Thành tích', 'Achievements'), items: [] },
  render: ({ titleTop, titleBig, items }, ctx) => (
    <section className="aw">
      <h2 className="aw__title"><span className="aw__top">{t(titleTop, ctx.locale)}</span><span className="aw__bottom">{t(titleBig, ctx.locale)}</span></h2>
      <ul className="aw__grid">
        {(items ?? []).map((item: any, i: number) => {
          const phone = Number(item.phoneOrder) || 0
          return (
            <li key={i} className={['aw__item', !item.wide && 'aw__item--phone', !phone && 'aw__item--wide'].filter(Boolean).join(' ')} style={{ ['--phone-order' as string]: phone || 99 }}>
              {item.wide ? <Img ctx={ctx} id={item.imageId} className="aw__wide" sizes="20vw" /> : null}
              {phone ? <Img ctx={ctx} id={item.phoneImageId || item.imageId} className="aw__phone" sizes="33vw" /> : null}
            </li>
          )
        })}
      </ul>
    </section>
  ),
})

export const NewsList = block('news', {
  label: 'News cards',
  fields: {
    titleTop: localized('Title, small line'),
    titleBig: localized('Title, big line'),
    source: select('Which posts', [['latest', 'newest'], ['ids', 'chosen below']]),
    posts: refList('post', 'Post'),
    count: text('How many at first'),
    loadMore: yesNo('Button loads more here (otherwise it links)'),
    readLabel: localized('Card link word'),
    moreLabel: localized('Button label'),
    moreHref: localized('Button link'),
  },
  defaultProps: { titleTop: L('Tin tức &', 'News &'), titleBig: L('Hoạt động', 'Activities'), source: 'latest', posts: [], count: '3', loadMore: false, readLabel: L('Xem Nội Dung', 'Read more'), moreLabel: L('Xem thêm', 'See more'), moreHref: L('/news', '/en/news') },
  render: (props, ctx) => {
    const step = Number(props.count) || 3
    let posts = props.source === 'ids' ? pick(sortedPosts(ctx), props.posts) : sortedPosts(ctx)
    // With "load more" every card is in the HTML (images stay lazy); the script reveals them step by step.
    if (!props.loadMore || ctx.editing) posts = posts.slice(0, step)
    return (
      <section className="nw" data-filter={props.loadMore ? '' : undefined} data-step={props.loadMore ? step : undefined}>
        <h2 className="nw__title"><span className="nw__top">{t(props.titleTop, ctx.locale)}</span><span className="nw__bottom">{t(props.titleBig, ctx.locale)}</span></h2>
        <ul className="nw__grid">
          {posts.map((p) => (
            <li key={p.id} data-item={props.loadMore ? '' : undefined}>
              <a className="nw__card" href={postPath(p, ctx.locale)}>
                <Img ctx={ctx} id={p.coverId} className="nw__img" alt={t(p.title, ctx.locale)} sizes="(min-width: 750px) 31vw, 100vw" />
                <span className="nw__body">
                  <h3 className="nw__name" title={t(p.title, ctx.locale)}>{t(p.title, ctx.locale)}</h3>
                  <span className="nw__more" aria-hidden="true">{t(props.readLabel, ctx.locale)}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
        {t(props.moreLabel, ctx.locale) ? (
          <p className="nw__foot">
            {props.loadMore
              ? <button type="button" className="nw__button" data-more hidden>{t(props.moreLabel, ctx.locale)}</button>
              : <a className="nw__button" href={href(props.moreHref, ctx.locale)}>{t(props.moreLabel, ctx.locale)}</a>}
          </p>
        ) : null}
      </section>
    )
  },
})

export const Testimonials = block('testimonials', {
  label: 'Testimonials',
  fields: {
    titleTop: localized('Small line'),
    titleBig: localized('Heading'),
    quotes: refList('testimonial', 'Quote (empty: all)'),
    limit: text('How many (empty: all)'),
    moreLabel: localized('"Show more" word'),
    lessLabel: localized('"Show less" word'),
  },
  defaultProps: { titleTop: L('NIỀM TIN TỪ NHỮNG TÊN TUỔI LỚN', 'TRUSTED BY'), titleBig: L('TRONG NGÀNH HOẠT HÌNH', 'INDUSTRY LEADERS'), quotes: [], limit: '', moreLabel: L('Show More', 'Show More'), lessLabel: L('Show Less', 'Show Less') },
  render: ({ titleTop, titleBig, quotes, limit, moreLabel, lessLabel }, ctx) => {
    const all = [...ctx.snapshot.testimonials].sort((a, b) => a.order - b.order)
    let list = quotes?.some((q: any) => q.ref) ? pick(all, quotes) : all
    if (Number(limit)) list = list.slice(0, Number(limit))
    return (
      <section className="tm">
        {t(titleTop, ctx.locale) || t(titleBig, ctx.locale) ? (
          <h2 className="tm__title"><span className="tm__top">{t(titleTop, ctx.locale)}</span><span className="tm__bottom">{t(titleBig, ctx.locale)}</span></h2>
        ) : null}
        <ul className="tm-quotes" data-more-label={t(moreLabel, ctx.locale)} data-less-label={t(lessLabel, ctx.locale)}>
          {list.map((q) => (
            <li key={q.id} className="tm-quotes__item">
              <Img ctx={ctx} id={q.avatarId} className="tm-quotes__image" sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" />
              <figure className="tm-card">
                <svg className="tm-card__mark" viewBox="0 0 38.4 36.14" aria-hidden="true"><path d="M16.12 36.14H0L9.44 0h6.68Zm22.28 0H22.29L31.86 0h6.54Z" /></svg>
                <blockquote className="tm-card__quote"><p className="tm-card__text" data-clamp={ctx.editing ? '' : undefined}>{t(q.quote, ctx.locale)}</p></blockquote>
                <button className="tm-card__more" type="button" aria-expanded="false" hidden={!ctx.editing}>{t(moreLabel, ctx.locale)}</button>
                <figcaption className="tm-card__who"><cite className="tm-card__name">{q.author}</cite><span className="tm-card__role">{t(q.role, ctx.locale)}</span></figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </section>
    )
  },
})
