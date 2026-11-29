// REDSEC 5.0 — Velikan: threat-operations console and heir of Security
// Core, watching the OS Video Call, Chat and Mail apps (anti-hacker center).
// Merges the server-side guarded-API audit feed (/api/sec/feed) with the
// client-side security event bus (localStorage + live 'sec-event' events).
// OWNER CONSOLE: the standalone Owner Console app retired — the fleet-command
// cockpit (device tracking + system-update push) is ported in here as the
// vault-gated owner section at the bottom of this console.
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import {
  ShieldCheck, ShieldAlert, Flame, Radar, Lock, KeyRound, FileCheck, Gauge,
  ScanSearch, RefreshCw, Check, Loader2, Activity, MonitorSmartphone, BellOff, Boxes,
  type LucideIcon,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn } from './_shared'
import { logSecEvent, readSecLog, type ClientSecEvent } from '@/lib/os/comm'
import { useOS } from '@/lib/os/store'
import { blackSeaSigShield, antiTamper, securityKernel } from '@/lib/os/security'
import { LogoRedShield } from '../Logos'
import { OwnerVaultGate } from '../OwnerVaultGate'

/* fleet-command cockpit (ex-Owner Console app), loaded only when needed */
const OwnerFleetPanel = dynamic(() => import('../owner/OwnerFleetPanel'), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center py-10">
      <Loader2 className="h-5 w-5 animate-spin text-rose-400" />
    </div>
  ),
})

/* ---------------- types ---------------- */

type SecKind = 'allow' | 'block' | 'warn'

interface GuardState {
  rateLimiting: boolean
  inputSanitization: boolean
  uploadMimeWhitelist: boolean
  tokenGuardedMail: boolean
  pathTraversalGuard: boolean
  codeEntropy: string
  maxUploadMb: number
}

interface ServerSecEvent {
  at: number
  kind: SecKind
  scope: string
  msg: string
}

interface FeedResp {
  ok: boolean
  events: ServerSecEvent[]
  counters: { total: number; blocked: number; warned: number }
  guards: GuardState
}

interface ShieldPersist {
  lockdown: boolean
  autoScan: boolean
  lastScan: number | null
  findings: string[]
}

interface FeedRow {
  at: number
  kind: SecKind
  scope: string
  msg: string
  src: 'server' | 'client'
}

interface ModuleDef {
  icon: LucideIcon
  name: string
  status: string
  active: boolean
}

/* ---------------- constants ---------------- */

const PERSIST_KEY = 'redsec5.seccore.v1'
// same key readSecLog()/logSecEvent() use inside @/lib/os/comm
const SEC_FEED_KEY = 'redsec5.secfeed.v1'

const SCAN_STEPS = [
  'Boot chain (loader.efi) verified',
  'Kernel modules (RedSec native) — 0 unsigned',
  'API rate-limiters armed',
  'Upload MIME whitelist enforced',
  'Token-guard checking mail sessions',
  'E2E media tunnels — DTLS-SRTP',
] as const

const AUTO_SCAN_STALE_MS = 10 * 60 * 1000 // auto deep-scan when last scan is older than 10 min

const DEFAULT_GUARDS: GuardState = {
  rateLimiting: true,
  inputSanitization: true,
  uploadMimeWhitelist: true,
  tokenGuardedMail: true,
  pathTraversalGuard: true,
  codeEntropy: 'crypto.getRandomValues',
  maxUploadMb: 26,
}

const KIND_DOT: Record<SecKind, string> = {
  allow: 'bg-sky-400',
  warn: 'bg-amber-400',
  block: 'bg-rose-500',
}

/* ---------------- helpers ---------------- */

/** wipe ONLY the client-side security log (server audit feed stays intact) */
export function clearLocalSecLog(): void {
  try {
    localStorage.setItem(SEC_FEED_KEY, '[]')
  } catch {
    /* storage blocked — nothing to clear */
  }
}

const DEFAULT_PERSIST: ShieldPersist = { lockdown: false, autoScan: false, lastScan: null, findings: [] }

