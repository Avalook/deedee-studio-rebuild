// Shared sections of the secondary pages (contact, careers, studio, service, game pages). Each look exists once here;
// a page only picks the block and fills in words and pictures.
import { block } from '../frame'
import { localized, ref, select } from '../fields'
import { href, media, t } from '../lib/ctx'
import type { Localized } from '../types'
import { Img } from './media'

const L = (vi: string, en: string) => ({ vi, en })
const lines = (value: string) => value.split('\n').map((l) => l.trim()).filter(Boolean)

/** Opening section over a brush-edged backdrop: night street (contact) or cream (careers). */
export const PageHero = block('pagehero', {
  label: 'Page opening',
  fields: {
    look: select('Backdrop', [['street', 'Night street'], ['cream', 'Cream']]),
    titleTop: localized('Title, first part', true),
    titleBig: localized('Title, purple part'),
    titleEnd: localized('Title, last part'),
    buttons: { type: 'array', label: 'Buttons', arrayFields: { label: localized('Label'), href: localized('Link') }, getItemSummary: (i: { label?: Localized }) => i.label?.vi ?? 'Button' },
    note: localized('Small print', true),
    imageId: ref('image', 'Picture'),
  },
  defaultProps: { look: 'street', titleTop: L('LIÊN HỆ', 'CONTACT'), titleBig: L('CHÚNG TÔI', 'US'), titleEnd: L('', ''), buttons: [], note: L('', ''), imageId: '' },
  render: ({ look, titleTop, titleBig, titleEnd, buttons, note, imageId }, ctx) => {
    const tr = (v: Localized) => t(v, ctx.locale)
    return (
      <section className={`ph ph--${look === 'cream' ? 'cream' : 'street'}`}>
        <div className="ph__inner">
          <div className="ph__copy">
            <h1 className="ph__title"><span>{tr(titleTop)}</span> <span className="ph__accent">{tr(titleBig)}</span>{tr(titleEnd).trim() ? <> <span>{tr(titleEnd)}</span></> : null}</h1>
            {buttons?.length ? <p className="ph__buttons">{buttons.map((b: any, i: number) => <a key={i} className="ph__button" href={href(b.href, ctx.locale)}>{tr(b.label)}</a>)}</p> : null}
            {tr(note) ? <p className="ph__note">{tr(note)}</p> : null}
          </div>
          <Img ctx={ctx} id={imageId} className="ph__image" sizes="(min-width: 768px) 39vw, 68vw" eager />
        </div>
      </section>
    )
  },
})

/** Open positions. With none listed the button is greyed out, as on the live site. */
export const Jobs = block('jobs', {
  label: 'Open positions',
  fields: {
    title: localized('Title'),
    imageId: ref('image', 'Picture'),
    jobs: { type: 'array', label: 'Positions', arrayFields: { label: localized('Position'), href: localized('Link') }, getItemSummary: (i: { label?: Localized }) => i.label?.vi ?? 'Position' },
    moreLabel: localized('Button label'),
    moreHref: localized('Button link (empty: greyed out)'),
  },
  defaultProps: { title: L('CƠ HỘI VIỆC LÀM', 'CURRENT JOBS'), imageId: '', jobs: [], moreLabel: L('Xem thêm', 'See more'), moreHref: L('', '') },
  render: ({ title, imageId, jobs, moreLabel, moreHref }, ctx) => (
    <section className="jb">
      <h2 className="jb__title">{t(title, ctx.locale)}</h2>
      <Img ctx={ctx} id={imageId} className="jb__image" sizes="(min-width: 768px) 40vw, 63vw" />
      {jobs?.length ? <ul className="jb__list">{jobs.map((j: any, i: number) => <li key={i}><a href={href(j.href, ctx.locale)}>{t(j.label, ctx.locale)}</a></li>)}</ul> : null}
      {t(moreLabel, ctx.locale) ? (
        <p className="jb__foot">
          {t(moreHref, ctx.locale)
            ? <a className="jb__more btn" href={href(moreHref, ctx.locale)}>{t(moreLabel, ctx.locale)}</a>
            : <span className="jb__more btn btn--off">{t(moreLabel, ctx.locale)}</span>}
        </p>
      ) : null}
    </section>
  ),
})

