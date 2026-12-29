import assert from 'node:assert/strict'
import test from 'node:test'
import { coverRect, irisRadius, matchFrames, parsePosition, windowInset } from '../src/match.js'

const FILM = { width: 1920, height: 1080 }
/** Where a point of the film (0 to 1) lands after the move. */
const moved = (from, m, u, v) => [from.x + m.x + from.width * u * m.scale, from.y + m.y + from.height * v * m.scale]

test('cover: fills the box, keeps the shape, follows object-position', () => {
  assert.deepEqual(coverRect({ x: 0, y: 0, width: 960, height: 1080 }, FILM), { x: -480, y: 0, width: 1920, height: 1080 })
  assert.equal(coverRect({ x: 0, y: 0, width: 960, height: 1080 }, FILM, [0, 0.5]).x, 0)
})

test('every point of the film lands on the same point of the page\'s picture', () => {
  const from = coverRect({ x: 0, y: 0, width: 1280, height: 800 }, FILM)
  const box = { x: 700, y: 90, width: 520, height: 640 }
  const to = coverRect(box, FILM, [0.5, 0.3])
  const m = matchFrames(from, to, box)
  for (const [u, v] of [[0, 0], [1, 1], [0.5, 0.5], [0.2, 0.9]]) {
    const [x, y] = moved(from, m, u, v)
    assert.ok(Math.abs(x - (to.x + to.width * u)) < 1e-9 && Math.abs(y - (to.y + to.height * v)) < 1e-9)
  }
})

test('the cut edges land on the edges of the page\'s box', () => {
  const from = coverRect({ x: 0, y: 0, width: 390, height: 844 }, FILM)
  const box = { x: 20, y: 70, width: 350, height: 430 }
  const m = matchFrames(from, coverRect(box, FILM), box)
  const [top, right, bottom, left] = m.inset
  assert.ok(Math.abs(from.x + m.x + left * m.scale - box.x) < 1e-9)
  assert.ok(Math.abs(from.y + m.y + top * m.scale - box.y) < 1e-9)
  assert.ok(Math.abs(from.x + m.x + (from.width - right) * m.scale - (box.x + box.width)) < 1e-9)
  assert.ok(Math.abs(from.y + m.y + (from.height - bottom) * m.scale - (box.y + box.height)) < 1e-9)
})

test('the first cut is the window itself, so the first moment changes nothing', () => {
  const view = { width: 1280, height: 800 }
  const [top, right, bottom, left] = windowInset(coverRect({ x: 0, y: 0, ...view }, FILM), view)
  assert.ok(top === 0 && bottom === 0 && Math.abs(left - right) < 1e-9 && left > 0)
})

test('the iris starts outside every corner', () => {
  const view = { width: 1000, height: 500 }
  assert.equal(irisRadius(0, 0, view), Math.hypot(1000, 500))
  assert.equal(irisRadius(500, 250, view), Math.hypot(500, 250))
})

test('object-position: per cent, and the middle for anything else', () => {
  assert.deepEqual(parsePosition('50% 46%'), [0.5, 0.46])
  assert.deepEqual(parsePosition('10px 100%'), [0.5, 1])
  assert.deepEqual(parsePosition(''), [0.5, 0.5])
})
