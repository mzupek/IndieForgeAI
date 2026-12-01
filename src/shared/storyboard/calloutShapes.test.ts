/**
 * Callout layout geometry. Run: npx tsx src/shared/storyboard/calloutShapes.test.ts
 */
import { boxEdgePoint, hitTestCalloutBox, layoutCallout, tailWedge, wrapCalloutText } from './calloutShapes'

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}
const measure = (s: string) => s.length * 10

{
  const lines = wrapCalloutText('one two three four', 100, measure)
  assert(lines.join('|') === 'one two|three four', `wrap: ${lines.join('|')}`)
  assert(wrapCalloutText('a\nb', 1000, measure).length === 2, 'explicit newline')
  const hard = wrapCalloutText('abcdefghij', 40, measure)
  assert(hard.every((l) => measure(l) <= 40) && hard.join('') === 'abcdefghij', 'hard break long word')
  console.log('✓ wrap')
}

{
  const box = { x: 0, y: 0, w: 100, h: 50 }
  const right = boxEdgePoint(box, { x: 300, y: 25 })
  assert(right.x === 100 && right.y === 25, 'edge point right')
  const down = boxEdgePoint(box, { x: 50, y: 400 })
  assert(down.x === 50 && down.y === 50, 'edge point down')
  const ell = boxEdgePoint(box, { x: 50, y: 400 }, true)
  assert(Math.abs(ell.y - 50) < 1e-9, 'ellipse edge point down')
  console.log('✓ edge points')
}

{
  const base = { kind: 'bubble' as const, text: 'Hello there', canvasWidth: 960, canvasHeight: 540, measure, fontPx: 20 }
  const l = layoutCallout({ ...base, anchor: { x: 0.5, y: 0.2 }, tailTarget: { x: 0.3, y: 0.7 } })
  assert(Math.abs(l.box.x + l.box.w / 2 - 480) < 1e-9 && Math.abs(l.box.y + l.box.h / 2 - 108) < 1e-9, 'box centered on anchor')
  assert(!!l.tail, 'bubble has tail')
  const tip = l.tail!.tip
  assert(tip.y > l.box.y + l.box.h && tip.x < 480, 'tail points toward target (down-left)')
  assert(tip.y < 0.7 * 540, 'tail stops short of target')
  assert(hitTestCalloutBox(l.box, 480, 108), 'hit inside')
  assert(!hitTestCalloutBox(l.box, 10, 10), 'miss outside')

  const edge = layoutCallout({ ...base, anchor: { x: 1, y: 0 } })
  assert(edge.box.x + edge.box.w <= 960 + 1e-9 && edge.box.y >= 0, 'clamped on stage')
  const cap = layoutCallout({ ...base, kind: 'caption', anchor: { x: 0.5, y: 0.1 }, tailTarget: { x: 0.5, y: 0.9 } })
  assert(!cap.tail, 'caption has no tail')
  const inside = layoutCallout({ ...base, anchor: { x: 0.5, y: 0.2 }, tailTarget: { x: 0.5, y: 0.2 } })
  assert(!inside.tail, 'no tail when target is under the box')
  const [a, b] = tailWedge({ base: { x: 0, y: 0 }, tip: { x: 0, y: 10 } }, 5)
  assert(Math.abs(a.x - -5) < 1e-9 && Math.abs(b.x - 5) < 1e-9, 'wedge perpendicular')
  console.log('✓ layout, tails, clamping, hit test')
}
console.log('All callout shape tests passed')
