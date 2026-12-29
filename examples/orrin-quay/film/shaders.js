export const VERTEX = `#version 300 es
in vec2 at; out vec2 uv;
void main() { uv = vec2(at.x, -at.y) * .5 + .5; gl_Position = vec4(at, 0., 1.); }`

const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= .5; } return v; }
`

/** Drawn once: the sheet itself. r: paper tooth, g: how thick the brush left the coat, b: soft blotches, a: cloud shape. */
export const SHEET = `#version 300 es
precision highp float;
in vec2 uv; out vec4 colour;
${NOISE}
void main() {
  float tooth = .55 * noise(uv * 620.) + .3 * noise(uv * 330. + 9.) + .15 * fbm(uv * 90.);
  // Brush strokes: long, slightly turned, two passes across each other.
  mat2 turn = mat2(.995, .1, -.1, .995);
  vec2 a = turn * uv, b = transpose(turn) * uv.yx;
  float strokes = .75 * fbm(vec2(a.x * 1.4, a.y * 46.)) + .25 * fbm(uv * 14.);
  float bands = noise(vec2(a.x * .8, a.y * 7.3));
  colour = vec4(tooth, .7 * strokes + .3 * bands, fbm(uv * 5. + 3.), fbm(uv * 1.7 + 11.));
}`

/** One frame. All moments come in as numbers from film.js, so the timing lives in one place. */
export const FRAME = `#version 300 es
precision highp float;
in vec2 uv; out vec4 colour;
uniform sampler2D weed, sheet;
uniform float time, dose, height, lifted, front, calm;
uniform vec2 sun;
${NOISE}

const vec3 PAPER = vec3(.925, .942, .925);

vec3 unwashed(float e) { // the coat on its way through the sun: lime, sea green, slate, bronze
  vec3 c = mix(vec3(.800, .815, .400), vec3(.470, .610, .440), smoothstep(0., .34, e));
  c = mix(c, vec3(.250, .350, .345), smoothstep(.28, .68, e));
  return mix(c, vec3(.355, .325, .285), smoothstep(.66, 1., e));
}
vec3 washed(float e) { // the same coat after water
  vec3 c = mix(PAPER, vec3(.560, .720, .810), smoothstep(.0, .30, e));
  c = mix(c, vec3(.120, .360, .580), smoothstep(.22, .62, e));
  return mix(c, vec3(.022, .150, .335), smoothstep(.55, 1., e));
}
float ripple(vec2 p, float t) {
  return noise(p * 7. + vec2(t * 1.1, -t * .7)) + .5 * noise(p * 15. + vec2(-t * 1.4, t)) ;
}

// Bright lines under moving water: the borders between drifting cells, bent so that no border is straight.
float net(vec2 p, float t) {
  p += .35 * vec2(noise(p * 1.7 + t * .5), noise(p * 1.7 + 8. - t * .4));
  vec2 i = floor(p), f = fract(p);
  float near = 9., second = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 cell = vec2(x, y);
    float h = hash(i + cell);
    vec2 d = cell + .5 + .42 * vec2(sin(t * 1.3 + h * 6.283), cos(t * 1.1 + h * 17.)) - f;
    float r = dot(d, d);
    if (r < near) { second = near; near = r; } else if (r < second) second = r;
  }
  float gap = sqrt(second) - sqrt(near);
  return exp(-gap * 17.) + .22 * exp(-gap * 5.);
}

