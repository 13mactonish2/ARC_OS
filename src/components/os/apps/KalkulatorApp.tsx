// REDSEC v5.1 — Kalkulator (Task 37)
// The one math app of the OS: scientific calculator + graphing + algebra +
// integrals + unit conversion + electricity + live currency + LIVE STOCKS.
// Task 37 — "Graphic Calc" and "Sci Converter" are RETIRED: every tool they
// shipped is ported here, and the Desmos iframe is replaced by this native,
// offline-capable multi-curve plotter.
// Stock upgrade — click any company to open real CANDLESTICK + LINE graphs
// (OHLC candles from Yahoo Finance via /api/market) while every company's
// price is recorded EVERY SECOND into a rolling live log.
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { compile, derivative, evaluate as mathEvaluate, simplify } from 'mathjs'
import {
  Calculator as CalcIcon, LineChart, FunctionSquare, AreaChart, ArrowRightLeft, Zap, Coins,
  Delete, History, Trash2, RefreshCw, WifiOff, Loader2, Eye, EyeOff, CornerDownLeft, TrendingUp, Search, ChevronLeft,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { AppShell } from './_shared'
import { useOS } from '@/lib/os/store'
import type { AppProps } from '@/lib/os/types'

/* typed accessor for store actions (OSStore interface lacks action declarations) */
type OSApi = {
  notify: (n: { title: string; body?: string; emoji?: string; kind?: 'info' | 'success' | 'warn' | 'error' | 'voice' }) => unknown
  set: (patch: Partial<Record<string, unknown>>) => void
}
const osApi = () => useOS.getState() as unknown as OSApi

type Scope = Record<string, unknown>

/* ---------------- calc engine ---------------- */

function fmtResult(v: unknown): string {
  if (typeof v === 'number') {
    if (!isFinite(v)) return v > 0 ? '∞' : '-∞'
    return String(Number(v.toPrecision(12)))
  }
  if (v === null || v === undefined) return '0'
  try {
    const s = String(v)
    return s === 'Infinity' ? '∞' : s
  } catch {
    return '#ERR'
  }
}

function fmtX(n: number): string {
  if (!isFinite(n)) return '—'
  if (n !== 0 && (Math.abs(n) >= 1e12 || Math.abs(n) < 1e-6)) return n.toExponential(4)
  return String(Number(n.toPrecision(10)))
}

function buildScope(deg: boolean, ans: number, mem: number): Scope {
  const D = Math.PI / 180
  const scope: Scope = { Ans: ans, M: mem }
  const rad = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  }
  const degFns = {
    sin: (x: number) => Math.sin(x * D),
    cos: (x: number) => Math.cos(x * D),
    tan: (x: number) => Math.tan(x * D),
    asin: (x: number) => Math.asin(x) / D,
    acos: (x: number) => Math.acos(x) / D,
    atan: (x: number) => Math.atan(x) / D,
    sinh: (x: number) => Math.sinh(x * D),
    cosh: (x: number) => Math.cosh(x * D),
    tanh: (x: number) => Math.tanh(x * D),
  }
  const pick = deg ? degFns : rad
  for (const [k, fn] of Object.entries(pick)) {
    scope[k] = fn
    scope[`${k}D`] = fn
  }
  return scope
}

