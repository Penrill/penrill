import { clampZoom, screenToWorld, zoomAt } from '@penrill/core/camera'
import { alignedGraph, DEFAULT_PLANE, FN_COLORS, fitRanges, graphBBox, MAX_FNS, sanitizeGraph } from './engine/graph'
import { plotFormula, plotHead, rowsToText } from './engine/formulaexpr'
import { bboxOfPoints, newId } from '@penrill/core/geometry'
import { isImageFile, loadImage, normalizeImageDataUrl, readFileAsDataURL } from './engine/images'
import type { LiveStroke } from './engine/renderer'
import { Scene } from '@penrill/core/scene'
import {
  deserializeBoard,
  serializeBoard,
  type BoardData,
  type BoardFile
} from './engine/serialize'
import { editableShape, patchShapeSpec, regenerateShape } from '@penrill/core/shapeItems'
import { shapeBBox } from '@penrill/core/shapeEval'
import { is3D, isLinear } from '@penrill/core/shapes'
import { applyXform, isIdentity, unionBBox, xformBBox, xformPoint, type Xform } from './engine/transform'
import { bgPattern, withPattern } from './engine/surface'
import { COMPASS_CELL } from './engine/compass'
import { CM } from './engine/straightedge'
import { caseRange, formatAll, formatRange, fullRuns, PLAIN, textBBox, textFields, trimRunsEnd, type CaseMode, type FormatPatch } from './engine/text'
import { isBlank } from '@penrill/math/formula'
import { formulaBBox, formulaBox } from './engine/formulatype'
import type { BBox, Camera, FormulaItem, GraphItem, GraphParams, GraphPoints, PlotFn, ImageItem, Item, LineCap, LineDash, ShapeItem, ShapeSpec, StrokeItem, TextAlign, TextItem } from '@penrill/core/types'
import { translate, type MessageKey } from './i18n'
import { FeatureRegistry, type FeatureModule } from './registry'
import { createSessionStore, type Session } from './session'
import { FORMULA_HISTORY, lookOf, prefsStore } from './store'
import { isSelectTool } from './toolbarLayout'

const CLIPBOARD_MIME = 'application/x-penrill'
/** Copied by Inkboard before 0.13; still pasted. */
const LEGACY_CLIPBOARD_MIME = 'application/x-inkboard'

/** Line ends fit any open line: freehand ink, straight lines, the Line shape (not closed shapes or arrows). */
export const canHaveEnds = (s: StrokeItem | ShapeItem): boolean =>
  s.type === 'shape' ? s.geo.kind === 'line' : !s.shape || s.shape.kind === 'line'
/** A fill fits closed flat shapes only (not lines, arrows or solids). */
export const canFill = (s: Item): s is ShapeItem => s.type === 'shape' && !is3D(s.geo.kind) && !isLinear(s.geo.kind)
/** Height the math keypad needs at the bottom of the window (px), with a little air above it. */
const KEYPAD_ROOM = 330

export const DEFAULT_CAMERA: Camera = { x: -80, y: -80, zoom: 1 }

/**
 * Glue between the imperative board engine and the React UI.
 * UI components call these methods; the Board component registers the render callback.
 */
export class Editor {
  readonly scene = new Scene()
  /** This board's tool, selection, camera, instruments and edits; React reads it through useSession. */
  readonly session = createSessionStore()
  /** The feature modules this board was made with: item types, shape recognition, formula answers. */
  readonly features: FeatureRegistry
  peerInk = new Map<string, LiveStroke>()
  shareInk?: (id: string, stroke: LiveStroke, finished: boolean, committed: boolean) => void
  camera: Camera = { ...DEFAULT_CAMERA }
  viewport = { width: 0, height: 0 }
  /** Live move/scale of the selection, drawn without touching the scene until committed. */
  preview: { ids: ReadonlySet<string>; t: Xform } | null = null

  private invalidate: (base?: boolean) => void = () => {}
  private readonly unsubscribe: (() => void)[] = []

  constructor(modules: readonly FeatureModule[]) {
    this.features = new FeatureRegistry(modules)
    for (const module of modules) {
      if (module.subscribeRedraw) this.unsubscribe.push(module.subscribeRedraw(() => this.invalidate(true)))
    }
    this.scene.subscribe(() => {
      // Drop selected ids that no longer exist (e.g. after undo).
      const sel = this.session.getState().selectedIds
      const alive = sel.length ? this.scene.getById(sel).map((i) => i.id) : sel
      this.session.setState({
        canUndo: this.scene.canUndo,
        canRedo: this.scene.canRedo,
        sceneVersion: this.scene.version,
        selectedIds: alive.length === sel.length ? sel : alive
      })
      this.invalidate(true)
    })
    this.unsubscribe.push(
      prefsStore.subscribe((p, prev) => {
        if (p.background !== prev.background || p.shapeDefaults.unit !== prev.shapeDefaults.unit || p.lang !== prev.lang) {
          this.invalidate(true)
        } else if (p.shapeDefaults.gizmo3d !== prev.shapeDefaults.gizmo3d) {
          this.invalidate(false)
        }
      }),
      this.session.subscribe((s, prev) => this.onSessionChange(s, prev))
    )
  }

  /** Stop listening to the shared preferences (call when the board is closed for good). */
  dispose(): void {
    for (const off of this.unsubscribe.splice(0)) off()
  }

