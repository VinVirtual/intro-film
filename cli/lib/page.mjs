// Writes the film into a page, between comment marks, so that running it again replaces instead of adding.
import { TEXTS } from './snippet.mjs'

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c])

const mark = (name, html) => `<!-- intro-film ${name} -->\n${html}\n<!-- /intro-film ${name} -->`

export const headBlock = (code, base) => mark('head', `<script>${code}</script>\n<link rel="stylesheet" href="${escapeHtml(base)}intro-film.css">`)

export function bodyBlock(texts, base) {
  const t = Object.fromEntries(Object.entries({ ...TEXTS, ...texts }).map(([k, v]) => [k, escapeHtml(v)]))
  return mark(
    'body',
    `<div data-film role="region" aria-label="${t.name}">
  <div data-film-stage></div>
  <p data-film-text>${t.text || t.name}</p>
  <p data-film-caption aria-hidden="true"></p>
  <p data-film-status>${t.wait}</p>
  <div data-film-controls>
    <button type="button" data-film-play hidden>${t.play}</button>
    <button type="button" data-film-sound hidden>${t.sound}</button>
    <button type="button" data-film-skip>${t.skip}</button>
  </div>
</div>
<script type="module" async src="${escapeHtml(base)}intro-film.js"></script>`,
  )
}

/** Where a tag ends in the page, ignoring comments. */
function after(html, pattern, what) {
  const bare = html.replace(/<!--[\s\S]*?-->/g, (m) => ' '.repeat(m.length))
  const m = pattern.exec(bare)
  if (!m) throw new TypeError(`The page has no ${what}`)
  return m.index + m[0].length
}

function put(html, name, block, find) {
  const old = new RegExp(`<!-- intro-film ${name} -->[\\s\\S]*?<!-- /intro-film ${name} -->`)
  if (old.test(html)) return html.replace(old, () => block)
  const at = find(html)
  return `${html.slice(0, at)}\n${block}${html.slice(at)}`
}

/** Head: right after the charset, which must stay within the first bytes. Body: the first thing in it, so Skip is the first Tab stop. */
export function insertFilm(html, { head, body }) {
  const findHead = (h) => {
    try {
      return after(h, /<meta\s[^>]*charset[^>]*>/i, 'charset')
    } catch {
      return after(h, /<head(\s[^>]*)?>/i, '<head>')
    }
  }
  return put(put(html, 'head', head, findHead), 'body', body, (h) => after(h, /<body(\s[^>]*)?>/i, '<body>'))
}
