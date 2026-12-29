import assert from 'node:assert/strict'
import test from 'node:test'
import { openPage } from './helpers.mjs'

test('decides before the body: marks the page, puts up both posters, preloads the sharp one', () => {
  const { html, doc, film } = openPage()
  assert.equal(html.dataset.film, 'on')
  assert.equal(film.shape, 'wide')
  assert.equal(html.style.getPropertyValue('--film-poster'), 'url("https://quay.example/intro-film/wide-first.webp"),url("data:image/webp;base64,AAAA")')
  assert.equal(doc.querySelector('link[data-film-preload]').href, 'https://quay.example/intro-film/wide-first.webp')
})

test('a phone gets the tall poster', () => {
  assert.equal(openPage({ size: [390, 844] }).film.shape, 'tall')
})

test('remembers the visit, and does not play it again', () => {
  const first = openPage()
  assert.equal(first.win.localStorage.getItem('intro-film'), 'abc123')
  const again = (id) => openPage({ before: (win) => win.localStorage.setItem('intro-film', id) })
  assert.equal(again('abc123').film.reason, 'seen')
  assert.equal(again('abc123').html.dataset.film, undefined)
  assert.equal(again('an-older-film').film.playing, true)
})

test('once per session uses the session, always uses nothing', () => {
  const session = openPage({ options: { once: 'session' } }).win
  assert.deepEqual([session.sessionStorage.length, session.localStorage.length], [1, 0])
  const always = openPage({ options: { once: 'always' } }).win
  assert.deepEqual([always.sessionStorage.length, always.localStorage.length], [0, 0])
})

test('storage that throws: no film, no error', () => {
  const page = openPage({ before: (win) => Object.defineProperty(win, 'localStorage', { get() { throw new Error('denied') } }) })
  assert.equal(page.film.reason, 'no-storage')
  assert.deepEqual(page.errors, [])
})

test('storage that can be read but not written: no film', () => {
  const page = openPage({ before: (win) => (win.Storage.prototype.setItem = () => { throw new Error('full') }) })
  assert.equal(page.film.reason, 'no-storage')
})

test('looking at the memory of a visitor who gets no film leaves no trace', () => {
  const page = openPage({ url: 'https://quay.example/#visit' })
  assert.equal(page.film.reason, 'deep-link')
  assert.equal(page.win.localStorage.length, 0)
})

test('?film=play shows it again', () => {
  const before = (win) => win.localStorage.setItem('intro-film', 'abc123')
  assert.equal(openPage({ url: 'https://quay.example/?film=play', before }).film.playing, true)
})

test('Skip and Escape work before the main script is there, and leave nothing behind', async () => {
  for (const act of [(p) => p.doc.querySelector('[data-film-skip]').click(), (p) => p.doc.dispatchEvent(new p.win.KeyboardEvent('keydown', { key: 'Escape' }))]) {
    const page = openPage()
    act(page)
    assert.equal(page.film.phase, 'gone')
    assert.equal(page.html.dataset.film, undefined)
    assert.equal(page.html.hasAttribute('style'), false)
    assert.equal(page.doc.querySelector('[data-film-preload]'), null)
    assert.equal(await page.film.over, 'skipped')
  }
})

test('the page can call ready() and failed() before the main script is there', () => {
  const page = openPage()
  page.film.ready()
  assert.deepEqual([...page.film.take(() => {})], ['ready'])
  const broken = openPage()
  broken.film.failed()
  assert.equal(broken.film.reason, 'page-failed')
})

test('if the main script never comes, the page opens', async () => {
  const page = openPage({ options: { scriptMs: 500 } })
  assert.equal(await page.film.over, 'late-script')
  assert.equal(page.html.dataset.film, undefined)
})

test('without a film, still and over are already settled, so the page can always wait for them', async () => {
  const { film } = openPage({ url: 'https://quay.example/#visit' })
  await film.still
  assert.equal(await film.over, 'deep-link')
  film.ready()
  film.failed()
  assert.equal(film.reason, 'deep-link')
})

test('a page prepared in advance is not counted as a visit until somebody looks', () => {
  const page = openPage({ before: (win) => Object.defineProperty(win.document, 'prerendering', { configurable: true, value: true }) })
  assert.equal(page.win.localStorage.getItem('intro-film'), null)
  page.doc.dispatchEvent(new page.win.Event('prerenderingchange'))
  assert.equal(page.win.localStorage.getItem('intro-film'), 'abc123')
})
