// Every block is wrapped in one Frame: scoped <style>, the Puck drag ref, and (inside a Canvas) absolute position
// with drag/resize handles. All blocks are `inline`, so editor DOM and published DOM are the same.
import { createUsePuck, useGetPuck } from '@puckeditor/core'
import type { ComponentConfig, Fields } from '@puckeditor/core'
import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { designField, layerField, resolveRefs } from './fields'
import { bpForWidth, designCss, layerCss, safeId, type Design, type Layer } from './lib/style'
import { ctxOf, type Ctx } from './lib/ctx'

export const CanvasContext = createContext(false)

const useSelected = createUsePuck()

export const Style = ({ css }: { css: string }) => (css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null)

/**
 * Editor only. Drag the ✥ handle to move a layer, the corner handle to resize it. Writes x/y or w/h (in %) for
 * the breakpoint matching the preview width. The handles opt out of Puck's own drag the same way
 * registerOverlayPortal does (attribute + capture-phase stopPropagation), without importing the editor bundle.
 */
const HANDLE = 24

/**
 * Keeps both handles on the corners of their layer, in the top layer. The corners are clamped into the canvas, so a
 * layer that sticks out of the clipped canvas can still be grabbed. A frame loop is used because anything can move
 * the layer (typing, images loading, scrolling, the preview width).
 */
function useHandlePosition(move: RefObject<HTMLSpanElement | null>, size: RefObject<HTMLSpanElement | null>, selected: boolean) {
  useEffect(() => {
    const handles = [move.current, size.current]
    const el = handles[0]?.closest<HTMLElement>('.dd-b')
    const canvas = el?.closest<HTMLElement>('.dd-canvas')
    const win = el?.ownerDocument.defaultView
    if (!el || !canvas || !win) return
    let frame = 0
    const place = () => {
      const r = el.getBoundingClientRect()
      const c = canvas.getBoundingClientRect()
      const clamp = (v: number, from: number, to: number) => Math.max(from, Math.min(v, to - HANDLE))
      handles.forEach((handle, i) => {
        if (!handle?.isConnected) return
        // Hidden at this breakpoint: no handles.
        const shown = r.width > 0 || r.height > 0
        if (handle.matches(':popover-open') !== shown) handle.togglePopover(shown)
        let x = clamp(i ? r.right - HANDLE : r.left, c.left, c.right)
        const y = clamp(i ? r.bottom - HANDLE : r.top, c.top, c.bottom)
        // Layers often share a corner (every new one starts at the same spot), which would leave only the upper
        // handle reachable. Step aside from the handles of earlier layers: move to the right, resize to the left.
        const earlier = [...canvas.querySelectorAll<HTMLElement>(`:scope > .dd-b > .${handle.classList[1]}:popover-open`)]
        for (const other of earlier.slice(0, earlier.indexOf(handle))) {
          if (Math.abs(parseFloat(other.style.left) - x) < HANDLE && Math.abs(parseFloat(other.style.top) - y) < HANDLE) {
            x = parseFloat(other.style.left) + (i ? -1 : 1) * (HANDLE + 2)
          }
        }
        const left = `${Math.round(x)}px`
        const top = `${Math.round(y)}px`
        if (handle.style.left !== left) handle.style.left = left
        if (handle.style.top !== top) handle.style.top = top
      })
      frame = win.requestAnimationFrame(place)
    }
    // Later popovers stack on earlier ones: reopening puts the selected layer's handles above all others.
    if (selected) handles.forEach((handle) => handle?.matches(':popover-open') && handle.hidePopover())
    place()
    return () => win.cancelAnimationFrame(frame)
  }, [move, size, selected])
}

