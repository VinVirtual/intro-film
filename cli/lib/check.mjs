// Opens a site under chosen conditions, runs the checks and collects the results.
import { launch } from './browser.mjs'
import { CHECKS } from './checks.mjs'
import { simulate } from './simulate.mjs'

export const DESKTOP = { width: 1280, height: 800 }
export const PHONE = { width: 390, height: 844 }
const isFilm = (url) => /\.(mp4|webm|m4v)(\?|$)/i.test(url)

export async function runChecks(url, { only = null, patience = 1, log = () => {} } = {}) {
  const unknown = (only || []).filter((id) => !CHECKS.some((c) => c.id === id))
  if (unknown.length) throw new TypeError(`Unknown check: ${unknown.join(', ')}. Known: ${CHECKS.map((c) => c.id).join(', ')}`)
  const picked = only ? CHECKS.filter((c) => only.includes(c.id)) : CHECKS
  const browser = await launch()
  const results = []
  try {
    const ctx = { url, patience, visits: [] }
    ctx.open = (conditions = {}) => visit(ctx, browser, conditions)
    for (const { id, title, run } of picked) {
      let result
      try {
        const detail = await run(ctx)
        result = detail?.skip ? { result: 'skip', detail: detail.skip } : { result: 'pass', detail }
      } catch (error) {
        result = { result: 'fail', detail: error.message.split('\n')[0] }
      } finally {
        for (const context of ctx.visits.splice(0)) await context.close()
      }
      results.push({ id, title, ...result })
      log(results.at(-1))
    }
    return { url, patience, chrome: browser.version(), ok: results.every((r) => r.result !== 'fail'), results }
  } finally {
    await browser.close()
  }
}

/** One visit with its own empty browser profile. film: 'abort' or 'hang' for the film files, script: the same for the main script. */
async function visit(ctx, browser, conditions) {
  const { js = true, viewport = DESKTOP, touch = false, reducedMotion = 'no-preference', saveData, delayMs = 0, film, script, address = ctx.url, ...pretend } = conditions
  const context = await browser.newContext({ javaScriptEnabled: js, viewport, hasTouch: touch, isMobile: touch, reducedMotion })
  ctx.visits.push(context)
  context.setDefaultTimeout(20000 * ctx.patience)
  const page = await context.newPage()
  if (js) await page.addInitScript(simulate, { ...pretend, patience: ctx.patience })
  if (saveData) await (await context.newCDPSession(page)).send('Emulation.setDataSaverOverride', { dataSaverEnabled: true })
  const asked = []
  const errors = []
  page.on('request', (request) => asked.push({ url: request.url(), type: request.resourceType(), at: Date.now() }))
  page.on('pageerror', (error) => errors.push(error.message))
  if (delayMs || film || script) {
    await page.route('**/*', async (route) => {
      const address = route.request().url()
      const fate = isFilm(address) ? film : /\/intro-film\.js(\?|$)/.test(address) ? script : null
      if (fate === 'abort') return route.abort()
      if (fate === 'hang') return
      if (delayMs) await new Promise((ok) => setTimeout(ok, delayMs))
      await route.continue().catch(() => {}) // the visit may be over by now
    })
  }

  const v = {
    page, context, asked, errors, policy: null, html: '',
    async go(to = address) {
      const response = await page.goto(to, { waitUntil: 'commit' })
      if (!response?.ok()) throw new Error(`the page answered ${response?.status()}`)
      v.html = await response.text()
      v.policy = response.headers()['content-security-policy'] || (/http-equiv=["']?content-security-policy/i.test(v.html) ? 'meta' : null)
      await page.waitForFunction(() => !!document.body)
    },
    films: () => asked.filter((r) => isFilm(r.url)),
    filmFiles: () => [...new Set(v.films().map((r) => r.url.split('/').pop()))],
    log: () => page.evaluate(() => window.__check),
    state: () => page.evaluate(() => ({ phase: window.introFilm?.phase, reason: window.introFilm?.reason, shape: window.introFilm?.shape, handover: window.introFilm?.handover })),
    until: (phase, timeout = 20000 * ctx.patience) =>
      page.waitForFunction((p) => window.introFilm?.phase === p, phase, { timeout, polling: 'raf' }).catch(async () => {
        const now = await v.state()
        throw new Error(`the film never got to "${phase}": it is "${now.phase}" (${now.reason})`)
      }),
    /** Wait until the film is gone, and prove that nothing of it is left. */
    async gone(timeout = 25000 * ctx.patience) {
      await v.until('gone', timeout)
      const leftovers = () => {
        const html = document.documentElement
        const found = [...document.querySelectorAll('[data-film]:not(html), [data-film-preload]')].map((el) => el.localName)
        if (html.dataset.film) found.push('data-film on <html>')
        if (/--film/.test(html.getAttribute('style') || '')) found.push('styles on <html>')
        return found
      }
      // Without a film the hidden markup goes when the main script arrives, so give that a moment.
      let left = await page.evaluate(leftovers)
      for (let i = 0; left.length && i < 50 * ctx.patience; i++) {
        await page.waitForTimeout(100)
        left = await page.evaluate(leftovers)
      }
      if (left.length) throw new Error(`left behind: ${left.join(', ')}`)
      return v.state()
    },
    /** What a finger or a mouse would hit in the middle of the window. */
    covered: () => page.evaluate(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('[data-film]:not(html)')),
  }
  await v.go()
  return v
}
