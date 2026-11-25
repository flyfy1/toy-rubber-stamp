// One unit U for every length (spec 3.1). The paper is the subject; props sit around it.
import { DEG } from './util'

export interface Layout {
  w: number
  h: number
  dpr: number
  PW: number
  PH: number
  U: number
  cx: number
  cy: number
  mug: { x: number; y: number; r: number }
  pad: { x: number; y: number; w: number; h: number; rot: number }
}

/** Height of the shared Share / More pill row (fixed bottom-3, 44 px tall) plus a gap. */
const PILL_ZONE = 12 + 44 + 8

export function layoutFor(w: number, h: number, dpr: number): Layout {
  const PW = Math.min(0.8 * w, (0.56 * h) / 1.38, 440)
  const PH = 1.38 * PW
  const U = PW / 20
  const cx = w / 2
  const cy = 0.5 * h
  // Props: the spec's screen fractions on a phone; on a wide screen they stay near the paper instead of drifting to the far edge.
  const mug = { x: Math.min(0.86 * w, cx + PW / 2 + 4.5 * U), y: Math.max(0.11 * h, 3.4 * U), r: 2.6 * U }
  const rot = 8 * DEG
  const pw = 6.4 * U
  const ph = 4.4 * U
  const halfH = Math.abs(Math.sin(rot)) * pw * 0.5 + Math.cos(rot) * ph * 0.5
  // Spec position is (0.82 w, 0.90 h); on a 412 x 915 phone that runs into the Share / More pills, so it is lifted clear of them.
  const pad = { x: Math.min(0.82 * w, cx + PW / 2 + 3.2 * U), y: Math.min(0.9 * h, h - PILL_ZONE - halfH), w: pw, h: ph, rot }
  return { w, h, dpr, PW, PH, U, cx, cy, mug, pad }
}
