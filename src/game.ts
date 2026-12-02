// Rubber Stamp: one model stepped by time. Input (or a `?shot=` script on a virtual clock) creates events;
// the frame is a pure function of those events and the time, so a still at "90 ms after release" is exact.
// Layers, back to front: desk, done piles, props, stack, top paper, papers in flight, stamp shadow, stamp.
import { layoutFor, type Layout } from './stamp/layout'
import { strike, type Mark, type Verdict } from './stamp/ink'
import { bakeMemo, blankSheet, type MemoText } from './stamp/paper'
import { bakeDesk, bakeMug, bakePad, bakePaperShadow, bakeStamp, type Mug, type Pad, type StampArt } from './stamp/scene'
import { clamp, clamp01, DEG, easeInQuad, easeOutCubic, lerp, rng, rr } from './stamp/util'
import { list, t } from './i18n'
import { haptic } from './engine/juice'
import * as sfx from './stamp/sound'

export type Counts = Record<Verdict, number>

export interface StrikeInfo {
  v: Verdict
  counts: Counts
  /** index into STAMP_MEMOS, or -1 - i for the i-th custom (?w=) line */
  memo: number
  /** the sheet's id, for sliverAt() */
  sheet: number
  /** 1 if the paper moved less than 0.5 U (a tap) */
  tap: 0 | 1
  /** 朕已阅 printed instead of 已阅 */
  royal: boolean
}

export interface GameCb {
  onFirst(): void
  onStrike(s: StrikeInfo): void
}

export interface GameApi {
  dispose(): void
  /** the last stamped paper on the desk at its angle, no stamp (the card's picture) */
  snapshot(): HTMLCanvasElement | null
  counts(): Counts
  /** where that sheet's sliver sits at the screen edge (CSS px), or null while it is still in flight / gone */
  sliverAt(sheet: number): readonly [number, number] | null
}

const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** memo ids, in the order of `stamp_titles` in strings.ts (they go to GA; the text never does) */
export const STAMP_MEMOS = ['mon', 'mtg', 'raise', 'leave', 'v17', 'cat', 'ot', 'ppt', 'ac', 'tb', 'nap', 'ask'] as const

const Q = new URLSearchParams(location.search)
const SHOT = Q.get('shot') || ''
const SEED = Number(Q.get('seed')) || ((Date.now() / 1000) | 0) % 100000

// timings, ms from pointerup (spec 1)
const T_CONTACT = 70
const T_HOLD = 130
const T_LIFTED = 220
const T_GONE = 400
const T_FLY = 150
const T_SHINE = 600
const LIFT_U = 1.6

interface Sheet {
  cv: HTMLCanvasElement
  /** index into STAMP_MEMOS, or -1 - i for the i-th custom line */
  memo: number
  rot: number
  seed: number
  id: number
}

interface Held {
  id: number
  touch: boolean
  sx: number
  sy: number
  x: number
  y: number
  t0: number
  samples: [number, number, number][]
  maxD: number
}

interface Strike {
  t: number
  fx: number
  fy: number
  v: Verdict
  sheet: Sheet
  px: number
  py: number
  ang: number
  vx: number
  vy: number
  contacted: boolean
  heavy: number
  n: number
  tap: boolean
}

interface Flight {
  sheet: Sheet
  t: number
  x: number
  y: number
  ang: number
  vx: number
  vy: number
  vr: number
  side: 'left' | 'right' | 'top'
  shine: { mark: Mark; lx: number; ly: number; la: number; t: number } | null
}

interface Sliver {
  sheet: Sheet
  ang: number
  vis: number
  along: number
}

const DIR: Record<Verdict, [number, number]> = { ok: [1, 0], no: [-1, 0], seen: [0, -1] }

