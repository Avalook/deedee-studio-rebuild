// Site header and footer. Rendered by the Puck root, so editor and site show the same frame from settings.
import type { ReactNode } from 'react'
import { href, safeUrl, t, type Ctx } from '../lib/ctx'
import { Style } from '../frame'
import { css, FONTS } from '../lib/style'
import { Img } from './media'

export type RootProps = { header?: 'cream' | 'overlay' | 'overlay-desktop' | 'dark' | 'none'; darkPhone?: boolean; footer?: boolean; children?: ReactNode }

function tokenCss(ctx: Ctx) {
  const k = ctx.snapshot.settings.tokens
  const font = (name: string) => FONTS[name] ?? css(name, true)
  const rules = [
    ['--c-purple', css(k.colorPrimary, true)], ['--c-pink', css(k.colorAccent, true)], ['--c-text', css(k.colorText, true)],
    ['--c-cream', css(k.colorBg, true)], ['--f-head', font(k.fontHeading)], ['--f-body', font(k.fontBody)],
  ].filter(([, v]) => v).map(([n, v]) => `${n}:${v}`)
  return rules.length ? `.dd-page{${rules.join(';')}}` : ''
}

const UI = {
  vi: { menu: 'Mở menu', close: 'Đóng menu', language: 'ngôn ngữ', name: 'Tiếng Việt', footer: 'Menu chân trang', social: 'Mạng xã hội', skip: 'Chuyển đến nội dung chính' },
  en: { menu: 'Open menu', close: 'Close menu', language: 'language', name: 'English', footer: 'Footer menu', social: 'Social media', skip: 'Skip to main content' },
}

function navState(ctx: Ctx, target: string) {
  const path = ctx.path ?? ''
  if (!path) return { current: false, active: false }
  const home = ctx.locale === 'en' ? '/en/' : '/'
  const current = path === target
  // The old address of the careers page is still live next to the new one. Project pages mark no menu item.
  const alias = target.endsWith('/careers') && path === target.replace(/careers$/, 'carrers')
  return { current, active: current || alias || (target !== home && path.startsWith(`${target}/`)) }
}

