import * as Headless from '@headlessui/react'
import { Bars2Icon } from '@heroicons/react/20/solid'
import clsx from 'clsx'
import type { ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useEditor, useSession } from '../editorContext'
import { commonFormat, TEXT_SIZES, type CaseMode, type FormatPatch } from '../engine/text'
import { useT } from '../i18n'
import { shortcutKey } from '../shortcuts'
import { DEFAULT_TEXT_STYLE, HIGHLIGHTER_COLORS, HIGHLIGHTER_SIZES, lookOf, PEN_COLORS, PEN_SIZES, type InkSlot, prefsStore, usePrefs } from '../store'
import type { TextAlign } from '@penrill/core/types'
import { TextFormatControls } from './TextFormatControls'
import { useTextSelection } from './textSelection'
import type { SelectToolId } from '../toolbarLayout'
import { allPlacedTools, flyoutAnchor, isVerticalDock, type OptionsDock } from '../workspaceLayout'
import { Bar, BarDivider, FlyoutPanel, PanelTitle, Segmented, ToolButton } from './chrome'
import { StyleIcon } from './icons'
import { LineStyleControls, SizeSlider } from './LineStyle'
import { isSelectMode, SELECT_MODES } from './ToolBar'
import { useWorkspaceCustomize } from './WorkspaceCustomizer'

const ERASER_QUICK_SIZES = [8, 16, 32, 56]

function Swatches({
  colors,
  value,
  onChange,
  grid,
  vertical
}: {
  colors: string[]
  value: string
  onChange: (color: string) => void
  grid?: boolean
  vertical?: boolean
}) {
  const t = useT()
  return (
    <div
      role="radiogroup"
      aria-label={t('options.color')}
      className={
        grid
          ? 'grid grid-cols-6 gap-1'
          : vertical
            ? 'flex shrink-0 flex-col items-center gap-0.5'
            : 'flex shrink-0 items-center gap-0.5'
      }
    >
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value.toLowerCase() === c.toLowerCase()}
          aria-label={c}
          title={c}
          onClick={() => onChange(c)}
          className="group flex size-8 items-center justify-center rounded-full"
        >
          <span
            style={{ background: c }}
            className={clsx(
              'size-6 rounded-full ring-1 ring-zinc-950/15 ring-inset transition-transform duration-100 dark:ring-white/20',
              'group-hover:scale-110 group-aria-checked:scale-100 group-aria-checked:outline-2 group-aria-checked:outline-offset-2 group-aria-checked:outline-blue-500'
            )}
          />
        </button>
      ))}
      <CustomColor colors={colors} value={value} onChange={onChange} />
    </div>
  )
}

/** Last swatch: the system colour picker for any colour that is not in the row (as in the shape style panel). */
function CustomColor({ colors, value, onChange }: { colors: string[]; value: string; onChange: (color: string) => void }) {
  const t = useT()
  const custom = !colors.some((c) => c.toLowerCase() === value.toLowerCase())
  return (
    <label
      title={t('sel.otherColor')}
      aria-label={t('sel.otherColor')}
      aria-checked={custom}
      className="group relative flex size-8 cursor-pointer items-center justify-center rounded-full"
    >
      <span
        style={{
          background: custom ? value : 'conic-gradient(#e03131, #f59f00, #2f9e44, #0c8599, #1971c2, #6741d9, #c2255c, #e03131)'
        }}
        className={clsx(
          'size-6 rounded-full ring-1 ring-zinc-950/15 ring-inset transition-transform duration-100 dark:ring-white/20',
          'group-hover:scale-110 group-aria-checked:scale-100 group-aria-checked:outline-2 group-aria-checked:outline-offset-2 group-aria-checked:outline-blue-500'
        )}
      />
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#1971c2'}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  )
}

function Sizes({
  sizes,
  value,
  onChange,
  spread,
  vertical
}: {
  sizes: number[]
  value: number
  onChange: (size: number) => void
  spread?: boolean
  vertical?: boolean
}) {
  const t = useT()
  const max = Math.max(...sizes)
  return (
    <div
      role="radiogroup"
      aria-label={t('line.width')}
      className={clsx(
        'flex shrink-0 items-center',
        vertical ? 'flex-col gap-0.5' : spread ? 'justify-between' : 'gap-0.5'
      )}
    >
      {sizes.map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={value === s}
          aria-label={`${s}`}
          title={`${s}`}
          onClick={() => onChange(s)}
          className={clsx(
            'flex size-8 items-center justify-center rounded-lg',
            value === s ? 'bg-blue-500/12 ring-1 ring-blue-500/40 ring-inset dark:bg-blue-500/25' : 'hover:bg-zinc-950/5 dark:hover:bg-white/10'
          )}
        >
          {/* In the text colour, not the ink's: a black pen on a dark bar or yellow on white would vanish. */}
          <span className="rounded-full bg-zinc-700 dark:bg-zinc-200" style={{ width: 4 + (s / max) * 16, height: 4 + (s / max) * 16 }} />
        </button>
      ))}
    </div>
  )
}

