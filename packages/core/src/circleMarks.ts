import type { EvalConstruction, EvalVertex } from './shapeEval'
import { pairColor } from './tangents'
import type { Vec2 } from './types'

/**
 * School facts drawn with a polygon's circles, each group of equal things in its own colour:
 * the two tangent segments from a vertex to the incircle's touch points are equal, and in a
 * quadrilateral inscribed in a circle the opposite angles add up to 180°. Pure geometry.
 */

type Segment = EvalConstruction['segments'][number]
type Text = NonNullable<EvalConstruction['texts']>[number]

export interface Ring {
  x: number
  y: number
  rx: number
  ry: number
}

/** The colour key of the tangent segments from vertex `vertexId` to the incircle. */
export const incircleKey = (vertexId: string): string => `inc:${vertexId}`
/** The colour key of the opposite angles at vertices `a` and `b` of an inscribed quadrilateral. */
export const cyclicKey = (a: string, b: string): string => `cyc:${a}|${b}`

/** Only a true circle has the facts; a rectangle's inscribed ellipse does not. */
const isRound = (r: Ring): boolean => Math.abs(r.rx - r.ry) <= Math.max(r.rx, r.ry) * 0.02 && r.rx > 1e-6

/** Share of the radius a vertex or a side may be off the circle and still count as on it. */
const TOLERANCE = 0.02

/** The foot of the perpendicular from `o` to segment a-b, and how far along it is (0..1). */
function foot(o: Vec2, a: Vec2, b: Vec2): { at: Vec2; t: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy || 1
  const t = ((o[0] - a[0]) * dx + (o[1] - a[1]) * dy) / l2
  return { at: [a[0] + dx * t, a[1] + dy * t], t }
}

/** A short stroke across the middle of segment a-b (the "equal segments" tick), `count` of them side by side. */
function ticks(a: Vec2, b: Vec2, half: number, count: number, color: string): Segment[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len
  const out: Segment[] = []
  const gap = half * 0.7
  for (let k = 0; k < count; k++) {
    const shift = (k - (count - 1) / 2) * gap
    const m: Vec2 = [(a[0] + b[0]) / 2 + ux * shift, (a[1] + b[1]) / 2 + uy * shift]
    out.push({ pts: [[m[0] - uy * half, m[1] + ux * half], [m[0] + uy * half, m[1] - ux * half]], thin: true, color })
  }
  return out
}

/**
 * The incircle's touch points and, from every vertex, its two tangent segments in that vertex's
 * colour (with 1, 2, 3… ticks so they can be told apart in black and white too). Empty when the
 * circle does not touch every side.
 */
export function incircleMarks(
  vertices: readonly EvalVertex[],
  ring: Ring,
  colors: Readonly<Record<string, string>> | undefined,
  size: number
): Pick<EvalConstruction, 'segments' | 'dots'> {
  const none = { segments: [], dots: [] }
  const n = vertices.length
  if (n < 3 || !isRound(ring)) return none
  const o: Vec2 = [ring.x, ring.y]
  const r = (ring.rx + ring.ry) / 2
  const touch: Vec2[] = []
  for (let i = 0; i < n; i++) {
    const f = foot(o, vertices[i].pos, vertices[(i + 1) % n].pos)
    if (f.t < -TOLERANCE || f.t > 1 + TOLERANCE) return none
    if (Math.abs(Math.hypot(f.at[0] - o[0], f.at[1] - o[1]) - r) > r * TOLERANCE) return none
    touch.push(f.at)
  }
  const segments: Segment[] = []
  const half = 4 + size
  for (let i = 0; i < n; i++) {
    const v = vertices[i]
    const color = pairColor(colors, incircleKey(v.id), i)
    const before = touch[(i - 1 + n) % n], after = touch[i]
    segments.push({ pts: [v.pos, before], color }, { pts: [v.pos, after], color })
    const count = (i % 3) + 1
    segments.push(...ticks(v.pos, before, half, count, color), ...ticks(v.pos, after, half, count, color))
  }
  return { segments, dots: touch.map((pos) => ({ pos })) }
}

/** Points of the arc of the angle at `v` (its interior rays), radius `rad`. */
function arcOf(v: EvalVertex, rad: number): Vec2[] {
  const [r0, r1] = v.angleRays!
  const a0 = Math.atan2(r0[1], r0[0])
  let sweep = Math.atan2(r1[1], r1[0]) - a0
  if (sweep < 0) sweep += Math.PI * 2
  const steps = Math.max(8, Math.ceil(sweep / 0.1))
  const pts: Vec2[] = []
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (sweep * i) / steps
    pts.push([v.pos[0] + Math.cos(a) * rad, v.pos[1] + Math.sin(a) * rad])
  }
  return pts
}

/**
 * A quadrilateral inscribed in a circle: both pairs of opposite angles (they add up to 180°) get
 * arcs in the pair's own colour with a soft glow, and their sizes. Empty unless all four vertices are
 * on the circle.
 */
export function cyclicAngleMarks(
  vertices: readonly EvalVertex[],
  ring: Ring,
  colors: Readonly<Record<string, string>> | undefined,
  size: number
): Pick<EvalConstruction, 'segments' | 'texts'> {
  const none = { segments: [], texts: [] }
  if (vertices.length !== 4 || !isRound(ring) || vertices.some((v) => !v.angleRays || v.angleDeg === undefined)) return none
  const r = (ring.rx + ring.ry) / 2
  if (vertices.some((v) => Math.abs(Math.hypot(v.pos[0] - ring.x, v.pos[1] - ring.y) - r) > r * TOLERANCE)) return none
  const segments: Segment[] = []
  const texts: Text[] = []
  const side = (i: number): number => {
    const a = vertices[i].pos, b = vertices[(i + 1) % 4].pos, c = vertices[(i + 3) % 4].pos
    return Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - a[0], c[1] - a[1]))
  }
  for (const [pair, [i, j]] of ([[0, 2], [1, 3]] as const).entries()) {
    const color = pairColor(colors, cyclicKey(vertices[i].id, vertices[j].id), pair)
    for (const k of [i, j]) {
      const v = vertices[k]
      const rad = Math.min(22 + size * 2, side(k) * 0.3)
      if (rad < 3) continue
      // Two arcs for the second pair, so the pairs differ in black and white too.
      segments.push({ pts: arcOf(v, rad), color, glow: true })
      if (pair === 1) segments.push({ pts: arcOf(v, rad + 4 + size), color, glow: true })
      const [r0, r1] = v.angleRays!
      const mid = Math.atan2(r0[1], r0[0]) + (((Math.atan2(r1[1], r1[0]) - Math.atan2(r0[1], r0[0])) + Math.PI * 2) % (Math.PI * 2)) / 2
      // The size is written inside the corner beyond the arcs, where the corner's angle goes (once).
      const outer = pair === 1 ? rad + 4 + size : rad
      texts.push({ deg: v.angleDeg!, pos: [v.pos[0] + Math.cos(mid) * outer, v.pos[1] + Math.sin(mid) * outer], vertex: v.id, clear: outer + 4 + size })
    }
  }
  return { segments, texts }
}