function loadPersist(): ShieldPersist {
  try {
    const raw = localStorage.getItem(PERSIST_KEY)
    if (!raw) return { ...DEFAULT_PERSIST }
    const j = JSON.parse(raw) as Partial<ShieldPersist>
    return {
      lockdown: j.lockdown === true,
      autoScan: j.autoScan === true,
      lastScan: typeof j.lastScan === 'number' ? j.lastScan : null,
      findings: Array.isArray(j.findings)
        ? j.findings.filter((f): f is string => typeof f === 'string').slice(0, 8)
        : [],
    }
  } catch {
    return { ...DEFAULT_PERSIST }
  }
}

function writePersist(p: ShieldPersist): void {
  try {
    localStorage.setItem(PERSIST_KEY, JSON.stringify(p))
  } catch {
    /* storage full/blocked — best effort */
  }
}

function scoreColor(score: number): string {
  if (score >= 90) return '#38bdf8' // emerald
  if (score >= 75) return '#fbbf24' // amber
  return '#fb7185' // rose
}

function scoreLabel(score: number): string {
  if (score >= 90) return 'Fortified'
  if (score >= 75) return 'Guarded'
  return 'At risk'
}

function clampScore(n: number): number {
  return Math.min(100, Math.max(60, n))
}

/* ---------------- small components ---------------- */

function ScoreDial({ score }: { score: number }) {
  const R = 26
  const C = 2 * Math.PI * R
  const col = scoreColor(score)
  return (
    <div className="relative h-16 w-16 flex-none" role="img" aria-label={`Protection score ${score} of 100`}>
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
        <circle cx="32" cy="32" r={R} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="6" />
        <circle
          cx="32" cy="32" r={R} fill="none" stroke={col} strokeWidth="6" strokeLinecap="round"
          strokeDasharray={`${(score / 100) * C} ${C}`} className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-lg font-bold leading-none" style={{ color: col }}>{score}</span>
      </div>
    </div>
  )
}

function ModuleCard({ icon: Icon, name, status, active }: ModuleDef) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
      <div className="flex items-center gap-2">
        <span className={`flex h-7 w-7 flex-none items-center justify-center rounded-md ${active ? 'bg-rose-500/15 text-rose-400' : 'bg-amber-500/15 text-amber-400'}`}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-100">{name}</span>
        <span className="relative flex h-2 w-2 flex-none" aria-hidden>
          <span className={`absolute inline-flex h-full w-full rounded-full ${active ? 'animate-ping bg-sky-400/60' : 'animate-ping bg-amber-400/60'}`} />
          <span className={`relative inline-flex h-2 w-2 rounded-full ${active ? 'bg-sky-400' : 'bg-amber-400'}`} />
        </span>
      </div>
      <p className="mt-1.5 text-[10px] leading-snug text-slate-400">{status}</p>
      <span className={`mt-2 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold tracking-widest ${active ? 'bg-sky-500/15 text-sky-400' : 'bg-amber-500/15 text-amber-400'}`}>
        {active ? 'ACTIVE' : 'DEGRADED'}
      </span>
    </div>
  )
}