export function startGame(cv: HTMLCanvasElement, cb: GameCb, custom: string[] = []): GameApi {
  const ctx = cv.getContext('2d', { alpha: false })!
  let L: Layout
  let desk: HTMLCanvasElement
  let mug: Mug
  let pad: Pad
  let art: StampArt
  let shRest: HTMLCanvasElement
  let shHeld: HTMLCanvasElement
  const words: Record<Verdict, string> = { seen: t('stamp_die_seen'), ok: t('stamp_die_ok'), no: t('stamp_die_no') }
  const titles = list('stamp_titles')
  const froms = list('stamp_froms')
  const res = list('stamp_res')
  const labels = { from: t('stamp_from'), re: t('stamp_re'), decision: t('stamp_decision'), signed: t('stamp_signed'), fine: t('stamp_fineprint') }
  /** lifetime strikes before this visit (the form number) */
  let lifetime = 0
  try {
    lifetime = Number(localStorage.getItem('stamp.n')) || 0
  } catch {
    /* storage blocked */
  }
  const royalWord = t('stamp_die_royal')

  // ---------- the deck: custom lines first, then 取消周一 to open, then the rest shuffled, never twice in a row ----------
  const R = rng(SEED)
  let deck: number[] = []
  let last = -99
  const customLeft = custom.map((_, i) => -1 - i)
  let dealt = 0
  function nextMemo(): number {
    if (customLeft.length) return customLeft.shift()!
    // a still of a given memo on top (title-fit checks)
    if (SHOT && dealt === 0 && Q.has('memo')) return (last = Number(Q.get('memo')) % STAMP_MEMOS.length)
    if (!deck.length) {
      deck = STAMP_MEMOS.map((_, i) => i)
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(R() * (i + 1))
        ;[deck[i], deck[j]] = [deck[j], deck[i]]
      }
      if (dealt === 0) deck = [0, ...deck.filter((i) => i !== 0)]
      else if (deck[0] === last) deck.push(deck.shift()!)
    }
    last = deck.shift()!
    return last
  }
  function memoText(m: number, id: number): MemoText {
    const n = lifetime + id + 1
    const form = `FORM 7-B · No. ${String(SHOT ? 417 : n).padStart(6, '0')}`
    if (m < 0) return { title: custom[-1 - m], from: t('stamp_from_friend'), re: res[3], form, labels }
    return { title: titles[m], from: froms[m], re: res[m], form, labels }
  }
  const bake = (s: Sheet) => bakeMemo(L.PW, L.PH, L.dpr, s.seed, memoText(s.memo, s.id))
  function makeSheet(): Sheet {
    const m = nextMemo()
    const seed = SEED * 31 + dealt * 7 + 1
    const id = dealt++
    const s: Sheet = { cv: null as unknown as HTMLCanvasElement, memo: m, rot: rr(rng(seed), -1.5, 1.5) * DEG, seed, id }
    s.cv = bake(s)
    return s
  }

  // ---------- state ----------
  let top: Sheet
  let next: Sheet
  let stack: { cv: HTMLCanvasElement; rot: number }[] = []
  let held: Held | null = null
  let st: Strike | null = null
  const flights: Flight[] = []
  const piles: Record<'left' | 'right' | 'top', Sliver[]> = { left: [], right: [], top: [] }
  let contactT = -1e9
  let contactAmp = 0
  const ripples: number[] = []
  let label: Verdict = 'seen'
  let labelFrom: Verdict = 'seen'
  let flipT = -1e9
  let liftT = -1e9
  let strikes = 0
  const counts: Counts = { seen: 0, ok: 0, no: 0 }
  let first = true
  /** `lx`, `ly`: the mark's centre on the paper, CSS px from its top-left corner; `markAng` its angle on the paper */
  let lastStamped: { sheet: Sheet; x: number; y: number; ang: number; lx: number; ly: number; markAng: number } | null = null

  // virtual clock for shots, wall clock otherwise
  let vnow = 0
  const now = () => (SHOT ? vnow : performance.now())

  function layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = window.innerWidth
    const h = window.innerHeight
    cv.width = Math.round(w * dpr)
    cv.height = Math.round(h * dpr)
    cv.style.width = w + 'px'
    cv.style.height = h + 'px'
    const old = L
    L = layoutFor(w, h, dpr)
    if (SHOT === 'og') {
      // the og image: the scene moves right to leave the left third for the name
      const d = 0.11 * w
      L = { ...L, cx: L.cx + d, mug: { ...L.mug, x: L.mug.x + d }, pad: { ...L.pad, x: L.pad.x + d } }
    }
    desk = bakeDesk(L)
    mug = bakeMug(L)
    pad = bakePad(L)
    art = bakeStamp(L, words)
    shRest = bakePaperShadow(L, 0.5 * L.U)
    shHeld = bakePaperShadow(L, 0.9 * L.U)
    if (!old) {
      top = makeSheet()
      next = makeSheet()
    } else if (old.PW !== L.PW || old.dpr !== L.dpr) {
      // a resize: the same two memos (a friend's ?w= memo, the opener) re-baked at the new size, never re-dealt
      top.cv = bake(top)
      next.cv = bake(next)
    }
    if (!old || old.PW !== L.PW || old.dpr !== L.dpr) stack = [1, 2, 3].map((k) => ({ cv: blankSheet(L.PW, L.PH, L.dpr, SEED + 900 + k), rot: rr(rng(SEED + k), -1.5, 1.5) * DEG }))
  }

  // ---------- geometry ----------
  const paperAt = (): { x: number; y: number; ang: number } => {
    const dx = held ? held.x - held.sx : 0
    const dy = held ? held.y - held.sy : 0
    return { x: L.cx + dx, y: L.cy + dy, ang: top.rot + clamp(0.045 * dx, -14, 14) * DEG }
  }
  /** the stamp's footprint for a pointer, kept over the paper so every strike lands on it */
  function footprint(px: number, py: number, touch: boolean, P = paperAt()): [number, number] {
    const fx = px - (touch ? 0.6 * L.U : 0)
    const fy = py - (touch ? 2.6 * L.U : 0)
    const c = Math.cos(-P.ang)
    const s = Math.sin(-P.ang)
    let lx = (fx - P.x) * c - (fy - P.y) * s
    let ly = (fx - P.x) * s + (fy - P.y) * c
    lx = clamp(lx, -L.PW / 2 + 2.6 * L.U, L.PW / 2 - 2.6 * L.U)
    ly = clamp(ly, -L.PH / 2 + 1.8 * L.U, L.PH / 2 - 1.8 * L.U)
    const c2 = Math.cos(P.ang)
    const s2 = Math.sin(P.ang)
    return [P.x + lx * c2 - ly * s2, P.y + lx * s2 + ly * c2]
  }
  const verdictFor = (dx: number, vx: number): Verdict => {
    const U = L.U
    const ok = dx > 2.5 * U || vx > 600
    const no = dx < -2.5 * U || vx < -600
    if (ok && no) return vx > 0 ? 'ok' : 'no'
    return ok ? 'ok' : no ? 'no' : 'seen'
  }
  function setLabel(v: Verdict, tm: number) {
    if (v === label) return
    labelFrom = label
    label = v
    flipT = tm
    if (!SHOT) {
      sfx.tick()
      haptic(4)
    }
  }

  // ---------- events ----------
  function down(x: number, y: number, id: number, touch: boolean, tm: number) {
    if (held) return
    if (st && !st.contacted) contact(st)
    held = { id, touch, sx: x, sy: y, x, y, t0: tm, samples: [[tm, x, y]], maxD: 0 }
    liftT = tm
    if (!SHOT) {
      sfx.unlock()
      sfx.lift()
      haptic(6)
    }
    if (first) {
      first = false
      cb.onFirst()
    }
    label = 'seen'
    flipT = -1e9
    st = null
  }
  function move(x: number, y: number, tm: number) {
    if (!held) return
    held.x = x
    held.y = y
    held.maxD = Math.max(held.maxD, Math.hypot(x - held.sx, y - held.sy))
    held.samples.push([tm, x, y])
    while (held.samples.length > 2 && tm - held.samples[0][0] > 100) held.samples.shift()
    setLabel(verdictFor(x - held.sx, 0), tm)
  }
  function up(tm: number) {
    if (!held) return
    const h = held
    const s0 = h.samples.find((s) => tm - s[0] <= 80) ?? h.samples[0]
    const dtv = Math.max(16, tm - s0[0]) / 1000
    const vx = (h.x - s0[1]) / dtv
    const vy = (h.y - s0[2]) / dtv
    const v = verdictFor(h.x - h.sx, vx)
    setLabel(v, tm)
    const P = paperAt()
    const [fx, fy] = footprint(h.x, h.y, h.touch, P)
    const [ux, uy] = DIR[v]
    st = { t: tm, fx, fy, v, sheet: top, px: P.x, py: P.y, ang: P.ang, vx, vy, contacted: false, heavy: Math.atan2(uy, ux), n: strikes, tap: h.maxD < 0.5 * L.U }
    held = null
  }
  /** 朕已阅: one 已阅 strike in thirty, at random (the lead's rule at the gate; replaces the spec's 100-lifetime gate) */
  const royalRoll = rng(SEED * 13 + 99)
  const isRoyal = (s: Strike) => s.v === 'seen' && (Q.get('royal') === '1' || (!SHOT && royalRoll() < 1 / 30))
  function contact(s: Strike) {
    s.contacted = true
    const U = L.U
    const { dpr } = L
    // the impression, drawn into the paper at minus the paper's angle, give or take 4 degrees
    const r = rng(SEED * 977 + s.n * 131 + 7)
    const jit = rr(r, -4, 4) * DEG
    const markAng = -s.ang + jit
    const royal = isRoyal(s)
    const mk = royal ? strike('royal', royalWord, U * dpr, SEED * 1000 + s.n, s.heavy - jit) : strike(s.v, words[s.v], U * dpr, SEED * 1000 + s.n, s.heavy - jit)
    const c = Math.cos(-s.ang)
    const sn = Math.sin(-s.ang)
    const lx = (s.fx - s.px) * c - (s.fy - s.py) * sn + L.PW / 2
    const ly = (s.fx - s.px) * sn + (s.fy - s.py) * c + L.PH / 2
    const pc = s.sheet.cv.getContext('2d')!
    pc.save()
    pc.translate(lx * dpr, ly * dpr)
    pc.rotate(markAng)
    pc.globalCompositeOperation = 'multiply'
    pc.drawImage(mk.ink, -mk.ink.width / 2, -mk.ink.height / 2)
    pc.restore()
    // props hop, tea ripples
    contactT = s.t + T_CONTACT
    // twice the spec's 0.14 / 0.20 U (the lead's gate: the hop read too small at 390 px)
    contactAmp = (s.v === 'no' ? 0.4 : 0.28) * U * (reduced ? 0.5 : 1)
    ripples.push(contactT)
    while (ripples.length > 4) ripples.shift()
    // the paper leaves from 150 ms; the next memo is live now
    const [ux, uy] = DIR[s.v]
    const sp = Math.hypot(s.vx, s.vy)
    const along = (s.vx * ux + s.vy * uy) / (sp || 1)
    const [vx, vy] = sp > 400 && along > 0.3 ? [s.vx, s.vy] : [ux * 1400, uy * 1400]
    flights.push({
      sheet: s.sheet,
      t: s.t + T_FLY,
      x: s.px,
      y: s.py,
      ang: s.ang,
      vx,
      vy,
      vr: 0.2 * vx * DEG,
      side: s.v === 'ok' ? 'right' : s.v === 'no' ? 'left' : 'top',
      shine: { mark: mk, lx: lx - L.PW / 2, ly: ly - L.PH / 2, la: markAng, t: contactT },
    })
    while (flights.length > 3) land(flights.shift()!)
    lastStamped = { sheet: s.sheet, x: s.px, y: s.py, ang: s.ang, lx, ly, markAng }
    top = next
    next = makeSheet()
    strikes++
    counts[s.v]++
    if (!SHOT) {
      sfx.thunk(s.v, sp > 1500 ? 1 : 0.85)
      sfx.fwip(Math.hypot(vx, vy), (T_FLY - T_CONTACT) / 1000)
      haptic(s.v === 'no' ? [22, 30, 12] : 22)
    }
    cb.onStrike({ v: s.v, counts: { ...counts }, memo: s.sheet.memo, sheet: s.sheet.id, tap: s.tap ? 1 : 0, royal })
  }
  /** where a sheet's sliver goes (the same numbers whether it has landed yet or not) */
  function sliverFor(sheet: Sheet): Sliver {
    const r = rng(sheet.seed + 5)
    // a sliver 0.5 to 0.9 U wide; turned at most 2 degrees, or a full-height sheet's edge would swing in by 20 px
    return { sheet, ang: rr(r, -2, 2) * DEG, vis: rr(r, 0.5, 0.9) * L.U, along: rr(r, 0.25, 0.75) }
  }
  function land(f: Flight) {
    const p = piles[f.side]
    p.push(sliverFor(f.sheet))
    if (p.length > 3) p.shift()
  }

  // ---------- frame ----------
  function step(tm: number) {
    if (st && !st.contacted && tm - st.t >= T_CONTACT) contact(st)
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i]
      const dt = Math.max(0, tm - f.t) / 1000
      const x = f.x + f.vx * dt
      const y = f.y + f.vy * dt
      const R2 = Math.hypot(L.PW, L.PH) / 2
      if (x < -R2 || x > L.w + R2 || y < -R2 || y > L.h + R2) {
        flights.splice(i, 1)
        land(f)
      }
    }
  }

  /** props displacement: an impulse on a 9 Hz spring with damping ratio 0.35, normalised to peak 1 */
  const W0 = 2 * Math.PI * 9
  const ZETA = 0.35
  const WD = W0 * Math.sqrt(1 - ZETA * ZETA)
  const TPK = Math.atan(WD / (ZETA * W0)) / WD
  const PEAK = Math.exp(-ZETA * W0 * TPK) * Math.sin(WD * TPK)
  const spring = (ms: number) => (ms < 0 ? 0 : (Math.exp((-ZETA * W0 * ms) / 1000) * Math.sin((WD * ms) / 1000)) / PEAK)

  function drawSheet(c: CanvasRenderingContext2D, sh: Sheet | { cv: HTMLCanvasElement }, x: number, y: number, ang: number, lift: number, alpha = 1) {
    const { PW, PH, U, dpr } = L
    // shadow: rest blur 0.5 U, offset (0.2, 0.3) U, alpha 0.42; held blur 0.9 U, offset (0.45, 0.65) U, alpha 0.34
    const ox = lerp(0.2, 0.45, lift) * U
    const oy = lerp(0.3, 0.65, lift) * U
    c.save()
    c.translate(x + ox, y + oy)
    c.rotate(ang)
    c.globalAlpha = alpha * lerp(0.42, 0.34, lift) * (1 - lift)
    if (lift < 1) c.drawImage(shRest, -shRest.width / dpr / 2, -shRest.height / dpr / 2, shRest.width / dpr, shRest.height / dpr)
    c.globalAlpha = alpha * lerp(0.42, 0.34, lift) * lift
    if (lift > 0) c.drawImage(shHeld, -shHeld.width / dpr / 2, -shHeld.height / dpr / 2, shHeld.width / dpr, shHeld.height / dpr)
    c.restore()
    c.save()
    c.translate(x, y)
    c.rotate(ang)
    c.globalAlpha = alpha
    c.drawImage(sh.cv, -PW / 2, -PH / 2, PW, PH)
    c.restore()
  }

  function drawPiles(c: CanvasRenderingContext2D) {
    const { PW, PH, w, h } = L
    for (const side of ['left', 'right', 'top'] as const)
      for (const s of piles[side]) {
        let x: number
        let y: number
        if (side === 'left') {
          x = s.vis - PW / 2
          y = h * lerp(0.3, 0.7, s.along)
        } else if (side === 'right') {
          x = w - s.vis + PW / 2
          y = h * lerp(0.3, 0.7, s.along)
        } else {
          x = w * lerp(0.25, 0.75, s.along)
          y = s.vis - PH / 2
        }
        drawSheet(c, s.sheet, x, y, s.ang, 0)
      }
  }

  function drawProps(c: CanvasRenderingContext2D, tm: number) {
    const { U, dpr } = L
    const k = spring(tm - contactT) * contactAmp
    const hop = Math.max(0, k / (0.3 * U))
    const dxp = -0.55 * k
    const dyp = -0.83 * k
    // ink pad
    const P = L.pad
    const sx = P.x + 0.2 * U + 0.25 * U * hop
    const sy = P.y + 0.3 * U + 0.35 * U * hop
    c.globalAlpha = 1 - 0.25 * hop
    c.drawImage(pad.shadow, sx - pad.shadow.width / dpr / 2, sy - pad.shadow.height / dpr / 2, pad.shadow.width / dpr, pad.shadow.height / dpr)
    c.globalAlpha = 1
    const ps = 1 + 0.02 * hop
    c.drawImage(pad.body, P.x + dxp - (pad.body.width / dpr / 2) * ps, P.y + dyp - (pad.body.height / dpr / 2) * ps, (pad.body.width / dpr) * ps, (pad.body.height / dpr) * ps)
    // mug
    const M = L.mug
    const mx = M.x + 0.25 * U + 0.3 * U * hop
    const my = M.y + 0.35 * U + 0.42 * U * hop
    c.globalAlpha = 1 - 0.3 * hop
    c.drawImage(mug.shadow, mx - mug.shadow.width / dpr / 2, my - mug.shadow.height / dpr / 2, mug.shadow.width / dpr, mug.shadow.height / dpr)
    c.globalAlpha = 1
    const ms = 1 + 0.035 * hop
    const bx = M.x + dxp * 1.1
    const by = M.y + dyp * 1.1
    c.drawImage(mug.body, bx - (mug.body.width / dpr / 2) * ms, by - (mug.body.height / dpr / 2) * ms, (mug.body.width / dpr) * ms, (mug.body.height / dpr) * ms)
    // tea: ripples (two rings per strike) and a slosh line opposite the hop
    const tr = mug.tea * ms
    const tx = bx + M.r * 0.03
    const ty = by + M.r * 0.04
    c.save()
    c.beginPath()
    c.arc(tx, ty, tr, 0, Math.PI * 2)
    c.clip()
    for (const r0 of ripples) {
      for (const lag of [0, 90]) {
        const a = (tm - r0 - lag) / 420
        if (a < 0 || a > 1) continue
        const rad = 0.4 * U + 1.8 * U * easeOutCubic(a)
        c.strokeStyle = `rgba(255,228,190,${0.35 * (1 - a)})`
        c.lineWidth = 1.2
        c.beginPath()
        c.arc(tx, ty, rad, 0, Math.PI * 2)
        c.stroke()
        c.strokeStyle = `rgba(30,10,0,${0.3 * (1 - a)})`
        c.beginPath()
        c.arc(tx + 0.6, ty + 0.8, rad + 1.2, 0, Math.PI * 2)
        c.stroke()
      }
    }
    // slosh: the tea lags the mug by a beat, so it rides up the wall on the far side (bright) and pulls off the near side (dark)
    const lag = spring(tm - contactT - 35) * contactAmp
    const sl = Math.min(1, Math.abs(lag) / (0.2 * U))
    if (sl > 0.03) {
      const sgn = Math.sign(lag)
      const ox = 0.55 * lag * 1.4
      const oy = 0.83 * lag * 1.4
      c.lineCap = 'round'
      c.strokeStyle = `rgba(255,228,188,${0.42 * sl})`
      c.lineWidth = 2.2
      c.beginPath()
      c.arc(tx + ox, ty + oy, tr - 1.6, sgn > 0 ? Math.PI * 0.05 : Math.PI * 1.05, sgn > 0 ? Math.PI * 0.6 : Math.PI * 1.6)
      c.stroke()
      c.strokeStyle = `rgba(25,8,0,${0.38 * sl})`
      c.lineWidth = 3
      c.beginPath()
      c.arc(tx + ox, ty + oy, tr + 0.5, sgn > 0 ? Math.PI * 1.05 : Math.PI * 0.05, sgn > 0 ? Math.PI * 1.6 : Math.PI * 0.6)
      c.stroke()
    }
    c.restore()
  }

  function drawStamp(c: CanvasRenderingContext2D, tm: number) {
    const { U, dpr } = L
    let fx: number
    let fy: number
    let z = 1
    let k = 1
    let a = 1
    if (held) {
      ;[fx, fy] = footprint(held.x, held.y, held.touch)
    } else if (st) {
      fx = st.fx
      fy = st.fy
      const e = tm - st.t
      if (e < T_CONTACT) z = 1 - easeInQuad(e / T_CONTACT)
      else if (e < T_HOLD) {
        z = 0
        k = 0.97
      } else if (e < T_LIFTED) z = easeOutCubic((e - T_HOLD) / (T_LIFTED - T_HOLD))
      else z = 1
      if (e > T_LIFTED) a = 1 - clamp01((e - T_LIFTED) / (T_GONE - T_LIFTED))
      if (a <= 0) return
    } else return
    if (k === 1) k = 1 + 0.12 * z
    // shadow: the block's silhouette, offset (0.9, 1.2) U x z, blur 0.15 U + 0.55 U x z
    const zi = clamp(z * 4, 0, 4)
    const i0 = Math.floor(zi)
    const i1 = Math.min(4, i0 + 1)
    const f = zi - i0
    const sx = fx + 0.9 * U * z
    const sy = fy + 1.2 * U * z
    for (const [i, wgt] of [
      [i0, 1 - f],
      [i1, f],
    ] as const) {
      if (wgt <= 0) continue
      const sp = art.shadows[i]
      c.globalAlpha = a * wgt * lerp(0.5, 0.3, z)
      c.drawImage(sp, sx - sp.width / dpr / 2, sy - sp.height / dpr / 2, sp.width / dpr, sp.height / dpr)
    }
    c.globalAlpha = a
    // the sprite: anchor on the footprint, raised by z, baked at the raised size
    const sc = k / 1.12 / dpr
    const ax = fx
    const ay = fy - LIFT_U * U * z
    c.save()
    c.translate(ax, ay)
    c.scale(sc, sc)
    c.drawImage(art.sprite, -art.ax, -art.ay)
    // the label flips when the word changes (110 ms, swapping at the middle)
    const ft = (tm - flipT) / 110
    const word = ft < 0.5 ? labelFrom : label
    const fl = ft >= 1 ? 1 : Math.abs(Math.cos(Math.PI * clamp01(ft)))
    const lb = art.label
    c.translate(lb.x + lb.w / 2, lb.y)
    c.scale(fl, 1)
    c.drawImage(art.labels[word], -lb.w / 2, 0)
    c.restore()
    c.globalAlpha = 1
  }

  function render(tm: number) {
    step(tm)
    const { dpr, cx, cy, U } = L
    const c = ctx
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.drawImage(desk, 0, 0)
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawPiles(c)
    drawProps(c, tm)
    // the stack: three plain sheets and the next memo, each a little lower right
    for (let k = 3; k >= 1; k--) drawSheet(c, stack[k - 1], cx + (k + 1) * 0.1 * U, cy + (k + 1) * 0.14 * U, stack[k - 1].rot, 0)
    drawSheet(c, next, cx + 0.1 * U, cy + 0.14 * U, next.rot, 0)
    // the top memo, lifted while held
    const P = paperAt()
    const lift = held ? clamp01((tm - liftT) / 60) : 0
    drawSheet(c, top, P.x, P.y, P.ang, held ? Math.max(lift, 0.999) : 0)
    // papers in flight, with their wet shine
    for (const f of flights) {
      const dt = Math.max(0, tm - f.t) / 1000
      const x = f.x + f.vx * dt
      const y = f.y + f.vy * dt
      const ang = f.ang + f.vr * dt
      const fl = clamp01(dt / 0.12)
      drawSheet(c, f.sheet, x, y, ang, fl)
      if (f.shine) {
        const e = (tm - f.shine.t) / T_SHINE
        if (e >= 1) f.shine = null
        else if (e >= 0) {
          c.save()
          c.translate(x, y)
          c.rotate(ang)
          c.translate(f.shine.lx, f.shine.ly)
          c.rotate(f.shine.la)
          c.globalAlpha = 1 - easeOutCubic(e)
          const m = f.shine.mark.shine
          c.drawImage(m, -m.width / dpr / 2 - 0.5, -m.height / dpr / 2 - 0.7, m.width / dpr, m.height / dpr)
          c.restore()
        }
      }
    }
    drawStamp(c, tm)
  }

  // ---------- loop: runs while anything moves, stops 3 s after ----------
  let raf = 0
  let quietSince = 0
  const busy = () => !!held || !!st || flights.length > 0 || now() - contactT < 1200
  function frame() {
    raf = 0
    const tm = now()
    render(tm)
    if (busy()) quietSince = tm
    if (tm - quietSince < 3000) raf = requestAnimationFrame(frame)
    if (st && st.contacted && tm - st.t > T_GONE) st = null
  }
  const wake = () => {
    quietSince = now()
    if (!raf && !document.hidden) raf = requestAnimationFrame(frame)
  }

  // ---------- input ----------
  const pd = (e: PointerEvent) => {
    if (SHOT) return
    if (e.button > 0) return
    cv.setPointerCapture?.(e.pointerId)
    down(e.clientX, e.clientY, e.pointerId, e.pointerType !== 'mouse', performance.now())
    render(now())
    wake()
  }
  const pm = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return
    for (const ce of e.getCoalescedEvents?.() ?? [e]) move(ce.clientX, ce.clientY, performance.now())
    wake()
  }
  const pu = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return
    move(e.clientX, e.clientY, performance.now())
    up(performance.now())
    wake()
  }
  const onVis = () => {
    if (document.hidden) {
      cancelAnimationFrame(raf)
      raf = 0
    } else wake()
  }
  const onResize = () => {
    layout()
    render(now())
  }

  layout()
  cv.addEventListener('pointerdown', pd)
  cv.addEventListener('pointermove', pm)
  cv.addEventListener('pointerup', pu)
  cv.addEventListener('pointercancel', pu)
  window.addEventListener('resize', onResize)
  document.addEventListener('visibilitychange', onVis)

  if (SHOT) runShot()
  else wake()

  // ---------- scripted shots (?shot=), on the virtual clock ----------
  function runShot() {
    const U = L.U
    // a touch that puts the stamp over the approval box: footprint + (0.6, 2.6) U
    const bx = L.cx - L.PW / 2 + 14 * U
    const by = L.cy - L.PH / 2 + 19.2 * U
    const tx = bx + 0.6 * U
    const ty = by + 2.6 * U
    const drag = (dxU: number, t0: number) => {
      vnow = t0
      down(tx, ty, 1, true, t0)
      for (let i = 1; i <= 12; i++) move(tx + (dxU * U * i) / 12, ty, t0 + i * 25)
      vnow = t0 + 400
    }
    if (SHOT === 'hover') {
      drag(4, 1000)
      render(vnow)
    } else if (SHOT === 'hit') {
      drag(4, 1000)
      // hold still a moment, so the release is slow: the paper will leave at 1,400 px/s
      move(tx + 4 * U, ty, 1500)
      up(1600)
      vnow = 1600 + 90
      render(vnow)
    } else if (SHOT === 'og' || SHOT === 'slosh') {
      // og: 取消周一, denied, the stamp lifting off it (160 ms after release); slosh: the tea 120 ms after contact
      drag(-4, 1000)
      move(tx - 4 * U, ty, 1500)
      up(1600)
      vnow = SHOT === 'og' ? 1600 + 160 : 1600 + 70 + 120
      render(vnow)
    } else if (SHOT === 'card') {
      // a short session: mostly taps (已阅), one approval, denials last, so the picture carries a 驳回
      let t0 = 1000
      for (const dxU of [0, 0, 4, 0, 0, -4, 0, -4]) {
        drag(dxU, t0)
        move(tx + dxU * U, ty, t0 + 400)
        up(t0 + 500)
        step(t0 + 600)
        t0 += 700
      }
      vnow = t0 + 3000
      render(vnow)
    } else if (SHOT === 'marks') renderMarks()
    else render(0)
  }

  /** `marks`: a test sheet, six impressions (each die twice, different seeds and swipe directions), each device pixel of the bake shown 2 x 2 CSS px (4 screenshot px at DSF 2) */
  function renderMarks() {
    const { U, dpr, w, h } = L
    const sheet = blankSheet(L.PW, L.PH, dpr, 77)
    const pc = sheet.getContext('2d')!
    const order: Verdict[] = ['seen', 'ok', 'no', 'no', 'seen', 'ok']
    const heav = [0, Math.PI, -Math.PI / 2, Math.PI, 0.3, 0]
    let lastMark: Mark | null = null
    const pos: [number, number, number][] = []
    order.forEach((v, i) => {
      const col = i % 2
      const row = Math.floor(i / 2)
      const x = L.PW / 2 + (col ? 2.65 : -2.65) * U
      const y = 8 * U + row * 3.35 * U
      const ang = (i % 3 === 0 ? -1 : 1) * (1 + i) * DEG
      // ?royal=1: the fifth is the 朕已阅 die
      const mk = i === 4 && Q.has('royal') ? strike('royal', royalWord, U * dpr, 7000 + i * 37, heav[i]) : strike(v, words[v], U * dpr, 7000 + i * 37, heav[i])
      pc.save()
      pc.translate(x * dpr, y * dpr)
      pc.rotate(ang)
      pc.globalCompositeOperation = 'multiply'
      pc.drawImage(mk.ink, -mk.ink.width / 2, -mk.ink.height / 2)
      pc.restore()
      lastMark = mk
      pos.push([x, y, ang])
    })
    const Z = 2
    const c = ctx
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.fillStyle = '#4A2F1E'
    c.fillRect(0, 0, cv.width, cv.height)
    c.drawImage(desk, 0, 0)
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    // centre the grid: paper x = PW/2, y = 8 U + 3.35 U (middle row)
    const ox = w / 2 - (L.PW / 2) * Z
    const oy = h / 2 - (8 + 3.35) * U * Z
    c.imageSmoothingEnabled = false
    c.drawImage(sheet, ox, oy, L.PW * Z, L.PH * Z)
    // wet shine on the newest (100 ms after contact)
    const [x, y, ang] = pos[5]
    const m = lastMark!.shine
    c.save()
    c.translate(ox + x * Z, oy + y * Z)
    c.rotate(ang)
    c.globalAlpha = 1 - easeOutCubic(100 / T_SHINE)
    c.drawImage(m, (-m.width / dpr / 2 - 0.5) * Z, (-m.height / dpr / 2 - 0.7) * Z, (m.width / dpr) * Z, (m.height / dpr) * Z)
    c.restore()
    c.imageSmoothingEnabled = true
  }

  /** the card's picture: the last stamped paper on the desk at its angle, no stamp */
  function snapshot(): HTMLCanvasElement | null {
    const s = lastStamped
    if (!s) return null
    const { dpr, PW, PH, U } = L
    // framed for the card's picture window (about 2.2 : 1), tight on the mark in the 领导意见 box: the mark is the hero
    const H = Math.round(7.2 * U)
    const W = Math.round(2.2 * H)
    const out = document.createElement('canvas')
    out.width = W * dpr
    out.height = H * dpr
    const c = out.getContext('2d')!
    // the desk, scaled to cover
    const k = Math.max(W / L.w, H / L.h)
    c.drawImage(desk, 0, 0, desk.width, desk.height, (W - L.w * k) * dpr * 0.5, (H - L.h * k) * dpr * 0.5, L.w * k * dpr, L.h * k * dpr)
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    // the paper at its angle, placed so the mark sits a little below the centre (the box's label shows above it)
    const mx = s.lx - PW / 2
    const my = s.ly - PH / 2 - 0.5 * U
    const ca = Math.cos(s.ang)
    const sa = Math.sin(s.ang)
    drawSheet(c, s.sheet, W / 2 - (mx * ca - my * sa), H / 2 - (mx * sa + my * ca), s.ang, 0)
    return out
  }

  const edgePoint = (side: Flight['side'], s: Sliver): readonly [number, number] => {
    const { w, h } = L
    if (side === 'left') return [s.vis, h * lerp(0.3, 0.7, s.along)]
    if (side === 'right') return [w - s.vis, h * lerp(0.3, 0.7, s.along)]
    return [w * lerp(0.25, 0.75, s.along), s.vis]
  }
  /** the sliver's spot; while the paper is still flying, the spot it is flying to (the portal bubble waits there) */
  function sliverAt(id: number): readonly [number, number] | null {
    for (const side of ['left', 'right', 'top'] as const) {
      const s = piles[side].find((p) => p.sheet.id === id)
      if (s) return edgePoint(side, s)
    }
    const f = flights.find((fl) => fl.sheet.id === id)
    return f ? edgePoint(f.side, sliverFor(f.sheet)) : null
  }

  return {
    dispose() {
      cancelAnimationFrame(raf)
      cv.removeEventListener('pointerdown', pd)
      cv.removeEventListener('pointermove', pm)
      cv.removeEventListener('pointerup', pu)
      cv.removeEventListener('pointercancel', pu)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVis)
    },
    snapshot,
    counts: () => ({ ...counts }),
    sliverAt,
  }
}
