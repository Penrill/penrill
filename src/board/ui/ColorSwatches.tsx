import { useEffect, useRef } from 'react'
import { useT } from '../i18n'

/**
 * A row of colour swatches plus a picker for any other colour. `none` adds a "no colour" (transparent)
 * swatch first, which picks null. Used for shape outline / fill and for text colours.
 */
export function ColorSwatches({
  colors,
  value,
  onPick,
  none,
  noneTitle,
  small,
  className
}: {
  colors: readonly string[]
  value: string | undefined
  onPick: (c: string | null) => void
  none?: boolean
  noneTitle?: string
  small?: boolean
  className?: string
}) {
  const t = useT()
  const pick = onPick
  const custom = !!value && !colors.some((c) => c.toLowerCase() === value.toLowerCase())
  const input = useRef<HTMLInputElement>(null)
  const pickRef = useRef(pick)
  pickRef.current = pick
  // The picker reports every move while open; only the colour it closes on is applied (one undo step).
  useEffect(() => {
    const el = input.current
    if (!el) return
    const change = (): void => pickRef.current(el.value)
    el.addEventListener('change', change)
    return () => el.removeEventListener('change', change)
  }, [])
  const size = small ? ' small' : ''
  return (
    <div className={`swatches ${className ?? ''}`}>
      {none && <button type="button" className={`swatch no-color${size} ${!value ? 'active' : ''}`} title={noneTitle ?? t('sel.noFill')} onClick={() => pick(null)} />}
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          className={`swatch${size} ${value?.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
          style={{ background: c }}
          title={c}
          onClick={() => pick(c)}
        />
      ))}
      <label className={`swatch other-color${size} ${custom ? 'active' : ''}`} title={t('sel.otherColor')} style={custom ? { background: value } : undefined}>
        <input ref={input} type="color" defaultValue={value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#1971c2'} />
      </label>
    </div>
  )
}