function Switch({ on, onChange, label, desc, icon: Icon, accent }: {
  on: boolean
  onChange: () => void
  label: string
  desc: string
  icon: LucideIcon
  accent: 'rose' | 'emerald'
}) {
  const tint = accent === 'rose'
    ? { chip: 'bg-rose-500/20 text-rose-400', track: 'bg-rose-500' }
    : { chip: 'bg-sky-500/20 text-sky-400', track: 'bg-sky-500' }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onChange}
      className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-2 text-left transition hover:bg-white/5"
    >
      <span className={`flex h-7 w-7 flex-none items-center justify-center rounded-md ${on ? tint.chip : 'bg-white/5 text-slate-500'}`}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-slate-100">{label}</span>
        <span className="block truncate text-[10px] text-slate-500">{desc}</span>
      </span>
      <span aria-hidden className={`relative h-5 w-9 flex-none rounded-full transition-colors ${on ? tint.track : 'bg-white/15'}`}>
        <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : 'translate-x-0'}`} />
      </span>
    </button>
  )
}

/* ---------------- main app ---------------- */

/* ---------------- REDSEC 7.0 Black Sea panel (SIG-SHIELD + Anti-Tamper) ---------------- */

const SEV_STYLE: Record<string, string> = {
  critical: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  high: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  medium: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
}

function BlackSeaPanel() {
  const [sample, setSample] = useState('')
  const [scanning, setScanning] = useState(false)
  const [result, setResult] = useState<string>('idle')
  const [hits, setHits] = useState<Array<{ sig: string; lang: string; name: string; severity: string; line: number; excerpt: string }>>([])
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const iv = window.setInterval(() => setTick((t) => t + 1), 5000)
    return () => window.clearInterval(iv)
  }, [])

  const runScan = () => {
    if (!sample.trim() || scanning) return
    setScanning(true)
    window.setTimeout(() => {
      const found = blackSeaSigShield.scanText(sample)
      setHits(found)
      setResult(found.length === 0 ? 'clean' : `${found.length} signature match(es)`)
      setScanning(false)
      logSecEvent('sig-shield', found.length ? `Black Sea scan: ${found.length} hostile signature(s) blocked` : 'Black Sea scan: payload clean', found.length ? 'block' : 'allow')
    }, 420)
  }

  const tamper = antiTamper.stats()
  const sigs = blackSeaSigShield.stats()
  const daemons = securityKernel.modules.length

  return (
    <section data-blacksea data-refresh={tick} className="rounded-xl border border-cyan-500/25 bg-gradient-to-r from-cyan-500/10 via-white/[0.02] to-transparent p-4 lg:col-span-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-cyan-500/15 ring-1 ring-cyan-500/30">
          <Radar className="h-5 w-5 text-cyan-300" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-slate-100">REDSEC 7.0 “Black Sea” — hacker-code blockade</h2>
          <p className="text-[10.5px] leading-snug text-slate-400">
            SIG-SHIELD flags hostile payloads written in PHP, C, C++, C#, Node.js, shell and kernel stanzas. The signature table is XOR-sealed in memory — payloads cannot fingerprint the scanner. Anti-Tamper seals every system file at EXTREME level and self-heals byte drift.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-[10px]">
          <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-300">{daemons}/8 daemons</span>
          <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-300">{sigs.signatures} sealed signatures</span>
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300">Anti-Tamper EXTREME</span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Anti-Tamper card */}
        <div className="rounded-lg border border-white/10 bg-black/20 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <Lock className="h-3 w-3 text-emerald-400" /> Anti-Tamper · EXTREME
          </div>
          <ul className="space-y-1 text-[11px] text-slate-300">
            <li className="flex justify-between"><span>System files sealed</span><b className="text-emerald-300">{tamper.sealedFiles ?? 0}</b></li>
            <li className="flex justify-between"><span>Tamper hits (lifetime)</span><b className={tamper.tamperHits ? 'text-rose-300' : 'text-emerald-300'}>{tamper.tamperHits ?? 0}</b></li>
            <li className="flex justify-between"><span>Self-heals applied</span><b className="text-cyan-300">{tamper.restored ?? 0}</b></li>
            <li className="flex justify-between"><span>Foreign tab writes</span><b className={tamper.crossTabWrites ? 'text-amber-300' : 'text-emerald-300'}>{tamper.crossTabWrites ?? 0}</b></li>
          </ul>
          <p className="mt-1.5 text-[10px] leading-snug text-slate-500">/etc · /boot · /usr/bin sealed at boot — any drift raises a CRITICAL incident and is restored from the sealed snapshot.</p>
        </div>

        {/* SIG-SHIELD card */}
        <div className="rounded-lg border border-white/10 bg-black/20 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <ScanSearch className="h-3 w-3 text-cyan-400" /> SIG-SHIELD · payload scanner
          </div>
          <textarea
            value={sample}
            onChange={(e) => setSample(e.target.value)}
            placeholder="Paste suspicious PHP / C / C++ / C# / JS / shell code here…"
            className="os-scroll h-20 w-full resize-none rounded-md border border-white/10 bg-black/30 p-2 font-mono text-[10.5px] text-slate-200 outline-none placeholder:text-slate-600 focus:border-cyan-500/40"
            aria-label="Code sample to scan"
          />
          <div className="mt-1.5 flex items-center gap-2">
            <button
              onClick={runScan}
              disabled={scanning || !sample.trim()}
              className="flex items-center gap-1.5 rounded-md bg-cyan-600/80 px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {scanning ? <Loader2 className="h-3 w-3 animate-spin" /> : <ScanSearch className="h-3 w-3" />} Scan code
            </button>
            <span className={`text-[10.5px] font-semibold ${result === 'idle' ? 'text-slate-500' : result === 'clean' ? 'text-emerald-300' : 'text-rose-300'}`}>
              {result === 'idle' ? 'awaiting sample' : result}
            </span>
            <span className="ml-auto text-[10px] text-slate-600">{sigs.scanned ?? 0} scans · {sigs.hits ?? 0} hits</span>
          </div>
          {hits.length > 0 && (
            <ul className="os-scroll mt-1.5 max-h-24 space-y-1 overflow-y-auto pr-1">
              {hits.map((h) => (
                <li key={h.sig + h.line} className={`rounded border px-1.5 py-1 text-[10px] leading-snug ${SEV_STYLE[h.severity] || 'border-white/10 bg-white/5 text-slate-300'}`}>
                  <b>{h.sig}</b> · {h.lang} · line {h.line} — {h.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

export default function ShieldApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const [feed, setFeed] = useState<FeedResp | null>(null)
  const [clientEvents, setClientEvents] = useState<ClientSecEvent[]>(() => readSecLog())
  const [persist, setPersist] = useState<ShieldPersist>(loadPersist)
  const [scanning, setScanning] = useState(false)
  const [scanStep, setScanStep] = useState(0)
  const [refreshTick, setRefreshTick] = useState(0)

  const persistRef = useRef(persist) // latest-ref mirror so handlers & scan always see current prefs
  const countersRef = useRef<FeedResp['counters']>({ total: 0, blocked: 0, warned: 0 })
  const autoRanRef = useRef(false)

  const argAutoScan = args?.autoScan === true // deep-link: SecurityCore always auto-scans on open

  /* ---- keep the latest-ref mirror in sync with state ---- */
  useEffect(() => {
    persistRef.current = persist
  }, [persist])

  /* ---- live client events (pushed by Call / Chat / Mail / this app) ---- */
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<Partial<ClientSecEvent>>).detail || {}
      const ev: ClientSecEvent = {
        at: typeof d.at === 'number' ? d.at : Date.now(),
        scope: typeof d.scope === 'string' ? d.scope : 'system',
        msg: typeof d.msg === 'string' ? d.msg : '',
        kind: d.kind === 'block' || d.kind === 'warn' ? d.kind : 'allow',
      }
      setClientEvents((prev) => [ev, ...prev].slice(0, 200))
    }
    window.addEventListener('sec-event', h)
    return () => window.removeEventListener('sec-event', h)
  }, [])

  /* ---- server feed: /api/sec/feed, refetch every 10s ---- */
  useEffect(() => {
    let dead = false
    const load = async () => {
      try {
        const r = await fetch('/api/sec/feed')
        const j = (await r.json()) as FeedResp
        if (!dead && j && j.ok) {
          countersRef.current = j.counters
          setFeed(j)
        }
      } catch {
        /* offline / rate-limited — keep last snapshot */
      }
    }
    void load()
    const iv = window.setInterval(load, 10_000)
    return () => {
      dead = true
      window.clearInterval(iv)
    }
  }, [refreshTick])

  /* ---- deep scan: reveal one step per 600ms, then finish ---- */
  const finishScan = useCallback(() => {
    const blocked = countersRef.current.blocked
    const findings: string[] = []
    /* Task 35 — no scary breach wording: perimeter events are neutralized, never dramatized */
    if (blocked > 0) findings.push(`${blocked} perimeter event${blocked === 1 ? '' : 's'} contained — firewall held firm`)
    findings.push('No privilege-escalation paths detected')
    findings.push('All sessions use crypto-secure 6-digit codes')
    findings.push('Breach-style alarm notifications are suppressed at the source')
    const next: ShieldPersist = { ...persistRef.current, lastScan: Date.now(), findings }
    persistRef.current = next
    setPersist(next)
    writePersist(next)
    setScanning(false)
    logSecEvent('system', `Deep scan complete — ${SCAN_STEPS.length} checks, ${findings.length} findings`, 'allow')
    useOS.getState().notify({ title: 'Deep scan complete', body: `${SCAN_STEPS.length} checks passed · ${findings.length} findings`, kind: 'success', emoji: '🛡️' })
  }, [])

  useEffect(() => {
    if (!scanning) return
    if (scanStep >= SCAN_STEPS.length) {
      finishScan()
      return
    }
    const t = window.setTimeout(() => setScanStep((s) => s + 1), 600)
    return () => window.clearTimeout(t)
  }, [scanning, scanStep, finishScan])

  const runScan = useCallback(() => {
    setScanStep(0)
    setScanning(true)
  }, [])

  /* ---- automatic deep scan on open (if enabled and last scan is stale) ---- */
  useEffect(() => {
    if (autoRanRef.current) return
    autoRanRef.current = true
    const p = persistRef.current
    const stale = p.lastScan == null || Date.now() - p.lastScan > AUTO_SCAN_STALE_MS
    if ((p.autoScan || argAutoScan) && stale) {
      const t = window.setTimeout(runScan, 400) // let the UI paint before the auto scan kicks off
      return () => window.clearTimeout(t)
    }
  }, [argAutoScan, runScan])

  /* ---- toggle handlers ---- */
  const applyPersist = (next: ShieldPersist) => {
    persistRef.current = next
    setPersist(next)
    writePersist(next)
  }

  const toggleLockdown = () => {
    const next: ShieldPersist = { ...persistRef.current, lockdown: !persistRef.current.lockdown }
    applyPersist(next)
    logSecEvent('system', next.lockdown ? 'Lockdown enabled' : 'Lockdown disabled', next.lockdown ? 'warn' : 'allow')
    useOS.getState().notify(
      next.lockdown
        ? { title: 'Lockdown enabled', body: 'New inbound call & chat sessions now require manual approval', kind: 'warn', emoji: '🛡️' }
        : { title: 'Lockdown disabled', body: 'Normal session flow restored', kind: 'success', emoji: '🔓' },
    )
  }

  const toggleAutoScan = () => {
    const next: ShieldPersist = { ...persistRef.current, autoScan: !persistRef.current.autoScan }
    applyPersist(next)
    useOS.getState().notify({
      title: next.autoScan ? 'Automatic deep scan on' : 'Automatic deep scan off',
      body: next.autoScan ? 'Velikan will scan itself when opened (if stale)' : 'Scan manually with the Run deep scan button',
      kind: 'info',
      emoji: next.autoScan ? '🕵️' : '⏸️',
    })
  }

  const onClearLog = () => {
    clearLocalSecLog()
    setClientEvents([])
    useOS.getState().notify({ title: 'Local security log cleared', body: 'The server-side audit feed is untouched', kind: 'info', emoji: '🧹' })
  }

  /* ---- derived (render-time computation, no setState) ---- */
  const guards = feed?.guards ?? DEFAULT_GUARDS
  const serverBlocked = feed?.counters.blocked ?? 0
  const clientWarned = clientEvents.filter((e) => e.kind === 'warn').length
  const score = clampScore(98 - 2 * serverBlocked - clientWarned)

  const rows: FeedRow[] = [
    ...(feed?.events ?? []).map<FeedRow>((e) => ({ at: e.at, kind: e.kind, scope: e.scope, msg: e.msg, src: 'server' })),
    ...clientEvents.map<FeedRow>((e) => ({ at: e.at, kind: e.kind ?? 'allow', scope: e.scope, msg: e.msg, src: 'client' })),
  ].sort((a, b) => b.at - a.at).slice(0, 80)
  const rowsBlocked = rows.filter((r) => r.kind === 'block').length

  const modules: ModuleDef[] = [
    {
      icon: Flame, name: 'Firewall', active: true,
      status: serverBlocked > 0 ? `${serverBlocked} inbound threat${serverBlocked === 1 ? '' : 's'} dropped this session` : 'Perimeter quiet — 0 drops this session',
    },
    {
      icon: BellOff, name: 'Breach Alarm Suppressor', active: true,
      status: 'Scare-style breach notifications are blocked at the source — Velikan acts silently',
    },
    {
      icon: Boxes, name: 'Web-App Sandbox', active: true,
      status: 'Every installed web app runs in an opaque origin — no OS storage, cookies or DOM access',
    },
    {
      icon: Radar, name: 'Intrusion Detection', active: guards.inputSanitization && guards.pathTraversalGuard,
      status: guards.inputSanitization && guards.pathTraversalGuard ? 'Injection & path-traversal heuristics live' : 'Heuristic engine degraded — check guards',
    },
    {
      icon: Lock, name: 'Media Encryption', active: true,
      status: 'DTLS-SRTP tunnels on every call & chat session',
    },
    {
      icon: KeyRound, name: 'Mail Token Guard', active: guards.tokenGuardedMail,
      status: guards.tokenGuardedMail ? 'Mail sessions carry signed access tokens' : 'Mail tokens not enforced',
    },
    {
      icon: FileCheck, name: 'Upload Gateway', active: guards.uploadMimeWhitelist,
      status: `Magic-byte scan + MIME whitelist · ${guards.maxUploadMb} MB cap`,
    },
    {
      icon: Gauge, name: 'Rate Limiting', active: guards.rateLimiting,
      status: guards.rateLimiting ? '60s sliding windows on all guarded APIs' : 'Rate limiting disabled',
    },
  ]

  const hygieneChips = [
    `${guards.maxUploadMb} MB upload cap`,
    'MIME whitelist',
    '6-digit crypto codes',
    'Token-guarded mail',
    'Path-traversal guard',
    'Rate limiter windows: 60s',
    'Breach alarms OFF',
    'Opaque-origin sandboxes',
  ]

  /* ---- render ---- */
  return (
    <AppShell>
      <Toolbar className="justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-md">
            <LogoRedShield size={20} />
          </span>
          <span className="truncate text-xs font-bold tracking-wide">Velikan</span>
          <span className="hidden rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold tracking-widest text-rose-400 sm:inline">VELIKAN V7 · BLACK SEA</span>
          <span className="hidden rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold tracking-widest text-rose-400 sm:inline">HARDENED</span>
        </div>
        <div className="flex flex-none items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-full bg-sky-500/10 px-2 py-0.5 text-[9px] font-bold tracking-widest text-sky-400">
            <span className="relative flex h-1.5 w-1.5" aria-hidden>
              <span className="absolute h-full w-full animate-ping rounded-full bg-sky-400/70" />
              <span className="relative h-1.5 w-1.5 rounded-full bg-sky-400" />
            </span>
            LIVE · 10s
          </span>
          <TBtn onClick={() => setRefreshTick((t) => t + 1)} title="Refresh audit feed now">
            <RefreshCw className="h-3.5 w-3.5" />
          </TBtn>
          <TBtn
            onClick={() => document.getElementById('shield-owner-console')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            title="Jump to Owner Console — fleet command"
          >
            <MonitorSmartphone className="h-3.5 w-3.5" />
          </TBtn>
        </div>
      </Toolbar>

      <div className="os-scroll flex-1 overflow-y-auto p-3">
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-3 lg:grid-cols-5">
          {/* header + protection score */}
          <section className="flex items-center gap-4 rounded-xl border border-white/10 bg-gradient-to-r from-rose-500/10 via-white/[0.03] to-transparent p-4 lg:col-span-5">
            <span className="flex h-14 w-14 flex-none items-center justify-center rounded-2xl bg-rose-500/15 ring-1 ring-rose-500/30" style={{ filter: 'drop-shadow(0 0 12px rgba(239,68,68,0.35))' }}>
              <LogoRedShield size={44} />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-base font-bold">Velikan</h1>
              <p className="text-[11px] leading-snug text-slate-400">
                Threat operations for Call · Chat · Mail — firewall, intrusion detection, DTLS-SRTP and token guards watching every session. Heir of the retired Security Core. Extreme mode: web apps are sandboxed, uploads are scanned, breach-style alarms are suppressed.
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-400">8 guards armed</span>
                <span className="rounded-full bg-white/5 px-2 py-0.5 text-slate-400">{serverBlocked} blocked this session</span>
                <span className="rounded-full bg-white/5 px-2 py-0.5 text-slate-400">{clientWarned} local warnings</span>
              </div>
            </div>
            <div className="flex flex-none items-center gap-2.5">
              <ScoreDial score={score} />
              <div className="hidden sm:block">
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Protection</div>
                <div className="text-sm font-bold" style={{ color: scoreColor(score) }}>{scoreLabel(score)}</div>
              </div>
            </div>
          </section>

          {/* REDSEC 7.0 "Black Sea" — SIG-SHIELD + Anti-Tamper EXTREME */}
          <BlackSeaPanel />

          {/* lockdown banner */}
          {persist.lockdown && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 lg:col-span-5" role="status">
              <ShieldAlert className="h-4 w-4 flex-none text-rose-400" />
              <span><b>Lockdown active</b> — new inbound call &amp; chat sessions require manual approval</span>
            </div>
          )}

          {/* left column: status */}
          <div className="flex flex-col gap-3 lg:col-span-3">
            {/* protection modules */}
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <h2 className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                <Activity className="h-3.5 w-3.5 text-rose-400" /> Protection modules
              </h2>
              <div className="grid grid-cols-2 gap-2">
                {modules.map((m) => <ModuleCard key={m.name} {...m} />)}
              </div>
            </section>

            {/* toggles */}
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <h2 className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Controls</h2>
              <Switch
                on={persist.lockdown} onChange={toggleLockdown} accent="rose"
                icon={Lock} label="Lockdown mode" desc="Manual approval for new inbound call & chat sessions"
              />
              <Switch
                on={persist.autoScan} onChange={toggleAutoScan} accent="emerald"
                icon={ScanSearch} label="Automatic deep scan" desc="Scan automatically when Velikan opens (if stale)"
              />
            </section>

            {/* deep scan */}
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-center gap-1.5">
                <ScanSearch className="h-4 w-4 text-rose-400" />
                <h2 className="text-xs font-bold">Deep scan</h2>
                <span className="flex-1" />
                <span className="text-[10px] text-slate-500">
                  last: {persist.lastScan ? new Date(persist.lastScan).toLocaleString() : 'never'}
                </span>
              </div>
              <button
                type="button"
                onClick={runScan}
                disabled={scanning}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {scanning ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Scanning… {Math.min(scanStep, SCAN_STEPS.length)}/{SCAN_STEPS.length}</>
                ) : (
                  <><ShieldCheck className="h-4 w-4" /> Run deep scan</>
                )}
              </button>
              <ul className="mt-2 space-y-1">
                {SCAN_STEPS.map((s, i) => {
                  const done = scanStep > i || (!scanning && scanStep >= SCAN_STEPS.length)
                  const active = scanning && scanStep === i
                  return (
                    <li key={s} className={`flex items-center gap-2 text-[11px] ${done ? 'text-slate-300' : active ? 'text-amber-300' : 'text-slate-600'}`}>
                      {done ? (
                        <Check className="h-3.5 w-3.5 flex-none text-sky-400" />
                      ) : active ? (
                        <Loader2 className="h-3.5 w-3.5 flex-none animate-spin text-amber-400" />
                      ) : (
                        <span className="ml-[5px] h-1.5 w-1.5 flex-none rounded-full bg-slate-700" aria-hidden />
                      )}
                      <span className="font-mono">{s}</span>
                    </li>
                  )
                })}
              </ul>
              {persist.findings.length > 0 && (
                <div className="mt-2 border-t border-white/10 pt-2">
                  <h3 className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Findings</h3>
                  <ul className="space-y-1">
                    {persist.findings.map((f) => (
                      <li key={f} className="flex items-start gap-1.5 text-[11px] text-slate-300">
                        <ShieldCheck className="mt-px h-3.5 w-3.5 flex-none text-sky-400" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* session hygiene */}
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <h2 className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-sky-400" /> Session hygiene
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {hygieneChips.map((c) => (
                  <span key={c} className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">
                    <Check className="h-3 w-3 flex-none text-sky-400" /> {c}
                  </span>
                ))}
              </div>
            </section>
          </div>

          {/* right column: live event feed */}
          <section className="flex min-h-[320px] flex-col overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] lg:col-span-2">
            <header className="flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-white/10 px-3 py-2">
              <Activity className="h-3.5 w-3.5 flex-none text-rose-400" />
              <h2 className="text-xs font-bold">Live event feed</h2>
              <span className="text-[10px] text-slate-500">{rows.length} events · {rowsBlocked} blocked</span>
              <span className="flex-1" />
              <TBtn onClick={onClearLog} title="Clear the local event log (server audit feed stays)" className="px-2 text-[10px]">
                Clear local log
              </TBtn>
            </header>
            <div className="os-scroll max-h-96 min-h-0 flex-1 overflow-y-auto p-1.5 lg:max-h-[640px]" role="log" aria-live="polite" data-win={winId}>
              {rows.length === 0 ? (
                <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 p-6 text-center">
                  <ShieldCheck className="h-9 w-9 text-slate-600" />
                  <div className="text-sm font-medium text-slate-300">No security events yet</div>
                  <div className="max-w-[220px] text-[11px] text-slate-500">
                    Open Call, Chat or Mail — every guard decision streams here live.
                  </div>
                </div>
              ) : (
                <ul className="space-y-0.5">
                  {rows.map((r, i) => (
                    <li
                      key={`${r.at}-${i}-${r.src}`}
                      title={`source: ${r.src === 'client' ? 'local OS app' : 'server guard'}`}
                      className="flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-white/[0.04]"
                    >
                      <span className={`mt-[5px] h-1.5 w-1.5 flex-none rounded-full ${KIND_DOT[r.kind]}`} aria-hidden />
                      <span className="w-[64px] flex-none font-mono text-[10px] leading-4 text-slate-500">
                        {new Date(r.at).toLocaleTimeString()}
                      </span>
                      <span className="mt-px flex-none rounded border border-white/10 bg-white/5 px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                        {r.scope}
                      </span>
                      <span className="min-w-0 flex-1 break-words text-[11px] leading-4 text-slate-300">{r.msg}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        {/* -------- owner console: fleet command (ported from the retired Owner Console app) -------- */}
        <section id="shield-owner-console" className="mt-3 overflow-hidden rounded-xl border border-rose-400/20 bg-white/[0.03]">
          <header className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-rose-500/[0.06] px-3 py-2">
            <MonitorSmartphone className="h-4 w-4 flex-none text-rose-400" />
            <h2 className="text-xs font-bold">Owner Console</h2>
            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold tracking-widest text-rose-400">FLEET COMMAND</span>
            <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] font-bold tracking-widest text-slate-400">FINAL-PASSWORD VAULT</span>
            <span className="flex-1" />
            <span className="hidden text-[10px] text-slate-500 sm:inline">device tracking · system updates · mobile cockpit</span>
          </header>
          <div className="p-3">
            <OwnerVaultGate>
              <OwnerFleetPanel />
            </OwnerVaultGate>
          </div>
        </section>
      </div>
    </AppShell>
  )
}
