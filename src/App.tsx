import { useEffect, useRef, useState } from 'react'
import { MoreMenu } from './components/MoreMenu'
import { Hint } from './components/Hint'
import { applyMeta, t, type Key } from './i18n'
import { act, startAnalytics, track } from './analytics'
import { arrive, live, offer, parseWords, sharePeak, stats, syncWordsToUrl, trackLanding, wordsFromUrl } from './share'
import { STAMP_MEMOS, startGame, type Counts, type GameApi, type StrikeInfo } from './game'
import { layoutFor } from './stamp/layout'

const Q = new URLSearchParams(location.search)
const SHOT = Q.get('shot') || ''
/** shots that show the interface (the lead checks nothing sits under the input or the pills) */
const UI = !SHOT || SHOT === 'fresh' || SHOT === 'hover' || SHOT === 'hit'
const MAX = 28

/** the hint sits in the gap between the paper and the ink pad (the shared bottom position is where the pad is) */
const hintTop = () => {
  const L = layoutFor(window.innerWidth, window.innerHeight, 1)
  return Math.round(L.cy + L.PH / 2 + 0.9 * L.U)
}

const num = (k: string) => {
  try {
    return Number(localStorage.getItem(k)) || 0
  } catch {
    return 0
  }
}
const save = (k: string, v: number) => {
  try {
    localStorage.setItem(k, String(v))
  } catch {
    /* storage blocked: the counts live for this visit only */
  }
}

/** memos whose approval you will regret (周五 17:55, 周末加班, 早上 6 点爬山) */
const REGRET = [1, 6, 9]
const VERDICT_N = { seen: 1, ok: 2, no: 3 } as const

type Toast = { text: string; id: number }

