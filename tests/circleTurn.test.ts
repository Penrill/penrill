import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createShapeItem } from '@penrill/core/shapeConvert'
import { evaluateShape } from '@penrill/core/shapeEval'
import type { ShapeConstruction, ShapeItem, Vec2 } from '@penrill/core/types'
import { availableWholeShapeActions, RADIUS_ANGLE, toggleConstructionBatch } from '@penrill/shape-editor/elements'
import { dragShapeItemHandle, shapeItemHandles } from '@penrill/shape-editor/handles'

const OPTS = { shift: false, ctrl: false, alt: false, snapTol: 1, gridStep: [24, 24] as [number, number] }
const circle = (constructions: ShapeConstruction[]): ShapeItem =>
  createShapeItem({ geo: { kind: 'ellipse', ax: -100, ay: -100, bx: 100, by: 100 }, constructions }, { color: '#1e1e1e', size: 2, tool: 'pen' }, { id: 'c', z: 1 })
const end = (item: ShapeItem, id: string): Vec2[] => evaluateShape(item).constructions.find((c) => c.id === id)!.segments[0].pts

test('a new radius points 45° away from the diameter, so both are seen', () => {
  let item = circle([])
  for (const id of ['diameter', 'radius']) {
    const act = availableWholeShapeActions(item).find((a) => a.id === id)!
    item = toggleConstructionBatch(item, act.constructions)
  }
  const r = item.constructions!.find((c) => c.kind === 'radius')!
  assert.equal('angle' in r && r.angle, RADIUS_ANGLE)
  const [, tip] = end(item, 'radius')
  assert.ok(Math.abs(tip[0] - 100 / Math.SQRT2) < 1e-6 && Math.abs(tip[1] + 100 / Math.SQRT2) < 1e-6)
})

test('dragging an end of the radius or diameter turns it round the centre', () => {
  const item = circle([{ id: 'radius', kind: 'radius', angle: RADIUS_ANGLE }, { id: 'diameter', kind: 'diameter' }])
  const ids = shapeItemHandles(item).filter((h) => h.id.startsWith('turn:')).map((h) => h.id)
  assert.deepEqual(ids.sort(), ['turn:diameter:1', 'turn:diameter:2', 'turn:radius:1'])
  // The radius end pulled straight down: it now points down, still from the centre to the circle.
  const down = dragShapeItemHandle(item, 'turn:radius:1', [0, 300], OPTS).item
  const [o, tip] = end(down, 'radius')
  assert.deepEqual(o, [0, 0])
  assert.ok(Math.abs(tip[0]) < 1e-6 && Math.abs(tip[1] - 100) < 1e-6)
  // The far end of the diameter pulled up: the diameter turns to vertical through the centre.
  const up = dragShapeItemHandle(item, 'turn:diameter:2', [0, -300], OPTS).item
  const [a, b] = end(up, 'diameter')
  assert.ok(Math.abs(a[0]) < 1e-6 && Math.abs(b[0]) < 1e-6 && Math.abs(a[1] + 100) < 1e-6 && Math.abs(b[1] - 100) < 1e-6)
  // Ctrl turns in steps of 15°.
  const snapped = dragShapeItemHandle(item, 'turn:radius:1', [100, 20], { ...OPTS, ctrl: true }).item
  const r = snapped.constructions!.find((c) => c.kind === 'radius')!
  assert.ok('angle' in r && Math.abs(r.angle! - Math.PI / 12) < 1e-9)
})

test('an old radius without an angle stays where it was', () => {
  const [, tip] = end(circle([{ id: 'radius', kind: 'radius' }]), 'radius')
  assert.deepEqual(tip, [100, 0])
})

test('the r = label goes round with the radius', async () => {
  const { shapeDisplay } = await import('@penrill/shape-editor/shapeDisplay')
  const label = (item: ShapeItem): { x: number; y: number } => {
    let at: { x: number; y: number } | null = null
    const walk = (p: { kind: string; children?: unknown[]; s?: string; x?: number; y?: number; halo?: unknown }): void => {
      if (p.kind === 'group') for (const c of p.children ?? []) walk(c as typeof p)
      else if (p.kind === 'text' && !p.halo && p.s?.startsWith('r = ')) at = { x: p.x!, y: p.y! }
    }
    walk(shapeDisplay(item, { unit: 'cm', unitLabel: 'cm', comma: false }) as never)
    return at!
  }
  const item: ShapeItem = { ...circle([{ id: 'radius', kind: 'radius', angle: RADIUS_ANGLE }]), lengths: ['radius'] }
  const before = label(item)
  assert.ok(before.x > 0 && before.y < 0)
  const after = label(dragShapeItemHandle(item, 'turn:radius:1', [-300, 300], OPTS).item)
  assert.ok(after.x < 0 && after.y > 0)
})
