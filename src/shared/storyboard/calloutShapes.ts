/**
 * Geometry + 2D drawing for comic callouts on the storyboard stage.
 * DOM-free: drawing takes a minimal canvas-like context so this module
 * compiles under both the node and web tsconfigs and is unit-testable.
 */

import type { ShotCalloutKind } from '../types/assetPipeline'

export interface CalloutPoint {
  x: number
  y: number
}

/** Pixel-space box (top-left origin). */
export interface CalloutBox {
  x: number
  y: number
  w: number
  h: number
}

export interface CalloutLayout {
  kind: ShotCalloutKind
  box: CalloutBox
  lines: string[]
  fontPx: number
  lineHeight: number
  /** Tail base center on the box edge and tip, pixels. Absent for captions or no target. */
  tail?: { base: CalloutPoint; tip: CalloutPoint }
}

/** Subset of CanvasRenderingContext2D used here. */
export interface CalloutCtx {
  save(): void
  restore(): void
  beginPath(): void
  closePath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void
  arc(x: number, y: number, r: number, start: number, end: number): void
  ellipse(x: number, y: number, rx: number, ry: number, rotation: number, start: number, end: number): void
  rect(x: number, y: number, w: number, h: number): void
  fill(): void
  stroke(): void
  fillText(text: string, x: number, y: number): void
  setLineDash(segments: number[]): void
  measureText(text: string): { width: number }
  font: string
  fillStyle: unknown
  strokeStyle: unknown
  lineWidth: number
  globalAlpha: number
  textAlign: string
  textBaseline: string
}

export const CALLOUT_FILL: Record<ShotCalloutKind, string> = {
  bubble: '#ffffff',
  caption: '#fff3b0',
  thought: '#ffffff'
}
export const CALLOUT_INK = '#111111'
export const CALLOUT_SELECTED = '#FFC800'

/** Font size scales with stage height so callouts look the same at any canvas size. */
export function calloutFontPx(canvasHeight: number): number {
  return Math.max(11, Math.round(canvasHeight * 0.04))
}

/** Greedy word wrap; long words are hard-broken. Honors explicit newlines. */
export function wrapCalloutText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  for (const para of String(text).split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      out.push('')
      continue
    }
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate) <= maxWidth || !line) {
        if (!line && measure(word) > maxWidth) {
          let chunk = ''
          for (const ch of word) {
            if (chunk && measure(chunk + ch) > maxWidth) {
              out.push(chunk)
              chunk = ch
            } else chunk += ch
          }
          line = chunk
        } else {
          line = candidate
        }
      } else {
        out.push(line)
        line = word
      }
    }
    out.push(line)
  }
  return out
}

/** Point where the ray from the box center toward `target` leaves the box. */
export function boxEdgePoint(box: CalloutBox, target: CalloutPoint, elliptical = false): CalloutPoint {
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const dx = target.x - cx
  const dy = target.y - cy
  if (dx === 0 && dy === 0) return { x: cx, y: box.y + box.h }
  if (elliptical) {
    const rx = box.w / 2
    const ry = box.h / 2
    const t = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry))
    return { x: cx + dx * t, y: cy + dy * t }
  }
  const sx = dx !== 0 ? box.w / 2 / Math.abs(dx) : Infinity
  const sy = dy !== 0 ? box.h / 2 / Math.abs(dy) : Infinity
  const s = Math.min(sx, sy)
  return { x: cx + dx * s, y: cy + dy * s }
}

/**
 * Lay out a callout. `anchor` is normalized stage space (box center);
 * `tailTarget` is normalized stage space of the target layer (if any).
 * The box is clamped to stay on stage. Tails stop short of the target
 * (at most 70% of the gap, capped at 25% of stage height) so they do not
 * cover the character.
 */
export function layoutCallout(input: {
  kind: ShotCalloutKind
  text: string
  anchor: CalloutPoint
  tailTarget?: CalloutPoint
  canvasWidth: number
  canvasHeight: number
  measure: (s: string) => number
  fontPx?: number
}): CalloutLayout {
  const { kind, canvasWidth: W, canvasHeight: H } = input
  const fontPx = input.fontPx ?? calloutFontPx(H)
  const lineHeight = Math.round(fontPx * 1.25)
  const padX = Math.round(fontPx * (kind === 'thought' ? 1.4 : 0.8))
  const padY = Math.round(fontPx * (kind === 'thought' ? 0.9 : 0.5))
  const maxTextW = Math.max(fontPx * 4, W * (kind === 'caption' ? 0.5 : 0.36))
  const lines = wrapCalloutText(input.text || ' ', maxTextW, input.measure)
  const textW = Math.max(fontPx * 2, ...lines.map((l) => input.measure(l)))
  const w = Math.min(W, Math.ceil(textW + padX * 2))
  const h = Math.min(H, Math.ceil(lines.length * lineHeight + padY * 2))
  const cx = Math.min(W - w / 2, Math.max(w / 2, input.anchor.x * W))
  const cy = Math.min(H - h / 2, Math.max(h / 2, input.anchor.y * H))
  const box: CalloutBox = { x: cx - w / 2, y: cy - h / 2, w, h }

  let tail: CalloutLayout['tail']
  if (kind !== 'caption' && input.tailTarget) {
    const target = { x: input.tailTarget.x * W, y: input.tailTarget.y * H }
    const inside =
      target.x >= box.x && target.x <= box.x + box.w && target.y >= box.y && target.y <= box.y + box.h
    if (!inside) {
      const base = boxEdgePoint(box, target, kind === 'thought')
      const gap = Math.hypot(target.x - base.x, target.y - base.y)
      const len = Math.min(gap * 0.7, H * 0.25)
      const ux = (target.x - base.x) / (gap || 1)
      const uy = (target.y - base.y) / (gap || 1)
      tail = { base, tip: { x: base.x + ux * len, y: base.y + uy * len } }
    }
  }
  return { kind, box, lines, fontPx, lineHeight, tail }
}

