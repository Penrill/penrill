import type { EvaluatedShape } from './shapeEval'
import { isTriangle } from './shapes'
import type { ShapeConstruction, ShapeGeometry } from './types'

/** The triangle lines that have a colour of their own. */
export type ColoredLineKind = 'bisector' | 'median' | 'altitude'

/** Default colours: bisectors blue, medians red, altitudes green. */
export const CONSTRUCTION_COLORS: Record<ColoredLineKind, string> = {
  bisector: '#1971c2',
  median: '#e03131',
  altitude: '#2f9e44'
}

export const isColoredLine = (kind: ShapeConstruction['kind']): kind is ColoredLineKind =>
  kind === 'bisector' || kind === 'median' || kind === 'altitude'

/** Whether this shape colours its bisectors, medians and altitudes (triangles). */
export const colorsLines = (geo: Pick<ShapeGeometry, 'kind'>): boolean => isTriangle(geo.kind)

/** The colour construction `c` is drawn in: the one picked for it, else its kind's default. */
export function constructionColor(colors: Readonly<Record<string, string>> | undefined, c: { id: string; kind: ColoredLineKind }): string {
  return colors?.[c.id] ?? CONSTRUCTION_COLORS[c.kind]
}

/** Paint a triangle's bisectors, medians and altitudes (their lines, right-angle marks and dots). */
export function colorConstructions(
  ev: EvaluatedShape,
  geo: Pick<ShapeGeometry, 'kind'>,
  colors: Readonly<Record<string, string>> | undefined
): EvaluatedShape {
  if (ev.is3D || !colorsLines(geo)) return ev
  for (const c of ev.constructions) {
    if (!isColoredLine(c.kind)) continue
    const color = constructionColor(colors, { id: c.id, kind: c.kind })
    c.segments = c.segments.map((s) => ({ ...s, color }))
    if (c.dots) c.dots = c.dots.map((d) => ({ ...d, color }))
  }
  return ev
}
