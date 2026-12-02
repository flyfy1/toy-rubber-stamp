// Baked art: the walnut desk, the thermos mug, the ink-pad tin, and the stamp in three-quarter view with its
// shadow. Everything here is drawn once per resize (or once per word for the stamp's label); the frame only
// composites these sprites.
import type { Layout } from './layout'
import { INK, type Verdict } from './ink'
import { canvas, clamp01, fbm, lerp, rng, rr, vnoise } from './util'

// ---------- desk ----------

export function bakeDesk(L: Layout): HTMLCanvasElement {
  const { w, h, dpr, U } = L
  // grain per CSS pixel (smooth upscaling hides nothing that matters at this scale), then light and pores at device px
  const gw = Math.ceil(w)
  const gh = Math.ceil(h)
  const g = canvas(gw, gh)
  const gc = g.getContext('2d')!
  const img = gc.createImageData(gw, gh)
  const d = img.data
  const base = [0x4a, 0x2f, 0x1e]
  const dark = [0x33, 0x1f, 0x13]
  const lite = [0x63, 0x41, 0x2a]
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      // grain runs along x: a slow warp, then bands in y
      const warp = 0.3 * U * Math.sin(x / (45 * U) * Math.PI * 2 + y * 0.002) + 6 * U * (fbm(x / (60 * U), y / (14 * U), 3, 3) - 0.5)
      const gy = (y + warp) / U
      const band = 0.5 + 0.5 * Math.sin(gy * 2.2 + 3 * vnoise(gy * 0.4, x / (30 * U), 9))
      const band2 = vnoise(gy * 1.7, x / (55 * U), 17)
      const fibre = vnoise(x / (9 * U), (y + warp) / 1.1, 29)
      let t = 0.5 + 0.38 * (band - 0.5) + 0.3 * (band2 - 0.5) + 0.22 * (fibre - 0.5)
      t = clamp01(t)
      const c0 = t < 0.5 ? dark : lite
      const k = t < 0.5 ? 1 - t * 2 : (t - 0.5) * 2
      const i = (y * gw + x) * 4
      for (let ch = 0; ch < 3; ch++) d[i + ch] = lerp(base[ch], c0[ch], k * 0.85)
      d[i + 3] = 255
    }
  }
  gc.putImageData(img, 0, 0)
  const cv = canvas(w * dpr, h * dpr)
  const c = cv.getContext('2d')!
  c.imageSmoothingQuality = 'high'
  c.drawImage(g, 0, 0, cv.width, cv.height)
  c.scale(dpr, dpr)
  // fine grain lines: long, thin and crisp, following the same slow warp as the bands
  const RL = rng(31337)
  const nl = Math.round(h / (0.32 * U))
  for (let i = 0; i < nl; i++) {
    const y0 = (i + RL()) * (h / nl)
    const dark = RL() < 0.7
    c.strokeStyle = dark ? `rgba(30,16,8,${rr(RL, 0.1, 0.26)})` : `rgba(140,96,60,${rr(RL, 0.06, 0.14)})`
    c.lineWidth = rr(RL, 0.4, 1.1)
    c.beginPath()
    const xs = rr(RL, -0.2, 0.5) * w
    const xe = xs + rr(RL, 0.5, 1.4) * w
    for (let x = xs; x <= xe; x += 6) {
      const warp = 0.3 * U * Math.sin((x / (45 * U)) * Math.PI * 2 + y0 * 0.002) + 6 * U * (fbm(x / (60 * U), y0 / (14 * U), 3, 3) - 0.5)
      const y = y0 - warp + 0.6 * Math.sin(x / 37 + i)
      if (x === xs) c.moveTo(x, y)
      else c.lineTo(x, y)
    }
    c.stroke()
  }
  // pores: short dark dashes along the grain
  const R = rng(4242)
  const pores = Math.round((1200 * w * h) / 1e6)
  c.fillStyle = '#2C1A10'
  for (let i = 0; i < pores; i++) {
    c.globalAlpha = rr(R, 0.12, 0.28)
    c.fillRect(R() * w, R() * h, rr(R, 3, 9), rr(R, 0.6, 1.1))
  }
  c.globalAlpha = 1
  // a warm light pool, upper left
  const lp = c.createRadialGradient(0.3 * w, 0.22 * h, 0, 0.3 * w, 0.22 * h, 0.7 * h)
  lp.addColorStop(0, 'rgba(255,226,170,0.13)')
  lp.addColorStop(0.5, 'rgba(255,226,170,0.05)')
  lp.addColorStop(1, 'rgba(255,226,170,0)')
  c.fillStyle = lp
  c.fillRect(0, 0, w, h)
  // varnish: a faint broad sheen across the pool
  const sh = c.createLinearGradient(0, 0.05 * h, 0.5 * w, 0.45 * h)
  sh.addColorStop(0, 'rgba(255,240,210,0)')
  sh.addColorStop(0.5, 'rgba(255,240,210,0.035)')
  sh.addColorStop(1, 'rgba(255,240,210,0)')
  c.fillStyle = sh
  c.fillRect(0, 0, w, h)
  // vignette to #2A1A10
  const vg = c.createRadialGradient(0.45 * w, 0.42 * h, 0.25 * Math.max(w, h), 0.5 * w, 0.5 * h, 0.78 * Math.max(w, h))
  vg.addColorStop(0, 'rgba(42,26,16,0)')
  vg.addColorStop(1, 'rgba(42,26,16,0.88)')
  c.fillStyle = vg
  c.fillRect(0, 0, w, h)
  return cv
}

