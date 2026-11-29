// REDSEC 7.0 — MobileOS, the RedSec Mobile virtual machine.
// The OS's own mobile edition (RedSec Mobile):
// active frames, bezel gestures, RedSec Hub, quick settings and EVERY PC
// app (native mobile-styled core apps + every remaining app transformed
// into a mobile app icon on page 3). Same data stores, same APIs — a
// completely different, mobile-first UI.
// ENTRY — Mobile Link no longer exists inside the phone. A phone enters the
// mobile OS with the QR or the 6-digit code shown in Mobile Link on the PC
// (the entry gate), and the whole web OS turns into workable mobile apps.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import {
  MessageSquare, Mail, Phone, Globe, Globe2, Camera, Images, NotebookPen, Settings as SettingsIcon,
  Calculator, CloudSun, Music2, Grid3x3, Gamepad2, FolderOpen,
  LayoutGrid, Wifi, BatteryMedium, Signal, Bell, ChevronUp, X, Sun, Moon, Bluetooth,
  RotateCcw, Flashlight, Vibrate, Link2, MonitorSmartphone, BellOff, Volume2, Smartphone,
  TerminalSquare, QrCode, KeyRound, Loader2,
} from 'lucide-react'
import { fs } from '@/lib/os/fs'
import { APP_META } from '@/lib/os/store'
import {
  phoneLoadToken, phoneSaveToken, phoneLoadPrefs,
  phoneSavePrefs, phoneLoadSync, phoneSaveSync, phoneLoadEvents, phoneAddEvent,
  buildLocalSync, type MLinkSyncPayload, type PhonePrefs,
} from '@/lib/os/mobilelink'
import { commSocket } from '@/lib/os/comm'
import { AppIcon } from '../AppIcon'
import { MbContext, timeAgo, type MbCtx } from './mb-shared'
import { MbHub, MbChat } from './mb-comm'
import { MbBrowser, MbNotes, MbCalc, MbClock, MbCalendar, MbWdt, MbWeather, MbFiles, MbSettings } from './mb-core'
import { MbCamera, MbGallery, MbMusic, Mb2048, MbGaming } from './mb-media'
import { MbTermX } from './mb-termx'

/* ---------------- app catalog ---------------- */

interface MbAppDef {
  id: string
  name: string
  icon: React.ComponentType<{ size?: number | string; className?: string }>
  color: string
}

const MB_PAGE_1: MbAppDef[] = [
  { id: 'chat', name: 'Text ER', icon: MessageSquare, color: '#8b5cf6' },
  { id: 'browser', name: 'Browser', icon: Globe, color: '#22c55e' },
  { id: 'camera', name: 'Camera', icon: Camera, color: '#94a3b8' },
  { id: 'gallery', name: 'Gallery', icon: Images, color: '#06b6d4' },
  { id: 'notes', name: 'Notes', icon: NotebookPen, color: '#fbbf24' },
  { id: 'files', name: 'Files', icon: FolderOpen, color: '#eab308' },
  { id: 'settings', name: 'Settings', icon: SettingsIcon, color: '#9ca3af' },
]

const MB_PAGE_2: MbAppDef[] = [
  { id: 'hub', name: 'Hub', icon: MessageSquare, color: '#e4002b' },
  { id: 'calc', name: 'Calculator', icon: Calculator, color: '#8b5cf6' },
  /* Task 47 — Clock + Calendar merge into one WDT app on mobile too */
  { id: 'wdt', name: 'WDT', icon: Globe2, color: '#f43f5e' },
  { id: 'weather', name: 'Weather', icon: CloudSun, color: '#38bdf8' },
  { id: 'music', name: 'Music', icon: Music2, color: '#f472b6' },
  { id: 'game2048', name: '2048', icon: Grid3x3, color: '#fbbf24' },
  { id: 'gaming', name: 'Gaming', icon: Gamepad2, color: '#84cc16' },
  { id: 'pcmirror', name: 'Mobile Apps', icon: MonitorSmartphone, color: '#38bdf8' },
  /* Task 66 — Term X: the OS terminal, driven from this phone (QR pairing) */
  { id: 'termx', name: 'Term X', icon: TerminalSquare, color: '#34d399' },
]

const MB_ALL = new Map<string, MbAppDef>([...MB_PAGE_1, ...MB_PAGE_2].map((a) => [a.id, a]))

/* Mobile Apps — every PC app transformed into a mobile app (Task 82) */
const NATIVE_IDS = new Set([...MB_ALL.keys(), 'mobilelink'])
const PC_MIRROR_IDS = Object.keys(APP_META).filter((id) => !NATIVE_IDS.has(id))

/* Page 3 — EVERY remaining OS app, one tap from the phone home. Tapping an
   icon launches that app as a workable mobile app (transformed in place). */
