// The ink (spec 2, "the hero material"). Three dies baked once as alpha masks at device resolution; every
// strike distresses the mask per pixel: ink load, a heavy side, starved blobs, pinholes that follow a
// thresholded paper-tooth tile, ragged edges and a faint squeeze-out ring. The result is tinted and drawn
// into the paper with `multiply`; a white copy (the wet shine) fades over 600 ms on top.
import { canvas, clamp01, h2, hex, lerp, rng, ri, rr, vnoise } from './util'

export type Verdict = 'seen' | 'ok' | 'no'
export type DieId = Verdict | 'royal'

export const INK: Record<DieId, string> = { seen: '#27408B', ok: '#C8281E', no: '#B3261E', royal: '#B3261E' }

/** Die sizes in U (outer border box). */
export const DIE_U: Record<DieId, [number, number]> = { seen: [4.4, 2.2], ok: [4.6, 2.7], no: [4.6, 2.3], royal: [2.7, 2.7] }

const MARGIN_U = 0.35

interface Die {
  cw: number
  ch: number
  /** blurred mask 0..1: thresholded against noise it gives ragged edges, at a lower level the squeeze-out */
  mb: Float32Array
  /** 1 well inside a stroke (its centre line), 0 at and near its edges */
  core: Float32Array
}

export interface Mark {
  /** tinted impression, device px, drawn centred */
  ink: HTMLCanvasElement
  /** white wet shine, same size */
  shine: HTMLCanvasElement
  verdict: DieId
}

const CJK = /[　-鿿＀-￯]/

function fontFor(text: string, px: number) {
  return CJK.test(text)
    ? `600 ${px}px "PingFang SC","Hiragino Sans GB","Noto Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif`
    : `800 ${px}px "Arial Narrow","Helvetica Neue",Arial,sans-serif`
}

/** Text filling a box: sized to the height, squeezed to the width; fill plus a stroke so it reads as cut rubber, not type. */
function fitText(c: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, px: number, stroke: number) {
  c.font = fontFor(text, px)
  const w = c.measureText(text).width
  const sx = Math.min(1, maxW / w)
  c.save()
  c.translate(x, y)
  c.scale(sx, 1)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = (0.4 * stroke) / sx
  c.fillText(text, 0, 0)
  c.strokeText(text, 0, 0)
  c.restore()
}

function star(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rr2 = i % 2 ? r * 0.42 : r
    c.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2)
  }
  c.closePath()
  c.fill()
}