/** Less frequent settings of the current tool, behind one button at the end of the strip. */
function More({ label, edge, children }: { label: string; edge: OptionsDock; children: ReactNode }) {
  return (
    <Headless.Popover className="flex">
      <Headless.PopoverButton as={ToolButton} label={label}>
        <StyleIcon />
      </Headless.PopoverButton>
      <FlyoutPanel anchor={flyoutAnchor(edge)} className="line-style-flyout w-80">
        <PanelTitle>{label}</PanelTitle>
        {children}
      </FlyoutPanel>
    </Headless.Popover>
  )
}

function InkOptions({
  slot,
  colors,
  sizes,
  edge,
  onChange
}: {
  slot: InkSlot
  colors: string[]
  sizes: number[]
  edge: OptionsDock
  onChange: (patch: Partial<InkSlot>) => void
}) {
  const t = useT()
  const vertical = isVerticalDock(edge)
  return (
    <>
      <Swatches colors={colors} value={slot.color} onChange={(color) => onChange({ color })} vertical={vertical} />
      <BarDivider vertical={!vertical} />
      <Sizes sizes={sizes} value={slot.size} onChange={(size) => onChange({ size })} vertical={vertical} />
      <BarDivider vertical={!vertical} />
      <More label={t('options.style')} edge={edge}>
        <SizeSlider value={slot.size} max={Math.max(...sizes) * 3} onChange={(size) => onChange({ size })} live />
        <LineStyleControls value={slot} onChange={onChange} showCaps />
      </More>
    </>
  )
}

/** Popover card version of ink options (used when optionsMode === 'popover'). */
export function InkOptionsCard({
  title,
  slot,
  colors,
  sizes,
  onChange
}: {
  title: string
  slot: InkSlot
  colors: string[]
  sizes: number[]
  onChange: (patch: Partial<InkSlot>) => void
}) {
  return (
    <div className="w-74">
      <PanelTitle>{title}</PanelTitle>
      <Swatches colors={colors} value={slot.color} onChange={(color) => onChange({ color })} grid />
      <div className="mt-2.5 border-t border-zinc-950/10 pt-2.5 dark:border-white/10">
        <Sizes sizes={sizes} value={slot.size} onChange={(size) => onChange({ size })} spread />
      </div>
      <div className="mt-2">
        <SizeSlider value={slot.size} max={Math.max(...sizes) * 3} onChange={(size) => onChange({ size })} live />
      </div>
      <LineStyleControls value={slot} onChange={onChange} showCaps />
    </div>
  )
}

function TextOptions({ edge }: { edge: OptionsDock }) {
  const editor = useEditor()
  const t = useT()
  const style = usePrefs((s) => s.textStyle)
  const vertical = isVerticalDock(edge)
  const set = (patch: Partial<typeof style>): void => {
    prefsStore.setState((s) => ({ textStyle: { ...s.textStyle, ...patch } }))
    // Also restyle the text being typed right now.
    editor.formatEditingText(patch)
  }
  return (
    <>
      <Swatches colors={PEN_COLORS} value={style.color} onChange={(color) => set({ color })} vertical={vertical} />
      <BarDivider vertical={!vertical} />
      <div
        role="radiogroup"
        aria-label={t('line.width')}
        className={clsx('flex shrink-0 items-center gap-0.5', vertical && 'flex-col')}
      >
        {TEXT_SIZES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={style.size === s}
            title={`${s}`}
            onClick={() => set({ size: s })}
            className={clsx(
              'flex size-8 items-center justify-center rounded-lg font-semibold text-zinc-700 dark:text-zinc-200',
              style.size === s ? 'bg-blue-500/12 ring-1 ring-blue-500/40 ring-inset dark:bg-blue-500/25' : 'hover:bg-zinc-950/5 dark:hover:bg-white/10'
            )}
          >
            <span style={{ fontSize: 9 + s / 4 }}>A</span>
          </button>
        ))}
      </div>
      <BarDivider vertical={!vertical} />
      <More label={t('text.forNew')} edge={edge}>
        <TextStylePanel />
      </More>
    </>
  )
}

