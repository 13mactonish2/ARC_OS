// REDSEC 5.0 — WDT · World Date Time
// Task 47 — the Calendar and Clock apps merged into one app named WDT.
// Five sections on one rail: World (world clocks), Date (calendar),
// Alarms, Stopwatch and Timer. Both legacy localStorage stores
// (redsec5.cal.events · redsec5.clock.*) carry over untouched.
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlarmClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Globe2,
  Hourglass,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  X,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn, EmptyState, useClock } from './_shared'
import { useOS } from '@/lib/os/store'
import { osSound } from '@/lib/os/sound'
import type { AppProps } from '@/lib/os/types'

/* ================= shared constants & helpers ================= */

const EVENTS_KEY = 'redsec5.cal.events' // JSON array of CalEvent (legacy Calendar store)
const ALARMS_KEY = 'redsec5.clock.alarms' // JSON array {id, time:'HH:MM', label, enabled}
const TIMER_KEY = 'redsec5.clock.timer' // JSON {m, s} — last custom duration
const ZONES_KEY = 'redsec5.clock.zones' // extra added world-clock zones

const EVENT_COLORS = {
  rose: { dot: 'bg-rose-400', text: 'text-rose-300', hex: '#fb7185' },
  amber: { dot: 'bg-amber-400', text: 'text-amber-300', hex: '#fbbf24' },
  emerald: { dot: 'bg-sky-400', text: 'text-sky-300', hex: '#38bdf8' },
  sky: { dot: 'bg-sky-400', text: 'text-sky-300', hex: '#38bdf8' },
} as const
type EventColor = keyof typeof EVENT_COLORS

