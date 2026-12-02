import { useEffect, useRef, useState } from 'react'
import { MoreMenu } from './components/MoreMenu'
import { Hint } from './components/Hint'
import { applyMeta, t } from './i18n'
import { live, parseWords, stats, syncWordsToUrl, wordsFromUrl } from './share'
import { startGame, type Counts, type GameApi } from './game'
import { layoutFor } from './stamp/layout'

const Q = new URLSearchParams(location.search)
const SHOT = Q.get('shot') || ''
/** shots that show the interface (the lead checks nothing sits under the input or the pills) */
const UI = !SHOT || SHOT === 'fresh' || SHOT === 'hover' || SHOT === 'hit'

/** the hint sits in the gap between the paper and the ink pad (the shared bottom position is where the pad is) */
const hintTop = () => {
  const L = layoutFor(window.innerWidth, window.innerHeight, 1)
  return Math.round(L.cy + L.PH / 2 + 0.9 * L.U)
}

export default function App() {
  const ref = useRef<HTMLCanvasElement>(null)
  const api = useRef<GameApi | null>(null)
  const urlTimer = useRef<number | undefined>(undefined)
  const [touched, setTouched] = useState(false)
  const [initial] = useState(() => wordsFromUrl(28))
  const [text, setText] = useState(() => initial.join(', '))
  const [counts, setCounts] = useState<Counts>({ seen: 0, ok: 0, no: 0 })
  const [card, setCard] = useState('')

  useEffect(() => {
    applyMeta('stamp')
    const g = startGame(
      ref.current!,
      {
        onFirst() {
          setTouched(true)
        },
        onStrike(_v, c) {
          setCounts(c)
        },
      },
      initial,
    )
    api.current = g
    // the share button's card: live numbers and the last stamped memo (stampDoc reads {n, s, o, x, v}; v is the ?w= memo's verdict, phase 2)
    stats.words = initial
    live.data = () => {
      const c = g.counts()
      return { n: c.seen + c.ok + c.no, s: c.seen, o: c.ok, x: c.no, v: 0 }
    }
    live.snap = () => g.snapshot()
    if (SHOT === 'card') {
      // the card still: the stamped memo in the 批阅日报 (falls back to the default card until cards.ts has stampDoc)
      import('./card').then(async (m) => {
        const snap = g.snapshot()
        const c = g.counts()
        const cd = await m.makeCard('stamp', { snap, data: { n: c.seen + c.ok + c.no, s: c.seen, o: c.ok, x: c.no, v: 0 } })
        setCard(cd.url)
      })
    }
    return () => g.dispose()
  }, [initial])

  const onText = (value: string) => {
    setText(value)
    const words = parseWords(value, 28)
    stats.words = words
    window.clearTimeout(urlTimer.current)
    urlTimer.current = window.setTimeout(() => syncWordsToUrl(words), 300)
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
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => onText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="fixed left-1/2 top-3 z-20 w-80 max-w-[86vw] -translate-x-1/2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-center text-base text-white placeholder-white/45 placeholder:text-sm outline-none backdrop-blur-md focus:border-white/40 focus:bg-white/20"
          />
          <div className="pointer-events-none fixed inset-x-0 top-[55px] z-10 flex justify-center select-none">
            <span className="rounded-[3px] bg-[#FBFAF5]/88 px-2 py-[3px] text-[12px] font-medium tabular-nums leading-none tracking-wide text-[#2B2A28]/80 shadow-[0_2px_6px_rgba(20,10,4,.35)]">
              {t('stamp_count', counts)}
            </span>
          </div>
          {(!SHOT || Q.has('hint')) && <Hint text={t('hint_stamp')} hidden={touched} top={hintTop()} />}
          <MoreMenu current="stamp" />
        </>
      )}
      {card && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#1A110B] p-3">
          <img src={card} alt="" className="max-h-full max-w-full rounded-xl shadow-2xl" />
        </div>
      )}
    </>
  )
}
