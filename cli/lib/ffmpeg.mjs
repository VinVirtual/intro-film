// Finds ffmpeg and runs it. Arguments always go in a list, never through a shell.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const quiet = { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
const PROBE = 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'

/** $FF, else the one inside the imageio-ffmpeg package (this folder's .venv, then python3), else ffmpeg on the PATH. */
export function findFfmpeg(env = process.env) {
  if (env.FF) return env.FF
  for (const python of [join(ROOT, '.venv/bin/python'), join(ROOT, '.venv/Scripts/python.exe'), 'python3']) {
    if (python !== 'python3' && !existsSync(python)) continue
    try {
      // -I: do not import anything from the current folder.
      return execFileSync(python, ['-I', '-c', PROBE], quiet).trim()
    } catch {}
  }
  try {
    execFileSync('ffmpeg', ['-version'], quiet)
    return 'ffmpeg'
  } catch {
    throw new Error('ffmpeg not found. In the intro-film folder run: python3 -m venv .venv && .venv/bin/pip install imageio-ffmpeg')
  }
}

export function ffmpeg(args, { binary = findFfmpeg(), input = null } = {}) {
  return new Promise((ok, no) => {
    const child = spawn(binary, ['-hide_banner', '-nostdin', '-y', ...args], { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] })
    const out = []
    let log = ''
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => (log = (log + d).slice(-20000)))
    child.on('error', no)
    child.on('close', (code) => {
      if (code === 0) ok({ out: Buffer.concat(out), log })
      else no(new Error(`ffmpeg failed: ${log.trim().split('\n').slice(-3).join(' | ')}`))
    })
    if (input) child.stdin.end(input)
  })
}

/** { width, height, fps, seconds, audio, tagged } of a film, read from what ffmpeg prints about it. */
export function parseProbe(log) {
  const picture = /Stream #.*Video: (.*)/.exec(log)?.[1]
  const size = /, (\d{2,5})x(\d{2,5})/.exec(picture || '')
  const time = /Duration: (\d+):(\d+):([\d.]+)/.exec(log)
  if (!size || !time) throw new Error('This file is not a film that ffmpeg can read')
  const turned = /rotation of -?(90|270)/.test(log)
  const [width, height] = turned ? [+size[2], +size[1]] : [+size[1], +size[2]]
  return {
    width,
    height,
    fps: +(/([\d.]+) fps/.exec(picture)?.[1] || 30),
    seconds: +time[1] * 3600 + +time[2] * 60 + +time[3],
    audio: /Stream #.*Audio:/.test(log),
    tagged: /bt709|bt2020|bt470|smpte170m/.test(picture),
    hdr: /bt2020|smpte2084|arib-std-b67/.test(picture),
  }
}

export async function probe(file, options) {
  // Without an output ffmpeg ends with an error, so ask for one empty frame.
  const { log } = await ffmpeg(['-i', file, '-frames:v', '1', '-f', 'null', '-'], options)
  return parseProbe(log)
}
