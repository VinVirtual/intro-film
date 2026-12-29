// Reads what rules.js needs from the browser. Nothing is stored or sent.
import { recall } from './memory.js'

const matches = (win, query) => !!win.matchMedia?.(query).matches

export function readSignals(win, options) {
  const { connection } = win.navigator
  return {
    reducedMotion: matches(win, '(prefers-reduced-motion: reduce)'),
    saveData: !!connection?.saveData || matches(win, '(prefers-reduced-data: reduce)'),
    connection: connection?.effectiveType,
    hash: win.location.hash.length > 1,
    navigation: win.performance.getEntriesByType?.('navigation')[0]?.type,
    ...recall(win, options),
  }
}

export const askedFor = (win) => new win.URLSearchParams(win.location.search).get('film') === 'play'
