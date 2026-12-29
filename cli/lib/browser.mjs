// Finds Playwright and a Chrome to drive.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'

const require = createRequire(import.meta.url) // looks in this skill's own node_modules, never in the current folder

export function findPlaywright(env = process.env) {
  for (const name of [env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright'].filter(Boolean)) {
    try {
      return require(name).chromium
    } catch {}
  }
  throw new Error('playwright-core not found. Run `npm install` in the intro-film folder.')
}

/** What to launch: $CHROME_PATH, else an installed Chrome, else the browser that Playwright downloaded. */
export function browserOptions(chromium, env = process.env) {
  if (env.CHROME_PATH) return { executablePath: env.CHROME_PATH }
  const usual = ['/usr/bin/google-chrome', '/opt/google/chrome/chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  if (usual.some((path) => existsSync(path))) return { channel: 'chrome' }
  try {
    if (existsSync(chromium.executablePath())) return {}
  } catch {}
  throw new Error('No Chrome found. Install Google Chrome, run `npx playwright-core install chromium`, or set CHROME_PATH.')
}

export async function launch(args = []) {
  const chromium = findPlaywright()
  return chromium.launch({ ...browserOptions(chromium), args: ['--mute-audio', ...args] })
}