function Handles({ id }: { id: string }) {
  const getPuck = useGetPuck()
  const selected = useSelected((s) => s.selectedItem?.props.id === id)
  const move = useRef<HTMLSpanElement>(null)
  const size = useRef<HTMLSpanElement>(null)
  useHandlePosition(move, size, selected)

  useEffect(() => {
    const cleanups: (() => void)[] = []
    for (const [handle, mode] of [[move.current, 'move'], [size.current, 'size']] as const) {
      if (!handle) continue
      const doc = handle.ownerDocument
      const win = doc.defaultView!
      handle.setAttribute('data-puck-overlay-portal', 'true')
      const down = (e: PointerEvent) => {
        e.preventDefault()
        e.stopPropagation()
        const el = handle.closest<HTMLElement>('.dd-b')
        const canvas = el?.closest<HTMLElement>('.dd-canvas')
        if (!el || !canvas) return
        const box = canvas.getBoundingClientRect()
        const start = el.getBoundingClientRect()
        const snap = (n: number) => String(Math.round(n * 2) / 2)
        let next: Record<string, string> | null = null
        const onMove = (ev: PointerEvent) => {
          const dx = ev.clientX - e.clientX
          const dy = ev.clientY - e.clientY
          if (mode === 'move') {
            next = { x: snap(((start.left - box.left + dx) / box.width) * 100), y: snap(((start.top - box.top + dy) / box.height) * 100) }
            el.style.left = `${next.x}%`
            el.style.top = `${next.y}%`
          } else {
            next = { w: snap((Math.max(20, start.width + dx) / box.width) * 100), h: snap((Math.max(16, start.height + dy) / box.height) * 100) }
            el.style.width = `${next.w}%`
            el.style.height = `${next.h}%`
          }
        }
        const up = (ev: PointerEvent) => {
          win.removeEventListener('pointermove', onMove, true)
          win.removeEventListener('pointerup', up, true)
          win.removeEventListener('pointercancel', up, true)
          el.style.left = el.style.top = el.style.width = el.style.height = ''
          if (!next || ev.type === 'pointercancel') return
          const api = getPuck()
          const selector = api.getSelectorForId(id)
          const item = api.getItemById(id)
          if (!selector || !item) return
          const bp = bpForWidth(win.innerWidth)
          const layer: Layer = item.props.layer ?? {}
          api.dispatch({
            type: 'replace',
            destinationIndex: selector.index,
            destinationZone: selector.zone,
            data: { ...item, props: { ...item.props, layer: { ...layer, [bp]: { ...layer[bp], ...next } } } },
          })
        }
        // Window capture runs before anything Puck's drag library may stop further down.
        win.addEventListener('pointermove', onMove, true)
        win.addEventListener('pointerup', up, true)
        win.addEventListener('pointercancel', up, true)
      }
      // Capture phase on the handle: runs before Puck's listeners on the block element.
      const stop = (ev: Event) => ev.stopPropagation()
      handle.addEventListener('pointerdown', down, { capture: true })
      handle.addEventListener('click', stop, { capture: true })
      cleanups.push(() => {
        handle.removeEventListener('pointerdown', down, { capture: true })
        handle.removeEventListener('click', stop, { capture: true })
      })
    }
    return () => cleanups.forEach((fn) => fn())
  }, [id, getPuck])

  return (
    <>
      <span ref={move} popover="manual" className="dd-handle dd-handle--move" title="Drag to move" data-dd-handle="move">✥</span>
      <span ref={size} popover="manual" className="dd-handle dd-handle--size" title="Drag to resize" data-dd-handle="size">◢</span>
    </>
  )
}

type FrameProps = {
  type: string
  id: string
  design?: Design
  layer?: Layer
  puck: { dragRef: ((el: Element | null) => void) | null; isEditing: boolean }
  css?: string
  children: ReactNode
}

function Frame({ type, id, design, layer, puck, css: extra, children }: FrameProps) {
  const inCanvas = useContext(CanvasContext)
  const sid = safeId(id)
  return (
    <div ref={puck.dragRef ?? undefined} className={`dd-b dd-${type} dd-x-${sid}`}>
      <Style css={`${extra ?? ''}${inCanvas ? layerCss(id, layer) : ''}${designCss(id, design)}`} />
      <CanvasContext.Provider value={false}>{children}</CanvasContext.Provider>
      {inCanvas && puck.isEditing ? <Handles id={id} /> : null}
    </div>
  )
}

type BlockSpec = {
  label: string
  fields?: Record<string, any>
  defaultProps?: Record<string, any>
  /** Extra scoped CSS from the block's own props. */
  css?: (props: any) => string
  render: (props: any, ctx: Ctx) => ReactNode
}

export function block(type: string, spec: BlockSpec): ComponentConfig<any> {
  return {
    label: spec.label,
    inline: true,
    fields: { ...spec.fields, design: designField(), layer: layerField() } as Fields,
    defaultProps: spec.defaultProps,
    resolveFields: (_data, { fields, metadata, parent }) => {
      const resolved = resolveRefs(fields, ctxOf({ metadata })) as Record<string, any>
      // The position field only makes sense for children of a Canvas.
      if (parent?.type !== 'Canvas') {
        const { layer, ...rest } = resolved
        return rest as Fields
      }
      return { ...resolved, layer: layerField() } as Fields
    },
    render: ((props: any) => (
      <Frame type={type} id={props.id} design={props.design} layer={props.layer} puck={props.puck} css={spec.css?.(props)}>
        {spec.render(props, ctxOf(props.puck))}
      </Frame>
    )) as any,
  }
}