/** A centred heading with words, on white, purple or lilac, and an optional picture across the page. */
export const Band = block('band', {
  label: 'Band: heading and words',
  fields: {
    tone: select('Background', [['white', 'White'], ['purple', 'Purple'], ['lilac', 'Lilac'], ['cream', 'Cream']]),
    title: localized('Title'),
    text: localized('Words (empty line: new paragraph)', true),
    textSize: select('Size of the words', [['normal', 'Normal'], ['large', 'Large and bold'], ['wide', 'Wide, both edges straight']]),
    logoLabel: localized('Word before the logo'),
    logoId: ref('image', 'Small logo'),
    imageId: ref('image', 'Picture across the page'),
  },
  defaultProps: { tone: 'white', title: L('', ''), text: L('', ''), textSize: 'normal', logoLabel: L('', ''), logoId: '', imageId: '' },
  render: ({ tone, title, text: words, textSize, logoLabel, logoId, imageId }, ctx) => (
    <section className={`bd bd--${tone}`}>
      {t(title, ctx.locale) ? <h2 className="bd__title">{t(title, ctx.locale)}</h2> : null}
      {media(ctx, logoId) ? <p className="bd__logo"><span>{t(logoLabel, ctx.locale)}</span><Img ctx={ctx} id={logoId} sizes="140px" /></p> : null}
      {t(words, ctx.locale) ? <div className={`bd__text bd__text--${textSize}`}>{t(words, ctx.locale).split(/\n\s*\n/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}</div> : null}
      <Img ctx={ctx} id={imageId} className="bd__image" />
    </section>
  ),
})

const WIDTHS: Record<string, string> = { '1': '100vw', '2': '50vw', '3': '33vw', '4': '25vw' }

/** Pictures side by side: people, services, stills. `look` decides where the words of a tile go. */
export const Tiles = block('tiles', {
  label: 'Picture tiles',
  fields: {
    look: select('Look', [['cards', 'Cut-out cards'], ['people', 'Photos with name'], ['services', 'Photos with label'], ['articles', 'Photo above words'], ['stills', 'Pictures only']]),
    titleTop: localized('Title, purple'),
    titleBig: localized('Title, pink'),
    columns: select('Per row', ['1', '2', '3', '4']),
    items: {
      type: 'array', label: 'Tiles',
      arrayFields: { imageId: ref('image', 'Picture'), label: localized('Name or label'), text: localized('Words', true) },
      getItemSummary: (i: { label?: Localized }, n?: number) => i.label?.vi || `Tile ${(n ?? 0) + 1}`,
    },
  },
  defaultProps: { look: 'cards', titleTop: L('', ''), titleBig: L('', ''), columns: '4', items: [] },
  render: ({ look, titleTop, titleBig, columns, items }, ctx) => {
    // The cut-out cards already carry their words in the picture.
    const picturesOnly = look === 'cards' || look === 'stills'
    return (
      <section className={`tl tl--${look}`}>
        {t(titleTop, ctx.locale) || t(titleBig, ctx.locale) ? (
          <h2 className="tl__title"><span>{t(titleTop, ctx.locale)}</span>{t(titleBig, ctx.locale) ? <> <span className="tl__pink">{t(titleBig, ctx.locale)}</span></> : null}</h2>
        ) : null}
        <ul className="tl__grid" style={{ ['--cols' as string]: Number(columns) || 4 }}>
          {(items ?? []).map((item: any, i: number) => {
            const label = t(item.label, ctx.locale)
            const words = lines(t(item.text, ctx.locale))
            return (
              <li key={i} className="tl__item">
                <Img ctx={ctx} id={item.imageId} className="tl__image" alt={picturesOnly ? [label, ...words].filter(Boolean).join(', ') || undefined : ''} sizes={`(min-width: 768px) ${WIDTHS[columns] ?? '33vw'}, 100vw`} />
                {!picturesOnly && (label || words.length) ? (
                  <div className="tl__words">{label ? <h3 className="tl__label">{label}</h3> : null}{words.map((w, n) => <p key={n} className="tl__text">{w}</p>)}</div>
                ) : null}
              </li>
            )
          })}
        </ul>
      </section>
    )
  },
})

/** Round pink button that floats up and down at the edge of the screen. */
export function FloatingButton({ label, to }: { label: string; to: string }) {
  return label ? <a className="fb" href={to}>{label}</a> : null
}
