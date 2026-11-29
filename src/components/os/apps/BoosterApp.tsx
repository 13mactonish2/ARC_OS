// REDSEC 5.0 — Booster App: the single speed hub. The old GPU app, Task
// Manager and Performance monitor are merged into one tabbed console:
//   Boost   — GPU Boost + Game Mode + VXR benchmark + hardware chips
//   GPU     — VXR-5 card identity, realtime FPS / frame-time / long tasks
//   Monitor — live CPU / memory / network charts, GPU·NPU·storage bars,
//             CPU-animation video, top processes (the old Performance app)
//   Tasks   — live process list with End-task control (the old Task Manager)
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AreaChart, Area, ResponsiveContainer, YAxis, Tooltip } from 'recharts'
import {
  Activity, AppWindow, ArrowDown, ArrowUp, Cpu, Gamepad2, Gauge, HardDrive, Info,
  Layers, MemoryStick, Network, Rocket, ShieldCheck, Timer, Upload, Video, Zap, X,
} from 'lucide-react'
import { AppShell, Toolbar } from './_shared'
import { useOS, APP_META } from '@/lib/os/store'
import { securityKernel, type ShieldId } from '@/lib/os/security'
import { fs, fmtSize } from '@/lib/os/fs'
import type { AppProps, FSNode, WinState } from '@/lib/os/types'
import { detectGpu, gpuScore, scoreBand, useFpsMeter, useGpuBoost, useGameMode, type GpuInfo } from '@/lib/os/gpu'
import { logSecEvent } from '@/lib/os/comm'

type Tab = 'boost' | 'gpu' | 'monitor' | 'tasks'

const TABS: Array<{ id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'boost', label: 'Boost', icon: Rocket },
  { id: 'gpu', label: 'GPU', icon: Cpu },
  { id: 'monitor', label: 'Monitor', icon: Gauge },
  { id: 'tasks', label: 'Tasks', icon: Activity },
]

/* ================= Monitor helpers (from the old Performance app) ================= */

type Pt = { t: string; cpu: number; mem: number; net: number }
type PerfMemory = { usedJSHeapSize: number; jsHeapSizeLimit: number }

const WINDOW = 40

function walk(v: number, min: number, max: number, step = 6): number {
  let n = v + (Math.random() * 2 - 1) * step
  if (Math.random() < 0.06) n += step * 2 // occasional spike
  return Math.max(min, Math.min(max, n))
}

function mkPoint(prev: Pt | undefined, tick: number): Pt {
  const memApi = (performance as unknown as { memory?: PerfMemory }).memory
  let mem: number
  if (memApi && memApi.jsHeapSizeLimit > 0) {
    mem = Math.round((memApi.usedJSHeapSize / memApi.jsHeapSizeLimit) * 100)
    mem = Math.max(35, Math.min(75, mem + Math.round((Math.random() * 2 - 1) * 2)))
  } else {
    mem = prev ? walk(prev.mem, 40, 70, 3) : 55
  }
  const cpu = prev ? walk(prev.cpu, 8, 45) : Math.round(18 + Math.random() * 14)
  const net = prev ? walk(prev.net, 2, 60, 9) : 12 + Math.random() * 10
  return { t: `${tick}s`, cpu: Math.round(cpu * 10) / 10, mem, net: Math.round(net * 10) / 10 }
}

const tipStyle = {
  background: '#161b28',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 10,
  fontSize: 11,
  color: '#e2e8f0',
  boxShadow: '0 8px 24px rgba(0,0,0,.45)',
} as const

