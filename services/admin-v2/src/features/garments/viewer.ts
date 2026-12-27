/** WebGL view of shirtMesh() without a library: one program, four pictures of the print. */
import { type ShirtMesh, shirtMesh } from './model/mesh'
import type { ShirtShape } from './types'

export type ArtKey = 'front' | 'back' | 'sleeveLeft' | 'sleeveRight'
/** transparent squares; body — ART_BODY_MM wide, y from the shoulder point; sleeve — ART_SLEEVE_MM, the hem at sleeveLength. The axis is in the middle */
export type ShirtArtwork = Partial<Record<ArtKey, HTMLCanvasElement>>
export const ART_BODY_MM = 900
export const ART_SLEEVE_MM = 400

const ART_KEYS: ArtKey[] = ['front', 'back', 'sleeveLeft', 'sleeveRight']
const SAMPLERS = ['artFront', 'artBack', 'artLeft', 'artRight']
const MAX_PITCH = 0.9
const MIN_PITCH = -0.6
export const REST_PITCH = 0.06

const VERTEX = `
attribute vec3 position, normal;
attribute vec2 uv;
attribute float part;
uniform mat4 view;
varying vec3 vNormal, vPos;
varying vec2 vUv;
varying float vPart;
void main() {
  vNormal = normal; vPos = position; vUv = uv; vPart = part;
  gl_Position = view * vec4(position, 1.);
}`

const FRAGMENT = `#extension GL_OES_standard_derivatives : enable
precision highp float;
varying vec3 vNormal, vPos;
varying vec2 vUv;
varying float vPart;
uniform mat3 turn;
uniform vec3 color;
uniform sampler2D artFront, artBack, artLeft, artRight;
uniform vec4 size;   // width, length, y of the armpit, length of the sleeve
uniform vec4 hasArt;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// height of the folds, mm
float fold(vec2 t, float k) {
  if (k > 3.5) return 0.;
  if (k > 1.5) return 5. * noise(vec2(t.x * .012 + 3., t.y * .034)) + 2. * noise(t * .05);
  float s = k * 7.3;
  vec2 d = vec2(size.x * .5 - abs(t.x), t.y - size.z);
  float r = length(d), a = atan(d.y, d.x + 20.);
  float pull = 8. * (noise(vec2(a * 3.4 + s + (t.x > 0. ? 4. : 0.), r * .004)) - .5) * smoothstep(260., 40., r) * smoothstep(4., 40., r);
  float low = 9. * (noise(vec2(t.x * .0125 + s, t.y * .0035 + s)) - .5) * smoothstep(size.z, size.y, t.y);
  return pull + low + 2.5 * noise(t * vec2(.022, .012) + s);
}
float stitch(float y, float at, float x) { return smoothstep(1.6, .3, abs(y - at)) * step(.42, fract(x / 6.)); }
void main() {
  vec3 n = normalize(vNormal);
  bool outside = gl_FrontFacing;
  vec3 dx = dFdx(vPos), dy = dFdy(vPos);
  float height = fold(vUv, vPart);
  vec3 gx = cross(dy, n), gy = cross(n, dx);
  float det = dot(dx, gx);
  n = normalize(abs(det) * n - 1.35 * sign(det) * (dFdx(height) * gx + dFdy(height) * gy));

  // the knit fades out before it starts to flicker
  float px = length(fwidth(vUv));
  vec2 q = vUv / vec2(2.6, 3.4);
  float knit = vPart > 3.5 ? .5 + .5 * sin(vUv.x * 2.) : .5 + .5 * sin(6.283 * (q.y + abs(fract(q.x) - .5)));
  knit = mix(knit, .5, clamp(px * .8, 0., 1.));
  float grain = mix(noise(vUv * .9) * .6 + noise(vUv * 2.3) * .4, .5, clamp(px * .45, 0., 1.));

  vec3 v = normalize(turn * n);
  if (!outside) v = -v;
  float key = max(0., dot(v, normalize(vec3(-.45, .62, .75))));
  float fill = max(0., dot(v, normalize(vec3(.75, .1, .6))));
  float rim = pow(1. - max(0., v.z), 3.);
  float light = pow(.24 + .52 * key + .2 * fill + .12 * (.5 + .5 * v.y), 1.08);

  vec4 art = vec4(0);
  if (vPart < .5) { if (hasArt.x > .5) art = texture2D(artFront, vec2(vUv.x / ${ART_BODY_MM}. + .5, vUv.y / ${ART_BODY_MM}.)); }
  else if (vPart < 1.5) { if (hasArt.y > .5) art = texture2D(artBack, vec2(-vUv.x / ${ART_BODY_MM}. + .5, vUv.y / ${ART_BODY_MM}.)); }
  else if (vPart < 2.5) { if (hasArt.z > .5) art = texture2D(artLeft, vec2(-vUv.x / ${ART_SLEEVE_MM}. + .5, vUv.y / ${ART_SLEEVE_MM}.)); }
  else if (vPart < 3.5) { if (hasArt.w > .5) art = texture2D(artRight, vec2(vUv.x / ${ART_SLEEVE_MM}. + .5, vUv.y / ${ART_SLEEVE_MM}.)); }

  float dark = 1. - dot(color, vec3(.3, .59, .11));
  float fabric = 1. + (knit - .5) * .09 + (grain - .5) * .1;
  vec3 c = color;
  if (outside) c = mix(c * fabric, art.rgb / max(art.a, .001) * mix(1., fabric, .35), art.a);
  else { c *= .62; light = .5 + .3 * light; }

  float seam = 0.;
  if (vPart < 1.5) {
    seam = max(stitch(vUv.y, size.y - 20., vUv.x), stitch(vUv.y, size.y - 24., vUv.x));
    light *= mix(.72, 1., smoothstep(0., 70., length(vec2(size.x * .5 - abs(vUv.x), vUv.y - size.z))));
  } else if (vPart < 3.5) seam = stitch(vUv.y, size.w - 20., vUv.x);
  else light *= mix(.8, 1., smoothstep(0., 5., vUv.y)) * .97;
  c *= 1. - .16 * seam;
  gl_FragColor = vec4(c * light * 1.12 + (rim * .07 + pow(key, 6.) * .035) * mix(.5, 1.6, dark) * (1. - art.a * .5), 1.);
}`