function bakeDie(id: DieId, word: string, s: number): Die {
  const [wu, hu] = DIE_U[id]
  const cw = Math.ceil((wu + 2 * MARGIN_U) * s)
  const ch = Math.ceil((hu + 2 * MARGIN_U) * s)
  const cv = canvas(cw, ch)
  const c = cv.getContext('2d', { willReadFrequently: true })!
  c.fillStyle = c.strokeStyle = '#fff'
  const x0 = MARGIN_U * s
  const y0 = MARGIN_U * s
  const W = wu * s
  const H = hu * s
  const cx = cw / 2
  const cy = ch / 2
  const ring = (x: number, y: number, w: number, h: number, r: number, lw: number) => {
    c.lineWidth = lw
    c.beginPath()
    c.roundRect(x + lw / 2, y + lw / 2, w - lw, h - lw, Math.max(0, r - lw / 2))
    c.stroke()
  }
  if (id === 'seen') {
    ring(x0, y0, W, H, 0.2 * s, 0.14 * s)
    fitText(c, word, cx, cy + 0.04 * s, W - 0.7 * s, 1.35 * s, 0.05 * s)
  } else if (id === 'no') {
    ring(x0, y0, W, H, 0.12 * s, 0.18 * s)
    const g = 0.18 + 0.1
    ring(x0 + g * s, y0 + g * s, W - 2 * g * s, H - 2 * g * s, 0.06 * s, 0.06 * s)
    fitText(c, word, cx, cy + 0.04 * s, W - 1.0 * s, 1.3 * s, 0.05 * s)
  } else if (id === 'ok') {
    c.lineWidth = 0.16 * s
    c.beginPath()
    c.ellipse(cx, cy, W / 2 - 0.08 * s, H / 2 - 0.08 * s, 0, 0, Math.PI * 2)
    c.stroke()
    c.lineWidth = 0.05 * s
    c.beginPath()
    c.ellipse(cx, cy, W / 2 - 0.36 * s, H / 2 - 0.36 * s, 0, 0, Math.PI * 2)
    c.stroke()
    star(c, cx, cy - 0.72 * s, 0.26 * s)
    fitText(c, word, cx, cy + 0.22 * s, W - 1.5 * s, 1.15 * s, 0.05 * s)
  } else {
    // 朕已阅: a square seal, right column 朕, left column 已 over 阅 (read right to left, like a seal)
    ring(x0, y0, W, H, 0.08 * s, 0.2 * s)
    const chars = [...word]
    if (chars.length === 3 && CJK.test(word)) {
      const colW = (W - 0.6 * s) / 2
      c.font = fontFor(chars[0], 1.0 * s)
      c.save()
      c.translate(x0 + W - 0.3 * s - colW / 2, cy)
      c.scale(colW / (1.0 * s), (H - 0.6 * s) / (1.05 * s))
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(chars[0], 0, 0)
      c.lineWidth = 0.05 * s
      c.strokeText(chars[0], 0, 0)
      c.restore()
      fitText(c, chars[1], x0 + 0.3 * s + colW / 2, cy - 0.55 * s, colW, 0.95 * s, 0.05 * s)
      fitText(c, chars[2], x0 + 0.3 * s + colW / 2, cy + 0.6 * s, colW, 0.95 * s, 0.05 * s)
    } else {
      // Latin: two lines inside the square ("SEEN," over "BY ME")
      const parts = word.split(/,\s*/)
      const lines = parts.length > 1 ? [parts[0] + ',', parts.slice(1).join(', ')] : [word]
      lines.forEach((l, i) => fitText(c, l, cx, cy + (i - (lines.length - 1) / 2) * 0.85 * s, W - 0.55 * s, 0.75 * s, 0.04 * s))
    }
  }
  const px = c.getImageData(0, 0, cw, ch).data
  const raw = new Float32Array(cw * ch)
  for (let i = 0; i < raw.length; i++) raw[i] = px[i * 4 + 3] / 255
  // one box-blur pass, radius about 0.7 device px per dpr: soft enough that noise can chew the edge
  const mb = boxBlur(raw, cw, ch, Math.max(1, Math.round(s / 22)))
  // the stroke cores: a wider blur that stays high only well inside a stroke; ink never starves there
  const wide = boxBlur(raw, cw, ch, Math.max(2, Math.round(s / 14)))
  const core = new Float32Array(cw * ch)
  for (let i = 0; i < core.length; i++) core[i] = raw[i] > 0.5 ? ss(0.55, 0.8, wide[i]) : 0
  return { cw, ch, mb, core }
}

function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  const n = 2 * r + 1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0
      for (let k = -r; k <= r; k++) a += src[y * w + Math.min(w - 1, Math.max(0, x + k))]
      tmp[y * w + x] = a / n
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0
      for (let k = -r; k <= r; k++) a += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x]
      out[y * w + x] = a / n
    }
  return out
}

// ---------- paper tooth: a 256 px tile, histogram-equalised so a threshold is a coverage fraction ----------

const T = 256
let tooth: Float32Array | null = null

function toothTile(): Float32Array {
  if (tooth) return tooth
  const raw = new Float32Array(T * T)
  // tileable: sample noise on a torus-ish wrap by blending the four corners
  // tooth at three scales: a 2 to 3 px grain, 6 to 8 px clumps, and 15 to 20 px drifts; almost no white noise
  const f = (x: number, y: number) => 0.4 * vnoise(x / 2.6, y / 2.2, 11) + 0.36 * vnoise(x / 7, y / 5.5, 23) + 0.26 * vnoise(x / 18, y / 13, 37) + 0.04 * h2(x, y, 5)
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const u = x / T
      const v = y / T
      raw[y * T + x] = f(x, y) * (1 - u) * (1 - v) + f(x - T, y) * u * (1 - v) + f(x, y - T) * (1 - u) * v + f(x - T, y - T) * u * v
    }
  const idx = Array.from(raw.keys()).sort((a, b) => raw[a] - raw[b])
  tooth = new Float32Array(T * T)
  for (let k = 0; k < idx.length; k++) tooth[idx[k]] = k / (idx.length - 1)
  return tooth
}

// ---------- dies, per locale word and device scale ----------

const dies = new Map<string, Die>()

export function die(id: DieId, word: string, s: number): Die {
  const key = `${id}|${word}|${s.toFixed(3)}`
  let d = dies.get(key)
  if (!d) dies.set(key, (d = bakeDie(id, word, s)))
  return d
}

const ss = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/**
 * One strike. `heavy` is the screen direction the hand was moving (radians), so the stamp rocks that way.
 * `seed` varies everything: no two impressions share load, ramp, blobs or tooth offset.
 */
