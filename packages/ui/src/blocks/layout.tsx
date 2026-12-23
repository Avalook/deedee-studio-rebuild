// Generic primitives: a non-developer composes new sections from these.
import { CanvasContext, block } from '../frame'
import { localized, ref, select, text, yesNo } from '../fields'
import { href, media, safeUrl, t } from '../lib/ctx'
import { css, safeId } from '../lib/style'
import { BgVideo, Embed, Img, embedUrl } from './media'

const slot = { type: 'slot' }
const color = (v: string) => css(v, true)

export const Section = block('section', {
  label: 'Section',
  fields: {
    background: text('Background color (#f8f9e9, #daccec…)'),
    imageId: ref('image', 'Background image'),
    videoId: ref('video', 'Background video'),
    overlay: text('Overlay color (e.g. rgba(0,0,0,.4))'),
    edge: select('Curved top edge (color of the section above)', [['', 'none'], ['#daccec', 'lilac'], ['#f8f9e9', 'cream']]),
    maxWidth: text('Content max width'),
    content: slot,
  },
  defaultProps: { background: '#f8f9e9', imageId: '', videoId: '', overlay: '', edge: '', maxWidth: '1264', content: [], design: { d: { padding: '80 24', gap: '24' }, m: { padding: '48 16' } } },
  css: ({ id, background, maxWidth }) => {
    const sel = `.dd-b.dd-x-${safeId(id)}`
    return `${color(background) ? `${sel}{background-color:${color(background)}}` : ''}${css(maxWidth) ? `${sel}>.dd-section__content{max-width:${css(maxWidth)}}` : ''}`
  },
  render: ({ imageId, videoId, overlay, edge, content: Content }, ctx) => (
    <>
      {media(ctx, videoId) ? <BgVideo ctx={ctx} id={videoId} posterId={imageId} /> : imageId ? <Img ctx={ctx} id={imageId} className="dd-bg" alt="" /> : null}
      {color(overlay) ? <div className="dd-overlay" style={{ background: color(overlay) }} /> : null}
      {color(edge) ? (
        <svg className="dd-edge" viewBox="0 0 1440 128" preserveAspectRatio="none" aria-hidden="true" style={{ fill: color(edge) }}>
          <path d="M0 0H1440V128L1424 83L1408 59L1392 42L1376 30L1360 22L1344 15L1328 11L1312 7L1296 5L1264 4L1216 3L1120 2L1104 1L928 1L832 2L784 3L752 4L704 5L672 6L640 7L608 8L576 10L544 11L512 12L480 14L448 15L416 17L384 19L352 20L320 22L288 24L256 26L224 29L192 31L160 33L128 36L112 37L96 39L80 43L64 48L48 56L32 67L16 83L0 108Z" />
        </svg>
      ) : null}
      <Content className="dd-section__content dd-gap" />
    </>
  ),
})

export const Grid = block('grid', {
  label: 'Columns / Grid',
  fields: {
    colsD: select('Columns (desktop)', ['1', '2', '3', '4']),
    colsT: select('Columns (tablet)', ['1', '2', '3', '4']),
    colsM: select('Columns (mobile)', ['1', '2', '3', '4']),
    valign: select('Vertical align', ['stretch', 'start', 'center', 'end']),
    content: slot,
  },
  defaultProps: { colsD: '2', colsT: '2', colsM: '1', valign: 'stretch', content: [], design: { d: { gap: '24' } } },
  css: ({ id, colsD, colsT, colsM, valign }) => {
    const sel = `.dd-x-${safeId(id)}>.dd-grid__content`
    const n = (v: string, d: number) => Math.min(4, Math.max(1, Number(v) || d))
    return `${sel}{grid-template-columns:repeat(${n(colsD, 2)},minmax(0,1fr));align-items:${css(valign, true) || 'stretch'}}`
      + `@media (max-width:1023.98px){${sel}{grid-template-columns:repeat(${n(colsT, 2)},minmax(0,1fr))}}`
      + `@media (max-width:767.98px){${sel}{grid-template-columns:repeat(${n(colsM, 1)},minmax(0,1fr))}}`
  },
  render: ({ content: Content }) => <Content className="dd-grid__content dd-gap" />,
})

export const Stack = block('stack', {
  label: 'Stack',
  fields: {
    direction: select('Direction', [['column', 'vertical'], ['row', 'horizontal']]),
    stackOnMobile: yesNo('Stack vertically on mobile'),
    justify: select('Justify', [['flex-start', 'start'], 'center', ['flex-end', 'end'], 'space-between']),
    items: select('Align items', ['stretch', ['flex-start', 'start'], 'center', ['flex-end', 'end']]),
    content: slot,
  },
  defaultProps: { direction: 'column', stackOnMobile: true, justify: 'flex-start', items: 'stretch', content: [], design: { d: { gap: '16' } } },
  css: ({ id, direction, stackOnMobile, justify, items }) => {
    const sel = `.dd-x-${safeId(id)}>.dd-stack__content`
    return `${sel}{flex-direction:${direction === 'row' ? 'row' : 'column'};justify-content:${css(justify, true)};align-items:${css(items, true)}}`
      + (direction === 'row' && stackOnMobile ? `@media (max-width:767.98px){${sel}{flex-direction:column}}` : '')
  },
  render: ({ content: Content }) => <Content className="dd-stack__content dd-gap" />,
})