const OPTIONS: WebGLContextAttributes = { antialias: true, alpha: true, premultipliedAlpha: false }

let supported: boolean | null = null
/** without WebGL the «3D» button is not shown */
export function has3d(): boolean {
  if (supported === null) {
    const gl = document.createElement('canvas').getContext('webgl')
    supported = Boolean(gl?.getExtension('OES_standard_derivatives'))
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return supported
}

export interface ShirtViewer {
  /** radians and a factor */
  yaw: number
  pitch: number
  zoom: number
  draw(): void
  turn(dYaw: number, dPitch: number): void
  setShape(shape: ShirtShape): void
  setColor(hex: string): void
  setArt(art: ShirtArtwork): void
  destroy(): void
}

export function createViewer(canvas: HTMLCanvasElement): ShirtViewer | null {
  const gl = canvas.getContext('webgl', OPTIONS)
  if (!gl?.getExtension('OES_standard_derivatives')) return null

  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  gl.clearColor(0, 0, 0, 0)

  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const [uView, uTurn, uColor, uSize, uHasArt] = ['view', 'turn', 'color', 'size', 'hasArt'].map(uniform)
  const buffers = new Map<string, WebGLBuffer>()
  const buffer = (name: string) => {
    let b = buffers.get(name)
    if (!b) buffers.set(name, (b = gl.createBuffer()))
    return b
  }
  const attribute = (name: string, data: Float32Array, size: number) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer(name))
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    const at = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0)
  }
  const textures = SAMPLERS.map((name, i) => {
    gl.uniform1i(uniform(name), i)
    return gl.createTexture()
  })
  let mesh: ShirtMesh | null = null
  let radius = 0

  const viewer: ShirtViewer = {
    yaw: 0,
    pitch: REST_PITCH,
    zoom: 1,
    draw() {
      if (!mesh || gl.isContextLost()) return
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(1, Math.round(canvas.clientWidth * ratio))
      const h = Math.max(1, Math.round(canvas.clientHeight * ratio))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      gl.viewport(0, 0, w, h)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const [cy, sy, cp, sp] = [Math.cos(viewer.yaw), Math.sin(viewer.yaw), Math.cos(viewer.pitch), Math.sin(viewer.pitch)]
      // by columns
      const r = [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]
      gl.uniformMatrix3fv(uTurn, false, r)
      // perspective · move back · turn · centre of the shirt in the zero
      const away = 2600
      const [near, far] = [800, 5000]
      const { length } = mesh.points
      // the whole shirt stays in the view from every side
      const reach = Math.max(820, length * 1.19, (radius * 2.12 * h) / w)
      const f = (2 * away * viewer.zoom) / reach
      const fx = (f * h) / w
      const depth = (far + near) / (near - far)
      const mid = length / 2
      const view = new Float32Array(16)
      for (let c = 0; c < 3; c++) {
        view[c * 4] = fx * r[c * 3]
        view[c * 4 + 1] = f * r[c * 3 + 1]
        view[c * 4 + 2] = depth * r[c * 3 + 2]
        view[c * 4 + 3] = -r[c * 3 + 2]
      }
      const z = r[5] * mid - away
      view[12] = fx * r[3] * mid
      view[13] = f * r[4] * mid
      view[14] = depth * z + (2 * far * near) / (near - far)
      view[15] = -z
      gl.uniformMatrix4fv(uView, false, view)
      gl.drawElements(gl.TRIANGLES, mesh.index.length, gl.UNSIGNED_SHORT, 0)
    },
    turn(dYaw, dPitch) {
      viewer.yaw += dYaw
      viewer.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, viewer.pitch + dPitch))
      viewer.draw()
    },
    setShape(shape) {
      mesh = shirtMesh(shape)
      radius = 0
      for (let i = 0; i < mesh.position.length; i += 3) radius = Math.max(radius, Math.hypot(mesh.position[i], mesh.position[i + 2]))
      attribute('position', mesh.position, 3)
      attribute('normal', mesh.normal, 3)
      attribute('uv', mesh.uv, 2)
      attribute('part', mesh.part, 1)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer('index'))
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW)
      gl.uniform4f(uSize, shape.width, shape.length, mesh.points.armY, shape.sleeveLength)
    },
    setColor(hex) {
      const n = parseInt(hex.slice(1), 16)
      gl.uniform3f(uColor, (n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
    },
    setArt(art) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      ART_KEYS.forEach((key, i) => {
        gl.activeTexture(gl.TEXTURE0 + i)
        gl.bindTexture(gl.TEXTURE_2D, textures[i])
        const picture = art[key]
        if (picture) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture)
          gl.generateMipmap(gl.TEXTURE_2D)
        } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, picture ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      })
      gl.uniform4f(uHasArt, ...(ART_KEYS.map((k) => (art[k] ? 1 : 0)) as [number, number, number, number]))
    },
    destroy() {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
  viewer.setArt({})
  return viewer
}
