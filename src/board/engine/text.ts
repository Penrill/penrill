import { inkColor } from './surface'
import { turnedBBox } from '@penrill/core/geometry'
import type { BBox, TextAlign, TextItem, TextRun } from '@penrill/core/types'

/**
 * Text on the board: lines (Enter = new line) of differently formatted runs (colour, size, bold,
 * italic, underline, strikethrough, sub / superscript, highlight, outline), sized in board
 * units so it zooms. The layout here matches how the in-place editor (a contenteditable with the same
 * font and line-height) lays the same text out. Lines can be aligned left / centre / right / justified
 * inside the text's box and spaced wider.
 */
export const TEXT_FONT = 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
export const TEXT_LINE_HEIGHT = 1.25
export const TEXT_SIZES = [16, 24, 36, 56]
/** Font sizes offered in the size list; grow / shrink step along it. */
export const FONT_SIZE_STEPS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96, 112, 128, 160, 200, 260, 320, 400]
export const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3]
/** Sub / superscript letters: their size and how far their baseline moves, as parts of the run's size. */
export const SCRIPT_SCALE = 0.62
const SUP_RISE = 0.36
const SUB_DROP = 0.14
/** Outline width as a part of the drawn font size. */
export const OUTLINE_WIDTH = 0.08
/** Highlight band inside the letters' content box (from / to, as parts of its height). */
export const HIGHLIGHT_BAND = [0.08, 0.96] as const

export type CaseMode = 'sentence' | 'lower' | 'upper' | 'title' | 'toggle'

/** A run with every format field filled in ('' = none for the optional colours and script). */
export interface FullRun {
  text: string
  color: string
  size: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  script: '' | 'sub' | 'sup'
  highlight: string
  outline: string
}

/** A format change: only the fields it sets. */
export type FormatPatch = Partial<Omit<FullRun, 'text'>>

const FLAG_KEYS = ['bold', 'italic', 'underline', 'strike'] as const
const STR_KEYS = ['script', 'highlight', 'outline'] as const
export const FORMAT_KEYS = ['color', 'size', ...FLAG_KEYS, ...STR_KEYS] as const

/** The look of plain text: no flags, no extra colours. */
export const PLAIN: Omit<FullRun, 'text' | 'color' | 'size'> = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  script: '',
  highlight: '',
  outline: ''
}

type RunsLike = Pick<TextItem, 'text' | 'size' | 'color' | 'runs'>
type TextLike = RunsLike & Pick<TextItem, 'align' | 'spacing'>

/** The text's runs with the item's colour / size filled in where a run doesn't set its own. */
export function fullRuns(t: RunsLike): FullRun[] {
  const runs: TextRun[] = t.runs?.length ? t.runs : [{ text: t.text }]
  return runs.map((r) => ({
    text: r.text,
    color: r.color ?? t.color,
    size: r.size ?? t.size,
    bold: !!r.bold,
    italic: !!r.italic,
    underline: !!r.underline,
    strike: !!r.strike,
    script: r.script === 'sub' || r.script === 'sup' ? r.script : '',
    highlight: r.highlight ?? '',
    outline: r.outline ?? ''
  }))
}

export const sameFormat = (a: Omit<FullRun, 'text'>, b: Omit<FullRun, 'text'>): boolean => FORMAT_KEYS.every((k) => a[k] === b[k])

const isPlain = (r: FullRun): boolean => FLAG_KEYS.every((k) => !r[k]) && STR_KEYS.every((k) => !r[k])

/** Drops the fields a patch leaves unset. */
export function cleanPatch(p: FormatPatch): FormatPatch {
  const o: Record<string, unknown> = {}
  for (const k of FORMAT_KEYS) if (p[k] !== undefined) o[k] = p[k]
  return o as FormatPatch
}

/** Joins neighbouring runs with the same formatting and drops empty ones. */
export function mergeRuns(runs: FullRun[]): FullRun[] {
  const out: FullRun[] = []
  for (const r of runs) {
    if (!r.text) continue
    const last = out[out.length - 1]
    if (last && sameFormat(last, r)) out[out.length - 1] = { ...last, text: last.text + r.text }
    else out.push({ ...r })
  }
  return out
}

