// The film's life as a state machine. Pure: events and times go in, a phase comes out. film.js does the rest.
//
//   poster -> playing -> holding -> handover -> gone
//        \-> offer (autoplay refused, a real Play button shows)
//
// `reason` says why the film ended. `kind` says how to leave: 'match' stands for the configured handover.

export const TIMES = /* @__PURE__ */ Object.freeze({
  startMs: 3000, // longest wait for the first moving frame
  stallMs: 1500, // longest freeze in the middle
  offerMs: 4000, // how long the Play button stays when autoplay is refused
  maxMs: 12000, // the hard limit, counted from the first paint. Hidden time does not count
  handoverMs: 900,
  quickMs: 200, // the handover after Skip and at the hard limit
})

export function createMachine(times, startedAt) {
  const t = { ...TIMES, ...times }
  const s = { phase: 'poster', reason: null, kind: null, since: startedAt }
  let begun = startedAt // for the hard limit
  let ready = false
  let done = null // why the film itself is over, while the page is still on its way
  let hiddenAt = null

  const to = (phase, now) => Object.assign(s, { phase, since: now })
  const isOver = () => s.phase === 'handover' || s.phase === 'gone'
  const leave = (reason, kind, now) => {
    Object.assign(s, { reason, kind })
    to(kind === 'cut' ? 'gone' : 'handover', now)
  }
  const kindFor = (reason) => (reason === 'ended' ? 'match' : 'dissolve') // only the real last frame matches the page
  const finish = (reason, now) => {
    done = reason
    if (ready) leave(reason, kindFor(reason), now)
    else to('holding', now)
  }

  /** The next moment something must happen by itself: [time, what to do]. */
  function deadline() {
    if (s.phase === 'gone') return [Infinity]
    if (s.phase === 'handover') return [s.since + (s.kind === 'quick' ? t.quickMs : t.handoverMs), (now) => to('gone', now)]
    const own = {
      poster: [s.since + t.startMs, (now) => finish('late-film', now)],
      playing: [s.since + t.stallMs, (now) => finish('stalled', now)],
      offer: [s.since + t.offerMs, (now) => finish('autoplay-refused', now)],
      holding: [Infinity],
    }[s.phase]
    const limit = [begun + t.maxMs, (now) => leave('time-limit', 'quick', now)]
    return limit[0] <= own[0] ? limit : own
  }

  const events = {
    tick() {},
    progress(now) {
      if (['poster', 'playing', 'offer'].includes(s.phase)) to('playing', now)
    },
    refused(now) {
      if (s.phase === 'poster') to('offer', now)
    },
    // The visitor pressed Play. They chose to watch, so the clock starts again.
    pressed(now) {
      if (s.phase !== 'offer') return
      begun = now
      to('poster', now)
    },
    ended(now) {
      if (s.phase === 'playing' || s.phase === 'poster') finish('ended', now)
    },
    broken(now) {
      if (['poster', 'playing', 'offer'].includes(s.phase)) finish('film-failed', now)
    },
    ready(now) {
      ready = true
      if (s.phase === 'holding') leave(done, kindFor(done), now)
    },
    'page-failed': (now) => isOver() || leave('page-failed', 'cut', now),
    skip: (now) => isOver() || leave('skipped', 'quick', now),
    left: (now) => s.phase === 'gone' || leave('left', 'cut', now),
  }

  function send(type, at) {
    if (!Object.hasOwn(events, type)) throw new TypeError(`Unknown event: ${type}`)
    const now = hiddenAt ?? at // in a hidden tab no time passes
    // Timers can fire late. Whatever was due before this event happens first. Except: a film that has just moved
    // was not frozen, the main thread was. Then only the hard limit counts.
    if (type === 'progress' && !isOver() && now < begun + t.maxMs) s.since = Math.max(s.since, now)
    for (let [due, act] = deadline(); due <= now; [due, act] = deadline()) act(now)
    events[type](now)
    return s
  }

  return {
    get state() {
      return { ...s, ready, hidden: hiddenAt !== null }
    },
    times: t,
    send,
    // A hidden tab stops the clock: every running time is moved on by the length of the break.
    hide(now) {
      if (hiddenAt === null) hiddenAt = now
    },
    show(now) {
      if (hiddenAt === null) return
      const away = now - hiddenAt
      hiddenAt = null
      begun += away
      s.since += away
    },
    /** Milliseconds until the machine needs a tick, or Infinity. */
    wait: (now) => (hiddenAt === null ? Math.max(0, deadline()[0] - now) : Infinity),
  }
}