  private onSessionChange(s: Session, prev: Session): void {
    // The selection is drawn lifted on the board itself, so a new selection redraws the board.
    if (s.selectedIds !== prev.selectedIds) {
      this.invalidate(true)
    } else if (s.tool !== prev.tool || s.gizmo3dOverride !== prev.gizmo3dOverride || s.gizmo3dSpace !== prev.gizmo3dSpace) {
      this.invalidate(false)
    }
    // The function panel belongs to one selected plane: close it when that plane stops being the selection.
    if (s.fnPanel && (s.selectedIds.length !== 1 || s.selectedIds[0] !== s.fnPanel.id || !s.active)) {
      this.session.setState({ fnPanel: null })
    }
    if (s.tangentPick && (s.selectedIds.length !== 1 || s.selectedIds[0] !== s.tangentPick || !isSelectTool(s.tool) || !s.active)) {
      this.session.setState({ tangentPick: null })
    }
    // Ticking a box in the popover replaces the shape and reselects the same id: keep the popover
    // open then, and close it only when the selection really changes.
    const sameSelection =
      s.selectedIds.length === prev.selectedIds.length && s.selectedIds.every((id, i) => id === prev.selectedIds[i])
    if (s.shapePopover && (!sameSelection || s.tool !== prev.tool || !s.active)) {
      this.session.setState({ shapePopover: null })
    }
    if (s.shapePanel) {
      const items = s.selectedIds.length ? this.scene.getById(s.selectedIds) : []
      const hasEditableShape =
        s.active &&
        items.length > 0 &&
        !items.some((i) => i.locked) &&
        ((items.length === 1 && items[0].type === 'shape') || !!editableShape(items))
      if (!hasEditableShape) this.session.setState({ shapePanel: false })
    }
    if (s.prev3dView && (s.selectedIds.length !== 1 || s.selectedIds[0] !== s.prev3dView.itemId)) {
      this.session.setState({ prev3dView: null })
    }
    if (s.tool !== prev.tool) {
      // Picking a drawing tool means "done with the selection": drop it (lasso ↔ move keep it).
      if (!isSelectTool(s.tool) && s.selectedIds.length) this.session.setState({ selectedIds: [] })
      if (s.tool !== 'text' && s.textEdit) this.commitText()
      // (Starting a formula switches the tool itself: that one is not a reason to finish it.)
      if (s.formulaEdit && s.formulaEdit === prev.formulaEdit) this.commitFormula(false)
    }
  }

  attach(invalidate: (base?: boolean) => void): () => void {
    this.invalidate = invalidate
    return () => {
      this.invalidate = () => {}
    }
  }

  requestRender(base = true): void {
    this.invalidate(base)
  }

  t(key: MessageKey): string {
    return translate(prefsStore.getState().lang, key)
  }

  // ---------------------------------------------------------------- camera

  /** Visible board size; falls back to the window if the board hasn't been measured yet. */
  view(): { width: number; height: number } {
    const { width, height } = this.viewport
    return width > 0 && height > 0 ? this.viewport : { width: window.innerWidth, height: window.innerHeight }
  }

  setCamera(cam: Camera): void {
    this.camera = cam
    this.session.setState({ camera: cam, zoom: cam.zoom })
    this.invalidate(true)
  }

  /** Show every item: centre the board's content and zoom out if needed (never above 100%). */
  fitToContent(): void {
    const box = unionBBox([...this.scene.getItems()])
    if (!box) return
    const { width, height } = this.view()
    // Leave room for the toolbar at the top and a margin around the content.
    const top = 110
    const margin = 60
    const availW = Math.max(1, width - margin * 2)
    const availH = Math.max(1, height - top - margin)
    const bw = Math.max(1, box.maxX - box.minX)
    const bh = Math.max(1, box.maxY - box.minY)
    const zoom = clampZoom(Math.min(1, availW / bw, availH / bh))
    const cx = (box.minX + box.maxX) / 2
    const cy = (box.minY + box.maxY) / 2
    this.setCamera({ x: cx - width / 2 / zoom, y: cy - (top + availH / 2) / zoom, zoom })
  }

  zoomBy(factor: number): void {
    const { width, height } = this.view()
    this.setCamera(zoomAt(this.camera, width / 2, height / 2, this.camera.zoom * factor))
  }

