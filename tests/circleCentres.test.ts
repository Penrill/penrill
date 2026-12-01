// "Show centre" on incircles and circumcircles. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createShapeItem, specToShapeData } from '@penrill/core/shapeConvert'
import { evaluateShape } from '@penrill/core/shapeEval'
import type { ShapeItem, ShapeSpec } from '@penrill/core/types'
import { availableWholeShapeActions, toggleCircleCenter, toggleConstructionBatch } from '@penrill/shape-editor/elements'
import { deserializeBoard, requiredVersion, serializeBoard } from '../src/board/engine/serialize'

const mk = (spec: ShapeSpec): ShapeItem =>
  createShapeItem(specToShapeData(spec), { color: '#1e1e1e', size: 2, tool: 'pen' }, { id: 's', z: 1 })
const withCircles = (item: ShapeItem, ...ids: ('incircle' | 'circumcircle')[]): ShapeItem =>
  ids.reduce((it, id) => toggleConstructionBatch(it, [{ id, kind: id }]), item)
const action = (item: ShapeItem, id: string) => availableWholeShapeActions(item).find((a) => a.id === id)!
const mark = (item: ShapeItem, id: string) => evaluateShape(item).constructions.find((c) => c.id === id)!

test('the toggle shows only once the circle is on', () => {
  let item = mk({ kind: 'triangle', ax: 0, ay: 0, bx: 10, by: 8 })
  assert.equal(action(item, 'incircle').centerOn, undefined)
  item = withCircles(item, 'incircle')
  assert.equal(action(item, 'incircle').centerOn, false)
  item = toggleCircleCenter(item, 'incircle', true)
  assert.equal(action(item, 'incircle').centerOn, true)
  item = toggleCircleCenter(item, 'incircle', false)
  assert.deepEqual(item.constructions, [{ id: 'incircle', kind: 'incircle' }])
})

test('a marked centre is a dot with O; with both centres the incircle one is I', () => {
  let item = withCircles(mk({ kind: 'triangle', ax: 0, ay: 0, bx: 10, by: 8 }), 'incircle', 'circumcircle')
  item = toggleCircleCenter(item, 'circumcircle', true)
  assert.equal(mark(item, 'circumcircle').label?.text, 'O')
  assert.equal(mark(item, 'circumcircle').dots?.length, 1)
  assert.equal(mark(item, 'incircle').label, undefined)
  item = toggleCircleCenter(item, 'incircle', true)
  assert.equal(mark(item, 'circumcircle').label?.text, 'O')
  assert.equal(mark(item, 'incircle').label?.text, 'I')
})

test('a regular polygon marks its one shared centre once', () => {
  let item = withCircles(mk({ kind: 'hexagon', ax: 0, ay: 0, bx: 10, by: 10 }), 'incircle', 'circumcircle')
  item = toggleCircleCenter(toggleCircleCenter(item, 'incircle', true), 'circumcircle', true)
  const labels = evaluateShape(item).constructions.filter((c) => c.label).map((c) => c.label!.text)
  assert.deepEqual(labels, ['O'])
})

test('the centre flag is saved and needs format 17', () => {
  let item = withCircles(mk({ kind: 'trapezoid', ax: 0, ay: 0, bx: 8, by: 4, topLeft: 0.375, topRight: 0.375 }), 'circumcircle')
  assert.ok(requiredVersion({ items: [item], background: 'dots' }) < 17)
  item = toggleCircleCenter(item, 'circumcircle', true)
  assert.equal(requiredVersion({ items: [item], background: 'dots' }), 17)
  const back = deserializeBoard(serializeBoard({ items: [item], background: 'dots' } as Parameters<typeof serializeBoard>[0]))
  const shape = back.items[0] as ShapeItem
  assert.deepEqual(shape.constructions, [{ id: 'circumcircle', kind: 'circumcircle', center: true }])
})