/**
 * The text tool's formatting panel (like Word's Home ribbon): how new text will look before it is
 * typed. While text is being typed it also formats the selected characters (or the whole text).
 */
export function TextStylePanel() {
  const editor = useEditor()
  const t = useT()
  const style = usePrefs((s) => s.textStyle)
  const te = useSession((s) => s.textEdit)
  const sel = useTextSelection()
  const part = te && sel && sel.start < sel.end ? sel : null
  const fmt: FormatPatch = te && part ? commonFormat(te.runs, part.start, part.end) : style
  const size = fmt.size ?? (te?.runs.length ? Math.min(...te.runs.map((r) => r.size)) : style.size)
  const setStyle = (patch: Partial<typeof style>): void => {
    prefsStore.setState((s) => ({ textStyle: { ...s.textStyle, ...patch } }))
  }
  const onFormat = (patch: FormatPatch): void => {
    if (!part) setStyle(patch)
    editor.formatEditingText(patch, part)
  }
  const onParagraph = (patch: { align?: TextAlign; spacing?: number }): void => {
    setStyle(patch)
    editor.setEditingParagraph(patch)
  }
  const onCase = (mode: CaseMode): void => editor.caseEditingText(mode, part)
  const onClear = (): void => {
    if (part) return editor.formatEditingText({ color: style.color, size: style.size, ...lookOf(style) }, part)
    // Nothing selected: the new-text look goes back to the plain default.
    const d = DEFAULT_TEXT_STYLE
    prefsStore.setState({ textStyle: d })
    editor.formatEditingText({ color: d.color, size: d.size, ...lookOf(d) })
    editor.setEditingParagraph({ align: d.align, spacing: d.spacing })
  }
  return (
    <TextFormatControls
      layout="ribbon"
      fmt={fmt}
      size={size}
      align={te?.align ?? style.align}
      spacing={te?.spacing ?? style.spacing}
      onFormat={onFormat}
      onParagraph={onParagraph}
      onCase={onCase}
      caseDisabled={!te}
      onClear={onClear}
      onFocusAway={() => editor.commitText()}
      footer={<div className="tf-hint">{part ? t('text.formatSel') : te ? t('text.formatAll') : t('text.forNew')}</div>}
    />
  )
}

/** Popover card version of text options (used when optionsMode === 'popover'). */
export function TextOptionsCard() {
  const t = useT()
  return (
    <div className="w-80">
      <PanelTitle>{t('insert.text')}</PanelTitle>
      <TextStylePanel />
    </div>
  )
}

function EraserStrokeIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 17c4-8 12-8 16 0" strokeDasharray="3 3" />
      <path d="M6 6l12 12" />
    </svg>
  )
}

function EraserPointIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 12h5M16 12h5" />
      <circle cx="12" cy="12" r="3.5" strokeDasharray="2.2 2" />
    </svg>
  )
}