/**
 * Item fields for formatted text: the base colour / size are the most common colour and the smallest
 * size (the editor's line floor); `runs` only when some piece differs from that.
 */
export function textFields(full: FullRun[], fallback: { color: string; size: number }): Pick<TextItem, 'text' | 'color' | 'size' | 'runs'> {
  const runs = mergeRuns(full)
  const text = runs.map((r) => r.text).join('')
  if (!runs.length) return { text, color: fallback.color, size: fallback.size }
  const count = new Map<string, number>()
  for (const r of runs) count.set(r.color, (count.get(r.color) ?? 0) + r.text.length)
  const color = [...count].sort((a, b) => b[1] - a[1])[0][0]
  const size = Math.min(...runs.map((r) => r.size))
  if (runs.length === 1 && runs[0].color === color && isPlain(runs[0])) return { text, color, size }
  return {
    text,
    color,
    size,
    runs: runs.map((r) => {
      const o: TextRun = { text: r.text }
      if (r.color !== color) o.color = r.color
      if (r.size !== size) o.size = r.size
      for (const k of FLAG_KEYS) if (r[k]) o[k] = true
      if (r.script) o.script = r.script
      if (r.highlight) o.highlight = r.highlight
      if (r.outline) o.outline = r.outline
      return o
    })
  }
}

/** Applies a format change to every run of the text (whole-item restyle from the selection bar). */
export function formatAll(t: RunsLike, patch: FormatPatch): Pick<TextItem, 'text' | 'color' | 'size' | 'runs'> {
  const runs = fullRuns(t)
  let scale = 1
  // A new size keeps the relative sizes: the smallest run gets the new size, others scale with it.
  if (patch.size) scale = patch.size / Math.min(...runs.map((r) => r.size))
  const { size: _size, ...rest } = cleanPatch(patch)
  return textFields(
    runs.map((r) => ({ ...r, size: r.size * scale, ...rest })),
    t
  )
}

/** Scales all font sizes of a text (resize handles). */
export function scaleRuns(runs: TextRun[] | undefined, s: number): TextRun[] | undefined {
  return runs?.map((r) => (r.size ? { ...r, size: r.size * s } : r))
}

/** The next size up / down the size list (grow / shrink font). */
export function stepFontSize(size: number, dir: 1 | -1): number {
  if (dir > 0) return FONT_SIZE_STEPS.find((s) => s > size + 0.01) ?? Math.min(Math.round(size * 1.2), 1000)
  for (let i = FONT_SIZE_STEPS.length - 1; i >= 0; i--) if (FONT_SIZE_STEPS[i] < size - 0.01) return FONT_SIZE_STEPS[i]
  return Math.max(4, size - 1)
}

/** Font size of the letters actually drawn (sub / superscript are smaller). */
export const drawnSize = (r: Pick<FullRun, 'size' | 'script'>): number => (r.script ? r.size * SCRIPT_SCALE : r.size)
/** How far the letters' baseline is raised above the line's baseline (negative = lowered). */
export const scriptRise = (r: Pick<FullRun, 'size' | 'script'>): number =>
  r.script === 'sup' ? r.size * SUP_RISE : r.script === 'sub' ? -r.size * SUB_DROP : 0

export const runFont = (r: Pick<FullRun, 'bold' | 'italic'>, size: number): string =>
  `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}${size}px ${TEXT_FONT}`

let measureCtx: OffscreenCanvasRenderingContext2D | null = null
let fontBox: { a: number; d: number } | null = null

function mctx(): OffscreenCanvasRenderingContext2D {
  measureCtx ??= new OffscreenCanvas(1, 1).getContext('2d')!
  return measureCtx
}

/** The font's ascent / descent per unit size (its content box, as CSS uses it). */
export function fontAscDesc(): { a: number; d: number } {
  if (fontBox) return fontBox
  const c = mctx()
  c.font = `100px ${TEXT_FONT}`
  const m = c.measureText('Hg')
  fontBox = { a: (m.fontBoundingBoxAscent || 80) / 100, d: (m.fontBoundingBoxDescent || 20) / 100 }
  return fontBox
}

