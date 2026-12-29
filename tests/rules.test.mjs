import assert from 'node:assert/strict'
import test from 'node:test'
import { decide, orderSources, pickShape } from '../src/rules.js'

const FIRST = { storage: true }

test('a first visit plays', () => assert.deepEqual(decide(FIRST), { play: true, reason: 'first-visit' }))

for (const [reason, signals] of Object.entries({
  'reduced-motion': { reducedMotion: true },
  'save-data': { saveData: true },
  'no-storage': { storage: false },
  'slow-connection': { connection: '2g' },
  'deep-link': { hash: true },
  'came-back': { navigation: 'back_forward' },
  seen: { seen: true },
})) {
  test(`no film: ${reason}`, () => assert.deepEqual(decide({ ...FIRST, ...signals }), { play: false, reason }))
}

test('asking for the film beats "seen", but not reduced motion or data saving', () => {
  const all = { ...FIRST, seen: true, hash: true, connection: '3g' }
  assert.equal(decide(all, {}, true).play, true)
  assert.equal(decide({ ...all, reducedMotion: true }, {}, true).reason, 'reduced-motion')
  assert.equal(decide({ ...all, saveData: true }, {}, true).reason, 'save-data')
})

test('once: always needs no memory', () => {
  assert.equal(decide({ storage: false, seen: true }, { once: 'always' }).play, true)
})

test('the list of slow connections can be changed', () => {
  assert.equal(decide({ ...FIRST, connection: '3g' }, { slow: ['2g'] }).play, true)
})

const SHAPES = { wide: { width: 1920, height: 1080 }, tall: { width: 1080, height: 1920 } }

test('the shape that loses least to cropping wins', () => {
  assert.equal(pickShape(SHAPES, 1440, 900), 'wide')
  assert.equal(pickShape(SHAPES, 390, 844), 'tall')
  assert.equal(pickShape(SHAPES, 820, 1180), 'tall')
  assert.equal(pickShape(SHAPES, 1024, 900), 'wide')
})

test('one shape only, or a window without a size, still gives an answer', () => {
  assert.equal(pickShape({ wide: SHAPES.wide }, 390, 844), 'wide')
  assert.equal(pickShape(SHAPES, 0, 0), 'wide')
})

test('files: supported ones only, those that will not play smoothly last', () => {
  const [av1, h264] = [{ src: 'a' }, { src: 'h' }]
  const order = (a, h) => orderSources([av1, h264], [a, h]).map((s) => s.src).join('')
  const good = { supported: true, smooth: true }
  assert.equal(order(good, good), 'ah')
  assert.equal(order({ supported: true, smooth: false }, good), 'ha')
  assert.equal(order({ supported: false }, good), 'h')
  assert.equal(order({ supported: false }, { supported: false }), '')
})
