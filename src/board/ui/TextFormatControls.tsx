import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { TextAlign } from '@penrill/core/types'
import { FONT_SIZE_STEPS, LINE_SPACINGS, stepFontSize, type CaseMode, type FormatPatch } from '../engine/text'
import { useT, type MessageKey } from '../i18n'
import { PEN_COLORS, TEXT_HIGHLIGHT_COLORS } from '../store'
import { ColorSwatches } from './ColorSwatches'
import { refocusText } from './textSelection'

/*
 * Word-style text formatting buttons, in two layouts:
 *  - 'mini': the small bar over selected characters (size, grow / shrink, clear formatting;
 *    bold, italic, underline, highlight, font colour);
 *  - 'ribbon': the text tool's panel (all of that plus strikethrough, sub / superscript, outline,
 *    change case, alignment and line spacing).
 * Buttons never take the focus, so the characters selected in the text box stay selected.
 */

export interface TextFormatControlsProps {
  layout: 'mini' | 'ribbon'
  /** The format shared by the characters it applies to (a missing field = mixed). */
  fmt: FormatPatch
  size: number
  align?: TextAlign
  spacing?: number
  onFormat: (patch: FormatPatch) => void
  onClear: () => void
  onCase?: (mode: CaseMode) => void
  onParagraph?: (patch: { align?: TextAlign; spacing?: number }) => void
  /** Case changes only work on typed text. */
  caseDisabled?: boolean
  footer?: ReactNode
  /** The focus went from the colour picker to somewhere else than the text being typed. */
  onFocusAway?: () => void
  /** A list opened or closed (the bar changed its height). */
  onMenu?: () => void
}

type Menu = 'size' | 'case' | 'outline' | 'highlight' | 'color' | 'spacing'
type ColorMenu = 'outline' | 'highlight' | 'color'

/** The colour each split button puts on with one click (the last one picked from its list). */
const lastColor: Record<ColorMenu, string> = { highlight: '#ffe066', color: '#e03131', outline: '#1971c2' }

const CASES: { mode: CaseMode; key: MessageKey }[] = [
  { mode: 'sentence', key: 'text.case.sentence' },
  { mode: 'lower', key: 'text.case.lower' },
  { mode: 'upper', key: 'text.case.upper' },
  { mode: 'title', key: 'text.case.title' },
  { mode: 'toggle', key: 'text.case.toggle' }
]

const ALIGNS: { value: TextAlign; key: MessageKey }[] = [
  { value: 'left', key: 'text.alignLeft' },
  { value: 'center', key: 'text.alignCenter' },
  { value: 'right', key: 'text.alignRight' },
  { value: 'justify', key: 'text.justify' }
]

const fmtNum = (v: number): string => (Math.round(v * 10) / 10).toString()