/**
 * Where the baseline sits in a line, as in CSS: each font size s puts s·(LH/2 + (A−D)/2) above the
 * baseline and s·(LH/2 − (A−D)/2) below (A / D = the font's ascent / descent per unit size).
 */
function lineMetrics(spacing: number): { above: number; below: number } {
  const { a, d } = fontAscDesc()
  const lh = TEXT_LINE_HEIGHT * spacing
  return { above: lh / 2 + (a - d) / 2, below: lh / 2 - (a - d) / 2 }
}

function width(text: string, r: FullRun): number {
  const c = mctx()
  // Measure at a fixed size and scale, so the box doesn't depend on rounding at small sizes.
  c.font = runFont(r, 100)
  return c.measureText(text).width * (drawnSize(r) / 100)
}

export interface TextPiece {
  text: string
  run: FullRun
  x: number
  w: number
}
export interface TextLine {
  top: number
  baseline: number
  h: number
  w: number
  pieces: TextPiece[]
}
export interface TextLayout {
  w: number
  h: number
  lines: TextLine[]
}

const layouts = new WeakMap<object, TextLayout>()

export const textSpacing = (t: Pick<TextItem, 'spacing'>): number => (t.spacing && t.spacing > 0 ? t.spacing : 1)

/** Line-by-line layout relative to the text's top-left corner (cached per item object). */
export function layoutText(t: TextLike): TextLayout {
  const hit = layouts.get(t)
  if (hit) return hit
  const { above, below } = lineMetrics(textSpacing(t))
  type Raw = { pieces: TextPiece[]; up: number; down: number }
  // The editor's own font size (the item's size) is the floor of every line, as in CSS.
  const newLine = (): Raw => ({ pieces: [], up: t.size * above, down: t.size * below })
  const raw: Raw[] = [newLine()]
  const extend = (l: Raw, r: FullRun): void => {
    const f = drawnSize(r)
    const rise = scriptRise(r)
    // Sub / superscript letters sit in a box of the run's full size (the editor nests them so), plus their own.
    l.up = Math.max(l.up, rise + f * above, r.size * above)
    l.down = Math.max(l.down, f * below - rise, r.size * below)
  }
  for (const run of fullRuns(t)) {
    const segs = run.text.split('\n')
    segs.forEach((seg, i) => {
      if (i > 0) {
        // The line break belongs to the line it ends, so its size counts there.
        extend(raw[raw.length - 1], run)
        raw.push(newLine())
      }
      if (!seg) return
      const line = raw[raw.length - 1]
      line.pieces.push({ text: seg, run, x: 0, w: width(seg, run) })
      extend(line, run)
    })
  }
  let y = 0
  let maxW = 0
  const lines: TextLine[] = raw.map((l) => {
    let x = 0
    for (const p of l.pieces) {
      p.x = x
      x += p.w
    }
    maxW = Math.max(maxW, x)
    const line: TextLine = { top: y, baseline: y + l.up, h: l.up + l.down, w: x, pieces: l.pieces }
    y += line.h
    return line
  })
  const W = Math.max(maxW, t.size * 0.3)
  alignLines(lines, W, t.align ?? 'left')
  const out = { w: W, h: y, lines }
  layouts.set(t, out)
  return out
}

/** Moves lines to their place in a box W wide; justified lines stretch their spaces to the full width. */
function alignLines(lines: TextLine[], W: number, align: TextAlign): void {
  lines.forEach((line, i) => {
    const room = W - line.w
    if (room <= 0.01 || align === 'left') return
    if (align === 'center' || align === 'right') {
      const dx = align === 'center' ? room / 2 : room
      for (const p of line.pieces) p.x += dx
      return
    }
    // Justify: every line but a paragraph's last (the text's last line, or one before an empty line).
    const next = lines[i + 1]
    if (!next || !next.pieces.length) return
    const chunks: TextPiece[] = []
    for (const p of line.pieces) for (const c of p.text.match(/\S+\s*|\s+/g) ?? []) chunks.push({ text: c, run: p.run, x: 0, w: width(c, p.run) })
    // Spaces at the line's end don't stretch.
    let last = chunks.length - 1
    while (last > 0 && !/\S/.test(chunks[last].text)) last--
    const gaps = chunks.slice(0, last).filter((c) => /\s$/.test(c.text)).length
    if (!gaps) return
    const extra = (W - chunks.reduce((n, c) => n + c.w, 0)) / gaps
    let x = 0
    chunks.forEach((c, k) => {
      c.x = x
      x += c.w + (k < last && /\s$/.test(c.text) ? extra : 0)
    })
    line.pieces = chunks
    line.w = W
  })
}