const MB_PAGE_3: MbAppDef[] = PC_MIRROR_IDS.map((id) => ({
  id: `mirror:${id}`,
  name: APP_META[id]?.name || id,
  icon: LayoutGrid,
  color: APP_META[id]?.color || '#64748b',
}))
const MB_PAGES = 3

const PCMirror = dynamic(() => import('./mb-mirror'), { ssr: false, loading: () => <MirrorLoading /> })
function MirrorLoading() {
  return <div className="flex h-full items-center justify-center text-[11px]" style={{ color: 'var(--mb-dim)' }}>Loading PC app…</div>
}

/* ---------------- device metrics ---------------- */

const SCREEN_W = 360
const SCREEN_H = 720
const BEZEL = 14

/* ================================================================== */
/* root component                                                      */
/* ================================================================== */

export default function MobileOS({ pairToken, embedded = false }: { pairToken?: string; embedded?: boolean }) {
  return embedded ? <EmbeddedVM pairToken={pairToken} /> : <Standalone pairToken={pairToken} />
}

/** opened by a real phone scanning the QR (or /?mobileos=1 on a PC browser) */
function Standalone({ pairToken }: { pairToken?: string }) {
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    const check = () => setPhone(window.innerWidth < 620 || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent))
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  if (phone) {
    return (
      <div className="h-dvh w-full overflow-hidden bg-black">
        <Screen pairToken={pairToken} kind="phone" />
      </div>
    )
  }
  return (
    <div className="flex h-dvh w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#0b0d14] via-[#131020] to-[#090a0f] p-4">
      <div className="mb-4 flex items-center gap-2 text-white/70">
        <Smartphone className="h-4 w-4 text-rose-400" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.2em]">RedSec Mobile · virtual machine</span>
      </div>
      <VMFrame pairToken={pairToken} />
    </div>
  )
}

/** rendered inside the Mobile Link PC app window */
function EmbeddedVM({ pairToken }: { pairToken?: string }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      const s = Math.min(w / (SCREEN_W + BEZEL * 2), h / (SCREEN_H + BEZEL * 2))
      setScale(Math.max(0.4, Math.min(s, 1.15)))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <div ref={wrapRef} className="flex h-full w-full items-center justify-center overflow-hidden p-2" style={{ background: 'radial-gradient(circle at 50% 40%, #1a1522 0%, #0a0a10 70%)' }}>
      <div style={{ transform: `scale(${scale})`, transformOrigin: 'center' }}>
        <VMFrame pairToken={pairToken} />
      </div>
    </div>
  )
}

/** the physical RedSec slab around the screen */
function VMFrame({ pairToken }: { pairToken?: string }) {
  return (
    <div
      className="relative rounded-[2.4rem] p-[14px] shadow-[0_30px_80px_rgba(0,0,0,0.7)]"
      style={{ width: SCREEN_W + BEZEL * 2, height: SCREEN_H + BEZEL * 2, background: 'linear-gradient(160deg, #26262b 0%, #0c0c0e 55%, #1c1c21 100%)', border: '1px solid #3a3a42' }}
    >
      {/* speaker + camera */}
      <div className="absolute left-1/2 top-[7px] flex -translate-x-1/2 items-center gap-2">
        <div className="h-1.5 w-10 rounded-full bg-black/70" />
        <div className="h-1.5 w-1.5 rounded-full bg-black/70" />
      </div>
      <div style={{ width: SCREEN_W, height: SCREEN_H, overflow: 'hidden', borderRadius: '1.6rem' }}>
        <Screen pairToken={pairToken} kind="vm" />
      </div>
      {/* chin with RedSec dots */}
      <div className="absolute bottom-[5px] left-1/2 flex -translate-x-1/2 items-center gap-1">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <span key={i} className="h-1 w-1 rounded-full bg-white/25" style={{ opacity: i === 3 ? 0.6 : 0.25 }} />
        ))}
      </div>
    </div>
  )
}

/* ================================================================== */
/* the screen: boot → home → apps                                      */
/* ================================================================== */

