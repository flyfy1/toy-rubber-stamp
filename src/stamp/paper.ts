// A memo, baked once into its own canvas at device resolution (old spec 3.4 print zones). Stamp marks are
// later drawn into the same canvas, so the ink sits in the paper and travels with it.
import { canvas, h2, rng, rr } from './util'

export interface MemoText {
  title: string
  from: string
  re: string
  /** "FORM 7-B · No. 000417" */
  form: string
  labels: { from: string; re: string; decision: string; signed: string; fine: string }
}

export const PAPER = '#FBFAF5'
const PRINT = '#2B2A28'
const RED = '#C8281E'
const GREY = '#8A857A'
const BAR = '#D9D5CA'
const FINE = '#9A958A'

const SANS = '"PingFang SC","Hiragino Sans GB","Noto Sans SC","Helvetica Neue",Arial,sans-serif'
const MONO = 'ui-monospace,"SF Mono",Menlo,Consolas,monospace'

const CJK = /[　-鿿＀-￯]/

/** Break a line into at most `max` lines that fit `w`: CJK by character (no line may start with closing punctuation), Latin by word. */
function wrap(c: CanvasRenderingContext2D, text: string, w: number, max: number): string[] | null {
  const cjk = CJK.test(text)
  const units = cjk ? [...text] : text.split(/(\s+)/)
  const lines: string[] = []
  let cur = ''
  for (const u of units) {
    const next = cur + u
    if (c.measureText(next.trim()).width <= w || !cur.trim()) cur = next
    else {
      // keep closing punctuation on the line before
      if (cjk && /^[，。、）」』”：；！？]/.test(u)) {
        cur = next
        continue
      }
      lines.push(cur.trim())
      cur = u.trimStart()
    }
  }
  if (cur.trim()) lines.push(cur.trim())
  return lines.length <= max && lines.every((l) => c.measureText(l).width <= w * 1.02) ? lines : null
}

function fish(c: CanvasRenderingContext2D, x: number, y: number, s: number) {
  // the company logo: a line-only fish (the company is, after all, 摸鱼 Inc.)
  c.save()
  c.translate(x, y)
  c.strokeStyle = RED
  c.lineWidth = 0.08 * s
  c.lineJoin = c.lineCap = 'round'
  c.beginPath()
  c.moveTo(-0.55 * s, 0)
  c.quadraticCurveTo(-0.1 * s, -0.42 * s, 0.35 * s, -0.02 * s)
  c.lineTo(0.62 * s, -0.26 * s)
  c.lineTo(0.58 * s, 0.24 * s)
  c.lineTo(0.35 * s, 0.02 * s)
  c.quadraticCurveTo(-0.1 * s, 0.42 * s, -0.55 * s, 0)
  c.closePath()
  c.stroke()
  c.fillStyle = RED
  c.beginPath()
  c.arc(-0.3 * s, -0.06 * s, 0.05 * s, 0, Math.PI * 2)
  c.fill()
  c.restore()
}

/** The paper itself: off-white with fibre flecks and a faint tooth, 1 px edge. Used for memos and the plain sheets in the stack. */
export function blankSheet(PW: number, PH: number, dpr: number, seed: number): HTMLCanvasElement {
  const w = Math.round(PW * dpr)
  const h = Math.round(PH * dpr)
  const cv = canvas(w, h)
  const c = cv.getContext('2d')!
  c.fillStyle = PAPER
  c.fillRect(0, 0, w, h)
  // a very soft unevenness in the sheet (light catches it unevenly)
  const g = c.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, 'rgba(255,255,255,0.35)')
  g.addColorStop(1, 'rgba(225,218,200,0.18)')
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
  const R = rng(seed * 31 + 3)
  const flecks = Math.round(900 * (PW * PH) / (312 * 431))
  for (let i = 0; i < flecks; i++) {
    c.globalAlpha = rr(R, 0.25, 0.55)
    c.fillStyle = R() < 0.8 ? '#EFEADB' : '#E4DECD'
    const x = R() * w
    const y = R() * h
    const l = rr(R, 1, 4) * dpr
    c.save()
    c.translate(x, y)
    c.rotate(R() * Math.PI)
    c.fillRect(-l / 2, -0.35 * dpr, l, 0.7 * dpr)
    c.restore()
  }
  c.globalAlpha = 1
  // tooth: a sparse dither of slightly darker specks
  const id = c.getImageData(0, 0, w, h)
  const d = id.data
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const n = h2(x, y, seed)
      if (n > 0.93) {
        const k = (y * w + x) * 4
        const dv = (n - 0.93) * 110
        d[k] -= dv
        d[k + 1] -= dv
        d[k + 2] -= dv * 1.2
      }
    }
  c.putImageData(id, 0, 0)
  c.strokeStyle = 'rgba(90,80,60,0.22)'
  c.lineWidth = 1
  c.strokeRect(0.5, 0.5, w - 1, h - 1)
  return cv
}