function LiveChart({ data, dataKey, stroke, label, unit }: { data: Pt[]; dataKey: 'cpu' | 'mem' | 'net'; stroke: string; label: string; unit: string }) {
  const last = data[data.length - 1]
  return (
    <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
          <span className="h-2 w-2 rounded-full" style={{ background: stroke }} />
          {label}
        </div>
        <div className="font-mono text-sm font-semibold" style={{ color: stroke }}>
          {last ? last[dataKey].toFixed(1) : '—'}
          {unit}
        </div>
      </div>
      <div className="h-28">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
            <defs>
              <linearGradient id={`g-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={stroke} stopOpacity={0.45} />
                <stop offset="100%" stopColor={stroke} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <YAxis domain={[0, 100]} width={26} tick={{ fill: '#475569', fontSize: 9 }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tipStyle} labelStyle={{ color: '#94a3b8' }} formatter={(v) => [`${Number(v).toFixed(1)}${unit}`, label]} />
            <Area type="monotone" dataKey={dataKey} stroke={stroke} strokeWidth={2} fill={`url(#g-${dataKey})`} isAnimationActive={false} dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function UsageBar({ value, stroke }: { value: number; stroke: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, value)}%`, background: stroke }} />
    </div>
  )
}

/* ================= Task helpers (from the old Task Manager app) ================= */

/** seed derived from the char codes of a window id */
function seedOf(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h += id.charCodeAt(i)
  return h
}

/** app CPU% — base 0.5–18% seeded by id, oscillating with a slow sine + small jitter */
function appCpu(seed: number, tick: number): number {
  const base = 0.5 + (seed % 1700) / 100 // 0.5 … 17.5
  const osc = Math.sin(tick / 5 + (seed % 13)) * base * 0.35
  const jit = (Math.random() - 0.5) * 0.6
  return Math.round(Math.min(18, Math.max(0.5, base + osc + jit)) * 10) / 10
}

/** app Memory MB — stable-ish per row (80–420MB) with a gentle wobble */
function appMem(seed: number, tick: number): number {
  const base = 80 + (seed % 341) // 80 … 420
  const wobble = Math.sin(tick / 7 + (seed % 7)) * 4
  return Math.round(Math.min(420, Math.max(80, base + wobble)))
}

interface SysProc {
  name: string
  cpu: number
  mem: number
}

/** static system processes — End task is refused with a "Permission denied" toast */
const SYS_PROCS: SysProc[] = [
  { name: 'velikan.service', cpu: 1.8, mem: 96 }, // the Velikan anti-virus
  { name: 'redsec-wm', cpu: 2.1, mem: 88 },
  { name: 'systemd(1)', cpu: 0.1, mem: 12 },
  { name: 'pulseaudio', cpu: 0.5, mem: 34 },
  { name: 'NetworkManager', cpu: 0.3, mem: 22 },
  { name: 'redsec-desktop', cpu: 1.1, mem: 64 },
  { name: 'vxr5-compositor.service', cpu: 2.6, mem: 112 }, // the Booster GPU compositor
]

interface ProcRow {
  key: string
  name: string
  cpu: number
  mem: number
  kind: 'app' | 'sys' | 'kernel'
  color?: string
  winId?: string
  shield?: ShieldId
}

function fmtUptime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s` : m > 0 ? `${m}m ${String(ss).padStart(2, '0')}s` : `${ss}s`
}

function StatCard({ icon, label, value, tone = 'slate' }: { icon: React.ReactNode; label: string; value: string; tone?: 'rose' | 'slate' }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#161b28] p-2.5">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
        <span className={tone === 'rose' ? 'text-rose-400' : 'text-slate-400'}>{icon}</span>
        {label}
      </div>
      <div className={`mt-1 font-mono text-lg font-semibold ${tone === 'rose' ? 'text-rose-300' : 'text-slate-100'}`}>{value}</div>
    </div>
  )
}

/* ================= main ================= */

export default function BoosterApp({ winId }: AppProps) {
  /* --- gpu console state (old GpuApp) --- */
  const [info] = useState<GpuInfo>(() => detectGpu())
  const { fps, frameMs, history } = useFpsMeter()
  const { boost, setBoost } = useGpuBoost()
  const { gameMode, setGameMode } = useGameMode()
  const [score, setScore] = useState<number | null>(null)
  const [benchBusy, setBenchBusy] = useState(false)
  const [longTasks, setLongTasks] = useState(0)

  /* --- shared os state --- */
  const windows = useOS((s) => s.windows)
  const gpuDriver = useOS((s) => s.drivers.gpu)
  const sessionStart = useOS((s) => s.sessionStart)

  /* --- monitor state (old PerformanceApp) --- */
  const [tab, setTab] = useState<Tab>('boost')
  const [data, setData] = useState<Pt[]>(() => {
    const arr: Pt[] = []
    let p: Pt | undefined
    for (let i = 0; i < WINDOW; i++) {
      p = mkPoint(p, i - WINDOW)
      arr.push(p)
    }
    return arr
  })
  const [tick, setTick] = useState(0)
  const [npu, setNpu] = useState(14)
  const [quota, setQuota] = useState<number | null>(null)
  const [fsUsed, setFsUsed] = useState(0)
  const [animUrl, setAnimUrl] = useState('')
  const [animName, setAnimName] = useState('')
  const [busy, setBusy] = useState(false)
  const [cpuAsc, setCpuAsc] = useState(false)
  const tickRef = useRef(0)

  /* long-task monitor (30s window) */
  useEffect(() => {
    let count = 0
    let obs: PerformanceObserver | null = null
    try {
      obs = new PerformanceObserver((list) => {
        count += list.getEntries().length
      })
      obs.observe({ entryTypes: ['longtask'] })
    } catch { /* unsupported */ }
    const iv = setInterval(() => setLongTasks(count), 2000)
    return () => {
      obs?.disconnect()
      clearInterval(iv)
    }
  }, [])

  /* find persisted CPU animation video */
  useEffect(() => {
    const nodes = fs
      .all()
      .filter((n: FSNode) => !n.trashed && n.meta?.kind === 'cpuanim')
      .sort((a, b) => b.modifiedAt - a.modifiedAt)
    const latest = nodes[0]
    if (latest) {
      fs.blobUrl(latest.id).then((u) => {
        if (u) {
          setAnimUrl(u)
          setAnimName(latest.name)
        }
      })
    }
    setFsUsed(fs.usedSize())
  }, [])

  /* storage estimate */
  useEffect(() => {
    let dead = false
    try {
      navigator.storage
        ?.estimate?.()
        .then((e) => {
          if (!dead) setQuota(e.quota || null)
        })
        .catch(() => {})
    } catch {}
    return () => {
      dead = true
    }
  }, [])

  /* single 1s heartbeat — feeds the monitor series, task metrics & uptime */
  useEffect(() => {
    const iv = setInterval(() => {
      tickRef.current++
      setTick((v) => v + 1)
      setData((prev) => {
        const next = mkPoint(prev[prev.length - 1], tickRef.current)
        return [...prev.slice(-(WINDOW - 1)), next]
      })
      setNpu((n) => walk(n, 5, 34, 4))
    }, 1000)
    return () => clearInterval(iv)
  }, [])

  async function uploadAnim(file: File) {
    setBusy(true)
    try {
      const node = await fs.addFile('videos', file.name, {
        blob: file,
        mime: file.type || 'video/mp4',
        meta: { kind: 'cpuanim' },
      })
      const url = await fs.blobUrl(node.id)
      setAnimUrl(url)
      setAnimName(node.name)
      setFsUsed(fs.usedSize())
      useOS.getState().notify({ title: 'CPU animation set', body: `${node.name} now plays inside the CPU gauge`, kind: 'success', emoji: '🎬' })
    } catch {
      useOS.getState().notify({ title: 'Could not load that video', kind: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const runBench = () => {
    setBenchBusy(true)
    setTimeout(() => {
      const s = gpuScore()
      setScore(s)
      setBenchBusy(false)
      logSecEvent('system', `VXR benchmark complete — score ${s} (${scoreBand(s)})`)
    }, 900)
  }

  /* --- monitor derived --- */
  const cur = data[data.length - 1]
  const gpuUsage = gpuDriver ? Math.min(98, 18 + (cur?.cpu ?? 20) * 1.4 + Math.max(0, (cur?.net ?? 5) - 30)) : 0
  const storagePct = quota ? Math.min(100, ((quota * 0.002 + fsUsed) / quota) * 100) : Math.min(100, (fsUsed / (512 * 1024 * 1024)) * 100 + 4)

  /* --- tasks derived --- */
  const rows = useMemo<ProcRow[]>(() => {
    const list: ProcRow[] = windows.map((w: WinState) => {
      const seed = seedOf(w.id)
      return {
        key: w.id,
        name: APP_META[w.appId]?.name ?? w.appId,
        cpu: appCpu(seed, tick),
        mem: appMem(seed, tick),
        kind: 'app',
        color: APP_META[w.appId]?.color ?? '#64748b',
        winId: w.id,
      }
    })
    SYS_PROCS.forEach((p, i) => {
      list.push({
        key: p.name,
        name: p.name,
        cpu: Math.round(Math.max(0.1, p.cpu + Math.sin(tick / 4 + i * 1.7) * 0.15) * 10) / 10,
        mem: p.mem,
        kind: 'sys',
      })
    })
    // REDSEC Kernel Guard daemons — real measured CPU (ms worked per window)
    // and heap-share memory from the live security kernel, not simulated values
    if (securityKernel.booted) {
      for (const m of securityKernel.modules) {
        const { cpu, mem } = securityKernel.procStats(m.id)
        list.push({ key: m.id, name: `redsec-${m.id}.service`, cpu: Math.max(0.1, cpu), mem, kind: 'kernel', shield: m.id })
      }
    }
    return list
  }, [windows, tick])

  const sorted = useMemo(() => [...rows].sort((a, b) => (cpuAsc ? a.cpu - b.cpu : b.cpu - a.cpu)), [rows, cpuAsc])
  const totalCpu = Math.min(99.9, rows.reduce((a, r) => a + r.cpu, 0))
  const totalMem = Math.round(rows.reduce((a, r) => a + r.mem, 0))
  const procs = windows.length + 47

  const endTask = (row: ProcRow) => {
    if (row.kind === 'app' && row.winId) {
      useOS.getState().closeWindow(row.winId)
      useOS.getState().notify({ title: `✅ Ended ${row.name}`, body: `${row.name} window closed`, kind: 'success' })
    } else {
      useOS.getState().notify({
        title: 'Permission denied',
        body: `${row.name.replace(/\.service$/, '')} is a protected system process`,
        kind: 'error',
      })
    }
  }

  return (
    <AppShell>
      <Toolbar>
        <Rocket className="h-4 w-4 text-violet-400" />
        <span className="text-xs font-semibold text-slate-100">Booster App</span>
        <span className="ml-1 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-bold text-violet-300">VXR-5</span>
        <div className="ml-2 flex items-center gap-0.5" role="tablist" aria-label="Booster sections">
          {TABS.map((t) => {
            const Icon = t.icon
            const active = tab === t.id
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`flex h-7 items-center gap-1 rounded-lg px-2.5 text-[10px] font-bold transition-colors ${
                  active ? 'bg-violet-500/25 text-violet-200' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3 w-3" /> {t.label}
              </button>
            )
          })}
        </div>
        <span className="ml-auto flex items-center gap-1.5 text-[10px] text-slate-500">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" /> live · 1s
        </span>
      </Toolbar>

      <div className="min-h-0 flex-1 overflow-y-auto os-scroll p-4">
        <div className="mx-auto grid max-w-4xl gap-3">
          {/* ================================ BOOST ================================ */}
          {tab === 'boost' && (
            <>
              {/* benchmark */}
              <section className="rounded-xl border border-white/10 bg-[#141926] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Gauge className="h-3.5 w-3.5 text-violet-300" /> VXR benchmark
                </div>
                <div className="mt-2 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={runBench}
                    disabled={benchBusy}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-violet-600 px-4 text-[11px] font-bold text-white hover:bg-violet-500 disabled:opacity-50"
                  >
                    {benchBusy ? 'Running…' : score ? 'Re-run benchmark' : 'Run benchmark'}
                  </button>
                  {benchBusy && <Zap className="h-4 w-4 animate-pulse text-violet-300" />}
                  {score !== null && !benchBusy && (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-2xl font-bold text-violet-300">{score.toLocaleString()}</span>
                        <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[9px] font-bold text-violet-300">{scoreBand(score)}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400" style={{ width: `${Math.min(100, (score / 60000) * 100)}%` }} />
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* boost + game mode */}
              <section className="grid gap-3 sm:grid-cols-2">
                <div className={`rounded-xl border p-4 transition-colors ${boost ? 'border-violet-400/40 bg-violet-500/10' : 'border-white/10 bg-[#141926]'}`}>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <Rocket className={`h-3.5 w-3.5 ${boost ? 'text-violet-300' : 'text-slate-500'}`} /> GPU Boost
                  </div>
                  <p className="mt-1.5 text-[10px] leading-snug text-slate-500">Blur off, windows &amp; media promoted to GPU layers, compositing priority — smoother multitasking and video.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setBoost(!boost)
                      logSecEvent('system', boost ? 'GPU Boost disengaged' : 'GPU Boost engaged — blur reduced, compositing on GPU')
                    }}
                    aria-pressed={boost}
                    className={`mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold transition-colors ${boost ? 'bg-violet-500 text-white' : 'bg-white/8 text-slate-200 hover:bg-white/15'}`}
                  >
                    <Zap className="h-3.5 w-3.5" /> {boost ? 'Boost engaged' : 'Boost off'}
                  </button>
                </div>
                <div className={`rounded-xl border p-4 transition-colors ${gameMode ? 'border-lime-400/40 bg-lime-500/10' : 'border-white/10 bg-[#141926]'}`}>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <Gamepad2 className={`h-3.5 w-3.5 ${gameMode ? 'text-lime-300' : 'text-slate-500'}`} /> Game Mode
                  </div>
                  <p className="mt-1.5 text-[10px] leading-snug text-slate-500">Trims shadows, shortens transitions and reserves frame budget for Gaming Hub emulators.</p>
                  <button
                    type="button"
                    onClick={() => setGameMode(!gameMode)}
                    aria-pressed={gameMode}
                    className={`mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold transition-colors ${gameMode ? 'bg-lime-500 text-[#15230a]' : 'bg-white/8 text-slate-200 hover:bg-white/15'}`}
                  >
                    <Gamepad2 className="h-3.5 w-3.5" /> {gameMode ? 'Game Mode active' : 'Game Mode off'}
                  </button>
                  {gameMode && (
                    <div className="mt-2 flex items-center gap-1 rounded-lg bg-lime-500/15 px-2 py-1 text-[9px] text-lime-300">
                      <Info className="h-3 w-3 flex-none" /> close heavy apps for the cleanest frame pacing
                    </div>
                  )}
                </div>
              </section>

              {/* quick system pulse */}
              <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <StatCard icon={<Cpu className="h-3.5 w-3.5" />} label="CPU" value={`${totalCpu.toFixed(1)}%`} tone="rose" />
                <StatCard icon={<MemoryStick className="h-3.5 w-3.5" />} label="Memory" value={`${totalMem.toLocaleString()} MB`} />
                <StatCard icon={<AppWindow className="h-3.5 w-3.5" />} label="Running apps" value={String(windows.length)} />
                <StatCard icon={<Timer className="h-3.5 w-3.5" />} label="Uptime" value={fmtUptime(Date.now() - sessionStart)} />
              </section>

              {/* hardware chips */}
              <section className="flex flex-wrap gap-1.5 text-[9px] text-slate-400">
                {typeof navigator !== 'undefined' && (
                  <>
                    <span className="rounded-full bg-white/5 px-2.5 py-1">DPR {window.devicePixelRatio}×</span>
                    <span className="rounded-full bg-white/5 px-2.5 py-1">{navigator.hardwareConcurrency || '?'} threads</span>
                    {(navigator as Navigator & { deviceMemory?: number }).deviceMemory ? (
                      <span className="rounded-full bg-white/5 px-2.5 py-1">{(navigator as Navigator & { deviceMemory?: number }).deviceMemory} GB RAM</span>
                    ) : null}
                    {(performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory ? (
                      <span className="rounded-full bg-white/5 px-2.5 py-1">
                        heap {Math.round((performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory!.usedJSHeapSize / 1048576)} / {Math.round((performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory!.jsHeapSizeLimit / 1048576)} MB
                      </span>
                    ) : null}
                  </>
                )}
              </section>

              <div className="pb-1 text-center text-[9px] text-slate-600">
                Booster App 5.0 · VXR-5 drivers v5.0.13 · RedSec graphics bridge · RedSec microkernel scheduler
              </div>
            </>
          )}

          {/* ================================ GPU ================================ */}
          {tab === 'gpu' && (
            <>
              {/* card identity */}
              <section className="rounded-xl border border-white/10 bg-[#141926] p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 flex-none items-center justify-center rounded-xl bg-violet-500/15">
                    <Cpu className="h-6 w-6 text-violet-300" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-100">REDSEC VXR-5 Virtual GPU</div>
                    <div className="mt-0.5 break-words text-[11px] text-slate-400">{info?.renderer || 'Detecting renderer…'}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[9px]">
                      <span className={`rounded-full px-2 py-0.5 font-bold ${info?.software ? 'bg-amber-500/15 text-amber-300' : 'bg-sky-500/15 text-sky-300'}`}>
                        {info ? (info.software ? 'Software fallback' : 'Dedicated · hardware accelerated') : '…'}
                      </span>
                      {info?.webgl2 && <span className="rounded-full bg-violet-500/15 px-2 py-0.5 font-bold text-violet-300">WebGL2</span>}
                      {info && <span className="rounded-full bg-white/5 px-2 py-0.5 text-slate-400">max texture {info.maxTexture}px</span>}
                      {info && <span className="rounded-full bg-white/5 px-2 py-0.5 text-slate-400">{info.vendor}</span>}
                    </div>
                  </div>
                </div>
              </section>

              {/* realtime monitor */}
              <section className="rounded-xl border border-white/10 bg-[#141926] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Activity className="h-3.5 w-3.5 text-violet-300" /> Realtime monitor
                </div>
                <div className="mt-3 flex items-end gap-6">
                  <div>
                    <div className="font-mono text-4xl font-bold leading-none text-violet-300">{fps}</div>
                    <div className="mt-1 text-[9px] uppercase tracking-wider text-slate-500">FPS</div>
                  </div>
                  <div>
                    <div className="font-mono text-xl font-bold leading-none text-slate-200">{frameMs}<span className="text-[10px] text-slate-500"> ms</span></div>
                    <div className="mt-1 text-[9px] uppercase tracking-wider text-slate-500">frame time</div>
                  </div>
                  <div>
                    <div className="font-mono text-xl font-bold leading-none text-slate-200">{longTasks}</div>
                    <div className="mt-1 text-[9px] uppercase tracking-wider text-slate-500">long tasks / 30s</div>
                  </div>
                </div>
                {/* hand-drawn sparkline */}
                <div className="mt-3">
                  <FpsChart history={history} />
                </div>
              </section>
            </>
          )}

          {/* ================================ MONITOR ================================ */}
          {tab === 'monitor' && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              {/* left: charts */}
              <div className="space-y-4 xl:col-span-2">
                <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#161b28]">
                  {animUrl && (
                    <video src={animUrl} autoPlay loop muted playsInline className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20" aria-hidden="true" />
                  )}
                  <div className="relative p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                        <Cpu className="h-4 w-4 text-sky-400" /> CPU — RedSec A16 Bionic (sim)
                        {animName && <span className="ml-1 flex items-center gap-1 rounded-full bg-black/40 px-2 py-0.5 text-[10px] text-slate-400"><Video className="h-3 w-3" /> {animName}</span>}
                      </div>
                      <div className="font-mono text-sm font-semibold text-sky-400">{cur?.cpu.toFixed(1) ?? '—'}%</div>
                    </div>
                    <div className="h-32">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                          <defs>
                            <linearGradient id="g-cpu-big" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.5} />
                              <stop offset="100%" stopColor="#38bdf8" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <YAxis domain={[0, 100]} width={26} tick={{ fill: '#475569', fontSize: 9 }} axisLine={false} tickLine={false} />
                          <Tooltip contentStyle={tipStyle} labelStyle={{ color: '#94a3b8' }} formatter={(v) => [`${Number(v).toFixed(1)}%`, 'CPU']} />
                          <Area type="monotone" dataKey="cpu" stroke="#38bdf8" strokeWidth={2} fill="url(#g-cpu-big)" isAnimationActive={false} dot={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <label className="mt-3 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-white/5 px-3 text-xs text-slate-200 hover:bg-white/10">
                      <Upload className="h-3.5 w-3.5" /> {busy ? 'Loading…' : animUrl ? 'Replace CPU animation video' : 'Upload CPU animation video'}
                      <input
                        type="file"
                        accept="video/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) void uploadAnim(f)
                          e.currentTarget.value = ''
                        }}
                      />
                    </label>
                  </div>
                </div>

                <LiveChart data={data} dataKey="mem" stroke="#fb7185" label="Memory" unit="%" />
                <LiveChart data={data} dataKey="net" stroke="#fbbf24" label="Network I/O" unit="%" />
              </div>

              {/* right: cards */}
              <div className="space-y-4">
                <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
                  <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-300">
                    <span className="flex items-center gap-2"><Zap className="h-4 w-4 text-amber-400" /> GPU</span>
                    <span className="font-mono text-amber-400">{gpuUsage.toFixed(0)}%</span>
                  </div>
                  <UsageBar value={gpuUsage} stroke="linear-gradient(90deg,#f59e0b,#fbbf24)" />
                  <div className="mt-1.5 text-[10px] text-slate-500">{gpuDriver ? 'RedSec Graphics driver — functioning' : 'GPU driver disabled — usage pinned to 0'}</div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
                  <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-300">
                    <span className="flex items-center gap-2"><Activity className="h-4 w-4 text-teal-400" /> NPU (Neural Engine)</span>
                    <span className="font-mono text-teal-400">{npu.toFixed(0)}%</span>
                  </div>
                  <UsageBar value={npu} stroke="linear-gradient(90deg,#0d9488,#2dd4bf)" />
                  <div className="mt-1.5 text-[10px] text-slate-500">Accelerating on-device voice commands</div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
                  <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-300">
                    <span className="flex items-center gap-2"><HardDrive className="h-4 w-4 text-sky-400" /> Storage</span>
                    <span className="font-mono text-sky-400">{storagePct.toFixed(1)}%</span>
                  </div>
                  <UsageBar value={storagePct} stroke="linear-gradient(90deg,#0284c7,#38bdf8)" />
                  <div className="mt-1.5 text-[10px] text-slate-500">
                    OS files {fmtSize(fsUsed)}{quota ? ` · device quota ≈ ${fmtSize(quota)}` : ''}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
                    <div className="flex items-center gap-2 text-xs text-slate-400"><Layers className="h-3.5 w-3.5" /> Processes</div>
                    <div className="mt-1.5 text-xl font-semibold text-slate-100">{procs}</div>
                    <div className="text-[10px] text-slate-500">{windows.length} windows + 47 system</div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
                    <div className="flex items-center gap-2 text-xs text-slate-400"><MemoryStick className="h-3.5 w-3.5" /> Uptime</div>
                    <div className="mt-1.5 font-mono text-sm font-semibold text-slate-100">{fmtUptime(Date.now() - sessionStart)}</div>
                    <div className="text-[10px] text-slate-500">This session</div>
                  </div>
                  <div className="col-span-2 rounded-xl border border-white/10 bg-[#161b28] p-4">
                    <div className="flex items-center gap-2 text-xs text-slate-400"><Network className="h-3.5 w-3.5" /> Network summary</div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                      {[
                        ['Down', `${(cur?.net ?? 0).toFixed(1)} %`],
                        ['Peaks/h', '37'],
                        ['Driver', gpuDriver ? 'OK' : '—'],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-black/30 py-2">
                          <div className="text-[10px] uppercase tracking-wide text-slate-500">{k}</div>
                          <div className="text-xs font-semibold text-slate-200">{v}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
                  <div className="mb-2 text-xs font-medium text-slate-300">Top processes</div>
                  <div className="max-h-44 space-y-1 overflow-y-auto os-scroll pr-1">
                    {[
                      ['falcon.kernel', 6.2],
                      ['window_compositor', 4.1],
                      ['voice_engine', 3.3],
                      ['fs_daemon', 2.7],
                      ['update_watcher', 1.9],
                    ].map(([n, v]) => (
                      <div key={n as string} className="flex h-9 items-center justify-between rounded-lg bg-black/25 px-3 text-[11px]">
                        <span className="font-mono text-slate-300">{n}</span>
                        <span className="font-mono text-sky-400">{((v as number) + ((cur?.cpu ?? 20) > 35 ? 1.8 : 0)).toFixed(1)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================ TASKS ================================ */}
          {tab === 'tasks' && (
            <div className="grid gap-3">
              {/* summary cards */}
              <div className="grid flex-none grid-cols-2 gap-2 lg:grid-cols-4">
                <StatCard icon={<Cpu className="h-3.5 w-3.5" />} label="CPU" value={`${totalCpu.toFixed(1)}%`} tone="rose" />
                <StatCard icon={<MemoryStick className="h-3.5 w-3.5" />} label="Memory" value={`${totalMem.toLocaleString()} MB`} />
                <StatCard icon={<AppWindow className="h-3.5 w-3.5" />} label="Running apps" value={String(windows.length)} />
                <StatCard icon={<Timer className="h-3.5 w-3.5" />} label="Uptime" value={fmtUptime(Date.now() - sessionStart)} />
              </div>

              {/* processes table */}
              <div className="overflow-hidden rounded-xl border border-white/10 bg-[#10141f]">
                <table className="w-full border-separate border-spacing-0 text-xs">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="sticky top-0 z-10 border-b border-white/10 bg-[#10141f] px-2 py-2 font-semibold">Process</th>
                      <th className="sticky top-0 z-10 border-b border-white/10 bg-[#10141f] px-2 py-2 font-semibold">
                        <button
                          type="button"
                          onClick={() => setCpuAsc((v) => !v)}
                          title="Sort by CPU"
                          className="flex items-center gap-1 uppercase tracking-wider transition-colors hover:text-rose-300"
                        >
                          CPU {cpuAsc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                        </button>
                      </th>
                      <th className="sticky top-0 z-10 border-b border-white/10 bg-[#10141f] px-2 py-2 font-semibold">Memory</th>
                      <th className="sticky top-0 z-10 border-b border-white/10 bg-[#10141f] px-2 py-2 font-semibold">Status</th>
                      <th className="sticky top-0 z-10 border-b border-white/10 bg-[#10141f] px-2 py-2 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((r) => (
                      <tr key={r.key} className="border-b border-white/5 hover:bg-white/[0.03]">
                        <td className="border-b border-white/5 px-2 py-1.5">
                          <div className="flex items-center gap-2">
                            {r.kind === 'app' ? (
                              <span className="h-2 w-2 flex-none rounded-full" style={{ background: r.color }} />
                            ) : (
                              <ShieldCheck className="h-3.5 w-3.5 flex-none text-rose-400" />
                            )}
                            <span className="truncate font-mono text-[11px] text-slate-200">{r.name}</span>
                            {r.winId === winId && <span className="flex-none rounded bg-violet-500/15 px-1 text-[9px] text-violet-300">this window</span>}
                          </div>
                        </td>
                        <td className="border-b border-white/5 px-2 py-1.5 font-mono text-slate-300">{r.cpu.toFixed(1)}%</td>
                        <td className="border-b border-white/5 px-2 py-1.5 font-mono text-slate-300">{r.mem} MB</td>
                        <td className="border-b border-white/5 px-2 py-1.5">
                          {r.kind === 'kernel' && r.shield ? (
                            <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-sky-300" title={securityKernel.modules.find((m) => m.id === r.shield)?.desc}>
                              <ShieldCheck className="h-2.5 w-2.5" /> Kernel
                            </span>
                          ) : r.kind === 'sys' ? (
                            <span className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-300">
                              <ShieldCheck className="h-2.5 w-2.5" /> System
                            </span>
                          ) : (
                            <span className="text-[11px] text-sky-400">Running</span>
                          )}
                        </td>
                        <td className="border-b border-white/5 px-2 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => endTask(r)}
                            title={r.kind === 'sys' ? 'Protected system process' : `End ${r.name}`}
                            className="inline-flex h-6 items-center gap-1 rounded-md bg-white/5 px-2 text-[10px] text-slate-300 transition-colors hover:bg-rose-600/80 hover:text-white"
                          >
                            <X className="h-3 w-3" /> End task
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-none items-center justify-between px-1 text-[10px] text-slate-500">
                <span>Booster task manager · {rows.length} processes</span>
                <span className="font-mono">
                  {securityKernel.booted ? `${securityKernel.modules.length} kernel · ` : ''}{SYS_PROCS.length} system · {rows.filter((r) => r.kind === 'app').length} apps
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  )
}

/** hand-drawn FPS sparkline (no chart libs) */
function FpsChart({ history }: { history: number[] }) {
  const HEIGHT = 56
  const W = 560
  const pts = history.length ? history : [0]
  const max = Math.max(60, ...pts)
  const step = W / Math.max(59, pts.length - 1)
  const path = pts.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(HEIGHT - (v / max) * (HEIGHT - 6) - 3).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${HEIGHT}`} className="h-14 w-full rounded-lg bg-black/30" preserveAspectRatio="none" role="img" aria-label="FPS history chart">
      {/* guides */}
      <line x1="0" y1={HEIGHT / 3} x2={W} y2={HEIGHT / 3} stroke="#ffffff14" strokeWidth="1" />
      <line x1="0" y1={(HEIGHT / 3) * 2} x2={W} y2={(HEIGHT / 3) * 2} stroke="#ffffff14" strokeWidth="1" />
      <path d={path} fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <text x="6" y="12" fill="#64748b" fontSize="9">60fps</text>
    </svg>
  )
}
