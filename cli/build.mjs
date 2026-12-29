// Builds dist/ from src/. Only needed after changing src/; the built files are committed.
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const shared = { bundle: true, minify: true, write: false, legalComments: 'none', target: 'es2022' }

export async function buildAll() {
  const run = async (options) => (await build({ ...shared, ...options })).outputFiles[0].text
  return {
    'dist/head.js': await run({ entryPoints: [at('src/head.js')], format: 'iife' }),
    'dist/intro-film.js': await run({ entryPoints: [at('src/auto.js')], format: 'esm' }),
    'dist/intro-film.css': readFileSync(at('src/intro-film.css'), 'utf8'),
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, text] of Object.entries(await buildAll())) {
    writeFileSync(at(path), text)
    console.log(`${path}  ${Buffer.byteLength(text)} bytes, ${gzipSync(text).length} gzipped`)
  }
}
