// Public-site interactions. No framework; safe to call once per page. Without it all content stays readable.

const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)]
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Phone menu and language switch: click to open, Esc / outside click / focus leaving closes. */
function disclosures() {
  const list: { button: HTMLElement; panel: HTMLElement; set: (open: boolean) => void }[] = []
  const add = (buttonSel: string, panelSel: string, useHidden: boolean) => {
    const button = document.querySelector<HTMLElement>(buttonSel)
    const panel = document.querySelector<HTMLElement>(panelSel)
    if (!button || !panel) return
    const isOpen = () => button.getAttribute('aria-expanded') === 'true'
    const label = button.getAttribute('aria-label') ?? ''
    const set = (open: boolean) => {
      button.setAttribute('aria-expanded', String(open))
      if (button.dataset.close) button.setAttribute('aria-label', open ? button.dataset.close : label)
      if (useHidden) panel.hidden = !open
      else panel.classList.toggle('open', open)
    }
    button.addEventListener('click', () => {
      const open = !isOpen()
      list.forEach((other) => other.set(false))
      set(open)
    })
    const leave = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null
      if (isOpen() && next && !button.contains(next) && !panel.contains(next)) set(false)
    }
    button.addEventListener('focusout', leave)
    panel.addEventListener('focusout', leave)
    list.push({ button, panel, set })
  }
  add('[data-menu-button]', '[data-nav]', false)
  add('[data-lang-button]', '[data-lang-menu]', true)
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    for (const d of list) {
      if (d.button.getAttribute('aria-expanded') !== 'true') continue
      d.set(false)
      d.button.focus()
    }
  })
  document.addEventListener('pointerdown', (event) => {
    const target = event.target as Node
    for (const d of list) if (!d.button.contains(target) && !d.panel.contains(target)) d.set(false)
  })
}

/** Muted loop videos: source set when first seen, paused off screen, never automatic with reduced motion / data saver. */
function videos() {
  const quiet = reducedMotion() || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true
  for (const video of $$<HTMLVideoElement>('video[data-src]')) {
    const host = video.parentElement!
    const toggle = host.querySelector<HTMLButtonElement>(':scope > [data-video-toggle]')
    let userPaused = quiet
    let visible = false
    const load = () => { if (!video.getAttribute('src')) video.src = video.dataset.src! }
    const sync = () => {
      if (!toggle) return
      const playing = !video.paused
      toggle.dataset.state = playing ? 'playing' : 'paused'
      toggle.setAttribute('aria-label', (playing ? toggle.dataset.pauseLabel : toggle.dataset.playLabel) ?? '')
    }
    const apply = () => {
      if (visible && !userPaused && !document.hidden) {
        load()
        video.play().catch(sync)
      } else video.pause()
    }
    // With no source yet the <video> is transparent over the poster image.
    video.addEventListener('play', sync)
    video.addEventListener('pause', sync)
    if (toggle) {
      toggle.hidden = false
      sync()
      toggle.addEventListener('click', () => {
        userPaused = !video.paused
        visible = true
        apply()
      })
    }
    const watch = () => new IntersectionObserver(([entry]) => { visible = entry!.isIntersecting; apply() }, { threshold: 0.05 }).observe(host)
    // After load, so the poster and fonts are not competing with the video.
    if (document.readyState === 'complete') watch()
    else addEventListener('load', watch, { once: true })
    document.addEventListener('visibilitychange', apply)
  }
}

/** Endless logo strip: 40 px a second whatever its length (the track holds three copies of the logos). */
function marquees() {
  for (const el of $$('[data-marquee]')) {
    const track = el.firstElementChild as HTMLElement
    const pace = () => { track.style.animationDuration = `${Math.round(track.scrollWidth / 3 / 40)}s` }
    pace()
    new ResizeObserver(pace).observe(track)
    new IntersectionObserver(([entry]) => el.toggleAttribute('data-offscreen', !entry!.isIntersecting)).observe(el)
  }
}

/**
 * [data-strip]: a row that moves on by one item every two seconds and never ends. At once on wide screens, gliding on
 * phones. It scrolls natively, so a finger or the keyboard can move it too, and it stands still meanwhile.
 */
