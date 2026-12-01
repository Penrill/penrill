import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cyclicKey, incircleKey } from '@penrill/core/circleMarks'
import { createShapeItem } from '@penrill/core/shapeConvert'
import { evaluateShape } from '@penrill/core/shapeEval'
import { PAIR_COLORS } from '@penrill/core/tangents'
import type { ShapeGeometry, ShapeItem, Vec2 } from '@penrill/core/types'
import { deserializeBoard, serializeBoard } from '../src/board/engine/serialize.ts'

const shape = (geo: ShapeGeometry, kind: 'incircle' | 'circumcircle', pairColors?: Record<string, string>): ShapeItem => ({
  ...createShapeItem({ geo, constructions: [{ id: kind, kind }] }, { color: '#1e1e1e', size: 2, tool: 'pen' }, { id: 's', z: 1 }),
  ...(pairColors ? { pairColors } : {})
})
const coloured = (item: ShapeItem): { pts: Vec2[]; color?: string; glow?: boolean; thin?: boolean }[] =>
  evaluateShape(item).constructions.flatMap((c) => c.segments).filter((s) => !!s.color)
const len = (s: { pts: Vec2[] }): number => Math.hypot(s.pts[1][0] - s.pts[0][0], s.pts[1][1] - s.pts[0][1])

test('incircle of a triangle: both tangent segments from each vertex are equal and share a colour', () => {
  const tri = shape({ kind: 'triangle', ax: 0, ay: 0, bx: 300, by: 200, vertices: [[0, 200], [80, 0], [300, 200]] }, 'incircle')
  const main = coloured(tri).filter((s) => !s.thin)
  assert.equal(main.length, 6)
  const colours = new Set(main.map((s) => s.color))
  assert.equal(colours.size, 3)
  for (const c of colours) {
    const [a, b] = main.filter((s) => s.color === c)
    assert.ok(Math.abs(len(a) - len(b)) < 1e-6)
  }
  assert.equal(main[0].color, PAIR_COLORS[0])
  // A picked colour wins for that vertex only.
  const picked = coloured({ ...tri, pairColors: { [incircleKey('v0')]: '#e03131' } }).filter((s) => !s.thin)
  assert.equal(picked[0].color, '#e03131')
  assert.equal(picked[2].color, PAIR_COLORS[1])
})

test('incircle of a square and a regular hexagon touches every side; a rectangle\'s ellipse gets no marks', () => {
  assert.equal(coloured(shape({ kind: 'rectangle', ax: 0, ay: 0, bx: 200, by: 200 }, 'incircle')).filter((s) => !s.thin).length, 8)
  assert.equal(coloured(shape({ kind: 'hexagon', ax: 0, ay: 0, bx: 200, by: 200 }, 'incircle')).filter((s) => !s.thin).length, 12)
  assert.equal(coloured(shape({ kind: 'rectangle', ax: 0, ay: 0, bx: 300, by: 200 }, 'incircle')).length, 0)
})

test('circumcircle of a quadrilateral: opposite angles glow in one colour per pair and add up to 180°', () => {
  const rect = shape({ kind: 'rectangle', ax: 0, ay: 0, bx: 300, by: 200 }, 'circumcircle')
  const ev = evaluateShape(rect)
  const segs = coloured(rect)
  assert.ok(segs.length > 0 && segs.every((s) => s.glow))
  assert.equal(new Set(segs.map((s) => s.color)).size, 2)
  const degs = ev.constructions.flatMap((c) => c.texts ?? []).flatMap((t) => ('deg' in t ? [t.deg] : []))
  assert.equal(degs.length, 4)
  assert.ok(Math.abs(degs[0] + degs[1] - 180) < 1e-6)
  const picked = coloured({ ...rect, pairColors: { [cyclicKey('v1', 'v3')]: '#0c8599' } })
  assert.ok(picked.some((s) => s.color === '#0c8599'))
  // A triangle's circumcircle has no opposite angles.
  assert.equal(coloured(shape({ kind: 'triangle', ax: 0, ay: 0, bx: 300, by: 200 }, 'circumcircle')).length, 0)
})

test('picked circle-fact colours are saved as version 19', () => {
  const item = shape({ kind: 'rectangle', ax: 0, ay: 0, bx: 300, by: 200 }, 'circumcircle', { [cyclicKey('v0', 'v2')]: '#e03131' })
  const file = serializeBoard({ items: [item], background: 'dots', camera: { x: 0, y: 0, zoom: 1 } })
  assert.equal(file.version, 19)
  const back = deserializeBoard(JSON.parse(JSON.stringify(file))).items[0] as ShapeItem
  assert.deepEqual(back.pairColors, { 'cyc:v0|v2': '#e03131' })
})

test('letters go outside the corners, each corner size is written once and inside', async () => {
  const { shapeDisplay } = await import('@penrill/shape-editor/shapeDisplay')
  const rect: ShapeItem = {
    ...shape({ kind: 'rectangle', ax: 0, ay: 0, bx: 300, by: 150 }, 'circumcircle'),
    labels: { v0: 'A', v1: 'B', v2: 'C', v3: 'D' },
    angles: ['v0', 'v1', 'v2', 'v3']
  }
  const texts: { s: string; x: number; y: number }[] = []
  const walk = (p: { kind: string; children?: unknown[]; s?: string; x?: number; y?: number; halo?: unknown }): void => {
    if (p.kind === 'group') for (const c of p.children ?? []) walk(c as typeof p)
    else if (p.kind === 'text' && !p.halo) texts.push({ s: p.s!, x: p.x!, y: p.y! })
  }
  walk(shapeDisplay(rect, { unit: 'cm', unitLabel: 'cm', comma: false }) as never)
  const degs = texts.filter((t) => t.s === '90°')
  assert.equal(degs.length, 4)
  for (const d of degs) assert.ok(d.x > 0 && d.x < 300 && d.y > 0 && d.y < 150, `${d.x},${d.y} inside`)
  const letters = texts.filter((t) => /^[ABCD]$/.test(t.s))
  assert.equal(letters.length, 4)
  for (const l of letters) assert.ok(l.x < 0 || l.x > 300 || l.y < 0 || l.y > 150, `${l.s} outside`)
})
