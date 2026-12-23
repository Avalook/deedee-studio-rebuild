import { media, t, type Ctx } from '../lib/ctx'

type ImgProps = {
  ctx: Ctx
  id: string | undefined
  className?: string
  sizes?: string
  alt?: string
  eager?: boolean
}

/** Responsive image from the snapshot: width/height always set, srcset from variants, lazy unless eager. */
export function Img({ ctx, id, className, sizes = '100vw', alt, eager }: ImgProps) {
  const m = media(ctx, id)
  if (!m || m.kind !== 'image') return null
  const set = m.variants?.length
    ? [...m.variants, ...(m.width ? [{ url: m.url, width: m.width }] : [])].map((v) => `${encodeURI(v.url)} ${v.width}w`).join(', ')
    : undefined
  return (
    <img className={className} src={encodeURI(m.url)} srcSet={set} sizes={set ? sizes : undefined} width={m.width} height={m.height}
      alt={alt ?? t(m.alt, ctx.locale)} loading={eager ? 'eager' : 'lazy'} decoding="async" fetchPriority={eager ? 'high' : undefined} />
  )
}

// Same conditions as client.ts, which skips a video that already has its source.
const START_HERO =
  "if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&navigator.connection?.saveData!==true){const v=document.currentScript.previousElementSibling;v.src=v.dataset.src;v.preload='auto';v.muted=true;v.play().catch(()=>{})}"

/**
 * Muted looping background video: the poster is a real <img> under it (LCP), client.ts sets the source when the
 * video is on screen, pauses it off screen, and leaves the poster for reduced motion / data saver.
 */
export function BgVideo({ ctx, id, posterId, eager, playLabel = 'Play video', pauseLabel = 'Pause video', toggle = true }: {
  ctx: Ctx; id: string | undefined; posterId?: string; eager?: boolean; playLabel?: string; pauseLabel?: string; toggle?: boolean
}) {
  const video = media(ctx, id)
  const poster = posterId || video?.posterId
  return (
    <>
      <Img ctx={ctx} id={poster} className="dd-bg" alt="" eager={eager} />
      {video ? <video className="dd-bg" muted loop playsInline preload="none" data-src={encodeURI(video.url)} aria-hidden="true" tabIndex={-1} /> : null}
      {/* The hero video would otherwise queue behind every image: claim its connection while the page is parsed. */}
      {video && eager ? <script dangerouslySetInnerHTML={{ __html: START_HERO }} /> : null}
      {video && toggle ? (
        <button className="dd-video-toggle" type="button" hidden data-video-toggle data-play-label={playLabel} data-pause-label={pauseLabel} aria-label={pauseLabel}>
          <svg className="dd-icon-pause" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 4.5h4v15H6zm8 0h4v15h-4z" fill="currentColor" /></svg>
          <svg className="dd-icon-play" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor" /></svg>
        </button>
      ) : null}
    </>
  )
}

export function embedUrl(url: string | undefined): string {
  if (!url) return ''
  const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/)
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1`
  const list = url.match(/youtube\.com\/playlist\?list=([\w-]+)/)
  if (list) return `https://www.youtube-nocookie.com/embed/videoseries?list=${list[1]}&autoplay=1`
  const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/)
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}?autoplay=1`
  return ''
}

/** Third-party player loads only after a click (client.ts). Without JS the link opens the video. */
export function Embed({ url, title, posterId, ctx, play = 'Play video' }: { url: string; title: string; posterId?: string; ctx: Ctx; play?: string }) {
  const src = embedUrl(url)
  if (!src) return null
  return (
    <div className="dd-embed" data-embed={src} data-embed-title={title}>
      <Img ctx={ctx} id={posterId} alt="" sizes="(min-width: 1024px) 40vw, 100vw" />
      <a className="dd-embed__play" href={url} target="_blank" rel="noopener noreferrer" aria-label={`${play}: ${title}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5Z" /></svg>
      </a>
    </div>
  )
}
