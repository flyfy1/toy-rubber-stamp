// The stamp's sounds (spec 4), synthesised live with the repo's AudioEngine: no audio files.
import { audio } from '../engine/AudioEngine'
import type { Verdict } from './ink'

const j = (pct: number) => 1 + (Math.random() * 2 - 1) * pct

/** pointerdown: the stamp leaves the pad, a tacky "tchk" */
export function lift() {
  const p = j(0.06)
  audio.noise({ dur: 0.012, gain: 0.06, filter: 'bandpass', freq: 2200 * p, q: 3, attack: 0.001 })
  audio.noise({ dur: 0.03, gain: 0.02, filter: 'bandpass', freq: 1800 * p, q: 2, delay: 0.012 })
}

/** contact: body, desk and a slap; 驳回 adds a second slap 18 ms later. The mug rattles 20 ms after. */
export function thunk(v: Verdict, force = 0.9) {
  const p = j(0.03)
  audio.tone({ freq: 105 * p, freqEnd: 78 * p, dur: 0.11, gain: 0.3 * force, attack: 0.002 })
  audio.tone({ freq: 58 * p, dur: 0.16, gain: 0.14, attack: 0.003 })
  audio.noise({ dur: 0.004 + 0.02, gain: 0.2, filter: 'lowpass', freq: 1400, attack: 0.0008 })
  if (v === 'no') audio.noise({ dur: 0.02, gain: 0.08, filter: 'lowpass', freq: 1400, attack: 0.0008, delay: 0.018 })
  audio.tone({ freq: 2150 * j(0.01), dur: 0.06, gain: 0.025, delay: 0.02, attack: 0.001 })
  audio.tone({ freq: 3480 * j(0.01), dur: 0.06, gain: 0.025, delay: 0.02, attack: 0.001 })
}

/** the label flips to a new word */
export function tick() {
  audio.noise({ dur: 0.003 + 0.01, gain: 0.04, filter: 'bandpass', freq: 4000, q: 2, attack: 0.0005 })
}

/** the paper leaves: noise swept 700 to 2,600 Hz in 140 ms */
export function fwip(speed: number, delay = 0) {
  const g = 0.05 + 0.05 * Math.min(1, speed / 2500)
  audio.noise({ dur: 0.14, gain: g, filter: 'bandpass', freq: 700, freqEnd: 2600, q: 1.5, attack: 0.01, delay })
}

export const unlock = () => audio.unlock()
