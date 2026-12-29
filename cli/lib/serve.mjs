// A small static file server for the check. Localhost only, read only, never leaves its folder.
import { createServer } from 'node:http'
import { createReadStream, realpathSync, statSync } from 'node:fs'
import { extname, join, sep } from 'node:path'

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.vtt': 'text/vtt; charset=utf-8',
}

/** The real file for a request path, or null when it is missing or outside `root`. */
export function resolveFile(root, urlPath) {
  try {
    const base = realpathSync(root)
    const path = decodeURIComponent(urlPath.split(/[?#]/)[0])
    if (path.includes('\0') || path.split(/[\\/]/).some((part) => part.startsWith('.'))) return null
    let file = realpathSync(join(base, path))
    if (statSync(file).isDirectory()) file = realpathSync(join(file, 'index.html'))
    return file.startsWith(base + sep) && statSync(file).isFile() ? file : null
  } catch {
    return null
  }
}

/** "bytes=0-99" -> [0, 99]. Anything odd gives null, and the whole file is sent. */
export function byteRange(header, size) {
  const m = /^bytes=(\d+)-(\d*)$/.exec(header || '')
  if (!m) return null
  const from = +m[1]
  const to = Math.min(size - 1, m[2] ? +m[2] : size - 1)
  return from <= to ? [from, to] : null
}

/** headers: extra ones for every answer, for example a security policy to test. */
export async function serve(root, headers = {}) {
  const server = createServer((req, res) => {
    const file = ['GET', 'HEAD'].includes(req.method) ? resolveFile(root, req.url) : null
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found')
      return
    }
    const { size } = statSync(file)
    const range = byteRange(req.headers.range, size) // films are asked for in pieces
    const [from, to] = range || [0, size - 1]
    res.writeHead(range ? 206 : 200, {
      'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'content-length': to - from + 1,
      'cache-control': 'no-store',
      'accept-ranges': 'bytes',
      ...headers,
      ...(range ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}),
    })
    if (req.method === 'HEAD' || !size) res.end()
    else createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res)
  })
  for (let attempt = 0; ; attempt++) {
    const port = 41000 + Math.floor(Math.random() * 9000)
    try {
      await new Promise((ok, no) => server.once('error', no).listen(port, '127.0.0.1', ok))
      return {
        url: `http://127.0.0.1:${port}/`,
        close: () => new Promise((ok) => {
          server.close(ok)
          server.closeAllConnections()
        }),
      }
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || attempt > 20) throw error
    }
  }
}
