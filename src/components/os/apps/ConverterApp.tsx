// REDSEC v5.0 — Sci Converter (units, math, graphs, algebra, integrals, electricity, currency)
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { compile, derivative, evaluate as mathEvaluate, simplify } from 'mathjs'
import {
  Ruler, Weight, Thermometer, Sigma, LineChart, FunctionSquare, AreaChart, Zap, HardDrive,
  Coins, RefreshCw, WifiOff, ArrowRightLeft, Loader2,
} from 'lucide-react'
import { AppShell } from './_shared'
import { useOS } from '@/lib/os/store'
import type { AppProps } from '@/lib/os/types'

/* typed accessor for store actions (OSStore interface lacks action declarations) */
type OSApi = {
  notify: (n: { title: string; body?: string; emoji?: string; kind?: 'info' | 'success' | 'warn' | 'error' | 'voice' }) => unknown
  set: (patch: Partial<Record<string, unknown>>) => void
}
const osApi = () => useOS.getState() as unknown as OSApi

/* ---------------- unit tables ---------------- */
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

function fmtX(n: number): string {
  if (!isFinite(n)) return '—'
  if (n !== 0 && (Math.abs(n) >= 1e12 || Math.abs(n) < 1e-6)) return n.toExponential(4)
  return String(Number(n.toPrecision(10)))
}

/* ---------------- generic unit pane ---------------- */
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

/* ---------------- temperature ---------------- */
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

/* ---------------- expression ---------------- */
function ExprPane() {
  const [expr, setExpr] = useState('2^10 + sqrt(144)')
  const result = useMemo<{ ok: boolean; val: string }>(() => {
    if (!expr.trim()) return { ok: false, val: '' }
    try {
      const v: unknown = mathEvaluate(expr)
      return { ok: true, val: typeof v === 'number' ? fmtX(v) : String(v) }
    } catch {
      return { ok: false, val: 'Invalid expression' }
    }
  }, [expr])
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold text-slate-200">Mathematical expression</h2>
      <input
        value={expr}
        onChange={(e) => setExpr(e.target.value)}
        aria-label="Expression"
        placeholder="e.g. 3! + 2*sin(pi/6) or log(1000)"
        className="h-12 w-full rounded-lg border border-white/10 bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none focus:border-sky-500/60"
      />
      <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-4">
        <div className="text-xs uppercase tracking-wide text-slate-500">Result</div>
        <div className={`mt-1 break-all font-mono text-2xl font-bold ${result.ok ? 'text-sky-300' : 'text-rose-400'}`}>
          {expr.trim() ? (result.ok ? result.val : result.val) : '—'}
        </div>
      </div>
      <p className="mt-3 text-[11px] text-slate-600">Full mathjs syntax: + − * / ^ ! % ( ) · sin cos tan log ln sqrt cbrt abs exp · pi, e</p>
    </div>
  )
}

/* ---------------- graph ---------------- */
function GraphPane() {
  const [expr, setExpr] = useState('sin(x) * x / 3')
  const [xmin, setXmin] = useState(-10)
  const [xmax, setXmax] = useState(10)
  const [yzoom, setYzoom] = useState(1)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const compiled = useMemo(() => {
    try {
      return { fn: compile(expr), error: '' }
    } catch {
      return { fn: null, error: 'Cannot parse function — use x as the variable, e.g. sin(x)+x^2' }
    }
  }, [expr])

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const parent = canvas.parentElement
    const W = Math.max(320, parent?.clientWidth ?? 640)
    const H = 340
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

    // sample
    const N = 700
    const xs: number[] = []
    const ys: number[] = []
    let ymin = Infinity
    let ymax = -Infinity
    for (let i = 0; i <= N; i++) {
      const x = x0 + ((x1 - x0) * i) / N
      let y = NaN
      if (compiled.fn) {
        try {
          const v = compiled.fn.evaluate({ x })
          y = typeof v === 'number' ? v : NaN
          if (!isFinite(y)) y = NaN
        } catch {
          y = NaN
        }
      }
      xs.push(x)
      ys.push(y)
      if (isFinite(y) && Math.abs(y) < 1e7) {
        ymin = Math.min(ymin, y)
        ymax = Math.max(ymax, y)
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
    // curve
    ctx.strokeStyle = '#38bdf8'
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
    if (!compiled.fn) {
      ctx.fillStyle = '#f87171'
      ctx.font = '12px ui-sans-serif, system-ui'
      ctx.fillText(compiled.error, pad, 40)
    }
  }, [compiled, xmin, xmax, yzoom])

  useEffect(() => {
    draw()
    const onResize = () => draw()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [draw])

  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold text-slate-200">Graph — y = f(x)</h2>
      <div className="mb-2 flex gap-2">
        <input value={expr} onChange={(e) => setExpr(e.target.value)} aria-label="Function"
          className="h-10 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none focus:border-sky-500/60" />
      </div>
      <div className="mb-2 grid gap-2 sm:grid-cols-3">
        <label className="flex items-center gap-2 text-[11px] text-slate-400">
          x min <input type="range" min={-50} max={0} step={1} value={xmin} onChange={(e) => setXmin(Number(e.target.value))} className="os-slider flex-1" />
          <span className="w-8 font-mono text-slate-300">{xmin}</span>
        </label>
        <label className="flex items-center gap-2 text-[11px] text-slate-400">
          x max <input type="range" min={0} max={50} step={1} value={xmax} onChange={(e) => setXmax(Number(e.target.value))} className="os-slider flex-1" />
          <span className="w-8 font-mono text-slate-300">{xmax}</span>
        </label>
        <label className="flex items-center gap-2 text-[11px] text-slate-400">
          y zoom <input type="range" min={0.2} max={5} step={0.1} value={yzoom} onChange={(e) => setYzoom(Number(e.target.value))} className="os-slider flex-1" />
          <span className="w-8 font-mono text-slate-300">{yzoom.toFixed(1)}</span>
        </label>
      </div>
      <div className="overflow-hidden rounded-xl border border-white/10">
        <canvas ref={canvasRef} className="block" />
      </div>
      <p className="mt-2 text-[11px] text-slate-600">Try sin(x)·x/3, x^2−4, 1/x, tan(x), sqrt(abs(x))</p>
    </div>
  )
}

