#!/usr/bin/env node
// intro-film: the command line. `help` lists the commands.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { parseBytes, parseFocus, parseSafe, parseSize } from './lib/crop.mjs'
import { BUDGET, encode, readFilm } from './lib/encode.mjs'
import { bodyBlock, headBlock, insertFilm } from './lib/page.mjs'
import { checkOptions, cspHash, findSnippets, makeSnippet, pageOptions, TEXTS } from './lib/snippet.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const FOLDER = 'intro-film' // the folder that init makes inside a site
const HELP = `intro-film <command>

  encode <master film> --out <folder>    make both shapes, both codecs, posters, last frames and film.json
        --safe x,y,w,h       the part that must stay in view, as fractions (0.2,0.2,0.6,0.6)
        --wide-focus x,y     centre of the wide crop        --tall-focus x,y    centre of the tall crop
        --wide-master file   another film for one shape     --tall-master file
        --wide-size 1920x1080                               --tall-size 1080x1920
        --budget 1.5M        largest size of one file       --fps 30            --no-sound
  init <site folder> --film <folder>     copy the film, script and styles into <site folder>/${FOLDER}/
        --page index.html    write the film into this page (again: replaces). Without it, two snippets to paste
        --captions file.vtt  --base /${FOLDER}/  address of that folder, if not next to the page
        --options '{...}'    see references/api.md          --options-file file.json
  hash <page.html>                       print the CSP hash of the snippet in a page
  check <address or built folder>        open the site in Chrome and prove the promises
        --only a,b   --json report.json  --page path/  a page inside the folder
        --patience 3         give a slow test machine 3 times as long. The report says so
  test                                   run the unit tests
  help                                   this text

Exit codes: 0 all good, 1 a check failed, 2 wrong use or a missing tool.`

class UsageError extends Error {}
const text = { type: 'string' }
const flag = { type: 'boolean' }

const parse = (args, options = {}) => {
  try {
    return parseArgs({ args, options, allowPositionals: true })
  } catch (error) {
    throw new UsageError(error.message)
  }
}

function readOptions({ options, 'options-file': file }) {
  if (!options && !file) return {}
  try {
    return checkOptions(JSON.parse(options || readFileSync(file, 'utf8')))
  } catch (error) {
    if (error instanceof TypeError) throw error
    throw new UsageError(file ? `Cannot read ${file} as JSON` : `--options must be JSON, for example '{"once":"session"}'`)
  }
}

const perShape = (values, name, read) =>
  Object.fromEntries(['wide', 'tall'].filter((s) => values[`${s}-${name}`]).map((s) => [s, read(values[`${s}-${name}`], `--${s}-${name}`)]))