function EraserOptions({ edge }: { edge: OptionsDock }) {
  const t = useT()
  const mode = usePrefs((s) => s.eraserMode)
  const radius = usePrefs((s) => s.eraserRadius)
  if (isVerticalDock(edge)) {
    return (
      <>
        <ToolButton
          label={mode === 'stroke' ? t('eraser.stroke') : `${t('eraser.stroke')} (${t('eraser.holdCtrl')})`}
          active={mode === 'stroke'}
          onClick={() => prefsStore.setState({ eraserMode: 'stroke' })}
        >
          <EraserStrokeIcon />
        </ToolButton>
        <ToolButton
          label={mode === 'point' ? t('eraser.point') : `${t('eraser.point')} (${t('eraser.holdCtrl')})`}
          active={mode === 'point'}
          onClick={() => prefsStore.setState({ eraserMode: 'point' })}
        >
          <EraserPointIcon />
        </ToolButton>
        <BarDivider />
        <Sizes
          sizes={ERASER_QUICK_SIZES}
          value={radius}
          onChange={(eraserRadius) => prefsStore.setState({ eraserRadius })}
          vertical
        />
        <BarDivider />
        <More label={t('eraser.size')} edge={edge}>
          <label className="flex items-center gap-2 text-sm/5 text-zinc-600 dark:text-zinc-300">
            <span>{t('eraser.size')}</span>
            <input
              type="range"
              min={4}
              max={80}
              value={radius}
              className="min-w-0 flex-1 accent-blue-600"
              onChange={(e) => prefsStore.setState({ eraserRadius: Number(e.target.value) })}
            />
            <span className="w-6 text-right tabular-nums">{radius}</span>
          </label>
        </More>
      </>
    )
  }
  return (
    <>
      <Segmented
        label={t('eraser.mode')}
        value={mode}
        onChange={(eraserMode) => prefsStore.setState({ eraserMode })}
        options={[
          { value: 'stroke', label: t('eraser.stroke') },
          { value: 'point', label: t('eraser.point') }
        ]}
      />
      <BarDivider vertical />
      <label className="flex shrink-0 items-center gap-2 px-2 text-sm/5 text-zinc-600 dark:text-zinc-300">
        <span>{t('eraser.size')}</span>
        <input
          type="range"
          min={4}
          max={80}
          value={radius}
          className="w-28 accent-blue-600"
          onChange={(e) => prefsStore.setState({ eraserRadius: Number(e.target.value) })}
        />
        <span className="w-6 text-right tabular-nums">{radius}</span>
      </label>
    </>
  )
}

/** Popover card version of eraser options (used when optionsMode === 'popover'). */
export function EraserOptionsCard() {
  const t = useT()
  const mode = usePrefs((s) => s.eraserMode)
  const radius = usePrefs((s) => s.eraserRadius)
  return (
    <div className="w-74">
      <PanelTitle>{t('eraser.mode')}</PanelTitle>
      <Segmented
        label={t('eraser.mode')}
        value={mode}
        onChange={(eraserMode) => prefsStore.setState({ eraserMode })}
        className="w-full *:flex-1 *:justify-center"
        options={[
          { value: 'stroke', label: t('eraser.stroke') },
          { value: 'point', label: t('eraser.point') }
        ]}
      />
      <p className="mt-2 text-xs/4 text-zinc-500 dark:text-zinc-400">{t('eraser.ctrlHint')}</p>
      <label className="mt-3 flex items-center gap-2 text-sm/5 text-zinc-600 dark:text-zinc-300">
        <span>{t('eraser.size')}</span>
        <input
          type="range"
          min={4}
          max={80}
          value={radius}
          className="min-w-0 flex-1 accent-blue-600"
          onChange={(e) => prefsStore.setState({ eraserRadius: Number(e.target.value) })}
        />
        <span className="w-6 text-right tabular-nums">{radius}</span>
      </label>
    </div>
  )
}

function SelectOptions({ modes, edge }: { modes: typeof SELECT_MODES; edge: OptionsDock }) {
  const editor = useEditor()
  const t = useT()
  const tool = useSession((s) => s.tool)
  if (isVerticalDock(edge)) {
    return (
      <>
        {modes.map((m) => (
          <ToolButton
            key={m.tool}
            label={t(m.label)}
            shortcut={shortcutKey(m.shortcut)}
            active={tool === m.tool}
            onClick={() => editor.session.getState().setTool(m.tool)}
          >
            {m.icon}
          </ToolButton>
        ))}
      </>
    )
  }
  return (
    <Segmented
      label={t('select.label')}
      value={tool}
      onChange={(next) => editor.session.getState().setTool(next)}
      options={modes.map((m) => ({ value: m.tool, label: t(m.label), icon: m.icon, title: `${t(m.label)} (${shortcutKey(m.shortcut)})` }))}
    />
  )
}