// ---------- shared: a blurred silhouette as a sprite ----------

/** Draws `shape` (in sprite px, origin at the centre) blurred by `blur` px into a sprite. Uses shadowBlur, which every browser has. */
function blurSprite(size: number, blur: number, color: string, shape: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const pad = Math.ceil(blur * 2 + 2)
  const n = Math.ceil(size + pad * 2)
  const cv = canvas(n, n)
  const c = cv.getContext('2d')!
  const off = n * 4
  c.shadowColor = color
  c.shadowBlur = blur
  c.shadowOffsetX = off
  c.translate(n / 2 - off, n / 2)
  c.fillStyle = '#000'
  shape(c)
  return cv
}

// ---------- mug: a brushed-steel thermos mug from above, tea with three goji berries ----------

export interface Mug {
  body: HTMLCanvasElement
  shadow: HTMLCanvasElement
  /** tea radius in CSS px */
  tea: number
}

export function bakeMug(L: Layout): Mug {
  const { dpr, U } = L
  const r = L.mug.r
  const s = dpr
  const n = Math.ceil((r * 2 + 4) * s)
  const cv = canvas(n, n)
  const c = cv.getContext('2d')!
  c.translate(n / 2, n / 2)
  c.scale(s, s)
  // outer wall seen from above: a conic sweep, bright where the light comes from (upper left)
  const cg = c.createConicGradient(-Math.PI * 0.75, 0, 0)
  cg.addColorStop(0, '#E4E8EE')
  cg.addColorStop(0.18, '#B9BEC6')
  cg.addColorStop(0.4, '#8E949C')
  cg.addColorStop(0.55, '#6F757D')
  cg.addColorStop(0.72, '#A6ACB4')
  cg.addColorStop(0.9, '#CDD2D8')
  cg.addColorStop(1, '#E4E8EE')
  c.fillStyle = cg
  c.beginPath()
  c.arc(0, 0, r, 0, Math.PI * 2)
  c.fill()
  // brushing: fine concentric rings
  const R = rng(77)
  for (let k = 0; k < 26; k++) {
    const rr2 = r * rr(R, 0.8, 0.995)
    c.strokeStyle = R() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(40,44,50,0.1)'
    c.lineWidth = rr(R, 0.3, 0.7)
    c.beginPath()
    c.arc(0, 0, rr2, 0, Math.PI * 2)
    c.stroke()
  }
  // the lip: a bright rolled edge
  c.strokeStyle = 'rgba(255,255,255,0.5)'
  c.lineWidth = 0.8
  c.beginPath()
  c.arc(0, 0, r * 0.84, Math.PI * 0.9, Math.PI * 1.75)
  c.stroke()
  // inner wall: the near (upper-left) wall in shade, the far wall lit
  const iw = c.createLinearGradient(-r * 0.8, -r * 0.8, r * 0.8, r * 0.8)
  iw.addColorStop(0, '#3E4349')
  iw.addColorStop(0.55, '#6C727A')
  iw.addColorStop(1, '#AEB4BB')
  c.fillStyle = iw
  c.beginPath()
  c.arc(0, 0, r * 0.83, 0, Math.PI * 2)
  c.fill()
  // tea, sitting a little toward the lit side (its surface is lower than the rim)
  const tr = r * 0.72
  const tx = r * 0.03
  const ty = r * 0.04
  const tg = c.createRadialGradient(tx - tr * 0.3, ty - tr * 0.3, tr * 0.1, tx, ty, tr)
  tg.addColorStop(0, '#8F4A18')
  tg.addColorStop(0.6, '#7A3B12')
  tg.addColorStop(1, '#4A2008')
  c.fillStyle = tg
  c.beginPath()
  c.arc(tx, ty, tr, 0, Math.PI * 2)
  c.fill()
  // meniscus: a thin dark line where the tea meets the wall
  c.strokeStyle = 'rgba(30,12,2,0.55)'
  c.lineWidth = 1
  c.stroke()
  // the window, reflected on the tea
  c.save()
  c.beginPath()
  c.arc(tx, ty, tr, 0, Math.PI * 2)
  c.clip()
  const rf = c.createLinearGradient(tx - tr, ty - tr, tx, ty)
  rf.addColorStop(0, 'rgba(255,236,200,0.28)')
  rf.addColorStop(1, 'rgba(255,236,200,0)')
  c.fillStyle = rf
  c.beginPath()
  c.ellipse(tx - tr * 0.42, ty - tr * 0.36, tr * 0.42, tr * 0.2, -Math.PI / 4, 0, Math.PI * 2)
  c.fill()
  c.restore()
  // three goji berries floating
  const goji: [number, number, number][] = [
    [0.18, -0.22, 0.6],
    [-0.28, 0.2, -0.4],
    [0.3, 0.3, 1.9],
  ]
  for (const [gx, gy, ga] of goji) {
    c.save()
    c.translate(tx + gx * tr * 1.25, ty + gy * tr * 1.25)
    c.rotate(ga)
    const gl = 0.36 * U
    const gr = c.createLinearGradient(-gl, -gl * 0.5, gl, gl * 0.5)
    gr.addColorStop(0, '#E2452E')
    gr.addColorStop(1, '#8E1A10')
    c.fillStyle = gr
    c.beginPath()
    c.ellipse(0, 0, gl, gl * 0.48, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = 'rgba(255,255,255,0.45)'
    c.beginPath()
    c.ellipse(-gl * 0.35, -gl * 0.15, gl * 0.25, gl * 0.09, 0, 0, Math.PI * 2)
    c.fill()
    // a ring of darker tea around each, where it sits in the surface
    c.strokeStyle = 'rgba(40,14,2,0.35)'
    c.lineWidth = 0.6
    c.beginPath()
    c.ellipse(0, 0, gl + 0.6, gl * 0.48 + 0.6, 0, 0, Math.PI * 2)
    c.stroke()
    c.restore()
  }
  const shadow = blurSprite((r * 2 + 6) * s, 0.45 * U * s, 'rgba(15,8,4,0.55)', (sc) => {
    sc.beginPath()
    sc.arc(0, 0, (r + 1) * s, 0, Math.PI * 2)
    sc.fill()
  })
  return { body: cv, shadow, tea: tr }
}

// ---------- the ink-pad tin ----------

export interface Pad {
  body: HTMLCanvasElement
  shadow: HTMLCanvasElement
}

export function bakePad(L: Layout): Pad {
  const { dpr, U } = L
  const { w: pw, h: ph, rot } = L.pad
  const s = dpr
  const diag = Math.hypot(pw, ph) + 8
  const n = Math.ceil(diag * s)
  const cv = canvas(n, n)
  const c = cv.getContext('2d')!
  c.translate(n / 2, n / 2)
  c.scale(s, s)
  c.rotate(rot)
  // tin
  const tin = c.createLinearGradient(-pw / 2, -ph / 2, pw / 2, ph / 2)
  tin.addColorStop(0, '#3A3A3E')
  tin.addColorStop(1, '#1E1E21')
  c.fillStyle = tin
  c.beginPath()
  c.roundRect(-pw / 2, -ph / 2, pw, ph, 0.5 * U)
  c.fill()
  // lit rim: upper left light, lower right dark
  const rim = c.createLinearGradient(-pw / 2, -ph / 2, pw / 2, ph / 2)
  rim.addColorStop(0, '#7A7A82')
  rim.addColorStop(0.45, '#4A4A50')
  rim.addColorStop(1, '#141416')
  c.strokeStyle = rim
  c.lineWidth = 0.22 * U
  c.beginPath()
  c.roundRect(-pw / 2 + 0.11 * U, -ph / 2 + 0.11 * U, pw - 0.22 * U, ph - 0.22 * U, 0.42 * U)
  c.stroke()
  // inner step of the tin, then the felt pad
  const fw = pw - 0.9 * U
  const fh = ph - 0.9 * U
  c.fillStyle = '#121214'
  c.beginPath()
  c.roundRect(-fw / 2 - 0.08 * U, -fh / 2 - 0.08 * U, fw + 0.16 * U, fh + 0.16 * U, 0.3 * U)
  c.fill()
  c.save()
  c.beginPath()
  c.roundRect(-fw / 2, -fh / 2, fw, fh, 0.25 * U)
  c.clip()
  c.fillStyle = '#B3261E'
  c.fillRect(-fw / 2, -fh / 2, fw, fh)
  // felt: a fine mottled noise, darker where it is wetter
  const R = rng(919)
  for (let i = 0; i < 900; i++) {
    const x = rr(R, -fw / 2, fw / 2)
    const y = rr(R, -fh / 2, fh / 2)
    const v = vnoise(x / 6, y / 6, 3)
    c.fillStyle = v > 0.5 ? `rgba(120,14,10,${0.18 + 0.2 * (v - 0.5)})` : `rgba(230,90,70,${0.1 * (0.5 - v)})`
    c.fillRect(x, y, rr(R, 0.6, 1.6), rr(R, 0.6, 1.6))
  }
  // dents: where the stamp has been, the size of the die, slightly different places
  for (let i = 0; i < 6; i++) {
    c.save()
    c.translate(rr(R, -0.9, 0.9) * U, rr(R, -0.5, 0.5) * U)
    c.rotate(rr(R, -0.15, 0.15))
    c.strokeStyle = `rgba(110,18,12,${rr(R, 0.1, 0.22)})`
    c.lineWidth = rr(R, 0.08, 0.16) * U
    c.beginPath()
    c.roundRect(-2.25 * U, -1.12 * U, 4.5 * U, 2.24 * U, 0.2 * U)
    c.stroke()
    c.restore()
  }
  // wet sheen: a soft highlight upper left
  const wet = c.createRadialGradient(-fw * 0.25, -fh * 0.3, 0, -fw * 0.25, -fh * 0.3, fw * 0.55)
  wet.addColorStop(0, 'rgba(255,190,170,0.22)')
  wet.addColorStop(1, 'rgba(255,190,170,0)')
  c.fillStyle = wet
  c.fillRect(-fw / 2, -fh / 2, fw, fh)
  // the inner edge throws a shadow onto the felt (upper left)
  c.strokeStyle = 'rgba(20,0,0,0.45)'
  c.lineWidth = 0.5 * U
  c.filter = 'none'
  c.beginPath()
  c.roundRect(-fw / 2 - 0.15 * U, -fh / 2 - 0.15 * U, fw + 0.1 * U, fh + 0.1 * U, 0.3 * U)
  c.stroke()
  c.restore()
  const shadow = blurSprite(diag * s, 0.45 * U * s, 'rgba(15,8,4,0.6)', (sc) => {
    sc.rotate(rot)
    sc.beginPath()
    sc.roundRect((-pw / 2) * s, (-ph / 2) * s, pw * s, ph * s, 0.5 * U * s)
    sc.fill()
  })
  return { body: cv, shadow }
}

// ---------- paper shadow ----------

/** The top paper's shadow at blur `b` (CSS px), as a sprite centred on the paper. */
export function bakePaperShadow(L: Layout, b: number): HTMLCanvasElement {
  const { dpr, PW, PH } = L
  return blurSprite(Math.max(PW, PH) * dpr + 4, b * dpr, 'rgba(15,8,4,1)', (c) => {
    c.fillRect((-PW / 2) * dpr, (-PH / 2) * dpr, PW * dpr, PH * dpr)
  })
}

// ---------- the stamp, three-quarter view ----------

/** Camera elevation (radians above the desk): tops are squeezed by sin, heights by cos. */
const E = 40 * (Math.PI / 180)
const SE = Math.sin(E)
const CE = Math.cos(E)
/** oblique shear: depth into the desk (y < 0) leans right, so the right-hand side face shows */
const OX = -0.22

// block, rubber, ferrule and handle in U (footprint centre at the origin, z up)
const BW = 4.8
const BD = 2.6
const RZ = 0.42 // rubber thickness
const BZ = 1.5 // block height
const FZ = 0.34 // ferrule height
const HZ = 3.7 // handle height

function profile(h: number): number {
  // a turned beech handle: collar, a slim waist, then a round knob
  let r = 0
  if (h < 0.22) r = 0.5
  else if (h < 0.4) r = lerp(0.5, 0.4, (h - 0.22) / 0.18)
  else r = 0.36 + 0.16 * ((h - 1.25) / 1.3) ** 2
  const kc = 2.92
  const kr = 0.78
  const dk = (h - kc) / kr
  if (dk > -1 && dk < 1) r = Math.max(r, 0.9 * Math.sqrt(1 - dk * dk))
  if (h > kc) r = 0.9 * Math.sqrt(Math.max(0, 1 - dk * dk))
  return r
}

export interface StampArt {
  sprite: HTMLCanvasElement
  /** anchor: the footprint centre, sprite px */
  ax: number
  ay: number
  /** px per U the sprite was baked at */
  ps: number
  /** the label on the front face, sprite px relative to the anchor */
  label: { x: number; y: number; w: number; h: number }
  labels: Record<Verdict, HTMLCanvasElement>
  /** shadows at z = 0, 0.25, 0.5, 0.75, 1 (sprite centred on the shadow's centre) */
  shadows: HTMLCanvasElement[]
}

const mix = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16))
  return `rgb(${pa.map((v, i) => Math.round(lerp(v, pb[i], clamp01(t)))).join(',')})`
}