export function TextFormatControls(p: TextFormatControlsProps) {
  const t = useT()
  const [menu, setMenu] = useState<Menu | null>(null)
  const [, bump] = useState(0)
  const { fmt } = p
  const onMenu = useRef(p.onMenu)
  onMenu.current = p.onMenu
  useLayoutEffect(() => onMenu.current?.(), [menu])
  const toggleMenu = (m: Menu): void => setMenu((cur) => (cur === m ? null : m))
  const flag = (k: 'bold' | 'italic' | 'underline' | 'strike', label: string, glyph: ReactNode, keys?: string) => (
    <Btn key={k} active={!!fmt[k]} title={keys ? `${label} (${keys})` : label} onClick={() => p.onFormat({ [k]: !fmt[k] })}>
      {glyph}
    </Btn>
  )
  const script = (s: 'sub' | 'sup', label: string, glyph: ReactNode) => (
    <Btn active={fmt.script === s} title={label} onClick={() => p.onFormat({ script: fmt.script === s ? '' : s })}>
      {glyph}
    </Btn>
  )
  const pickColor = (m: ColorMenu, c: string): void => {
    if (c) lastColor[m] = c
    p.onFormat({ [m]: c })
    setMenu(null)
    bump((n) => n + 1)
    // The native colour picker takes the focus: give it back to the text being typed.
    refocusText()
  }
  /** A split button: the left part puts the last colour on (or takes it off again), the arrow opens the list. */
  const split = (m: ColorMenu, label: string, icon: ReactNode) => {
    const on = m !== 'color' && !!fmt[m] && fmt[m] === lastColor[m]
    return (
      <span className={`tf-split ${menu === m ? 'open' : ''}`}>
        <Btn active={on} title={label} onClick={() => p.onFormat({ [m]: on ? '' : lastColor[m] })}>
          <span className="tf-colored">
            {icon}
            <span className="tf-bar" style={{ background: lastColor[m] }} />
          </span>
        </Btn>
        <Btn className="tf-arrow" active={menu === m} title={label} onClick={() => toggleMenu(m)}>
          <Chevron />
        </Btn>
      </span>
    )
  }

  const sizeBox = (
    <Btn className="tf-sizebox" active={menu === 'size'} title={t('text.size')} onClick={() => toggleMenu('size')}>
      <span className="tf-size">{fmt.size !== undefined ? fmtNum(p.size) : `${fmtNum(p.size)}+`}</span>
      <Chevron />
    </Btn>
  )
  const grow = (
    <>
      <Btn title={t('text.grow')} onClick={() => p.onFormat({ size: stepFontSize(p.size, 1) })}>
        <GrowIcon up />
      </Btn>
      <Btn title={t('text.shrink')} onClick={() => p.onFormat({ size: stepFontSize(p.size, -1) })}>
        <GrowIcon />
      </Btn>
    </>
  )
  const clear = (
    <Btn title={t('text.clear')} onClick={p.onClear}>
      <ClearIcon />
    </Btn>
  )
  // The letters on B / I / U follow the interface language, as Word does (Ж К П in Ukrainian).
  const biu = [
    flag('bold', t('text.bold'), <b>{t('text.boldGlyph')}</b>, 'Ctrl+B'),
    flag('italic', t('text.italic'), <i className="font-serif">{t('text.italicGlyph')}</i>, 'Ctrl+I'),
    flag('underline', t('text.underline'), <u>{t('text.underlineGlyph')}</u>, 'Ctrl+U')
  ]
  const highlight = split('highlight', t('text.highlight'), <MarkerIcon />)
  const color = split('color', t('text.color'), <span className="tf-a">A</span>)

  return (
    <div
      className={`tf-controls tf-${p.layout}`}
      // Buttons keep the focus in the text box; only the colour picker's input may take it.
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault()
      }}
      onBlur={(e) => {
        // The focus left the picker for somewhere else than the text or these buttons: typing is over.
        const to = e.relatedTarget as Element | null
        if (!to?.closest('.tf-controls, .text-editor')) p.onFocusAway?.()
      }}
    >
      {p.layout === 'mini' ? (
        <>
          <div className="tf-row">
            {sizeBox}
            {grow}
            <span className="tf-grow" />
            {clear}
          </div>
          <div className="tf-row">
            {biu}
            <span className="tf-sep" />
            {highlight}
            {color}
          </div>
        </>
      ) : (
        <>
          <div className="tf-row">
            {sizeBox}
            {grow}
            <span className="tf-sep" />
            <span className={`tf-split ${menu === 'case' ? 'open' : ''}`}>
              <Btn active={menu === 'case'} disabled={p.caseDisabled} title={t('text.case')} onClick={() => toggleMenu('case')}>
                <span className="tf-case">Aa</span>
                <Chevron />
              </Btn>
            </span>
            <span className="tf-grow" />
            {clear}
          </div>
          <div className="tf-row">
            {biu}
            {flag('strike', t('text.strike'), <s>ab</s>)}
            {script('sub', t('text.sub'), <span className="tf-script">x<sub>2</sub></span>)}
            {script('sup', t('text.sup'), <span className="tf-script">x<sup>2</sup></span>)}
          </div>
          <div className="tf-row">
            {split('outline', t('text.outline'), <span className="tf-a tf-a-outline">A</span>)}
            {highlight}
            {color}
          </div>
          <div className="tf-row">
            {ALIGNS.map((a) => (
              <Btn key={a.value} active={(p.align ?? 'left') === a.value} title={t(a.key)} onClick={() => p.onParagraph?.({ align: a.value })}>
                <AlignIcon align={a.value} />
              </Btn>
            ))}
            <span className="tf-sep" />
            <Btn active={menu === 'spacing'} title={t('text.spacing')} onClick={() => toggleMenu('spacing')}>
              <SpacingIcon />
              <Chevron />
            </Btn>
          </div>
        </>
      )}
      {menu === 'size' && (
        <div className="tf-menu tf-size-grid" role="listbox" aria-label={t('text.size')}>
          {FONT_SIZE_STEPS.map((s) => (
            <button
              key={s}
              type="button"
              role="option"
              aria-selected={Math.abs(p.size - s) < 0.05}
              className={`tf-btn ${Math.abs(p.size - s) < 0.05 ? 'active' : ''}`}
              onClick={() => {
                p.onFormat({ size: s })
                setMenu(null)
              }}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      {menu === 'case' && (
        <div className="tf-menu tf-list">
          {CASES.map((c) => (
            <button
              key={c.mode}
              type="button"
              className="tf-btn"
              onClick={() => {
                p.onCase?.(c.mode)
                setMenu(null)
              }}
            >
              {t(c.key)}
            </button>
          ))}
        </div>
      )}
      {menu === 'spacing' && (
        <div className="tf-menu tf-list tf-spacing" role="listbox" aria-label={t('text.spacing')}>
          {LINE_SPACINGS.map((s) => (
            <button
              key={s}
              type="button"
              role="option"
              aria-selected={(p.spacing ?? 1) === s}
              className={`tf-btn ${(p.spacing ?? 1) === s ? 'active' : ''}`}
              onClick={() => {
                p.onParagraph?.({ spacing: s })
                setMenu(null)
              }}
            >
              {s.toFixed(s === 1.15 ? 2 : 1)}
            </button>
          ))}
        </div>
      )}
      {(menu === 'highlight' || menu === 'color' || menu === 'outline') && (
        <div className="tf-menu">
          <ColorSwatches
            colors={menu === 'highlight' ? TEXT_HIGHLIGHT_COLORS : PEN_COLORS}
            value={fmt[menu]}
            none={menu !== 'color'}
            noneTitle={t('text.noColor')}
            small
            onPick={(c) => pickColor(menu, c ?? '')}
          />
        </div>
      )}
      {p.footer}
    </div>
  )
}

function Btn({
  active,
  title,
  onClick,
  children,
  className,
  disabled
}: {
  active?: boolean
  title: string
  onClick: () => void
  children: ReactNode
  className?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={`tf-btn ${active ? 'active' : ''} ${className ?? ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

const svg = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

function Chevron() {
  return (
    <svg width={10} height={10} viewBox="0 0 10 10" aria-hidden className="tf-chevron">
      <path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function GrowIcon({ up }: { up?: boolean }) {
  return (
    <svg {...svg}>
      <path d="M3 19l5-13 5 13M5 14.5h6" />
      <path d={up ? 'M16 9l3-3 3 3' : 'M16 6l3 3 3-3'} />
    </svg>
  )
}

function ClearIcon() {
  return (
    <svg {...svg}>
      <path d="M5 5h10M10 5l-3 11" />
      <path d="M14 13l7 7M21 13l-7 7" />
    </svg>
  )
}

function MarkerIcon() {
  return (
    <svg {...svg}>
      <path d="M14.5 4.5l5 5-8 8-5-5z" />
      <path d="M6.5 12.5L4 18l1.5 1.5L11 17" />
    </svg>
  )
}

function SpacingIcon() {
  return (
    <svg {...svg}>
      <path d="M10 6h11M10 12h11M10 18h11" />
      <path d="M3 8l2.5-3L8 8M3 16l2.5 3L8 16M5.5 5v14" />
    </svg>
  )
}

function AlignIcon({ align }: { align: TextAlign }) {
  const rows: [number, number][] =
    align === 'left'
      ? [[3, 21], [3, 15], [3, 21], [3, 13]]
      : align === 'center'
        ? [[3, 21], [6, 18], [3, 21], [7, 17]]
        : align === 'right'
          ? [[3, 21], [9, 21], [3, 21], [11, 21]]
          : [[3, 21], [3, 21], [3, 21], [3, 21]]
  return (
    <svg {...svg}>
      {rows.map(([a, b], i) => (
        <path key={i} d={`M${a} ${5 + i * 4.7}H${b}`} />
      ))}
    </svg>
  )
}
