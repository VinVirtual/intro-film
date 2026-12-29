// The opening film of Orrin Quay: a sunprint being made, in 6.4 seconds. Every frame is a function of time.
import { drawWeed } from './weed.js'
import { FRAME, SHEET, VERTEX } from './shaders.js'

export const SIZE = 1920
export const SECONDS = 6.4

const clamp = (v) => Math.min(1, Math.max(0, v))
const between = (t, a, b) => clamp((t - a) / (b - a))
const soft = (x) => x * x * (3 - 2 * x)
const out = (x) => 1 - (1 - x) ** 3
const into = (x) => x ** 2.2

/** The script, as numbers. */
export function moments(t) {
  const land = out(between(t, 0, 0.9))
  const lift = between(t, 3.05, 3.75)
  const angle = -0.9 + 2.5 * soft(between(t, 0.5, 3.1)) // the sun crosses the table
  return {
    time: t,
    height: 0.34 * (1 - land) + 1.5 * into(lift),
    lifted: soft(between(lift, 0.35, 1)),
    dose: 0.03 + 0.97 * soft(between(t, 0.75, 3.1)),
    sun: [Math.sin(angle), 0.75],
    front: -0.75 + 2.5 * soft(between(t, 3.4, 5.5)),
    calm: 1 - soft(between(t, 4.75, 5.95)),
  }
}

function program(gl, fragment) {
  const p = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
    gl.attachShader(p, shader)
  }
  gl.linkProgram(p)
  return p
}

function texture(gl, unit, source) {
  gl.activeTexture(gl.TEXTURE0 + unit)
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  for (const [name, value] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) {
    gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${name}`], gl[value])
  }
  return tex
}

/** Red: the weed. Green: a little soft, as light creeps under it. Blue: very soft, for its shadow from higher up. */
function weedPicture() {
  const layer = (blur) => {
    const canvas = new OffscreenCanvas(SIZE, SIZE)
    const ctx = canvas.getContext('2d')
    ctx.fillRect(0, 0, SIZE, SIZE)
    if (blur) ctx.filter = `blur(${blur}px)`
    ctx.drawImage(sharp, 0, 0)
    return ctx.getImageData(0, 0, SIZE, SIZE).data
  }
  const sharp = new OffscreenCanvas(SIZE, SIZE)
  drawWeed(sharp.getContext('2d'), SIZE)
  const [r, g, b] = [0, 2.4, 15].map(layer)
  const mixed = new ImageData(SIZE, SIZE)
  for (let i = 0; i < r.length; i += 4) mixed.data.set([r[i], g[i], b[i], 255], i)
  return mixed
}

const canvas = document.getElementById('film')
canvas.width = canvas.height = SIZE
const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false })
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
gl.enableVertexAttribArray(0)
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
gl.viewport(0, 0, SIZE, SIZE)

texture(gl, 0, weedPicture())
const sheet = texture(gl, 1, null)
gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet, 0)
gl.useProgram(program(gl, SHEET))
gl.drawArrays(gl.TRIANGLES, 0, 3)
gl.bindFramebuffer(gl.FRAMEBUFFER, null)

const main = program(gl, FRAME)
gl.useProgram(main)
const at = (name) => gl.getUniformLocation(main, name)
gl.uniform1i(at('weed'), 0)
gl.uniform1i(at('sheet'), 1)

export function draw(t) {
  for (const [name, value] of Object.entries(moments(t))) {
    if (Array.isArray(value)) gl.uniform2fv(at(name), value)
    else gl.uniform1f(at(name), value)
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  gl.finish()
}

Object.assign(window, {
  SECONDS,
  /** One frame as a JPEG or PNG data address. */
  frame(t, type = 'image/png') {
    draw(t)
    return canvas.toDataURL(type, 0.95)
  },
})
draw(0)
document.title = 'ready'
