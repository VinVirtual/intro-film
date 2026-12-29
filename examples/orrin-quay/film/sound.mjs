// The sound of the film, made from noise and sine waves: a quiet shore, paper, a pour of water, one low bell.
import { randomFrom } from './weed.js'

const RATE = 44100
const bump = (t, a, b, c) => (t < a || t > c ? 0 : t < b ? (t - a) / (b - a) : ((c - t) / (c - b)) ** 1.6)

export function makeSound(seconds) {
  const n = Math.round(seconds * RATE)
  const rnd = randomFrom(99)
  const data = Buffer.alloc(44 + n * 4)
  data.write('RIFF', 0)
  data.writeUInt32LE(36 + n * 4, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(2, 22)
  data.writeUInt32LE(RATE, 24)
  data.writeUInt32LE(RATE * 4, 28)
  data.writeUInt16LE(4, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(n * 4, 40)
  const low = [0, 0]
  const band = [[0, 0], [0, 0]]
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const ends = Math.min(1, t / 0.4, (seconds - t) / 0.7)
    for (const side of [0, 1]) {
      const white = rnd() * 2 - 1
      low[side] += (white - low[side]) * 0.02
      const shore = low[side] * (0.55 + 0.45 * Math.sin(t * 1.3 + side * 0.9)) * 0.55
      // A narrow band of noise that moves up while the water runs.
      const pour = bump(t, 3.45, 4.3, 5.9)
      const f = 2 * Math.sin((Math.PI * (500 + 1500 * pour + 260 * Math.sin(t * 23 + side))) / RATE)
      const [lp, bp] = band[side]
      const nextLp = lp + f * bp
      band[side] = [nextLp, bp + f * (white - nextLp - 0.55 * bp)]
      const paper = white * 0.05 * (bump(t, 0.05, 0.12, 0.42) + 0.8 * bump(t, 3.05, 3.2, 3.6))
      const bell = [220, 441.5, 663].reduce((sum, hz, k) => sum + Math.sin(2 * Math.PI * hz * t + side * 0.2) * Math.exp(-Math.max(0, t - 5) * (1.1 + k)) / (k + 1), 0)
      const value = shore + band[side][1] * pour * 0.13 + paper + (t > 5 ? bell * 0.09 * Math.min(1, (t - 5) * 60) : 0)
      data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value * ends)) * 32000), 44 + i * 4 + side * 2)
    }
  }
  return data
}
