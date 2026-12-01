import { PAIR_COLORS } from '@penrill/core/tangents'
import type { ShapeItem } from '@penrill/core/types'
import { withShapeUpdate } from '@penrill/shape-editor/elements'
import { ColorSwatches } from '../../ui/ColorSwatches'

/** One group of equal marks in the panel: its key, what it reads (such as "PA = PB") and its colour now. */
export interface PairColorRow {
  key: string
  label: string
  color: string
}

/** The shape with the colour of group `key` set to `color`. */
export function withPairColor(item: ShapeItem, key: string, color: string): ShapeItem {
  return withShapeUpdate(item, { pairColors: { ...item.pairColors, [key]: color } })
}

/** A colour row per group of equal marks (equal tangent segments, opposite angles). */
export function PairColors({ item, rows, onChange }: { item: ShapeItem; rows: readonly PairColorRow[]; onChange: (item: ShapeItem) => void }) {
  if (!rows.length) return null
  return (
    <div className="mt-2 flex min-w-0 flex-col gap-2">
      {rows.map((row) => (
        <div key={row.key} className="flex min-w-0 flex-col gap-1">
          <span className="min-w-0 break-words font-serif text-xs italic" style={{ color: row.color }}>
            {row.label}
          </span>
          <ColorSwatches small colors={PAIR_COLORS} value={row.color} onPick={(c) => c && onChange(withPairColor(item, row.key, c))} />
        </div>
      ))}
    </div>
  )
}