export function bakeMemo(PW: number, PH: number, dpr: number, seed: number, m: MemoText): HTMLCanvasElement {
  const cv = blankSheet(PW, PH, dpr, seed)
  const c = cv.getContext('2d')!
  const s = (PW / 20) * dpr // px per U
  const w = cv.width
  const inset = 1.6 * s
  const iw = w - 2 * inset
  // header: form number and the logo
  c.fillStyle = GREY
  c.font = `500 ${0.55 * s}px ${MONO}`
  c.textBaseline = 'middle'
  c.textAlign = 'left'
  c.fillText(m.form, inset, 2.1 * s)
  fish(c, w - inset - 0.6 * s, 2.1 * s, s)
  // the title: the joke line, 1.05 U, 700, centred, two lines at most, shrink to fit
  c.fillStyle = PRINT
  c.textAlign = 'center'
  let size = 1.05 * s
  let lines: string[] | null = null
  for (; size > 0.6 * s; size *= 0.95) {
    c.font = `700 ${size}px ${SANS}`
    lines = wrap(c, m.title, iw, 2)
    if (lines) break
  }
  if (!lines) lines = [m.title]
  const lh = size * 1.24
  const ty = (lines.length > 1 ? 4.4 : 4.5) * s - ((lines.length - 1) * lh) / 2
  lines.forEach((l, i) => c.fillText(l, w / 2, ty + i * lh))
  // the red rule
  c.fillStyle = RED
  c.fillRect(inset, 6.0 * s, iw, Math.max(1, 0.06 * s))
  // fields
  c.textAlign = 'left'
  c.fillStyle = PRINT
  const field = (label: string, value: string, y: number) => {
    c.font = `600 ${0.62 * s}px ${SANS}`
    c.fillStyle = GREY
    c.fillText(label, inset, y)
    const lw = c.measureText(label).width
    c.fillStyle = PRINT
    c.font = `400 ${0.62 * s}px ${SANS}`
    let v = value
    while (c.measureText(v).width > iw - lw - 0.4 * s && v.length > 1) v = v.slice(0, -2) + '…'
    c.fillText(v, inset + lw + 0.3 * s, y)
  }
  field(m.labels.from, m.from, 7.4 * s)
  field(m.labels.re, m.re, 8.5 * s)
  // body text as grey bars
  c.fillStyle = BAR
  const R = rng(seed * 13 + 1)
  const widths = [1, 0.96, 1, 0.88, 0.42]
  widths.forEach((f, i) => {
    const y = 9.8 * s + i * 0.78 * s
    const ww = iw * f * (i === 4 ? 1 : rr(R, 0.97, 1))
    c.beginPath()
    c.roundRect(inset, y, ww, 0.34 * s, 0.1 * s)
    c.fill()
  })
  // the approval box: where a stamp looks at home (nothing checks it)
  const bx = 9.6 * s
  const by = 15.4 * s
  const bw = 8.8 * s
  const bh = 7.6 * s
  c.strokeStyle = PRINT
  c.lineWidth = Math.max(1, 0.07 * s)
  c.strokeRect(bx, by, bw, bh)
  c.fillStyle = GREY
  c.font = `600 ${0.55 * s}px ${SANS}`
  c.fillText(m.labels.decision, bx + 0.45 * s, by + 0.75 * s)
  c.fillText(m.labels.signed, bx + 0.45 * s, by + bh - 0.75 * s)
  const sw = c.measureText(m.labels.signed).width
  c.fillStyle = 'rgba(43,42,40,0.5)'
  c.fillRect(bx + 0.6 * s + sw, by + bh - 0.55 * s, bw - 1.2 * s - sw, Math.max(1, 0.04 * s))
  // the left column: a date line and an "attachments: none" line, so the page is not empty there
  c.fillStyle = BAR
  for (let i = 0; i < 3; i++) {
    c.beginPath()
    c.roundRect(inset, 16.2 * s + i * 0.9 * s, (i === 2 ? 3.6 : 6.4) * s, 0.3 * s, 0.1 * s)
    c.fill()
  }
  // fine print
  c.fillStyle = FINE
  c.textAlign = 'center'
  let fs = 0.46 * s
  c.font = `400 ${fs}px ${SANS}`
  while (c.measureText(m.labels.fine).width > iw && fs > 0.3 * s) {
    fs *= 0.95
    c.font = `400 ${fs}px ${SANS}`
  }
  c.fillText(m.labels.fine, w / 2, 26.1 * s)
  return cv
}