function evaluateExpr(raw: string, deg: boolean, ans: number, mem: number): unknown {
  let e = raw.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
  // percent as /100 (50% → 0.5)
  e = e.replace(/(\d|\))\s*%/g, '$1/100')
  // calculator conventions: ln → natural log, log → log10
  e = e.replace(/\bln\s*\(/g, 'log(').replace(/\blog\s*\(/g, 'log10(')
  if (deg) {
    // longest names first so sin isn't matched inside asin
    e = e.replace(/\b(asinh|acosh|atanh|sinh|cosh|tanh|asin|acos|atan|sin|cos|tan)\s*\(/g, '$1D(')
  }
  return mathEvaluate(e, buildScope(deg, ans, mem))
}

/* ---------------- Calc section ---------------- */

interface HistItem { expr: string; out: string }

function HistList({ history, onPick, className = '' }: { history: HistItem[]; onPick: (h: HistItem) => void; className?: string }) {
  return (
    <div className={`os-scroll min-h-0 overflow-y-auto px-2 py-1.5 ${className}`}>
      {history.length === 0 ? (
        <div className="px-2 py-2 text-[11px] text-slate-600">History appears here — click a row to reuse it.</div>
      ) : (
        history.map((h, i) => (
          <button
            key={`${i}-${h.expr}`}
            onClick={() => onPick(h)}
            className="flex h-8 w-full items-center justify-between rounded-md px-2 text-left hover:bg-white/5"
          >
            <span className="max-w-[58%] truncate text-[11px] text-slate-400">{h.expr}</span>
            <span className="text-xs font-medium text-sky-300">= {h.out}</span>
          </button>
        ))
      )}
    </div>
  )
}

function CalcPane({ winId }: { winId: string }) {
  const [expr, setExpr] = useState('')
  const [deg, setDeg] = useState(true)
  const [ans, setAns] = useState(0)
  const [mem, setMem] = useState(0)
  const [history, setHistory] = useState<HistItem[]>([])
  const [error, setError] = useState('')
  const [flash, setFlash] = useState(false)

  /* live preview */
  const preview = useMemo<{ ok: boolean; val: string }>(() => {
    const t = expr.trim()
    if (!t) return { ok: false, val: '' }
    try {
      const v = evaluateExpr(t, deg, ans, mem)
      if (v === undefined || (typeof v === 'number' && isNaN(v))) return { ok: false, val: '' }
      return { ok: true, val: fmtResult(v) }
    } catch {
      return { ok: false, val: '' }
    }
  }, [expr, deg, ans, mem])

  const insert = useCallback((s: string) => {
    setExpr((e) => e + s)
    setError('')
  }, [])

  const equals = useCallback(() => {
    const t = expr.trim()
    if (!t) return
    try {
      const v = evaluateExpr(t, deg, ans, mem)
      const out = fmtResult(v)
      if (out === '#ERR' || v === undefined || (typeof v === 'number' && isNaN(v))) {
        setError('Invalid expression')
        setFlash(true)
        setTimeout(() => setFlash(false), 400)
        return
      }
      const num = typeof v === 'number' ? v : Number(v)
      setAns(isFinite(num) ? num : ans)
      setHistory((h) => [{ expr: t, out }, ...h].slice(0, 50))
      setExpr(out === '∞' || out === '-∞' ? '' : out)
      setError('')
    } catch {
      setError('Invalid expression')
      setFlash(true)
      setTimeout(() => setFlash(false), 400)
    }
  }, [expr, deg, ans, mem])

  const memPlus = useCallback(() => {
    let v = mem
    if (preview.ok) {
      const n = Number(preview.val)
      if (!isNaN(n)) v = n
    }
    setMem(v)
    osApi().notify({ title: `Memory = ${fmtResult(v)}`, emoji: '🧮', kind: 'info' })
  }, [preview, mem])

  /* keyboard */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useOS.getState().focusedWin !== winId) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' && e.key !== 'Enter' && e.key !== 'Escape') return
      if (e.key === 'Enter') {
        e.preventDefault()
        equals()
      } else if (e.key === 'Escape') {
        setExpr('')
        setError('')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [equals, winId])

  const sciBtns: Array<[string, string]> = [
    ['sin', 'sin('], ['cos', 'cos('], ['tan', 'tan('], ['ln', 'ln('], ['log', 'log('],
    ['sin⁻¹', 'asin('], ['cos⁻¹', 'acos('], ['tan⁻¹', 'atan('], ['√', 'sqrt('], ['∛', 'cbrt('],
    ['π', 'pi'], ['e', 'e'], ['xʸ', '^'], ['(', '('], [')', ')'],
    ['abs', 'abs('], ['exp', 'exp('], ['x!', '!'], ['sinh', 'sinh('], ['cosh', 'cosh('],
  ]

  const mainBtns: string[] = [
    'C', '⌫', '%', '÷',
    '7', '8', '9', '×',
    '4', '5', '6', '−',
    '1', '2', '3', '+',
    '0', '.', 'Ans', '=',
  ]

  const onMain = useCallback(
    (label: string) => {
      if (label === 'C') { setExpr(''); setError(''); return }
      if (label === '⌫') { setExpr((e) => e.slice(0, -1)); return }
      if (label === '=') { equals(); return }
      if (label === 'Ans') { insert('Ans'); return }
      insert(label)
    },
    [equals, insert]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
      {/* keypad column */}
      <div className="flex min-h-0 flex-1 flex-col sm:max-w-[430px]">
        {/* display */}
        <div className={`flex-none border-b border-white/10 px-4 pb-3 pt-4 text-right transition-colors ${flash ? 'bg-rose-950/40' : ''}`}>
          <input
            value={expr}
            onChange={(e) => { setExpr(e.target.value); setError('') }}
            placeholder="0"
            aria-label="Expression"
            className="w-full bg-transparent text-right text-2xl font-semibold text-slate-100 outline-none placeholder:text-slate-600"
          />
          <div className="mt-1 h-6 text-base font-medium">
            {error ? (
              <span className="text-rose-400">{error}</span>
            ) : preview.ok ? (
              <span className="text-sky-400">= {preview.val}</span>
            ) : (
              <span className="text-slate-600">ready · {deg ? 'degrees' : 'radians'}</span>
            )}
          </div>
        </div>

        {/* mode strip */}
        <div className="flex flex-none items-center gap-1.5 border-b border-white/10 bg-[#121724] px-2 py-1.5">
          <button onClick={() => setDeg(true)} title="Degree mode"
            className={`h-7 rounded-md px-2.5 text-[11px] font-semibold transition-all ${deg ? 'bg-sky-600/80 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/12'}`}>DEG</button>
          <button onClick={() => setDeg(false)} title="Radian mode"
            className={`h-7 rounded-md px-2.5 text-[11px] font-semibold transition-all ${!deg ? 'bg-sky-600/80 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/12'}`}>RAD</button>
          <button onClick={memPlus} title="Add current result to memory"
            className="h-7 rounded-md bg-white/5 px-2.5 text-[11px] font-semibold text-slate-300 hover:bg-white/12">M+</button>
          <button onClick={() => insert('M')} title="Recall memory"
            className="h-7 rounded-md bg-white/5 px-2.5 text-[11px] font-semibold text-slate-300 hover:bg-white/12">MR</button>
          <button onClick={() => setMem(0)} disabled={mem === 0} title="Clear memory"
            className="flex h-7 items-center rounded-md bg-white/5 px-2 text-[11px] font-semibold text-rose-300 hover:bg-white/12 disabled:opacity-40">
            <Trash2 className="h-3 w-3" />
          </button>
          {mem !== 0 && (
            <span className="ml-auto rounded bg-sky-600/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">M {fmtResult(mem)}</span>
          )}
        </div>

        {/* sci pad */}
        <div className="grid flex-none grid-cols-5 gap-1 p-2 pb-0">
          {sciBtns.map(([label, ins]) => (
            <button
              key={label}
              onClick={() => insert(ins)}
              className="flex h-9 items-center justify-center rounded-md bg-white/5 text-[11px] font-medium text-slate-300 transition-all hover:bg-white/12 hover:text-white active:scale-95"
            >
              {label}
            </button>
          ))}
        </div>

        {/* main pad */}
        <div className="grid flex-1 grid-cols-4 gap-1 p-2">
          {mainBtns.map((label, i) => {
            const isEq = label === '='
            const isOp = ['÷', '×', '−', '+', '%'].includes(label)
            const isClear = label === 'C' || label === '⌫'
            return (
              <button
                key={`${label}-${i}`}
                onClick={() => onMain(label)}
                className={`flex items-center justify-center rounded-md text-base font-semibold transition-all active:scale-95 ${
                  isEq
                    ? 'bg-sky-600 text-white hover:bg-sky-500'
                    : isOp
                      ? 'bg-white/10 text-sky-300 hover:bg-white/16'
                      : isClear
                        ? 'bg-white/5 text-rose-300 hover:bg-white/12'
                        : 'bg-white/8 text-slate-100 hover:bg-white/14'
                }`}
              >
                {label === '⌫' ? <Delete className="h-4 w-4" /> : label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-none items-center justify-between border-t border-white/10 px-3 py-1 text-[10px] text-slate-600">
          <span>Enter = solve · Esc = clear · Ans &amp; M supported</span>
          <CornerDownLeft className="h-3 w-3" />
        </div>
      </div>

      {/* paper-tape history column */}
      <div className="flex min-h-0 flex-1 flex-col border-t border-white/10 bg-[#121724] sm:border-l sm:border-t-0">
        <div className="flex flex-none items-center justify-between px-3 py-2">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <History className="h-3.5 w-3.5" /> Paper tape
          </div>
          <button
            onClick={() => setHistory([])}
            disabled={history.length === 0}
            className="flex h-7 items-center gap-1 rounded-md bg-white/5 px-2 text-[10px] text-slate-300 hover:bg-white/12 disabled:opacity-40"
            title="Clear history"
          >
            <Trash2 className="h-3 w-3" /> Clear
          </button>
        </div>
        <HistList history={history} className="flex-1" onPick={(h) => { setExpr(h.expr); setError('') }} />
        <div className="flex-none border-t border-white/8 px-3 py-1.5 text-[10px] text-slate-600">
          {history.length === 0 ? 'No calculations yet' : `${history.length} calculation${history.length === 1 ? '' : 's'} on the tape`}
        </div>
      </div>
    </div>
  )
}

/* ---------------- Graph section (replaces Graphic Calc / Desmos) ---------------- */

const CURVE_COLORS = ['#38bdf8', '#f472b6', '#fbbf24']

interface FnRow { text: string; on: boolean }

function GraphPane() {
  const [fns, setFns] = useState<FnRow[]>([
    { text: 'sin(x) * x / 3', on: true },
    { text: 'x^2 - 4', on: false },
    { text: '1 / x', on: false },
  ])
  const [xmin, setXmin] = useState(-10)
  const [xmax, setXmax] = useState(10)
  const [yzoom, setYzoom] = useState(1)
  const [cursor, setCursor] = useState(1)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const compiled = useMemo(() => (
    fns.map((f) => {
      if (!f.on || !f.text.trim()) return { fn: null, err: '' }
      try {
        return { fn: compile(f.text), err: '' }
      } catch {
        return { fn: null as null, err: 'cannot parse' }
      }
    })
  ), [fns])

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const parent = canvas.parentElement
    const W = Math.max(320, parent?.clientWidth ?? 640)
    const H = 380
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = W * dpr
    canvas.height = H * dpr
    canvas.style.width = `${W}px`
    canvas.style.height = `${H}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.fillStyle = '#0d1220'
    ctx.fillRect(0, 0, W, H)

    const pad = 28
    const x0 = Math.min(xmin, xmax - 0.5)
    const x1 = Math.max(xmax, xmin + 0.5)

    // sample every enabled curve
    const N = 700
    const samples = compiled.map((c) => {
      const ys: number[] = []
      for (let i = 0; i <= N; i++) {
        const x = x0 + ((x1 - x0) * i) / N
        let y = NaN
        if (c.fn) {
          try {
            const v = c.fn.evaluate({ x })
            y = typeof v === 'number' && isFinite(v) ? v : NaN
          } catch {
            y = NaN
          }
        }
        ys.push(y)
      }
      return ys
    })

    // combined y-range across curves
    let ymin = Infinity
    let ymax = -Infinity
    for (const ys of samples) {
      for (const y of ys) {
        if (isFinite(y) && Math.abs(y) < 1e7) {
          ymin = Math.min(ymin, y)
          ymax = Math.max(ymax, y)
        }
      }
    }
    if (!isFinite(ymin) || !isFinite(ymax)) { ymin = -1; ymax = 1 }
    let span = (ymax - ymin) || 1
    ymin -= span * 0.12 * yzoom
    ymax += span * 0.12 * yzoom
    if (ymin === ymax) { ymin -= 1; ymax += 1 }

    const X = (x: number) => pad + ((x - x0) / (x1 - x0)) * (W - pad * 2)
    const Y = (y: number) => H - pad - ((y - ymin) / (ymax - ymin)) * (H - pad * 2)

    const niceStep = (range: number) => {
      const raw = range / 8
      const pow = Math.pow(10, Math.floor(Math.log10(Math.abs(raw) || 1)))
      for (const m of [1, 2, 5, 10]) if (m * pow >= raw) return m * pow
      return 10 * pow
    }

    // grid
    ctx.strokeStyle = 'rgba(148,163,184,0.12)'
    ctx.fillStyle = 'rgba(148,163,184,0.55)'
    ctx.font = '10px ui-monospace, monospace'
    ctx.lineWidth = 1
    const sx = niceStep(x1 - x0)
    const sy = niceStep(ymax - ymin)
    for (let gx = Math.ceil(x0 / sx) * sx; gx <= x1; gx += sx) {
      ctx.beginPath(); ctx.moveTo(X(gx), pad); ctx.lineTo(X(gx), H - pad); ctx.stroke()
      ctx.fillText(fmtX(Number(gx.toPrecision(6))), X(gx) - 8, H - pad + 14)
    }
    for (let gy = Math.ceil(ymin / sy) * sy; gy <= ymax; gy += sy) {
      ctx.beginPath(); ctx.moveTo(pad, Y(gy)); ctx.lineTo(W - pad, Y(gy)); ctx.stroke()
      ctx.fillText(fmtX(Number(gy.toPrecision(6))), 2, Y(gy) + 3)
    }
    // axes
    ctx.strokeStyle = 'rgba(226,232,240,0.6)'
    ctx.lineWidth = 1.4
    if (ymin <= 0 && ymax >= 0) { ctx.beginPath(); ctx.moveTo(pad, Y(0)); ctx.lineTo(W - pad, Y(0)); ctx.stroke() }
    if (x0 <= 0 && x1 >= 0) { ctx.beginPath(); ctx.moveTo(X(0), pad); ctx.lineTo(X(0), H - pad); ctx.stroke() }
    // cursor guide
    if (cursor >= x0 && cursor <= x1) {
      ctx.strokeStyle = 'rgba(125,252,208,0.25)'
      ctx.lineWidth = 1
      ctx.setLineDash([4, 4])
      ctx.beginPath(); ctx.moveTo(X(cursor), pad); ctx.lineTo(X(cursor), H - pad); ctx.stroke()
      ctx.setLineDash([])
    }
    // curves
    const xs: number[] = []
    for (let i = 0; i <= N; i++) xs.push(x0 + ((x1 - x0) * i) / N)
    samples.forEach((ys, idx) => {
      if (!compiled[idx]?.fn) return
      ctx.strokeStyle = CURVE_COLORS[idx % CURVE_COLORS.length]
      ctx.lineWidth = 2
      ctx.beginPath()
      let pen = false
      for (let i = 0; i <= N; i++) {
        const y = ys[i]
        if (!isFinite(y) || y < ymin - (ymax - ymin) * 3 || y > ymax + (ymax - ymin) * 3) { pen = false; continue }
        const px = X(xs[i])
        const py = Y(y)
        if (!pen) { ctx.moveTo(px, py); pen = true } else ctx.lineTo(px, py)
      }
      ctx.stroke()
    })
  }, [compiled, xmin, xmax, yzoom, cursor])

  useEffect(() => {
    draw()
    const onResize = () => draw()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [draw])

  const cursorVals = compiled.map((c, i) => {
    if (!c.fn || !fns[i].on || !fns[i].text.trim()) return null
    try {
      const v = c.fn.evaluate({ x: cursor })
      return typeof v === 'number' && isFinite(v) ? fmtX(v) : '—'
    } catch {
      return null
    }
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* function list */}
      <div className="flex-none space-y-1.5 p-3 pb-0">
        {fns.map((f, i) => (
          <div key={i} className="flex items-center gap-2">
            <button
              onClick={() => setFns((rows) => rows.map((r, j) => (j === i ? { ...r, on: !r.on } : r)))}
              title={f.on ? 'Hide curve' : 'Show curve'}
              className={`flex h-9 w-9 flex-none items-center justify-center rounded-md border text-[11px] font-bold transition-all ${
                f.on ? 'border-transparent text-[#0d1220]' : 'border-white/15 text-slate-500'
              }`}
              style={f.on ? { background: CURVE_COLORS[i] } : undefined}
              aria-label={`Toggle curve ${i + 1}`}
            >
              {f.on ? `f${i + 1}` : <EyeOff className="h-3.5 w-3.5" />}
            </button>
            <span className="flex-none font-mono text-xs text-slate-500">y =</span>
            <input
              value={f.text}
              onChange={(e) => setFns((rows) => rows.map((r, j) => (j === i ? { ...r, text: e.target.value, on: r.on || e.target.value.trim() !== '' } : r)))}
              aria-label={`Function ${i + 1}`}
              placeholder={i === 0 ? 'sin(x) * x / 3' : 'type a function of x to plot…'}
              className={`h-9 min-w-0 flex-1 rounded-lg border bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none focus:border-sky-500/60 ${
                compiled[i]?.err ? 'border-rose-500/50' : f.on ? 'border-white/15' : 'border-white/8'
              }`}
            />
            <button
              onClick={() => setFns((rows) => rows.map((r, j) => (j === i ? { ...r, text: '', on: false } : r)))}
              title="Clear this function"
              className="flex h-9 w-8 flex-none items-center justify-center rounded-md text-slate-500 hover:bg-white/8 hover:text-slate-200"
              aria-label={`Clear function ${i + 1}`}
            >
              <Delete className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        <div className="flex items-center gap-2 text-[10px] text-slate-600">
          <Eye className="h-3 w-3" /> Click a color chip to show / hide each curve · up to 3 at once
        </div>
      </div>

      {/* canvas */}
      <div className="flex-1 px-3 pt-3">
        <div className="overflow-hidden rounded-xl border border-white/10">
          <canvas ref={canvasRef} className="block" />
        </div>
      </div>

      {/* controls */}
      <div className="flex-none space-y-2 p-3">
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            x min <input type="range" min={-50} max={0} step={1} value={xmin} onChange={(e) => setXmin(Number(e.target.value))} className="os-slider min-w-0 flex-1" />
            <span className="w-8 flex-none font-mono text-slate-300">{xmin}</span>
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            x max <input type="range" min={0} max={50} step={1} value={xmax} onChange={(e) => setXmax(Number(e.target.value))} className="os-slider min-w-0 flex-1" />
            <span className="w-8 flex-none font-mono text-slate-300">{xmax}</span>
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            y zoom <input type="range" min={0.2} max={5} step={0.1} value={yzoom} onChange={(e) => setYzoom(Number(e.target.value))} className="os-slider min-w-0 flex-1" />
            <span className="w-8 flex-none font-mono text-slate-300">{yzoom.toFixed(1)}</span>
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            trace x <input type="range" min={-50} max={50} step={0.5} value={cursor} onChange={(e) => setCursor(Number(e.target.value))} className="os-slider min-w-0 flex-1" />
            <span className="w-10 flex-none font-mono text-slate-300">{cursor.toFixed(1)}</span>
          </label>
        </div>
        {/* trace readout */}
        <div className="flex flex-wrap items-center gap-2">
          {fns.map((f, i) =>
            f.on && f.text.trim() ? (
              <span key={i} className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 font-mono text-[11px]">
                <span className="font-bold" style={{ color: CURVE_COLORS[i] }}>f{i + 1}</span>
                <span className="text-slate-400">({cursor.toFixed(1)}) =</span>
                <span className="font-semibold text-slate-100">{cursorVals[i] ?? '—'}</span>
              </span>
            ) : null
          )}
          {compiled.some((c) => c.err) && (
            <span className="text-[11px] text-rose-400">A red input means mathjs cannot parse that function — use x as the variable.</span>
          )}
        </div>
        <p className="text-[11px] text-slate-600">Try sin(x)·x/3, x^2−4, 1/x, tan(x), sqrt(abs(x)) · works fully offline</p>
      </div>
    </div>
  )
}

/* ---------------- Algebra section ---------------- */

function AlgebraPane() {
  const [dexpr, setDexpr] = useState('x^3 - 2x + sin(x)')
  const [lin, setLin] = useState('2x + 3 = 11')
  const d = useMemo<{ ok: boolean; val: string }>(() => {
    try {
      const dv = derivative(dexpr, 'x')
      return { ok: true, val: simplify(dv).toString() }
    } catch {
      return { ok: false, val: 'Cannot differentiate — use x as variable' }
    }
  }, [dexpr])

  const sol = useMemo<{ ok: boolean; val: string }>(() => {
    try {
      const [lhs, rhs] = lin.split('=')
      if (!lhs || !rhs) return { ok: false, val: 'Use the form ax + b = c' }
      const L = compile(lhs)
      const R = compile(rhs)
      const l0 = L.evaluate({ x: 0 })
      const l1 = L.evaluate({ x: 1 })
      const l2 = L.evaluate({ x: 2 })
      const r0 = R.evaluate({ x: 0 })
      const r1 = R.evaluate({ x: 1 })
      const r2 = R.evaluate({ x: 2 })
      if ([l0, l1, l2, r0, r1, r2].some((v) => typeof v !== 'number' || !isFinite(v)))
        return { ok: false, val: 'Expression must be numeric in x' }
      const aL = (l1 as number) - (l0 as number)
      const bL = l0 as number
      const aR = (r1 as number) - (r0 as number)
      const bR = r0 as number
      const linCheck = Math.abs((l2 as number) - l0 - 2 * aL) < 1e-9 && Math.abs((r2 as number) - r0 - 2 * aR) < 1e-9
      if (!linCheck) return { ok: false, val: 'Not a linear equation (x² or higher found)' }
      const a = aL - aR
      const b = bR - bL
      if (Math.abs(a) < 1e-12) return { ok: true, val: Math.abs(b) < 1e-12 ? 'Infinite solutions' : 'No solution' }
      return { ok: true, val: `x = ${fmtX(b / a)}` }
    } catch {
      return { ok: false, val: 'Cannot parse — use form like 2x+3=11' }
    }
  }, [lin])

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <h2 className="mb-2 text-sm font-semibold text-slate-200">Derivative — d/dx</h2>
        <input value={dexpr} onChange={(e) => setDexpr(e.target.value)} aria-label="Function to differentiate"
          className="h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none focus:border-sky-500/60" />
        <div className="mt-3 rounded-lg bg-black/30 px-3 py-3">
          <div className="text-[11px] uppercase tracking-wide text-slate-500">f′(x) — simplified</div>
          <div className={`mt-1 break-all font-mono text-sm ${d.ok ? 'text-sky-300' : 'text-rose-400'}`}>{d.val}</div>
        </div>
        <p className="mt-2 text-[11px] text-slate-600">mathjs derivative + simplify</p>
      </div>
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <h2 className="mb-2 text-sm font-semibold text-slate-200">Linear equation solver</h2>
        <input value={lin} onChange={(e) => setLin(e.target.value)} aria-label="Linear equation"
          className="h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none focus:border-sky-500/60" />
        <div className="mt-3 rounded-lg bg-black/30 px-3 py-3">
          <div className="text-[11px] uppercase tracking-wide text-slate-500">Solution</div>
          <div className={`mt-1 break-all font-mono text-xl font-bold ${sol.ok ? 'text-sky-300' : 'text-rose-400'}`}>{sol.val}</div>
        </div>
        <p className="mt-2 text-[11px] text-slate-600">Solves a·x + b = c·x + d numerically — try 3x−4=2x or 5(x−1)=10</p>
      </div>
    </div>
  )
}

/* ---------------- Integrals section (Simpson) ---------------- */

function IntegralPane() {
  const [expr, setExpr] = useState('sin(x)')
  const [a, setA] = useState('0')
  const [b, setB] = useState(String(Math.PI))
  const res = useMemo<{ ok: boolean; val: string; note?: string }>(() => {
    try {
      const f = compile(expr)
      const x0 = Number(a)
      const x1 = Number(b)
      if (isNaN(x0) || isNaN(x1)) return { ok: false, val: 'Bounds must be numbers' }
      if (x0 === x1) return { ok: true, val: '0', note: 'empty interval' }
      const n = 1000
      const h = (x1 - x0) / n
      let sum = 0
      const fv = (x: number): number => {
        const v = f.evaluate({ x })
        return typeof v === 'number' ? v : NaN
      }
      const fa = fv(x0)
      const fb = fv(x1)
      if (isNaN(fa) || isNaN(fb)) return { ok: false, val: 'f(x) not defined at bounds' }
      sum = fa + fb
      for (let i = 1; i < n; i++) sum += fv(x0 + i * h) * (i % 2 ? 4 : 2)
      const out = (sum * h) / 3
      if (isNaN(out)) return { ok: false, val: 'f(x) has a discontinuity in [a, b]' }
      return { ok: true, val: fmtX(out), note: `Simpson's rule · n=${n}` }
    } catch {
      return { ok: false, val: 'Cannot parse f(x)' }
    }
  }, [expr, a, b])
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold text-slate-200">Definite integral — ∫ f(x) dx from a to b</h2>
      <div className="grid gap-2 sm:grid-cols-3">
        <input value={expr} onChange={(e) => setExpr(e.target.value)} aria-label="Integrand" placeholder="f(x)"
          className="h-11 rounded-lg border border-white/10 bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none focus:border-sky-500/60" />
        <input value={a} onChange={(e) => setA(e.target.value)} aria-label="Lower bound" placeholder="a"
          className="h-11 rounded-lg border border-white/10 bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none focus:border-sky-500/60" />
        <input value={b} onChange={(e) => setB(e.target.value)} aria-label="Upper bound" placeholder="b"
          className="h-11 rounded-lg border border-white/10 bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none focus:border-sky-500/60" />
      </div>
      <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-4">
        <div className="text-xs uppercase tracking-wide text-slate-500">∫ᵃᵇ f(x) dx</div>
        <div className={`mt-1 font-mono text-3xl font-bold ${res.ok ? 'text-sky-300' : 'text-rose-400'}`}>{res.val}</div>
        {res.note && <div className="mt-1 text-[11px] text-slate-600">{res.note}</div>}
      </div>
      <p className="mt-3 text-[11px] text-slate-600">Example: ∫₀^π sin(x) dx = 2 · try x^2 from 0 to 3 = 9</p>
    </div>
  )
}

/* ---------------- Units section (replaces Sci Converter) ---------------- */

interface Unit { id: string; label: string; f: number }

const HEIGHT_UNITS: Unit[] = [
  { id: 'cm', label: 'Centimeter (cm)', f: 0.01 },
  { id: 'm', label: 'Meter (m)', f: 1 },
  { id: 'km', label: 'Kilometer (km)', f: 1000 },
  { id: 'in', label: 'Inch (in)', f: 0.0254 },
  { id: 'ft', label: 'Foot (ft)', f: 0.3048 },
  { id: 'yd', label: 'Yard (yd)', f: 0.9144 },
  { id: 'mi', label: 'Mile (mi)', f: 1609.344 },
]
const WEIGHT_UNITS: Unit[] = [
  { id: 'mg', label: 'Milligram (mg)', f: 1e-6 },
  { id: 'g', label: 'Gram (g)', f: 0.001 },
  { id: 'kg', label: 'Kilogram (kg)', f: 1 },
  { id: 't', label: 'Tonne (t)', f: 1000 },
  { id: 'oz', label: 'Ounce (oz)', f: 0.028349523125 },
  { id: 'lb', label: 'Pound (lb)', f: 0.45359237 },
  { id: 'st', label: 'Stone (st)', f: 6.35029318 },
]
const STORE_UNITS: Unit[] = [
  { id: 'B', label: 'Byte (B)', f: 1 },
  { id: 'KB', label: 'Kilobyte (KB)', f: 1024 },
  { id: 'MB', label: 'Megabyte (MB)', f: 1024 ** 2 },
  { id: 'GB', label: 'Gigabyte (GB)', f: 1024 ** 3 },
  { id: 'TB', label: 'Terabyte (TB)', f: 1024 ** 4 },
]

function UnitPane({ title, units, defaultFrom, baseLabel }: { title: string; units: Unit[]; defaultFrom: string; baseLabel: string }) {
  const [val, setVal] = useState('1')
  const [from, setFrom] = useState(defaultFrom)
  const num = Number(val)
  const valid = val.trim() !== '' && !isNaN(num)
  const fromF = units.find((u) => u.id === from)?.f ?? 1
  const base = valid ? (num * fromF) : NaN
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold text-slate-200">{title}</h2>
      <div className="mb-4 flex gap-2">
        <input
          value={val}
          onChange={(e) => setVal(e.target.value)}
          inputMode="decimal"
          aria-label="Value"
          className={`h-11 flex-1 rounded-lg border bg-black/30 px-3 text-sm text-slate-100 outline-none focus:border-sky-500/60 ${!valid && val.trim() ? 'border-rose-500/50' : 'border-white/10'}`}
          placeholder="Enter value"
        />
        <select
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="h-11 w-44 rounded-lg border border-white/10 bg-[#161b28] px-2 text-sm text-slate-200 outline-none focus:border-sky-500/60"
          aria-label="From unit"
        >
          {units.map((u) => (
            <option key={u.id} value={u.id}>{u.label}</option>
          ))}
        </select>
      </div>
      <div className="os-scroll max-h-[380px] overflow-y-auto pr-1">
        <div className="mb-2 text-[11px] uppercase tracking-wide text-slate-500">Converted values — base: {baseLabel}</div>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {units.map((u) => {
            const out = valid ? (base / u.f) : NaN
            const isSrc = u.id === from
            return (
              <div
                key={u.id}
                className={`flex items-center justify-between rounded-lg border px-3 py-2.5 ${isSrc ? 'border-sky-500/40 bg-sky-600/10' : 'border-white/8 bg-white/[0.03]'}`}
              >
                <span className="text-xs text-slate-400">{u.label}</span>
                <span className={`font-mono text-sm font-semibold ${isSrc ? 'text-sky-300' : 'text-slate-100'}`}>{valid ? fmtX(out) : '—'}</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function TempPane() {
  const [val, setVal] = useState('25')
  const [from, setFrom] = useState('C')
  const num = Number(val)
  const valid = val.trim() !== '' && !isNaN(num)
  const toC = valid ? (from === 'C' ? num : from === 'F' ? ((num - 32) * 5) / 9 : num - 273.15) : NaN
  const rows: Array<[string, number]> = [
    ['Celsius (°C)', toC],
    ['Fahrenheit (°F)', (toC * 9) / 5 + 32],
    ['Kelvin (K)', toC + 273.15],
  ]
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold text-slate-200">Temperature</h2>
      <div className="mb-4 flex gap-2">
        <input value={val} onChange={(e) => setVal(e.target.value)} inputMode="decimal" aria-label="Temperature value"
          className={`h-11 flex-1 rounded-lg border bg-black/30 px-3 text-sm text-slate-100 outline-none focus:border-sky-500/60 ${!valid && val.trim() ? 'border-rose-500/50' : 'border-white/10'}`} />
        <select value={from} onChange={(e) => setFrom(e.target.value)} className="h-11 w-40 rounded-lg border border-white/10 bg-[#161b28] px-2 text-sm text-slate-200 outline-none focus:border-sky-500/60" aria-label="From unit">
          <option value="C">Celsius (°C)</option>
          <option value="F">Fahrenheit (°F)</option>
          <option value="K">Kelvin (K)</option>
        </select>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-3">
        {rows.map(([label, out], i) => (
          <div key={label} className={`rounded-lg border px-3 py-3 ${i === (from === 'C' ? 0 : from === 'F' ? 1 : 2) ? 'border-sky-500/40 bg-sky-600/10' : 'border-white/8 bg-white/[0.03]'}`}>
            <div className="text-xs text-slate-400">{label}</div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-100">{valid ? fmtX(out) : '—'}</div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-slate-600">°F = °C × 9/5 + 32 · K = °C + 273.15</p>
    </div>
  )
}

const UNIT_KINDS = ['height', 'weight', 'temp', 'storage'] as const
type UnitKind = (typeof UNIT_KINDS)[number]

function UnitsPane() {
  const [kind, setKind] = useState<UnitKind>('height')
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none flex-wrap gap-1.5 pb-3">
        {([['height', '📏 Height / distance'], ['weight', '⚖️ Weight / mass'], ['temp', '🌡️ Temperature'], ['storage', '💾 Storage']] as Array<[UnitKind, string]>).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setKind(id)}
            className={`h-9 rounded-lg px-3 text-xs font-medium transition-all ${
              kind === id ? 'bg-sky-600/25 text-sky-300 ring-1 ring-sky-500/40' : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="os-scroll min-h-0 flex-1 overflow-y-auto pr-1">
        {kind === 'height' && <UnitPane title="Height / distance" units={HEIGHT_UNITS} defaultFrom="cm" baseLabel="meters" />}
        {kind === 'weight' && <UnitPane title="Weight / mass" units={WEIGHT_UNITS} defaultFrom="kg" baseLabel="kilograms" />}
        {kind === 'temp' && <TempPane />}
        {kind === 'storage' && <UnitPane title="Digital storage (1024-based)" units={STORE_UNITS} defaultFrom="MB" baseLabel="bytes" />}
      </div>
    </div>
  )
}

/* ---------------- Electricity section ---------------- */

function ElectricPane() {
  const [v, setV] = useState('')
  const [i, setI] = useState('')
  const [r, setR] = useState('')
  const solved = useMemo<{ V: number; I: number; R: number; P: number } | null>(() => {
    const V = Number(v)
    const I = Number(i)
    const R = Number(r)
    const hasV = v.trim() !== '' && !isNaN(V)
    const hasI = i.trim() !== '' && !isNaN(I)
    const hasR = r.trim() !== '' && !isNaN(R)
    if (hasV && hasI) return { V, I, R: V / I, P: V * I }
    if (hasV && hasR && R !== 0) return { V, I: V / R, R, P: V * (V / R) }
    if (hasI && hasR) return { V: I * R, I, R, P: I * R * I }
    return null
  }, [v, i, r])
  const cards: Array<[string, string]> = solved
    ? [['Voltage V', `${fmtX(solved.V)} V`], ['Current I', `${fmtX(solved.I)} A`], ['Resistance R', `${fmtX(solved.R)} Ω`], ['Power P = V·I', `${fmtX(solved.P)} W`]]
    : []
  return (
    <div>
      <h2 className="mb-1 text-sm font-semibold text-slate-200">Ohm&apos;s law &amp; power</h2>
      <p className="mb-3 text-[11px] text-slate-500">Enter any two quantities — the rest is solved (V = I·R, P = V·I)</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder="Voltage V (volts)" aria-label="Voltage"
          className="h-11 rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-slate-100 outline-none focus:border-sky-500/60" />
        <input value={i} onChange={(e) => setI(e.target.value)} inputMode="decimal" placeholder="Current I (amps)" aria-label="Current"
          className="h-11 rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-slate-100 outline-none focus:border-sky-500/60" />
        <input value={r} onChange={(e) => setR(e.target.value)} inputMode="decimal" placeholder="Resistance R (ohms)" aria-label="Resistance"
          className="h-11 rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-slate-100 outline-none focus:border-sky-500/60" />
      </div>
      {solved ? (
        <div className="mt-4 grid gap-1.5 sm:grid-cols-2">
          {cards.map(([label, val], idx) => (
            <div key={label} className={`flex items-center justify-between rounded-lg border px-3 py-3 ${idx === 3 ? 'border-amber-500/40 bg-amber-500/10' : 'border-white/8 bg-white/[0.03]'}`}>
              <span className="text-xs text-slate-400">{label}</span>
              <span className="font-mono text-sm font-semibold text-slate-100">{val}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-dashed border-white/15 px-4 py-6 text-center text-xs text-slate-500">
          Fill any two fields to solve the circuit ⚡
        </div>
      )}
    </div>
  )
}

/* ================= Stocks section ================= */

interface Company { sym: string; name: string; sector: string }
const COMPANIES: Company[] = [
  { sym: 'AAPL', name: 'Apple', sector: 'Tech' }, { sym: 'MSFT', name: 'Microsoft', sector: 'Tech' },
  { sym: 'GOOGL', name: 'Alphabet', sector: 'Tech' }, { sym: 'AMZN', name: 'Amazon', sector: 'Tech' },
  { sym: 'META', name: 'Meta Platforms', sector: 'Tech' }, { sym: 'NVDA', name: 'NVIDIA', sector: 'Tech' },
  { sym: 'AMD', name: 'AMD', sector: 'Tech' }, { sym: 'INTC', name: 'Intel', sector: 'Tech' },
  { sym: 'ORCL', name: 'Oracle', sector: 'Tech' }, { sym: 'IBM', name: 'IBM', sector: 'Tech' },
  { sym: 'CSCO', name: 'Cisco', sector: 'Tech' }, { sym: 'ADBE', name: 'Adobe', sector: 'Tech' },
  { sym: 'CRM', name: 'Salesforce', sector: 'Tech' }, { sym: 'AVGO', name: 'Broadcom', sector: 'Tech' },
  { sym: 'QCOM', name: 'Qualcomm', sector: 'Tech' }, { sym: 'TXN', name: 'Texas Instruments', sector: 'Tech' },
  { sym: 'MU', name: 'Micron', sector: 'Tech' }, { sym: 'PLTR', name: 'Palantir', sector: 'Tech' },
  { sym: 'SNOW', name: 'Snowflake', sector: 'Tech' }, { sym: 'SHOP', name: 'Shopify', sector: 'Tech' },
  { sym: 'NFLX', name: 'Netflix', sector: 'Communication' }, { sym: 'DIS', name: 'Disney', sector: 'Communication' },
  { sym: 'T', name: 'AT&T', sector: 'Communication' }, { sym: 'VZ', name: 'Verizon', sector: 'Communication' },
  { sym: 'TMUS', name: 'T-Mobile US', sector: 'Communication' }, { sym: 'UBER', name: 'Uber', sector: 'Communication' },
  { sym: 'V', name: 'Visa', sector: 'Finance' }, { sym: 'MA', name: 'Mastercard', sector: 'Finance' },
  { sym: 'JPM', name: 'JPMorgan Chase', sector: 'Finance' }, { sym: 'BAC', name: 'Bank of America', sector: 'Finance' },
  { sym: 'GS', name: 'Goldman Sachs', sector: 'Finance' }, { sym: 'PYPL', name: 'PayPal', sector: 'Finance' },
  { sym: 'COIN', name: 'Coinbase', sector: 'Finance' }, { sym: 'BRK-B', name: 'Berkshire Hathaway', sector: 'Finance' },
  { sym: 'WMT', name: 'Walmart', sector: 'Consumer' }, { sym: 'KO', name: 'Coca-Cola', sector: 'Consumer' },
  { sym: 'PEP', name: 'PepsiCo', sector: 'Consumer' }, { sym: 'MCD', name: 'McDonald\u2019s', sector: 'Consumer' },
  { sym: 'NKE', name: 'Nike', sector: 'Consumer' }, { sym: 'SBUX', name: 'Starbucks', sector: 'Consumer' },
  { sym: 'PG', name: 'Procter & Gamble', sector: 'Consumer' }, { sym: 'ABNB', name: 'Airbnb', sector: 'Consumer' },
  { sym: 'XOM', name: 'Exxon Mobil', sector: 'Energy' }, { sym: 'CVX', name: 'Chevron', sector: 'Energy' },
  { sym: 'OXY', name: 'Occidental Petroleum', sector: 'Energy' }, { sym: 'SLB', name: 'SLB (Schlumberger)', sector: 'Energy' },
  { sym: 'BA', name: 'Boeing', sector: 'Industrial' }, { sym: 'CAT', name: 'Caterpillar', sector: 'Industrial' },
  { sym: 'GE', name: 'GE Aerospace', sector: 'Industrial' }, { sym: 'HON', name: 'Honeywell', sector: 'Industrial' },
  { sym: 'LMT', name: 'Lockheed Martin', sector: 'Industrial' }, { sym: 'RTX', name: 'RTX Corp', sector: 'Industrial' },
  { sym: 'UPS', name: 'UPS', sector: 'Industrial' }, { sym: 'FDX', name: 'FedEx', sector: 'Industrial' },
  { sym: 'DAL', name: 'Delta Air Lines', sector: 'Industrial' }, { sym: 'F', name: 'Ford', sector: 'Auto' },
  { sym: 'GM', name: 'General Motors', sector: 'Auto' }, { sym: 'TSLA', name: 'Tesla', sector: 'Auto' },
  { sym: 'PFE', name: 'Pfizer', sector: 'Healthcare' }, { sym: 'JNJ', name: 'Johnson & Johnson', sector: 'Healthcare' },
  { sym: 'MRK', name: 'Merck', sector: 'Healthcare' }, { sym: 'ABBV', name: 'AbbVie', sector: 'Healthcare' },
  { sym: 'UNH', name: 'UnitedHealth', sector: 'Healthcare' }, { sym: 'TMO', name: 'Thermo Fisher', sector: 'Healthcare' },
]
const SECTORS = [...new Set(COMPANIES.map((c) => c.sector))].sort()
const ALL_SYMBOLS = COMPANIES.map((c) => c.sym).join(',')

interface LiveQuote {
  symbol: string; name: string; currency: string; exchange: string
  price: number; prevClose: number; change: number; changePct: number
  dayHigh: number; dayLow: number; volume: number; at: number; spark: number[]; live: boolean
}
interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }
type ChartData = { candles: Candle[]; closes: { t: number; p: number }[]; meta: Record<string, unknown> | null }
const RANGES = [
  { id: '1d', label: '1D' }, { id: '5d', label: '5D' }, { id: '1mo', label: '1MO' },
  { id: '6mo', label: '6MO' }, { id: '1y', label: '1Y' },
] as const

function fmtMoney(n: number, cur = 'USD'): string {
  if (!Number.isFinite(n)) return '—'
  return n.toLocaleString(undefined, { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
function fmtVol(n: number): string {
  if (!n) return '—'
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(n)
}

/* shared SVG scale (plain helper — NOT a hook, may be called conditionally) */
function mkScale(min: number, max: number, top: number, bottom: number) {
  const span = max - min || Math.abs(max) || 1
  return (v: number) => top + ((max - v) / span) * (bottom - top)
}

/* -------- candlestick chart (real OHLC) -------- */
function CandleChart({ candles, currency }: { candles: Candle[]; currency: string }) {
  const W = 660, H = 220
  const pad = { l: 6, r: 52, t: 12, b: 20 }
  if (!candles.length) return null
  const max = Math.max(...candles.map((c) => c.h))
  const min = Math.min(...candles.map((c) => c.l))
  const y = mkScale(min, max, pad.t, H - pad.b)
  const n = candles.length
  const step = (W - pad.l - pad.r) / n
  const bw = Math.max(1.6, Math.min(11, step * 0.62))
  const last = candles[n - 1].c
  const first = candles[0].o
  const up = last >= first
  const gridYs = [max, min + (max - min) * 0.66, min + (max - min) * 0.33, min]
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Candlestick chart of ${n} periods`}>
      {gridYs.map((g, i) => (
        <g key={i}>
          <line x1={pad.l} x2={W - pad.r} y1={y(g)} y2={y(g)} stroke="#ffffff10" strokeWidth={1} />
          <text x={W - pad.r + 4} y={y(g) + 3} fontSize={9} fill="#64748b">{fmtMoney(g, currency)}</text>
        </g>
      ))}
      {candles.map((c, i) => {
        const x = pad.l + i * step + step / 2
        const green = c.c >= c.o
        const bodyTop = y(Math.max(c.o, c.c))
        const bodyH = Math.max(1, Math.abs(y(c.o) - y(c.c)))
        return (
          <g key={i}>
            <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={green ? '#34d399' : '#fb7185'} strokeWidth={1} />
            <rect x={x - bw / 2} y={bodyTop} width={bw} height={bodyH} fill={green ? '#10b981' : '#f43f5e'} rx={0.5} />
          </g>
        )
      })}
      <line x1={pad.l} x2={W - pad.r} y1={y(last)} y2={y(last)} stroke={up ? '#34d39999' : '#fb718599'} strokeWidth={1} strokeDasharray="4 3" />
      <rect x={W - pad.r + 2} y={y(last) - 8} width={48} height={16} rx={3} fill={up ? '#065f46' : '#7f1d1d'} />
      <text x={W - pad.r + 6} y={y(last) + 3.5} fontSize={9.5} fontWeight={700} fill="#d1fae5">{fmtMoney(last, currency)}</text>
      <text x={pad.l} y={H - 6} fontSize={9} fill="#475569">{new Date(candles[0].t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</text>
      <text x={W - pad.r} y={H - 6} fontSize={9} fill="#475569" textAnchor="end">{new Date(candles[n - 1].t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</text>
    </svg>
  )
}

/* -------- line chart (price time series / per-second records) -------- */
function LineChartSVG({ points, currency, height = 190, label }: { points: { t: number; p: number }[]; currency: string; height?: number; label?: string }) {
  const W = 660, H = height
  const pad = { l: 6, r: 52, t: 12, b: 20 }
  if (points.length < 2) {
    return <div className="flex h-32 items-center justify-center text-[11px] text-slate-500">recording second-by-second data…</div>
  }
  const ps = points.filter((p) => Number.isFinite(p.p))
  const max = Math.max(...ps.map((p) => p.p))
  const min = Math.min(...ps.map((p) => p.p))
  const y = mkScale(min, max, pad.t, H - pad.b)
  const minT = ps[0].t, maxT = ps[ps.length - 1].t
  const x = (t: number) => pad.l + ((t - minT) / (maxT - minT || 1)) * (W - pad.l - pad.r)
  const last = ps[ps.length - 1].p
  const up = last >= ps[0].p
  const stroke = up ? '#38bdf8' : '#fb7185'
  const poly = ps.map((p) => `${x(p.t).toFixed(1)},${y(p.p).toFixed(1)}`).join(' ')
  const area = `${pad.l},${H - pad.b} ${poly} ${x(maxT).toFixed(1)},${H - pad.b}`
  const gridYs = [max, min + (max - min) * 0.66, min + (max - min) * 0.33, min]
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label || 'Line chart'}>
      <defs>
        <linearGradient id="lc-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={up ? '#38bdf8' : '#fb7185'} stopOpacity={0.22} />
          <stop offset="100%" stopColor={up ? '#38bdf8' : '#fb7185'} stopOpacity={0} />
        </linearGradient>
      </defs>
      {gridYs.map((g, i) => (
        <g key={i}>
          <line x1={pad.l} x2={W - pad.r} y1={y(g)} y2={y(g)} stroke="#ffffff10" strokeWidth={1} />
          <text x={W - pad.r + 4} y={y(g) + 3} fontSize={9} fill="#64748b">{fmtMoney(g, currency)}</text>
        </g>
      ))}
      <polygon points={area} fill="url(#lc-fill)" />
      <polyline points={poly} fill="none" stroke={stroke} strokeWidth={1.8} strokeLinejoin="round" />
      <circle cx={x(maxT)} cy={y(last)} r={3} fill={stroke} />
      <rect x={W - pad.r + 2} y={y(last) - 8} width={48} height={16} rx={3} fill={up ? '#0c4a6e' : '#7f1d1d'} />
      <text x={W - pad.r + 6} y={y(last) + 3.5} fontSize={9.5} fontWeight={700} fill={up ? '#bae6fd' : '#fecdd3'}>{fmtMoney(last, currency)}</text>
    </svg>
  )
}

/* -------- tiny sparkline for the company grid -------- */
function Spark({ pts }: { pts: number[] }) {
  const W = 64, H = 24
  if (pts.length < 2) return <svg viewBox={`0 0 ${W} ${H}`} className="h-6 w-16 flex-none" aria-hidden />
  const max = Math.max(...pts), min = Math.min(...pts)
  const y = (v: number) => 2 + ((max - v) / (max - min || 1)) * (H - 4)
  const x = (i: number) => (i / (pts.length - 1)) * (W - 2) + 1
  const up = pts[pts.length - 1] >= pts[0]
  const poly = pts.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-6 w-16 flex-none" aria-hidden>
      <polyline points={poly} fill="none" stroke={up ? '#34d399' : '#fb7185'} strokeWidth={1.4} />
    </svg>
  )
}

/* ================= StocksPane ================= */

function StocksPane() {
  const wifi = useOS((s) => s.wifi)
  const airplane = useOS((s) => s.airplane)
  const netDriver = useOS((s) => s.drivers.internet)
  const netOff = !netDriver || airplane || !wifi
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({})
  const [records, setRecords] = useState<Record<string, { t: number; p: number }[]>>({})
  const [lastTick, setLastTick] = useState(0)
  const [q, setQ] = useState('')
  const [sector, setSector] = useState('all')
  const [selected, setSelected] = useState('')
  const [range, setRange] = useState<(typeof RANGES)[number]['id']>('1d')
  const [chart, setChart] = useState<ChartData | null>(null)
  const [chartErr, setChartErr] = useState('')
  const [chartBusy, setChartBusy] = useState(false)

  /* every-second recorder — one fresh record per company per second */
  useEffect(() => {
    if (netOff) return
    let stop = false
    const tick = async () => {
      try {
        const r = await fetch(`/api/market?action=quotes&symbols=${ALL_SYMBOLS}`)
        const j = (await r.json()) as { ok?: boolean; quotes?: LiveQuote[] }
        if (stop || !j.ok || !j.quotes) return
        const now = Date.now()
        setQuotes((prev) => {
          const next = { ...prev }
          for (const qq of j.quotes) next[qq.symbol] = qq
          return next
        })
        setRecords((prev) => {
          const next = { ...prev }
          for (const qq of j.quotes) {
            const arr = next[qq.symbol] ? next[qq.symbol].slice(-599) : []
            arr.push({ t: now, p: qq.price })
            next[qq.symbol] = arr
          }
          return next
        })
        setLastTick(now)
      } catch {
        /* transient — next second retries */
      }
    }
    void tick()
    const iv = window.setInterval(() => { void tick() }, 1000)
    return () => { stop = true; window.clearInterval(iv) }
  }, [netOff])

  /* OHLC candle + close series for the selected company */
  useEffect(() => {
    if (!selected || netOff) return
    let stop = false
    const load = async () => {
      setChartBusy(true)
      try {
        const r = await fetch(`/api/market?action=chart&symbol=${encodeURIComponent(selected)}&range=${range}`)
        const j = (await r.json()) as { ok?: boolean; candles?: Candle[]; closes?: { t: number; p: number }[]; meta?: Record<string, unknown>; error?: string }
        if (stop) return
        if (j.ok && j.candles?.length) {
          setChart({ candles: j.candles, closes: j.closes || [], meta: j.meta || null })
          setChartErr('')
        } else {
          setChartErr(j.error || 'no chart data for this range')
          setChart(null)
        }
      } catch {
        if (!stop) setChartErr('network error')
      } finally {
        if (!stop) setChartBusy(false)
      }
    }
    void load()
    const iv = window.setInterval(() => void load(), 45_000)
    return () => { stop = true; window.clearInterval(iv) }
  }, [selected, range, netOff])

  const sel = selected ? quotes[selected] : undefined
  const recCount = Object.values(records).reduce((a, r) => a + r.length, 0)
  const list = useMemo(() => {
    const qq = q.trim().toLowerCase()
    return COMPANIES.filter((c) => (sector === 'all' || c.sector === sector) && (!qq || c.name.toLowerCase().includes(qq) || c.sym.toLowerCase().includes(qq)))
  }, [q, sector])
  const selCompany = selected ? COMPANIES.find((c) => c.sym === selected) : undefined
  const sessionRecs = selected ? (records[selected] || []) : []

  if (netOff) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/15 px-6 py-14 text-center">
        <WifiOff className="h-8 w-8 text-slate-500" />
        <div className="text-sm font-medium text-slate-300">Stock market is offline</div>
        <div className="max-w-xs text-xs text-slate-500">Turn on WiFi (and disable airplane mode) to stream every company tick each second, with candlestick &amp; line graphs on click.</div>
        <button
          onClick={() => osApi().set({ wifi: true, airplane: false })}
          className="mt-1 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-500"
        >
          Turn on WiFi
        </button>
      </div>
    )
  }

  if (selected && selCompany) {
    const changePos = sel ? sel.change >= 0 : true
    return (
      <div>
        <button onClick={() => { setSelected(''); setChart(null); setChartErr('') }} className="mb-3 inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/12">
          <ChevronLeft className="h-3.5 w-3.5" /> All companies
        </button>
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-lg font-bold text-slate-100">{selCompany.sym}</span>
              <span className="truncate text-sm text-slate-400">{selCompany.name}</span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-400">{selCompany.sector}</span>
              {sel?.live && <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-400"><span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />LIVE</span>}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className={`font-mono text-3xl font-bold ${changePos ? 'text-emerald-300' : 'text-rose-300'}`}>{sel ? fmtMoney(sel.price, sel.currency) : '…'}</span>
              {sel && (
                <span className={`text-sm font-semibold ${changePos ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {sel.change >= 0 ? '+' : ''}{sel.change.toFixed(2)} ({sel.changePct >= 0 ? '+' : ''}{sel.changePct.toFixed(2)}%)
                </span>
              )}
            </div>
            {sel && (
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-slate-500">
                <span>Open {fmtMoney(sel.prevClose, sel.currency)}</span>
                <span>High {fmtMoney(sel.dayHigh, sel.currency)}</span>
                <span>Low {fmtMoney(sel.dayLow, sel.currency)}</span>
                <span>Vol {fmtVol(sel.volume)}</span>
                <span>{sel.exchange}</span>
              </div>
            )}
          </div>
          <div className="text-right text-[10px] text-slate-500">
            <div className="rounded bg-sky-500/10 px-2 py-1 text-sky-300">recording every second · {sessionRecs.length} live points</div>
            {lastTick > 0 && <div className="mt-1">last tick {new Date(lastTick).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>}
          </div>
        </div>

        <div className="mb-2 flex items-center gap-1.5">
          {RANGES.map((r) => (
            <button key={r.id} onClick={() => setRange(r.id)}
              className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${range === r.id ? 'bg-sky-600/30 text-sky-200 ring-1 ring-sky-500/40' : 'bg-white/5 text-slate-400 hover:bg-white/10'}`}>
              {r.label}
            </button>
          ))}
          {chartBusy && <span className="ml-1 flex items-center gap-1 text-[10px] text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> loading candles…</span>}
          {chartErr && !chartBusy && <span className="ml-1 text-[10px] text-rose-400/80">{chartErr}</span>}
        </div>

        {/* candlestick — OHLC */}
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold text-slate-300">
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">CANDLE</span>
            candlestick · open-high-low-close ({range.toUpperCase()})
            <span className="ml-auto flex gap-3 text-[9px] font-medium text-slate-500">
              <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-sm bg-emerald-500" />up</span>
              <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-sm bg-rose-500" />down</span>
            </span>
          </div>
          {chart ? <CandleChart candles={chart.candles} currency={sel?.currency || 'USD'} /> : <div className="flex h-40 items-center justify-center text-[11px] text-slate-500">{chartBusy ? 'loading OHLC candles…' : chartErr}</div>}
        </div>

        {/* line — time series */}
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold text-slate-300">
            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">LINE</span>
            line graph · close price series ({range.toUpperCase()})
          </div>
          {chart && chart.closes.length > 1 ? <LineChartSVG points={chart.closes} currency={sel?.currency || 'USD'} /> : <div className="flex h-32 items-center justify-center text-[11px] text-slate-500">{chartBusy ? 'loading series…' : chartErr}</div>}
        </div>

        {/* live per-second session */}
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold text-slate-300">
            <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-300">1s LOG</span>
            this session · one record every second ({sessionRecs.length} points)
            <span className="ml-auto text-[9px] font-medium text-slate-500">rolling window</span>
          </div>
          <LineChartSVG points={sessionRecs} currency={sel?.currency || 'USD'} height={140} label="Per-second live record line" />
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-slate-200">Stock market</h2>
        <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
          {lastTick ? `recording every second · ${recCount.toLocaleString()} ticks` : 'connecting…'}
        </span>
        <span className="text-[10px] text-slate-500">{COMPANIES.length} companies · click any company for candlestick + line graphs</span>
      </div>
      <div className="mb-2 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a company or ticker — Apple, NVDA, Caterpillar…"
            className="h-9 w-full rounded-xl border border-white/10 bg-black/30 pl-8 pr-3 text-xs text-slate-100 outline-none focus:border-sky-400/50"
            aria-label="Search companies" />
        </div>
      </div>
      <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
        {['all', ...SECTORS].map((s) => (
          <button key={s} onClick={() => setSector(s)}
            className={`flex-none rounded-full px-3 py-1 text-[10.5px] font-semibold ${sector === s ? 'bg-sky-600/80 text-white' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'}`}>
            {s === 'all' ? `All (${COMPANIES.length})` : s}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-8 text-center text-[11.5px] text-slate-400">No company matches “{q}”.</div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => {
            const qt = quotes[c.sym]
            const pos = qt ? qt.change >= 0 : true
            return (
              <button key={c.sym} onClick={() => { setSelected(c.sym); setRange('1d'); setChart(null); setChartErr('') }}
                className="group rounded-xl border border-white/10 bg-white/[0.03] p-3 text-left transition-all hover:border-sky-400/50 hover:bg-white/[0.06]">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-[12.5px] font-bold text-slate-100">{c.sym}</span>
                      <span className="truncate text-[10.5px] text-slate-500">{c.name}</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className={`font-mono text-[15px] font-bold ${pos ? 'text-emerald-300' : 'text-rose-300'}`}>{qt ? fmtMoney(qt.price, qt.currency) : '…'}</span>
                      {qt && <span className={`text-[10.5px] font-semibold ${pos ? 'text-emerald-400' : 'text-rose-400'}`}>{qt.changePct >= 0 ? '+' : ''}{qt.changePct.toFixed(2)}%</span>}
                    </div>
                  </div>
                  <div className="flex flex-none flex-col items-end gap-1">
                    <Spark pts={qt?.spark || []} />
                    <span className="rounded bg-white/10 px-1 py-0.5 text-[8px] font-bold uppercase text-slate-500">{c.sector}</span>
                  </div>
                </div>
                <div className="mt-1.5 text-[9px] text-slate-600">{records[c.sym]?.length || 0} second-records · click → candles + line</div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ================= Currency section ================= */

interface RatesResp { base: string; date: string; rates: Record<string, number>; count?: number; cached?: boolean }

/* every country's currency (ISO 4217 · flags + names) */
const CURRENCY_META: Record<string, { name: string; country: string; flag: string }> = {
  AED: { name: 'UAE Dirham', country: 'United Arab Emirates', flag: '\u{1F1E6}\u{1F1EA}' }, AFN: { name: 'Afghan Afghani', country: 'Afghanistan', flag: '\u{1F1E6}\u{1F1EB}' },
  ALL: { name: 'Albanian Lek', country: 'Albania', flag: '\u{1F1E6}\u{1F1F1}' }, AMD: { name: 'Armenian Dram', country: 'Armenia', flag: '\u{1F1E6}\u{1F1F2}' },
  ANG: { name: 'Neth. Antillean Guilder', country: 'Curaçao', flag: '\u{1F1E8}\u{1F1FC}' }, AOA: { name: 'Angolan Kwanza', country: 'Angola', flag: '\u{1F1E6}\u{1F1F4}' },
  ARS: { name: 'Argentine Peso', country: 'Argentina', flag: '\u{1F1E6}\u{1F1F7}' }, AUD: { name: 'Australian Dollar', country: 'Australia', flag: '\u{1F1E6}\u{1F1FA}' },
  AWG: { name: 'Aruban Florin', country: 'Aruba', flag: '\u{1F1E6}\u{1F1FC}' }, AZN: { name: 'Azerbaijani Manat', country: 'Azerbaijan', flag: '\u{1F1E6}\u{1F1FF}' },
  BAM: { name: 'Bosnia Convertible Mark', country: 'Bosnia & Herzegovina', flag: '\u{1F1E7}\u{1F1E6}' }, BBD: { name: 'Barbadian Dollar', country: 'Barbados', flag: '\u{1F1E7}\u{1F1E7}' },
  BDT: { name: 'Bangladeshi Taka', country: 'Bangladesh', flag: '\u{1F1E7}\u{1F1E9}' }, BGN: { name: 'Bulgarian Lev', country: 'Bulgaria', flag: '\u{1F1E7}\u{1F1EC}' },
  BHD: { name: 'Bahraini Dinar', country: 'Bahrain', flag: '\u{1F1E7}\u{1F1ED}' }, BIF: { name: 'Burundian Franc', country: 'Burundi', flag: '\u{1F1E7}\u{1F1EE}' },
  BMD: { name: 'Bermudian Dollar', country: 'Bermuda', flag: '\u{1F1E7}\u{1F1F2}' }, BND: { name: 'Brunei Dollar', country: 'Brunei', flag: '\u{1F1E7}\u{1F1F3}' },
  BOB: { name: 'Bolivian Boliviano', country: 'Bolivia', flag: '\u{1F1E7}\u{1F1F4}' }, BRL: { name: 'Brazilian Real', country: 'Brazil', flag: '\u{1F1E7}\u{1F1F7}' },
  BSD: { name: 'Bahamian Dollar', country: 'Bahamas', flag: '\u{1F1E7}\u{1F1F8}' }, BTN: { name: 'Bhutanese Ngultrum', country: 'Bhutan', flag: '\u{1F1E7}\u{1F1F9}' },
  BWP: { name: 'Botswana Pula', country: 'Botswana', flag: '\u{1F1E7}\u{1F1FC}' }, BYN: { name: 'Belarusian Ruble', country: 'Belarus', flag: '\u{1F1E7}\u{1F1FE}' },
  BZD: { name: 'Belize Dollar', country: 'Belize', flag: '\u{1F1E7}\u{1F1FF}' }, CAD: { name: 'Canadian Dollar', country: 'Canada', flag: '\u{1F1E8}\u{1F1E6}' },
  CDF: { name: 'Congolese Franc', country: 'DR Congo', flag: '\u{1F1E8}\u{1F1E9}' }, CHF: { name: 'Swiss Franc', country: 'Switzerland', flag: '\u{1F1E8}\u{1F1ED}' },
  CLP: { name: 'Chilean Peso', country: 'Chile', flag: '\u{1F1E8}\u{1F1F1}' }, CNY: { name: 'Chinese Yuan', country: 'China', flag: '\u{1F1E8}\u{1F1F3}' },
  COP: { name: 'Colombian Peso', country: 'Colombia', flag: '\u{1F1E8}\u{1F1F4}' }, CRC: { name: 'Costa Rican Colón', country: 'Costa Rica', flag: '\u{1F1E8}\u{1F1F7}' },
  CUP: { name: 'Cuban Peso', country: 'Cuba', flag: '\u{1F1E8}\u{1F1FA}' }, CZK: { name: 'Czech Koruna', country: 'Czechia', flag: '\u{1F1E8}\u{1F1FF}' },
  DJF: { name: 'Djiboutian Franc', country: 'Djibouti', flag: '\u{1F1E9}\u{1F1EF}' }, DKK: { name: 'Danish Krone', country: 'Denmark', flag: '\u{1F1E9}\u{1F1F0}' },
  DOP: { name: 'Dominican Peso', country: 'Dominican Republic', flag: '\u{1F1E9}\u{1F1F4}' }, DZD: { name: 'Algerian Dinar', country: 'Algeria', flag: '\u{1F1E9}\u{1F1FF}' },
  EGP: { name: 'Egyptian Pound', country: 'Egypt', flag: '\u{1F1EA}\u{1F1EC}' }, ERN: { name: 'Eritrean Nakfa', country: 'Eritrea', flag: '\u{1F1EA}\u{1F1F7}' },
  ETB: { name: 'Ethiopian Birr', country: 'Ethiopia', flag: '\u{1F1EA}\u{1F1F9}' }, EUR: { name: 'Euro', country: 'Eurozone', flag: '\u{1F1EA}\u{1F1FA}' },
  FJD: { name: 'Fijian Dollar', country: 'Fiji', flag: '\u{1F1EB}\u{1F1EF}' }, FKP: { name: 'Falkland Pound', country: 'Falkland Islands', flag: '\u{1F1EB}\u{1F1F0}' },
  GBP: { name: 'British Pound', country: 'United Kingdom', flag: '\u{1F1EC}\u{1F1E7}' }, GEL: { name: 'Georgian Lari', country: 'Georgia', flag: '\u{1F1EC}\u{1F1EA}' },
  GGP: { name: 'Guernsey Pound', country: 'Guernsey', flag: '\u{1F1EC}\u{1F1EC}' }, GHS: { name: 'Ghanaian Cedi', country: 'Ghana', flag: '\u{1F1EC}\u{1F1ED}' },
  GIP: { name: 'Gibraltar Pound', country: 'Gibraltar', flag: '\u{1F1EC}\u{1F1EE}' }, GMD: { name: 'Gambian Dalasi', country: 'Gambia', flag: '\u{1F1EC}\u{1F1F2}' },
  GNF: { name: 'Guinean Franc', country: 'Guinea', flag: '\u{1F1EC}\u{1F1F3}' }, GTQ: { name: 'Guatemalan Quetzal', country: 'Guatemala', flag: '\u{1F1EC}\u{1F1F9}' },
  GYD: { name: 'Guyanese Dollar', country: 'Guyana', flag: '\u{1F1EC}\u{1F1FE}' }, HKD: { name: 'Hong Kong Dollar', country: 'Hong Kong', flag: '\u{1F1ED}\u{1F1F0}' },
  HNL: { name: 'Honduran Lempira', country: 'Honduras', flag: '\u{1F1ED}\u{1F1F3}' }, HRK: { name: 'Croatian Kuna', country: 'Croatia', flag: '\u{1F1ED}\u{1F1F7}' },
  HTG: { name: 'Haitian Gourde', country: 'Haiti', flag: '\u{1F1ED}\u{1F1F9}' }, HUF: { name: 'Hungarian Forint', country: 'Hungary', flag: '\u{1F1ED}\u{1F1FA}' },
  IDR: { name: 'Indonesian Rupiah', country: 'Indonesia', flag: '\u{1F1EE}\u{1F1E9}' }, ILS: { name: 'Israeli New Shekel', country: 'Israel', flag: '\u{1F1EE}\u{1F1F1}' },
  IMP: { name: 'Manx Pound', country: 'Isle of Man', flag: '\u{1F1EE}\u{1F1F2}' }, INR: { name: 'Indian Rupee', country: 'India', flag: '\u{1F1EE}\u{1F1F3}' },
  IQD: { name: 'Iraqi Dinar', country: 'Iraq', flag: '\u{1F1EE}\u{1F1F6}' }, IRR: { name: 'Iranian Rial', country: 'Iran', flag: '\u{1F1EE}\u{1F1F7}' },
  ISK: { name: 'Icelandic Króna', country: 'Iceland', flag: '\u{1F1EE}\u{1F1F8}' }, JEP: { name: 'Jersey Pound', country: 'Jersey', flag: '\u{1F1EF}\u{1F1EA}' },
  JMD: { name: 'Jamaican Dollar', country: 'Jamaica', flag: '\u{1F1EF}\u{1F1F2}' }, JOD: { name: 'Jordanian Dinar', country: 'Jordan', flag: '\u{1F1EF}\u{1F1F4}' },
  JPY: { name: 'Japanese Yen', country: 'Japan', flag: '\u{1F1EF}\u{1F1F5}' }, KES: { name: 'Kenyan Shilling', country: 'Kenya', flag: '\u{1F1F0}\u{1F1EA}' },
  KGS: { name: 'Kyrgystani Som', country: 'Kyrgyzstan', flag: '\u{1F1F0}\u{1F1EC}' }, KHR: { name: 'Cambodian Riel', country: 'Cambodia', flag: '\u{1F1F0}\u{1F1ED}' },
  KMF: { name: 'Comorian Franc', country: 'Comoros', flag: '\u{1F1F0}\u{1F1F2}' }, KPW: { name: 'North Korean Won', country: 'North Korea', flag: '\u{1F1F0}\u{1F1F5}' },
  KRW: { name: 'South Korean Won', country: 'South Korea', flag: '\u{1F1F0}\u{1F1F7}' }, KWD: { name: 'Kuwaiti Dinar', country: 'Kuwait', flag: '\u{1F1F0}\u{1F1FC}' },
  KYD: { name: 'Cayman Islands Dollar', country: 'Cayman Islands', flag: '\u{1F1F0}\u{1F1FE}' }, KZT: { name: 'Kazakhstani Tenge', country: 'Kazakhstan', flag: '\u{1F1F0}\u{1F1FF}' },
  LAK: { name: 'Laotian Kip', country: 'Laos', flag: '\u{1F1F1}\u{1F1E6}' }, LBP: { name: 'Lebanese Pound', country: 'Lebanon', flag: '\u{1F1F1}\u{1F1E7}' },
  LKR: { name: 'Sri Lankan Rupee', country: 'Sri Lanka', flag: '\u{1F1F1}\u{1F1F0}' }, LRD: { name: 'Liberian Dollar', country: 'Liberia', flag: '\u{1F1F1}\u{1F1F7}' },
  LSL: { name: 'Lesotho Loti', country: 'Lesotho', flag: '\u{1F1F1}\u{1F1F8}' }, LYD: { name: 'Libyan Dinar', country: 'Libya', flag: '\u{1F1F1}\u{1F1FE}' },
  MAD: { name: 'Moroccan Dirham', country: 'Morocco', flag: '\u{1F1F2}\u{1F1E6}' }, MDL: { name: 'Moldovan Leu', country: 'Moldova', flag: '\u{1F1F2}\u{1F1E9}' },
  MKD: { name: 'Macedonian Denar', country: 'North Macedonia', flag: '\u{1F1F2}\u{1F1F0}' }, MMK: { name: 'Myanmar Kyat', country: 'Myanmar', flag: '\u{1F1F2}\u{1F1F2}' },
  MNT: { name: 'Mongolian Tugrik', country: 'Mongolia', flag: '\u{1F1F2}\u{1F1F3}' }, MOP: { name: 'Macanese Pataca', country: 'Macau', flag: '\u{1F1F2}\u{1F1F4}' },
  MRU: { name: 'Mauritanian Ouguiya', country: 'Mauritania', flag: '\u{1F1F2}\u{1F1F7}' }, MUR: { name: 'Mauritian Rupee', country: 'Mauritius', flag: '\u{1F1F2}\u{1F1FA}' },
  MVR: { name: 'Maldivian Rufiyaa', country: 'Maldives', flag: '\u{1F1F2}\u{1F1FB}' }, MWK: { name: 'Malawian Kwacha', country: 'Malawi', flag: '\u{1F1F2}\u{1F1FC}' },
  MXN: { name: 'Mexican Peso', country: 'Mexico', flag: '\u{1F1F2}\u{1F1FD}' }, MYR: { name: 'Malaysian Ringgit', country: 'Malaysia', flag: '\u{1F1F2}\u{1F1FE}' },
  MZN: { name: 'Mozambican Metical', country: 'Mozambique', flag: '\u{1F1F2}\u{1F1FF}' }, NAD: { name: 'Namibian Dollar', country: 'Namibia', flag: '\u{1F1F3}\u{1F1E6}' },
  NGN: { name: 'Nigerian Naira', country: 'Nigeria', flag: '\u{1F1F3}\u{1F1EC}' }, NIO: { name: 'Nicaraguan Córdoba', country: 'Nicaragua', flag: '\u{1F1F3}\u{1F1EE}' },
  NOK: { name: 'Norwegian Krone', country: 'Norway', flag: '\u{1F1F3}\u{1F1F4}' }, NPR: { name: 'Nepalese Rupee', country: 'Nepal', flag: '\u{1F1F3}\u{1F1F5}' },
  NZD: { name: 'New Zealand Dollar', country: 'New Zealand', flag: '\u{1F1F3}\u{1F1FF}' }, OMR: { name: 'Omani Rial', country: 'Oman', flag: '\u{1F1F4}\u{1F1F2}' },
  PAB: { name: 'Panamanian Balboa', country: 'Panama', flag: '\u{1F1F5}\u{1F1E6}' }, PEN: { name: 'Peruvian Sol', country: 'Peru', flag: '\u{1F1F5}\u{1F1EA}' },
  PGK: { name: 'Papua New Guinean Kina', country: 'Papua New Guinea', flag: '\u{1F1F5}\u{1F1EC}' }, PHP: { name: 'Philippine Peso', country: 'Philippines', flag: '\u{1F1F5}\u{1F1ED}' },
  PKR: { name: 'Pakistani Rupee', country: 'Pakistan', flag: '\u{1F1F5}\u{1F1F0}' }, PLN: { name: 'Polish Złoty', country: 'Poland', flag: '\u{1F1F5}\u{1F1F1}' },
  PYG: { name: 'Paraguayan Guarani', country: 'Paraguay', flag: '\u{1F1F5}\u{1F1FE}' }, QAR: { name: 'Qatari Riyal', country: 'Qatar', flag: '\u{1F1F6}\u{1F1E6}' },
  RON: { name: 'Romanian Leu', country: 'Romania', flag: '\u{1F1F7}\u{1F1F4}' }, RSD: { name: 'Serbian Dinar', country: 'Serbia', flag: '\u{1F1F7}\u{1F1F8}' },
  RUB: { name: 'Russian Ruble', country: 'Russia', flag: '\u{1F1F7}\u{1F1FA}' }, RWF: { name: 'Rwandan Franc', country: 'Rwanda', flag: '\u{1F1F7}\u{1F1FC}' },
  SAR: { name: 'Saudi Riyal', country: 'Saudi Arabia', flag: '\u{1F1F8}\u{1F1E6}' }, SBD: { name: 'Solomon Islands Dollar', country: 'Solomon Islands', flag: '\u{1F1F8}\u{1F1E7}' },
  SCR: { name: 'Seychellois Rupee', country: 'Seychelles', flag: '\u{1F1F8}\u{1F1E8}' }, SDG: { name: 'Sudanese Pound', country: 'Sudan', flag: '\u{1F1F8}\u{1F1E9}' },
  SEK: { name: 'Swedish Krona', country: 'Sweden', flag: '\u{1F1F8}\u{1F1EA}' }, SGD: { name: 'Singapore Dollar', country: 'Singapore', flag: '\u{1F1F8}\u{1F1EC}' },
  SHP: { name: 'Saint Helena Pound', country: 'Saint Helena', flag: '\u{1F1F8}\u{1F1ED}' }, SLE: { name: 'Sierra Leonean Leone', country: 'Sierra Leone', flag: '\u{1F1F8}\u{1F1F1}' },
  SOS: { name: 'Somali Shilling', country: 'Somalia', flag: '\u{1F1F8}\u{1F1F4}' }, SRD: { name: 'Surinamese Dollar', country: 'Suriname', flag: '\u{1F1F8}\u{1F1F7}' },
  SSP: { name: 'South Sudanese Pound', country: 'South Sudan', flag: '\u{1F1F8}\u{1F1F8}' }, STN: { name: 'São Tomé Dobra', country: 'São Tomé & Príncipe', flag: '\u{1F1F8}\u{1F1F9}' },
  SYP: { name: 'Syrian Pound', country: 'Syria', flag: '\u{1F1F8}\u{1F1FE}' }, SZL: { name: 'Swazi Lilangeni', country: 'Eswatini', flag: '\u{1F1F8}\u{1F1FF}' },
  THB: { name: 'Thai Baht', country: 'Thailand', flag: '\u{1F1F9}\u{1F1ED}' }, TJS: { name: 'Tajikistani Somoni', country: 'Tajikistan', flag: '\u{1F1F9}\u{1F1EF}' },
  TMT: { name: 'Turkmenistani Manat', country: 'Turkmenistan', flag: '\u{1F1F9}\u{1F1F2}' }, TND: { name: 'Tunisian Dinar', country: 'Tunisia', flag: '\u{1F1F9}\u{1F1F3}' },
  TOP: { name: 'Tongan Pa\u02BBanga', country: 'Tonga', flag: '\u{1F1F9}\u{1F1F4}' }, TRY: { name: 'Turkish Lira', country: 'Turkey', flag: '\u{1F1F9}\u{1F1F7}' },
  TWD: { name: 'Taiwan Dollar', country: 'Taiwan', flag: '\u{1F1F9}\u{1F1FC}' }, TZS: { name: 'Tanzanian Shilling', country: 'Tanzania', flag: '\u{1F1F9}\u{1F1FF}' },
  UAH: { name: 'Ukrainian Hryvnia', country: 'Ukraine', flag: '\u{1F1FA}\u{1F1E6}' }, UGX: { name: 'Ugandan Shilling', country: 'Uganda', flag: '\u{1F1FA}\u{1F1EC}' },
  USD: { name: 'US Dollar', country: 'United States', flag: '\u{1F1FA}\u{1F1F8}' }, UYU: { name: 'Uruguayan Peso', country: 'Uruguay', flag: '\u{1F1FA}\u{1F1FE}' },
  UZS: { name: 'Uzbekistani Som', country: 'Uzbekistan', flag: '\u{1F1FA}\u{1F1FF}' }, VES: { name: 'Venezuelan Bolívar', country: 'Venezuela', flag: '\u{1F1FB}\u{1F1EA}' },
  VND: { name: 'Vietnamese Dong', country: 'Vietnam', flag: '\u{1F1FB}\u{1F1F3}' }, VUV: { name: 'Vanuatu Vatu', country: 'Vanuatu', flag: '\u{1F1FB}\u{1F1FA}' },
  WST: { name: 'Samoan Tala', country: 'Samoa', flag: '\u{1F1FC}\u{1F1F8}' }, XAF: { name: 'Central African CFA', country: 'CFA zone', flag: '\u{1F1E8}\u{1F1F2}' },
  XCD: { name: 'East Caribbean Dollar', country: 'East Caribbean', flag: '\u{1F1E6}\u{1F1EC}' }, XDR: { name: 'IMF Special Drawing Rights', country: 'International', flag: '\u{1F30D}' },
  XOF: { name: 'West African CFA', country: 'CFA zone', flag: '\u{1F1F8}\u{1F1F3}' }, XPF: { name: 'CFP Franc', country: 'French Pacific', flag: '\u{1F1F5}\u{1F1EB}' },
  YER: { name: 'Yemeni Rial', country: 'Yemen', flag: '\u{1F1FE}\u{1F1EA}' }, ZAR: { name: 'South African Rand', country: 'South Africa', flag: '\u{1F1FF}\u{1F1E6}' },
  ZMW: { name: 'Zambian Kwacha', country: 'Zambia', flag: '\u{1F1FF}\u{1F1F2}' }, ZWL: { name: 'Zimbabwean Dollar', country: 'Zimbabwe', flag: '\u{1F1FF}\u{1F1FC}' },
}
const CC_META = (code: string) => CURRENCY_META[code] || { name: code, country: code, flag: '\u{1F30D}' }

function CurrencyPane() {
  const wifi = useOS((s) => s.wifi)
  const airplane = useOS((s) => s.airplane)
  const netDriver = useOS((s) => s.drivers.internet)
  const netOff = !netDriver || airplane || !wifi
  const [rates, setRates] = useState<RatesResp | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [amount, setAmount] = useState('100')
  const [from, setFrom] = useState('USD')
  const [to, setTo] = useState('EUR')
  const [view, setView] = useState<'convert' | 'browse' | 'compare'>('convert')
  /* browse */
  const [ccQ, setCcQ] = useState('')
  const [ccShown, setCcShown] = useState(60)
  /* compare */
  const [cmpA, setCmpA] = useState('USD')
  const [cmpB, setCmpB] = useState('INR')

  const fetchRates = useCallback(async () => {
    setLoading(true)
    setErr('')
    try {
      const r = await fetch('/api/market?action=rates')
      const j = (await r.json()) as RatesResp & { ok?: boolean; error?: string }
      if (!r.ok || !j.ok || !j.rates) throw new Error(j.error || `HTTP ${r.status}`)
      setRates(j)
    } catch (e) {
      setErr(e instanceof Error && e.message !== 'load failed' ? e.message : 'Could not reach the exchange-rate service.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!netOff && !rates && !loading && !err) void fetchRates()
  }, [netOff, rates, loading, err, fetchRates])

  const codes = useMemo(() => (rates ? Object.keys(rates.rates).sort() : []), [rates])
  const metaCodes = useMemo(() => [...new Set([...Object.keys(CURRENCY_META), ...codes])].sort(), [codes])
  const amt = Number(amount)
  const valid = amount.trim() !== '' && !isNaN(amt)
  const rateFrom = from === 'USD' ? 1 : rates?.rates[from]
  const rateTo = to === 'USD' ? 1 : rates?.rates[to]
  const out = valid && rates && rateFrom && rateTo ? (amt / rateFrom) * rateTo : NaN
  const label = (c: string) => `${c} — ${CC_META(c).name}`

  if (netOff) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/15 px-6 py-14 text-center">
        <WifiOff className="h-8 w-8 text-slate-500" />
        <div className="text-sm font-medium text-slate-300">Currency exchange is offline</div>
        <div className="max-w-xs text-xs text-slate-500">Turn on WiFi (and disable airplane mode) to load every country’s exchange rates. Every other Kalkulator tool keeps working offline.</div>
        <button
          onClick={() => osApi().set({ wifi: true, airplane: false })}
          className="mt-1 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-500"
        >
          Turn on WiFi
        </button>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-200">Currency exchange</h2>
        <div className="flex items-center gap-1.5">
          {(['convert', 'browse', 'compare'] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold capitalize ${view === v ? 'bg-sky-600/30 text-sky-200 ring-1 ring-sky-500/40' : 'bg-white/5 text-slate-400 hover:bg-white/10'}`}>
              {v === 'convert' ? 'Converter' : v === 'browse' ? 'All countries' : 'Compare'}
            </button>
          ))}
          <button onClick={() => { setRates(null); void fetchRates() }} className="flex h-8 items-center gap-1.5 rounded-md bg-white/5 px-2.5 text-xs text-slate-300 hover:bg-white/12" title="Refresh rates">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>
      {loading && !rates ? (
        <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading live rates…
        </div>
      ) : err && !rates ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-950/20 px-6 py-10 text-center">
          <WifiOff className="h-7 w-7 text-rose-400" />
          <div className="text-xs text-rose-300">{err}</div>
          <button onClick={() => { setErr(''); void fetchRates() }} className="rounded-lg bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20">
            Retry
          </button>
        </div>
      ) : rates ? (
        <>
          {view === 'convert' && (
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr]">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-500">Amount</div>
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label="Amount"
                  className="h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-slate-100 outline-none focus:border-sky-500/60" />
                <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From currency"
                  className="mt-2 h-9 w-full rounded-lg border border-white/10 bg-[#161b28] px-2 text-sm text-slate-200 outline-none">
                  {metaCodes.map((c) => <option key={c} value={c}>{label(c)}</option>)}
                </select>
              </div>
              <div className="flex items-center justify-center">
                <button
                  onClick={() => { setFrom(to); setTo(from) }}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/8 text-slate-300 hover:bg-sky-600/40 hover:text-white"
                  title="Swap currencies"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                </button>
              </div>
              <div className="rounded-xl border border-sky-500/30 bg-sky-600/10 p-3">
                <div className="mb-1.5 text-[11px] uppercase tracking-wide text-sky-400/80">Converted</div>
                <div className="h-10 font-mono text-2xl font-bold leading-10 text-sky-300">{valid ? fmtX(out) : '—'}</div>
                <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="To currency"
                  className="mt-2 h-9 w-full rounded-lg border border-white/10 bg-[#161b28] px-2 text-sm text-slate-200 outline-none">
                  {metaCodes.map((c) => <option key={c} value={c}>{label(c)}</option>)}
                </select>
              </div>
            </div>
          )}

          {view === 'browse' && (
            <div>
              <div className="mb-2 flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input value={ccQ} onChange={(e) => { setCcQ(e.target.value); setCcShown(60) }} placeholder="Search any country or currency — India, Euro, Yen, Dirham…"
                    className="h-9 w-full rounded-xl border border-white/10 bg-black/30 pl-8 pr-3 text-xs text-slate-100 outline-none focus:border-sky-400/50"
                    aria-label="Search currencies" />
                </div>
                <span className="text-[10.5px] text-slate-500">{rates.count || codes.length} currencies</span>
              </div>
              {(() => {
                const qq = ccQ.trim().toLowerCase()
                const filtered = codes.filter((c) => {
                  const m = CC_META(c)
                  return !qq || c.toLowerCase().includes(qq) || m.name.toLowerCase().includes(qq) || m.country.toLowerCase().includes(qq)
                })
                const shown = filtered.slice(0, ccShown)
                return (
                  <div>
                    <div className="max-h-96 overflow-y-auto rounded-xl border border-white/10 os-scroll">
                      <table className="w-full text-left text-[11.5px]">
                        <thead className="sticky top-0 bg-[#121724] text-[10px] uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Currency</th>
                            <th className="px-3 py-2 font-semibold">Country</th>
                            <th className="px-3 py-2 text-right font-semibold">1 USD =</th>
                            <th className="px-3 py-2 text-right font-semibold">1 unit = USD</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shown.map((c) => {
                            const m = CC_META(c)
                            const r = rates.rates[c] || 0
                            return (
                              <tr key={c} className="border-t border-white/5 hover:bg-white/[0.04]">
                                <td className="px-3 py-2 font-mono font-bold text-slate-200">{m.flag} {c}</td>
                                <td className="px-3 py-2 text-slate-400">{m.name}</td>
                                <td className="px-3 py-2 text-right font-mono text-sky-300">{r ? r.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '—'}</td>
                                <td className="px-3 py-2 text-right font-mono text-slate-400">{r ? (1 / r).toFixed(4) : '—'}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    {filtered.length > shown.length && (
                      <div className="mt-2 flex justify-center">
                        <button onClick={() => setCcShown((n) => n + 60)} className="rounded-lg bg-white/5 px-4 py-2 text-[11px] text-slate-300 hover:bg-white/10">
                          Show more ({filtered.length - shown.length} left)
                        </button>
                      </div>
                    )}
                  </div>
                )
              })()}
            </div>
          )}

          {view === 'compare' && (
            <div>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr]">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-500">Currency A</div>
                  <select value={cmpA} onChange={(e) => setCmpA(e.target.value)} aria-label="Compare currency A" className="h-9 w-full rounded-lg border border-white/10 bg-[#161b28] px-2 text-sm text-slate-200 outline-none">
                    {metaCodes.map((c) => <option key={c} value={c}>{label(c)}</option>)}
                  </select>
                </div>
                <div className="flex items-center justify-center"><ArrowRightLeft className="h-4 w-4 text-slate-500" /></div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-500">Currency B</div>
                  <select value={cmpB} onChange={(e) => setCmpB(e.target.value)} aria-label="Compare currency B" className="h-9 w-full rounded-lg border border-white/10 bg-[#161b28] px-2 text-sm text-slate-200 outline-none">
                    {metaCodes.map((c) => <option key={c} value={c}>{label(c)}</option>)}
                  </select>
                </div>
              </div>
              {(() => {
                const a = rates.rates[cmpA], b = rates.rates[cmpB]
                if (!a || !b) return <div className="mt-3 text-xs text-amber-300">Rate for one of the selected currencies is missing.</div>
                const cross = b / a /* 1 A = cross B */
                const crossInv = a / b
                const diffPct = ((b - a) / a) * 100 /* A vs B per-USD strength gap */
                const MAJORS = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'INR', 'AED', 'AUD']
                return (
                  <div className="mt-3">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div className="rounded-xl border border-sky-500/30 bg-sky-600/10 p-3 text-center">
                        <div className="text-[10px] uppercase tracking-wide text-sky-400/80">1 {cmpA} equals</div>
                        <div className="font-mono text-xl font-bold text-sky-200">{cross.toLocaleString(undefined, { maximumFractionDigits: 4 })} {cmpB}</div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-center">
                        <div className="text-[10px] uppercase tracking-wide text-slate-500">1 {cmpB} equals</div>
                        <div className="font-mono text-xl font-bold text-slate-200">{crossInv.toLocaleString(undefined, { maximumFractionDigits: 4 })} {cmpA}</div>
                      </div>
                      <div className={`rounded-xl border p-3 text-center ${diffPct >= 0 ? 'border-emerald-500/30 bg-emerald-600/10' : 'border-rose-500/30 bg-rose-600/10'}`}>
                        <div className="text-[10px] uppercase tracking-wide text-slate-400">per-USD value gap</div>
                        <div className={`font-mono text-xl font-bold ${diffPct >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{diffPct >= 0 ? '+' : ''}{diffPct.toFixed(2)}%</div>
                      </div>
                    </div>
                    <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                      <div className="mb-2 text-[11px] font-semibold text-slate-300">side-by-side vs major currencies (1 unit of each column currency =)</div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-[11.5px]">
                          <thead>
                            <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                              <th className="px-2 py-1.5 font-semibold">vs</th>
                              <th className="px-2 py-1.5 text-right font-semibold">{cmpA}</th>
                              <th className="px-2 py-1.5 text-right font-semibold">{cmpB}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {MAJORS.filter((m) => rates.rates[m]).map((m) => {
                              const va = rates.rates[m] / a
                              const vb = rates.rates[m] / b
                              return (
                                <tr key={m} className="border-t border-white/5">
                                  <td className="px-2 py-1.5 font-mono font-bold text-slate-200">{CC_META(m).flag} {m}</td>
                                  <td className="px-2 py-1.5 text-right font-mono text-sky-300">{va.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                                  <td className="px-2 py-1.5 text-right font-mono text-slate-300">{vb.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )
              })()}
            </div>
          )}

          <p className="mt-3 text-[11px] text-slate-600">
            Base {rates.base} · {rates.count || codes.length} currencies · rates dated {rates.date} · source: exchangerate-api (via /api/market)
          </p>
        </>
      ) : null}
    </div>
  )
}

/* ---------------- main app ---------------- */

const RAIL: Array<{ id: string; label: string; icon: LucideIcon; hint: string }> = [
  { id: 'calc', label: 'Calculate', icon: CalcIcon, hint: 'Scientific keypad · DEG/RAD · memory · paper tape' },
  { id: 'graph', label: 'Graph', icon: LineChart, hint: 'Plot up to 3 curves of y = f(x) — fully offline' },
  { id: 'algebra', label: 'Algebra', icon: FunctionSquare, hint: 'Derivatives & linear equation solver' },
  { id: 'integral', label: 'Integrals', icon: AreaChart, hint: 'Definite integrals via Simpson\u2019s rule' },
  { id: 'units', label: 'Units', icon: ArrowRightLeft, hint: 'Height · weight · temperature · storage' },
  { id: 'electric', label: 'Electric', icon: Zap, hint: "Ohm's law & power solver" },
  { id: 'stocks', label: 'Stocks', icon: TrendingUp, hint: 'Every company live each second · click for candles + line graphs' },
  { id: 'currency', label: 'Currency', icon: Coins, hint: 'All-country rates · converter · compare (online)' },
]

export default function KalkulatorApp({ winId }: AppProps) {
  const [tab, setTab] = useState<string>('calc')
  const active = RAIL.find((r) => r.id === tab) ?? RAIL[0]
  return (
    <AppShell>
      <div className="flex min-h-0 flex-1">
        {/* section rail */}
        <nav className="os-scroll flex w-32 flex-none flex-col gap-0.5 overflow-y-auto border-r border-white/10 bg-[#121724] p-1.5" aria-label="Kalkulator sections">
          {RAIL.map((r) => {
            const Icon = r.icon
            const on = tab === r.id
            return (
              <button
                key={r.id}
                onClick={() => setTab(r.id)}
                className={`flex h-11 flex-none items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-all ${
                  on ? 'bg-sky-600/25 text-sky-300 ring-1 ring-sky-500/40' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
                aria-current={on ? 'page' : undefined}
              >
                <Icon className="h-4 w-4 flex-none" /> {r.label}
              </button>
            )
          })}
        </nav>

        {/* content */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex flex-none items-center gap-2 border-b border-white/10 px-4 py-2">
            <active.icon className="h-4 w-4 flex-none text-sky-300" />
            <span className="text-xs font-semibold text-slate-200">{active.label}</span>
            <span className="truncate text-[11px] text-slate-500">· {active.hint}</span>
            <span className="ml-auto flex-none rounded bg-white/5 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Kalkulator</span>
          </div>
          <div className="os-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
            {tab === 'calc' && <CalcPane winId={winId} />}
            {tab === 'graph' && <GraphPane />}
            {tab === 'algebra' && <AlgebraPane />}
            {tab === 'integral' && <IntegralPane />}
            {tab === 'units' && <UnitsPane />}
            {tab === 'electric' && <ElectricPane />}
            {tab === 'stocks' && <StocksPane />}
            {tab === 'currency' && <CurrencyPane />}
          </div>
        </div>
      </div>
    </AppShell>
  )
}