const mb = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`

const commands = {
  async encode(args) {
    const shapes = Object.fromEntries(['wide', 'tall'].flatMap((s) => ['focus', 'size', 'master'].map((o) => [`${s}-${o}`, text])))
    const { values, positionals } = parse(args, { ...shapes, out: text, safe: text, budget: text, fps: text, 'no-sound': flag })
    const [master] = positionals
    if (!master || !values.out) throw new UsageError('Use: encode film.mp4 --out film/')
    const masters = perShape(values, 'master', (file) => file)
    for (const file of [master, ...Object.values(masters)]) if (!existsSync(file)) throw new UsageError(`No such film: ${file}`)
    const fps = values.fps ? Number(values.fps) : undefined
    if (values.fps && !(fps >= 10 && fps <= 60)) throw new UsageError('--fps must be 10 to 60')
    const film = await encode(master, resolve(values.out), {
      masters, fps,
      safe: values.safe && parseSafe(values.safe),
      focus: perShape(values, 'focus', parseFocus),
      sizes: perShape(values, 'size', parseSize),
      budget: values.budget ? parseBytes(values.budget) : BUDGET,
      sound: !values['no-sound'],
      log: console.log,
    })
    console.log(`\n${film.seconds} s, ${film.sound ? 'with sound' : 'no sound'}, id ${film.id}. Budget ${mb(film.budget)} a file.`)
    console.log('One visitor downloads one of these, and one poster:')
    for (const [name, { sources, poster }] of Object.entries(film.shapes)) {
      for (const s of sources) console.log(`  ${name.padEnd(5)} ${s.codec.padEnd(14)} ${mb(s.bytes)}  ${Math.round((s.bytes / film.budget) * 100)}% of the budget`)
      console.log(`  ${name.padEnd(5)} poster         ${Math.round(statSync(join(values.out, poster)).size / 1000)} KB`)
    }
    console.log(`Look at ${join(values.out, 'crops.jpg')} to judge the crops: orange is wide, blue is tall, white is the safe area.`)
  },

  init(args) {
    const { values, positionals } = parse(args, { film: text, page: text, captions: text, base: text, options: text, 'options-file': text })
    if (!positionals[0] || !values.film) throw new UsageError('Use: init public/ --film film/ [--page index.html]')
    const site = resolve(positionals[0])
    const to = join(site, FOLDER)
    const base = values.base ?? `${FOLDER}/`
    if (!/^(https?:\/\/|\/|\.{0,2}\/?[\w-])[^\s"'<>\\]*\/$/.test(base)) throw new UsageError('--base must be a plain address that ends in /')
    const film = readFilm(values.film)
    const options = readOptions(values)
    const captions = values.captions ? 'captions.vtt' : null
    if (captions && !/^\uFEFF?WEBVTT/.test(readFileSync(values.captions, 'utf8'))) throw new UsageError('--captions needs a WebVTT file (its first line is WEBVTT)')
    const code = makeSnippet(pageOptions(film, options, { base, captions }))
    const texts = Object.fromEntries(Object.keys(TEXTS).filter((k) => options[k]).map((k) => [k, options[k]]))
    const blocks = { head: headBlock(code, base), body: bodyBlock(texts, base) }

    let page = null
    if (values.page) {
      page = resolve(site, values.page)
      if (relative(site, page).split(sep)[0] === '..' || !existsSync(page)) throw new UsageError(`No page ${values.page} in ${site}`)
    }
    const html = page && insertFilm(readFileSync(page, 'utf8'), blocks) // before anything is written, in case the page is odd

    mkdirSync(to, { recursive: true })
    for (const name of ['intro-film.js', 'intro-film.css']) copyFileSync(join(ROOT, 'dist', name), join(to, name))
    for (const s of Object.values(film.shapes)) for (const name of [s.poster, s.last, ...s.sources.map((x) => x.src)]) copyFileSync(join(values.film, name), join(to, name))
    if (captions) copyFileSync(values.captions, join(to, captions))
    if (page) {
      writeFileSync(page, html)
      console.log(`Wrote the film into ${page}, and its files into ${to}`)
    } else {
      writeFileSync(join(to, 'head-snippet.html'), blocks.head + '\n')
      writeFileSync(join(to, 'body-snippet.html'), blocks.body + '\n')
      console.log(`Wrote ${to}\nPaste head-snippet.html right after <meta charset> and body-snippet.html right after <body>.`)
    }
    if (!options.text) console.log('Still missing: "text" in the options, one or two sentences that say what the film shows.')
    console.log(`CSP script-src ${cspHash(code)}`)
  },

  hash(args) {
    const [file] = parse(args).positionals
    if (!file || !existsSync(file)) throw new UsageError('Give an HTML file: hash dist/index.html')
    const found = findSnippets(readFileSync(file, 'utf8'))
    if (!found.length) throw new UsageError('No intro-film snippet in this page.')
    for (const s of found) console.log(s.hash)
  },

  async check(args) {
    const { values, positionals } = parse(args, { only: text, json: text, page: text, patience: text })
    const [target] = positionals
    if (!target) throw new UsageError('Give an address or a built folder: check dist/')
    const patience = Number(values.patience ?? 1)
    if (!(patience >= 1 && patience <= 10)) throw new UsageError('--patience must be 1 to 10')
    const isUrl = /^https?:\/\//.test(target)
    if (!isUrl && !(existsSync(target) && statSync(target).isDirectory())) throw new UsageError(`Not a web address or a folder: ${target}`)
    const [{ runChecks }, { serve }] = await Promise.all([import('./lib/check.mjs'), import('./lib/serve.mjs')])
    const server = isUrl ? null : await serve(target)
    try {
      const report = await runChecks(new URL(values.page || '', server?.url || target).href, {
        patience,
        only: values.only?.split(',').map((s) => s.trim()).filter(Boolean),
        log: ({ result, title, detail }) => console.log(`${{ pass: '  ok  ', fail: ' FAIL ', skip: ' skip ' }[result]} ${title}\n        ${detail}`),
      })
      const count = (r) => report.results.filter((x) => x.result === r).length
      console.log(`\n${count('pass')} passed, ${count('fail')} failed, ${count('skip')} skipped. Chrome ${report.chrome}, simulated conditions.${patience > 1 ? ` Time limits stretched ${patience} times for a slow test machine.` : ''}`)
      if (values.json) writeFileSync(values.json, JSON.stringify({ ...report, url: isUrl ? report.url : 'local folder' }, null, 2) + '\n')
      return report.ok ? 0 : 1
    } finally {
      await server?.close()
    }
  },

  test: () => spawnSync('npm', ['test'], { cwd: ROOT, stdio: 'inherit' }).status ?? 1,
  help: () => console.log(HELP),
}

const [name = 'help', ...args] = process.argv.slice(2)
try {
  if (!Object.hasOwn(commands, name)) throw new UsageError(`Unknown command: ${name}\n\n${HELP}`)
  process.exitCode = (await commands[name](args)) || 0
} catch (error) {
  console.error(error instanceof UsageError || error instanceof TypeError ? error.message : `Stopped: ${error.message}`)
  process.exitCode = 2
}