export function strike(id: DieId, word: string, s: number, seed: number, heavy: number): Mark {
  const D = die(id, word, s)
  const tt = toothTile()
  const R = rng(seed * 7919 + 17)
  const { cw, ch, mb, core } = D
  const load = rr(R, 0.78, 0.94)
  // the heavy side: the swipe direction, give or take 35 degrees
  const ax = heavy + rr(R, -0.6, 0.6)
  const ux = Math.cos(ax)
  const uy = Math.sin(ax)
  const half = (Math.abs(ux) * cw + Math.abs(uy) * ch) / 2
  const lo = rr(R, 0.68, 0.74)
  // starved patches: one or two, on the light side's edge (where a rocking stamp lifts first)
  const nb = ri(R, 1, 2)
  const blobs: [number, number, number, number][] = []
  const m = MARGIN_U * s
  for (let i = 0; i < nb; i++) {
    // a point on the die's border, biased away from the heavy side
    let bx = 0
    let by = 0
    for (let k = 0; k < 6; k++) {
      const side = ri(R, 0, 3)
      const f = rr(R, 0.1, 0.9)
      bx = side === 0 ? m : side === 1 ? cw - m : m + f * (cw - 2 * m)
      by = side === 2 ? m : side === 3 ? ch - m : m + f * (ch - 2 * m)
      if ((bx - cw / 2) * ux + (by - ch / 2) * uy < 0) break
    }
    blobs.push([bx, by, rr(R, 0.55, 1.0) * s, rr(R, 0.25, 0.45)])
  }
  // one corner that kissed the paper harder or not at all
  const ox = ri(R, 0, T - 1)
  const oy = ri(R, 0, T - 1)
  const ex = ri(R, 0, T - 1)
  const ey = ri(R, 0, T - 1)
  const edgeAmt = rr(R, 0.2, 0.3)
  const [r0, g0, b0] = hex(INK[id])
  const a = new Float32Array(cw * ch)
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x
      const m0 = mb[i]
      if (m0 < 0.02) continue
      const nE = tt[(((y >> 1) + ey) & 255) * T + (((x >> 1) + ex) & 255)]
      const mk = ss(0.4, 0.6, m0 + (nE - 0.5) * edgeAmt)
      const ringA = ss(0.1, 0.22, m0) * (1 - mk)
      // pressure: ramp along the heavy axis times the blobs
      const proj = ((x - cw / 2) * ux + (y - ch / 2) * uy) / half
      let p = lo + (1 - lo) * clamp01(0.5 + 0.5 * proj)
      for (const [bx, by, br, depth] of blobs) {
        const d = Math.hypot(x - bx, y - by) / br
        if (d < 1) p *= 1 - (1 - depth) * ss(0, 1, 1 - d)
      }
      // coverage: full pressure is solid but for a rare pinhole; starved ink breaks up along the tooth,
      // but only at a stroke's edges: a stroke's core keeps its ink, so the characters stay whole
      let cov = 0.998 - 0.9 * Math.pow(clamp01((1 - p) / 0.75), 2.2)
      cov = lerp(cov, Math.max(cov, 0.985), core[i])
      const t = tt[((y + oy) & 255) * T + ((x + ox) & 255)]
      const inked = ss(cov + 0.03, cov - 0.03, t)
      a[i] = load * (mk * inked * (0.78 + 0.22 * p) + ringA * 0.22)
    }
  }
  const ink = canvas(cw, ch)
  const shine = canvas(cw, ch)
  const ci = ink.getContext('2d')!
  const cs = shine.getContext('2d')!
  const di = ci.createImageData(cw, ch)
  const dsh = cs.createImageData(cw, ch)
  const o = Math.max(1, Math.round(s / 16))
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x
      const v = a[i]
      if (v <= 0) continue
      di.data[i * 4] = r0
      di.data[i * 4 + 1] = g0
      di.data[i * 4 + 2] = b0
      di.data[i * 4 + 3] = Math.round(v * 255)
      // wet shine: a white copy, brightest on the upper-left edges of each stroke (light from the upper left)
      const nb2 = x >= o && y >= o ? a[(y - o) * cw + (x - o)] : 0
      const edge = clamp01((v - nb2) * 1.6)
      const sh = clamp01(0.1 * v + 0.28 * edge)
      dsh.data[i * 4] = dsh.data[i * 4 + 1] = dsh.data[i * 4 + 2] = 255
      dsh.data[i * 4 + 3] = Math.round(sh * 255)
    }
  ci.putImageData(di, 0, 0)
  cs.putImageData(dsh, 0, 0)
  return { ink, shine, verdict: id }
}
