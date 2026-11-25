// Small shared helpers: seeded random, value noise, easing, maths.

export type Rng = () => number

/** mulberry32: a tiny seeded PRNG. Never Math.random, so ?seed= makes every choice repeatable. */
export function rng(seed: number): Rng {
  let a = seed >>> 0 || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const rr = (r: Rng, a: number, b: number) => a + (b - a) * r()
export const ri = (r: Rng, a: number, b: number) => Math.floor(a + (b - a + 1) * r())

/** Integer hash of (i, j, s) to 0..1. */
export function h2(i: number, j: number, s: number) {
  let n = (i * 374761393 + j * 668265263 + s * 1442695041) | 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

/** Smooth value noise, about 0..1. */
export function vnoise(x: number, y: number, s: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const fx = x - xi
  const fy = y - yi
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = h2(xi, yi, s)
  const b = h2(xi + 1, yi, s)
  const c = h2(xi, yi + 1, s)
  const d = h2(xi + 1, yi + 1, s)
  const top = a + (b - a) * sx
  return top + (c + (d - c) * sx - top) * sy
}

export function fbm(x: number, y: number, s: number, oct = 3) {
  let v = 0
  let amp = 0.5
  let norm = 0
  for (let o = 0; o < oct; o++) {
    v += amp * vnoise(x, y, s + o * 101)
    norm += amp
    x *= 2.03
    y *= 2.03
    amp *= 0.5
  }
  return v / norm
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const easeInQuad = (x: number) => x * x
export const easeOutCubic = (x: number) => 1 - (1 - x) ** 3
export const DEG = Math.PI / 180

export function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w))
  c.height = Math.max(1, Math.ceil(h))
  return c
}

export function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

export const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
