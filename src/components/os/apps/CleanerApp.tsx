// REDSEC 6.0 — DeepClean (CleanerApp): the OS memory & storage cleaner.
//   Live meters : JS heap ring gauge (performance.memory, 2s ticks, estimated
//                 fallback), browser storage quota bar, per-root virtual disk
//                 usage (walked from the OS fs), event-loop lag probe.
//   Clean items : /tmp + /cache purge, notification trim, kernel incident log
//                 wipe, background-window close, clipboard wipe, orphan
//                 localStorage key sweep (settings key protected).
//   Clean All   : staged runner with per-step results, before/after deltas
//                 and a notification center toast.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AppWindow, Bell, Check, CheckCircle2, ClipboardX, Eraser, HardDrive, KeyRound,
  Loader2, MemoryStick, RefreshCw, ShieldCheck, Timer, Trash2, X, XCircle, Zap,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn } from './_shared'
import { useOS, APP_META } from '@/lib/os/store'
import { securityKernel } from '@/lib/os/security'
import { fs, fmtSize, ROOTS } from '@/lib/os/fs'
import type { AppProps, FSNode, WinState } from '@/lib/os/types'

/* ================= types ================= */

interface RamInfo {
  used: number
  total: number
  limit: number
  estimated: boolean
}
interface StorageInfo {
  usage: number
  quota: number
}
interface RootUsage {
  id: string
  name: string
  bytes: number
  files: number
}
interface StepResult {
  id: string
  label: string
  ok: boolean
  freed: number
  detail: string
}
interface CleanOutcome {
  freed: number
  detail: string
}
interface CleanItem {
  id: string
  label: string
  desc: string
  tile: string
  action: () => Promise<CleanOutcome>
}
interface Deltas {
  ram: number
  storage: number
  disk: number
}

/* ================= measurement helpers ================= */

type ChromeMemory = { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number }

/** nominal V8 heap ceiling used only when performance.memory is missing */
const NOMINAL_HEAP = 1_600 * 1024 * 1024

function readPerformanceMemory(): ChromeMemory | null {
  if (typeof performance === 'undefined') return null
  const m = (performance as unknown as { memory?: ChromeMemory }).memory
  return m && m.jsHeapSizeLimit > 0 ? m : null
}

async function readStorageEstimate(): Promise<StorageInfo> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      const est = await navigator.storage.estimate()
      return { usage: est.usage ?? 0, quota: est.quota ?? 0 }
    }
  } catch {
    /* storage API can be denied — guarded */
  }
  return { usage: 0, quota: 0 }
}

/** walk the virtual fs and sum file bytes per top-level root */
function computeRootUsage(): RootUsage[] {
  const all = fs.all()
  const byId = new Map<string, FSNode>()
  for (const n of all) byId.set(n.id, n)
  const cache = new Map<string, string | null>()
  const topRoot = (id: string): string | null => {
    const hit = cache.get(id)
    if (hit !== undefined) return hit
    const n = byId.get(id)
    if (!n) {
      cache.set(id, null)
      return null
    }
    const res: string | null = n.parent === null || (n.meta && n.meta.root) ? n.id : topRoot(n.parent)
    cache.set(id, res)
    return res
  }
  const acc = new Map<string, { bytes: number; files: number }>()
  for (const n of all) {
    if (n.kind !== 'file') continue
    const rid = topRoot(n.id)
    if (!rid) continue
    const cur = acc.get(rid) || { bytes: 0, files: 0 }
    cur.bytes += n.size || 0
    cur.files += 1
    acc.set(rid, cur)
  }
  const rootName = (id: string): string => ROOTS.find((r) => r.id === id)?.name || `/${id}`
  return Array.from(acc.entries())
    .map(([id, v]) => ({ id, name: rootName(id), bytes: v.bytes, files: v.files }))
    .filter((e) => e.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes)
}

function diskTotal(): number {
  return computeRootUsage().reduce((a, e) => a + e.bytes, 0)
}

/** real bytes held under a subtree (files only, trashed included — they sit in IDB too) */
function subtreeBytes(rootId: string): number {
  let total = 0
  const stack = [rootId]
  while (stack.length) {
    const id = stack.pop() as string
    const n = fs.get(id)
    if (!n) continue
    if (n.kind === 'file') total += n.size || 0
    for (const c of fs.children(id, true)) stack.push(c.id)
  }
  return total
}

