// Ticks on equal sides and on the halves of a right triangle's hypotenuse. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createShapeItem, specToShapeData } from '@penrill/core/shapeConvert'
import { evaluateShape } from '@penrill/core/shapeEval'
import type { ShapeItem, ShapeSpec } from '@penrill/core/types'
import { toggleConstruction, withShapeUpdate } from '@penrill/shape-editor/elements'
import { equalMarks, equalSideGroups, hypotenuseHalves } from '@penrill/shape-editor/equalMarks'
import { deserializeBoard, requiredVersion, serializeBoard } from '../src/board/engine/serialize'

const mk = (spec: ShapeSpec): ShapeItem =>
  createShapeItem(specToShapeData(spec), { color: '#1e1e1e', size: 2, tool: 'pen' }, { id: 's', z: 1 })
const free = (pts: [number, number][]): ShapeItem => mk({ kind: 'triangle', ax: 0, ay: 0, bx: 10, by: 10, vertices: pts })
const marks = (item: ShapeItem) => equalMarks(item, evaluateShape(item))
const on = (item: ShapeItem): ShapeItem => withShapeUpdate(item, { equalSides: true })

test('off by default, nothing drawn', () => {
  assert.equal(marks(free([[0, 0], [10, 0], [5, 8]])).length, 0)
})

test('isosceles triangle: the two equal legs get one tick each', () => {
  const item = on(free([[0, 0], [10, 0], [5, 12]]))
  assert.equal(equalSideGroups(evaluateShape(item)).length, 1)
  assert.equal(marks(item).length, 2)
})

test('all sides equal: one tick on every side (square, regular hexagon)', () => {
  assert.equal(marks(on(mk({ kind: 'rectangle', ax: 0, ay: 0, bx: 10, by: 10 }))).length, 4)
  const hex = on(mk({ kind: 'hexagon', ax: 0, ay: 0, bx: 20, by: 20 }))
  assert.equal(equalSideGroups(evaluateShape(hex)).length, 1)
  assert.equal(marks(hex).length, 6)
})

test('two groups: one tick, then two (rectangle)', () => {
  const ev = evaluateShape(on(mk({ kind: 'rectangle', ax: 0, ay: 0, bx: 20, by: 10 })))
  assert.equal(equalSideGroups(ev).length, 2)
  assert.equal(marks(on(mk({ kind: 'rectangle', ax: 0, ay: 0, bx: 20, by: 10 }))).length, 2 * 1 + 2 * 2)
})

test('small differences still count as equal, big ones do not', () => {
  assert.equal(equalSideGroups(evaluateShape(free([[0, 0], [10, 0], [5.1, 12]]))).length, 1)
  assert.equal(equalSideGroups(evaluateShape(free([[0, 0], [10, 0], [7, 12]]))).length, 0)
})

test('right triangle with the circumcircle centre: O halves the hypotenuse, OA = OC ticked', () => {
  let item = free([[0, 0], [0, 6], [8, 6]])
  item = toggleConstruction(item, { id: 'circumcircle', kind: 'circumcircle' })
  assert.equal(hypotenuseHalves(item, evaluateShape(item)), null)
  item = toggleConstruction(toggleConstruction(item, { id: 'circumcircle', kind: 'circumcircle' }), { id: 'circumcircle', kind: 'circumcircle', center: true })
  const halves = hypotenuseHalves(item, evaluateShape(item))!
  assert.deepEqual(halves[0][0], [4, 3])
  const circ = evaluateShape(item).constructions.find((c) => c.id === 'circumcircle')!
  assert.deepEqual(circ.label?.pos, [4, 3])
  assert.equal(marks(item).length, 2)
})

test('a non-right triangle gets no OA = OC ticks', () => {
  const item = toggleConstruction(free([[0, 0], [10, 0], [3, 8]]), { id: 'circumcircle', kind: 'circumcircle', center: true })
  assert.equal(hypotenuseHalves(item, evaluateShape(item)), null)
})

test('equal sides are saved and need format 20', () => {
  const item = on(free([[0, 0], [10, 0], [5, 12]]))
  assert.equal(requiredVersion({ items: [item], background: 'dots' }), 20)
  const file = serializeBoard({ items: [item], background: 'dots', camera: { x: 0, y: 0, zoom: 1 } })
  const back = deserializeBoard(JSON.parse(JSON.stringify(file))).items[0] as ShapeItem
  assert.equal(back.equalSides, true)
  assert.equal(withShapeUpdate(back, { equalSides: false }).equalSides, undefined)
})