export function hitTestCalloutBox(box: CalloutBox, x: number, y: number, slop = 0): boolean {
  return x >= box.x - slop && x <= box.x + box.w + slop && y >= box.y - slop && y <= box.y + box.h + slop
}

function roundedRectPath(ctx: CalloutCtx, b: CalloutBox, r: number): void {
  const rr = Math.min(r, b.w / 2, b.h / 2)
  ctx.moveTo(b.x + rr, b.y)
  ctx.lineTo(b.x + b.w - rr, b.y)
  ctx.quadraticCurveTo(b.x + b.w, b.y, b.x + b.w, b.y + rr)
  ctx.lineTo(b.x + b.w, b.y + b.h - rr)
  ctx.quadraticCurveTo(b.x + b.w, b.y + b.h, b.x + b.w - rr, b.y + b.h)
  ctx.lineTo(b.x + rr, b.y + b.h)
  ctx.quadraticCurveTo(b.x, b.y + b.h, b.x, b.y + b.h - rr)
  ctx.lineTo(b.x, b.y + rr)
  ctx.quadraticCurveTo(b.x, b.y, b.x + rr, b.y)
  ctx.closePath()
}

/** Tail wedge base corners: perpendicular to the tail direction, centered on `base`. */
export function tailWedge(tail: { base: CalloutPoint; tip: CalloutPoint }, halfWidth: number): [CalloutPoint, CalloutPoint] {
  const dx = tail.tip.x - tail.base.x
  const dy = tail.tip.y - tail.base.y
  const len = Math.hypot(dx, dy) || 1
  const px = (-dy / len) * halfWidth
  const py = (dx / len) * halfWidth
  // Pull the base slightly inside the box so the seam is hidden by the box fill.
  const ix = (-dx / len) * halfWidth
  const iy = (-dy / len) * halfWidth
  return [
    { x: tail.base.x + px + ix, y: tail.base.y + py + iy },
    { x: tail.base.x - px + ix, y: tail.base.y - py + iy }
  ]
}

/**
 * Draw one laid-out callout. `ink` colors text + outline; `selected` adds a
 * dashed highlight. Caller sets globalAlpha for ghosting.
 */
export function drawCallout(
  ctx: CalloutCtx,
  layout: CalloutLayout,
  opts: { fontFamily: string; ink?: string; fill?: string; selected?: boolean; error?: boolean }
): void {
  const ink = opts.ink || CALLOUT_INK
  const fill = opts.fill || CALLOUT_FILL[layout.kind]
  const { box, tail, kind, fontPx } = layout
  const stroke = Math.max(1.5, fontPx * 0.12)
  ctx.save()
  ctx.lineWidth = stroke
  ctx.strokeStyle = opts.error ? '#ff4d4d' : ink
  ctx.fillStyle = fill

  if (kind === 'bubble') {
    if (tail) {
      const [a, b] = tailWedge(tail, Math.max(6, fontPx * 0.55))
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(tail.tip.x, tail.tip.y)
      ctx.lineTo(b.x, b.y)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    ctx.beginPath()
    roundedRectPath(ctx, box, fontPx * 0.9)
    ctx.fill()
    ctx.stroke()
    if (tail) {
      // Re-fill the wedge without stroke to erase the box outline at the seam.
      const [a, b] = tailWedge(tail, Math.max(6, fontPx * 0.55) - stroke)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(tail.tip.x, tail.tip.y)
      ctx.lineTo(b.x, b.y)
      ctx.closePath()
      ctx.fill()
    }
  } else if (kind === 'thought') {
    const cx = box.x + box.w / 2
    const cy = box.y + box.h / 2
    ctx.beginPath()
    ctx.ellipse(cx, cy, box.w / 2, box.h / 2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    if (tail) {
      const steps = 3
      for (let i = 0; i < steps; i++) {
        const f = (i + 1) / (steps + 0.5)
        const x = tail.base.x + (tail.tip.x - tail.base.x) * f
        const y = tail.base.y + (tail.tip.y - tail.base.y) * f
        const r = Math.max(2.5, fontPx * (0.42 - i * 0.12))
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
    }
  } else {
    ctx.beginPath()
    ctx.rect(box.x, box.y, box.w, box.h)
    ctx.fill()
    ctx.stroke()
  }

  ctx.fillStyle = ink
  ctx.font = `${kind === 'caption' ? 'italic ' : ''}${fontPx}px ${opts.fontFamily}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const cx = box.x + box.w / 2
  const top = box.y + box.h / 2 - ((layout.lines.length - 1) * layout.lineHeight) / 2
  layout.lines.forEach((line, i) => ctx.fillText(line, cx, top + i * layout.lineHeight))

  if (opts.selected) {
    ctx.strokeStyle = CALLOUT_SELECTED
    ctx.lineWidth = 2
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    ctx.rect(box.x - 4, box.y - 4, box.w + 8, box.h + 8)
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.restore()
}