/** keys that must NEVER be touched by the orphan sweep (store persist name verified) */
const PROTECTED_LS_KEYS = new Set(['redsec5.settings', 'redsec5.kernel.incidents'])
const ORPHAN_KEY_RES = [/^redsec\.(temp|cache|scratch)/, /^qa[.-]/]

const ITEM_IDS = ['temp', 'notifs', 'incidents', 'wins', 'clipboard', 'orphans'] as const

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/* ================= clean actions (module scope — all real, all guarded) ================= */

async function purgeTempAction(): Promise<CleanOutcome> {
  const targetRoots = ['tmp', 'cache'].filter((id) => !!fs.get(id))
  let freed = 0
  let purged = 0
  for (const rid of targetRoots) {
    // measure BEFORE deleting; the root node itself always survives
    const kids = fs.children(rid, true)
    for (const k of kids) {
      freed += subtreeBytes(k.id)
      await fs.purge(k.id)
      purged++
    }
  }
  const label = targetRoots.map((r) => `/${r}`).join(' + ') || 'no temp roots found'
  return { freed, detail: `${purged} node${purged === 1 ? '' : 's'} purged from ${label}` }
}

async function trimNotifsAction(): Promise<CleanOutcome> {
  const before = useOS.getState().notifications.length
  const keep = 5
  if (before > keep) useOS.setState({ notifications: useOS.getState().notifications.slice(0, keep) })
  const trimmed = Math.max(0, before - keep)
  return { freed: 0, detail: trimmed > 0 ? `${trimmed} notification${trimmed === 1 ? '' : 's'} trimmed to last 5` : 'inbox already lean (5 or fewer)' }
}

async function clearIncidentsAction(): Promise<CleanOutcome> {
  const incs = securityKernel.incidentsFor('all', 1_000_000)
  const logBytes = JSON.stringify(incs).length
  securityKernel.clearIncidents()
  return { freed: logBytes, detail: `${incs.length} incident${incs.length === 1 ? '' : 's'} wiped from the kernel log` }
}

async function closeBgWindowsAction(winId: string): Promise<CleanOutcome> {
  const st = useOS.getState()
  const pinned = new Set<string>()
  for (const p of st.taskbarPinned) {
    pinned.add(p)
    pinned.add(p.split(':')[0])
  }
  const victims = st.windows.filter(
    (w: WinState) => w.minimized && w.id !== winId && !pinned.has(w.appId) && !pinned.has(w.appId.split(':')[0])
  )
  for (const w of victims) {
    try {
      useOS.getState().closeWindow(w.id)
    } catch {
      /* one failing close must not stop the sweep */
    }
  }
  return { freed: 0, detail: victims.length > 0 ? `${victims.length} background window${victims.length === 1 ? '' : 's'} closed` : 'no closable background windows' }
}

async function clipboardWipeAction(): Promise<CleanOutcome> {
  let systemWiped = true
  try {
    await navigator.clipboard.writeText('')
  } catch {
    systemWiped = false // clipboard permission denied — guarded, OS history still clears
  }
  const st = useOS.getState()
  const wiped = st.clipboardHistory.filter((c) => !c.pinned)
  const freed = wiped.reduce((a, c) => a + c.text.length, 0)
  useOS.getState().clearClipboard() // pinned entries survive by design
  return {
    freed,
    detail: `${wiped.length} clipboard entr${wiped.length === 1 ? 'y' : 'ies'} cleared${systemWiped ? ' + system clipboard overwritten' : ' (system clipboard locked)'}`,
  }
}

async function orphanKeysAction(): Promise<CleanOutcome> {
  const keys = Object.keys(localStorage).filter(
    (k) => !PROTECTED_LS_KEYS.has(k) && ORPHAN_KEY_RES.some((re) => re.test(k))
  )
  let freed = 0
  for (const k of keys) {
    const v = localStorage.getItem(k) || ''
    freed += k.length + v.length
    localStorage.removeItem(k)
  }
  return { freed, detail: keys.length > 0 ? `${keys.length} orphan key${keys.length === 1 ? '' : 's'} removed (settings key sealed)` : 'no orphan keys found' }
}

/* ================= small UI atoms ================= */

