import { useSyncExternalStore } from 'react'

/**
 * The characters selected in the text being typed on the board, as offsets. The in-place editor
 * keeps it current, so the text tool's panel can format just those characters.
 */
export type CharRange = { start: number; end: number }

let current: CharRange | null = null
const listeners = new Set<() => void>()

export function setTextSelection(r: CharRange | null): void {
  if (r?.start === current?.start && r?.end === current?.end) return
  current = r
  listeners.forEach((l) => l())
}

export const getTextSelection = (): CharRange | null => current

export function useTextSelection(): CharRange | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current
  )
}

let refocus: (() => void) | null = null

/** The in-place editor registers how to take the focus back (with its last selection). */
export function onRefocusText(fn: (() => void) | null): void {
  refocus = fn
}

/** Puts the focus back into the text being typed, if any (after the native colour picker took it). */
export function refocusText(): void {
  refocus?.()
}