export default function App() {
  const ref = useRef<HTMLCanvasElement>(null)
  const api = useRef<GameApi | null>(null)
  const urlTimer = useRef<number | undefined>(undefined)
  const memoTimer = useRef<number | undefined>(undefined)
  const toastTimer = useRef<number | undefined>(undefined)
  const [touched, setTouched] = useState(false)
  // a recipient: the link's lines are the first memos on the desk
  const [initial] = useState(() => wordsFromUrl(MAX))
  const [text, setText] = useState(() => initial.join(', '))
  const [counts, setCounts] = useState<Counts>({ seen: 0, ok: 0, no: 0 })
  const [toast, setToast] = useState<Toast | null>(null)
  const [card, setCard] = useState('')
  // the friend's ?w= memo once stamped: its verdict (data v) and its picture stay the card's until the user writes their own
  const custom = useRef<{ v: number; snap: HTMLCanvasElement | null }>({ v: 0, snap: null })

  useEffect(() => {
    applyMeta('stamp')
    startAnalytics('stamp')
    stats.words = initial
    stats.n = num('stamp.n')
    stats.k = num('stamp.k')
    trackLanding({ words: initial.length })
    // a portal visit (clack's 我 note that fell off): a tag where the toast sits, under the text box and the counter
    arrive('stamp', ['top-[84px]', 'bg-[#FBFAF5] text-[#2B2A28] font-medium'])
    // session state: streaks, the toast clock, and the numbers for session_stamps
    let firstDone = false
    let run: { v: string; n: number } = { v: '', n: 0 }
    let lastToast = -1e9
    let t0 = 0
    let t1 = 0
    let sent = false
    const snap = () => custom.current.snap ?? g.snapshot()
    const say = (id: string, key: Key, n: number, force = false) => {
      const now = performance.now()
      if (!force && now - lastToast < 6000) return
      lastToast = now
      track('stamp_reaction', { id, n })
      setToast({ text: t(key), id: now })
      window.clearTimeout(toastTimer.current)
      toastTimer.current = window.setTimeout(() => setToast(null), 3200)
    }
    const peak = (c: Counts) => ({ n: c.seen + c.ok + c.no, s: c.seen, o: c.ok, x: c.no, v: custom.current.v })
    const onStrike = (s: StrikeInfo) => {
      const c = s.counts
      const n = c.seen + c.ok + c.no
      setCounts(c)
      if (SHOT) return
      const now = performance.now()
      if (!t0) t0 = now
      t1 = now
      stats.n = (stats.n ?? 0) + 1
      if (s.v === 'no') stats.k = (stats.k ?? 0) + 1
      save('stamp.n', stats.n)
      save('stamp.k', stats.k ?? 0)
      act(`stamp_${s.v}`)
      if (!firstDone) {
        firstDone = true
        track('first_stamp', { verdict: s.v, memo: s.memo >= 0 ? STAMP_MEMOS[s.memo] : 'custom', tap: s.tap })
      }
      // a friend's memo: their verdict goes on the card at once (the words stay on the card, never in GA)
      if (s.memo < 0) {
        track('custom_verdict', { verdict: s.v, i: -s.memo })
        if (s.memo === -1) {
          custom.current = { v: VERDICT_N[s.v], snap: g.snapshot() }
          sharePeak('stamp', { snap: custom.current.snap!, data: peak(c) })
        }
      } else if (n === 10) sharePeak('stamp', { snap: snap(), data: peak(c) })
      else if (n === 25 || n === 50 || n === 100) sharePeak('stamp', { snap: snap(), data: peak(c) }, true)
      // streaks
      run = run.v === s.v ? { v: s.v, n: run.n + 1 } : { v: s.v, n: 1 }
      // reactions: one toast per 6 s at most; 朕已阅 always gets its line
      if (n === 50) say('m50', 'stamp_r_m50', n, true)
      else if (s.royal) say('royal', 'stamp_r_royal', n, true)
      else if (s.v === 'ok' && REGRET.includes(s.memo)) say('regret', 'stamp_r_regret', n)
      else if (s.v === 'no' && s.memo === 0) say('mon_no', 'stamp_r_mon_no', n)
      else if (run.v === 'seen' && run.n === 8) say('skim', 'stamp_r_skim', n)
      else if (run.v === 'no' && run.n === 5) say('boss', 'stamp_r_boss', n)
      else if (run.v === 'ok' && run.n === 5) say('soft', 'stamp_r_soft', n)
      // portals: an approved leave request goes to silk's window, the cat's tins to purr's lap
      if (s.v === 'ok' && (s.memo === 3 || s.memo === 5)) offer('stamp', s.memo === 3 ? 'leave' : 'cat', () => g.sliverAt(s.sheet), 700)
    }
    const g = startGame(
      ref.current!,
      {
        onFirst() {
          setTouched(true)
          if (!SHOT) track('play_start')
        },
        onStrike,
      },
      initial,
    )
    api.current = g
    // the share button's card: live numbers and the last stamped memo (stampDoc reads {n, s, o, x, v})
    live.data = () => peak(g.counts())
    live.snap = snap
    const end = () => {
      const c = g.counts()
      const n = c.seen + c.ok + c.no
      if (sent || !n || SHOT) return
      sent = true
      track('session_stamps', { n, seen: c.seen, ok: c.ok, no: c.no, secs: Math.round((t1 - t0) / 1000) })
    }
    addEventListener('pagehide', end)
    if (SHOT === 'card') {
      // the card still: the stamped memo in the 批阅日报
      import('./card').then(async (m) => {
        const cd = await m.makeCard('stamp', { snap: g.snapshot(), data: peak(g.counts()) })
        setCard(cd.url)
      })
    }
    return () => {
      removeEventListener('pagehide', end)
      g.dispose()
    }
  }, [initial])

  const onText = (value: string) => {
    setText(value)
    // the words are now the user's own (unruled): the card goes back to the 批阅日报 (the stored peak too, quietly)
    if (custom.current.v && api.current) {
      custom.current = { v: 0, snap: null }
      const c = api.current.counts()
      if (c.seen + c.ok + c.no) sharePeak('stamp', { snap: api.current.snapshot(), data: { n: c.seen + c.ok + c.no, s: c.seen, o: c.ok, x: c.no, v: 0 } }, true)
    }
    const words = parseWords(value, MAX)
    stats.words = words
    window.clearTimeout(urlTimer.current)
    urlTimer.current = window.setTimeout(() => syncWordsToUrl(words), 300)
    window.clearTimeout(memoTimer.current)
    if (words.length) memoTimer.current = window.setTimeout(() => track('memo_written', { count: words.length }), 2000)
  }

  return (
    <>
      <canvas ref={ref} />
      {UI && (
        <>
          <input
            value={text}
            maxLength={300}
            placeholder={t('stamp_placeholder')}
            enterKeyHint="done"
            aria-label={t('stamp_placeholder')}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => onText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="fixed left-1/2 top-3 z-20 w-80 max-w-[86vw] -translate-x-1/2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-center text-base text-white placeholder-white/45 placeholder:text-sm outline-none backdrop-blur-md focus:border-white/40 focus:bg-white/20"
          />
          <div className="pointer-events-none fixed inset-x-0 top-[55px] z-10 flex justify-center select-none">
            <span key={counts.seen + counts.ok + counts.no} className="knock-bump rounded-[3px] bg-[#FBFAF5]/88 px-2 py-[3px] text-[12px] font-medium tabular-nums leading-none tracking-wide text-[#2B2A28]/80 shadow-[0_2px_6px_rgba(20,10,4,.35)]">
              {t('stamp_count', counts)}
            </span>
          </div>
          {toast && (
            <div key={toast.id} className="knock-toast pointer-events-none fixed inset-x-0 top-[84px] z-10 flex justify-center px-6 select-none">
              <span className="max-w-[300px] -rotate-1 [text-shadow:none] text-balance rounded-[3px] bg-[#FBFAF5] px-3 py-1.5 text-center text-[14px] font-medium leading-snug text-[#2B2A28] shadow-[0_4px_12px_rgba(20,10,4,.45)]">{toast.text}</span>
            </div>
          )}
          {(!SHOT || Q.has('hint')) && <Hint text={t('hint_stamp')} hidden={touched} top={hintTop()} />}
          <MoreMenu current="stamp" />
        </>
      )}
      {SHOT === 'og' && (
        <div className="pointer-events-none fixed inset-y-0 left-0 flex w-[37%] flex-col justify-center gap-3 pl-[4.5%] text-[#FBFAF5]">
          <div className="text-[56px] font-extrabold leading-none tracking-tight">{t('name_stamp')}</div>
          <div className="max-w-[17ch] text-[23px] leading-snug text-[#FBFAF5]/75">{t('hint_stamp')}</div>
          <div className="mt-2 font-mono text-[18px] text-[#E8705F]">stamp.integ.life</div>
        </div>
      )}
      {card && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#1A110B] p-3">
          <img src={card} alt="" className="max-h-full max-w-full rounded-xl shadow-2xl" />
        </div>
      )}
    </>
  )
}