function RingGauge({ pct, color, center, sub }: { pct: number; color: string; center: React.ReactNode; sub: string }) {
  const R = 56
  const C = 2 * Math.PI * R
  const clamped = Math.min(1, Math.max(0, pct))
  return (
    <div className="relative mx-auto h-40 w-40">
      <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90" role="img" aria-label={`Memory pressure ${Math.round(clamped * 100)} percent`}>
        <circle cx="66" cy="66" r={R} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="11" />
        <circle
          cx="66" cy="66" r={R} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - clamped)}
          style={{ transition: 'stroke-dashoffset 0.7s ease, stroke 0.7s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
        {center}
        <div className="text-[10px] uppercase tracking-wider text-slate-500">{sub}</div>
      </div>
    </div>
  )
}

function Chip({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'emerald' | 'cyan' | 'amber' }) {
  const tones: Record<string, string> = {
    slate: 'border-white/10 bg-white/5 text-slate-300',
    emerald: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
    cyan: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300',
    amber: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  }
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tones[tone]}`}>{children}</span>
}

function Card({ title, icon, children, right }: { title: string; icon?: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-white/10 bg-[#161b28] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          {icon}
          {title}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

/* ================= the app ================= */

export default function CleanerApp({ winId }: AppProps) {
  /* ---- live meters state ---- */
  const [ram, setRam] = useState<RamInfo | null>(null)
  const [storage, setStorage] = useState<StorageInfo | null>(null)
  const [roots, setRoots] = useState<RootUsage[]>([])
  const [lag, setLag] = useState<number | null>(null)
  const [hw, setHw] = useState<{ deviceMemory: number | null; cores: number | null } | null>(null)
  const estRef = useRef(0.52)
  const ramRef = useRef<RamInfo | null>(null)

  /* ---- clean state ---- */
  const [checked, setChecked] = useState<Record<string, boolean>>(() => {
    const all: Record<string, boolean> = {}
    for (const id of ITEM_IDS) all[id] = true
    return all
  })
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stepLabel, setStepLabel] = useState('')
  const [stepResults, setStepResults] = useState<StepResult[]>([])
  const [deltas, setDeltas] = useState<Deltas | null>(null)

  /* ---- store subscriptions (real data) ---- */
  const windows = useOS((s) => s.windows)
  const notifications = useOS((s) => s.notifications)

  const minimizedCount = useMemo(() => windows.filter((w) => w.minimized).length, [windows])

  /* ---- tick: RAM + storage + disk, every 2s ---- */
  useEffect(() => {
    let alive = true
    const tick = async () => {
      const mem = readPerformanceMemory()
      let info: RamInfo
      if (mem) {
        info = { used: mem.usedJSHeapSize, total: mem.totalJSHeapSize, limit: mem.jsHeapSizeLimit, estimated: false }
      } else {
        estRef.current = Math.min(0.86, Math.max(0.3, estRef.current + (Math.random() - 0.48) * 0.02))
        info = {
          used: Math.round(NOMINAL_HEAP * estRef.current),
          total: Math.round(NOMINAL_HEAP * (estRef.current + 0.06)),
          limit: NOMINAL_HEAP,
          estimated: true,
        }
      }
      if (!alive) return
      ramRef.current = info
      setRam(info)
      setStorage(await readStorageEstimate())
      setRoots(computeRootUsage())
    }
    const t0 = setTimeout(tick, 0)
    const t = setInterval(tick, 2000)
    return () => {
      alive = false
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [])

  /* ---- event loop lag probe (real setInterval drift) ---- */
  useEffect(() => {
    const TICK = 250
    let expected = performance.now() + TICK
    let ema = 0
    const t = setInterval(() => {
      const now = performance.now()
      const drift = now - expected
      expected = now + TICK
      if (drift > 0) ema = ema === 0 ? drift : ema * 0.75 + drift * 0.25
      setLag(ema)
    }, TICK)
    return () => clearInterval(t)
  }, [])

  /* ---- hardware chips (read once) ---- */
  useEffect(() => {
    const t = setTimeout(() => {
      const nav = navigator as unknown as { deviceMemory?: number; hardwareConcurrency?: number }
      setHw({ deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null, cores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null })
    }, 0)
    return () => clearTimeout(t)
  }, [])

  const snapshotRam = (): RamInfo => {
    const live = readPerformanceMemory()
    if (live) return { used: live.usedJSHeapSize, total: live.totalJSHeapSize, limit: live.jsHeapSizeLimit, estimated: false }
    if (ramRef.current) return ramRef.current
    return { used: Math.round(NOMINAL_HEAP * 0.52), total: Math.round(NOMINAL_HEAP * 0.58), limit: NOMINAL_HEAP, estimated: true }
  }

  const refreshNow = () => {
    const mem = readPerformanceMemory()
    if (mem) {
      const info: RamInfo = { used: mem.usedJSHeapSize, total: mem.totalJSHeapSize, limit: mem.jsHeapSizeLimit, estimated: false }
      ramRef.current = info
      setRam(info)
    }
    void readStorageEstimate().then((s) => setStorage(s))
    setRoots(computeRootUsage())
  }

  /* ---- item registry (plain array — React Compiler auto-memoizes) ---- */
  const ITEMS: CleanItem[] = [
    { id: 'temp', label: 'Purge OS temp', desc: 'Delete every node under /tmp and /cache — sizes measured before deletion.', tile: 'bg-emerald-400/10 text-emerald-300', action: purgeTempAction },
    { id: 'notifs', label: 'Trim notifications', desc: 'Keep only the last 5 notifications in the center.', tile: 'bg-cyan-400/10 text-cyan-300', action: trimNotifsAction },
    { id: 'incidents', label: 'Clear security incident log', desc: 'Wipe the Kernel Guard incident log (redsec5.kernel.incidents).', tile: 'bg-amber-400/10 text-amber-300', action: clearIncidentsAction },
    { id: 'wins', label: 'Close background windows', desc: 'Close minimized windows (taskbar-pinned apps are protected).', tile: 'bg-cyan-400/10 text-cyan-300', action: () => closeBgWindowsAction(winId) },
    { id: 'clipboard', label: 'Clipboard wipe', desc: 'Overwrite the system clipboard and clear unpinned history.', tile: 'bg-emerald-400/10 text-emerald-300', action: clipboardWipeAction },
    { id: 'orphans', label: 'Orphan localStorage keys', desc: 'Remove redsec.temp/cache/scratch and qa.* keys. redsec5.settings is sealed.', tile: 'bg-teal-400/10 text-teal-300', action: orphanKeysAction },
  ]

  const selectedCount = ITEMS.filter((i) => checked[i.id]).length
  const resultById = useMemo(() => {
    const m = new Map<string, StepResult>()
    for (const r of stepResults) m.set(r.id, r)
    return m
  }, [stepResults])

  /* ---- Clean All staged runner ---- */
  const runAll = async () => {
    if (running) return
    const items = ITEMS.filter((i) => checked[i.id])
    if (items.length === 0) return
    setRunning(true)
    setStepResults([])
    setDeltas(null)
    setProgress(0)
    setStepLabel('')
    const ramBefore = snapshotRam()
    const storageBefore = await readStorageEstimate()
    const diskBefore = diskTotal()
    const out: StepResult[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      setStepLabel(`${i + 1}/${items.length} — ${item.label}`)
      try {
        const r = await item.action()
        out.push({ id: item.id, label: item.label, ok: true, freed: r.freed, detail: r.detail })
      } catch (e) {
        out.push({ id: item.id, label: item.label, ok: false, freed: 0, detail: e instanceof Error ? e.message : 'step failed (guarded, skipped)' })
      }
      setStepResults([...out])
      setProgress(Math.round(((i + 1) / items.length) * 100))
      await sleep(320)
    }
    const ramAfter = snapshotRam()
    const storageAfter = await readStorageEstimate()
    const diskAfter = diskTotal()
    setDeltas({ ram: ramAfter.used - ramBefore.used, storage: storageAfter.usage - storageBefore.usage, disk: diskAfter - diskBefore })
    setStepLabel('')
    setRunning(false)
    const totalFreed = out.reduce((a, r) => a + (r.ok ? r.freed : 0), 0)
    const okCount = out.filter((r) => r.ok).length
    useOS.getState().notify({
      title: `DeepClean freed ${fmtSize(totalFreed)}`,
      body: `${okCount}/${out.length} cleaners ran · disk ${fmtSize(Math.abs(diskAfter - diskBefore))} released · heap ${fmtSize(Math.abs(ramAfter.used - ramBefore.used))} ${ramAfter.used <= ramBefore.used ? 'down' : 'up'}`,
      kind: 'success',
    })
    refreshNow()
  }

  /* ---- derived meter values ---- */
  const ramPct = ram ? ram.used / Math.max(1, ram.limit) : 0
  const ramColor = ramPct < 0.6 ? '#34d399' : ramPct < 0.85 ? '#fbbf24' : '#f87171'
  const storagePct = storage && storage.quota > 0 ? storage.usage / storage.quota : 0
  const lagRating = lag === null ? null : lag < 8 ? 'Excellent' : lag < 25 ? 'Good' : lag < 80 ? 'Slow' : 'Laggy'
  const lagTone: 'emerald' | 'amber' | 'slate' = lag === null ? 'slate' : lag < 25 ? 'emerald' : 'amber'
  const totalFreed = stepResults.reduce((a, r) => a + (r.ok ? r.freed : 0), 0)
  const okCount = stepResults.filter((r) => r.ok).length
  const maxRoot = roots.length > 0 ? roots[0].bytes : 1

  const closeOne = (w: WinState) => {
    try {
      useOS.getState().closeWindow(w.id)
    } catch {
      /* guarded */
    }
  }

  return (
    <AppShell>
      {/* thin emerald scrollbar for this app */}
      <style>{`
        .dc-scroll { scrollbar-width: thin; scrollbar-color: rgba(52,211,153,0.35) transparent; }
        .dc-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
        .dc-scroll::-webkit-scrollbar-track { background: transparent; }
        .dc-scroll::-webkit-scrollbar-thumb { background: rgba(52,211,153,0.28); border-radius: 9999px; }
        .dc-scroll::-webkit-scrollbar-thumb:hover { background: rgba(52,211,153,0.5); }
      `}</style>

      <Toolbar>
        <Eraser className="h-4 w-4 text-emerald-400" />
        <span className="text-xs font-semibold text-slate-100">DeepClean</span>
        <Chip tone="emerald">RAM + storage cleaner</Chip>
        <div className="flex-1" />
        <Chip>{windows.length} window{windows.length === 1 ? '' : 's'} open</Chip>
        <Chip tone={minimizedCount > 0 ? 'amber' : 'slate'}>{minimizedCount} minimized</Chip>
        <TBtn title="Re-measure now" onClick={refreshNow}>
          <RefreshCw className="h-3.5 w-3.5" /> Scan
        </TBtn>
      </Toolbar>

      <main className="dc-scroll flex-1 space-y-4 overflow-y-auto p-4">
        {/* ================= live meters ================= */}
        <div className="grid gap-4 lg:grid-cols-[176px,1fr]">
          {/* RAM ring */}
          <Card title="Memory" icon={<MemoryStick className="h-3.5 w-3.5 text-emerald-400" />}>
            <RingGauge
              pct={ramPct}
              color={ramColor}
              sub="js heap pressure"
              center={
                <>
                  <div className="text-2xl font-bold text-slate-100">{ram ? `${Math.round(ramPct * 100)}%` : '—'}</div>
                  <div className="font-mono text-[10px] text-slate-400">{ram ? `${fmtSize(ram.used)} / ${fmtSize(ram.limit)}` : 'measuring'}</div>
                </>
              }
            />
            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              {ram?.estimated ? <Chip tone="amber">estimated</Chip> : <Chip tone="emerald">live</Chip>}
              {hw?.deviceMemory != null ? <Chip>{hw.deviceMemory} GB device</Chip> : null}
              {hw?.cores != null ? <Chip>{hw.cores} cores</Chip> : null}
            </div>
          </Card>

          <div className="flex flex-col gap-4">
            {/* browser storage */}
            <Card title="Browser storage" icon={<HardDrive className="h-3.5 w-3.5 text-cyan-400" />} right={storage && storage.quota > 0 ? <Chip tone="cyan">{storagePct.toFixed(1)}% of quota</Chip> : null}>
              <div className="h-3 w-full overflow-hidden rounded-full bg-white/8">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-700"
                  style={{ width: `${Math.min(100, Math.max(storage ? storagePct * 100 : 0, storage && storage.usage > 0 ? 2 : 0))}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-slate-400">
                <span>{storage ? `${fmtSize(storage.usage)} used` : 'measuring'}</span>
                <span>{storage && storage.quota > 0 ? `${fmtSize(storage.quota)} quota` : 'quota unavailable'}</span>
              </div>
            </Card>

            {/* OS disk — per-root usage walked from the virtual fs */}
            <Card
              title="OS disk — top consumers"
              icon={<HardDrive className="h-3.5 w-3.5 text-emerald-400" />}
              right={<Chip tone="emerald">{fmtSize(roots.reduce((a, e) => a + e.bytes, 0))} total</Chip>}
            >
              <div className="dc-scroll max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {roots.length === 0 ? (
                  <div className="py-2 text-center text-xs text-slate-500">no file data yet</div>
                ) : (
                  roots.map((e) => (
                    <div key={e.id} className="flex items-center gap-2 text-xs">
                      <span className="w-24 flex-none truncate font-medium text-slate-200">{e.name}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/6">
                        <div className="h-full rounded-full bg-gradient-to-r from-emerald-400/80 to-cyan-400/80" style={{ width: `${Math.max(4, (e.bytes / Math.max(1, maxRoot)) * 100)}%` }} />
                      </div>
                      <span className="w-16 flex-none text-right font-mono text-slate-400">{fmtSize(e.bytes)}</span>
                      <span className="w-14 flex-none text-right text-[10px] text-slate-500">{e.files} file{e.files === 1 ? '' : 's'}</span>
                    </div>
                  ))
                )}
              </div>
            </Card>

            {/* responsiveness probe */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#161b28] px-4 py-3">
              <Timer className="h-3.5 w-3.5 text-cyan-400" />
              <span className="text-xs font-medium text-slate-300">UI responsiveness</span>
              <span className="font-mono text-xs text-slate-100">{lag === null ? 'measuring' : `${lag.toFixed(1)} ms lag`}</span>
              {lagRating ? <Chip tone={lagTone}>{lagRating}</Chip> : null}
              <div className="flex-1" />
              <span className="text-[10px] text-slate-500">real event-loop drift probe</span>
            </div>
          </div>
        </div>

        {/* ================= clean items ================= */}
        <Card
          title={`Cleaners — ${selectedCount}/${ITEMS.length} selected`}
          icon={<Zap className="h-3.5 w-3.5 text-emerald-400" />}
          right={
            <div className="flex gap-1.5">
              <TBtn
                onClick={() => {
                  const all: Record<string, boolean> = {}
                  for (const it of ITEMS) all[it.id] = true
                  setChecked(all)
                }}
              >
                All
              </TBtn>
              <TBtn onClick={() => setChecked({})}>None</TBtn>
            </div>
          }
        >
          <div className="dc-scroll max-h-96 space-y-1.5 overflow-y-auto pr-1">
            {ITEMS.map((item) => {
              const on = !!checked[item.id]
              const res = resultById.get(item.id)
              const isRunningStep = stepLabel.endsWith(`— ${item.label}`)
              return (
                <button
                  key={item.id}
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => setChecked((p) => ({ ...p, [item.id]: !p[item.id] }))}
                  className={`flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors ${
                    on ? 'border-emerald-400/25 bg-emerald-400/5 hover:bg-emerald-400/10' : 'border-white/8 bg-white/3 hover:bg-white/6'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-md border transition-all ${
                      on ? 'border-emerald-400 bg-emerald-400 text-[#0b1220]' : 'border-white/25 bg-white/5 text-transparent'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                  <span className={`mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-lg ${item.tile}`}>
                    {item.id === 'temp' ? <Trash2 className="h-4 w-4" /> : null}
                    {item.id === 'notifs' ? <Bell className="h-4 w-4" /> : null}
                    {item.id === 'incidents' ? <ShieldCheck className="h-4 w-4" /> : null}
                    {item.id === 'wins' ? <AppWindow className="h-4 w-4" /> : null}
                    {item.id === 'clipboard' ? <ClipboardX className="h-4 w-4" /> : null}
                    {item.id === 'orphans' ? <KeyRound className="h-4 w-4" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-slate-100">{item.label}</span>
                    <span className="block text-[11px] leading-relaxed text-slate-500">{item.desc}</span>
                  </span>
                  <span className="mt-0.5 flex w-40 flex-none flex-col items-end gap-0.5">
                    {isRunningStep ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                        <span className="text-[10px] text-cyan-300">running</span>
                      </>
                    ) : res ? (
                      <>
                        <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${res.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                          {res.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                          {res.ok ? (res.freed > 0 ? `${fmtSize(res.freed)} freed` : 'done') : 'failed'}
                        </span>
                        <span className="text-right text-[10px] leading-tight text-slate-500">{res.detail}</span>
                      </>
                    ) : null}
                  </span>
                </button>
              )
            })}
          </div>
        </Card>

        {/* ================= background apps hint ================= */}
        <Card title="Background apps" icon={<AppWindow className="h-3.5 w-3.5 text-cyan-400" />} right={<Chip>close individually</Chip>}>
          {windows.length === 0 ? (
            <div className="py-1 text-xs text-slate-500">No apps running. Open apps appear here so you can close heavy ones manually.</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {windows.map((w) => {
                const base = w.appId.split(':')[0]
                const name = APP_META[base]?.name || base
                return (
                  <span
                    key={w.id}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${
                      w.minimized ? 'border-white/10 bg-white/5 text-slate-400' : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${w.minimized ? 'bg-slate-500' : 'bg-emerald-400'}`} />
                    {name}
                    <button
                      type="button"
                      aria-label={`Close ${name}`}
                      title={`Close ${name}`}
                      onClick={() => closeOne(w)}
                      className="ml-0.5 rounded-full p-0.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-rose-300"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )
              })}
            </div>
          )}
        </Card>

        {/* ================= clean all runner ================= */}
        <section className="rounded-xl border border-white/10 bg-[#161b28] p-4">
          {running || stepLabel ? (
            <div className="mb-3">
              <div className="mb-1.5 flex items-center gap-2 text-xs text-slate-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                <span className="font-medium">{stepLabel || 'Working'}</span>
                <div className="flex-1" />
                <span className="font-mono text-slate-400">{progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/8">
                <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-300" style={{ width: `${progress}%` }} />
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={runAll}
              disabled={running || selectedCount === 0}
              className="flex h-11 flex-none items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-6 text-sm font-semibold text-[#06120d] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eraser className="h-4 w-4" />}
              {running ? 'Cleaning' : 'Clean All'}
            </button>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Runs every selected cleaner sequentially. Each step is guarded — one failure never aborts the rest. Sizes are measured before anything is deleted.
            </p>
          </div>

          {/* summary card */}
          {stepResults.length > 0 && !running ? (
            <div className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-400/5 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                <span className="text-lg font-bold text-emerald-300">Freed {fmtSize(totalFreed)}</span>
                <span className="text-sm text-slate-400">· {okCount} item{okCount === 1 ? '' : 's'} cleaned</span>
                {okCount < stepResults.length ? <Chip tone="amber">{stepResults.length - okCount} step(s) failed</Chip> : null}
              </div>
              {deltas ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Chip tone={deltas.ram <= 0 ? 'emerald' : 'amber'}>
                    JS heap {deltas.ram <= 0 ? '-' : '+'}
                    {fmtSize(Math.abs(deltas.ram))}
                  </Chip>
                  <Chip tone={deltas.storage <= 0 ? 'emerald' : 'amber'}>
                    browser storage {deltas.storage <= 0 ? '-' : '+'}
                    {fmtSize(Math.abs(deltas.storage))}
                  </Chip>
                  <Chip tone={deltas.disk <= 0 ? 'emerald' : 'amber'}>
                    OS disk {deltas.disk <= 0 ? '-' : '+'}
                    {fmtSize(Math.abs(deltas.disk))}
                  </Chip>
                </div>
              ) : null}
              <div className="dc-scroll mt-3 max-h-40 space-y-1 overflow-y-auto pr-1">
                {stepResults.map((r) => (
                  <div key={r.id} className="flex items-start gap-2 text-[11px]">
                    {r.ok ? <CheckCircle2 className="mt-0.5 h-3 w-3 flex-none text-emerald-400" /> : <XCircle className="mt-0.5 h-3 w-3 flex-none text-rose-400" />}
                    <span className="font-medium text-slate-200">{r.label}</span>
                    <span className="text-slate-500">{r.detail}</span>
                    {r.ok && r.freed > 0 ? <span className="ml-auto flex-none font-mono text-emerald-300">{fmtSize(r.freed)}</span> : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* notification trim preview (real, live) */}
          <div className="mt-3 flex items-center gap-2 text-[10px] text-slate-600">
            <Bell className="h-3 w-3" /> {notifications.length} notifications in the center right now
          </div>
        </section>
      </main>
    </AppShell>
  )
}
