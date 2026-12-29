// The promises, one check each. Every check opens a fresh browser profile. `ctx.open(conditions)` returns a visit.
import { readMp4 } from './mp4.mjs'
import { findSnippets } from './snippet.mjs'

const PHONE = { viewport: { width: 390, height: 844 }, touch: true }
const SKIP_MS = 400 // from the press to a page you can use
const LCP_MARGIN_MS = 400

const must = (ok, message) => {
  if (!ok) throw new Error(message)
}
const same = (state, reason) => must(state.reason === reason, `it ended because of "${state.reason}", expected "${reason}"`)

/** Visitors who get no film: nothing of it may be shown or downloaded. */
async function noFilm(v, reason) {
  same(await v.gone(), reason)
  await v.page.waitForLoadState('load')
  must(!(await v.log()).frames.some((f) => f.covered), 'the film covered the page for a moment')
  must(!v.films().length, `downloaded ${v.filmFiles().join(', ')}`)
  return 'page at once, no film file requested'
}

const never = (id, title, conditions, reason) => ({ id, title, run: async (ctx) => noFilm(await ctx.open(conditions), reason) })

/** Milliseconds between the start of `press` and the moment the page can be used, measured in the page. */
async function timeToPage(v, press) {
  await v.page.evaluate(() => {
    const layer = document.querySelector('[data-film]:not(html)')
    const mark = () => (window.__free ? 0 : (window.__pressed = performance.now()))
    for (const type of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(type, mark, { capture: true })
    const look = () => {
      if (layer.isConnected && document.documentElement.dataset.film === 'on') return requestAnimationFrame(look)
      window.__free = performance.now()
    }
    look()
  })
  await press()
  await v.page.waitForFunction(() => window.__free && window.__pressed, null, { polling: 'raf' })
  return Math.round(await v.page.evaluate(() => window.__free - window.__pressed))
}

export const CHECKS = [
  {
    id: 'no-js',
    title: 'Without JavaScript there is no film, only the page',
    async run(ctx) {
      const v = await ctx.open({ js: false })
      await v.page.waitForLoadState('load')
      must(!(await v.page.locator('[data-film]').first().isVisible()), 'the film covers the page')
      const text = (await v.page.locator('body').innerText()).trim()
      must(text.length > 0, 'the page has no text')
      return `${text.length} characters of text visible`
    },
  },
  {
    id: 'first-paint',
    title: 'The film is there in the first frame, and the page is real HTML under it',
    async run(ctx) {
      const v = await ctx.open()
      await v.until('playing')
      const { frames } = await v.log()
      must(frames[0].covered, 'the page was visible before the film')
      const poster = await v.page.evaluate(() => {
        const link = document.querySelector('[data-film-preload]')
        const [file] = performance.getEntriesByName(link?.href || '')
        return { ms: file && Math.round(file.responseEnd), tiny: /data:image/.test(document.documentElement.style.getPropertyValue('--film-poster')) }
      })
      must(poster.ms, 'the poster was not loaded early')
      const page = await v.page.evaluate(() => {
        const h1 = document.querySelector('h1')
        const hidden = document.querySelector('main, h1')?.closest('[inert], [aria-hidden="true"], [hidden]')
        return { h1: h1?.textContent.trim(), seen: h1?.checkVisibility({ opacityProperty: true, visibilityProperty: true }), hidden: !!hidden }
      })
      must(page.h1, 'the page has no h1 while the film plays')
      must(page.seen, 'the h1 is hidden while the film plays. Move it if you like, but do not hide it')
      must(!page.hidden, 'the page is closed to screen readers while the film plays')
      return `poster loaded after ${poster.ms} ms${poster.tiny ? ', a tiny copy is in the page itself' : ''}; h1 "${page.h1}" is readable`
    },
  },
  {
    id: 'lcp',
    title: 'The largest paint is the page\'s own, and no later than without a film',
    async run(ctx) {
      const v = await ctx.open()
      await v.gone()
      const withFilm = (await v.log()).paints.at(-1)
      must(withFilm, 'Chrome reported no largest paint')
      must(!withFilm.inFilm, `the largest paint is part of the film (${withFilm.what})`)
      const w = await ctx.open({ reducedMotion: 'reduce' })
      await w.page.waitForLoadState('load')
      await w.page.waitForTimeout(500)
      const plain = (await w.log()).paints.at(-1)
      const later = withFilm.at - plain.at
      must(later <= LCP_MARGIN_MS * ctx.patience, `${withFilm.what} at ${withFilm.at} ms, but ${plain.what} at ${plain.at} ms without the film`)
      return `${withFilm.what} at ${withFilm.at} ms; without the film ${plain.what} at ${plain.at} ms`
    },
  },
  {
    id: 'shift',
    title: 'Nothing on the page moves: layout shift 0',
    async run(ctx) {
      const totals = []
      for (const conditions of [{}, PHONE]) {
        const v = await ctx.open(conditions)
        await v.gone()
        await v.page.waitForTimeout(300)
        totals.push((await v.log()).shifts)
      }
      if (totals.some((t) => t > 0)) {
        const w = await ctx.open({ reducedMotion: 'reduce' })
        await w.page.waitForLoadState('load')
        await w.page.waitForTimeout(800)
        const own = (await w.log()).shifts
        throw new Error(`layout shift ${totals.map((t) => t.toFixed(4)).join(' and ')} (desktop, phone); without the film ${own.toFixed(4)}${own > 0 ? ', so the page moves by itself' : ''}`)
      }
      return '0 on desktop and phone, film and handover included'
    },
  },
  {
    id: 'files',
    title: 'Each screen gets one file, in its shape and the best format it can play',
    async run(ctx) {
      const got = []
      for (const [name, conditions] of [['desktop', {}], ['phone', PHONE], ['no AV1', { noAv1: true }]]) {
        const v = await ctx.open(conditions)
        await v.until('playing')
        const files = v.filmFiles()
        must(files.length === 1, `${name} downloaded ${files.length} films: ${files.join(', ')}`)
        const { options, shape } = await v.page.evaluate(() => ({ options: window.introFilm.options, shape: window.introFilm.shape }))
        const source = options.shapes[shape].sources.find((s) => s.src.endsWith(files[0]))
        if (name === 'phone' && options.shapes.tall) must(shape === 'tall', 'a phone got the wide film')
        if (name === 'no AV1') must(!/av01/.test(source.codec), 'a browser without AV1 got an AV1 film')
        const answer = await v.context.request.get(v.films()[0].url)
        const facts = readMp4(await answer.body())
        must(facts.faststart, `${files[0]} has to download completely before it can start`)
        must(facts.codec === source.codec, `${files[0]} is ${facts.codec}, but the page says ${source.codec}`)
        got.push(`${name}: ${files[0]} ${((await answer.body()).length / 1e6).toFixed(2)} MB`)
      }
      return got.join(', ')
    },
  },
  {
    id: 'sound',
    title: 'Silent until the visitor asks for sound',
    async run(ctx) {
      const v = await ctx.open()
      await v.until('playing')
      const muted = () => v.page.evaluate(() => document.querySelector('[data-film-stage] video').muted)
      must(await muted(), 'the film started with its sound on')
      const button = v.page.locator('[data-film-sound]')
      if (!(await button.isVisible())) return 'the film has no sound, and no sound button'
      const before = await button.textContent()
      await button.click()
      must(!(await muted()), 'the button does not turn the sound on')
      const after = await button.textContent()
      must(before !== after, 'the button does not say what it does now')
      await button.click()
      must(await muted(), 'the button does not turn the sound off again')
      return `muted; "${before}" turns the sound on, "${after}" turns it off`
    },
  },
  {
    id: 'skip',
    title: 'Skip works at once: by mouse, touch and keyboard, and before the script has arrived',
    async run(ctx) {
      const skip = (v) => v.page.locator('[data-film-skip]')
      const ways = [
        ['mouse', {}, (v) => skip(v).click()],
        ['touch', PHONE, (v) => skip(v).tap()],
        ['Tab and Enter', {}, async (v) => {
          await v.page.keyboard.press('Tab')
          for (let i = 0; i < 2 && !(await skip(v).evaluate((el) => el === document.activeElement)); i++) await v.page.keyboard.press('Tab')
          must(await skip(v).evaluate((el) => el === document.activeElement), 'Skip is not among the first three Tab stops')
          await v.page.keyboard.press('Enter')
        }],
        ['Escape', {}, (v) => v.page.keyboard.press('Escape')],
        ['no script yet', { script: 'hang' }, (v) => skip(v).click(), true],
      ]
      const times = []
      for (const [name, conditions, press, early] of ways) {
        const v = await ctx.open(conditions)
        await v.until(early ? 'poster' : 'playing')
        if (early) await skip(v).waitFor()
        const ms = await timeToPage(v, () => press(v))
        must(ms <= SKIP_MS * ctx.patience, `${name}: the page came free after ${ms} ms`)
        if (!early) same(await v.gone(), 'skipped')
        must(!(await v.covered()), `${name}: something still covers the page`)
        times.push(`${name} ${ms} ms`)
        if (name === 'Tab and Enter') {
          const where = await v.page.evaluate(() => document.activeElement?.localName)
          must(where !== 'body', 'the keyboard focus was lost')
        }
      }
      return times.join(', ')
    },
  },
  {
    id: 'handover',
    title: 'The film plays to its end, hands over, and leaves nothing behind',
    async run(ctx) {
      const v = await ctx.open()
      const from = await v.page.evaluate(() => scrollY)
      await v.until('handover')
      const { reason, handover } = await v.state()
      const wanted = await v.page.evaluate(() => window.introFilm.options.handover)
      await v.gone()
      must(reason === 'ended', `the film did not play to its end: ${reason}`)
      must(handover === wanted, `asked for "${wanted}", got "${handover}". Is there a [data-film-match] on screen at the top of the page?`)
      must((await v.page.evaluate(() => scrollY)) === from, 'the page was scrolled')
      must((await v.page.evaluate(() => document.activeElement?.localName)) === 'body', 'the focus was moved without being asked')
      must(!v.errors.length, `the page threw: ${v.errors[0]}`)
      return `${handover}; page at its top, focus untouched, no element, style or attribute left`
    },
  },
  {
    id: 'scroll',
    title: 'Scrolling opens the page instead of being swallowed',
    async run(ctx) {
      const v = await ctx.open()
      await v.until('playing')
      await v.page.mouse.move(400, 400)
      await v.page.mouse.wheel(0, 200)
      same(await v.gone(), 'skipped')
      must((await v.page.evaluate(() => scrollY)) === 0, 'the page moved under the film')
      return 'the first scroll opens the page at its top'
    },
  },
  {
    id: 'slow-network',
    title: 'On a slow network the visitor is not kept waiting',
    async run(ctx) {
      const v = await ctx.open({ connection: '3g', delayMs: 600 })
      await noFilm(v, 'slow-connection')
      // A connection that says it is fast, with a film that never comes.
      const w = await ctx.open({ film: 'hang' })
      const state = await w.gone()
      same(state, 'late-film')
      const { left } = await w.log()
      return `a "3g" connection gets no film; a film that never arrives is given up after ${(left.at / 1000).toFixed(1)} s`
    },
  },
  {
    id: 'autoplay',
    title: 'If autoplay is refused there is a real Play button, then the page',
    async run(ctx) {
      const v = await ctx.open({ refuse: true })
      await v.until('offer')
      const button = v.page.locator('[data-film-play]')
      must(await button.isVisible(), 'no Play button')
      await button.click()
      await v.until('playing')
      const w = await ctx.open({ refuse: true })
      same(await w.gone(), 'autoplay-refused')
      const { left } = await w.log()
      return `Play starts it; without a press the page opens after ${(left.at / 1000).toFixed(1)} s`
    },
  },
  never('reduced-motion', 'Reduced motion: no film', { reducedMotion: 'reduce' }, 'reduced-motion'),
  never('save-data', 'Data saving: no film', { saveData: true }, 'save-data'),
  never('no-storage', 'If the visit cannot be remembered: no film', { noStorage: true }, 'no-storage'),
  {
    id: 'returning',
    title: 'A returning visitor goes straight to the page',
    async run(ctx) {
      const v = await ctx.open()
      const { once } = await v.page.evaluate(() => window.introFilm.options)
      if (once === 'always') return { skip: 'this film is set to play every time' }
      await v.until('playing')
      const stored = await v.page.evaluate(() => Object.keys(localStorage).length + Object.keys(sessionStorage).length)
      v.asked.length = 0
      await v.go()
      await noFilm(v, 'seen')
      return `one short value stored per ${once} (${stored} on this page in all); second visit: no film file requested`
    },
  },
  {
    id: 'film-fails',
    title: 'A film that cannot be loaded gives way to the page',
    async run(ctx) {
      const v = await ctx.open({ film: 'abort' })
      same(await v.gone(), 'film-failed')
      must(!v.errors.length, `the page threw: ${v.errors[0]}`)
      must(v.filmFiles().length > 1, 'only one of the files was tried')
      return `tried ${v.filmFiles().join(' and ')}, then the page after ${((await v.log()).left.at / 1000).toFixed(1)} s`
    },
  },
  {
    id: 'never-ready',
    title: 'A page that never gets ready is shown at the hard limit',
    async run(ctx) {
      const v = await ctx.open({ neverReady: true })
      await v.until('holding')
      const paused = await v.page.evaluate(() => document.querySelector('[data-film-stage] video').paused)
      must(paused, 'the film is not at rest while it waits')
      same(await v.gone(), 'time-limit')
      const { left } = await v.log()
      const limit = await v.page.evaluate(() => window.introFilm.options.times.maxMs)
      must(left.at <= limit + 1500 * ctx.patience, `it took ${Math.round(left.at)} ms, the limit is ${limit}`)
      return `holds the last frame, opens the page after ${(left.at / 1000).toFixed(1)} s (limit ${limit / 1000} s)`
    },
  },
  {
    id: 'page-fails',
    title: 'When the page reports a failure the film leaves at once',
    async run(ctx) {
      const v = await ctx.open()
      await v.until('playing')
      const after = await v.page.evaluate(() => {
        window.introFilm.failed()
        return { phase: window.introFilm.phase, layer: !!document.querySelector('[data-film]:not(html)') }
      })
      must(after.phase === 'gone' && !after.layer, 'the film is still there')
      same(await v.gone(), 'page-failed')
      return 'gone in the same step'
    },
  },
  {
    id: 'hidden-tab',
    title: 'In a hidden tab the film waits',
    async run(ctx) {
      const v = await ctx.open()
      await v.until('playing')
      const look = (state) =>
        v.page.evaluate((s) => {
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => s === 'hidden' })
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s })
          document.dispatchEvent(new Event('visibilitychange'))
          return document.querySelector('[data-film-stage] video').paused
        }, state)
      must(await look('hidden'), 'the film plays on in a hidden tab')
      await v.page.waitForTimeout(2500 * ctx.patience) // longer than the time a freeze is allowed
      must((await v.state()).phase === 'playing', 'the clock went on in a hidden tab')
      await look('visible')
      same(await v.gone(), 'ended')
      return 'paused, then played to its end (hiding is simulated)'
    },
  },
  {
    id: 'csp',
    title: 'The page\'s own security policy lets the film run',
    async run(ctx) {
      const v = await ctx.open()
      await v.until('playing')
      const { blocked } = await v.log()
      must(!blocked.length, `blocked by the policy: ${[...new Set(blocked)].join(', ')}`)
      const [snippet] = findSnippets(v.html)
      must(snippet, 'the head snippet is not in the HTML that the server sends')
      if (!v.policy) return { skip: `no policy on this page. If you add one, script-src needs ${snippet.hash}` }
      return `nothing blocked; snippet ${snippet.hash}`
    },
  },
]
