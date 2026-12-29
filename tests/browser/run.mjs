// The checks in a real Chrome: the example passes them, and sites that are broken on purpose are caught.
// PATIENCE=4 npm run test:browser    on a slow or busy machine
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runChecks } from '../../cli/lib/check.mjs'
import { serve } from '../../cli/lib/serve.mjs'
import { findSnippets } from '../../cli/lib/snippet.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SITE = join(ROOT, 'examples/orrin-quay/site')
const patience = Number(process.env.PATIENCE || 1)
let dir
before(() => {
  mkdirSync(join(ROOT, '.scratch'), { recursive: true })
  dir = mkdtempSync(join(ROOT, '.scratch/browser-'))
})
after(() => rmSync(dir, { recursive: true, force: true }))

async function check(root, only, headers) {
  const server = await serve(root, headers)
  try {
    return await runChecks(server.url, { only, patience })
  } finally {
    await server.close()
  }
}
const failed = (report) => report.results.filter((r) => r.result === 'fail').map((r) => `${r.id}: ${r.detail}`)

/** A copy of the example with one thing changed in one file. */
function broken(name, file, change) {
  const to = join(dir, name)
  cpSync(SITE, to, { recursive: true })
  const before = readFileSync(join(to, file), 'utf8')
  const after = change(before)
  assert.notEqual(after, before, 'the change did nothing')
  writeFileSync(join(to, file), after)
  return to
}

test('the example keeps every promise', async () => {
  assert.deepEqual(failed(await check(SITE)), [])
})

const policy = (hash) => ({ 'content-security-policy': `default-src 'self'; img-src 'self' data:; script-src 'self' ${hash}` })

test('a strict security policy with the right hash lets the film run', async () => {
  const [{ hash }] = findSnippets(readFileSync(join(SITE, 'index.html'), 'utf8'))
  const report = await check(SITE, ['csp', 'handover'], policy(hash))
  assert.deepEqual(report.results.map((r) => r.result), ['pass', 'pass'])
})

for (const [name, only, file, change] of [
  ['a heading hidden until the film is over', 'first-paint', 'page.css', (css) => `${css}\nhtml[data-film] h1 { opacity: 0; }`],
  ['a page that moves when the film leaves', 'shift', 'page.css', (css) => `${css}\nhtml[data-film] main { margin-top: 200px; }`],
  ['a covered Skip button', 'skip', 'page.css', (css) => `${css}\n[data-film-skip] { visibility: hidden; }`],
  ['no picture to match', 'handover', 'index.html', (html) => html.replace('data-film-match', '')],
  ['a page that steals the focus', 'handover', 'index.html', (html) => html.replace('</main>', '</main><script>document.addEventListener("film:phase", (e) => e.detail.phase === "gone" && document.querySelector("a").focus())</script>')],
  ['a film shown to visitors who asked for less motion', 'reduced-motion', 'index.html', (html) => html.replace('"reduced-motion":!!', '"reduced-motion":!1&&')],
]) {
  test(`caught: ${name}`, async () => {
    const report = await check(broken(only + name.length, file, change), [only])
    assert.equal(report.ok, false, JSON.stringify(report.results))
  })
}
