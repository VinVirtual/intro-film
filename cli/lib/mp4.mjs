// Reads the few facts we need from an MP4 file: the codec string a browser wants, and whether it can start before it is all there.

const text = (buf, at) => buf.toString('latin1', at, at + 4)

/** The boxes between `from` and `to`: [{ type, start, body, end }]. Stops at anything malformed. */
export function boxes(buf, from = 0, to = buf.length) {
  const found = []
  for (let at = from; at + 8 <= to; ) {
    let size = buf.readUInt32BE(at)
    let head = 8
    if (size === 1 && at + 16 <= to) {
      size = Number(buf.readBigUInt64BE(at + 8))
      head = 16
    } else if (size === 0) size = to - at
    if (size < head || at + size > to) break
    found.push({ type: text(buf, at + 4), start: at, body: at + head, end: at + size })
    at += size
  }
  return found
}

const find = (buf, path, from, to) => {
  const [type, ...rest] = path
  for (const box of boxes(buf, from, to)) {
    if (box.type !== type) continue
    if (!rest.length) return box
    const inner = find(buf, rest, box.body, box.end)
    if (inner) return inner
  }
  return null
}

const hex = (n) => n.toString(16).padStart(2, '0')
const VISUAL_SAMPLE_ENTRY = 78 // bytes of fixed fields before the codec's own box

const CODECS = {
  avc1: ['avcC', (b, at) => `avc1.${hex(b[at + 1])}${hex(b[at + 2])}${hex(b[at + 3])}`],
  av01: [
    'av1C',
    (b, at) => {
      const profile = b[at + 1] >> 5
      const level = b[at + 1] & 31
      const flags = b[at + 2]
      const depth = flags & 0x40 ? (profile === 2 && flags & 0x20 ? '12' : '10') : '08'
      return `av01.${profile}.${String(level).padStart(2, '0')}${flags & 0x80 ? 'H' : 'M'}.${depth}`
    },
  ],
}

/** { codec, faststart, seconds, audio }. Throws when it is not a playable MP4 of a kind we know. */
export function readMp4(buf) {
  const top = boxes(buf)
  const moov = top.find((b) => b.type === 'moov')
  const mdat = top.find((b) => b.type === 'mdat')
  if (!moov || !mdat) throw new Error('not a complete MP4 file')
  let codec = null
  let audio = false
  for (const trak of boxes(buf, moov.body, moov.end).filter((b) => b.type === 'trak')) {
    const stsd = find(buf, ['mdia', 'minf', 'stbl', 'stsd'], trak.body, trak.end)
    const [entry] = stsd ? boxes(buf, stsd.body + 8, stsd.end) : []
    if (!entry) continue
    if (entry.type === 'mp4a') audio = true
    const known = CODECS[entry.type]
    if (!known) continue
    const config = find(buf, [known[0]], entry.body + VISUAL_SAMPLE_ENTRY, entry.end)
    if (config) codec = known[1](buf, config.body)
  }
  if (!codec) throw new Error('found no H.264 or AV1 picture in this MP4 file')
  const mvhd = find(buf, ['mvhd'], moov.body, moov.end)
  const wide = mvhd && buf[mvhd.body] === 1
  const scale = mvhd ? buf.readUInt32BE(mvhd.body + (wide ? 20 : 12)) : 0
  const length = mvhd ? (wide ? Number(buf.readBigUInt64BE(mvhd.body + 24)) : buf.readUInt32BE(mvhd.body + 16)) : 0
  return { codec, audio, faststart: moov.start < mdat.start, seconds: scale ? length / scale : 0 }
}