export const Canvas = block('canvasbox', {
  label: 'Canvas (free layers)',
  fields: { background: text('Background color'), content: slot },
  defaultProps: { background: '', content: [], design: { d: { height: '520' }, m: { height: '420' } } },
  css: ({ id, background }) => (color(background) ? `.dd-b.dd-x-${safeId(id)}{background:${color(background)}}` : ''),
  render: ({ content: Content }) => (
    <CanvasContext.Provider value={true}>
      <Content className="dd-canvas" />
    </CanvasContext.Provider>
  ),
})

export const Heading = block('heading', {
  label: 'Heading',
  fields: {
    text: localized('Text', true),
    level: select('Level', ['1', '2', '3', '4']),
    tone: select('Style', [['pink', 'Section title (pink)'], ['purple', 'Sub title (purple)'], ['plain', 'Plain']]),
    uppercase: yesNo('Uppercase'),
  },
  defaultProps: { text: { vi: 'Tiêu đề', en: 'Heading' }, level: '2', tone: 'pink', uppercase: true },
  render: ({ text: value, level, tone, uppercase }, ctx) => {
    const Tag = `h${['1', '2', '3', '4'].includes(level) ? level : '2'}` as 'h2'
    return <Tag className={`dd-title dd-title--${tone}${uppercase ? ' dd-title--upper' : ''}`}>{t(value, ctx.locale)}</Tag>
  },
})

export const Text = block('text', {
  label: 'Text',
  fields: { text: localized('Text', true) },
  defaultProps: { text: { vi: 'Đoạn văn bản', en: 'Paragraph' } },
  render: ({ text: value }, ctx) => (
    <div className="dd-prose">{t(value, ctx.locale).split(/\n\s*\n/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}</div>
  ),
})

export const Image = block('image', {
  label: 'Image',
  fields: {
    imageId: ref('image', 'Image'),
    alt: localized('Alt text (empty: from media)'),
    ratio: text('Aspect ratio (16/9, 1, empty: natural)'),
    fit: select('Fit', ['cover', 'contain']),
    radius: text('Corner radius'),
    link: localized('Link'),
  },
  defaultProps: { imageId: '', ratio: '', fit: 'cover', radius: '0', link: { vi: '' } },
  css: ({ id, ratio, fit, radius }) => {
    const sel = `.dd-x-${safeId(id)}`
    const r = css(ratio, true)
    return `${sel} img{object-fit:${fit === 'contain' ? 'contain' : 'cover'};border-radius:${css(radius) || 0}${/^[\d./ ]+$/.test(r) ? `;aspect-ratio:${r}` : ''}}`
  },
  render: ({ imageId, alt, link }, ctx) => {
    const img = <Img ctx={ctx} id={imageId} alt={t(alt, ctx.locale) || undefined} sizes="(min-width: 768px) 50vw, 100vw" />
    if (!imageId) return <span className="dd-empty">Image: pick one in the panel</span>
    return t(link, ctx.locale) ? <a className="dd-image__link" href={href(link, ctx.locale)}>{img}</a> : img
  },
})

export const Button = block('button', {
  label: 'Button',
  fields: {
    label: localized('Label'),
    href: localized('Link'),
    variant: select('Style', [['white', 'White, purple shadow'], ['solid', 'Purple'], ['ghost', 'Outline']]),
  },
  defaultProps: { label: { vi: 'Xem thêm', en: 'See more' }, href: { vi: '/' }, variant: 'white' },
  render: ({ label, href: link, variant }, ctx) => <a className={`dd-btn dd-btn--${variant}`} href={href(link, ctx.locale)}>{t(label, ctx.locale)}</a>,
})

export const Video = block('video', {
  label: 'Video',
  fields: {
    videoId: ref('video', 'Uploaded video'),
    url: text('…or YouTube / Vimeo URL'),
    posterId: ref('image', 'Poster'),
    mode: select('Uploaded video plays', [['ambient', 'muted loop, automatically'], ['controls', 'with controls, on demand']]),
  },
  defaultProps: { videoId: '', url: '', posterId: '', mode: 'ambient' },
  render: ({ videoId, url, posterId, mode }, ctx) => {
    const video = media(ctx, videoId)
    if (video && mode === 'controls') {
      const poster = media(ctx, posterId || video.posterId)
      return <video className="dd-video__player" controls playsInline preload="none" poster={poster?.url} src={encodeURI(video.url)} />
    }
    if (video) return <div className="dd-video__ambient"><BgVideo ctx={ctx} id={videoId} posterId={posterId} /></div>
    if (embedUrl(url)) return <Embed ctx={ctx} url={safeUrl(url)} title="Video" posterId={posterId} />
    return <span className="dd-empty">Video: pick a file or paste a URL</span>
  },
})

export const Spacer = block('spacer', {
  label: 'Spacer',
  defaultProps: { design: { d: { height: '64' }, m: { height: '32' } } },
  render: () => null,
})
