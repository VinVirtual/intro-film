import assert from 'node:assert/strict'
import test from 'node:test'
import { createMachine } from '../src/machine.js'

const TIMES = { startMs: 3000, stallMs: 1500, offerMs: 4000, maxMs: 10000, handoverMs: 900, quickMs: 200 }
const at = (m) => [m.state.phase, m.state.reason, m.state.kind]
/** Runs [time, event] pairs and gives the machine back. */
const run = (...events) => {
  const m = createMachine(TIMES, 0)
  for (const [time, event] of events) m.send(event, time)
  return m
}

test('film ends, page is ready: matched handover, then gone', () => {
  const m = run([100, 'ready'], [200, 'progress'], [1000, 'progress'], [2000, 'ended'])
  assert.deepEqual(at(m), ['handover', 'ended', 'match'])
  m.send('tick', 2899)
  assert.equal(m.state.phase, 'handover')
  m.send('tick', 2900)
  assert.equal(m.state.phase, 'gone')
})

test('page late: holds the last frame, hands over when it says ready', () => {
  const m = run([200, 'progress'], [1000, 'ended'])
  assert.equal(m.state.phase, 'holding')
  m.send('ready', 4000)
  assert.deepEqual(at(m), ['handover', 'ended', 'match'])
})

test('a ready page does not cut the film short', () => {
  assert.equal(run([100, 'progress'], [150, 'ready'], [900, 'progress']).state.phase, 'playing')
})

test('page never ready: the hard limit opens it, quickly', () => {
  const m = run([200, 'progress'], [1000, 'ended'], [10000, 'tick'])
  assert.deepEqual(at(m), ['handover', 'time-limit', 'quick'])
})

test('skip works in every phase before the handover, and does not wait for the page', () => {
  for (const events of [[], [[100, 'progress']], [[100, 'refused']], [[100, 'progress'], [200, 'ended']]]) {
    const m = run(...events, [300, 'skip'])
    assert.deepEqual(at(m), ['handover', 'skipped', 'quick'])
    m.send('tick', 500)
    assert.equal(m.state.phase, 'gone')
  }
})

test('a failed page ends it in the same step', () => {
  assert.deepEqual(at(run([100, 'progress'], [200, 'page-failed'])), ['gone', 'page-failed', 'cut'])
})

test('no first frame in time: given up, with a plain dissolve because nothing matches', () => {
  assert.deepEqual(at(run([100, 'ready'], [3000, 'tick'])), ['handover', 'late-film', 'dissolve'])
  assert.equal(run([3000, 'tick']).state.phase, 'holding')
})

test('a freeze in the middle ends the film', () => {
  assert.deepEqual(at(run([1, 'ready'], [100, 'progress'], [900, 'progress'], [2400, 'tick'])), ['handover', 'stalled', 'dissolve'])
})

test('autoplay refused: offer, then the page', () => {
  const m = run([1, 'ready'], [100, 'refused'])
  assert.equal(m.state.phase, 'offer')
  m.send('tick', 4100)
  assert.deepEqual(at(m), ['handover', 'autoplay-refused', 'dissolve'])
})

test('pressing Play starts the clock again', () => {
  const m = run([1, 'ready'], [100, 'refused'], [4000, 'pressed'], [4200, 'progress'])
  for (let t = 5000; t <= 10500; t += 500) m.send('progress', t)
  assert.equal(m.state.phase, 'playing')
  assert.equal(run([100, 'progress'], [200, 'pressed']).state.phase, 'playing')
})

test('all files broken: the page', () => {
  assert.deepEqual(at(run([1, 'ready'], [100, 'broken'])), ['handover', 'film-failed', 'dissolve'])
})

test('a hidden tab stops every clock', () => {
  const m = run([100, 'progress'])
  m.hide(500)
  assert.equal(m.wait(600), Infinity)
  m.send('tick', 60000)
  assert.equal(m.state.phase, 'playing')
  m.show(60500)
  assert.equal(m.wait(60500), 1100) // 400 ms of the 1500 were used before
  m.send('tick', 61600)
  assert.equal(m.state.phase, 'holding')
})

test('events that arrive in a hidden tab do not gain or lose time', () => {
  const m = run([100, 'progress'], [200, 'ended'])
  m.hide(300)
  m.send('ready', 5000)
  assert.equal(m.state.phase, 'handover')
  m.show(9000)
  assert.equal(m.wait(9000), 900)
})

test('hiding twice and showing twice is harmless', () => {
  const m = run([100, 'progress'])
  m.hide(200)
  m.hide(900)
  m.show(1200)
  m.show(1300)
  assert.equal(m.wait(1200), 1400)
})

test('a late timer: what was due first happens first', () => {
  // The main thread was busy from 100 to 4000. The film was already late when "ready" came.
  assert.deepEqual(at(run([4000, 'ready'])), ['handover', 'late-film', 'dissolve'])
})

test('wait says when the next thing is due, and the hard limit is never exceeded', () => {
  const m = createMachine(TIMES, 0)
  assert.equal(m.wait(1000), 2000)
  let time = 0
  m.send('progress', 1)
  while (m.state.phase !== 'gone' && time < 60000) {
    time += 250
    m.send('progress', time)
  }
  assert.ok(time <= TIMES.maxMs + TIMES.quickMs + 250, `gone after ${time}`)
  assert.equal(m.wait(time), Infinity)
})

test('a blocked main thread is not a frozen film, but the hard limit still holds', () => {
  assert.equal(run([100, 'progress'], [4000, 'progress']).state.phase, 'playing')
  assert.equal(run([100, 'progress'], [12000, 'progress']).state.reason, 'time-limit')
})

test('nothing brings it back', () => {
  const m = run([1, 'page-failed'])
  for (const event of ['ready', 'skip', 'progress', 'ended', 'refused', 'pressed', 'broken', 'left']) m.send(event, 50)
  assert.deepEqual(at(m), ['gone', 'page-failed', 'cut'])
  assert.throws(() => m.send('dance', 60), /Unknown event/)
})