  /** Step through "nice" zoom levels, like the +/- buttons in Whiteboard. */
  zoomStep(dir: 1 | -1): void {
    const levels = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 20]
    const z = this.camera.zoom
    const next =
      dir > 0 ? levels.find((l) => l > z + 1e-3) : [...levels].reverse().find((l) => l < z - 1e-3)
    this.zoomBy(clampZoom(next ?? z) / z)
  }

  resetZoom(): void {
    this.zoomBy(1 / this.camera.zoom)
  }

  // ---------------------------------------------------------------- history

  undo(): void {
    this.scene.undo()
    // A restored construction may have more parts than the shape it replaced.
    this.setSelection(this.selectedItems())
  }

  redo(): void {
    this.scene.redo()
    this.setSelection(this.selectedItems())
  }

  // ---------------------------------------------------------------- selection

  selectedItems(): Item[] {
    const ids = this.session.getState().selectedIds
    return ids.length ? this.scene.getById(ids) : []
  }

  /** Select items; picking any member of a group selects the whole group. */
  setSelection(items: Item[]): void {
    const groups = new Set(items.map((i) => i.groupId).filter(Boolean))
    const all = groups.size ? this.scene.getItems().filter((i) => (i.groupId && groups.has(i.groupId)) || items.includes(i)) : items
    this.session.setState({ selectedIds: all.map((i) => i.id) })
  }

  /**
   * Change colour / width / pattern / ends / fill of the selected lines and shapes (undoable). Ends don't go
   * on closed shapes; a fill only goes on closed flat shapes (`fill: null` takes it off).
   */
  restyleSelection(patch: { color?: string; fill?: string | null; size?: number; dash?: LineDash; startCap?: LineCap; endCap?: LineCap }): void {
    const lines = this.selectedItems().filter((i): i is StrokeItem | ShapeItem => (i.type === 'stroke' || i.type === 'shape') && !i.locked)
    // A fill alone only touches the shapes that can take one.
    const targets = 'fill' in patch && Object.keys(patch).length === 1 ? lines.filter(canFill) : lines
    if (!targets.length) return
    const next = targets.map((s): StrokeItem | ShapeItem => {
      if (s.type === 'shape') {
        const n: ShapeItem = { ...s }
        if ('color' in patch && patch.color) n.color = patch.color
        if ('fill' in patch && canFill(n)) {
          if (patch.fill) n.fill = patch.fill
          else delete n.fill
        }
        if ('size' in patch && patch.size) n.size = patch.size
        if ('dash' in patch) {
          if (patch.dash) n.dash = patch.dash
          else delete n.dash
        }
        for (const k of ['startCap', 'endCap'] as const) {
          if (!(k in patch) || !canHaveEnds(n)) continue
          if (patch[k]) n[k] = patch[k]
          else delete n[k]
        }
        n.bbox = shapeBBox(n)
        return n
      }
      const n: StrokeItem = { ...s }
      if ('color' in patch && patch.color) n.color = patch.color
      if ('size' in patch && patch.size) {
        n.size = patch.size
        n.bbox = bboxOfPoints(n.points, n.geom ? n.size * 3 : n.size)
      }
      if ('dash' in patch) {
        if (patch.dash) n.dash = patch.dash
        else delete n.dash
      }
      for (const k of ['startCap', 'endCap'] as const) {
        if (!(k in patch) || !canHaveEnds(n)) continue
        if (patch[k]) n[k] = patch[k]
        else delete n[k]
      }
      return n
    })
    this.scene.replace(targets, next)
  }

  // ---------------------------------------------------------------- text

  /** Start typing new text with its top-left corner at a board point. */
  startText(x: number, y: number): void {
    this.commitText()
    const st = prefsStore.getState().textStyle
    this.session.setState({
      textEdit: { x, y, size: st.size, color: st.color, fmt: lookOf(st), align: st.align, spacing: st.spacing, runs: [] },
      selectedIds: []
    })
  }

  /** Edit an existing text item in place (it's hidden on the board meanwhile). */
  editText(item: TextItem): void {
    if (item.locked) return
    this.commitText()
    this.session.setState({
      textEdit: {
        id: item.id,
        x: item.x,
        y: item.y,
        size: item.size,
        color: item.color,
        fmt: { ...PLAIN },
        align: item.align ?? 'left',
        spacing: item.spacing ?? 1,
        runs: fullRuns(item)
      },
      selectedIds: []
    })
    this.invalidate(true)
  }

  /** Finish typing: add / update the text item (empty text removes it). Undoable. */
  commitText(): void {
    const te = this.session.getState().textEdit
    if (!te) return
    this.session.setState({ textEdit: null })
    const fields = {
      ...textFields(trimRunsEnd(te.runs), te),
      ...(te.align !== 'left' ? { align: te.align } : {}),
      ...(te.spacing !== 1 ? { spacing: te.spacing } : {})
    }
    const old = te.id ? (this.scene.getById([te.id])[0] as TextItem | undefined) : undefined
    if (!fields.text) {
      if (old) this.scene.remove([old])
      else this.invalidate(true)
      return
    }
    if (
      old &&
      old.text === fields.text &&
      old.color === fields.color &&
      old.size === fields.size &&
      old.align === fields.align &&
      old.spacing === fields.spacing &&
      JSON.stringify(old.runs) === JSON.stringify(fields.runs)
    ) {
      return this.invalidate(true)
    }
    const item: TextItem = {
      type: 'text',
      id: old?.id ?? newId(),
      z: old?.z ?? this.scene.allocZ(),
      x: te.x,
      y: te.y,
      ...fields,
      ...(old?.groupId ? { groupId: old.groupId } : {}),
      // A turned item stays turned after editing (it is edited upright).
      ...(old?.rot ? { rot: old.rot } : {}),
      bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 }
    }
    item.bbox = textBBox(item)
    if (old) this.scene.replace([old], [item])
    else this.scene.add([item])
  }

  /**
   * Format the text being typed: the characters [start, end) when given and not empty, else the whole
   * text, which also changes what newly typed characters get.
   */
  formatEditingText(patch: FormatPatch, range?: { start: number; end: number } | null): void {
    const te = this.session.getState().textEdit
    if (!te) return
    const part = range && range.start < range.end
    const runs = formatRange(te.runs, part ? range.start : 0, part ? range.end : Infinity, patch)
    if (part) return this.session.setState({ textEdit: { ...te, runs } })
    const { color, size, ...look } = patch
    const fmt = { ...te.fmt }
    for (const [k, v] of Object.entries(look)) if (v !== undefined) (fmt as Record<string, unknown>)[k] = v
    this.session.setState({ textEdit: { ...te, ...(color ? { color } : {}), ...(size ? { size } : {}), fmt, runs } })
  }

  /** Paragraph settings of the text being typed (alignment, line spacing). */
  setEditingParagraph(patch: { align?: TextAlign; spacing?: number }): void {
    const te = this.session.getState().textEdit
    if (te) this.session.setState({ textEdit: { ...te, ...patch } })
  }

  /** Change the letter case of the text being typed: [start, end) when given and not empty, else all of it. */
  caseEditingText(mode: CaseMode, range?: { start: number; end: number } | null): void {
    const te = this.session.getState().textEdit
    if (!te) return
    const part = range && range.start < range.end
    this.session.setState({ textEdit: { ...te, runs: caseRange(te.runs, part ? range.start : 0, part ? range.end : Infinity, mode) } })
  }

  /** Paste plain text as a text item in the middle of the view. */
  insertText(text: string): void {
    const clean = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').trim()
    if (!clean) return
    const { color, size } = prefsStore.getState().textStyle
    const item: TextItem = { type: 'text', id: newId(), z: this.scene.allocZ(), x: 0, y: 0, text: clean, size, color, bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 } }
    const b = textBBox(item)
    const c = screenToWorld(this.camera, this.view().width / 2, this.view().height / 2)
    item.x = c.x - (b.maxX - b.minX) / 2
    item.y = c.y - (b.maxY - b.minY) / 2
    item.bbox = textBBox(item)
    this.scene.add([item])
    this.session.setState({ tool: 'rectSelect' })
    this.setSelection([item])
  }

  /** Change colour / size / bold / italic / underline of the selected text items as a whole (undoable). */
  restyleText(patch: FormatPatch): void {
    const texts = this.selectedItems().filter((i): i is TextItem => i.type === 'text' && !i.locked)
    if (!texts.length) return
    this.scene.replace(
      texts,
      texts.map((t) => {
        const { runs: _runs, ...rest } = t
        const n: TextItem = { ...rest, ...formatAll(t, patch) }
        return { ...n, bbox: textBBox(n) }
      })
    )
  }

  // ---------------------------------------------------------------- formulas

  private formulaOpened = 0

  /** Start a new formula in the upper middle of the view (the keypad takes the bottom). */
  startFormula(): void {
    this.commitText()
    this.commitFormula(false)
    const { color, size } = prefsStore.getState().formulaStyle
    const c = screenToWorld(this.camera, this.view().width / 2, this.view().height * 0.36)
    this.session.setState({
      tool: 'rectSelect',
      selectedIds: [],
      formulaEdit: { x: c.x - size * 2, baseline: c.y, size, color, rows: [], cur: { path: [], i: 0 }, opened: ++this.formulaOpened }
    })
  }

  /** Edit an existing formula in place (it's hidden on the board meanwhile). */
  editFormula(item: FormulaItem): void {
    if (item.locked) return
    this.commitText()
    this.commitFormula(false)
    this.session.setState({
      selectedIds: [],
      formulaEdit: { id: item.id, x: item.x, baseline: item.y + formulaBox(item).asc, size: item.size, color: item.color, rows: item.rows, cur: { path: [], i: item.rows.length }, opened: ++this.formulaOpened }
    })
    // The keypad takes the bottom of the window: bring a formula that sits there up into view.
    const cam = this.camera
    const bottom = (item.bbox.maxY - cam.y) * cam.zoom
    const limit = this.view().height - KEYPAD_ROOM
    if (bottom > limit) this.setCamera({ ...cam, y: cam.y + (bottom - limit) / cam.zoom })
    this.invalidate(true)
  }

  /** Finish a formula: add / update its item (an empty one is removed). Undoable. */
  commitFormula(select = true): void {
    const fe = this.session.getState().formulaEdit
    if (!fe) return
    this.session.setState({ formulaEdit: null, mathTarget: null })
    const old = fe.id ? (this.scene.getById([fe.id])[0] as FormulaItem | undefined) : undefined
    if (isBlank(fe.rows)) {
      if (old) this.scene.remove([old])
      else this.invalidate(true)
      return
    }
    const moved = !!old && (old.x !== fe.x || old.y !== fe.baseline - formulaBox(fe).asc)
    if (old && !moved && old.rows === fe.rows && old.color === fe.color && old.size === fe.size) {
      if (select) this.setSelection([old])
      return this.invalidate(true)
    }
    const item: FormulaItem = {
      type: 'formula',
      id: old?.id ?? newId(),
      z: old?.z ?? this.scene.allocZ(),
      x: fe.x,
      y: fe.baseline - formulaBox(fe).asc,
      size: fe.size,
      color: fe.color,
      rows: fe.rows,
      ...(old?.groupId ? { groupId: old.groupId } : {}),
      // A turned item stays turned after editing (it is edited upright).
      ...(old?.rot ? { rot: old.rot } : {}),
      bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 }
    }
    item.bbox = formulaBBox(item)
    if (old) this.scene.replace([old], [item])
    else this.scene.add([item])
    const key = JSON.stringify(fe.rows)
    prefsStore.setState((s) => ({ formulaHistory: [fe.rows, ...s.formulaHistory.filter((r) => JSON.stringify(r) !== key)].slice(0, FORMULA_HISTORY) }))
    if (select) this.setSelection([item])
  }

  /** Change colour / size of the selected formulas (undoable); new formulas follow. */
  restyleFormula(patch: { color?: string; size?: number }): void {
    const list = this.selectedItems().filter((i): i is FormulaItem => i.type === 'formula' && !i.locked)
    if (!list.length) return
    prefsStore.setState((s) => ({ formulaStyle: { ...s.formulaStyle, ...patch } }))
    this.scene.replace(
      list,
      list.map((f) => {
        const n = { ...f, ...patch }
        return { ...n, bbox: formulaBBox(n) }
      })
    )
  }

  /** Ctrl+G: join the selection into one group (existing groups inside are merged). */
  groupSelection(): void {
    const items = this.selectedItems()
    if (items.length < 2) return
    const gid = newId()
    this.scene.replace(items, items.map((i) => ({ ...i, groupId: gid })))
  }

  /** Ctrl+Shift+G: split the selected groups back into separate items (they stay selected). */
  ungroupSelection(): void {
    const items = this.selectedItems().filter((i) => i.groupId)
    if (!items.length) return
    this.scene.replace(
      items,
      items.map(({ groupId: _g, ...rest }) => rest as Item)
    )
  }

  clearSelection(): void {
    if (this.session.getState().selectedIds.length) this.session.setState({ selectedIds: [] })
  }

  selectAll(): void {
    this.session.setState({ tool: 'rectSelect' })
    this.setSelection([...this.scene.getItems()])
  }

  /** Selection bounds in world units, including any live move/scale preview. */
  selectionBBox(): BBox | null {
    const box = unionBBox(this.selectedItems())
    if (!box || !this.preview) return box
    return xformBBox(box, this.preview.t)
  }

  setPreview(t: Xform | null): void {
    this.preview = t ? { ids: new Set(this.session.getState().selectedIds), t } : null
    this.bumpPreview()
    this.invalidate(true)
  }

  private bumpPreview(): void {
    this.session.setState((s) => ({ previewVersion: s.previewVersion + 1 }))
  }

  /** Where a point of item `id` is shown right now: moved along with a live move/scale/turn preview. */
  shownPoint(id: string, x: number, y: number): [number, number] {
    return this.preview?.ids.has(id) ? xformPoint(this.preview.t, x, y) : [x, y]
  }

  /** The bounds an item is shown with right now, including a live move/scale/turn preview. */
  shownBBox(item: Item): BBox {
    return this.preview?.ids.has(item.id) ? xformBBox(item.bbox, this.preview.t) : item.bbox
  }

  commitPreview(): void {
    const p = this.preview
    this.preview = null
    if (p) this.bumpPreview()
    if (!p || isIdentity(p.t)) return this.invalidate(true)
    const old = this.scene.getById(p.ids)
    this.scene.replace(old, old.map((i) => applyXform(i, p.t)))
  }

  /**
   * Turn the selection back upright (double click on the ↻ handle). Undoable.
   * Items turned together (the same turn) go back together, about the middle of the selection, so a
   * drawing keeps its shape; otherwise each item turns back about its own middle.
   */
  resetTurn(): void {
    const items = this.selectedItems().filter((i) => !i.locked)
    const rotOf = (i: Item): number => (i.type === 'graph' ? 0 : (i.rot ?? 0))
    if (!items.some((i) => rotOf(i))) return
    const r0 = rotOf(items[0])
    const centre = (b: BBox): { ax: number; ay: number } => ({ ax: (b.minX + b.maxX) / 2, ay: (b.minY + b.maxY) / 2 })
    const next = items.every((i) => Math.abs(rotOf(i) - r0) < 1e-6)
      ? items.map((i) => applyXform(i, { s: 1, dx: 0, dy: 0, ...centre(unionBBox(items)!), r: -r0 }))
      : items.map((i) => (rotOf(i) ? applyXform(i, { s: 1, dx: 0, dy: 0, ...centre(i.bbox), r: -rotOf(i) }) : i))
    this.scene.replace(items, next)
  }

  /** Delete the selection; locked items stay (and stay selected). */
  deleteSelection(): void {
    const all = this.selectedItems()
    const items = all.filter((i) => !i.locked)
    const kept = all.filter((i) => i.locked)
    this.session.setState({ selectedIds: kept.map((i) => i.id) })
    this.scene.remove(items)
  }

  /** True when anything in the selection is locked (it can't be moved, resized or restyled). */
  selectionLocked(): boolean {
    return this.selectedItems().some((i) => i.locked)
  }

  /** Lock the selection (or unlock it, if all of it is locked already). Undoable. */
  toggleLockSelection(): void {
    const items = this.selectedItems()
    if (!items.length) return
    const lock = !items.every((i) => i.locked)
    this.scene.replace(
      items,
      items.map((i) => {
        const n = { ...i }
        if (lock) n.locked = true
        else delete n.locked
        return n
      })
    )
  }

  /** Replace the selected first-class ShapeItem (undoable). */
  replaceShapeItem(next: ShapeItem): void {
    const sel = this.selectedItems()
    if (sel.length !== 1 || sel[0].type !== 'shape' || sel[0].locked) return
    this.scene.replace([sel[0]], [next])
    this.setSelection([next])
  }

  /** Change the selected shape: another kind, another base, or another box (undoable). */
  updateShape(patch: Partial<ShapeSpec>): void {
    const sel = this.selectedItems()
    if (sel.length === 1 && sel[0].type === 'shape' && !sel[0].locked && this.features.shapeEditor) {
      let cur = sel[0]
      if (patch.kind && patch.kind !== cur.geo.kind) cur = this.features.shapeEditor.switchItemKind(cur, patch.kind)
      if (patch.base !== undefined) cur = this.features.shapeEditor.setItemSides(cur, patch.base)
      if (cur !== sel[0]) this.replaceShapeItem(cur)
      return
    }
    const legacy = editableShape(sel)
    if (!legacy || legacy.parts.some((p) => p.locked)) return
    this.replaceShape(patchShapeSpec(legacy.spec, patch))
  }

  /** Replace the selected shape's full spec (e.g. geometry reset from the shape-editor module). */
  replaceShape(spec: ShapeSpec): void {
    const sel = editableShape(this.selectedItems())
    if (!sel || sel.parts.some((p) => p.locked)) return
    const gid = sel.parts[0].groupId
    const inUserGroup = !!gid && this.scene.getItems().some((i) => i.groupId === gid && !sel.parts.includes(i as StrokeItem))
    const next = regenerateShape(sel.parts, spec, () => this.scene.allocZ(), inUserGroup)
    // Regenerated parts get new ids; the vertex / edge popover still points at the same shape.
    const pop = this.session.getState().shapePopover
    this.scene.replace(sel.parts, next)
    this.setSelection(next)
    if (pop && !this.session.getState().shapePopover) this.session.setState({ shapePopover: pop })
  }

  /** Copies of `items` with fresh ids, on top of everything, shifted by (dx, dy). */
  private cloneItems(items: Item[], dx: number, dy: number): Item[] {
    // Copies of a group form their own new group.
    const groupMap = new Map<string, string>()
    const regroup = (g?: string): string | undefined => {
      if (!g) return undefined
      if (!groupMap.has(g)) groupMap.set(g, newId())
      return groupMap.get(g)
    }
    return [...items]
      .sort((a, b) => a.z - b.z)
      .map((it) => {
        const copy = { ...applyXform(it, { s: 1, ax: 0, ay: 0, dx, dy }), id: newId(), z: this.scene.allocZ() }
        // Copies start unlocked.
        delete copy.locked
        const g = regroup(it.groupId)
        if (g) copy.groupId = g
        return copy
      })
  }

  duplicateSelection(): void {
    const items = this.selectedItems()
    if (!items.length) return
    const off = 24 / this.camera.zoom
    const copies = this.cloneItems(items, off, off)
    this.scene.add(copies)
    this.setSelection(copies)
  }

  // ---------------------------------------------------------------- clipboard

  /**
   * Set by the app while the open board may not be copied out (its owner did not allow it): an id for
   * that board. Items copied from it can be pasted back into it only, and other apps get nothing.
   */
  copyLock: string | null = null

  /** Handles a DOM copy/cut event. Returns true if it put board items on the clipboard. */
  copyToClipboard(e: ClipboardEvent, cut: boolean): boolean {
    const items = this.selectedItems()
    if (!items.length || !e.clipboardData) return false
    const file = serializeBoard({ items, background: prefsStore.getState().background, camera: this.camera })
    if (this.copyLock) {
      e.clipboardData.setData(CLIPBOARD_MIME, JSON.stringify({ ...file, lockedTo: this.copyLock }))
      if (cut) this.deleteSelection()
      return true
    }
    e.clipboardData.setData(CLIPBOARD_MIME, JSON.stringify(file))
    // Only text selected: other apps get the words themselves.
    const onlyText = items.every((i) => i.type === 'text')
    e.clipboardData.setData(
      'text/plain',
      onlyText ? [...items].sort((a, b) => a.bbox.minY - b.bbox.minY).map((i) => (i as TextItem).text).join('\n') : JSON.stringify(file)
    )
    if (cut) this.deleteSelection()
    return true
  }

  /** Handles a DOM paste event: board items first, then images. Returns true if handled. */
  pasteFromClipboard(e: ClipboardEvent): boolean {
    const data = e.clipboardData
    if (!data) return false
    let json = data.getData(CLIPBOARD_MIME) || data.getData(LEGACY_CLIPBOARD_MIME)
    if (!json) {
      const text = data.getData('text/plain')
      if (text.startsWith('{"format":"inkboard"')) json = text
    }
    if (json) {
      try {
        const parsed = JSON.parse(json) as BoardFile & { lockedTo?: unknown }
        // From a board that may not be copied out: only back into that board.
        if (parsed.lockedTo !== undefined && parsed.lockedTo !== this.copyLock) return true
        const { items } = deserializeBoard(parsed)
        this.placeAtCenter(items)
        return true
      } catch {
        // Not our data after all; fall through to images.
      }
    }
    const files = [...data.files].filter(isImageFile)
    if (files.length) {
      void this.insertImages(files)
      return true
    }
    const text = data.getData('text/plain')
    if (text.trim()) {
      this.insertText(text)
      return true
    }
    return false
  }

  /** Add copies of `items` centred in the viewport, selected (paste, templates). */
  placeAtCenter(items: Item[]): void {
    const box = unionBBox(items)
    if (!box) return
    const c = screenToWorld(this.camera, this.view().width / 2, this.view().height / 2)
    // Keep the dot-paper alignment: shift by whole 24-unit cells.
    const snap = (v: number): number => Math.round(v / 24) * 24
    const copies = this.cloneItems(items, snap(c.x - (box.minX + box.maxX) / 2), snap(c.y - (box.minY + box.maxY) / 2))
    this.scene.add(copies)
    this.session.setState({ tool: 'rectSelect' })
    this.setSelection(copies)
  }

  // ---------------------------------------------------------------- coordinate graphs

  /** Insert a coordinate line/plane centred in the view, origin on a dot-paper point. */
  insertGraph(params: GraphParams): string {
    const p = sanitizeGraph(params)
    const c = screenToWorld(this.camera, this.view().width / 2, this.view().height / 2)
    // Centre the graph's box in the view.
    const b0 = graphBBox({ ...p, ox: 0, oy: 0 })
    const midX = (b0.minX + b0.maxX) / 2
    const midY = -(b0.minY + b0.maxY) / 2
    const snap = (v: number): number => Math.round(v / 24) * 24
    const g: GraphItem = {
      ...p,
      type: 'graph',
      id: newId(),
      z: this.scene.allocZ(),
      ox: snap(c.x - midX),
      oy: snap(c.y + midY),
      color: '#1e1e1e',
      bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 }
    }
    g.bbox = graphBBox(g)
    this.scene.add([g])
    this.session.setState({ tool: 'rectSelect' })
    this.setSelection([g])
    return g.id
  }

  /** Put a ready shape (built around 0, 0) in the middle of the view and select it (undoable). */
  insertShapeItem(shape: ShapeItem): string {
    const c = screenToWorld(this.camera, this.view().width / 2, this.view().height / 2)
    const b = shape.bbox
    const moved = applyXform(shape, { s: 1, ax: 0, ay: 0, dx: c.x - (b.minX + b.maxX) / 2, dy: c.y - (b.minY + b.maxY) / 2 }) as ShapeItem
    const item: ShapeItem = { ...moved, id: newId(), z: this.scene.allocZ() }
    this.scene.add([item])
    this.session.setState({ tool: 'rectSelect' })
    this.setSelection([item])
    return item.id
  }

  /** The functions the selected formulas stand for (formulas that are no function are left out). */
  selectedPlots(): PlotFn[] {
    const formulas = this.selectedItems()
      .filter((i): i is FormulaItem => i.type === 'formula')
      .sort((a, b) => a.bbox.minY - b.bbox.minY || a.bbox.minX - b.bbox.minX)
    const fns: PlotFn[] = []
    for (const f of formulas) {
      const p = plotFormula(f.rows)
      if (!p || fns.length === MAX_FNS) continue
      // The left side (y =, s(t) =) becomes the function's name and variable.
      const rows = f.rows.slice(plotHead(f.rows).len)
      fns.push({
        expr: rowsToText(rows, p.arg),
        color: FN_COLORS[fns.length % FN_COLORS.length],
        rows,
        ...(p.name && p.name !== 'y' ? { name: p.name } : {}),
        ...(p.arg !== 'x' ? { arg: p.arg } : {})
      })
    }
    return fns
  }

  /**
   * A coordinate plane next to the selection with the graphs of the selected formulas, its function
   * panel open (to set the range, the name, the variable). Undoable as one step.
   */
  plotSelected(): void {
    const fns = this.selectedPlots()
    const box = this.selectionBBox()
    if (!fns.length || !box) return
    const p = sanitizeGraph({ ...DEFAULT_PLANE, fns })
    const b0 = graphBBox({ ...p, ox: 0, oy: 0 })
    const snap = (v: number): number => Math.round(v / 24) * 24
    const g: GraphItem = {
      ...p,
      type: 'graph',
      id: newId(),
      z: this.scene.allocZ(),
      // Right of the formulas, centred on them vertically.
      ox: snap(box.maxX + 48 - b0.minX),
      oy: snap((box.minY + box.maxY) / 2 - (b0.minY + b0.maxY) / 2),
      color: '#1e1e1e',
      bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 }
    }
    g.bbox = graphBBox(g)
    this.scene.add([g])
    this.session.setState({ tool: 'rectSelect' })
    this.setSelection([g])
    this.session.setState({ fnPanel: { id: g.id, session: Date.now() } })
  }

  /**
   * Live function edit from the function panel: the board shows it at once; all edits made during one
   * opening of the panel (`session`) are a single undo step.
   */
  setGraphFns(id: string, fns: PlotFn[], opts: { hideFormulas: boolean; points?: GraphPoints }, session: number): void {
    const old = this.scene.getById([id])[0]
    if (!old || old.type !== 'graph') return
    const clean = sanitizeGraph({ ...old, fns, hideFormulas: opts.hideFormulas, points: opts.points })
    const next: GraphItem = { ...old, ...clean }
    if (!clean.fns) delete next.fns
    if (!clean.hideFormulas) delete next.hideFormulas
    if (!clean.points) delete next.points
    const same = (a: GraphItem): string => JSON.stringify([a.fns ?? [], !!a.hideFormulas, a.points ?? {}])
    if (same(next) === same(old)) return
    next.bbox = graphBBox(next)
    this.scene.replaceMerged([old], [next], `fns:${id}:${session}`)
  }

  /** Fit a plane's axes to the curves drawn on it (undoable); false when there is nothing to fit to. */
  fitGraph(id: string): boolean {
    const old = this.scene.getById([id])[0]
    if (!old || old.type !== 'graph') return false
    const r = fitRanges(old)
    if (!r) return false
    if (r.xMin === old.xMin && r.xMax === old.xMax && r.yMin === old.yMin && r.yMax === old.yMax) return true
    this.updateGraph(id, { ...old, ...r })
    return true
  }

  /**
   * Line a coordinate line / plane up with the paper grid (undoable): one unit becomes a whole number
   * of cells and the origin sits on a grid point. False when it already was.
   */
  alignGraphToGrid(id: string, step: readonly [number, number]): boolean {
    const old = this.scene.getById([id])[0]
    if (!old || old.type !== 'graph') return false
    const next = alignedGraph(old, step)
    if (next.unit === old.unit && next.ox === old.ox && next.oy === old.oy) return false
    this.scene.replace([old], [next])
    return true
  }

  /** Re-configure an inserted graph (undoable). */
  updateGraph(id: string, params: GraphParams): void {
    const old = this.scene.getById([id])[0]
    if (!old || old.type !== 'graph') return
    // The settings dialog does not edit the functions: the plane keeps its own (set by the function panel).
    const next: GraphItem = { ...old, ...sanitizeGraph({ ...params, fns: old.fns, hideFormulas: old.hideFormulas, points: old.points }) }
    next.bbox = graphBBox(next)
    this.scene.replace([old], [next])
  }

  // ---------------------------------------------------------------- instruments

  /** Show the ruler in the middle of the view, or hide it. */
  toggleRuler(): void {
    if (this.session.getState().ruler) {
      this.session.setState({ ruler: null })
      return
    }
    const { width, height } = this.view()
    const c = screenToWorld(this.camera, width / 2, height / 2)
    const maxCm = Math.max(4, Math.floor((width * 0.55) / this.camera.zoom / CM))
    const size = Math.min(12, maxCm) * CM
    this.session.setState({ ruler: { kind: 'ruler', x: c.x, y: c.y, rot: 0, size } })
  }

  /** Show a 45° or 30°/60° set square in the middle of the view, switch between them, or hide it. */
  toggleSetSquare(kind: 'square45' | 'square60'): void {
    const cur = this.session.getState().setSquare
    if (cur?.kind === kind) {
      this.session.setState({ setSquare: null })
      return
    }
    if (cur) {
      this.session.setState({ setSquare: { ...cur, kind } })
      return
    }
    const { width, height } = this.view()
    const c = screenToWorld(this.camera, width / 2, height / 2)
    const maxCm = Math.max(4, Math.floor((Math.min(width, height) * 0.42) / this.camera.zoom / CM))
    const size = Math.min(10, maxCm) * CM
    this.session.setState({ setSquare: { kind, x: c.x, y: c.y + size * 0.1, rot: 0, size } })
  }

  /** Show the compass in the middle of the view (legs open 4 cells), or hide it. */
  toggleCompass(): void {
    if (this.session.getState().compass) {
      this.session.setState({ compass: null })
      return
    }
    const { width, height } = this.view()
    const c = screenToWorld(this.camera, width / 2, height / 2)
    const r = Math.min(COMPASS_CELL * 4, (Math.min(width, height) * 0.25) / this.camera.zoom)
    this.session.setState({ compass: { x: c.x - r / 2, y: c.y + r * 0.3, r, a: 0 } })
  }

  toggleProtractor(): void {
    if (this.session.getState().protractor) {
      this.session.setState({ protractor: null })
      return
    }
    const { width, height } = this.view()
    // A quarter of the short side: big enough to read, small enough to leave room for the drawing.
    const r = (Math.min(width, height) * 0.25) / this.camera.zoom
    const c = screenToWorld(this.camera, width / 2, height / 2)
    this.session.setState({ protractor: { x: c.x, y: c.y + r * 0.45, r, rot: 0 } })
  }

  // ---------------------------------------------------------------- images

  /** Insert image files at a screen point (defaults to the viewport centre). */
  async insertImages(files: File[], sx?: number, sy?: number): Promise<void> {
    const images = files.filter(isImageFile)
    let offset = 0
    const inserted: Item[] = []
    for (const file of images) {
      try {
        const rawSrc = await readFileAsDataURL(file)
        const img = await loadImage(rawSrc)
        const src = normalizeImageDataUrl(rawSrc, img)
        const cam = this.camera
        const { width, height } = this.view()
        const center = screenToWorld(cam, sx ?? width / 2, sy ?? height / 2)
        // Fit into ~60% of the visible area, never upscale. The original pixels are kept as-is.
        const maxW = (width / cam.zoom) * 0.6
        const maxH = (height / cam.zoom) * 0.6
        const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight)
        const w = img.naturalWidth * scale
        const h = img.naturalHeight * scale
        const x = center.x - w / 2 + offset
        const y = center.y - h / 2 + offset
        offset += 24 / cam.zoom
        const item: ImageItem = {
          type: 'image',
          id: newId(),
          z: this.scene.allocZ(),
          src,
          x,
          y,
          w,
          h,
          bbox: { minX: x, minY: y, maxX: x + w, maxY: y + h }
        }
        this.scene.add([item])
        inserted.push(item)
      } catch {
        // Skip files the current browser cannot decode without blocking other dropped images.
      }
    }
    if (inserted.length) {
      this.session.setState({ tool: 'rectSelect' })
      this.setSelection(inserted)
    }
  }

  loadData(data: BoardData): void {
    this.preview = null
    this.session.setState({ selectedIds: [] })
    prefsStore.setState(({ background }) => ({ background: withPattern(background, bgPattern(data.background)) }))
    this.scene.load(data.items)
    this.setCamera(data.camera)
  }
}

/**
 * A new editor for one board. The app creates it (one per open board) and hands it to the board UI
 * with <EditorProvider>; nothing else creates editors or keeps a global one.
 */
export function createEditor({ modules }: { modules: readonly FeatureModule[] }): Editor {
  const editor = new Editor(modules)
  // Dev builds only: lets UI tests in the browser inspect the latest board's state.
  if (import.meta.env.DEV) {
    const w = window as unknown as { __penrill: Editor; __penrillPrefs: typeof prefsStore }
    w.__penrill = editor
    w.__penrillPrefs = prefsStore
  }
  return editor
}
