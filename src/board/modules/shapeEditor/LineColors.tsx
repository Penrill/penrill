import { colorsLines, constructionColor, isColoredLine } from '@penrill/core/constructionColors'
import { evaluateShape } from '@penrill/core/shapeEval'
import type { ShapeItem } from '@penrill/core/types'
import { withShapeUpdate } from '@penrill/shape-editor/elements'
import { Divider } from '@penrill/ui/divider'
import { useT, type MessageKey } from '../../i18n'
import { PEN_COLORS } from '../../store'
import { PanelTitle } from '../../ui/chrome'
import { ColorSwatches } from '../../ui/ColorSwatches'

const LABEL: Record<'bisector' | 'median' | 'altitude', MessageKey> = {
  bisector: 'shape.bisector',
  median: 'shape.median',
  altitude: 'shape.altitude'
}

/** The shape with construction `id` drawn in `color`. */
export function withConstructionColor(item: ShapeItem, id: string, color: string): ShapeItem {
  return withShapeUpdate(item, { constructionColors: { ...item.constructionColors, [id]: color } })
}

/** A colour row for each bisector, median and altitude of a triangle (blue, red and green by default). */
export function LineColors({ item, onChange }: { item: ShapeItem; onChange: (item: ShapeItem) => void }) {
  const t = useT()
  if (!colorsLines(item.geo)) return null
  const lines = (item.constructions ?? []).flatMap((c) => (isColoredLine(c.kind) && 'from' in c ? [{ id: c.id, kind: c.kind, from: c.from }] : []))
  if (!lines.length) return null
  const letters = new Map(evaluateShape(item).vertices.map((v) => [v.id, item.labels?.[v.id] ?? v.defaultLabel]))
  return (
    <>
      <Divider soft />
      <div>
        <PanelTitle>{t('shapes.sectionLineColors')}</PanelTitle>
        <div className="flex min-w-0 flex-col gap-2">
          {lines.map((line) => {
            const color = constructionColor(item.constructionColors, line)
            return (
              <div key={line.id} className="flex min-w-0 flex-col gap-1">
                <span className="min-w-0 break-words text-xs" style={{ color }}>
                  {t('shapes.lineFrom', { line: t(LABEL[line.kind]), v: letters.get(line.from) ?? '' })}
                </span>
                <ColorSwatches small colors={PEN_COLORS} value={color} onPick={(c) => c && onChange(withConstructionColor(item, line.id, c))} />
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