function stripsOn() {
  if (reducedMotion()) return
  for (const strip of $$('[data-strip]')) {
    const items = [...strip.children] as HTMLElement[]
    if (items.length < 2) continue
    for (const item of items) {
      const copy = item.cloneNode(true) as HTMLElement
      copy.setAttribute('aria-hidden', 'true')
      strip.append(copy)
    }
    let visible = false
    let hover = false
    let touched = 0
    const step = () => items[1]!.offsetLeft - items[0]!.offsetLeft
    const glide = (from: number, to: number) => {
      const start = performance.now()
      const frame = (now: number) => {
        if (touched > start) return
        const p = Math.min(1, (now - start) / 800)
        strip.scrollLeft = from + (to - from) * (p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2)
        if (p < 1) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }
    new IntersectionObserver(([entry]) => { visible = entry!.isIntersecting }).observe(strip)
    strip.addEventListener('pointerenter', (event) => { hover = event.pointerType === 'mouse' })
    strip.addEventListener('pointerleave', () => { hover = false })
    for (const kind of ['pointerdown', 'touchmove', 'wheel', 'keydown']) strip.addEventListener(kind, () => { touched = performance.now() }, { passive: true })
    setInterval(() => {
      if (!visible || hover || document.hidden || strip.contains(document.activeElement) || (touched && performance.now() - touched < 4000)) return
      const width = step()
      if (!width) return
      const loop = width * items.length
      // Second half = the copies: jump back by one whole round, which looks the same.
      if (strip.scrollLeft >= loop - 1) strip.scrollLeft -= loop
      const from = strip.scrollLeft
      const to = (Math.round(from / width) + 1) * width
      if (innerWidth < 750) glide(from, to)
      else strip.scrollLeft = to
    }, 2000)
  }
}

/** [data-gallery] a[data-lightbox]: pictures open large on top of the page. Without script the link opens the file. */
function lightboxes() {
  const galleries = $$('[data-gallery]')
  if (!galleries.length) return
  const en = document.documentElement.lang === 'en'
  const dialog = document.createElement('dialog')
  dialog.className = 'lb'
  dialog.setAttribute('aria-label', en ? 'Picture' : 'Xem ảnh')
  const button = (cls: string, label: string, sign: string) => `<button type="button" class="lb__${cls}" aria-label="${label}">${sign}</button>`
  const arrow = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`
  dialog.innerHTML = `<img class="lb__image" alt="">${button('close', en ? 'Close' : 'Đóng', arrow('M5 5l14 14M19 5L5 19'))}${button('prev', en ? 'Previous picture' : 'Ảnh trước', arrow('M15.5 4.5L8 12l7.5 7.5'))}${button('next', en ? 'Next picture' : 'Ảnh sau', arrow('M8.5 4.5L16 12l-7.5 7.5'))}<p class="lb__count" role="status"></p>`
  document.querySelector('.dd-page')!.append(dialog)
  const image = dialog.querySelector('img')!
  let links: HTMLAnchorElement[] = []
  let at = 0
  const show = (i: number) => {
    at = (i + links.length) % links.length
    image.src = links[at]!.href
    image.alt = links[at]!.querySelector('img')?.alt ?? ''
    dialog.querySelector('.lb__count')!.textContent = `${at + 1} / ${links.length}`
    for (const name of ['prev', 'next']) dialog.querySelector<HTMLElement>(`.lb__${name}`)!.hidden = links.length < 2
  }
  dialog.querySelector('.lb__prev')!.addEventListener('click', () => show(at - 1))
  dialog.querySelector('.lb__next')!.addEventListener('click', () => show(at + 1))
  dialog.querySelector('.lb__close')!.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') show(at - 1)
    if (event.key === 'ArrowRight') show(at + 1)
  })
  // The browser gives focus back to the picture that was clicked.
  dialog.addEventListener('close', () => image.removeAttribute('src'))
  for (const gallery of galleries) {
    const own = $$<HTMLAnchorElement>('a[data-lightbox]', gallery)
    own.forEach((link, i) => link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return
      event.preventDefault()
      links = own
      show(i)
      dialog.showModal()
    }))
  }
}

/**
 * Tabs, "see more" and page numbers. Markup: [data-filter][data-step] > [data-tab], [data-item][data-cats="a|b"],
 * and [data-more] (adds `step` items) or [data-pager] (shows one page of `step` items, filled with numbers here).
 * With data-query-tab the tab is ?tab=N (1-based); Back/Forward restore tab and how many are shown (history.state).
 */
function filters() {
  for (const root of $$('[data-filter]')) {
    const tabs = $$<HTMLButtonElement>('[data-tab]', root)
    const items = $$('[data-item]', root)
    const more = root.querySelector<HTMLButtonElement>('[data-more]')
    const pager = root.querySelector<HTMLElement>('[data-pager]')
    const step = Number(root.dataset.step) || 6
    const useQuery = root.hasAttribute('data-query-tab')
    let tab = 0
    // Position of the last item shown: grows with "see more", moves page by page with page numbers.
    let shown = step
    const pages = (total: number) => {
      const last = Math.ceil(total / step)
      const page = Math.min(shown / step, last)
      pager!.hidden = last < 2
      const link = (to: number, text: string, label: string, off = false) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.textContent = text
        b.setAttribute('aria-label', label)
        b.disabled = off
        if (text === String(page)) b.setAttribute('aria-current', 'page')
        b.addEventListener('click', () => {
          shown = to * step
          render()
          save(true)
          root.scrollIntoView()
          pager!.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true })
        })
        return b
      }
      const en = document.documentElement.lang === 'en'
      pager!.replaceChildren(
        link(1, '«', en ? 'First page' : 'Trang đầu', page <= 1),
        link(page - 1, '‹', en ? 'Previous page' : 'Trang trước', page <= 1),
        ...Array.from({ length: last }, (_, i) => link(i + 1, String(i + 1), `${en ? 'Page' : 'Trang'} ${i + 1}`)),
        link(page + 1, '›', en ? 'Next page' : 'Trang sau', page >= last),
        link(last, '»', en ? 'Last page' : 'Trang cuối', page >= last),
      )
    }

    const render = () => {
      const active = tabs[tab]?.dataset.tab ?? 'all'
      tabs.forEach((b, i) => { b.setAttribute('aria-selected', String(i === tab)); b.tabIndex = i === tab ? 0 : -1 })
      const matching = items.filter((item) => active === 'all' || (item.dataset.cats ?? '').split('|').includes(active))
      if (pager) shown = Math.max(step, Math.min(shown, Math.ceil(matching.length / step) * step))
      const visible = new Set(matching.slice(pager ? shown - step : 0, shown))
      items.forEach((item) => { item.hidden = !visible.has(item) })
      if (pager) pages(matching.length)
      if (more) more.hidden = matching.length <= shown
    }
    const save = (push: boolean) => {
      const url = new URL(location.href)
      if (useQuery && tabs.length) url.searchParams.set('tab', String(tab + 1))
      history[push ? 'pushState' : 'replaceState']({ ...history.state, ddFilter: { tab, shown } }, '', url)
    }
    const restore = () => {
      const state = history.state?.ddFilter
      const query = useQuery ? Number(new URLSearchParams(location.search).get('tab')) : 0
      tab = query >= 1 && query <= tabs.length ? query - 1 : 0
      shown = state && state.tab === tab ? state.shown : step
      render()
    }
    const select = (i: number) => {
      if (i === tab) return
      tab = i
      shown = step
      render()
      save(true)
    }
    tabs.forEach((button, i) => {
      button.addEventListener('click', () => select(i))
      button.addEventListener('keydown', (event) => {
        const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
        if (!delta) return
        const next = (i + delta + tabs.length) % tabs.length
        select(next)
        tabs[next]!.focus()
      })
    })
    more?.addEventListener('click', () => {
      shown += step
      render()
      // replaceState without touching the URL: "Back" from a project page returns to the same length.
      history.replaceState({ ...history.state, ddFilter: { tab, shown } }, '')
    })
    addEventListener('popstate', restore)
    restore()
  }
}

/** Two-line quotes with show more / less, only where text is actually cut. */
function quotes() {
  for (const list of $$('.tm-quotes')) {
    const { moreLabel = 'Show More', lessLabel = 'Show Less' } = list.dataset
    const cards = $$('.tm-card', list).map((card) => ({
      text: card.querySelector<HTMLElement>('.tm-card__text')!,
      button: card.querySelector<HTMLButtonElement>('.tm-card__more')!,
    }))
    const refresh = () => {
      for (const { text, button } of cards) {
        if (button.getAttribute('aria-expanded') === 'true') continue
        text.setAttribute('data-clamp', '')
        button.hidden = text.scrollHeight <= text.clientHeight + 1
        if (button.hidden) text.removeAttribute('data-clamp')
      }
    }
    for (const { text, button } of cards) {
      button.addEventListener('click', () => {
        const open = button.getAttribute('aria-expanded') !== 'true'
        button.setAttribute('aria-expanded', String(open))
        button.textContent = open ? lessLabel : moreLabel
        text.toggleAttribute('data-clamp', !open)
      })
    }
    refresh()
    new ResizeObserver(refresh).observe(list)
  }
}

/** YouTube / Vimeo load only on click. */
function embeds() {
  for (const box of $$('[data-embed]')) {
    box.querySelector('a')?.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return
      event.preventDefault()
      const frame = document.createElement('iframe')
      frame.src = box.dataset.embed!
      frame.title = box.dataset.embedTitle ?? 'Video'
      frame.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media'
      frame.allowFullscreen = true
      frame.referrerPolicy = 'strict-origin-when-cross-origin'
      box.replaceChildren(frame)
      frame.focus()
    })
  }
}

/** JSON POST to settings.formEndpoint. "Sent" only on a 2xx response. */
function forms() {
  for (const form of $$<HTMLFormElement>('[data-contact-form]')) {
    const messages = JSON.parse(form.dataset.messages || '{}') as Record<string, string>
    const notice = form.querySelector<HTMLElement>('.cf__notice')!
    const button = form.querySelector<HTMLButtonElement>('.cf__submit')!
    const controls = $$<HTMLInputElement>('.cf__control', form)
    let sending = false
    const problem = (el: HTMLInputElement) => {
      const value = el.value.trim()
      if (!value) return el.required ? messages.required! : ''
      if (el.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return messages.email!
      // The label offers Telegram, so an @handle counts as well as a number.
      if (el.type === 'tel' && !/^([\d\s+().-]{6,}|@\w{4,32})$/.test(value)) return messages.phone!
      return ''
    }
    const check = (el: HTMLInputElement) => {
      const message = problem(el)
      el.setAttribute('aria-invalid', String(Boolean(message)))
      const slot = document.getElementById(`${el.id}-error`)
      if (slot) slot.textContent = message
      return !message
    }
    const say = (kind: 'wait' | 'ok' | 'error', message: string) => {
      notice.dataset.kind = kind
      notice.textContent = message
      notice.hidden = false
    }
    controls.forEach((el) => el.addEventListener('input', () => el.getAttribute('aria-invalid') === 'true' && check(el)))
    form.addEventListener('submit', async (event) => {
      event.preventDefault()
      if (sending) return
      notice.hidden = true
      const bad = controls.filter((el) => !check(el))
      if (bad.length) return bad[0]!.focus()
      const body = {
        form: form.dataset.form,
        locale: form.dataset.locale,
        page: location.pathname,
        company_site: (form.elements.namedItem('company_site') as HTMLInputElement)?.value ?? '',
        fields: Object.fromEntries(controls.map((el) => [el.name, el.value.trim()])),
      }
      sending = true
      button.setAttribute('aria-disabled', 'true')
      say('wait', messages.sending!)
      let ok = false
      let busy = false
      try {
        const endpoint = form.dataset.endpoint
        if (!endpoint) throw new Error('no endpoint')
        const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })
        ok = response.ok
        busy = response.status === 429
      } catch {
        ok = false
      }
      sending = false
      button.removeAttribute('aria-disabled')
      if (ok) form.reset()
      say(ok ? 'ok' : 'error', ok ? messages.sent! : busy ? messages.busy! : messages.failed!)
      notice.focus()
    })
    form.dataset.ready = ''
  }
}

/** Share row of an article: the links get this page's address, the last button copies it. */
function shares() {
  for (const row of $$('[data-share]')) {
    const address = location.origin + location.pathname
    for (const link of $$<HTMLAnchorElement>('a', row)) link.href += encodeURIComponent(address)
    const status = row.querySelector<HTMLElement>('[role="status"]')!
    const copy = row.querySelector('button')!
    // The clipboard exists on https and localhost only.
    copy.hidden = !navigator.clipboard
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(address).then(() => { status.textContent = status.dataset.done! }, () => { status.textContent = address })
      setTimeout(() => { status.textContent = '' }, 4000)
    })
    row.hidden = false
  }
}

let started = false
export function initSite() {
  if (started) return
  started = true
  disclosures()
  videos()
  marquees()
  stripsOn()
  lightboxes()
  filters()
  quotes()
  embeds()
  shares()
  forms()
}
