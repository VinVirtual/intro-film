// Remembers that this visitor, or this session, had its film. One short value, nothing else.

const storeFor = (win, once) => (once === 'session' ? win.sessionStorage : win.localStorage)

/** { storage, seen }. storage is false when the browser refuses it: private modes, blocked site data, a full disk. */
export function recall(win, { once, key, id }) {
  if (once === 'always') return { storage: true, seen: false }
  try {
    const store = storeFor(win, once)
    const value = store.getItem(key)
    store.setItem(key, value ?? '') // reading can work where writing does not
    if (value === null) store.removeItem(key)
    return { storage: true, seen: value === id }
  } catch {
    return { storage: false, seen: false }
  }
}

/** Written when the film is chosen, not when it ends, so a visitor who leaves early is not shown it again. */
export function remember(win, { once, key, id }) {
  if (once === 'always') return
  try {
    storeFor(win, once).setItem(key, id)
  } catch {
    // recall() has just written here. If this fails now, the worst case is one more film.
  }
}
