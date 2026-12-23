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
    const set = (open: boolean) => {
      button.setAttribute('aria-expanded', String(open))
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

function marquees() {
  for (const el of $$('[data-marquee]')) {
    new IntersectionObserver(([entry]) => el.toggleAttribute('data-offscreen', !entry!.isIntersecting)).observe(el)
  }
}

/**
 * Tabs + "see more". Markup: [data-filter][data-step] > [data-tab], [data-item][data-cats="a|b"], [data-more].
 * With data-query-tab the tab is ?tab=N (1-based); Back/Forward restore tab and how many are shown (history.state).
 */
function filters() {
  for (const root of $$('[data-filter]')) {
    const tabs = $$<HTMLButtonElement>('[data-tab]', root)
    const items = $$('[data-item]', root)
    const more = root.querySelector<HTMLButtonElement>('[data-more]')
    const step = Number(root.dataset.step) || 6
    const useQuery = root.hasAttribute('data-query-tab')
    let tab = 0
    let shown = step

    const render = () => {
      const active = tabs[tab]?.dataset.tab ?? 'all'
      tabs.forEach((b, i) => { b.setAttribute('aria-selected', String(i === tab)); b.tabIndex = i === tab ? 0 : -1 })
      const matching = items.filter((item) => active === 'all' || (item.dataset.cats ?? '').split('|').includes(active))
      const visible = new Set(matching.slice(0, shown))
      items.forEach((item) => { item.hidden = !visible.has(item) })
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

let started = false
export function initSite() {
  if (started) return
  started = true
  disclosures()
  videos()
  marquees()
  filters()
  quotes()
  embeds()
  forms()
}