/** Shade for a lathe slice: `up` is how much the surface faces up (0..1, negative faces down). */
function sliceFill(c: CanvasRenderingContext2D, x: number, r: number, up: number, cols: [string, string, string, string]) {
  const [hi, lt, md, dk] = cols
  const g = c.createLinearGradient(x - r, 0, x + r, 0)
  const lift = 0.35 * up
  g.addColorStop(0, mix(md, dk, 0.3 - lift))
  g.addColorStop(0.22, mix(lt, hi, 0.2 + lift))
  g.addColorStop(0.42, mix(lt, md, 0.2 - lift))
  g.addColorStop(0.75, mix(md, dk, 0.55 - lift))
  g.addColorStop(1, mix(dk, '#2A1A0C', 0.4 - lift))
  return g
}

export function bakeStamp(L: Layout, words: Record<Verdict, string>): StampArt {
  const { U, dpr } = L
  const ps = U * dpr * 1.12 // baked at the raised size, drawn down when on the paper
  const bx0 = -3.0
  const bx1 = 3.3
  const by0 = -6.4
  const by1 = 1.4
  const cv = canvas((bx1 - bx0) * ps, (by1 - by0) * ps)
  const c = cv.getContext('2d')!
  const ax = -bx0 * ps
  const ay = -by0 * ps
  c.translate(ax, ay)
  c.scale(ps, ps)
  c.lineJoin = 'round'
  const P = (x: number, y: number, z: number): [number, number] => [x + y * OX, y * SE - z * CE]
  const poly = (pts: [number, number][], fill: string | CanvasGradient) => {
    c.fillStyle = fill
    c.beginPath()
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    c.closePath()
    c.fill()
  }
  const box = (w: number, d: number, z0: number, z1: number, top: string | CanvasGradient, front: string | CanvasGradient, side: string | CanvasGradient) => {
    const x0 = -w / 2
    const x1 = w / 2
    const y0 = -d / 2
    const y1 = d / 2
    poly([P(x1, y1, z0), P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1)], side)
    poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], front)
    poly([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], top)
  }
  // rubber: the red die under the block, a little inset, with its foam backing
  box(BW - 0.3, BD - 0.3, 0, RZ * 0.55, '#7E1C16', '#9E241C', '#5E120E')
  box(BW - 0.18, BD - 0.18, RZ * 0.55, RZ, '#3A3430', '#4A423C', '#2A2420')
  // the inked face edge: a darker line along the very bottom
  c.strokeStyle = 'rgba(70,8,6,0.9)'
  c.lineWidth = 0.05
  c.beginPath()
  c.moveTo(...P(-(BW - 0.3) / 2, (BD - 0.3) / 2, 0))
  c.lineTo(...P((BW - 0.3) / 2, (BD - 0.3) / 2, 0))
  c.stroke()
  // the wooden mount block
  const z0 = RZ
  const z1 = RZ + BZ
  const [fx0, fyTop] = P(-BW / 2, BD / 2, z1)
  const [, fyBot] = P(-BW / 2, BD / 2, z0)
  const front = c.createLinearGradient(0, fyTop, 0, fyBot)
  front.addColorStop(0, '#C48E4C')
  front.addColorStop(0.5, '#A8743A')
  front.addColorStop(1, '#86592A')
  const top = c.createLinearGradient(...P(-BW / 2, -BD / 2, z1), ...P(BW / 2, BD / 2, z1))
  top.addColorStop(0, '#EBC48A')
  top.addColorStop(1, '#C99654')
  const side = c.createLinearGradient(...P(BW / 2, BD / 2, z1), ...P(BW / 2, -BD / 2, z0))
  side.addColorStop(0, '#7A4F22')
  side.addColorStop(1, '#5A3816')
  box(BW, BD, z0, z1, top, front, side)
  // grain on the front and top faces
  const R = rng(55)
  c.save()
  c.beginPath()
  ;[P(-BW / 2, BD / 2, z0), P(BW / 2, BD / 2, z0), P(BW / 2, BD / 2, z1), P(-BW / 2, BD / 2, z1)].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
  c.clip()
  for (let i = 0; i < 9; i++) {
    const y = lerp(fyTop, fyBot, rr(R, 0.05, 0.95))
    c.strokeStyle = `rgba(90,52,20,${rr(R, 0.12, 0.3)})`
    c.lineWidth = rr(R, 0.02, 0.05)
    c.beginPath()
    c.moveTo(fx0, y)
    for (let x = fx0; x <= -fx0 + 0.1; x += 0.3) c.lineTo(x, y + 0.05 * Math.sin(x * 1.3 + i))
    c.stroke()
  }
  c.restore()
  c.save()
  c.beginPath()
  ;[P(-BW / 2, -BD / 2, z1), P(BW / 2, -BD / 2, z1), P(BW / 2, BD / 2, z1), P(-BW / 2, BD / 2, z1)].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
  c.clip()
  for (let i = 0; i < 11; i++) {
    const d = rr(R, -BD / 2, BD / 2)
    c.strokeStyle = `rgba(150,96,44,${rr(R, 0.12, 0.28)})`
    c.lineWidth = rr(R, 0.02, 0.05)
    c.beginPath()
    for (let x = -BW / 2 - 0.5; x <= BW / 2 + 0.5; x += 0.3) {
      const [px, py] = P(x, d + 0.06 * Math.sin(x * 1.1 + i * 2), z1)
      if (x === -BW / 2 - 0.5) c.moveTo(px, py)
      else c.lineTo(px, py)
    }
    c.stroke()
  }
  c.restore()
  // bevel highlights: the top-front edge catches the light
  c.strokeStyle = 'rgba(255,236,200,0.75)'
  c.lineWidth = 0.06
  c.beginPath()
  c.moveTo(...P(-BW / 2 + 0.05, BD / 2, z1))
  c.lineTo(...P(BW / 2 - 0.02, BD / 2, z1))
  c.stroke()
  c.strokeStyle = 'rgba(255,236,200,0.4)'
  c.beginPath()
  c.moveTo(...P(-BW / 2, BD / 2, z1))
  c.lineTo(...P(-BW / 2, -BD / 2, z1))
  c.stroke()
  c.strokeStyle = 'rgba(40,20,6,0.5)'
  c.lineWidth = 0.04
  c.beginPath()
  c.moveTo(...P(BW / 2, BD / 2, z0))
  c.lineTo(...P(BW / 2, BD / 2, z1))
  c.stroke()
  // the ferrule's shadow on the block top (lower right of it)
  const [hx, hy] = P(0, 0, z1)
  c.fillStyle = 'rgba(60,30,8,0.35)'
  c.beginPath()
  c.ellipse(hx + 0.35, hy + 0.12, 0.95, 0.95 * SE, 0, 0, Math.PI * 2)
  c.fill()
  // lathe: ferrule (brass), then the handle (beech), slice by slice from the bottom up
  const brass: [string, string, string, string] = ['#FFF0B8', '#E2BE62', '#A67C2E', '#5E4313']
  const beech: [string, string, string, string] = ['#F2DCB6', '#DDB37E', '#B08352', '#6E4A26']
  const step = 0.012
  for (let h = 0; h <= FZ; h += step) {
    const r = h < 0.06 || h > FZ - 0.06 ? 0.66 : 0.62
    const [x, y] = P(0, 0, z1 + h)
    c.fillStyle = sliceFill(c, x, r, h > FZ - 0.06 ? 0.6 : 0, brass)
    c.beginPath()
    c.ellipse(x, y, r, r * SE, 0, 0, Math.PI * 2)
    c.fill()
  }
  const hz0 = z1 + FZ
  let prev = profile(0)
  for (let h = 0; h <= HZ; h += step) {
    const r = profile(h)
    if (r <= 0.005) break
    const up = clamp01(((prev - r) / step) * 0.8) - clamp01(((r - prev) / step) * 0.5)
    prev = r
    const [x, y] = P(0, 0, hz0 + h)
    c.fillStyle = sliceFill(c, x, r, up, beech)
    c.beginPath()
    c.ellipse(x, y, r, r * SE, 0, 0, Math.PI * 2)
    c.fill()
    // beech grain: fine darker lines running up the turning, wandering a little
    for (let k = 0; k < 7; k++) {
      const ph = -1.25 + k * 0.42 + 0.1 * Math.sin(h * 2.1 + k * 1.7)
      c.fillStyle = `rgba(110,70,32,${(0.1 + 0.08 * ((k * 5) % 3)) * Math.cos(ph)})`
      c.fillRect(x + r * Math.sin(ph) - 0.012, y + r * SE * Math.cos(ph) - step, 0.024 + 0.012 * (k % 2), step * 1.4)
    }
    // lathe rings: a few fine darker grooves
    if (Math.abs(h - 0.22) < step / 2 || Math.abs(h - 0.4) < step / 2 || Math.abs(h - 2.12) < step / 2) {
      c.strokeStyle = 'rgba(90,55,20,0.55)'
      c.lineWidth = 0.035
      c.beginPath()
      c.ellipse(x, y, r, r * SE, 0, 0.05 * Math.PI, 0.95 * Math.PI)
      c.stroke()
    }
  }
  // the specular streak: one long highlight down the lit side, over the knob and the waist
  c.save()
  for (let h = 0.1; h <= HZ - 0.1; h += step) {
    const r = profile(h)
    const [x, y] = P(0, 0, hz0 + h)
    const a = 0.2 * Math.sin(Math.PI * clamp01(h / (HZ - 0.1))) ** 0.5
    c.fillStyle = `rgba(255,244,220,${a})`
    c.fillRect(x - r * 0.52, y + r * SE * 0.55, r * 0.14, step * 1.6)
  }
  // and a soft glint on top of the knob
  const [kx, ky] = P(0, 0, hz0 + 3.25)
  const gl = c.createRadialGradient(kx - 0.28, ky - 0.05, 0, kx - 0.28, ky - 0.05, 0.45)
  gl.addColorStop(0, 'rgba(255,248,230,0.32)')
  gl.addColorStop(1, 'rgba(255,248,230,0)')
  c.fillStyle = gl
  c.beginPath()
  c.ellipse(kx - 0.28, ky - 0.05, 0.45, 0.3, -0.3, 0, Math.PI * 2)
  c.fill()
  c.restore()
  // label slot on the front face
  const lw = 3.7
  const lh = (fyBot - fyTop) * 0.7
  const label = { x: -lw / 2 * ps, y: (fyTop + (fyBot - fyTop) * 0.15) * ps, w: lw * ps, h: lh * ps }
  const labels = {} as Record<Verdict, HTMLCanvasElement>
  for (const v of ['seen', 'ok', 'no'] as Verdict[]) labels[v] = bakeLabel(label.w, label.h, words[v], INK[v])
  // shadows: the block's footprint, plus a fainter streak for the handle, at five heights
  const shadows: HTMLCanvasElement[] = []
  const ss = U * dpr
  for (let k = 0; k <= 4; k++) {
    const z = k / 4
    const blur = (0.15 + 0.55 * z) * ss
    shadows.push(
      blurSprite(9 * ss, blur, 'rgba(15,8,4,1)', (sc) => {
        sc.beginPath()
        sc.roundRect((-BW / 2) * ss, (-BD / 2) * ss, BW * ss, BD * ss, 0.15 * ss)
        sc.fill()
        // the handle's shadow falls to the lower right, longer when raised
        sc.globalAlpha = 0.55
        sc.beginPath()
        const len = (2.4 + 0.8 * z) * ss
        sc.save()
        sc.rotate(Math.atan2(1.2, 0.9))
        sc.roundRect(0, -0.45 * ss, len, 0.9 * ss, 0.45 * ss)
        sc.restore()
        sc.fill()
      }),
    )
  }
  return { sprite: cv, ax, ay, ps, label, labels, shadows }
}