interface CalEvent {
  id: string
  date: string // 'YYYY-MM-DD'
  title: string
  time: string // 'HH:MM'
  color: EventColor
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DOWS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const pad = (n: number) => String(n).padStart(2, '0')
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parseKey = (s: string) => new Date(`${s}T00:00:00`)
const parseDT = (e: CalEvent) => new Date(`${e.date}T${e.time}:00`)

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isCalEvent(v: unknown): v is CalEvent {
  if (!v || typeof v !== 'object') return false
  const e = v as Record<string, unknown>
  return (
    typeof e.id === 'string' &&
    typeof e.date === 'string' && DATE_RE.test(e.date) &&
    typeof e.title === 'string' && e.title.length > 0 &&
    typeof e.time === 'string' && /^\d{2}:\d{2}$/.test(e.time) &&
    (e.color === 'rose' || e.color === 'amber' || e.color === 'emerald' || e.color === 'sky')
  )
}

function loadEvents(): CalEvent[] {
  try {
    const raw = localStorage.getItem(EVENTS_KEY)
    if (!raw) return []
    const arr: unknown = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.filter(isCalEvent)
  } catch {
    return []
  }
}

/* ---- clock stores ---- */

const DEFAULT_ZONES = [
  'America/New_York',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Berlin',
  'Africa/Cairo',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Dhaka',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Pacific/Auckland',
]

/* extra zones offered by the "Add city" picker */
const EXTRA_ZONE_CHOICES = [
  'America/Los_Angeles', 'America/Chicago', 'America/Denver', 'America/Toronto', 'America/Vancouver',
  'America/Mexico_City', 'America/Bogota', 'America/Lima', 'America/Santiago', 'America/Argentina/Buenos_Aires',
  'America/Caracas', 'America/Halifax', 'Europe/Paris', 'Europe/Madrid', 'Europe/Rome', 'Europe/Amsterdam',
  'Europe/Zurich', 'Europe/Stockholm', 'Europe/Warsaw', 'Europe/Vienna', 'Europe/Lisbon', 'Europe/Dublin',
  'Europe/Athens', 'Europe/Istanbul', 'Europe/Moscow', 'Europe/Kyiv', 'Europe/Prague', 'Europe/Helsinki',
  'Africa/Lagos', 'Africa/Johannesburg', 'Africa/Nairobi', 'Africa/Algiers', 'Africa/Casablanca', 'Africa/Addis_Ababa',
  'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Singapore', 'Asia/Taipei', 'Asia/Seoul', 'Asia/Bangkok', 'Asia/Jakarta',
  'Asia/Manila', 'Asia/Kuala_Lumpur', 'Asia/Karachi', 'Asia/Tehran', 'Asia/Riyadh', 'Asia/Baghdad', 'Asia/Jerusalem',
  'Asia/Kathmandu', 'Asia/Tashkent', 'Asia/Almaty', 'Asia/Vladivostok', 'Australia/Melbourne', 'Australia/Brisbane',
  'Australia/Perth', 'Pacific/Fiji', 'Pacific/Honolulu', 'Pacific/Guam', 'Atlantic/Azores', 'Atlantic/Reykjavik',
]

const PRESETS = [1, 3, 5, 10, 25]

interface Alarm {
  id: string
  time: string // 'HH:MM' (24h)
  label: string
  enabled: boolean
}

type WdtTab = 'world' | 'date' | 'alarms' | 'stopwatch' | 'timer'

const RAIL: { id: WdtTab; icon: typeof Globe2; label: string }[] = [
  { id: 'world', icon: Globe2, label: 'World' },
  { id: 'date', icon: CalendarDays, label: 'Date' },
  { id: 'alarms', icon: AlarmClock, label: 'Alarms' },
  { id: 'stopwatch', icon: Timer, label: 'Stopwatch' },
  { id: 'timer', icon: Hourglass, label: 'Timer' },
]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function cityLabel(tz: string): string {
  return (tz.split('/').pop() || tz).replace(/_/g, ' ')
}

/* cached Intl formatters (tz+opts → formatter) */
const fmtCache = new Map<string, Intl.DateTimeFormat>()
function fmtFor(tz: string | undefined, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tz || '·local'}|${JSON.stringify(opts)}`
  let f = fmtCache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', tz ? { timeZone: tz, ...opts } : opts)
    fmtCache.set(key, f)
  }
  return f
}

interface ZoneInfo {
  hh: string
  mm: string
  ss: string
  ap: string
  date: string
  h24: number
}

function zoneInfo(tz: string | undefined, d: Date): ZoneInfo | null {
  try {
    const parts = fmtFor(tz, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).formatToParts(d)
    const p = (t: string) => parts.find((x) => x.type === t)?.value || ''
    return {
      hh: p('hour'),
      mm: p('minute'),
      ss: p('second'),
      ap: (p('dayPeriod') || '').toUpperCase(),
      date: fmtFor(tz, { weekday: 'short', month: 'short', day: 'numeric' }).format(d),
      h24: parseInt(fmtFor(tz, { hour: '2-digit', hourCycle: 'h23' }).format(d), 10) || 0,
    }
  } catch {
    return null
  }
}

/* stopwatch: MM:SS.CC (minutes unbounded) */
function fmtSW(ms: number): string {
  const cs = Math.floor(ms / 10) % 100
  return `${pad2(Math.floor(ms / 60000))}:${pad2(Math.floor(ms / 1000) % 60)}.${pad2(cs)}`
}

/* timer: MM:SS */
function fmtMS(ms: number): string {
  return `${pad2(Math.floor(ms / 60000))}:${pad2(Math.floor(ms / 1000) % 60)}`
}

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = typeof window === 'undefined' ? null : localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function sanitizeAlarms(raw: unknown): Alarm[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object' && typeof (a as Alarm).time === 'string' && /^\d{2}:\d{2}$/.test((a as Alarm).time))
    .map((a, i) => ({
      id: typeof a.id === 'string' && a.id ? a.id : `al_${i}_${Date.now().toString(36)}`,
      time: a.time as string,
      label: typeof a.label === 'string' && a.label ? a.label : 'Alarm',
      enabled: a.enabled !== false,
    }))
}

/* ================= component ================= */

export default function WdtApp({ winId, args }: AppProps) {
  const now = useClock(1000)

  /* tab (args.tab deep-links; legacy 'calendar' arg → 'date') */
  const [tab, setTab] = useState<WdtTab>(() => {
    const raw = typeof args?.tab === 'string' ? (args.tab as string) : 'world'
    const t = (raw === 'calendar' ? 'date' : raw) as WdtTab
    return RAIL.some((r) => r.id === t) ? t : 'world'
  })

  /* all shared timeout handles (alarm repeats, timer chime #2) — cleared on unmount */
  const timeouts = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => timeouts.current.forEach(clearTimeout), [])

  const selectTab = useCallback((t: WdtTab) => {
    setTab(t)
    osSound.tick(useOS.getState().volume)
  }, [])

  /* ================= ALARMS ================= */

  const [alarms, setAlarms] = useState<Alarm[]>(() => sanitizeAlarms(loadJSON<unknown>(ALARMS_KEY, [])))
  const [newTime, setNewTime] = useState('07:30')
  const [newLabel, setNewLabel] = useState('')
  const [firing, setFiring] = useState<{ id: string; label: string; time: string } | null>(null)
  const lastFiredKey = useRef('') // `${dayKey}|HH:MM` of the last fired alarm minute

  useEffect(() => {
    try {
      localStorage.setItem(ALARMS_KEY, JSON.stringify(alarms))
    } catch { /* storage full / blocked */ }
  }, [alarms])

  const addAlarm = useCallback(() => {
    const t = newTime.trim()
    if (!/^\d{2}:\d{2}$/.test(t)) return
    setAlarms((a) => [
      ...a,
      {
        id: `al_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        time: t,
        label: newLabel.trim() || 'Alarm',
        enabled: true,
      },
    ])
    setNewLabel('')
  }, [newTime, newLabel])

  const toggleAlarm = useCallback((id: string) => {
    setAlarms((a) => a.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x)))
  }, [])

  const deleteAlarm = useCallback((id: string) => {
    setAlarms((a) => a.filter((x) => x.id !== id))
    setFiring((f) => (f && f.id === id ? null : f))
  }, [])

  /** fire: alarm sound ×3 (900ms gaps) + OS notification + in-app dismiss overlay */
  const fireAlarm = useCallback((al: Alarm) => {
    const vol = useOS.getState().volume
    osSound.alarm(vol)
    timeouts.current.push(setTimeout(() => osSound.alarm(vol), 900))
    timeouts.current.push(setTimeout(() => osSound.alarm(vol), 1800))
    useOS.getState().notify({ title: '⏰ Alarm', body: al.label, kind: 'warn' })
    setFiring({ id: al.id, label: al.label, time: al.time })
  }, [])

  /* 1s alarm checker — driven by the useClock tick (respects manual clock) */
  useEffect(() => {
    const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
    const key = `${now.toDateString()}|${hhmm}`
    if (lastFiredKey.current === key) return
    const hit = alarms.find((a) => a.enabled && a.time === hhmm)
    if (hit) {
      lastFiredKey.current = key
      fireAlarm(hit)
    }
  }, [now, alarms, fireAlarm])

  const dismissAlarm = useCallback(() => setFiring(null), [])

  const snoozeAlarm = useCallback(() => {
    if (!firing) return
    const d = new Date(Date.now() + 5 * 60000)
    const t = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
    setAlarms((a) => a.map((x) => (x.id === firing.id ? { ...x, time: t, enabled: true } : x)))
    setFiring(null)
  }, [firing])

  /* ================= STOPWATCH ================= */

  const [swRun, setSwRun] = useState(false)
  const [swAcc, setSwAcc] = useState(0) // accumulated ms while paused
  const [swTick, setSwTick] = useState(0) // performance.now() sample while running
  const swStart = useRef(0) // performance.now() at last start
  const [laps, setLaps] = useState<{ n: number; total: number; split: number }[]>([])

  useEffect(() => {
    if (!swRun) return
    const t = setInterval(() => setSwTick(performance.now()), 33) // ~30fps centisecond display
    return () => clearInterval(t)
  }, [swRun])

  const swElapsed = swAcc + (swRun ? swTick - swStart.current : 0)

  const toggleSw = useCallback(() => {
    if (swRun) {
      setSwAcc(swAcc + performance.now() - swStart.current)
      setSwRun(false)
    } else {
      swStart.current = performance.now()
      setSwTick(swStart.current)
      setSwRun(true)
    }
  }, [swRun, swAcc])

  const lapSw = useCallback(() => {
    if (!swRun) return
    const total = swAcc + performance.now() - swStart.current
    setLaps((l) => [{ n: l.length + 1, total, split: total - (l[0]?.total || 0) }, ...l])
  }, [swRun, swAcc])

  const resetSw = useCallback(() => {
    setSwRun(false)
    setSwAcc(0)
    setSwTick(0)
    setLaps([])
  }, [])

  /* Space toggles run — only while the stopwatch tab is active */
  useEffect(() => {
    if (tab !== 'stopwatch') return
    const h = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (firing) return
      e.preventDefault()
      toggleSw()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [tab, toggleSw, firing])

  /* ================= TIMER ================= */

  const [tmM, setTmM] = useState(5)
  const [tmS, setTmS] = useState(0)
  const [tmLeft, setTmLeft] = useState<number | null>(null) // ms remaining (null = idle → show full duration)
  const [tmTotalMs, setTmTotalMs] = useState(0) // duration frozen at start (ring denominator)
  const [tmEndAt, setTmEndAt] = useState(0) // epoch ms when running
  const [tmRun, setTmRun] = useState(false)
  const [tmDone, setTmDone] = useState(false)

  /* load + persist last custom duration */
  useEffect(() => {
    const saved = loadJSON<{ m?: unknown; s?: unknown }>(TIMER_KEY, {})
    if (typeof saved.m === 'number' && saved.m >= 0 && saved.m <= 999) setTmM(Math.floor(saved.m))
    if (typeof saved.s === 'number' && saved.s >= 0 && saved.s < 60) setTmS(Math.floor(saved.s))
  }, [])
  useEffect(() => {
    try {
      localStorage.setItem(TIMER_KEY, JSON.stringify({ m: tmM, s: tmS }))
    } catch { /* storage full / blocked */ }
  }, [tmM, tmS])

  /** completion: alarm ×2 + notification */
  const finishTimer = useCallback(() => {
    setTmRun(false)
    setTmLeft(0)
    setTmDone(true)
    const vol = useOS.getState().volume
    osSound.alarm(vol)
    timeouts.current.push(setTimeout(() => osSound.alarm(vol), 700))
    useOS.getState().notify({ title: '⏰ Timer finished', body: `Duration: ${fmtMS(tmTotalMs)}`, kind: 'warn' })
  }, [tmTotalMs])

  useEffect(() => {
    if (!tmRun || !tmEndAt) return
    const t = setInterval(() => {
      const left = tmEndAt - Date.now()
      if (left <= 0) finishTimer()
      else setTmLeft(left)
    }, 200)
    return () => clearInterval(t)
  }, [tmRun, tmEndAt, finishTimer])

  const startTimer = useCallback(() => {
    const total = (tmM * 60 + tmS) * 1000
    if (total <= 0) return
    const fresh = tmDone || tmLeft === null
    const from = fresh ? total : tmLeft
    if (fresh) setTmTotalMs(total)
    setTmDone(false)
    setTmLeft(from)
    setTmEndAt(Date.now() + from)
    setTmRun(true)
  }, [tmM, tmS, tmLeft, tmDone])

  const pauseTimer = useCallback(() => {
    setTmLeft(Math.max(0, tmEndAt - Date.now()))
    setTmRun(false)
  }, [tmEndAt])

  const resetTimer = useCallback(() => {
    setTmRun(false)
    setTmEndAt(0)
    setTmLeft(null)
    setTmDone(false)
  }, [])

  const applyPreset = useCallback((mins: number) => {
    setTmRun(false)
    setTmEndAt(0)
    setTmLeft(null)
    setTmDone(false)
    setTmM(mins)
    setTmS(0)
  }, [])

  const onCustomInput = useCallback((kind: 'm' | 's', raw: string) => {
    const v = parseInt(raw || '0', 10) || 0
    if (kind === 'm') setTmM(Math.max(0, Math.min(999, v)))
    else setTmS(Math.max(0, Math.min(59, v)))
    setTmRun(false)
    setTmEndAt(0)
    setTmLeft(null)
    setTmDone(false)
  }, [])

  const configuredTotal = (tmM * 60 + tmS) * 1000
  const displayMs = tmLeft === null ? configuredTotal : tmLeft
  const displayTotal = tmLeft === null ? configuredTotal : tmTotalMs
  const ringFrac = displayTotal > 0 ? Math.max(0, Math.min(1, displayMs / displayTotal)) : 0
  const RING_C = 2 * Math.PI * 98

  /* ================= WORLD ================= */

  const [extraZones, setExtraZones] = useState<string[]>(() =>
    loadJSON<unknown[]>(ZONES_KEY, []).filter((z): z is string => typeof z === 'string')
  )
  useEffect(() => {
    try {
      localStorage.setItem(ZONES_KEY, JSON.stringify(extraZones))
    } catch { /* storage full / blocked */ }
  }, [extraZones])

  const localTz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    } catch {
      return 'UTC'
    }
  }, [])

  const zones = useMemo(() => ['__local', ...DEFAULT_ZONES, ...extraZones.filter((z) => !DEFAULT_ZONES.includes(z))], [extraZones])

  const addCity = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value
    if (v) setExtraZones((list) => (list.includes(v) ? list : [...list, v]))
  }, [])

  const removeCity = useCallback((tz: string) => {
    setExtraZones((list) => list.filter((z) => z !== tz))
  }, [])

  /* ================= DATE (calendar) ================= */

  const argDate = typeof args?.date === 'string' && DATE_RE.test(args.date) ? args.date : null

  const [view, setView] = useState<Date>(() => (argDate ? parseKey(argDate) : new Date()))
  const [selected, setSelected] = useState<string>(() => argDate ?? keyOf(new Date()))
  const [events, setEvents] = useState<CalEvent[]>([])
  const [title, setTitle] = useState('')
  const [time, setTime] = useState('09:00')
  const [color, setColor] = useState<EventColor>('rose')
  const loaded = useRef(false)

  /* re-sync when this window gains focus → edits from another WDT window show up */
  const focusedWin = useOS((s) => s.focusedWin)
  useEffect(() => {
    if (focusedWin === winId) setEvents(loadEvents())
  }, [focusedWin, winId])

  /* initial load */
  useEffect(() => {
    setEvents(loadEvents())
    loaded.current = true
  }, [])

  /* persist */
  useEffect(() => {
    if (!loaded.current) return
    try {
      localStorage.setItem(EVENTS_KEY, JSON.stringify(events))
    } catch {
      /* storage unavailable */
    }
  }, [events])

  /* month cells (6 weeks, always) */
  const cells = useMemo(() => {
    const y = view.getFullYear()
    const m = view.getMonth()
    const first = new Date(y, m, 1)
    const start = new Date(y, m, 1 - first.getDay())
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return d
    })
  }, [view])

  const byDate = useMemo(() => {
    const map: Record<string, CalEvent[]> = {}
    for (const e of events) {
      if (!map[e.date]) map[e.date] = []
      map[e.date].push(e)
    }
    return map
  }, [events])

  const todayKey = keyOf(new Date())
  const dayEvents = (byDate[selected] || []).slice().sort((a, b) => a.time.localeCompare(b.time))

  /* next 5 future events across all dates */
  const upcoming = useMemo(() => {
    const nowMs = Date.now()
    return events
      .map((e) => ({ e, at: parseDT(e).getTime() }))
      .filter((x) => Number.isFinite(x.at) && x.at >= nowMs)
      .sort((a, b) => a.at - b.at)
      .slice(0, 5)
  }, [events])

  const shiftMonth = (delta: number) => setView((v) => new Date(v.getFullYear(), v.getMonth() + delta, 1))
  const goToday = () => {
    const nd = new Date()
    setView(new Date(nd.getFullYear(), nd.getMonth(), 1))
    setSelected(keyOf(nd))
  }

  const addEvent = () => {
    const t = title.trim()
    if (!t) return
    const ev: CalEvent = {
      id: `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      date: selected,
      title: t,
      time,
      color,
    }
    setEvents((prev) => [...prev, ev])
    setTitle('')
    useOS.getState().notify({
      title: 'Event added',
      body: `${t} — ${parseKey(selected).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${time}`,
      kind: 'success',
      emoji: '📅',
    })
  }

  const delEvent = (id: string) => setEvents((prev) => prev.filter((e) => e.id !== id))

  /* ================= render ================= */

  return (
    <AppShell className="relative">
      <Toolbar>
        <Globe2 className="h-4 w-4 text-rose-400" />
        <span className="text-xs font-semibold text-slate-100">WDT — World Date Time</span>
        <div className="ml-auto flex items-center gap-2 text-[11px] text-slate-400">
          <span className="hidden sm:inline">{now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
          <span data-win={winId} className="font-mono tabular-nums text-slate-100">{now.toLocaleTimeString()}</span>
        </div>
      </Toolbar>

      <div className="flex min-h-0 flex-1">
        {/* ---- left icon rail ---- */}
        <nav className="flex w-[76px] flex-none flex-col items-center gap-1 border-r border-white/10 bg-[#121724] px-1.5 py-3">
          {RAIL.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.label}
              onClick={() => selectTab(t.id)}
              className={`relative flex w-full flex-col items-center gap-1 rounded-lg py-2.5 text-[10px] font-medium transition-colors ${
                tab === t.id
                  ? 'bg-rose-600/20 text-rose-300 ring-1 ring-rose-500/40'
                  : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
              }`}
            >
              <t.icon className="h-5 w-5" />
              {t.label}
              {t.id === 'alarms' && firing && <span className="absolute right-2 top-2 h-2 w-2 animate-pulse rounded-full bg-rose-500" />}
            </button>
          ))}
          <div className="mt-auto text-center text-[9px] leading-tight text-slate-600">WDT<br />5.0</div>
        </nav>

        {/* ---- content ---- */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[#0c101c]">
          {/* ============ WORLD ============ */}
          {tab === 'world' && (
            <>
              {/* local date-time hero — the "Date Time" half of WDT */}
              <div className="flex flex-none items-center justify-between gap-3 border-b border-white/5 bg-gradient-to-r from-rose-950/40 via-[#0c101c] to-[#0c101c] px-5 py-4">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-rose-300/80">Local time</div>
                  <div className="mt-0.5 font-mono text-4xl font-light tabular-nums tracking-tight text-white">
                    {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    <span className="ml-2 text-lg text-slate-400">{pad(now.getSeconds())}</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                  </div>
                </div>
                <div className="hidden flex-col items-end gap-1 sm:flex">
                  <div className="rounded-lg bg-white/5 px-3 py-2 text-right ring-1 ring-white/10">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">Week · DOY</div>
                    <div className="font-mono text-sm text-slate-200">
                      W{Math.ceil(((+now - +new Date(now.getFullYear(), 0, 1)) / 86400000 + new Date(now.getFullYear(), 0, 1).getDay() + 1) / 7)} · D{Math.ceil((+now - +new Date(now.getFullYear(), 0, 0)) / 86400000)}
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-600">{localTz}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 px-4 pb-1 pt-3">
                <div className="text-sm font-semibold text-slate-100">World Clock</div>
                <div className="text-[11px] text-slate-500">{zones.length} cities</div>
                <div className="ml-auto flex items-center gap-1.5">
                  <Globe2 className="h-3.5 w-3.5 text-slate-500" />
                  <select
                    value=""
                    onChange={addCity}
                    aria-label="Add city"
                    className="h-7 max-w-44 rounded-md border border-white/10 bg-black/30 px-1.5 text-xs text-slate-200 outline-none [color-scheme:dark] focus:border-rose-500/50"
                  >
                    <option value="">Add city…</option>
                    {EXTRA_ZONE_CHOICES.filter((z) => !extraZones.includes(z) && !DEFAULT_ZONES.includes(z)).map((z) => (
                      <option key={z} value={z}>{cityLabel(z)}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                  {zones.map((tz) => {
                    const isLocal = tz === '__local'
                    const info = zoneInfo(isLocal ? undefined : tz, now)
                    if (!info) return null
                    const day = info.h24 >= 6 && info.h24 < 18
                    const removable = !isLocal && !DEFAULT_ZONES.includes(tz)
                    return (
                      <div
                        key={tz}
                        className="group relative min-w-0 rounded-xl bg-white/5 p-3 ring-1 ring-white/5 transition-colors hover:bg-white/10"
                      >
                        <div className="flex items-start gap-1">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-slate-100">{isLocal ? 'Local' : cityLabel(tz)}</div>
                            <div className="truncate text-[10px] text-slate-500">{isLocal ? localTz : tz}</div>
                          </div>
                          <span className="text-base leading-none" title={day ? 'Daytime' : 'Night'}>{day ? '☀️' : '🌙'}</span>
                        </div>
                        <div className="mt-2 flex items-baseline gap-1.5 font-mono tabular-nums">
                          <span className="text-2xl tracking-tight text-white">{info.hh}:{info.mm}</span>
                          <span className="text-sm text-slate-400">{info.ss}</span>
                          <span className="text-[10px] font-sans font-semibold text-rose-300">{info.ap}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[10px] text-slate-500">{info.date}</div>
                        {removable && (
                          <button
                            type="button"
                            onClick={() => removeCity(tz)}
                            aria-label={`Remove ${cityLabel(tz)}`}
                            className="absolute bottom-1.5 right-1.5 rounded p-1 text-slate-600 opacity-0 transition-opacity hover:bg-rose-500/20 hover:text-rose-400 group-hover:opacity-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </>
          )}

          {/* ============ DATE ============ */}
          {tab === 'date' && (
            <div className="flex min-h-0 flex-1">
              {/* ---- month grid ---- */}
              <div className="flex min-w-0 flex-1 flex-col p-2">
                <div className="flex items-center gap-1.5 pb-2">
                  <TBtn onClick={() => shiftMonth(-1)} title="Previous month">
                    <ChevronLeft className="h-4 w-4" />
                  </TBtn>
                  <div className="min-w-[150px] text-center text-sm font-semibold text-slate-100">
                    {MONTHS[view.getMonth()]} {view.getFullYear()}
                  </div>
                  <TBtn onClick={() => shiftMonth(1)} title="Next month">
                    <ChevronRight className="h-4 w-4" />
                  </TBtn>
                  <TBtn onClick={goToday} title="Jump to today" className="ml-1">
                    Today
                  </TBtn>
                </div>
                <div className="grid grid-cols-7 pb-1">
                  {DOWS.map((d) => (
                    <div key={d} className="text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 gap-px overflow-hidden rounded-lg border border-white/10 bg-white/5">
                  {cells.map((d) => {
                    const k = keyOf(d)
                    const evs = byDate[k] || []
                    const other = d.getMonth() !== view.getMonth()
                    const isToday = k === todayKey
                    const isSel = k === selected
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setSelected(k)}
                        title={evs.length ? `${evs.length} event(s)` : undefined}
                        className={`flex flex-col items-start p-1.5 text-left transition-colors ${
                          other ? 'bg-[#0d1119] hover:bg-[#12161f]' : 'bg-[#131826] hover:bg-[#1b2234]'
                        } ${isSel ? '!bg-rose-500/15' : ''} ${isToday ? 'shadow-[inset_0_0_0_1.5px_#fb7185]' : ''}`}
                      >
                        <span className={`text-[11px] font-semibold ${isToday ? 'text-rose-300' : other ? 'text-slate-600' : 'text-slate-300'}`}>
                          {d.getDate()}
                        </span>
                        <span className="mt-auto flex gap-0.5 pt-1">
                          {evs.slice(0, 3).map((e) => (
                            <span key={e.id} className={`h-1.5 w-1.5 rounded-full ${EVENT_COLORS[e.color].dot}`} />
                          ))}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* ---- agenda panel ---- */}
              <div className="flex w-[272px] flex-none flex-col border-l border-white/10 bg-[#121724]">
                <div className="border-b border-white/10 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                    <CalendarDays className="h-3.5 w-3.5 flex-none text-rose-400" />
                    {parseKey(selected).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    {dayEvents.length} event{dayEvents.length === 1 ? '' : 's'} · {upcoming.length} upcoming
                  </div>
                </div>

                {/* add-event form */}
                <div className="border-b border-white/10 p-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Add event</div>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') addEvent()
                    }}
                    placeholder="Event title"
                    aria-label="Event title"
                    className="mt-1.5 h-7 w-full rounded-md border border-white/10 bg-black/30 px-2 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-rose-500/50"
                  />
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 flex-none text-slate-500" />
                    <input
                      type="time"
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                      aria-label="Event time"
                      className="h-7 w-[96px] rounded-md border border-white/10 bg-black/30 px-1.5 text-xs text-slate-200 outline-none [color-scheme:dark] focus:border-rose-500/50"
                    />
                    <div className="ml-auto flex items-center gap-1">
                      {(Object.keys(EVENT_COLORS) as EventColor[]).map((c) => (
                        <button
                          key={c}
                          type="button"
                          title={`${c} event`}
                          aria-label={`${c} color`}
                          onClick={() => setColor(c)}
                          className={`h-4 w-4 rounded-full ${EVENT_COLORS[c].dot} transition-transform ${
                            color === c ? 'scale-125 ring-2 ring-white/70' : 'opacity-60 hover:opacity-100'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={addEvent}
                    disabled={!title.trim()}
                    className="mt-2 flex h-7 w-full items-center justify-center gap-1 rounded-md bg-rose-600/80 text-xs font-medium text-white transition-colors hover:bg-rose-500 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add event
                  </button>
                </div>

                {/* agenda list */}
                <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-2">
                  {dayEvents.length === 0 ? (
                    <EmptyState icon="📅" title="No events" sub="Nothing planned for this day yet — add one with the form above." />
                  ) : (
                    dayEvents.map((e) => (
                      <div
                        key={e.id}
                        className="group mb-1 flex items-center gap-2 rounded-lg border-l-2 bg-white/[0.04] px-2 py-1.5 hover:bg-white/[0.08]"
                        style={{ borderLeftColor: EVENT_COLORS[e.color].hex }}
                      >
                        <span className="w-9 flex-none font-mono text-[10px] text-slate-400">{e.time}</span>
                        <span className={`min-w-0 flex-1 truncate text-xs font-medium ${EVENT_COLORS[e.color].text}`}>{e.title}</span>
                        <button
                          type="button"
                          onClick={() => delEvent(e.id)}
                          aria-label={`Delete ${e.title}`}
                          className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ============ ALARMS ============ */}
          {tab === 'alarms' && (
            <>
              <div className="flex flex-wrap items-center gap-1.5 border-b border-white/5 px-4 py-3">
                <input
                  type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addAlarm()}
                  aria-label="Alarm time"
                  className="h-8 rounded-md border border-white/10 bg-black/30 px-2 text-xs text-slate-100 outline-none [color-scheme:dark] focus:border-rose-500/50"
                />
                <input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addAlarm()}
                  placeholder="Label (e.g. Wake up)"
                  aria-label="Alarm label"
                  className="h-8 w-44 rounded-md border border-white/10 bg-black/30 px-2 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-rose-500/50"
                />
                <TBtn onClick={addAlarm} title="Add alarm" className="!bg-rose-600/80 !text-white hover:!bg-rose-500">
                  <Plus className="h-4 w-4" /> Add
                </TBtn>
                <div className="ml-auto text-[11px] text-slate-500">
                  {alarms.filter((a) => a.enabled).length} of {alarms.length} on
                </div>
              </div>
              <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-3">
                {alarms.length === 0 ? (
                  <EmptyState icon="⏰" title="No alarms yet" sub="Pick a time, give it a label and press Add. Alarms ring while WDT is open." />
                ) : (
                  <div className="mx-auto flex max-w-xl flex-col gap-2">
                    {alarms.map((a) => (
                      <div
                        key={a.id}
                        className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 ring-1 transition-colors ${
                          a.enabled ? 'bg-white/5 ring-white/10 hover:bg-white/10' : 'bg-white/[0.02] opacity-60 ring-white/5'
                        }`}
                      >
                        <span className="font-mono text-2xl tabular-nums tracking-tight text-white">{a.time}</span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm text-slate-200">{a.label}</div>
                          <div className="text-[10px] text-slate-500">{a.enabled ? 'On' : 'Off'}</div>
                        </div>
                        <Switch on={a.enabled} onChange={() => toggleAlarm(a.id)} label={`Toggle ${a.label}`} />
                        <button
                          type="button"
                          onClick={() => deleteAlarm(a.id)}
                          aria-label={`Delete ${a.label}`}
                          className="rounded p-1.5 text-slate-500 transition-colors hover:bg-rose-500/20 hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    <div className="pt-1 text-center text-[10px] text-slate-600">Stored locally at {ALARMS_KEY}</div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ============ STOPWATCH ============ */}
          {tab === 'stopwatch' && (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-4">
              <div className="text-center">
                <div className="font-mono text-5xl tabular-nums tracking-tight text-white sm:text-6xl">{fmtSW(swElapsed)}</div>
                <div className="mt-1 text-[11px] text-slate-500">{swRun ? 'running — Space to pause' : 'Space to start'}</div>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <TBtn onClick={toggleSw} title="Start / Pause (Space)" className="min-w-24 !bg-rose-600/80 !text-white hover:!bg-rose-500">
                  {swRun ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} {swRun ? 'Pause' : 'Start'}
                </TBtn>
                <TBtn onClick={lapSw} disabled={!swRun} title="Record lap">
                  <Flag className="h-4 w-4" /> Lap
                </TBtn>
                <TBtn onClick={resetSw} disabled={swRun || (swAcc === 0 && laps.length === 0)} title="Reset">
                  <RotateCcw className="h-4 w-4" /> Reset
                </TBtn>
              </div>
              <div className="os-scroll max-h-44 w-full max-w-sm overflow-y-auto rounded-xl bg-white/5 p-1 ring-1 ring-white/5">
                {laps.length === 0 ? (
                  <div className="px-3 py-4 text-center text-[11px] text-slate-600">Laps appear here while running</div>
                ) : (
                  laps.map((l, i) => (
                    <div
                      key={l.n}
                      className={`flex items-center gap-3 rounded-lg px-3 py-1.5 font-mono text-xs tabular-nums ${i === 0 ? 'bg-rose-600/15 text-rose-200' : 'text-slate-300'}`}
                    >
                      <span className="w-12 flex-none text-slate-500">Lap {l.n}</span>
                      <span className="flex-1 text-right">{fmtSW(l.total)}</span>
                      <span className="w-24 flex-none text-right text-[11px] text-slate-500">+{fmtSW(l.split)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ============ TIMER ============ */}
          {tab === 'timer' && (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-4">
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className={`h-7 rounded-full px-3 text-xs font-medium transition-colors ${
                      tmM === p && tmS === 0 ? 'bg-rose-600/80 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {p} min
                  </button>
                ))}
              </div>

              <div className="relative flex items-center justify-center">
                <svg viewBox="0 0 220 220" className="h-52 w-52 -rotate-90 sm:h-60 sm:w-60" role="img" aria-label="Timer progress">
                  <circle cx="110" cy="110" r="98" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="10" />
                  <circle
                    cx="110"
                    cy="110"
                    r="98"
                    fill="none"
                    stroke={tmLeft === null ? 'rgba(244,63,94,0.35)' : '#f43f5e'}
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={RING_C}
                    strokeDashoffset={RING_C * (1 - ringFrac)}
                    style={{
                      transition: 'stroke-dashoffset 0.2s linear',
                      filter: tmDone ? 'drop-shadow(0 0 8px rgba(244,63,94,0.8))' : undefined,
                    }}
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <div className="font-mono text-4xl tabular-nums tracking-tight text-white sm:text-5xl">{fmtMS(displayMs)}</div>
                  <div className={`mt-1 text-[11px] ${tmDone ? 'font-semibold text-rose-400' : 'text-slate-500'}`}>
                    {tmDone ? 'Done! ⏰' : tmRun ? 'remaining' : 'ready'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={tmM}
                  disabled={tmRun}
                  onChange={(e) => onCustomInput('m', e.target.value)}
                  aria-label="Minutes"
                  className="h-9 w-16 rounded-md border border-white/10 bg-black/30 text-center font-mono text-sm tabular-nums text-slate-100 outline-none [color-scheme:dark] focus:border-rose-500/50 disabled:opacity-50"
                />
                <span className="text-sm text-slate-500">m</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={tmS}
                  disabled={tmRun}
                  onChange={(e) => onCustomInput('s', e.target.value)}
                  aria-label="Seconds"
                  className="h-9 w-16 rounded-md border border-white/10 bg-black/30 text-center font-mono text-sm tabular-nums text-slate-100 outline-none [color-scheme:dark] focus:border-rose-500/50 disabled:opacity-50"
                />
                <span className="mr-1 text-sm text-slate-500">s</span>
                <TBtn onClick={tmRun ? pauseTimer : startTimer} title="Start / Pause" className="min-w-24 !bg-rose-600/80 !text-white hover:!bg-rose-500">
                  {tmRun ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {tmRun ? 'Pause' : tmLeft !== null && tmLeft > 0 && !tmDone ? 'Resume' : 'Start'}
                </TBtn>
                <TBtn onClick={resetTimer} title="Reset">
                  <RotateCcw className="h-4 w-4" /> Reset
                </TBtn>
              </div>
              <div className="text-[10px] text-slate-600">Last custom duration is remembered ({TIMER_KEY})</div>
            </div>
          )}
        </div>
      </div>

      {/* ---- upcoming events strip (visible on every tab, part of the WDT identity) ---- */}
      {tab === 'date' && (
        <div className="flex flex-none items-center gap-2 border-t border-white/10 bg-[#0e1320] px-3 py-2">
          <span className="flex-none text-[10px] font-semibold uppercase tracking-wider text-rose-300/80">Upcoming</span>
          <div className="os-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
            {upcoming.length === 0 ? (
              <span className="text-[11px] text-slate-600">No upcoming events — add one from the agenda panel</span>
            ) : (
              upcoming.map(({ e }) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => {
                    const d = parseKey(e.date)
                    setView(new Date(d.getFullYear(), d.getMonth(), 1))
                    setSelected(e.date)
                  }}
                  className="flex flex-none items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] transition-colors hover:border-rose-500/40 hover:bg-white/10"
                  title="Jump to this date"
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${EVENT_COLORS[e.color].dot}`} />
                  <span className="max-w-[130px] truncate text-slate-200">{e.title}</span>
                  <span className="text-slate-500">
                    {parseKey(e.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · {e.time}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* ---- alarm firing overlay (inside the app) ---- */}
      {firing && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
          <div className="w-full max-w-xs rounded-2xl bg-[#1a0b12] p-6 text-center shadow-[0_0_40px_rgba(244,63,94,0.35)] ring-1 ring-rose-500/60">
            <div className="animate-bounce text-5xl">⏰</div>
            <div className="mt-3 font-mono text-4xl tabular-nums text-rose-300">{firing.time}</div>
            <div className="mt-1 truncate text-sm font-medium text-slate-100">{firing.label}</div>
            <div className="mt-1 text-[11px] text-slate-500">Alarm · {now.toLocaleTimeString()}</div>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={dismissAlarm}
                className="flex-1 rounded-lg bg-white/10 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/20"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={snoozeAlarm}
                className="flex-1 rounded-lg bg-rose-600 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
              >
                Snooze 5 min
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}

/* small rose toggle switch */
function Switch({ on, onChange, label }: { on: boolean; onChange: () => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      className={`relative h-5 w-9 flex-none rounded-full transition-colors ${on ? 'bg-rose-500' : 'bg-white/15 hover:bg-white/25'}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  )
}