/** Popover card for choosing selection mode when selection tools are collapsed and options are in popover mode. */
export function SelectOptionsCard({ modes, onSelect }: { modes: SelectToolId[]; onSelect: () => void }) {
  const editor = useEditor()
  const t = useT()
  const tool = useSession((s) => s.tool)
  const items = modes
    .map((id) => SELECT_MODES.find((m) => m.tool === id))
    .filter((m): m is (typeof SELECT_MODES)[number] => !!m)
  return (
    <div className="w-56">
      <PanelTitle>{t('select.label')}</PanelTitle>
      <div className="instrument-list !min-w-0">
        {items.map((m) => (
          <button
            key={m.tool}
            type="button"
            className={`instrument-row ${tool === m.tool ? 'active' : ''}`}
            aria-pressed={tool === m.tool}
            aria-keyshortcuts={shortcutKey(m.shortcut)}
            onClick={() => {
              editor.session.getState().setTool(m.tool)
              onSelect()
            }}
          >
            {m.icon}
            <span>{t(m.label)}</span>
            <kbd>{shortcutKey(m.shortcut)}</kbd>
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Always-visible strip (horizontal on top/bottom, vertical on left/right): how the current tool
 * draws. Only that tool's settings, one tap away. Nothing for tools with no settings.
 */
export function ToolOptions({
  edge = 'top',
  collapseSelectTools = true
}: {
  edge?: OptionsDock
  collapseSelectTools?: boolean
}) {
  const t = useT()
  const customize = useWorkspaceCustomize()
  const { tool, activePen, formulaEdit } = useSession(useShallow((s) => ({ tool: s.tool, activePen: s.activePen, formulaEdit: s.formulaEdit })))
  const { pens, highlighter } = usePrefs(useShallow((s) => ({ pens: s.pens, highlighter: s.highlighter })))
  const placed = allPlacedTools(customize.layout.docks)
  // Ways of selecting the user shows, plus the one in use (its key works even when hidden).
  const selectModes = SELECT_MODES.filter((m) => placed.has(m.tool) || m.tool === tool)
  const { updatePen, updateHighlighter } = prefsStore.getState()
  const vertical = isVerticalDock(edge)

  if (customize.active) {
    const isDragged = customize.dragging?.kind === 'options'
    return (
      <div
        ref={(el) => customize.registerOptionsZone(edge, el)}
        role="toolbar"
        aria-label={t('options.label')}
        className={clsx('flex', vertical ? 'items-center' : 'max-w-full min-w-0 justify-center')}
      >
        <Bar
          onPointerDown={(e) => customize.startDrag(e, { kind: 'options' })}
          title={t('customize.dragOptions')}
          className={clsx(
            'flex cursor-grab touch-none items-center gap-2 transition-opacity active:cursor-grabbing',
            vertical ? 'w-14 flex-col py-2.5' : 'px-2.5 py-1.5',
            isDragged && 'opacity-40'
          )}
        >
          <Bars2Icon className={clsx('size-4 text-zinc-400 dark:text-zinc-500', !vertical && 'rotate-90')} />
          {!vertical && <span className="text-xs/5 font-semibold text-zinc-700 dark:text-zinc-200">{t('options.label')}</span>}
          <span className={clsx('flex items-center gap-1', vertical && 'flex-col')} aria-hidden>
            {PEN_COLORS.slice(0, 5).map((c) => (
              <span key={c} style={{ background: c }} className="size-3.5 rounded-full ring-1 ring-zinc-950/15 dark:ring-white/20" />
            ))}
          </span>
        </Bar>
      </div>
    )
  }

  let content: ReactNode = null
  if (formulaEdit) content = null
  else if (tool === 'pen' || tool === 'shape')
    content = <InkOptions slot={pens[activePen]} colors={PEN_COLORS} sizes={PEN_SIZES} edge={edge} onChange={(patch) => updatePen(activePen, patch)} />
  else if (tool === 'highlighter')
    content = <InkOptions slot={highlighter} colors={HIGHLIGHTER_COLORS} sizes={HIGHLIGHTER_SIZES} edge={edge} onChange={updateHighlighter} />
  else if (tool === 'eraser') content = <EraserOptions edge={edge} />
  else if (tool === 'text') content = <TextOptions edge={edge} />
  else if (collapseSelectTools && isSelectMode(tool) && selectModes.length > 1) content = <SelectOptions modes={selectModes} edge={edge} />

  if (!content) return null

  return (
    <div
      role="toolbar"
      aria-label={t('options.label')}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={clsx('flex', vertical ? 'items-center' : 'max-w-full min-w-0 justify-center')}
    >
      <Bar
        className={clsx(
          'flex items-center gap-0.5 [scrollbar-width:none]',
          vertical
            ? 'max-h-[calc(100dvh-8.5rem)] w-14 flex-col overflow-y-auto overflow-x-hidden'
            : 'max-w-full overflow-x-auto'
        )}
      >
        {content}
      </Bar>
    </div>
  )
}