/** Width / height of a plain text block in board units. */
export function measureText(text: string, size: number): { w: number; h: number } {
  const l = layoutText({ text, size, color: '#000' })
  return { w: l.w, h: l.h }
}

/** The text's own (unturned) box: x, y is its top-left corner. */
export function textBox(t: Pick<TextItem, 'x' | 'y'> & TextLike): BBox {
  const { w, h } = layoutText(t)
  return { minX: t.x, minY: t.y, maxX: t.x + w, maxY: t.y + h }
}

/** Bounds on the board, turned text included. */
export function textBBox(t: Pick<TextItem, 'x' | 'y' | 'rot'> & TextLike): BBox {
  return turnedBBox(textBox(t), t.rot)
}

interface PieceGeom {
  x: number
  /** Baseline of the letters (moved for sub / superscript). */
  y: number
  f: number
  /** Highlight band. */
  mark: { y: number; h: number }
  underline: { y: number; h: number }
  strike: { y: number; h: number }
}

function pieceGeom(t: TextItem, line: TextLine, p: TextPiece): PieceGeom {
  const { a, d } = fontAscDesc()
  const f = drawnSize(p.run)
  const base = t.y + line.baseline
  const y = base - scriptRise(p.run)
  // The highlight covers the run's full size on the line, also behind smaller sub / superscript letters.
  const s = p.run.size
  const top = base - s * a
  const ch = s * (a + d)
  const th = Math.max(f * 0.06, 0.5)
  return {
    x: t.x + p.x,
    y,
    f,
    mark: { y: top + ch * HIGHLIGHT_BAND[0], h: ch * (HIGHLIGHT_BAND[1] - HIGHLIGHT_BAND[0]) },
    underline: { y: y + f * 0.12, h: th },
    strike: { y: y - f * 0.3, h: th }
  }
}

