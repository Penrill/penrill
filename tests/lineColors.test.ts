// Colours of a triangle's bisectors, medians and altitudes. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONSTRUCTION_COLORS } from '@penrill/core/constructionColors'
import { createShapeItem, specToShapeData } from '@penrill/core/shapeConvert'
import { evaluateShape } from '@penrill/core/shapeEval'
import type { ShapeConstruction, ShapeItem, ShapeSpec } from '@penrill/core/types'
import { toggleConstruction, withShapeUpdate } from '@penrill/shape-editor/elements'
import { deserializeBoard, requiredVersion, serializeBoard } from '../src/board/engine/serialize'

const withConstructionColor = (item: ShapeItem, id: string, color: string): ShapeItem =>
  withShapeUpdate(item, { constructionColors: { ...item.constructionColors, [id]: color } })
const mk = (spec: ShapeSpec): ShapeItem =>
  createShapeItem(specToShapeData(spec), { color: '#1e1e1e', size: 2, tool: 'pen' }, { id: 's', z: 1 })
const LINES: ShapeConstruction[] = [
  { id: 'bis:v0', kind: 'bisector', from: 'v0' },
  { id: 'med:v1', kind: 'median', from: 'v1', toEdge: 'e2' },
  { id: 'alt:v2', kind: 'altitude', from: 'v2', toEdge: 'e0' }
]
const triangle = (): ShapeItem => LINES.reduce(toggleConstruction, mk({ kind: 'triangle', ax: 0, ay: 0, bx: 10, by: 8 }))
const colorsOf = (item: ShapeItem, id: string): (string | undefined)[] => {
  const c = evaluateShape(item).constructions.find((x) => x.id === id)!
  return [...c.segments.map((s) => s.color), ...(c.dots ?? []).map((d) => d.color)]
}

test('bisectors are blue, medians red and altitudes green by default', () => {
  const item = triangle()
  for (const c of LINES) {
    const colors = colorsOf(item, c.id)
    assert.ok(colors.length > 0)
    assert.ok(colors.every((x) => x === CONSTRUCTION_COLORS[c.kind as 'bisector' | 'median' | 'altitude']), c.id)
  }
})

test('a picked colour paints only that line', () => {
  const item = withConstructionColor(triangle(), 'med:v1', '#ff00ff')
  assert.ok(colorsOf(item, 'med:v1').every((x) => x === '#ff00ff'))
  assert.ok(colorsOf(item, 'bis:v0').every((x) => x === CONSTRUCTION_COLORS.bisector))
})

test('turning a line off drops its colour', () => {
  let item = withConstructionColor(triangle(), 'alt:v2', '#ff00ff')
  item = toggleConstruction(item, LINES[2])
  assert.equal(item.constructionColors, undefined)
})

test('other shapes keep their constructions in the shape colour', () => {
  const item = toggleConstruction(mk({ kind: 'parallelogram', ax: 0, ay: 0, bx: 10, by: 6 }), { id: 'alt:v0', kind: 'altitude', from: 'v0', toEdge: 'e2' })
  assert.ok(colorsOf(item, 'alt:v0').every((x) => x === undefined))
})

test('picked colours are saved and need format 17', () => {
  const plain = triangle()
  assert.ok(requiredVersion({ items: [plain], background: 'dots' }) < 17)
  const item = withConstructionColor(plain, 'bis:v0', '#123456')
  assert.equal(requiredVersion({ items: [item], background: 'dots' }), 17)
  const file = serializeBoard({ items: [item], background: 'dots', camera: { x: 0, y: 0, zoom: 1 } })
  const back = deserializeBoard(JSON.parse(JSON.stringify(file))).items[0] as ShapeItem
  assert.deepEqual(back.constructionColors, { 'bis:v0': '#123456' })
})