/* ---------------- algebra ---------------- */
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

/* ---------------- integrals (Simpson) ---------------- */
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

/* ---------------- electricity ---------------- */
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
      <h2 className="mb-1 text-sm font-semibold text-slate-200">Ohm&apos;s law & power</h2>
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

/* ---------------- currency ---------------- */
interface RatesResp { base: string; date: string; rates: Record<string, number> }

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

  const fetchRates = useCallback(async () => {
    setLoading(true)
    setErr('')
    try {
      const r = await fetch('https://api.frankfurter.app/latest?from=USD')
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const data = (await r.json()) as RatesResp
      setRates(data)
    } catch {
      setErr('Could not reach exchange-rate service. Check the connection and retry.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!netOff && !rates && !loading && !err) void fetchRates()
  }, [netOff, rates, loading, err, fetchRates])

  const codes = rates ? ['USD', ...Object.keys(rates.rates).sort()] : []
  const amt = Number(amount)
  const valid = amount.trim() !== '' && !isNaN(amt)
  const rateFrom = from === 'USD' ? 1 : rates?.rates[from]
  const rateTo = to === 'USD' ? 1 : rates?.rates[to]
  const out = valid && rates && rateFrom && rateTo ? (amt / rateFrom) * rateTo : NaN

  if (netOff) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/15 px-6 py-14 text-center">
        <WifiOff className="h-8 w-8 text-slate-500" />
        <div className="text-sm font-medium text-slate-300">Currency converter is offline</div>
        <div className="max-w-xs text-xs text-slate-500">Turn on WiFi (and disable airplane mode) to load live exchange rates. All other converter tools keep working offline.</div>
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
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">Currency exchange</h2>
        <button onClick={() => { setRates(null); void fetchRates() }} className="flex h-8 items-center gap-1.5 rounded-md bg-white/5 px-2.5 text-xs text-slate-300 hover:bg-white/12" title="Refresh rates">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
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
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr]">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-500">Amount</div>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label="Amount"
                className="h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-slate-100 outline-none focus:border-sky-500/60" />
              <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From currency"
                className="mt-2 h-9 w-full rounded-lg border border-white/10 bg-[#161b28] px-2 text-sm text-slate-200 outline-none">
                {codes.map((c) => <option key={c} value={c}>{c}</option>)}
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
                {codes.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-slate-600">
            Base {rates.base} · rates dated {rates.date} · source: frankfurter.app (ECB)
          </p>
        </>
      ) : null}
    </div>
  )
}

/* ---------------- main app ---------------- */
const TABS = [
  { id: 'height', label: 'Height', icon: Ruler },
  { id: 'weight', label: 'Weight', icon: Weight },
  { id: 'temp', label: 'Temperature', icon: Thermometer },
  { id: 'expr', label: 'Expression', icon: Sigma },
  { id: 'graph', label: 'Graphs', icon: LineChart },
  { id: 'algebra', label: 'Algebra', icon: FunctionSquare },
  { id: 'integral', label: 'Integrals', icon: AreaChart },
  { id: 'electric', label: 'Electricity', icon: Zap },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'currency', label: 'Currency', icon: Coins },
] as const

type TabId = (typeof TABS)[number]['id']

export default function ConverterApp(_props: AppProps) {
  const [tab, setTab] = useState<TabId>('height')
  return (
    <AppShell>
      <div className="flex min-h-0 flex-1">
        {/* tab rail */}
        <nav className="os-scroll flex w-32 flex-none flex-col gap-0.5 overflow-y-auto border-r border-white/10 bg-[#121724] p-1.5" aria-label="Converter sections">
          {TABS.map((t) => {
            const Icon = t.icon
            const active = tab === t.id
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex h-11 flex-none items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-all ${
                  active ? 'bg-sky-600/25 text-sky-300 ring-1 ring-sky-500/40' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="h-4 w-4 flex-none" /> {t.label}
              </button>
            )
          })}
        </nav>

        {/* content */}
        <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {tab === 'height' && <UnitPane title="Height / distance" units={HEIGHT_UNITS} defaultFrom="cm" baseLabel="meters" />}
          {tab === 'weight' && <UnitPane title="Weight / mass" units={WEIGHT_UNITS} defaultFrom="kg" baseLabel="kilograms" />}
          {tab === 'temp' && <TempPane />}
          {tab === 'expr' && <ExprPane />}
          {tab === 'graph' && <GraphPane />}
          {tab === 'algebra' && <AlgebraPane />}
          {tab === 'integral' && <IntegralPane />}
          {tab === 'electric' && <ElectricPane />}
          {tab === 'storage' && <UnitPane title="Digital storage (1024-based)" units={STORE_UNITS} defaultFrom="MB" baseLabel="bytes" />}
          {tab === 'currency' && <CurrencyPane />}
        </div>
      </div>
    </AppShell>
  )
}
