// Asks the browser what it can really play: canPlayType first, then Media Capabilities for this size, rate and bitrate.
import { orderSources } from './rules.js'

const ASK_MS = 400 // some browsers answer slowly while the page loads. Then canPlayType has to do

const isH264 = (source) => /avc/.test(source.codec)

async function able(win, video, source, shape, askMs) {
  const contentType = `${source.type || 'video/mp4'}; codecs="${source.codec}"`
  if (!video.canPlayType(contentType)) return { supported: false }
  const unsure = { supported: true, smooth: isH264(source) } // no answer: prefer the format every phone has a chip for
  const { mediaCapabilities } = win.navigator
  if (!mediaCapabilities?.decodingInfo) return unsure
  const { width, height } = shape
  const { bitrate, fps: framerate } = source
  const asked = mediaCapabilities
    .decodingInfo({ type: 'file', video: { contentType, width, height, bitrate, framerate } })
    .then(({ supported, smooth }) => ({ supported, smooth }))
    .catch(() => unsure)
  return Promise.race([asked, new Promise((ok) => win.setTimeout(ok, askMs, unsure))])
}

/** The sources of one shape that this browser can play, best first. */
export async function playable(win, video, shape, askMs = ASK_MS) {
  return orderSources(shape.sources, await Promise.all(shape.sources.map((source) => able(win, video, source, shape, askMs))))
}
