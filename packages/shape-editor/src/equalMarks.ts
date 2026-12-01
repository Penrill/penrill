import type { EvaluatedShape } from '@penrill/core/shapeEval'
import type { ShapeItem, Vec2 } from '@penrill/core/types'

/**
 * School "equal segments" ticks drawn in the shape's colour: across the middle of equal sides (one
 * tick for the first group of equal sides, two for the second, three for the third…), and on the two
 * halves OA = OC of a right triangle's hypotenuse when its circumcircle's centre O is shown.
 * Pure geometry, no drawing.
 */

/** Share of the longer length two sides may differ by and still count as equal. */
export const EQUAL_TOLERANCE = 0.02

/** How far from 90° a corner may be and still count as a right angle. */
const RIGHT_ANGLE_TOLERANCE = 90 * EQUAL_TOLERANCE

const tickHalf = (size: number): number => 4 + size

/** `count` short strokes across the middle of segment a-b, side by side. */
function ticksAcross(a: Vec2, b: Vec2, half: number, count: number): Vec2[][] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len
  const gap = half * 0.7
  const out: Vec2[][] = []
  for (let k = 0; k < count; k++) {
    const shift = (k - (count - 1) / 2) * gap
    const m: Vec2 = [(a[0] + b[0]) / 2 + ux * shift, (a[1] + b[1]) / 2 + uy * shift]
    out.push([[m[0] - uy * half, m[1] + ux * half], [m[0] + uy * half, m[1] - ux * half]])
  }
  return out
}

/** The shapes whose sides can be marked: flat polygons (not lines, ellipses or solids). */
export function canMarkEqualSides(ev: EvaluatedShape, item: Pick<ShapeItem, 'geo'>): boolean {
  return !ev.is3D && ev.edges.length >= 3 && item.geo.kind !== 'ellipse' && !!ev.area
}

/**
 * Groups of equal sides (edge ids), only groups of two or more, in the order of their first side.
 * Equal means within EQUAL_TOLERANCE of the group's first side.
 */
export function equalSideGroups(ev: EvaluatedShape): string[][] {
  const groups: { len: number; ids: string[] }[] = []
  for (const e of ev.edges) {
    const g = groups.find((x) => Math.abs(x.len - e.length) <= Math.max(x.len, e.length) * EQUAL_TOLERANCE)
    if (g) g.ids.push(e.id)
    else groups.push({ len: e.length, ids: [e.id] })
  }
  return groups.filter((g) => g.ids.length > 1).map((g) => g.ids)
}

/** Midpoints of the coloured ticks other marks already put on the shape (equal tangent segments). */
function takenSpots(ev: EvaluatedShape): Vec2[] {
  const out: Vec2[] = []
  for (const c of ev.constructions) {
    for (const s of c.segments) {
      if (!s.thin || !s.color || s.pts.length !== 2) continue
      out.push([(s.pts[0][0] + s.pts[1][0]) / 2, (s.pts[0][1] + s.pts[1][1]) / 2])
    }
  }
  return out
}

/** The tick strokes for the shape, all in the outline's colour. */
export function equalMarks(item: Pick<ShapeItem, 'geo' | 'size' | 'equalSides' | 'constructions'>, ev: EvaluatedShape): Vec2[][] {
  if (!canMarkEqualSides(ev, item)) return []
  const half = tickHalf(item.size)
  const taken = takenSpots(ev)
  const free = (a: Vec2, b: Vec2): boolean => {
    const m: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    return !taken.some((p) => Math.hypot(p[0] - m[0], p[1] - m[1]) < half * 2.5)
  }
  const out: Vec2[][] = []
  let used = 0
  if (item.equalSides) {
    const byId = new Map(ev.edges.map((e) => [e.id, e]))
    for (const ids of equalSideGroups(ev)) {
      used++
      for (const id of ids) {
        const e = byId.get(id)!
        if (free(e.a, e.b)) out.push(...ticksAcross(e.a, e.b, half, used))
      }
    }
  }
  const hyp = hypotenuseHalves(item, ev)
  if (hyp) {
    for (const [a, b] of hyp) if (free(a, b)) out.push(...ticksAcross(a, b, half, used + 1))
  }
  return out
}

/**
 * A right triangle with its circumcircle's centre shown: O is the hypotenuse's midpoint, and the two
 * halves O-A and O-C (A, C its ends) are equal. Null otherwise.
 */
export function hypotenuseHalves(item: Pick<ShapeItem, 'constructions'>, ev: EvaluatedShape): [Vec2, Vec2][] | null {
  if (ev.is3D || ev.vertices.length !== 3) return null
  const circ = item.constructions?.find((c) => c.kind === 'circumcircle')
  if (!circ || circ.kind !== 'circumcircle' || !circ.center) return null
  const right = ev.vertices.findIndex((v) => v.angleDeg !== undefined && Math.abs(v.angleDeg - 90) <= RIGHT_ANGLE_TOLERANCE)
  if (right < 0) return null
  const a = ev.vertices[(right + 1) % 3].pos
  const c = ev.vertices[(right + 2) % 3].pos
  const o: Vec2 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]
  return [
    [o, a],
    [o, c]
  ]
}