function Header({ ctx, mode, darkPhone }: { ctx: Ctx; mode: string; darkPhone?: boolean }) {
  const { settings } = ctx.snapshot
  const other = ctx.locale === 'vi' ? 'en' : 'vi'
  const words = UI[ctx.locale]
  const switchHref = ctx.alternate ?? (other === 'en' ? '/en/' : '/')
  const cls = ['hdr', mode === 'overlay' && 'hdr--overlay', mode === 'overlay-desktop' && 'hdr--overlay-desktop', mode === 'dark' && 'hdr--dark-desktop', (darkPhone || mode === 'dark') && 'hdr--dark-phone'].filter(Boolean).join(' ')
  return (
    <header className={cls}>
      <div className="hdr__bar">
        <a className="hdr__brand" href={ctx.locale === 'en' ? '/en/' : '/'}><Img ctx={ctx} id={settings.logoId} alt={settings.siteName} sizes="146px" eager /></a>
        <button className="hdr__menu" type="button" aria-expanded="false" aria-controls="site-nav" aria-label={words.menu} data-close={words.close} data-menu-button><i /><i /><i /></button>
        <nav className="hdr__nav" id="site-nav" aria-label="Menu" data-nav>
          <ul className="hdr__list">
            {settings.nav.map((item, i) => {
              const to = href(item.href, ctx.locale)
              const state = navState(ctx, to)
              return <li key={i}><a className={`hdr__link${state.active ? ' hdr__link--active' : ''}`} href={to} aria-current={state.current ? 'page' : undefined}>{t(item.label, ctx.locale)}</a></li>
            })}
          </ul>
        </nav>
        <div className="hdr__langwrap">
          <button className="hdr__lang" type="button" aria-expanded="false" aria-controls="site-lang" aria-label={`${ctx.locale.toUpperCase()}, ${words.language}: ${words.name}`} data-lang-button>
            <span>{ctx.locale.toUpperCase()}</span>
            <svg className="hdr__chev" viewBox="0 0 9.283 4.898" aria-hidden="true"><path d="M4.641 4.898a.5.5 0 0 1-.343-.136L.158.864A.5.5 0 0 1 .842.136L4.64 3.712 8.44.136a.5.5 0 0 1 .686.729L4.984 4.762a.5.5 0 0 1-.343.136z" /></svg>
          </button>
          <ul className="hdr__langmenu" id="site-lang" hidden data-lang-menu>
            {(['vi', 'en'] as const).map((lang) => (
              <li key={lang}>
                {lang === ctx.locale
                  ? <span className="hdr__langlink hdr__langlink--current" aria-current="true">{UI[lang].name}</span>
                  : <a className="hdr__langlink" href={safeUrl(switchHref)} lang={lang} hrefLang={lang}>{UI[lang].name}</a>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </header>
  )
}

const ICONS = {
  phone: ['20 20 160 160', 'M159.449 180c-.634 0-1.26-.028-1.88-.084-23.876-2.589-47.047-10.815-67.108-23.8-18.6-11.798-34.717-27.886-46.564-46.495-13.03-20.074-21.274-43.307-23.811-67.147-1.027-11.366 7.334-21.371 18.631-22.39a20.688 20.688 0 0 1 1.839-.083h22.641c10.15 0 18.89 7.56 20.321 17.663a90.246 90.246 0 0 0 4.936 19.805c2.813 7.467.996 15.971-4.631 21.655l-6.441 6.426a114.027 114.027 0 0 0 36.943 36.871l6.414-6.404c5.713-5.642 14.238-7.457 21.73-4.642a90.695 90.695 0 0 0 19.778 4.916c10.37 1.462 17.968 10.383 17.747 20.778v22.335c.046 11.301-9.146 20.552-20.491 20.598z'],
  pin: ['41.5 20 117 160', 'M157.367 66.82c-3.105-14.146-10.205-25.614-21.1-34.083-14.606-11.356-31.093-15.144-48.998-11.261-10.993 2.385-20.647 7.708-28.696 15.821-8.462 8.531-13.882 18.86-16.109 30.7-1.122 5.953-1.262 11.473-.43 16.874.862 5.609 2.729 10.685 4.442 14.912 4.273 10.539 9.918 20.076 14.358 27.205 8.241 13.235 17.874 26.672 29.45 41.082l9.893 11.931 5.455-6.944c13.755-16.57 25.171-32.357 34.9-48.262 6.309-10.316 10.816-19.203 14.182-27.969 3.898-10.164 4.793-20.259 2.653-30.006zM100.03 99.135c-14.797.001-26.848-12.115-26.872-27.02-.023-14.812 11.962-26.911 26.717-26.972 14.805-.014 26.96 12.194 26.978 27.068.019 14.791-12.025 26.918-26.823 26.924z'],
  mail: ['29.5 43 141 114', 'M170.494 60.131C170.429 50.674 162.699 43 153.2 43H46.8c-9.499 0-17.229 7.674-17.296 17.25v79.5c0 9.512 7.761 17.25 17.3 17.25h106.4c9.539 0 17.3-7.738 17.3-17.25v-79.5zM46.8 51h106.4c4.458 0 8.191 3.138 9.09 7.309L100 101.749l-62.29-43.44C38.609 54.138 42.341 51 46.8 51zm106.4 98H46.8c-5.128 0-9.3-4.149-9.3-9.25V67.916l60.212 41.99a3.998 3.998 0 0 0 4.576 0l60.212-41.99v71.834c0 5.101-4.172 9.25-9.3 9.25z'],
} as const

function Footer({ ctx }: { ctx: Ctx }) {
  const { settings } = ctx.snapshot
  const words = UI[ctx.locale]
  // footerText: one line each. "©" = copyright, "@" = e-mail, "+84…" = phone, anything else = address.
  const lines = t(settings.footerText, ctx.locale).split('\n').map((l) => l.trim()).filter(Boolean)
  const copyright = lines.filter((l) => l.startsWith('©'))
  const contacts = lines.filter((l) => !l.startsWith('©'))
  return (
    <footer className="ft">
      <div className="ft-in">
        <div className="ft-top">
          <a className="ft-logo" href={ctx.locale === 'en' ? '/en/' : '/'} aria-label={`${settings.siteName} - Where Animation Exceeds Expectations`}>
            <span className="ft-logo-mark" /><span className="ft-sep" aria-hidden="true" /><span className="ft-logo-tag" />
          </a>
          <nav className="ft-nav" aria-label={words.footer}>
            <ul>{settings.nav.map((item, i) => {
              const to = href(item.href, ctx.locale)
              const state = navState(ctx, to)
              return <li key={i}><a className={state.active ? 'ft-active' : undefined} href={to} aria-current={state.current ? 'page' : undefined}>{t(item.label, ctx.locale)}</a></li>
            })}</ul>
          </nav>
        </div>
        <span className="ft-mascot" aria-hidden="true" />
        <address className="ft-contact">
          {contacts.map((line, i) => {
            const kind = line.includes('@') ? 'mail' : /^\(?\+/.test(line) ? 'phone' : 'pin'
            const [box, d] = ICONS[kind]
            return (
              <p key={i} className={`ft-row ft-${kind}`}>
                <svg viewBox={box} aria-hidden="true"><path d={d} /></svg>
                {kind === 'mail' ? <a href={`mailto:${line}`}>{line}</a> : kind === 'phone' ? <a href={`tel:${line.replace(/[^+\d]/g, '')}`}>{line}</a> : <span>{line}</span>}
              </p>
            )
          })}
        </address>
        <ul className="ft-social" aria-label={words.social}>
          {settings.social.map((s) => (
            <li key={s.label}><a href={safeUrl(s.href)} rel="noopener noreferrer" target="_blank" aria-label={s.label}><span className={`ft-icon ft-icon--${s.label.toLowerCase().replace(/[^a-z]/g, '')}`} /></a></li>
          ))}
        </ul>
        <p className="ft-copy">{copyright.join(' ')}</p>
        <p className="ft-privacy">{settings.footerLinks.map((l, i) => <a key={i} href={href(l.href, ctx.locale)}>{t(l.label, ctx.locale)}</a>)}</p>
      </div>
    </footer>
  )
}

export function Page({ ctx, header = 'cream', darkPhone, footer = true, children }: RootProps & { ctx: Ctx }) {
  return (
    <div className={`dd-page dd-page--${header}`}>
      <Style css={tokenCss(ctx)} />
      <a className="skip" href="#main">{UI[ctx.locale].skip}</a>
      {header === 'none' ? null : <Header ctx={ctx} mode={header} darkPhone={darkPhone} />}
      <main id="main">{children}</main>
      {footer ? <Footer ctx={ctx} /> : null}
    </div>
  )
}