void main() {
  vec2 p = uv;
  vec4 still = texture(sheet, uv);

  // Water: how long ago it came past here, in seconds. Below zero it has not come yet.
  float along = dot(uv, normalize(vec2(.8, -.6))) + .13 * (fbm(uv * 3.2 + 2.) - .5) + .035 * (noise(uv * 11. + time * .8) - .5);
  float since = (front - along) * 1.35;
  float wet = smoothstep(0., .012, since);
  float moving = wet * calm;
  vec2 e = vec2(.004, 0.);
  vec2 slope = vec2(ripple(uv + e.xy, time) - ripple(uv - e.xy, time), ripple(uv + e.yx, time) - ripple(uv - e.yx, time));
  p += slope * .022 * moving * (1. + 2. * exp(-since * 6.));

  vec4 s = texture(sheet, p);
  float tooth = s.r - .5, coat = s.g;

  // The print: light got to the paper wherever the weed let it.
  vec3 w = texture(weed, p).rgb;
  float cover = clamp(w.r * .55 + w.g * .62, 0., 1.);
  float through = 1. - cover * .97;
  float exposed = dose * through * (.90 + .20 * coat) * (.94 + .12 * s.b);
  exposed = clamp(exposed + tooth * .10 * dose * through, 0., 1.);

  float turned = smoothstep(.02, .85, since + .10 * tooth);
  vec3 dry = unwashed(exposed) * (.86 + .28 * coat);
  vec3 c = mix(dry, washed(exposed), turned);
  c *= 1. + tooth * mix(.085, .06, turned);
  c *= mix(1., .80 + .42 * coat, turned * exposed); // the brush still shows in the blue

  // Coat that did not harden runs off yellow for a moment, ahead of the clean water.
  float run = wet * exp(-since * 5.) * calm;
  c = mix(c, c * vec3(.90, .93, .62) + vec3(.03, .04, .0), run * .8);

  // Light on the water: thin bright lines where ripples focus it, and the lip of the first wave.
  float lines = net(uv * 8.5 + slope * 1.5, time * 1.5) * (.35 + .9 * noise(uv * 3.1 - time * .6));
  lines = clamp(lines + .45 * net(uv * 17. + 3.7, -time * 1.8) * noise(uv * 4. + time), 0., 1.);
  c += vec3(.55, .68, .70) * lines * moving * .38;
  c *= 1. - .10 * moving * (1. - lines);
  float lip = smoothstep(-.016, 0., since) * (1. - smoothstep(0., .020, since));
  float under = smoothstep(-.05, -.004, since) * (1. - wet);
  c *= 1. - .30 * under * calm;
  c += vec3(.75, .82, .74) * lip * .55 * calm * (.55 + .7 * noise(uv * 46. + time));

  // The weed itself, lying on the sheet or on its way up. Its shadow turns with the sun.
  if (lifted < 1.) {
    vec2 centre = vec2(.5, .52);
    float zoom = 1. + height * .22;
    vec2 q = (uv - centre) / zoom + centre + vec2(-.05, .20) * height * height;
    vec3 body = texture(weed, q).rgb;
    float sharp = mix(body.r, body.g, clamp(height * 2.2, 0., 1.));
    float here = 1. - lifted;
    vec2 far = sun * (.0045 + .10 * height);
    vec3 sh = texture(weed, q - far).rgb;
    float shadow = mix(sh.g, sh.b, clamp(height * 3. + .15, 0., 1.)) * here;
    c *= 1. - vec3(.50, .47, .36) * shadow * (1. - .55 * clamp(height, 0., 1.));
    // Wet red weed: light passes through the thin parts, the thick stems are nearly black.
    float edge = texture(weed, q + sun * .0011).r - texture(weed, q - sun * .0011).r;
    vec3 thin = vec3(.62, .16, .17), thick = vec3(.19, .035, .06);
    vec3 flesh = mix(thin, thick, smoothstep(.35, 1., sharp)) + vec3(.55, .34, .28) * max(0., edge) * .7;
    c = mix(c, flesh, smoothstep(.06, .62, sharp) * .93 * here);
  }

  // Clouds and the hour: broad soft light that drifts while the sun works.
  float cloud = fbm(uv * 1.5 + vec2(time * .55, time * .16));
  float day = (1. - smoothstep(.0, .3, since)) * (1. - smoothstep(.0, 1., lifted) * .5);
  c *= 1. + day * (.62 * (cloud - .47) + .10 * dot(uv - .5, -sun));
  c *= 1. - .16 * dot(uv - .5, uv - .5);
  colour = vec4(pow(clamp(c, 0., 1.), vec3(1.)), 1.);
}`