function Screen({ pairToken, kind }: { pairToken?: string; kind: 'phone' | 'vm' }) {
  const prefs0 = useMemo(() => phoneLoadPrefs(), [])
  const [booting, setBooting] = useState(true)
  const [app, setApp] = useState<string | null>(null)
  const [frames, setFrames] = useState<string[]>([])
  const [hubOpen, setHubOpen] = useState(false)
  const [qsOpen, setQsOpen] = useState(false)
  const [page, setPage] = useState(0)
  const [prefs, setPrefs] = useState<PhonePrefs>(prefs0)
  const [sync, setSync] = useState<MLinkSyncPayload | null>(() => phoneLoadSync())
  const [syncAt, setSyncAt] = useState(0)
  const [events, setEvents] = useState(() => phoneLoadEvents())
  const [token, setToken] = useState('')
  const [gateDone, setGateDone] = useState(kind === 'vm')
  const [gatePin0, setGatePin0] = useState('')
  const [mirrorApp, setMirrorApp] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())
  const gesture = useRef<{ x: number; y: number } | null>(null)
  const screenRef = useRef<HTMLDivElement>(null)

  /* ------- boot ------- */
  useEffect(() => {
    const t = setTimeout(() => {
      setBooting(false)
      /* Task 66 — the Term X mobile QR carries &term=1: jump straight into the
         terminal app after the boot splash (this IS the mobile terminal). */
      try {
        if (new URLSearchParams(window.location.search).get('term') === '1') setApp('termx')
      } catch { /* noop */ }
    }, 2600)
    const p = phoneLoadPrefs()
    const next = { ...p, boots: p.boots + 1 }
    phoneSavePrefs(next)
    setPrefs(next)
    void fs.load().catch(() => {})
    return () => clearTimeout(t)
  }, [])

  /* ------- resolve the link token (once) -------
     A QR lands with ?pair=<token> — linked instantly. A phone that opens the
     mobile OS with NO token gets the ENTRY GATE: it enters the mobile apps
     with the QR or the 6-digit code shown in Mobile Link on the PC. The
     in-phone Mobile Link app was removed forever — the gate is the way in. */
  useEffect(() => {
    let t = ''
    if (pairToken && pairToken.includes('r5-')) {
      t = pairToken
      phoneSaveToken(t)
    } else if (pairToken && /^\d{6}$/.test(pairToken)) {
      // 6-digit code in the URL — the gate claims it against the PC
      setGatePin0(pairToken)
    } else {
      t = phoneLoadToken()
    }
    if (t) {
      setToken(t)
      setGateDone(true)
      return
    }
    if (kind === 'phone') {
      try {
        if (!localStorage.getItem('redsec5.mobile.gateskip.v1')) setGateDone(false)
      } catch {
        setGateDone(false)
      }
    }
  }, [pairToken, kind])

  /* clock */
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10000)
    return () => clearInterval(t)
  }, [])

  /* ------- pairing / sync bridge (re-runs whenever the token changes, so a
     gate claim instantly links the phone and starts the sync) ------- */
  useEffect(() => {
    const t = token
    if (!t) return

    const s = commSocket()
    void (async () => {
      // join (retry while the service wakes up)
      let joined = false
      for (let i = 0; i < 6 && !joined; i++) {
        joined = await new Promise<boolean>((res) => {
          const to = setTimeout(() => res(false), 2500)
          s.emit('mlink:join', { token: t, device: 'RedSec Mobile', kind }, (r: { ok?: boolean }) => {
            clearTimeout(to)
            res(!!r?.ok)
          })
        })
      }
      if (!joined) return
      s.emit('mlink:hello', { token: t, device: 'RedSec Mobile', kind })
      s.emit('mlink:sync-req', { token: t })
    })()

    const onSync = (data: { payload?: MLinkSyncPayload }) => {
      if (!data?.payload) return
      phoneSaveSync(data.payload)
      setSync(data.payload)
      setSyncAt(Date.now())
      setEvents(
        phoneAddEvent({ title: `Synced with ${data.payload.username || 'PC'}`, body: 'Recent chat & notifications mirrored into the Hub.', kind: 'system' }),
      )
    }
    const onPush = (data: { event?: { title?: string; body?: string; kind?: string } }) => {
      const ev = data?.event
      if (!ev?.title) return
      const k: 'chat' | 'system' = ev.kind === 'chat' ? 'chat' : 'system'
      setEvents(phoneAddEvent({ title: ev.title, body: ev.body, kind: k }))
    }
    s.on('mlink:sync', onSync)
    s.on('mlink:push', onPush)
    /* same-browser case (embedded VM in Mobile Link): the PC and this VM share
       one socket instance, so the relay can't answer — fill the snapshot from
       the local stores instead. A scanned phone gets its sync over the wire. */
    const fb = setTimeout(() => {
      const prev = phoneLoadSync()
      if (!prev || Date.now() - prev.at > 90_000) {
        const local = buildLocalSync()
        phoneSaveSync(local)
        setSync(local)
        setSyncAt(Date.now())
        setEvents(
          phoneAddEvent({ title: `Synced with ${local.username || 'PC'}`, body: 'Recent chat & notifications mirrored into the Hub.', kind: 'system' }),
        )
      }
    }, 5000)
    const ping = setInterval(() => {
      if (s.connected) s.emit('mlink:ping', { token: t, at: Date.now() })
    }, 20000)
    return () => {
      clearTimeout(fb)
      clearInterval(ping)
      s.off('mlink:sync', onSync)
      s.off('mlink:push', onPush)
      s.emit('mlink:leave')
    }
  }, [token, kind])

  /* ------- actions ------- */
  const openApp = useCallback((id: string) => {
    if (id.startsWith('mirror:')) {
      // a transformed PC app — opened straight as a mobile app
      setMirrorApp(id.slice(7))
      setApp('pcmirror')
    } else {
      setMirrorApp(null)
      setApp(id)
    }
    setFrames((f) => [...f.filter((x) => x !== id), id].slice(-8))
    setHubOpen(false)
    setQsOpen(false)
  }, [])

  const goHome = useCallback(() => {
    setApp(null)
    setHubOpen(false)
    setQsOpen(false)
  }, [])

  const hubEvent = useCallback((ev: { title: string; body?: string; kind: 'chat' | 'system' }) => {
    setEvents(phoneAddEvent(ev))
  }, [])

  const savePrefs = useCallback((p: Partial<PhonePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...p }
      phoneSavePrefs(next)
      return next
    })
  }, [])

  const pcLinked = !!sync && Date.now() - Math.max(syncAt, sync.at) < 90_000
  const owner = sync?.username || ''

  const ctx: MbCtx = useMemo(
    () => ({ openApp, goHome, hubEvent, token, pcLinked, owner, accent: prefs.accent }),
    [openApp, goHome, hubEvent, token, pcLinked, owner, prefs.accent],
  )

  /* ------- gestures ------- */
  const onPointerDown = (e: React.PointerEvent) => {
    gesture.current = { x: e.clientX, y: e.clientY }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current
    gesture.current = null
    if (!g) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    const rect = screenRef.current?.getBoundingClientRect()
    const h = rect?.height || SCREEN_H
    const startY = g.y - (rect?.top || 0)
    // bottom bezel swipe up → minimize / home
    if (dy < -34 && Math.abs(dx) < 60 && startY > h - 44) {
      if (app || hubOpen || qsOpen) goHome()
      return
    }
    // left edge swipe → Hub
    if (dx > 44 && Math.abs(dy) < 60 && g.x - (rect?.left || 0) < 26) {
      setHubOpen(true)
      setQsOpen(false)
      return
    }
    // top swipe down → quick settings
    if (dy > 40 && Math.abs(dx) < 60 && startY < 34) {
      setQsOpen(true)
      setHubOpen(false)
      return
    }
    // home grid horizontal paging (3 pages: core · tools · every OS app)
    if (!app && !hubOpen) {
      if (dx < -56 && Math.abs(dy) < 50) setPage((p) => Math.min(MB_PAGES - 1, p + 1))
      else if (dx > 56 && Math.abs(dy) < 50) setPage((p) => Math.max(0, p - 1))
    }
  }

  /* theme variables */
  const vars = prefs.theme === 'light'
    ? { '--mb-bg': '#f3f4f6', '--mb-bg2': '#ffffff', '--mb-card': '#ffffff', '--mb-card2': '#e5e7eb', '--mb-bar': '#fbfbfc', '--mb-text': '#16171b', '--mb-dim': '#6b7280', '--mb-accent': prefs.accent } as React.CSSProperties
    : { '--mb-bg': '#0a0b0e', '--mb-bg2': '#14151a', '--mb-card': '#1a1c22', '--mb-card2': '#262932', '--mb-bar': '#101116', '--mb-text': '#f3f4f6', '--mb-dim': '#9aa1ac', '--mb-accent': prefs.accent } as React.CSSProperties

  const unread = events.filter((ev) => ev.at > (prefs.hubReadAt || 0)).length

  /* the active app — a transformed PC app renders through the mobile mirror */
  const AppComp = app
    ? app === 'hub' ? MbHub
      : app === 'chat' ? MbChat
        : app === 'browser' ? MbBrowser
              : app === 'notes' ? MbNotes
                : app === 'calc' ? MbCalc
                  : app === 'wdt' ? MbWdt
                      : app === 'weather' ? MbWeather
                        : app === 'files' ? MbFiles
                          : app === 'settings' ? MbSettings
                            : app === 'camera' ? MbCamera
                              : app === 'gallery' ? MbGallery
                                : app === 'music' ? MbMusic
                                  : app === 'game2048' ? Mb2048
                                    : app === 'gaming' ? MbGaming
                                      : app === 'termx' ? MbTermX
                                        : app === 'pcmirror' ? PCMirror
                                          : null
    : null

  return (
    <MbContext.Provider value={ctx}>
      <div
        ref={screenRef}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        className="relative flex h-full w-full flex-col overflow-hidden select-none"
        style={{ ...vars, background: 'var(--mb-bg)', touchAction: 'pan-y' }}
      >
        {booting ? (
          <BootSplash accent={prefs.accent} />
        ) : !gateDone ? (
          <MbGate
            pin0={gatePin0}
            onLinked={(t) => {
              setToken(t)
              setGateDone(true)
            }}
            onSkip={() => {
              try {
                localStorage.setItem('redsec5.mobile.gateskip.v1', '1')
              } catch { /* noop */ }
              setGateDone(true)
            }}
          />
        ) : (
          <>
            {/* status bar */}
            <div
              className="relative z-30 flex h-6 flex-none items-center gap-1.5 px-3 text-[10px]"
              style={{ background: 'var(--mb-bar)', color: 'var(--mb-text)' }}
            >
              <span className="font-semibold tabular-nums">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              {unread > 0 && (
                <span className="flex items-center gap-0.5 rounded-full px-1.5" style={{ background: 'color-mix(in srgb, var(--mb-accent) 22%, transparent)', color: 'var(--mb-accent)' }}>
                  <Bell className="h-2.5 w-2.5" /> {unread}
                </span>
              )}
              {pcLinked && <span className="flex items-center gap-0.5" style={{ color: '#0ea5e9' }}><Link2 className="h-2.5 w-2.5" /> PC</span>}
              <span className="ml-auto flex items-center gap-1.5" style={{ color: 'var(--mb-dim)' }}>
                <Signal className="h-3 w-3" />
                <Wifi className="h-3 w-3" />
                <BatteryMedium className="h-3.5 w-3.5" />
                <span className="text-[9px]">87%</span>
              </span>
            </div>

            {/* content area */}
            <div className="relative min-h-0 flex-1">
              {/* HOME */}
              <div className={`absolute inset-0 flex flex-col overflow-hidden transition-transform duration-300 ${app || hubOpen ? 'scale-95 opacity-40' : 'scale-100 opacity-100'}`} style={{ background: 'var(--mb-bg)' }}>
                {/* active frames */}
                <div className="flex-none px-3 pt-2.5">
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {frames.length === 0 ? (
                      <div className="flex h-[92px] w-full items-center justify-center rounded-xl border border-dashed" style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 12%, transparent)' }}>
                        <span className="text-[9.5px]" style={{ color: 'var(--mb-dim)' }}>Active frames — minimized apps stay alive here</span>
                      </div>
                    ) : (
                      frames.map((fid) => {
                        const mirrorPc = fid.startsWith('mirror:') ? fid.slice(7) : null
                        const def = MB_ALL.get(fid)
                        const name = mirrorPc ? (APP_META[mirrorPc]?.name || mirrorPc) : (def?.name || fid)
                        const color = mirrorPc ? (APP_META[mirrorPc]?.color || '#64748b') : (def?.color || '#555')
                        return (
                          <div key={fid} className="group relative h-[92px] w-[76px] flex-none overflow-hidden rounded-xl shadow-md" style={{ background: `linear-gradient(150deg, ${color}33 0%, var(--mb-card) 60%)`, border: `1px solid ${color}55` }}>
                            <button type="button" onClick={() => openApp(fid)} className="flex h-full w-full flex-col items-center justify-center gap-1.5">
                              {mirrorPc ? (
                                <span className="flex h-8 w-8 items-center justify-center rounded-[10px]" style={{ background: `linear-gradient(150deg, ${color}dd 0%, ${color}88 100%)`, border: '1px solid rgba(255,255,255,0.14)' }}>
                                  <AppIcon appId={mirrorPc} size={20} />
                                </span>
                              ) : (
                                (() => { const Icon = def?.icon || LayoutGrid; return <Icon size={20} style={{ color: 'var(--mb-text)' }} /> })()
                              )}
                              <span className="max-w-full truncate px-1 text-[8.5px] font-semibold" style={{ color: 'var(--mb-text)' }}>{name}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setFrames((f) => f.filter((x) => x !== fid)) }}
                              aria-label={`Close ${name}`}
                              className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/45 text-white/80"
                            >
                              <X size={9} />
                            </button>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>

                {/* glance row: clock + hub preview */}
                <div className="flex flex-none items-stretch gap-2 px-3 pt-2">
                  <button
                    type="button"
                    onClick={() => openApp('wdt')}
                    className="flex flex-1 flex-col items-start justify-center rounded-2xl px-3.5 py-2.5"
                    style={{ background: 'var(--mb-card)' }}
                  >
                    <span className="text-[26px] font-extralight leading-none tabular-nums" style={{ color: 'var(--mb-text)' }}>
                      {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="mt-1 text-[9px]" style={{ color: 'var(--mb-dim)' }}>
                      {now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openApp('hub')}
                    className="relative flex w-[46%] flex-col justify-between rounded-2xl px-3 py-2.5 text-left"
                    style={{ background: `linear-gradient(140deg, color-mix(in srgb, var(--mb-accent) 30%, var(--mb-card)) 0%, var(--mb-card) 70%)` }}
                  >
                    <span className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider" style={{ color: 'var(--mb-accent)' }}>
                      <MessageSquare size={9} /> RedSec Hub
                    </span>
                    <span className="text-[10px] leading-tight" style={{ color: 'var(--mb-text)' }}>
                      {unread > 0 ? `${unread} unread update${unread > 1 ? 's' : ''}` : events[0]?.title || 'All caught up'}
                    </span>
                    {events[0] && !pcLinked && (
                      <span className="truncate text-[8px]" style={{ color: 'var(--mb-dim)' }}>{timeAgo(events[0].at)} ago</span>
                    )}
                    {unread > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full" style={{ background: 'var(--mb-accent)' }} />}
                  </button>
                </div>

                {/* app grid with paging — page 3 holds EVERY OS app transformed */}
                <div className="relative min-h-0 flex-1 px-2 pt-3">
                  <div className="flex h-full w-[300%] transition-transform duration-300" style={{ transform: `translateX(-${(page * 100) / MB_PAGES}%)` }}>
                    <AppGrid apps={MB_PAGE_1} onOpen={openApp} />
                    <AppGrid apps={MB_PAGE_2} onOpen={openApp} />
                    <PcAppGrid apps={MB_PAGE_3} onOpen={openApp} />
                  </div>
                  {/* page dots */}
                  <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5">
                    {Array.from({ length: MB_PAGES }).map((_, i) => (
                      <button key={i} type="button" onClick={() => setPage(i)} aria-label={`Page ${i + 1}`} className="h-1.5 rounded-full transition-all" style={{ width: page === i ? 14 : 6, background: page === i ? 'var(--mb-accent)' : 'var(--mb-card2)' }} />
                    ))}
                  </div>
                </div>
              </div>

              {/* APP */}
              {app && AppComp && (
                <div className="absolute inset-0 z-20 flex flex-col" style={{ background: 'var(--mb-bg)', animation: 'bbAppIn 220ms ease' }}>
                  {app === 'pcmirror' ? <PCMirror initialApp={mirrorApp} /> : <AppComp />}
                </div>
              )}

              {/* HUB overlay */}
              {hubOpen && (
                <div className="absolute inset-y-0 left-0 z-30 w-full shadow-2xl" style={{ animation: 'bbHubIn 200ms ease', background: 'var(--mb-bg)' }}>
                  <div className="relative h-full">
                    <MbHub />
                    <button
                      type="button"
                      onClick={() => setHubOpen(false)}
                      aria-label="Close hub"
                      className="absolute right-2 top-2 z-40 flex h-7 w-7 items-center justify-center rounded-full"
                      style={{ background: 'var(--mb-card2)', color: 'var(--mb-text)' }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              )}

              {/* QUICK SETTINGS */}
              {qsOpen && (
                <div className="absolute inset-0 z-40" onPointerDown={(e) => { if (e.target === e.currentTarget) setQsOpen(false) }}>
                  <div className="rounded-b-3xl border-b p-4 shadow-2xl" style={{ background: 'var(--mb-bar)', animation: 'bbQsIn 200ms ease' }}>
                    <div className="grid grid-cols-4 gap-2.5">
                      <QsTile icon={Wifi} label="Wi-Fi" on={true} accent={prefs.accent} onClick={() => {}} />
                      <QsTile icon={Bluetooth} label="Bluetooth" on={false} accent={prefs.accent} onClick={() => {}} />
                      <QsTile icon={pcLinked ? Link2 : Smartphone} label={pcLinked ? 'PC linked' : 'Link PC'} on={pcLinked} accent={prefs.accent} onClick={() => { setQsOpen(false); if (pcLinked) openApp('hub'); else setGateDone(false) }} />
                      <QsTile icon={Flashlight} label="Torch" on={false} accent={prefs.accent} onClick={() => {}} />
                      <QsTile icon={Vibrate} label="Silent" on={false} accent={prefs.accent} onClick={() => {}} />
                      <QsTile icon={Volume2} label="Sounds" on={true} accent={prefs.accent} onClick={() => {}} />
                      <QsTile icon={RotateCcw} label="Auto-rotate" on={true} accent={prefs.accent} onClick={() => {}} />
                      <QsTile icon={prefs.theme === 'dark' ? Moon : Sun} label={prefs.theme === 'dark' ? 'Dark' : 'Light'} on={true} accent={prefs.accent} onClick={() => savePrefs({ theme: prefs.theme === 'dark' ? 'light' : 'dark' })} />
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: 'var(--mb-dim)' }}>Accent</span>
                      {['#e4002b', '#ffffff', '#7c3aed', '#0ea5e9', '#0ea5e9', '#f59e0b'].map((c) => (
                        <button key={c} type="button" onClick={() => savePrefs({ accent: c })} aria-label={`Accent ${c}`} className="h-4 w-4 rounded-full border" style={{ background: c, borderColor: prefs.accent === c ? 'var(--mb-text)' : 'transparent' }} />
                      ))}
                    </div>
                    <div className="mt-2 text-center text-[8.5px]" style={{ color: 'var(--mb-dim)' }}>
                      swipe up from the bottom bezel to close · RedSec Mobile · RedSec
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* bottom bezel */}
            <div className="relative z-30 flex h-7 flex-none items-end justify-center pb-1" style={{ background: 'var(--mb-bar)' }}>
              <div className="flex items-center gap-1.5" style={{ color: 'var(--mb-dim)' }}>
                <ChevronUp size={10} className={app ? 'animate-pulse' : ''} />
                <span className="text-[7.5px] uppercase tracking-[0.25em]">RedSec</span>
              </div>
            </div>
          </>
        )}
      </div>
    </MbContext.Provider>
  )
}

/* ---------------- home grids ---------------- */

function AppGrid({ apps, onOpen }: { apps: MbAppDef[]; onOpen: (id: string) => void }) {
  return (
    <div className="grid w-1/3 grid-cols-4 content-start gap-x-1 gap-y-3 px-1.5">
      {apps.map((a) => (
        <button key={a.id} type="button" onClick={() => onOpen(a.id)} className="flex flex-col items-center gap-1.5 active:scale-95" style={{ transition: 'transform 120ms' }}>
          <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[14px] shadow-md" style={{ background: `linear-gradient(150deg, ${a.color}dd 0%, ${a.color}88 100%)`, border: '1px solid rgba(255,255,255,0.14)' }}>
            <a.icon size={24} className="text-white drop-shadow" />
          </span>
          <span className="max-w-full truncate px-0.5 text-[8.5px] font-medium" style={{ color: 'var(--mb-dim)' }}>{a.name}</span>
        </button>
      ))}
    </div>
  )
}

/** page 3 — every OS app with its real brand icon, launched as a mobile app */
function PcAppGrid({ apps, onOpen }: { apps: MbAppDef[]; onOpen: (id: string) => void }) {
  return (
    <div className="grid w-1/3 grid-cols-4 content-start gap-x-1 gap-y-3 px-1.5">
      {apps.map((a) => {
        const pcId = a.id.startsWith('mirror:') ? a.id.slice(7) : a.id
        return (
          <button key={a.id} type="button" onClick={() => onOpen(a.id)} className="flex flex-col items-center gap-1.5 active:scale-95" style={{ transition: 'transform 120ms' }}>
            <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[14px] shadow-md" style={{ background: `linear-gradient(150deg, ${a.color}dd 0%, ${a.color}88 100%)`, border: '1px solid rgba(255,255,255,0.14)' }}>
              <AppIcon appId={pcId} size={26} />
            </span>
            <span className="max-w-full truncate px-0.5 text-[8.5px] font-medium" style={{ color: 'var(--mb-dim)' }}>{a.name}</span>
          </button>
        )
      })}
    </div>
  )
}

/* ---------------- quick settings tile ---------------- */

function QsTile({ icon: Icon, label, on, accent, onClick }: { icon: React.ComponentType<{ size?: number | string; style?: React.CSSProperties }>; label: string; on: boolean; accent: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-center gap-1.5 rounded-2xl py-2.5" style={{ background: on ? `color-mix(in srgb, ${accent} 24%, transparent)` : 'var(--mb-card)' }}>
      <Icon size={16} style={{ color: on ? accent : 'var(--mb-dim)' }} />
      <span className="max-w-full truncate px-1 text-[8px] font-medium" style={{ color: 'var(--mb-text)' }}>{label}</span>
    </button>
  )
}

/* ---------------- boot splash ---------------- */

function BootSplash({ accent }: { accent: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-black">
      {/* RedSec glyph: 7 silver dots */}
      <div className="grid grid-cols-2 gap-1.5">
        <span className="h-3.5 w-3.5 rounded-full bg-slate-300" />
        <span className="h-3.5 w-3.5 rounded-full bg-slate-300" />
        <span className="h-3.5 w-3.5 rounded-full bg-slate-300" />
        <span className="h-3.5 w-3.5 rounded-full bg-slate-300" />
        <span className="col-span-2 ml-[25%] h-3.5 w-3.5 rounded-full" style={{ background: accent }} />
      </div>
      <div className="mt-5 text-[19px] font-light tracking-[0.28em] text-white/90">RedSec</div>
      <div className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.42em] text-white/40">RedSec Mobile</div>
      <div className="mt-8 h-5 w-5 animate-spin rounded-full border-2 border-white/15 border-t-white/70" />
      <div className="absolute bottom-8 text-[8px] uppercase tracking-[0.3em] text-white/25">RedSec core · RedSec Mobile OS</div>
    </div>
  )
}

/* ---------------- entry gate ----------------
   Mobile Link no longer exists inside the phone. This gate is how a phone
   enters the mobile apps: scan the QR shown in Mobile Link on the PC (the
   QR lands here already paired) or type the same 6-digit code — the PC
   hands this phone the link over the relay and the whole web OS becomes
   workable mobile apps. A phone without any PC can continue locally. */

function MbGate({ pin0, onLinked, onSkip }: { pin0: string; onLinked: (token: string) => void; onSkip: () => void }) {
  const [pin, setPin] = useState(pin0)
  const [busy, setBusy] = useState(false)
  const [okFlash, setOkFlash] = useState(false)
  const [msg, setMsg] = useState('')
  const autoTried = useRef(false)

  const claim = useCallback(
    (code: string) => {
      const c = code.replace(/\D/g, '').slice(0, 6)
      if (!/^\d{6}$/.test(c)) {
        setMsg('Enter the 6-digit code shown in Mobile Link on your PC.')
        return
      }
      setBusy(true)
      setMsg('Contacting your PC…')
      try {
        const s = commSocket()
        const onGrant = (data: { token?: string }) => {
          if (!data?.token) return
          s.off('mlink:grant', onGrant)
          phoneSaveToken(data.token)
          setOkFlash(true)
          setMsg('')
          setTimeout(() => onLinked(data.token!), 900)
        }
        s.on('mlink:grant', onGrant)
        s.emit('mlink:claim', { pin: c, device: 'RedSec Mobile' })
        setTimeout(() => {
          setBusy(false)
          setMsg((m) =>
            m === 'Contacting your PC…'
              ? 'No PC answered. Open Mobile Link on your PC and compare the 6-digit code — or continue without a PC.'
              : m,
          )
        }, 8000)
      } catch {
        setBusy(false)
        setMsg('The link service is unreachable right now.')
      }
    },
    [onLinked],
  )

  /* a 6-digit code in the URL claims itself (deferred so the gate paints first) */
  useEffect(() => {
    if (autoTried.current) return
    autoTried.current = true
    if (!/^\d{6}$/.test(pin0)) return
    const t = setTimeout(() => claim(pin0), 60)
    return () => clearTimeout(t)
  }, [pin0, claim])

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-black px-6 text-center">
      <div className="grid grid-cols-2 gap-1.5">
        <span className="h-3 w-3 rounded-full bg-slate-300" />
        <span className="h-3 w-3 rounded-full bg-slate-300" />
        <span className="h-3 w-3 rounded-full bg-slate-300" />
        <span className="h-3 w-3 rounded-full bg-slate-300" />
        <span className="col-span-2 ml-[25%] h-3 w-3 rounded-full bg-rose-500" />
      </div>
      <div className="mt-4 text-[15px] font-light tracking-[0.3em] text-white/90">RedSec Mobile</div>
      <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.4em] text-white/35">entry · enter the mobile apps</div>

      <div className="mt-7 w-full max-w-[280px] rounded-2xl border border-white/10 bg-white/[0.04] p-4">
        <div className="flex items-center justify-center gap-2 text-[11px] font-semibold text-white/85">
          <QrCode className="h-4 w-4 text-rose-400" /> Scan the QR in Mobile Link
        </div>
        <p className="mt-1.5 text-[9.5px] leading-relaxed text-white/45">
          On the PC, open Mobile Link and point this phone&apos;s camera at the pairing QR — the whole OS becomes mobile apps instantly.
        </p>

        <div className="my-3 flex items-center gap-2">
          <span className="h-px flex-1 bg-white/10" />
          <span className="text-[8.5px] font-bold uppercase tracking-[0.25em] text-white/30">or type the code</span>
          <span className="h-px flex-1 bg-white/10" />
        </div>

        <div className="flex items-center justify-center gap-2 text-[10px] text-white/50">
          <KeyRound className="h-3.5 w-3.5 text-white/40" /> 6-digit code · shown next to the QR
        </div>
        <input
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label="6-digit Mobile Link code"
          placeholder="000000"
          className="mx-auto mt-2 h-11 w-44 rounded-xl border border-white/15 bg-black/60 text-center font-mono text-lg tracking-[0.35em] text-white outline-none focus:border-rose-400/60"
        />
        <button
          type="button"
          disabled={busy || pin.length !== 6}
          onClick={() => claim(pin)}
          className="mx-auto mt-2.5 flex h-10 w-44 items-center justify-center gap-2 rounded-xl bg-rose-600 text-[12px] font-bold text-white hover:bg-rose-500 disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : okFlash ? <Link2 className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
          {okFlash ? 'Linked — entering…' : busy ? 'Contacting…' : 'Enter the mobile OS'}
        </button>
        {msg && <div className="mt-2 text-[9.5px] leading-snug text-rose-300/90">{msg}</div>}
      </div>

      <button
        type="button"
        onClick={onSkip}
        className="mt-5 text-[10px] font-semibold text-white/40 underline-offset-2 hover:text-white/70 hover:underline"
      >
        Continue without a PC →
      </button>
      <div className="mt-6 text-[8px] uppercase tracking-[0.3em] text-white/20">every OS app · workable mobile apps</div>
    </div>
  )
}