/** The paper label on the block's front face: the current word in its own ink, a little worn. */
function bakeLabel(w: number, h: number, word: string, ink: string): HTMLCanvasElement {
  const cv = canvas(w, h)
  const c = cv.getContext('2d')!
  c.fillStyle = '#F3ECDA'
  c.beginPath()
  c.roundRect(0, 0, w, h, h * 0.12)
  c.fill()
  const g = c.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, 'rgba(255,255,255,0.25)')
  g.addColorStop(1, 'rgba(120,90,50,0.18)')
  c.fillStyle = g
  c.fill()
  c.strokeStyle = 'rgba(110,80,40,0.35)'
  c.lineWidth = Math.max(1, h * 0.04)
  c.stroke()
  const cjk = /[　-鿿]/.test(word)
  let px = h * (cjk ? 0.74 : 0.62)
  c.font = cjk ? `600 ${px}px "PingFang SC","Hiragino Sans GB","Noto Sans SC",sans-serif` : `800 ${px}px "Arial Narrow","Helvetica Neue",Arial,sans-serif`
  while (c.measureText(word).width > w * 0.86 && px > 4) {
    px *= 0.94
    c.font = c.font.replace(/\d+(\.\d+)?px/, `${px}px`)
  }
  c.fillStyle = ink
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(word, w / 2, h * 0.54)
  // a touch of grime on the label edges
  const R = rng(word.length * 97)
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(120,90,50,${rr(R, 0.05, 0.15)})`
    const x = R() < 0.5 ? rr(R, 0, w * 0.08) : rr(R, w * 0.92, w)
    c.fillRect(x, R() * h, 1, 1)
  }
  return cv
}
