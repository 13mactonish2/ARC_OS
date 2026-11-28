// REDSEC v5.0 — Performance (live hardware monitor with recharts)
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AreaChart, Area, ResponsiveContainer, YAxis, Tooltip } from 'recharts'
import { useOS } from '@/lib/os/store'
import { fs, fmtSize } from '@/lib/os/fs'
import type { FSNode } from '@/lib/os/types'
import { AppShell } from './_shared'
import { Cpu, Gauge, HardDrive, MemoryStick, Network, Upload, Video, Zap, Layers, Activity } from 'lucide-react'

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

/* ---------------- main ---------------- */

export default function PerformanceApp(_props: { winId: string; args?: Record<string, unknown> }) {
  const windows = useOS((s) => s.windows)
  const gpu = useOS((s) => s.drivers.gpu)
  const sessionStart = useOS((s) => s.sessionStart)

  const [data, setData] = useState<Pt[]>(() => {
    const arr: Pt[] = []
    let p: Pt | undefined
    for (let i = 0; i < WINDOW; i++) {
      p = mkPoint(p, i - WINDOW)
      arr.push(p)
    }
    return arr
  })
  const [upSec, setUpSec] = useState(0)
  const [npu, setNpu] = useState(14)
  const [quota, setQuota] = useState<number | null>(null)
  const [fsUsed, setFsUsed] = useState(0)
  const [animUrl, setAnimUrl] = useState('')
  const [animName, setAnimName] = useState('')
  const [busy, setBusy] = useState(false)
  const tickRef = useRef(0)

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

  /* 1s live tick */
  useEffect(() => {
    const iv = setInterval(() => {
      tickRef.current++
      setData((prev) => {
        const next = mkPoint(prev[prev.length - 1], tickRef.current)
        return [...prev.slice(-(WINDOW - 1)), next]
      })
      setUpSec(Math.floor((Date.now() - useOS.getState().sessionStart) / 1000))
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

  const cur = data[data.length - 1]
  const gpuUsage = gpu ? Math.min(98, 18 + (cur?.cpu ?? 20) * 1.4 + Math.max(0, (cur?.net ?? 5) - 30)) : 0
  const storagePct = quota ? Math.min(100, ((quota * 0.002 + fsUsed) / quota) * 100) : Math.min(100, fsUsed / (512 * 1024 * 1024) * 100 + 4)
  const up = useMemo(() => {
    const h = Math.floor(upSec / 3600)
    const m = Math.floor((upSec % 3600) / 60)
    const s = upSec % 60
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
  }, [upSec])
  const procs = windows.length + 47

  return (
    <AppShell>
      {/* header */}
      <div className="flex flex-none flex-wrap items-center gap-3 border-b border-white/10 bg-[#161b28] px-4 py-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/15">
          <Gauge className="h-5 w-5 text-rose-400" />
        </div>
        <div>
          <div className="text-sm font-semibold text-slate-100">Performance Monitor</div>
          <div className="text-[10px] text-slate-500">Live hardware telemetry · 1s sampling</div>
        </div>
        <div className="ml-auto flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-[11px] text-sky-300">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-400" />
          </span>
          LIVE
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto os-scroll p-4">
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
              <div className="mt-1.5 text-[10px] text-slate-500">{gpu ? 'RedSec Graphics driver — functioning' : 'GPU driver disabled — usage pinned to 0'}</div>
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
                <div className="mt-1.5 font-mono text-sm font-semibold text-slate-100">{up}</div>
                <div className="text-[10px] text-slate-500">This session</div>
              </div>
              <div className="col-span-2 rounded-xl border border-white/10 bg-[#161b28] p-4">
                <div className="flex items-center gap-2 text-xs text-slate-400"><Network className="h-3.5 w-3.5" /> Network summary</div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  {[
                    ['Down', `${(cur?.net ?? 0).toFixed(1)} %`],
                    ['Peaks/h', '37'],
                    ['Driver', gpu ? 'OK' : '—'],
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
                    <span className="font-mono text-sky-400">{(v as number) + ((cur?.cpu ?? 20) > 35 ? 1.8 : 0)}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  )
}