export function drawText(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, t: TextItem): void {
  ctx.save()
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  const lines = layoutText(t).lines
  // Highlights first, so one never covers the letters of a neighbouring line.
  for (const line of lines) {
    for (const p of line.pieces) {
      if (!p.run.highlight) continue
      const g = pieceGeom(t, line, p)
      ctx.fillStyle = p.run.highlight
      ctx.fillRect(g.x, g.mark.y, p.w, g.mark.h)
    }
  }
  for (const line of lines) {
    for (const p of line.pieces) {
      const g = pieceGeom(t, line, p)
      ctx.font = runFont(p.run, g.f)
      if (p.run.outline) {
        ctx.strokeStyle = inkColor(p.run.outline)
        ctx.lineWidth = g.f * OUTLINE_WIDTH
        ctx.lineJoin = 'round'
        ctx.strokeText(p.text, g.x, g.y)
      }
      ctx.fillStyle = inkColor(p.run.color)
      ctx.fillText(p.text, g.x, g.y)
      if (p.run.underline) ctx.fillRect(g.x, g.underline.y, p.w, g.underline.h)
      if (p.run.strike) ctx.fillRect(g.x, g.strike.y, p.w, g.strike.h)
    }
  }
  ctx.restore()
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const r2 = (v: number): string => (Math.round(v * 100) / 100).toString()

export function textSvg(t: TextItem): string {
  const backs: string[] = []
  const spans: string[] = []
  for (const line of layoutText(t).lines) {
    for (const p of line.pieces) {
      const r = p.run
      const g = pieceGeom(t, line, p)
      const rect = (y: number, h: number, fill: string): string =>
        `<rect x="${r2(g.x)}" y="${r2(y)}" width="${r2(p.w)}" height="${r2(h)}" fill="${esc(fill)}"/>`
      if (r.highlight) backs.push(rect(g.mark.y, g.mark.h, r.highlight))
      const deco = [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ')
      const attrs = [
        `x="${r2(g.x)}"`,
        `y="${r2(g.y)}"`,
        `font-size="${r2(g.f)}"`,
        `fill="${esc(inkColor(r.color))}"`,
        r.bold ? 'font-weight="bold"' : '',
        r.italic ? 'font-style="italic"' : '',
        deco ? `text-decoration="${deco}"` : '',
        r.outline ? `stroke="${esc(inkColor(r.outline))}" stroke-width="${r2(g.f * OUTLINE_WIDTH)}" stroke-linejoin="round" paint-order="stroke"` : ''
      ]
      spans.push(`<tspan ${attrs.filter(Boolean).join(' ')}>${esc(p.text)}</tspan>`)
    }
  }
  const text = `<text font-family="${esc(TEXT_FONT)}" xml:space="preserve">${spans.join('')}</text>`
  return backs.length ? `<g>${backs.join('')}${text}</g>` : text
}

/** Applies a format change to the characters [start, end) of a run list (the in-place editor). */
export function formatRange(runs: FullRun[], start: number, end: number, patch: FormatPatch): FullRun[] {
  const clean = cleanPatch(patch)
  const out: FullRun[] = []
  let pos = 0
  for (const r of runs) {
    const a = pos
    const b = pos + r.text.length
    pos = b
    const s = Math.max(a, start)
    const e = Math.min(b, end)
    if (s >= e) {
      out.push(r)
      continue
    }
    if (s > a) out.push({ ...r, text: r.text.slice(0, s - a) })
    out.push({ ...r, ...clean, text: r.text.slice(s - a, e - a) })
    if (e < b) out.push({ ...r, text: r.text.slice(e - a) })
  }
  return mergeRuns(out)
}

/** The formatting shared by all characters in [start, end); an empty range looks at the character before it. */
export function commonFormat(runs: FullRun[], start: number, end: number): FormatPatch {
  if (start === end) {
    start = Math.max(0, start - 1)
    end = start + 1
  }
  let common: Record<string, unknown> | null = null
  let pos = 0
  for (const r of runs) {
    const a = pos
    pos += r.text.length
    if (Math.min(pos, end) <= Math.max(a, start)) continue
    if (!common) {
      common = {}
      for (const k of FORMAT_KEYS) common[k] = r[k]
    } else for (const k of FORMAT_KEYS) if (common[k] !== r[k]) delete common[k]
  }
  return (common ?? {}) as FormatPatch
}

/** Changes the letter case of the characters [start, end), keeping their formatting. */
export function caseRange(runs: FullRun[], start: number, end: number, mode: CaseMode): FullRun[] {
  const all = runs.map((r) => r.text).join('')
  const chars = [...all]
  // Work on UTF-16 offsets: map each code point's start offset.
  let off = 0
  const out: string[] = []
  let prev = all.slice(0, Math.max(0, start)) // context before the range decides sentence / word starts
  for (const ch of chars) {
    const at = off
    off += ch.length
    if (at < start || at >= end) {
      out.push(ch)
      if (at >= start) prev += ch
      continue
    }
    let next: string
    if (mode === 'upper') next = ch.toUpperCase()
    else if (mode === 'lower') next = ch.toLowerCase()
    else if (mode === 'toggle') next = ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()
    else if (mode === 'title') next = /(^|[\s\-("«“])$/u.test(prev) ? ch.toUpperCase() : ch.toLowerCase()
    else next = /(^|[.!?…]\s+|\n\s*)$/u.test(prev) ? ch.toUpperCase() : ch.toLowerCase()
    // A letter whose other case is longer (ß → SS) stays as it is, so formatting offsets don't move.
    if (next.length !== ch.length) next = ch
    out.push(next)
    prev += ch
  }
  const text = out.join('')
  let pos = 0
  return runs.map((r) => {
    const piece = text.slice(pos, pos + r.text.length)
    pos += r.text.length
    return { ...r, text: piece }
  })
}

/** Cuts trailing whitespace off a run list. */
export function trimRunsEnd(runs: FullRun[]): FullRun[] {
  const out = runs.map((r) => ({ ...r }))
  while (out.length) {
    const last = out[out.length - 1]
    last.text = last.text.replace(/\s+$/, '')
    if (last.text) break
    out.pop()
  }
  return out
}
