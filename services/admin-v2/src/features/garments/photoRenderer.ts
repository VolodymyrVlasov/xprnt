/**
 * Draws a photo of a shirt fitted to its measurements in the colour of the item. One hidden WebGL canvas serves the
 * whole page: a browser keeps only a few contexts, and a journal shows many shirts.
 */
import { photoBox, type FittedPhoto, photoMesh, photoWarp } from './model/photo'
import type { ShirtShape } from './types'

/** what the luminance of plain white fabric is brought to; the shader is tuned for it */
const WHITE = 0.955
// powers of two: smaller copies of the picture for thumbnails are made only for them
const TEXTURE = { w: 2048, h: 1024 }

const VERTEX = `attribute vec2 place, picture;
uniform vec4 box;
varying vec2 at;
void main() {
  at = picture;
  gl_Position = vec4((place.x - box.x) / box.z * 2. - 1., 1. - (place.y - box.y) / box.w * 2., 0., 1.);
}`
const FRAGMENT = `precision highp float;
varying vec2 at;
uniform sampler2D photo;
uniform vec3 color;
uniform vec4 label;
uniform float white, shade;
const vec3 LUMA = vec3(.299, .587, .114);
void main() {
  vec4 s = texture2D(photo, at, -.5);
  s.rgb /= max(s.a, .004);
  float g = min(1., dot(s.rgb, LUMA) * white);
  float light = dot(color, LUMA);
  // only the shadows of the fabric, to lie over a print
  if (shade > .5) {
    gl_FragColor = vec4(0., 0., 0., clamp((${WHITE} - g) * 2.6, 0., .8) * s.a);
    return;
  }
  // seams and folds: shadows on a light fabric, a little light on a dark one
  float d = (g - ${WHITE}) * mix(1.25, 2.2, 1. - light);
  vec3 f = color * clamp(1. + d * mix(1., 1.7, 1. - light), 0., 1.25) + max(0., 1. - light) * d * .16;
  // the inside seen through the neck stays dark on dark fabric
  float hole = smoothstep(.93, .86, g);
  f = mix(f, color * clamp(g * .92 - .02, 0., 1.), hole * (1. - smoothstep(.5, 1., light)));
  if (light > .93) f = color * clamp(1. + (g - ${WHITE}) * 1.25, 0., 1.);
  vec2 l = step(label.xy, at) * step(at, label.xy + label.zw);
  f = mix(f, s.rgb, l.x * l.y * smoothstep(.80, .70, g));
  gl_FragColor = vec4(clamp(f, 0., 1.) * s.a, s.a);
}`

interface Source {
  texture: WebGLTexture
  /** luminance is multiplied by it */
  white: number
}
interface Renderer {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  uniform: (name: string) => WebGLUniformLocation | null
  buffers: { place: WebGLBuffer; picture: WebGLBuffer; index: WebGLBuffer }
  sources: Map<string, Promise<Source>>
}

let shared: Renderer | null | undefined

function start(): Renderer | null {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: true })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, code)
    gl.compileShader(s)
    gl.attachShader(program, s)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  const attribute = (name: string) => {
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    const at = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
    return buffer
  }
  const buffers = { place: attribute('place'), picture: attribute('picture'), index: gl.createBuffer() }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.index)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  // the next picture starts a new one
  canvas.addEventListener('webglcontextlost', () => (shared = undefined))
  return { canvas, gl, uniform: (name) => gl.getUniformLocation(program, name), buffers, sources: new Map() }
}

/** the usual luminance of the fabric: a darker photo of a white shirt is not grey */
function whiteOf(ctx: CanvasRenderingContext2D): number {
  const { data } = ctx.getImageData(0, 0, TEXTURE.w, TEXTURE.h)
  const count = new Uint32Array(256)
  let all = 0
  for (let i = 0; i < data.length; i += 4 * 37)
    if (data[i + 3] > 250) {
      count[Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])]++
      all++
    }
  let seen = 0
  const middle = count.findIndex((n) => (seen += n) >= all / 2)
  return middle > 25 ? (WHITE * 255) / middle : 1
}

async function load(r: Renderer, url: string): Promise<Source> {
  const img = new Image()
  img.src = url
  await img.decode()
  const copy = document.createElement('canvas')
  copy.width = TEXTURE.w
  copy.height = TEXTURE.h
  const ctx = copy.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, TEXTURE.w, TEXTURE.h)
  const { gl } = r
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, copy)
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  gl.generateMipmap(gl.TEXTURE_2D)
  return { texture, white: whiteOf(ctx) }
}

export interface PhotoPicture {
  href: string
  /** mm */
  box: { x: number; y: number; w: number; h: number }
}
export interface PhotoLook {
  photo: FittedPhoto
  /** null — the photo as it is */
  shape: ShirtShape | null
  hex: string
  /** width of the picture, pixels */
  px: number
  /** only the shadows of the fabric */
  shade?: boolean
}

const KEEP = 60
const ready = new Map<string, PhotoPicture>()
export const lookKey = ({ photo, shape, hex, px, shade }: PhotoLook) => JSON.stringify([photo.url.length, photo.url.slice(-80), photo.marks, photo.mmPerPx, shape && [shape.width, shape.length, shape.neckWidth, shape.sleeveLength, shape.sleeveWidth], shade ? '' : hex, px, shade ?? false])
export const readyPicture = (key: string) => ready.get(key)

/** rejects when the photo cannot be shown: the drawing takes its place */
export async function drawPhoto(look: PhotoLook): Promise<PhotoPicture> {
  const key = lookKey(look)
  const known = ready.get(key)
  if (known) return known
  if (shared === undefined) shared = start()
  const r = shared
  if (!r) throw new Error('WebGL is not available')
  const { photo, shape, hex, px, shade } = look
  let source = r.sources.get(photo.url)
  if (!source) {
    source = load(r, photo.url)
    r.sources.set(photo.url, source)
    source.catch(() => r.sources.delete(photo.url))
  }
  const { texture, white } = await source
  // nothing waits below: the canvas belongs to this picture until it is copied
  const warp = photoWarp(photo, shape)
  const box = photoBox(warp)
  const { gl, canvas, uniform, buffers } = r
  const mesh = photoMesh(photo, warp)
  canvas.width = px
  canvas.height = Math.max(1, Math.round((px * box.h) / box.w))
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.place)
  gl.bufferData(gl.ARRAY_BUFFER, mesh.position, gl.DYNAMIC_DRAW)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.picture)
  gl.bufferData(gl.ARRAY_BUFFER, mesh.uv, gl.DYNAMIC_DRAW)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.DYNAMIC_DRAW)
  const n = parseInt(hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1), 16)
  gl.uniform4f(uniform('box'), box.x, box.y, box.w, box.h)
  gl.uniform3f(uniform('color'), (n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
  const [lx, ly, lw, lh] = photo.label ?? [0, 0, -1, -1]
  gl.uniform4f(uniform('label'), lx / photo.pxW, ly / photo.pxH, lw / photo.pxW, lh / photo.pxH)
  gl.uniform1f(uniform('white'), white)
  gl.uniform1f(uniform('shade'), shade ? 1 : 0)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawElements(gl.TRIANGLES, mesh.index.length, gl.UNSIGNED_SHORT, 0)
  const picture = { href: canvas.toDataURL('image/webp', 0.92), box }
  if (ready.size >= KEEP) ready.delete(ready.keys().next().value!)
  ready.set(key, picture)
  return picture
}
