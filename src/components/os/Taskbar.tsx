// REDSEC v5.0 — Taskbar: start menu, pinned/running apps, tray, widgets, notifications
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Search, Power, PowerOff, RotateCw, Wifi, WifiOff, Bluetooth, BluetoothOff, Plane, Moon, Sun, Share2,
  Volume2, VolumeX, SunMedium, Battery, BatteryCharging, Bell, BellOff, Settings as SettingsIcon, LayoutGrid,
  Home, ChevronRight, X, Pin, PinOff, Gauge, Plus, Calendar as CalendarIcon, Command, Lock, Clipboard as ClipIcon, Play,
  Columns3, SlidersHorizontal, Sparkles, Headphones, Volume1, BellRing, Maximize, Minimize,
  Star, Globe, Palette, Music, Gamepad2, Code2, FileText, FolderOpen, MessageSquare,
} from 'lucide-react'
import { useOS, APP_META, openCtx, MENU_HIDDEN } from '@/lib/os/store'
import { panelPx, panelAnchorStyle, type TaskbarThemeId, type TaskbarPos, type PanelAnchor, type PanelIndicatorPos, type PanelIndicatorStyle, type PanelClickAction, TB_SIDE } from '@/lib/os/types'
import { V7_CHANGELOG } from '@/lib/os/redsec'
import { neuralRankOrder, neuralSnapshot, NEURAL_MODEL } from '@/lib/os/neural'
import type { WinState } from '@/lib/os/types'
import { fs, fmtSize } from '@/lib/os/fs'
import { pickSkinImage, pickColor, useSkinUrl } from '@/lib/os/skin'
import { toggleFullscreen } from '@/lib/os/fullscreen'
import { AppIcon } from './AppIcon'
import { ChromeLauncher } from './ChromeLauncher'
import { useClock } from './apps/_shared'
import { WinThumb } from './WinThumb'

/* ---------------- Start Menu ---------------- */
function timeAgo(at: number): string {
  const s = Math.floor((Date.now() - at) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`
  return `${Math.floor(s / 86400)} d ago`
}

/* Task 55 — the taskbar lock button respects Developer Options: while the
   handshake is ON the screen lock stays unlocked and a throttled toast
   explains it; otherwise it locks exactly like L / Win+L. */
let tbLockToastAt = 0
function taskbarLock() {
  const st = useOS.getState()
  if (st.devMode) {
    if (Date.now() - tbLockToastAt > 3000) {
      tbLockToastAt = Date.now()
      st.notify({
        title: 'Screen lock is unlocked',
        body: 'Developer Options keep the OS unlocked — turn them off in Settings › Developer options to restore the lock.',
        kind: 'info',
        emoji: '🧑‍💻',
      })
    }
    return
  }
  st.set({ startOpen: false, locked: true })
}

/* Start-menu user chip — avatar (profile photo from Settings → Security) + username.
   Click → Settings → Security (where the photo is managed). */
function StartMenuUserChip() {
  const { set, openApp, username, profilePhoto } = useOS()
  const imgUrl = useSkinUrl(profilePhoto)
  return (
    <button
      onClick={() => {
        set({ startOpen: false })
        openApp('settings', { section: 'security' })
      }}
      title="Your account — Settings → Security"
      className="flex h-8 items-center gap-2 rounded-lg pl-1 pr-2 text-slate-300 hover:bg-white/10"
    >
      {imgUrl ? (
        <img src={imgUrl} alt={username || 'Profile'} className="h-6 w-6 rounded-full object-cover ring-1 ring-white/20" draggable={false} />
      ) : (
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-teal-600 text-[10px] font-bold text-white">
          {(username || 'U').slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="max-w-[110px] truncate text-xs font-medium">{username}</span>
    </button>
  )
}

/* where floating panels (start menu / search / widgets) dock given the taskbar position
   sideW: Dash to Panel custom vertical-dock width */
/* Task 76 — hex (#rrggbb) → rgba() with alpha 0..1, for the bg-opacity override */
function hexA(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.min(1, Math.max(0, alpha))})`
}

/* ---------------- Start menu user chip… (see StartMenuUserChip) ---------------- */

/* Task 76 — shared dock geometry for every floating sub-panel (start/search/widgets):
   honors Dash to Panel thickness, vertical-dock width and the shortened-panel anchor */
function usePanelDock(): React.CSSProperties {
  const pb = useOS((s) => panelPx(s.taskbarTheme, s.panelSize, s.panelThickness)) + 4
  const pos = useOS((s) => s.taskbarPos)
  const sideW = useOS((s) => (s.taskbarPos === 'left' || s.taskbarPos === 'right') && typeof s.panelThickness === 'number' && s.panelThickness >= 24 ? s.panelThickness : TB_SIDE)
  const anchor = useOS((s) => s.panelAnchor)
  return panelAnchorStyle(pos, pb, sideW, pos === 'left' || pos === 'right' ? 'center' : anchor)
}

function StartMenu() {
  const { startOpen, set, openApp, taskbarPinned, togglePin, installedApps, shutdown, restart, recentApps, addDesktopItem, removeDesktopItem, desktopItems } = useOS()
  const dockStyle = usePanelDock()
  const startBarColor = useOS((s) => s.startBarColor)
  const [q, setQ] = useState('')
  const [v6Dismissed, setV6Dismissed] = useState(false)
  const [neuralTick, setNeuralTick] = useState(0)
  /* REDSEC 6.0 — the Neural Core re-ranks the Start grid from real usage;
     neuralTick re-reads the snapshot every time the menu opens */
  useEffect(() => {
    if (startOpen) setNeuralTick((t) => t + 1)
  }, [startOpen])
  const allApps = useMemo(() => {
    const builtIn = Object.entries(APP_META).filter(([id]) => !MENU_HIDDEN.has(id)).map(([id, m]) => ({ id, name: m.name, color: m.color, inst: false as const }))
    const installed = installedApps.filter((a) => a.status === 'installed').map((a) => ({ id: `inst:${a.id}`, name: a.name, color: a.color || '#14b8a6', inst: true as const }))
    const merged = [...installed, ...builtIn].filter((a) => a.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name))
    void neuralTick
    return neuralRankOrder(merged, (a) => a.id)
  }, [installedApps, q, neuralTick])
  const recommended = useMemo(
    () =>
      recentApps
        .map((r) => ({
          ...r,
          name: r.appId.startsWith('inst:')
            ? installedApps.find((a) => a.id === r.appId.slice(5))?.name || 'App'
            : APP_META[r.appId.split(':')[0]]?.name || r.appId,
        }))
        .slice(0, 4),
    [recentApps, installedApps]
  )
  if (!startOpen) return null

  return (
    <div
      data-start-menu
      className="fixed left-2 z-[9000] flex max-h-[74vh] w-[560px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#131826]/97 shadow-2xl shadow-black/70 backdrop-blur-xl animate-[slideUp_0.18s_ease]"
      style={{ ...dockStyle, ...(startBarColor ? { background: startBarColor } : {}) }}
    >
      <div className="flex items-center gap-2 border-b border-white/8 px-4 py-3">
        <Search className="h-4 w-4 text-slate-500" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search apps, tools & files…"
          className="w-full bg-transparent text-sm text-slate-200 outline-none placeholder:text-slate-600"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto os-scroll px-3 pb-5 pt-3">
        {!q && !v6Dismissed && (
          <div className="mb-3 rounded-xl border border-sky-500/25 bg-gradient-to-br from-sky-950/60 via-[#0a1424] to-[#101826] p-3">
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-sky-600/90 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">7.0</span>
              <span className="text-[12.5px] font-semibold text-sky-200">What's new in REDSEC v7.0 — Black Sea</span>
              <button
                onClick={() => setV6Dismissed(true)}
                title="Dismiss"
                className="ml-auto flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-white/10 hover:text-slate-300"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <ul className="mt-2 space-y-1">
              {V7_CHANGELOG.slice(0, 3).map((line) => (
                <li key={line} className="flex items-start gap-1.5 text-[10.5px] leading-snug text-slate-400">
                  <span className="mt-1 h-1 w-1 flex-none rounded-full bg-sky-400" />
                  {line}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="flex items-center gap-1 rounded-lg border border-sky-400/25 bg-sky-500/10 px-2 py-1 text-[10px] font-medium text-sky-300">
                <Sparkles className="h-3 w-3" /> {NEURAL_MODEL} · {neuralSnapshot().activations} neural activations
              </span>
              <button
                onClick={() => openApp('appstore')}
                className="rounded-lg bg-sky-600/80 px-2.5 py-1 text-[10.5px] font-medium text-white transition-colors hover:bg-sky-500"
              >
                Explore App Store
              </button>
              <button
                onClick={() => openApp('terminal', { command: 'changelog' })}
                className="rounded-lg border border-white/12 px-2.5 py-1 text-[10.5px] text-slate-300 transition-colors hover:bg-white/8"
              >
                Full changelog
              </button>
            </div>
          </div>
        )}
        {!q && recommended.length > 0 && (
          <div className="mb-3">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Recommended</span>
              <Sparkles className="h-3 w-3 text-sky-400/70" />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {recommended.map((r) => (
                <button
                  key={r.appId}
                  onClick={() => openApp(r.appId)}
                  className="group flex items-center gap-2.5 rounded-xl border border-transparent px-2.5 py-2 text-left transition-all hover:border-white/10 hover:bg-white/6"
                >
                  <AppIcon appId={r.appId} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] font-medium text-slate-200">{r.name}</span>
                    <span className="block text-[9.5px] text-slate-500">Recently opened · {timeAgo(r.at)}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="mx-1 mt-3 h-px bg-white/6" />
          </div>
        )}
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{q ? 'Results' : 'All apps'}</span>
          <span className="text-[11px] text-slate-600">{allApps.length} apps</span>
        </div>
        <div className="grid grid-cols-4 gap-1 sm:grid-cols-5">
          {allApps.map((a) => (
            <button
              key={a.id}
              onClick={() => openApp(a.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                /* Task 39 — desktop toggle; same auto-row placement as installDesktopApp */
                const deskItem = desktopItems.find((d) => d.type === 'app' && d.appId === a.id)
                const maxRow = Math.max(-1, ...desktopItems.filter((i) => i.x < 140).map((i) => Math.round((i.y - 24) / 100)))
                openCtx(e.clientX, e.clientY, [
                  { label: taskbarPinned.includes(a.id) ? 'Unpin from taskbar' : 'Pin to taskbar', icon: '📌', onClick: () => togglePin(a.id) },
                  { label: 'Open', icon: '🚀', onClick: () => openApp(a.id) },
                  deskItem
                    ? { label: 'Remove from desktop', icon: '🧹', onClick: () => removeDesktopItem(deskItem.id) }
                    : { label: 'Add to desktop', icon: '🖥️', onClick: () => addDesktopItem({ id: `desk_app_${a.id}`, type: 'app' as const, appId: a.id, label: a.name, x: 24, y: 24 + (maxRow + 1) * 100 }) },
                ])
              }}
              className="flex flex-col items-center gap-1.5 rounded-xl p-2.5 transition-colors hover:bg-white/8"
            >
              <AppIcon appId={a.id} size={36} />
              <span className="line-clamp-2 text-center text-[10.5px] leading-tight text-slate-300">{a.name}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-white/8 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-teal-600 text-xs font-bold text-white ring-2 ring-sky-400/40">
            {(useOS.getState().username || 'U').slice(0, 1).toUpperCase()}
          </div>
          <span className="text-xs font-medium text-slate-300">{useOS.getState().username}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => set({ startOpen: false, runOpen: true })}
            title="Run (Win+R)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            <Play className="h-4 w-4" />
          </button>
          <button
            onClick={() => set({ startOpen: false, clipOpen: true })}
            title="Clipboard history (Win+V)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            <ClipIcon className="h-4 w-4" />
          </button>
          <button
            onClick={() => set({ startOpen: false, emojiOpen: true })}
            title="Emoji panel (Win+.)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            <span className="text-sm leading-none">😀</span>
          </button>
          <button
            onClick={() => {
              set({ startOpen: false })
              window.dispatchEvent(new Event('os-region-shot'))
            }}
            title="Region snip (Win+Shift+S)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            <span className="text-sm leading-none">✂️</span>
          </button>
          <button
            onClick={() => {
              set({ startOpen: false })
              window.dispatchEvent(new Event('os-quick-notes'))
            }}
            title="Quick notes (Win+N)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            <span className="text-sm leading-none">📝</span>
          </button>
          <button
            onClick={() => {
              set({ startOpen: false, taskViewOpen: true })
            }}
            title="Task View — virtual desktops (Win+Tab)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            <span className="text-sm leading-none">🗂️</span>
          </button>
          <span className="mx-0.5 h-5 w-px bg-white/10" />
          {/* profile chip — shows the personal photo (Settings → Security) + username */}
          <StartMenuUserChip />
          <button
            onClick={taskbarLock}
            title="Lock (L or Win+L)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-slate-200"
          >
            <Lock className="h-4 w-4" />
          </button>
          <button onClick={restart} title="Restart" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-slate-200">
            <RotateCw className="h-4 w-4" />
          </button>
          <button onClick={shutdown} title="Shut down" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/20 hover:text-rose-300">
            <PowerOff className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- LXQt start menu (copy of the LXQt main menu: filter · categories · apps · leave bar) ---------------- */
const LXQT_CATEGORIES: Array<{ id: string; name: string; icon: React.ComponentType<{ className?: string }>; apps: string[] }> = [
  { id: 'fav', name: 'Favorites', icon: Star, apps: [] },
  { id: 'internet', name: 'Internet', icon: Globe, apps: ['browser', 'youtube', 'mirror', 'map', 'news', 'weather'] },
  { id: 'comm', name: 'Communication', icon: MessageSquare, apps: ['chat'] },
  { id: 'accessories', name: 'Accessories', icon: FolderOpen, apps: ['filemanager', 'terminal', 'dictionary', 'kalkulator', 'wdt', 'notes', 'bin'] },
  { id: 'office', name: 'Office', icon: FileText, apps: ['word', 'sheet', 'presentation', 'pdfviewer'] },
  { id: 'graphics', name: 'Graphics', icon: Palette, apps: ['paint', 'photoeditor', 'svr'] },
  { id: 'multimedia', name: 'Multimedia', icon: Music, apps: ['songs', 'camera'] },
  { id: 'games', name: 'Games', icon: Gamepad2, apps: ['gaming', 'game2048'] },
  { id: 'development', name: 'Development', icon: Code2, apps: ['onecompiler'] },
  { id: 'system', name: 'System', icon: SettingsIcon, apps: ['settings', 'appstore', 'provide', 'shield', 'gpu'] },
  { id: 'other', name: 'Other', icon: LayoutGrid, apps: [] },
]

/* the LXQt logo mouse, redrawn as inline SVG */
function LxqtMouseLogo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="lxqt-mouse-g" x1="12" y1="2.5" x2="12" y2="21.5" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#b4dc82" />
          <stop offset="1" stopColor="#6da535" />
        </linearGradient>
      </defs>
      {/* mouse body */}
      <path d="M12 2.5c-3.6 0-6 2.6-6 6.2v6.6c0 3.6 2.4 6.2 6 6.2s6-2.6 6-6.2V8.7c0-3.6-2.4-6.2-6-6.2Z" fill="url(#lxqt-mouse-g)" />
      {/* upper button housing */}
      <path d="M12 2.5c-3.6 0-6 2.6-6 6.2v1.2h12V8.7c0-3.6-2.4-6.2-6-6.2Z" fill="#d9edb4" opacity="0.9" />
      {/* button split */}
      <path d="M12 2.5v7.4" stroke="#40601f" strokeWidth="0.9" />
      {/* scroll wheel */}
      <rect x="11.15" y="4.3" width="1.7" height="3.9" rx="0.85" fill="#334d19" />
    </svg>
  )
}

function LxqtStartMenu() {
  const { startOpen, set, openApp, taskbarPinned, togglePin, installedApps, shutdown, restart, addDesktopItem, removeDesktopItem, desktopItems } = useOS()
  const dockStyle = usePanelDock()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('fav')

  useEffect(() => {
    if (!startOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set({ startOpen: false })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [startOpen, set])

  const searching = q.trim().length > 0
  const filtered = useMemo(() => {
    const nameOf = (id: string) =>
      id.startsWith('inst:') ? installedApps.find((a) => a.id === id.slice(5))?.name || 'App' : APP_META[id]?.name || id
    if (searching) {
      const builtIn = Object.entries(APP_META).filter(([id]) => !MENU_HIDDEN.has(id)).map(([id, m]) => ({ id, name: m.name }))
      const installed = installedApps.filter((a) => a.status === 'installed').map((a) => ({ id: `inst:${a.id}`, name: a.name }))
      return [...installed, ...builtIn]
        .filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name))
    }
    if (cat === 'fav') {
      return taskbarPinned
        .filter((p) => !p.startsWith('inst:') || installedApps.some((a) => a.id === p.slice(5) && a.status === 'installed'))
        .map((id) => ({ id, name: nameOf(id) }))
    }
    if (cat === 'other') {
      return installedApps.filter((a) => a.status === 'installed').map((a) => ({ id: `inst:${a.id}`, name: a.name }))
    }
    const c = LXQT_CATEGORIES.find((x) => x.id === cat)
    return (c?.apps || []).map((id) => ({ id, name: APP_META[id]?.name || id }))
  }, [q, searching, cat, installedApps, taskbarPinned])

  if (!startOpen) return null

  const categories = LXQT_CATEGORIES.map((c) =>
    c.id === 'fav'
      ? { ...c, apps: taskbarPinned }
      : c.id === 'other'
        ? { ...c, apps: installedApps.filter((a) => a.status === 'installed').map((a) => `inst:${a.id}`) }
        : c
  )
  const catCount = (id: string) => categories.find((c) => c.id === id)?.apps.length || 0
  const activeCat = categories.find((c) => c.id === cat)
  const lxqtIconBtn = 'flex h-7 w-7 items-center justify-center rounded-[3px] text-[#b9bfc6] transition-colors hover:bg-white/[0.12] hover:text-white'

  return (
    <div data-start-menu className="fixed left-2 z-[9000] flex w-[660px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-[6px] border border-[#454a50] bg-[#24272b] shadow-2xl shadow-black/70 animate-[slideUp_0.16s_ease]" style={dockStyle}>
      {/* filter bar — the LXQt main-menu search field */}
      <div className="flex items-center gap-2 border-b border-black/50 bg-[#1d2125] px-2.5 py-2">
        <LxqtMouseLogo size={17} />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtered.length > 0) {
              openApp(filtered[0].id)
              set({ startOpen: false })
            }
          }}
          placeholder="Filter applications…"
          aria-label="Filter applications"
          className="h-[26px] w-full rounded-[3px] border border-black/55 bg-[#15181b] px-2 text-[12.5px] text-slate-200 shadow-[inset_0_1px_2px_rgba(0,0,0,0.5)] outline-none placeholder:text-[#6f7780] focus:border-[#86be43]/80"
        />
        <button onClick={() => set({ startOpen: false })} title="Close" aria-label="Close menu" className={lxqtIconBtn}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex min-h-[336px] max-h-[60vh]">
        {/* categories column */}
        <div className="w-[186px] flex-none overflow-y-auto os-scroll border-r border-black/50 bg-[#1d2125] py-1">
          {categories.map((c) => {
            const selected = !searching && cat === c.id
            return (
              <button
                key={c.id}
                onMouseEnter={() => setCat(c.id)}
                onClick={() => setCat(c.id)}
                aria-pressed={selected}
                className={`flex w-full items-center gap-2 px-2.5 py-[7px] text-left text-[12.5px] transition-colors ${
                  selected ? 'bg-[#86be43]/[0.28] text-white' : 'text-[#c6cbd1] hover:bg-white/[0.07]'
                }`}
              >
                <c.icon className={`h-4 w-4 flex-none ${selected ? 'text-[#b4dc82]' : 'text-[#9fb37f]'}`} />
                <span className="flex-1 truncate">{c.name}</span>
                <span className="text-[10px] tabular-nums text-[#767e87]">{catCount(c.id)}</span>
              </button>
            )
          })}
        </div>

        {/* application list */}
        <div className="min-w-0 flex-1 overflow-y-auto os-scroll py-1">
          <div className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#848c95]">
            {searching ? `Search — ${filtered.length} result${filtered.length === 1 ? '' : 's'}` : activeCat?.name}
          </div>
          {filtered.length === 0 && (
            <div className="px-3 py-8 text-center text-[11.5px] text-[#767e87]">
              {searching ? <>No applications match “{q.trim()}”</> : <>Nothing here yet</>}
            </div>
          )}
          {filtered.map((a) => (
            <button
              key={a.id}
              onClick={() => openApp(a.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                const deskItem = desktopItems.find((d) => d.type === 'app' && d.appId === a.id)
                const maxRow = Math.max(-1, ...desktopItems.filter((i) => i.x < 140).map((i) => Math.round((i.y - 24) / 100)))
                openCtx(e.clientX, e.clientY, [
                  { label: taskbarPinned.includes(a.id) ? 'Unpin from taskbar' : 'Pin to taskbar', icon: '📌', onClick: () => togglePin(a.id) },
                  { label: 'Open', icon: '🚀', onClick: () => openApp(a.id) },
                  deskItem
                    ? { label: 'Remove from desktop', icon: '🧹', onClick: () => removeDesktopItem(deskItem.id) }
                    : { label: 'Add to desktop', icon: '🖥️', onClick: () => addDesktopItem({ id: `desk_app_${a.id}`, type: 'app' as const, appId: a.id, label: a.name, x: 24, y: 24 + (maxRow + 1) * 100 }) },
                ])
              }}
              className="flex w-full items-center gap-2.5 px-2.5 py-[6px] text-left transition-colors hover:bg-white/[0.09]"
            >
              <AppIcon appId={a.id} size={20} />
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#dde1e5]">{a.name}</span>
              {taskbarPinned.includes(a.id) && <Pin className="h-3 w-3 flex-none text-[#86be43]/80" />}
            </button>
          ))}
          {searching && filtered.length > 0 && (
            <button
              onClick={() => {
                openApp('browser', { search: q.trim() })
                set({ startOpen: false })
              }}
              className="mt-1 flex w-full items-center gap-2.5 border-t border-black/35 px-2.5 py-[7px] text-left transition-colors hover:bg-white/[0.07]"
            >
              <Search className="h-4 w-4 flex-none text-[#b4dc82]" />
              <span className="text-[12px] text-[#b9bfc6]">Search the web for “{q.trim()}”</span>
            </button>
          )}
        </div>
      </div>

      {/* leave bar */}
      <div className="flex items-center justify-between border-t border-black/50 bg-[#1d2125] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-gradient-to-br from-[#8ec652] to-[#5d8f2c] text-[11px] font-bold text-white">
            {(useOS.getState().username || 'U').slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11.5px] font-medium leading-tight text-[#dde1e5]">{useOS.getState().username}</span>
            <span className="block truncate text-[9.5px] leading-tight text-[#767e87]">REDSEC v7.0 · Black Sea</span>
          </span>
        </div>
        <div className="flex flex-none items-center gap-0.5">
          <button onClick={() => set({ startOpen: false, runOpen: true })} title="Run (Win+R)" className={lxqtIconBtn}><Play className="h-3.5 w-3.5" /></button>
          <button onClick={() => set({ startOpen: false, clipOpen: true })} title="Clipboard history (Win+V)" className={lxqtIconBtn}><ClipIcon className="h-3.5 w-3.5" /></button>
          <button
            onClick={() => {
              set({ startOpen: false })
              window.dispatchEvent(new Event('os-region-shot'))
            }}
            title="Region snip (Win+Shift+S)"
            className={lxqtIconBtn}
          >
            <span className="text-[13px] leading-none">✂️</span>
          </button>
          <button onClick={() => set({ startOpen: false, taskViewOpen: true })} title="Task View (Win+Tab)" className={lxqtIconBtn}><Columns3 className="h-3.5 w-3.5" /></button>
          <span className="mx-1 h-5 w-px bg-white/10" />
          <button onClick={taskbarLock} title="Lock (L or Win+L)" className={lxqtIconBtn}><Lock className="h-3.5 w-3.5" /></button>
          <button onClick={restart} title="Restart" className={lxqtIconBtn}><RotateCw className="h-3.5 w-3.5" /></button>
          <button onClick={shutdown} title="Leave — shut down" className={`${lxqtIconBtn} hover:bg-rose-500/25 hover:text-rose-300`}><PowerOff className="h-3.5 w-3.5" /></button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Search panel ---------------- */
function SearchPanel() {
  const { searchOpen, set, openApp, installedApps } = useOS()
  /* search always centers on the panel edge — ignore the shortened-panel anchor */
  const pb = useOS((s) => panelPx(s.taskbarTheme, s.panelSize, s.panelThickness)) + 4
  const searchPos = useOS((s) => s.taskbarPos)
  const searchSideW = useOS((s) => (s.taskbarPos === 'left' || s.taskbarPos === 'right') && typeof s.panelThickness === 'number' && s.panelThickness >= 24 ? s.panelThickness : TB_SIDE)
  const [q, setQ] = useState('')
  if (!searchOpen) return null
  const apps = Object.entries(APP_META)
    .filter(([id, m]) => !MENU_HIDDEN.has(id) && m.name.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 6)
  const installed = installedApps.filter((a) => a.status === 'installed' && a.name.toLowerCase().includes(q.toLowerCase())).slice(0, 4)
  const fileHits = q.length > 1 ? fs.search(q).slice(0, 6) : []
  const fileIcon = (mime?: string, kind?: unknown, name?: string) => {
    if (kind === 'photo' || mime?.startsWith('image/')) return '🖼️'
    if (kind === 'video' || mime?.startsWith('video/')) return '🎬'
    if (mime === 'application/pdf' || name?.endsWith('.pdf')) return '📕'
    if (mime?.startsWith('audio/') || name?.endsWith('.mp3')) return '🎵'
    return '📄'
  }

  return (
    <div className="fixed left-1/2 z-[9000] w-[620px] max-w-[calc(100vw-16px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-white/12 bg-[#131826]/97 shadow-2xl backdrop-blur-xl animate-[slideUp_0.18s_ease]" style={panelAnchorStyle(searchPos, pb, searchSideW, 'center')}>
      <div className="flex items-center gap-2.5 border-b border-white/8 px-4 py-3.5">
        <Search className="h-4 w-4 text-sky-400" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (q.trim()) openApp('browser', { search: q.trim() })
              set({ searchOpen: false })
            }
          }}
          placeholder="Search apps, files & the web…"
          className="w-full bg-transparent text-sm text-slate-200 outline-none placeholder:text-slate-600"
        />
        <kbd className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-slate-500">Enter → web</kbd>
      </div>
      <div className="max-h-80 overflow-y-auto os-scroll p-2">
        {(apps.length > 0 || installed.length > 0) && (
          <div className="mb-1 px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Apps</div>
        )}
        {installed.map((a) => (
          <button key={a.id} onClick={() => { openApp(`inst:${a.id}`); set({ searchOpen: false }) }} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/8">
            <AppIcon appId={`inst:${a.id}`} size={26} />
            <span className="text-sm text-slate-200">{a.name}</span>
            <span className="ml-auto text-[10px] text-slate-600">Installed</span>
          </button>
        ))}
        {apps.map(([id, m]) => (
          <button key={id} onClick={() => { openApp(id); set({ searchOpen: false }) }} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/8">
            <AppIcon appId={id} size={26} />
            <span className="text-sm text-slate-200">{m.name}</span>
            <span className="ml-auto text-[10px] text-slate-600">System app</span>
          </button>
        ))}
        {fileHits.length > 0 && (
          <div className="mb-1 mt-2 px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Files</div>
        )}
        {fileHits.map((n) => (
          <button
            key={n.id}
            onClick={() => {
              openApp('filemanager', { nodeId: n.kind === 'folder' ? n.id : n.parent, select: n.kind === 'folder' ? undefined : n.id })
              set({ searchOpen: false })
            }}
            className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/8"
          >
            <span className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-md bg-white/6 text-sm">
              {n.kind === 'folder' ? '📁' : fileIcon(n.mime, n.meta?.kind, n.name)}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm text-slate-200">{n.name}</span>
            <span className="ml-auto flex-none text-[10px] text-slate-600">{n.kind === 'folder' ? 'Folder' : fmtSize(n.size || 0)}</span>
          </button>
        ))}
        {q.trim() && (
          <button onClick={() => { openApp('browser', { search: q.trim() }); set({ searchOpen: false }) }} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/8">
            <span className="flex h-[26px] w-[26px] items-center justify-center rounded-md bg-sky-500/15"><Search className="h-4 w-4 text-sky-400" /></span>
            <span className="text-sm text-slate-200">Search web for “{q.trim()}”</span>
          </button>
        )}
      </div>
    </div>
  )
}

/* ---------------- Widget / quick settings panel ---------------- */
function QuickToggle({ on, icon: OnI, offIcon: OffI, label, onClick }: { on: boolean; icon: React.ComponentType<{ className?: string }>; offIcon?: React.ComponentType<{ className?: string }>; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all ${
        on ? 'border-sky-400/40 bg-sky-400/15 text-sky-200' : 'border-white/8 bg-white/4 text-slate-400 hover:bg-white/8'
      }`}
    >
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${on ? 'bg-white/15' : 'bg-white/6'}`}>
        {on ? <OnI className="h-4 w-4" /> : OffI ? <OffI className="h-4 w-4" /> : <OnI className="h-4 w-4" />}
      </span>
      <span className="text-xs font-medium">{label}</span>
      <span className={`ml-auto h-2 w-2 rounded-full ${on ? 'bg-sky-400' : 'bg-slate-600'}`} />
    </button>
  )
}

function WidgetPanel() {
  const { widgetOpen, set, wifi, bluetooth, airplane, nightLight, sharing, brightness, volume, drivers, openApp, notifications, notifOpen, dismissNotif, clearNotifs } = useOS()
  const mixerSolo = useOS((s) => s.mixerSolo)
  const worldClocks = useOS((s) => s.widgetWorldClocks)
  const dockStyle = usePanelDock()
  const now = useClock(1000)
  const [battery, setBattery] = useState<{ level: number; charging: boolean } | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const NOTIF_ACCENT: Record<string, string> = {
    info: 'bg-sky-400',
    success: 'bg-sky-400',
    warn: 'bg-amber-400',
    error: 'bg-rose-500',
    voice: 'bg-fuchsia-400',
    shot: 'bg-sky-400',
  }

  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean; addEventListener: (t: string, cb: () => void) => void }> }
    if (nav.getBattery) {
      nav.getBattery().then((b) => {
        const upd = () => setBattery({ level: Math.round(b.level * 100), charging: b.charging })
        upd()
        b.addEventListener('levelchange', upd)
        b.addEventListener('chargingchange', upd)
      })
    } else {
      setTimeout(() => setBattery({ level: 87, charging: false }), 0)
    }
  }, [])

  useEffect(() => {
    if (!widgetOpen && !notifOpen) return
    const close = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        const tb = (e.target as HTMLElement).closest('[data-taskbar-tray]')
        if (!tb) set({ widgetOpen: false, notifOpen: false })
      }
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [widgetOpen, notifOpen, set])

  if (!widgetOpen && !notifOpen) return null

  return (
    <div ref={panelRef} className="fixed right-2 z-[9000] flex max-h-[80vh] w-[380px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#131826]/97 shadow-2xl shadow-black/70 backdrop-blur-xl animate-[slideUp_0.18s_ease]" style={dockStyle}>
      {notifOpen ? (
        <>
          <div className="flex items-center justify-between border-b border-white/8 px-4 py-3">
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              {useOS.getState().dnd ? <BellOff className="h-4 w-4 text-amber-400" /> : <Bell className="h-4 w-4" />}
              Notifications
            </span>
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => useOS.getState().set({ dnd: !useOS.getState().dnd })}
                className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                  useOS.getState().dnd ? 'border-amber-400/40 bg-amber-400/15 text-amber-300' : 'border-white/12 bg-white/5 text-slate-400 hover:bg-white/10'
                }`}
                title="Toggle Do Not Disturb"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${useOS.getState().dnd ? 'bg-amber-400' : 'bg-slate-500'}`} />
                DND {useOS.getState().dnd ? 'ON' : 'OFF'}
              </button>
              <button onClick={clearNotifs} className="text-[11px] text-sky-400 hover:underline">Clear all</button>
            </div>
          </div>
          {useOS.getState().dnd && (
            <div className="border-b border-amber-400/15 bg-amber-400/8 px-4 py-1.5 text-[10px] text-amber-300/90">
              🔕 Do Not Disturb is on — new alerts arrive silently in this center
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto os-scroll p-2">
            {notifications.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <Bell className="h-8 w-8 text-slate-600" />
                <span className="text-xs text-slate-500">No new notifications</span>
                <span className="text-[10px] text-slate-600">App alerts, security scans and updates will show up here</span>
              </div>
            )}
            {notifications.map((n) => {
              const appBase = (n.app || '').split(':')[0]
              const blocked = !!(n.app && useOS.getState().notifPrefs[n.app] === false)
              const appName = (appBase && APP_META[appBase]?.name) || n.app || ''
              return (
              <div key={n.id} className={`group relative mb-1.5 overflow-hidden rounded-xl border pl-4 pr-3 py-2.5 transition-colors ${blocked ? 'border-white/5 bg-white/[0.02] opacity-70' : 'border-white/8 bg-white/4'}`}>
                <span className={`absolute inset-y-0 left-0 w-[3px] ${NOTIF_ACCENT[n.kind || 'info']}`} />
                <div className="flex items-start gap-2.5">
                  {n.emoji && <span className="text-lg leading-none">{n.emoji}</span>}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-slate-200">{n.title}</div>
                    {n.body && <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">{n.body}</div>}
                    <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-600">
                      <span>{new Date(n.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      {n.app && (
                        <span className={`flex items-center gap-1 rounded px-1 py-px text-[9px] font-medium ${blocked ? 'bg-rose-500/15 text-rose-300/90' : 'bg-white/8 text-slate-400'}`}>
                          {blocked ? <BellOff className="h-2.5 w-2.5" /> : <BellRing className="h-2.5 w-2.5" />}
                          {appName}{blocked ? ' · muted' : ''}
                        </span>
                      )}
                      {n.silent && <span className="rounded bg-amber-400/15 px-1 py-px text-[9px] font-semibold text-amber-400/80">silent</span>}
                    </div>
                  </div>
                  {n.app && (
                    <button
                      onClick={() => {
                        const st = useOS.getState()
                        st.setNotifPref(n.app!, blocked) // blocked=false → mute (allowed=false); blocked=true → unmute
                        st.notify({ title: blocked ? `🔔 ${appName} alerts unmuted` : `🔕 ${appName} muted`, body: blocked ? 'Future alerts will appear as usual' : 'Future alerts from this app are blocked — Settings › Notifications to undo', emoji: blocked ? '🔔' : '🔕', kind: blocked ? 'info' : 'warn' })
                      }}
                      title={blocked ? `Unmute ${appName} notifications` : `Mute ${appName} notifications`}
                      aria-label={blocked ? 'Unmute app notifications' : 'Mute app notifications'}
                      className={`absolute right-8 top-2 hidden h-5 w-5 items-center justify-center rounded transition-colors group-hover:flex ${blocked ? 'bg-rose-500/25 text-rose-300 hover:bg-rose-500/40' : 'text-slate-500 hover:bg-amber-500/25 hover:text-amber-300'}`}
                    >
                      {blocked ? <BellRing className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
                    </button>
                  )}
                  <button onClick={() => dismissNotif(n.id)} className="absolute right-2 top-2 hidden h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-white/10 group-hover:flex">
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
              )
            })}
          </div>
          <button onClick={() => set({ notifOpen: false, widgetOpen: true })} className="border-t border-white/8 px-4 py-2.5 text-center text-xs text-sky-400 hover:bg-white/4">
            ← Quick settings
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between px-4 py-3">
            <div>
              <div className="text-xl font-bold tabular-nums text-slate-100">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
              <div className="text-[11px] text-slate-500">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
            </div>
            <button onClick={() => openApp('settings')} className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/6 text-slate-300 hover:bg-white/12" title="Open Settings">
              <SettingsIcon className="h-4.5 w-4.5" />
            </button>
          </div>
          {/* scrollable middle — keeps clock header + footer visible on short screens */}
          <div className="os-scroll min-h-0 flex-1 overflow-y-auto">
          {/* mini calendar */}
          <div className="mx-3 mb-3 rounded-xl border border-white/8 bg-white/3 p-3">
            <MiniCalendar now={now} />
          </div>
          {/* Task 76 — world clocks card (Dash to Panel widget upgrade) */}
          {worldClocks && <WorldClocks now={now} />}
          <div className="grid grid-cols-2 gap-2 px-3 pb-2">
            <QuickToggle on={wifi && !airplane} icon={Wifi} offIcon={WifiOff} label="WiFi" onClick={() => useOS.getState().set({ wifi: !wifi, airplane: false })} />
            <QuickToggle on={bluetooth && !airplane} icon={Bluetooth} offIcon={BluetoothOff} label="Bluetooth" onClick={() => useOS.getState().set({ bluetooth: !bluetooth, airplane: false })} />
            <QuickToggle on={airplane} icon={Plane} label="Airplane" onClick={() => useOS.getState().set({ airplane: !airplane, ...(airplane ? {} : { wifi: false, bluetooth: false }) })} />
            <QuickToggle on={nightLight} icon={Moon} label="Night light" onClick={() => useOS.getState().set({ nightLight: !nightLight })} />
            <QuickToggle on={sharing} icon={Share2} label="Sharing" onClick={() => useOS.getState().set({ sharing: !sharing })} />
            <QuickToggle on={drivers.sound} icon={Volume2} offIcon={VolumeX} label="Sound driver" onClick={() => useOS.getState().set({ drivers: { ...drivers, sound: !drivers.sound } })} />
            <DNDToggle />
            <DesktopWidgetToggle />
          </div>
          <div className="space-y-2.5 px-3 pb-3">
            <div className="flex items-center gap-3 rounded-xl bg-white/4 px-3 py-2.5">
              <SunMedium className="h-4 w-4 flex-none text-amber-300" />
              <input type="range" min={10} max={100} value={brightness} onChange={(e) => useOS.getState().set({ brightness: parseInt(e.target.value) })} className="os-slider w-full" />
              <span className="w-9 text-right text-[11px] tabular-nums text-slate-400">{brightness}%</span>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-white/4 px-3 py-2.5">
              <Volume2 className={`h-4 w-4 flex-none ${mixerSolo ? 'text-amber-300' : 'text-sky-300'}`} />
              <input type="range" min={0} max={100} value={volume} onChange={(e) => useOS.getState().set({ volume: parseInt(e.target.value) })} className="os-slider w-full" />
              <span className="w-9 text-right text-[11px] tabular-nums text-slate-400">{volume}%</span>
              {mixerSolo && <span title={`Solo: ${mixerSolo}`} className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-amber-400/20 text-amber-300"><Headphones className="h-3.5 w-3.5" /></span>}
              <button
                onClick={() => set({ widgetOpen: false, notifOpen: false, mixerOpen: true })}
                title="Volume mixer — per-app levels & solo"
                className={`flex h-7 w-7 flex-none items-center justify-center rounded-lg transition-colors ${mixerSolo ? 'bg-amber-400/20 text-amber-300 hover:bg-amber-400/30' : 'bg-white/6 text-slate-400 hover:bg-sky-500/20 hover:text-sky-300'}`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-white/4 px-3 py-2.5 text-xs text-slate-300">
              {battery?.charging ? <BatteryCharging className="h-4 w-4 text-sky-400" /> : <Battery className="h-4 w-4 text-slate-400" />}
              Battery {battery ? `${battery.level}%` : '—'}
              {battery?.charging && <span className="text-sky-400">charging</span>}
            </div>
          </div>
          </div>
          <div className="grid grid-cols-4 border-t border-white/8 text-xs">
            <button onClick={() => set({ notifOpen: true, widgetOpen: false })} className="relative flex items-center justify-between px-4 py-2.5 text-left text-slate-300 hover:bg-white/4">
              <span className="flex items-center gap-2"><Bell className="h-3.5 w-3.5" /> Notifications</span>
              {notifications.length > 0 && <span className="rounded-full bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{notifications.length}</span>}
            </button>
            <ClipBtn />
            <button
              onClick={() => {
                set({ widgetOpen: false, notifOpen: false })
                window.dispatchEvent(new Event('os-region-shot'))
              }}
              title="Region snip (Win+Shift+S)"
              className="flex items-center gap-2 border-l border-white/8 px-4 py-2.5 text-left text-slate-300 hover:bg-white/4"
            >
              <span>✂️</span> Snip
            </button>
            <button
              onClick={() => {
                set({ widgetOpen: false, notifOpen: false })
                window.dispatchEvent(new Event('os-quick-notes'))
              }}
              title="Quick notes (Win+N)"
              className="flex items-center gap-2 border-l border-white/8 px-4 py-2.5 text-left text-slate-300 hover:bg-white/4"
            >
              <span>📝</span> Notes
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function ClipBtn() {
  const n = useOS((s) => s.clipboardHistory.length)
  return (
    <button onClick={() => useOS.getState().set({ clipOpen: true, widgetOpen: false, notifOpen: false })} className="flex items-center justify-between border-l border-white/8 px-4 py-2.5 text-left text-slate-300 hover:bg-white/4">
      <span className="flex items-center gap-2"><ClipIcon className="h-3.5 w-3.5" /> Clipboard</span>
      {n > 0 && <span className="rounded-full bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">{n}</span>}
    </button>
  )
}

function DNDToggle() {
  const on = useOS((s) => s.dnd)
  return <QuickToggle on={on} icon={BellOff} offIcon={Bell} label="Do not disturb" onClick={() => useOS.getState().set({ dnd: !on })} />
}

function DesktopWidgetToggle() {
  const on = useOS((s) => s.desktopWidgets)
  return <QuickToggle on={on} icon={LayoutGrid} label="Desktop widgets" onClick={() => useOS.getState().set({ desktopWidgets: !on })} />
}

/* Task 76 — world clocks card: 4 cities around the globe, live local times */
function WorldClocks({ now }: { now: Date }) {
  const cities: Array<{ name: string; tz: string }> = [
    { name: 'Denver', tz: 'America/Denver' },
    { name: 'Paris', tz: 'Europe/Paris' },
    { name: 'Tokyo', tz: 'Asia/Tokyo' },
    { name: 'Sydney', tz: 'Australia/Sydney' },
  ]
  return (
    <div className="mx-3 mb-3 rounded-xl border border-white/8 bg-white/3 p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
        <Globe className="h-3 w-3 text-sky-400" />
        World Clocks
      </div>
      <div className="space-y-0.5">
        {cities.map((c) => {
          const t = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: c.tz })
          const hr = parseInt(now.toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: c.tz }), 10)
          return (
            <div key={c.tz} className="flex items-center justify-between rounded-lg px-1.5 py-1 hover:bg-white/5">
              <span className="text-[11px] text-slate-400">{c.name}</span>
              <span className="flex items-center gap-1.5 text-[11.5px] font-medium tabular-nums text-slate-200">
                {(hr >= 6 && hr < 18) ? <Sun className="h-3 w-3 text-amber-300" /> : <Moon className="h-3 w-3 text-slate-500" />}
                {t}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function MiniCalendar({ now }: { now: Date }) {
  const y = now.getFullYear()
  const m = now.getMonth()
  const first = new Date(y, m, 1).getDay()
  const days = new Date(y, m + 1, 0).getDate()
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
        <CalendarIcon className="h-3 w-3 text-sky-400" />
        {now.toLocaleDateString([], { month: 'long', year: 'numeric' })}
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <span key={i} className="text-[9px] font-semibold text-slate-600">{d}</span>
        ))}
        {cells.map((d, i) => (
          <span key={i} className={`rounded py-0.5 text-[10px] ${d === now.getDate() ? 'bg-sky-500 font-bold text-white' : d ? 'text-slate-400' : ''}`}>
            {d || ''}
          </span>
        ))}
      </div>
    </div>
  )
}

/* live thumbnail of a real window — shared component in WinThumb.tsx */

/* ---------------- Taskbar ---------------- */
interface HoverPreview {
  appId: string
  x: number
}

/* Desktop drop picker: rendered while a window is being dragged over the
   Task-View button. Cards carry data-desk-drop so WindowFrame's pointerup
   hit-test (elementsFromPoint) can move the dragged window to that desktop. */
function DeskDropPicker({ active, count, windows }: { active: number; count: number; windows: WinState[] }) {
  const pb = useOS((s) => panelPx(s.taskbarTheme, s.panelSize, s.panelThickness)) + 10
  const desks = Array.from({ length: count }, (_, i) => i)
  return (
    <div className="fixed left-3 z-[9200] flex animate-[slideUp_0.18s_ease] flex-col gap-2 rounded-2xl border border-sky-400/30 bg-[#10141f]/97 p-3 shadow-2xl shadow-black/80 backdrop-blur-xl" style={{ bottom: pb }}>
      <div className="flex items-center gap-2 px-0.5">
        <Columns3 className="h-3.5 w-3.5 text-sky-400" />
        <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-300/90">Drop window onto a desktop</span>
      </div>
      <div className="flex items-stretch gap-2">
        {desks.map((d) => {
          const wins = windows.filter((w) => (w.desk ?? 0) === d).length
          const isCur = d === active
          return (
            <div
              key={d}
              data-desk-drop={String(d)}
              className={`flex h-[74px] w-[104px] cursor-grab flex-col items-center justify-center gap-1 rounded-xl border-2 transition-all ${
                isCur
                  ? 'border-sky-400/70 bg-sky-500/15'
                  : 'border-dashed border-white/15 bg-white/[0.03] hover:border-sky-400/60 hover:bg-sky-500/10'
              }`}
            >
              <Columns3 className={`h-5 w-5 ${isCur ? 'text-sky-300' : 'text-slate-400'}`} />
              <span className={`text-[10.5px] font-semibold ${isCur ? 'text-sky-200' : 'text-slate-300'}`}>Desktop {d + 1}</span>
              <span className="text-[9px] text-slate-500">{wins} win{wins === 1 ? '' : 's'}{isCur ? ' · current' : ''}</span>
            </div>
          )
        })}
        {count < 9 && (
          <div
            data-desk-drop="new"
            className="flex h-[74px] w-[104px] cursor-grab flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-sky-400/35 bg-sky-500/[0.06] transition-all hover:border-sky-300/70 hover:bg-sky-500/15"
          >
            <span className="text-lg leading-none text-sky-300">+</span>
            <span className="text-[10.5px] font-semibold text-sky-200">New desktop</span>
            <span className="text-[9px] text-sky-300/60">creates & moves</span>
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------------- Taskbar panel themes (RedSec Shell 5.0 · Default · Niri · Hyprland · LXQt) ---------------- */

type TaskbarThemeSpec = {
  name: string
  desc: string
  bar: (color: string) => React.CSSProperties
  iconBtn: (active?: boolean) => string
  appBtn: (focused: boolean) => string
  indicator: (focused: boolean) => string
}

const TASKBAR_THEMES: Record<TaskbarThemeId, TaskbarThemeSpec> = {
  redsec6: {
    name: 'RedSec Shell 6.0',
    desc: 'Deep ocean glass · Black Sea glow — the REDSEC v7.0 desktop',
    bar: (color) => ({
      background: `linear-gradient(180deg, ${color}f7, ${color}eb)`,
      borderTop: '1px solid rgba(56,189,248,0.45)',
      boxShadow: '0 -1px 0 rgba(56,189,248,0.18), 0 -10px 34px rgba(2,132,199,0.24), 0 -8px 24px rgba(0,0,0,0.42)',
    }),
    iconBtn: (active) =>
      `text-slate-300 transition-all hover:bg-sky-500/15 hover:text-white ${active ? 'bg-sky-500/20 text-sky-200 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.35)]' : ''}`,
    appBtn: (focused) => `transition-all hover:bg-sky-500/12 ${focused ? 'bg-sky-500/16' : ''}`,
    indicator: (focused) =>
      `absolute bottom-1 h-[3px] rounded-full transition-all ${focused ? 'w-5 bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]' : 'w-2 bg-slate-500 group-hover:w-4'}`,
  },
  redsec5: {
    name: 'RedSec Shell 5.0',
    desc: 'Carbon glass · crimson glow — the new REDSEC 5.0 desktop',
    bar: (color) => ({
      background: `linear-gradient(180deg, ${color}f7, ${color}eb)`,
      borderTop: '1px solid rgba(244,63,94,0.45)',
      boxShadow: '0 -1px 0 rgba(244,63,94,0.18), 0 -10px 34px rgba(225,29,72,0.22), 0 -8px 24px rgba(0,0,0,0.42)',
    }),
    iconBtn: (active) =>
      `text-slate-300 transition-all hover:bg-rose-500/15 hover:text-white ${active ? 'bg-rose-500/20 text-rose-200 shadow-[inset_0_0_0_1px_rgba(244,63,94,0.35)]' : ''}`,
    appBtn: (focused) => `transition-all hover:bg-rose-500/12 ${focused ? 'bg-rose-500/16' : ''}`,
    indicator: (focused) =>
      `absolute bottom-1 h-[3px] rounded-full transition-all ${focused ? 'w-5 bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)]' : 'w-2 bg-slate-500 group-hover:w-4'}`,
  },
  default: {
    name: 'Default',
    desc: 'REDSEC glass panel',
    bar: (color) => ({
      background: `${color}f2`,
      borderTopColor: 'rgba(255,255,255,0.14)',
      boxShadow: '0 -1px 0 rgba(255,255,255,0.05), 0 -8px 24px rgba(0,0,0,0.35)',
    }),
    iconBtn: (active) => `text-slate-300 transition-all hover:bg-white/10 hover:text-white ${active ? 'bg-white/10' : ''}`,
    appBtn: (focused) => `transition-all hover:bg-white/10 ${focused ? 'bg-white/12' : ''}`,
    indicator: (focused) =>
      `absolute bottom-0.5 h-[3px] rounded-full transition-all ${focused ? 'w-5 bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.8)]' : 'w-2 bg-slate-400 group-hover:w-4'}`,
  },
  niri: {
    name: 'Niri',
    desc: 'Flat & minimal · amber accent',
    bar: () => ({
      background: '#0c0c10',
      borderTop: '2px solid #d8a657',
      boxShadow: 'none',
    }),
    iconBtn: (active) =>
      `transition-all ${active ? 'bg-[#d8a657]/20 text-[#ecd3a5]' : 'text-slate-300 hover:bg-[#d8a657]/15 hover:text-[#ecd3a5]'}`,
    appBtn: (focused) => `transition-all ${focused ? 'bg-[#d8a657]/15' : 'hover:bg-white/[0.07]'}`,
    indicator: (focused) =>
      `absolute bottom-0.5 h-[3px] rounded-sm transition-all ${focused ? 'w-5 bg-[#d8a657]' : 'w-2 bg-[#8a7a55] group-hover:w-4'}`,
  },
  hyprland: {
    name: 'Hyprland',
    desc: 'Mocha gradient · neon glow',
    bar: () => ({
      backgroundImage:
        'linear-gradient(90deg, rgba(245,194,231,0.95), rgba(203,166,247,0.95) 35%, rgba(137,180,250,0.95) 70%, rgba(148,226,213,0.95)), linear-gradient(180deg, #1b1b2b, #12121d)',
      backgroundSize: '100% 2px, 100% 100%',
      backgroundPosition: 'top left, center',
      backgroundRepeat: 'no-repeat',
      borderTopColor: 'transparent',
      boxShadow: '0 -6px 22px rgba(137,180,250,0.16), 0 -8px 24px rgba(0,0,0,0.45)',
    }),
    iconBtn: (active) =>
      `transition-all ${active ? 'bg-[#cba6f7]/20 text-[#f5c2e7]' : 'text-slate-300 hover:bg-[#cba6f7]/15 hover:text-[#f5c2e7]'}`,
    appBtn: (focused) => `transition-all ${focused ? 'bg-[#89b4fa]/15' : 'hover:bg-[#cba6f7]/12'}`,
    indicator: (focused) =>
      `absolute bottom-0.5 h-[3px] rounded-full transition-all ${
        focused
          ? 'w-5 bg-gradient-to-r from-[#f5c2e7] via-[#cba6f7] to-[#89b4fa] shadow-[0_0_8px_rgba(203,166,247,0.85)]'
          : 'w-2 bg-[#6c7086] group-hover:w-4'
      }`,
  },
  lxqt: {
    name: 'LXQt',
    desc: 'Slim reference panel · flat black',
    bar: () => ({
      background: '#181818',
      borderTop: '1px solid #000000',
      borderBottom: '2px solid #e9e9e9', // slim white bottom edge from the reference panel
      boxShadow: 'none',
    }),
    iconBtn: (active) =>
      `rounded-[4px] transition-colors ${active ? 'bg-white/[0.18] text-white' : 'text-[#cdd1d5] hover:bg-white/[0.10] hover:text-white'}`,
    appBtn: (focused) => `rounded-[4px] transition-colors ${focused ? 'bg-white/[0.18] text-white' : 'hover:bg-white/[0.09]'}`,
    indicator: (focused) => 'hidden', // reference bar uses a plain lighter highlight instead of a running indicator
  },
}

export function Taskbar() {
  const {
    startOpen, set, windows, focusedWin, focusWindow, minimizeWindow, closeWindow, taskbarPinned, togglePin,
    openApp, wifi, bluetooth, airplane, nightLight, recording, installedApps, searchOpen, volume,
  } = useOS()
  const vdeskActive = useOS((s) => s.vdeskActive)
  const vdeskCount = useOS((s) => s.vdeskCount)
  const taskViewOpen = useOS((s) => s.taskViewOpen)
  const deskPicker = useOS((s) => s.deskPicker)
  const widgetOpenR = useOS((s) => s.widgetOpen)
  const notifOpenR = useOS((s) => s.notifOpen)
  const shakeRestore = useOS((s) => s.shakeRestore)
  const fsActive = useOS((s) => s.fullscreenActive)
  const now = useClock(1000)
  const [hover, setHover] = useState<HoverPreview | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /* ============ Task 76 — Dash to Panel settings (all persisted — permanent) ============ */
  const showStart = useOS((s) => s.panelShowStart)
  const showSearch = useOS((s) => s.panelShowSearch)
  const showTaskView = useOS((s) => s.panelShowTaskView)
  const showFavs = useOS((s) => s.panelShowFavs)
  const showRunning = useOS((s) => s.panelShowRunning)
  const showTray = useOS((s) => s.panelShowTray)
  const showClock = useOS((s) => s.panelShowClock)
  const iconPad = useOS((s) => s.panelIconPad)
  const iconSize = useOS((s) => s.panelIconSize)
  const indPos = useOS((s) => s.panelIndPos)
  const indStyle = useOS((s) => s.panelIndStyle)
  const bgOverride = useOS((s) => s.panelBgOverride)
  const bgColor = useOS((s) => s.panelBgColor)
  const bgOpacity = useOS((s) => s.panelBgOpacity)
  const gradient = useOS((s) => s.panelGradient)
  const gradTop = useOS((s) => s.panelGradTop)
  const gradBottom = useOS((s) => s.panelGradBottom)
  const animateHover = useOS((s) => s.panelAnimateHover)
  const tooltip = useOS((s) => s.panelTooltip)
  const previews = useOS((s) => s.panelPreviews)
  const clickAction = useOS((s) => s.panelClickAction)
  const scrollPanelAct = useOS((s) => s.panelScrollPanel)
  const scrollIconAct = useOS((s) => s.panelScrollIcon)
  const hotkeys = useOS((s) => s.panelHotkeys)
  const trayFont = useOS((s) => s.panelTrayFont)
  const itemPad = useOS((s) => s.panelItemPad)
  const animLaunch = useOS((s) => s.panelAnimLaunch)
  const panelLength = useOS((s) => s.panelLength)
  const panelAnchor = useOS((s) => s.panelAnchor)
  const intellihide = useOS((s) => s.panelIntellihide)
  const startMenuStyle = useOS((s) => s.startMenuStyle)
  const panelThickness = useOS((s) => s.panelThickness)

  const enterBtn = (appId: string, e: React.MouseEvent<HTMLButtonElement>) => {
    if (!previews) return // Task 76 — window previews can be disabled
    if (!windows.some((w) => w.appId === appId)) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current)
      leaveTimer.current = null
    }
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    hoverTimer.current = setTimeout(() => setHover({ appId, x }), 320)
  }
  const leaveBtn = () => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current)
      hoverTimer.current = null
    }
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
    leaveTimer.current = setTimeout(() => setHover(null), 180)
  }
  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
  }, [])

  const running = windows.filter((w) => (w.desk ?? 0) === vdeskActive)
  const pinned = taskbarPinned.filter((p) => !p.startsWith('inst:') || installedApps.some((a) => a.id === p.slice(5) && a.status === 'installed'))
  // Task 76 — favorites/running are independently toggleable (Dash to Panel Behavior tab)
  const pinnedPart = showFavs ? pinned : []
  const runningIds = [...new Set(running.map((w) => w.appId))]
  const runningPart = showRunning ? runningIds.filter((id) => !pinnedPart.includes(id)) : []
  const bar = [...pinnedPart, ...runningPart]

  const align = useOS((s) => s.taskbarAlign)
  const tbPos = useOS((s) => s.taskbarPos)
  const legacyAutoHide = useOS((s) => s.taskbarAutoHide)
  const vertical = tbPos === 'left' || tbPos === 'right'
  /* Task 76 — Intellihide modes: off | always (edge reveal) | maximized (dodge maximized windows).
     The legacy auto-hide toggle keeps working as the "always" mode. */
  const hideMode: 'off' | 'always' | 'maximized' = intellihide !== 'off' ? intellihide : legacyAutoHide ? 'always' : 'off'
  const [peek, setPeek] = useState(hideMode === 'off')
  useEffect(() => {
    if (hideMode === 'off') {
      setPeek(true)
      return
    }
    setPeek(false)
    let hideTimer: ReturnType<typeof setTimeout> | null = null
    const onMove = (e: PointerEvent) => {
      const W = window.innerWidth
      const H = window.innerHeight
      const near =
        tbPos === 'bottom' ? e.clientY >= H - 6
        : tbPos === 'top' ? e.clientY <= 6
        : tbPos === 'left' ? e.clientX <= 6
        : e.clientX >= W - 6
      if (near) {
        if (hideTimer) {
          clearTimeout(hideTimer)
          hideTimer = null
        }
        setPeek(true)
      } else if (hideTimer === null) {
        hideTimer = setTimeout(() => setPeek(false), 650)
      }
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      if (hideTimer) clearTimeout(hideTimer)
    }
  }, [hideMode, tbPos])
  const anyMaximizedAll = running.some((w) => w.maximized && !w.minimized)
  /* v38.1 — user mandate: MAXIMIZED APP ⇒ PANEL HIDES · desktop visible ⇒ PANEL
     SHOWS · TRUE FULL SCREEN KEEPS THE PANEL VISIBLE. While a maximized window
     is on screen the panel dodges (edge-peek or
     Start/search/widgets/notifications/task view reveal it); the moment it is
     closed, minimized or restored the panel returns permanently. Windowed apps
     and F11 full screen never hide the panel. 'always' = classic edge-reveal
     autohide · 'off' = permanent panel — opt-ins in Settings ▸ Panel. */
  const overlayOpen = startOpen || searchOpen || widgetOpenR || notifOpenR || taskViewOpen
  const dodge =
    hideMode === 'always' ? true
    : hideMode === 'maximized' ? anyMaximizedAll
    : false
  const shown =
    hideMode === 'off' ? true
    : hideMode === 'maximized' && !dodge ? true
    : overlayOpen || peek
  /* Task 76 — panel geometry: custom thickness + shortened length with anchor */
  const floats = panelLength < 100
  let panelPos: React.CSSProperties
  let hiddenTransform: string
  let shownTransform: string | undefined
  if (tbPos === 'bottom') {
    panelPos = !floats ? { left: 0, right: 0, bottom: 0 }
      : panelAnchor === 'start' ? { left: 6, bottom: 4, width: `${panelLength}%` }
      : panelAnchor === 'end' ? { right: 6, bottom: 4, width: `${panelLength}%` }
      : { left: '50%', bottom: 4, width: `${panelLength}%` }
    hiddenTransform = floats && panelAnchor === 'center' ? 'translate(-50%, 110%)' : 'translateY(110%)'
    shownTransform = floats && panelAnchor === 'center' ? 'translateX(-50%)' : undefined
  } else if (tbPos === 'top') {
    panelPos = !floats ? { left: 0, right: 0, top: 0 }
      : panelAnchor === 'start' ? { left: 6, top: 4, width: `${panelLength}%` }
      : panelAnchor === 'end' ? { right: 6, top: 4, width: `${panelLength}%` }
      : { left: '50%', top: 4, width: `${panelLength}%` }
    hiddenTransform = floats && panelAnchor === 'center' ? 'translate(-50%, -110%)' : 'translateY(-110%)'
    shownTransform = floats && panelAnchor === 'center' ? 'translateX(-50%)' : undefined
  } else if (tbPos === 'left') {
    panelPos = !floats ? { left: 0, top: 0, bottom: 0 }
      : panelAnchor === 'start' ? { left: 4, top: 6, height: `${panelLength}%` }
      : panelAnchor === 'end' ? { left: 4, bottom: 6, height: `${panelLength}%` }
      : { left: 4, top: '50%', height: `${panelLength}%` }
    hiddenTransform = floats && panelAnchor === 'center' ? 'translate(-110%, -50%)' : 'translateX(-110%)'
    shownTransform = floats && panelAnchor === 'center' ? 'translateY(-50%)' : undefined
  } else {
    panelPos = !floats ? { right: 0, top: 0, bottom: 0 }
      : panelAnchor === 'start' ? { right: 4, top: 6, height: `${panelLength}%` }
      : panelAnchor === 'end' ? { right: 4, bottom: 6, height: `${panelLength}%` }
      : { right: 4, top: '50%', height: `${panelLength}%` }
    hiddenTransform = floats && panelAnchor === 'center' ? 'translate(110%, -50%)' : 'translateX(110%)'
    shownTransform = floats && panelAnchor === 'center' ? 'translateY(-50%)' : undefined
  }
  const tbColor = useOS((s) => s.taskbarColor)
  const tbThemeId = useOS((s) => s.taskbarTheme)
  const panelSize = useOS((s) => s.panelSize)
  /* Task 19 — UI skin: custom panel image + real custom color (beats every theme) */
  const skinTaskbarImage = useOS((s) => s.skinTaskbarImage)
  const tbImgUrl = useSkinUrl(skinTaskbarImage)
  const tbCustomColor = useOS((s) => s.taskbarCustomColor)
  const skinStartIcon = useOS((s) => s.skinStartIcon)
  const startImgUrl = useSkinUrl(skinStartIcon)
  /* profile photo (Settings → Security) — shows as the Start button avatar */
  const profilePhoto = useOS((s) => s.profilePhoto)
  const profileImgUrl = useSkinUrl(profilePhoto)
  const username = useOS((s) => s.username)
  const startBarColor = useOS((s) => s.startBarColor)
  const th = TASKBAR_THEMES[tbThemeId] || TASKBAR_THEMES.default
  const isLxqt = tbThemeId === 'lxqt'
  /* slim reference-panel geometry (LXQt): compact 32px bar, small square buttons */
  const barH = panelPx(tbThemeId, panelSize, panelThickness)
  const sideW = vertical && typeof panelThickness === 'number' && panelThickness >= 24 ? panelThickness : TB_SIDE
  const sq = isLxqt ? (panelSize === 'medium' ? 'h-[34px]' : 'h-[26px]') : 'h-10'
  const sqW = isLxqt ? (panelSize === 'medium' ? 'w-8' : 'w-[26px]') : 'w-9'
  const tbIcon = isLxqt ? '[&>svg]:h-3.5 [&>svg]:w-3.5' : ''
  const lxqtIcon = panelSize === 'medium' ? 19 : 16
  const taskIds = isLxqt ? runningPart : bar
  /* Task 76 — Dash to Panel background overrides: solid color+opacity, or gradient — beat the theme */
  const bgOverrideStyle: React.CSSProperties = bgOverride
    ? { background: hexA(bgColor, bgOpacity / 100), backgroundImage: 'none', borderTopColor: 'transparent', borderBottomColor: 'transparent', boxShadow: 'none' }
    : gradient
      ? { background: `linear-gradient(180deg, ${hexA(gradTop, 0.97)}, ${hexA(gradBottom, 0.97)})`, backgroundImage: 'none' }
      : {}

  /* Task 76 — click action (Action tab): cycle-min | cycle | minimize | launch */
  const appClick = (appId: string) => {
    const winsOfApp = running.filter((w) => w.appId === appId)
    if (winsOfApp.length === 0) { openApp(appId); return }
    if (shakeRestore[0] === winsOfApp[0].id) { useOS.getState().aeroShake(winsOfApp[0].id); return }
    const win = winsOfApp.find((w) => w.id === focusedWin) ?? winsOfApp[0]
    if (clickAction === 'launch') { openApp(appId, { fresh: Date.now() }); return }
    if (clickAction === 'minimize') { if (win.minimized || focusedWin !== win.id) focusWindow(win.id); else minimizeWindow(win.id); return }
    if (clickAction === 'cycle' && winsOfApp.length > 1) {
      const idx = winsOfApp.findIndex((w) => w.id === focusedWin)
      focusWindow(winsOfApp[(idx + 1) % winsOfApp.length].id)
      return
    }
    if (focusedWin === win.id && !win.minimized) minimizeWindow(win.id)
    else focusWindow(win.id)
  }
  /* Task 76 — scroll over an icon: cycle its windows or minimize/restore */
  const appWheel = (appId: string, e: React.WheelEvent) => {
    if (scrollIconAct === 'none') return
    e.stopPropagation()
    const winsOfApp = running.filter((w) => w.appId === appId)
    if (!winsOfApp.length) return
    if (scrollIconAct === 'min') {
      const w0 = winsOfApp.find((w) => w.id === focusedWin) ?? winsOfApp[0]
      if (w0.minimized || focusedWin !== w0.id) focusWindow(w0.id)
      else minimizeWindow(w0.id)
      return
    }
    const idx = winsOfApp.findIndex((w) => w.id === focusedWin)
    const next = winsOfApp[(idx + (e.deltaY > 0 ? 1 : winsOfApp.length - 1)) % winsOfApp.length]
    focusWindow(next.id)
  }
  /* Task 76 — scroll over empty panel space: switch virtual desktop or cycle windows */
  const barWheel = (e: React.WheelEvent) => {
    if (scrollPanelAct === 'none') return
    if ((e.target as HTMLElement).closest('[data-appbtn]')) return
    if (scrollPanelAct === 'desk') {
      const next = Math.min(vdeskCount - 1, Math.max(0, vdeskActive + (e.deltaY > 0 ? 1 : -1)))
      if (next !== vdeskActive) useOS.getState().set({ vdeskActive: next })
    } else {
      const vis = running.filter((w) => !w.minimized)
      if (vis.length < 1) return
      const idx = vis.findIndex((w) => w.id === focusedWin)
      const next = vis[(idx + (e.deltaY > 0 ? 1 : vis.length - 1)) % vis.length]
      focusWindow(next.id)
    }
  }
  /* Task 76 — Super+0..9 activates the nth panel app (Action tab hotkeys) */
  const hotkeyIdsRef = useRef<string[]>([])
  hotkeyIdsRef.current = taskIds
  useEffect(() => {
    if (!hotkeys) return
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.ctrlKey || e.altKey) return
      if (!/^[0-9]$/.test(e.key)) return
      const idx = e.key === '0' ? 9 : parseInt(e.key, 10) - 1
      const appId = hotkeyIdsRef.current[idx]
      if (!appId) return
      e.preventDefault()
      const winsOfApp = useOS.getState().windows.filter((w) => w.appId === appId && (w.desk ?? 0) === useOS.getState().vdeskActive)
      if (!winsOfApp.length) useOS.getState().openApp(appId)
      else {
        const focused = useOS.getState().focusedWin
        const w0 = winsOfApp.find((w) => w.id === focused) ?? winsOfApp[0]
        if (w0.minimized || focused !== w0.id) useOS.getState().focusWindow(w0.id)
        else useOS.getState().minimizeWindow(w0.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hotkeys])

  /* Task 76 — launch pop animation: new app buttons bounce in (Fine-Tune tab) */
  const prevIdsRef = useRef<Set<string> | null>(null)
  const [popIds, setPopIds] = useState<Set<string>>(new Set())
  const runningKey = runningPart.join('|')
  useEffect(() => {
    const cur = new Set(runningKey ? runningKey.split('|') : [])
    const prev = prevIdsRef.current
    prevIdsRef.current = cur
    if (!prev || !animLaunch) { setPopIds(new Set()); return }
    const fresh = [...cur].filter((id) => !prev.has(id))
    if (fresh.length) {
      setPopIds(new Set(fresh))
      const t = setTimeout(() => setPopIds(new Set()), 420)
      return () => clearTimeout(t)
    }
  }, [runningKey, animLaunch])

  /* Task 76 — running-indicator renderer honoring Dash to Panel position + style */
  const indAccent =
    tbThemeId === 'redsec5' ? 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)]'
    : tbThemeId === 'niri' ? 'bg-[#d8a657]'
    : tbThemeId === 'hyprland' ? 'bg-gradient-to-r from-[#f5c2e7] via-[#cba6f7] to-[#89b4fa] shadow-[0_0_8px_rgba(203,166,247,0.85)]'
    : 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]'
  const indicatorEl = (focused: boolean): React.ReactNode => {
    if (indStyle === 'none') return null
    let p: 'bottom' | 'top' | 'left' | 'right' = indPos
    if (vertical && (p === 'top' || p === 'bottom')) p = tbPos === 'left' ? 'left' : 'right'
    if (!vertical && (p === 'left' || p === 'right')) p = 'bottom'
    if (indStyle === 'solid') {
      const solidPos = { bottom: 'bottom-0 left-0 right-0', top: 'top-0 left-0 right-0', left: 'left-0 top-0 bottom-0', right: 'right-0 top-0 bottom-0' }[p]
      return <span className={`absolute ${solidPos} ${focused ? indAccent : 'bg-slate-500/70 group-hover:bg-slate-400/70'}`} />
    }
    const size = indStyle === 'dash'
      ? { bottom: 'h-[3px] w-7 rounded-none', top: 'h-[3px] w-7 rounded-none', left: 'w-[3px] h-7 rounded-none', right: 'w-[3px] h-7 rounded-none' }[p]
      : { bottom: 'h-[3px] w-2 rounded-full', top: 'h-[3px] w-2 rounded-full', left: 'w-[3px] h-2 rounded-full', right: 'w-[3px] h-2 rounded-full' }[p]
    const focusSize = indStyle === 'dash' ? 'w-9' : focused ? 'w-5' : 'w-2 group-hover:w-4'
    const focusSizeV = indStyle === 'dash' ? 'h-9' : focused ? 'h-5' : 'h-2 group-hover:h-4'
    const posCls = {
      bottom: 'bottom-0.5 left-1/2 -translate-x-1/2', top: 'top-0.5 left-1/2 -translate-x-1/2',
      left: 'left-0.5 top-1/2 -translate-y-1/2', right: 'right-0.5 top-1/2 -translate-y-1/2',
    }[p]
    const grow = p === 'left' || p === 'right' ? focusSizeV : focusSize
    return (
      <span
        className={`absolute ${posCls} ${size} transition-all ${focused ? `${grow} ${indAccent}` : indStyle === 'dash' ? 'bg-slate-500' : 'bg-slate-500 group-hover:w-4 group-hover:h-4'}`}
      />
    )
  }

  const hoverWins = hover ? running.filter((w) => w.appId === hover.appId) : []
  const useCategoryMenu = startMenuStyle === 'category' || (startMenuStyle === 'auto' && isLxqt)
  /* REDSEC 7.0 — the ChromeOS launcher bubble is the DEFAULT start menu */
  const useChromeMenu = startMenuStyle === 'chromeos' || (startMenuStyle === 'auto' && !isLxqt)

  return (
    <>
      {/* Task 76 — panel animations (launch pop + hover bounce) */}
      <style>{`
        @keyframes panelPop { 0% { transform: scale(0.4); opacity: 0; } 60% { transform: scale(1.14); opacity: 1; } 100% { transform: scale(1); } }
        @keyframes panelIconBounce { 0% { transform: translateY(0); } 40% { transform: translateY(-5px); } 72% { transform: translateY(1.5px); } 100% { transform: translateY(0); } }
        .d2p-hover-anim:hover .d2p-icon { animation: panelIconBounce 0.45s ease; }
      `}</style>
      {useChromeMenu ? <ChromeLauncher /> : useCategoryMenu ? <LxqtStartMenu /> : <StartMenu />}
      <SearchPanel />
      <WidgetPanel />
      {/* desktop drop picker — appears while dragging a window over the Task-View button */}
      {deskPicker && <DeskDropPicker active={vdeskActive} count={vdeskCount} windows={windows} />}
      {/* running-window hover preview */}
      {hover && hoverWins.length > 0 && (
        <div
          className="fixed z-[9100] flex animate-[slideUp_0.16s_ease] flex-col gap-1.5"
          style={{ bottom: barH + 6, left: Math.min(Math.max(hover.x, 130), (typeof window !== 'undefined' ? window.innerWidth : 1200) - 130), transform: 'translateX(-50%)' }}
          onMouseEnter={() => {
            if (leaveTimer.current) {
              clearTimeout(leaveTimer.current)
              leaveTimer.current = null
            }
          }}
          onMouseLeave={leaveBtn}
        >
          {hoverWins.map((w) => (
            <button
              key={w.id}
              onClick={() => {
                focusWindow(w.id)
                setHover(null)
              }}
              className="group w-[224px] overflow-hidden rounded-lg border border-white/14 bg-[#171c29]/97 text-left shadow-2xl shadow-black/60 backdrop-blur transition-colors hover:border-sky-400/50"
            >
              {/* mini title bar */}
              <div className="flex items-center gap-1.5 border-b border-white/8 bg-[#1a2130] px-2 py-1.5">
                <AppIcon appId={w.appId} size={13} />
                <span className="min-w-0 flex-1 truncate text-[10.5px] font-medium text-slate-300">{w.title}</span>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label="Close window"
                  onClick={(ev) => {
                    ev.stopPropagation()
                    closeWindow(w.id)
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter') {
                      ev.stopPropagation()
                      closeWindow(w.id)
                    }
                  }}
                  className="flex h-4 w-4 items-center justify-center rounded text-slate-500 hover:bg-rose-600 hover:text-white"
                >
                  <X className="h-2.5 w-2.5" />
                </span>
              </div>
              {/* mini content — live captured thumbnail */}
              <div className="relative h-[104px] overflow-hidden" style={{ background: 'linear-gradient(135deg, #10141f, #1a2130)' }}>
                <WinThumb winId={w.id} appId={w.appId} />
                {w.minimized && <span className="absolute bottom-1.5 right-2 z-10 rounded bg-black/60 px-1.5 py-0.5 text-[9px] text-slate-300">minimized</span>}
              </div>
            </button>
          ))}
        </div>
      )}
      <div
        data-taskbar
        data-taskbar-pos={tbPos}
        onWheel={barWheel}
        className={`fixed z-[8000] flex overflow-hidden backdrop-blur-xl transition-transform duration-200 ${
          tbPos === 'bottom' ? 'flex-row items-center border-t'
          : tbPos === 'top' ? 'flex-row items-center border-b'
          : tbPos === 'left' ? 'flex-col items-center border-r py-1'
          : 'flex-col items-center border-l py-1'
        } ${floats ? 'rounded-2xl border-x border-white/15 shadow-2xl shadow-black/50' : ''} ${vertical ? (isLxqt ? 'gap-0.5 px-0.5' : 'gap-1 px-1') : isLxqt ? 'gap-0.5 px-1' : 'gap-1 px-1.5'} ${shown ? '' : 'pointer-events-none'}`}
        style={{
          ...th.bar(tbColor),
          ...(vertical ? { width: sideW } : { height: barH }),
          ...panelPos,
          transform: shown ? (shownTransform ?? 'translate(0,0)') : hiddenTransform,
          ...(tbImgUrl
            ? { backgroundImage: `url(${tbImgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
            : tbCustomColor
              ? { background: tbCustomColor, backgroundImage: 'none' }
              : {}),
          ...bgOverrideStyle,
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          /* Task 77 — the panel menu is now the GNOME Dash-to-Panel menu from
             the design shot: Terminal · System monitor · Files · Settings,
             Lock taskbar · Dash to Panel Settings, Show Desktop — plus the
             auto-hide quick toggle the panel ships with. */
          const s = useOS.getState()
          const hideOn = s.panelIntellihide !== 'off' || s.taskbarAutoHide
          openCtx(e.clientX, e.clientY, [
            { label: 'Terminal', icon: '▸', onClick: () => openApp('terminal') },
            { label: 'System monitor', icon: '▸', onClick: () => openApp('gpu') },
            { label: 'Files', icon: '▸', onClick: () => openApp('filemanager') },
            { label: 'Settings', icon: '▸', onClick: () => openApp('settings', { section: 'taskbar' }) },
            { separator: true },
            { label: s.taskbarLocked ? 'Unlock taskbar' : 'Lock taskbar', icon: s.taskbarLocked ? '🔓' : '🔒', onClick: () => {
                const st = useOS.getState()
                useOS.getState().set({ taskbarLocked: !st.taskbarLocked })
                useOS.getState().notify({ title: st.taskbarLocked ? 'Taskbar unlocked' : 'Taskbar locked', body: st.taskbarLocked ? 'Pins can change again.' : 'Pinned apps are frozen — unpin/pin is refused.', kind: 'info', emoji: st.taskbarLocked ? '🔓' : '🔒' })
              } },
            { label: hideOn ? 'Panel always visible (stop hiding)' : 'Hide panel over maximized apps', icon: hideOn ? '📌' : '⬛', onClick: () => {
                const next: 'off' | 'maximized' = hideOn ? 'off' : 'maximized'
                useOS.getState().set({ panelIntellihide: next, taskbarAutoHide: false })
                useOS.getState().notify({ title: next === 'maximized' ? 'Panel hides over maximized apps' : 'Panel always visible', body: next === 'maximized' ? 'Maximize any app to take the full screen — the panel returns when you close or minimize it.' : 'The panel never hides again. Change the mode any time in Settings ▸ Panel.', kind: 'info', emoji: next === 'maximized' ? '📉' : '📌' })
              } },
            { label: 'Dash to Panel Settings', icon: '▸', onClick: () => openApp('settings', { section: 'taskbar' }) },
            { separator: true },
            { label: 'Show Desktop', icon: '▸', onClick: () => windows.filter((w) => (w.desk ?? 0) === vdeskActive).forEach((w) => useOS.getState().minimizeWindow(w.id)) },
          ])
        }}
      >
        {/* start button — always left (right-click → customize image / menu color, Task 19) */}
        {showStart && (
        <button
          onClick={() => set({ startOpen: !startOpen, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false })}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            openCtx(e.clientX, e.clientY, [
              { label: 'Customize start image…', icon: '🖼️', onClick: () => pickSkinImage(
                  (nodeId, name) => { useOS.getState().setSkinImage('start', nodeId); useOS.getState().notify({ title: 'Start image applied', body: name, kind: 'success', emoji: '🚀' }) },
                  (msg) => useOS.getState().notify({ title: msg, kind: 'error' })
                ) },
              { label: 'Clear start image', icon: '✖️', disabled: !skinStartIcon, onClick: () => { useOS.getState().clearSkinImage('start'); useOS.getState().notify({ title: 'Start image cleared', kind: 'info' }) } },
              { separator: true },
              { label: 'Start menu color…', icon: '🎨', onClick: () => pickColor((c) => useOS.getState().set({ startBarColor: c }), startBarColor || '#131826') },
              { label: 'Reset start menu color', icon: '↺', disabled: !startBarColor, onClick: () => useOS.getState().set({ startBarColor: null }) },
              { separator: true },
              { label: 'Taskbar settings', icon: '⚙️', onClick: () => openApp('settings', { section: 'theme' }) },
            ])
          }}
          title={isLxqt ? 'REDSEC — LXQt application menu' : 'Start'}
          className={`ml-0.5 flex ${sq} flex-none items-center justify-center overflow-hidden ${isLxqt ? 'gap-1.5 rounded-[4px] px-2' : 'w-11 rounded-xl'} ${th.iconBtn(startOpen)}`}
        >
          {startImgUrl ? (
            <img src={startImgUrl} alt="Start" className="h-full w-full object-cover" draggable={false} />
          ) : profileImgUrl ? (
            <img src={profileImgUrl} alt={username || 'Profile'} className="h-full w-full object-cover" draggable={false} />
          ) : isLxqt ? (
            <>
              <LxqtMouseLogo size={lxqtIcon - 1} />
              <span className="text-[11px] font-semibold tracking-tight text-slate-100">REDSEC</span>
            </>
          ) : tbThemeId === 'redsec6' ? (
            <svg width="24" height="24" viewBox="0 0 100 100" fill="none" aria-hidden>
              <path d="M50 8 L86 22 V48 C86 72 70 86 50 93 C30 86 14 72 14 48 V22 Z" fill="url(#rss6g)" stroke="#38bdf8" strokeWidth="3" />
              {/* BlueStringRay tail-sting glyph */}
              <path d="M30 62 C40 60 44 52 50 52 C56 52 60 60 70 62" stroke="#e0f2fe" strokeWidth="6" strokeLinecap="round" fill="none" />
              <circle cx="38" cy="40" r="4" fill="#e0f2fe" />
              <circle cx="62" cy="40" r="4" fill="#e0f2fe" />
              <defs>
                <linearGradient id="rss6g" x1="14" y1="8" x2="86" y2="93">
                  <stop offset="0" stopColor="#0284c7" />
                  <stop offset="1" stopColor="#0c4a6e" />
                </linearGradient>
              </defs>
            </svg>
          ) : tbThemeId === 'redsec5' ? (
            <svg width="24" height="24" viewBox="0 0 100 100" fill="none" aria-hidden>
              <path d="M50 8 L86 22 V48 C86 72 70 86 50 93 C30 86 14 72 14 48 V22 Z" fill="url(#rss5g)" stroke="#fb7185" strokeWidth="3" />
              <path d="M34 50 L45 61 L67 37" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
              <defs>
                <linearGradient id="rss5g" x1="14" y1="8" x2="86" y2="93">
                  <stop offset="0" stopColor="#e11d48" />
                  <stop offset="1" stopColor="#881337" />
                </linearGradient>
              </defs>
            </svg>
          ) : (
            <svg width="22" height="22" viewBox="0 0 100 100" fill="none">
              <circle cx="50" cy="50" r="44" stroke="#4ade80" strokeWidth="4" opacity="0.5" />
              <path d="M50 14 C38 26 33 33 31 44 C30 51 33 56 38 59 L33 80 L45 65 C47 67 48 67 50 67 C52 67 53 67 55 65 L67 80 L62 59 C67 56 70 51 69 44 C67 33 62 26 50 14 Z" fill="#4ade80" />
            </svg>
          )}
        </button>
        )}
        {/* search + task view — hidden on the slim LXQt panel and on vertical docks */}
        {!isLxqt && !vertical && (showSearch || showTaskView) && (
          <>
            {showSearch && (
            <button
              onClick={() => set({ searchOpen: !searchOpen, startOpen: false })}
              title="Search"
              className={`flex h-10 items-center gap-2 rounded-xl px-3 ${th.iconBtn(searchOpen)}`}
            >
              <Search className="h-4 w-4" />
              <span className="hidden text-xs sm:inline">Search</span>
            </button>
            )}
            {/* task view (virtual desktops) */}
            {showTaskView && (
            <button
              data-taskview-btn=""
              onClick={() => set({ taskViewOpen: !useOS.getState().taskViewOpen, startOpen: false, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false })}
              title={`Task View — ${vdeskCount} desktop${vdeskCount > 1 ? 's' : ''} (Win+Tab) — drop a window here to move it`}
              className={`relative flex h-10 w-11 flex-none items-center justify-center rounded-xl ${th.iconBtn(taskViewOpen || deskPicker)}`}
            >
              <Columns3 className="h-[18px] w-[18px]" />
              {vdeskCount > 1 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-sky-500 px-1 text-[8.5px] font-bold text-white shadow">
                  {vdeskCount}
                </span>
              )}
            </button>
            )}
          </>
        )}

        {/* LXQt quicklaunch — pinned launchers, or the classic “Drop application icons here” hint (horizontal only) */}
        {isLxqt && !vertical && (
          <>
            <span aria-hidden className="mx-0.5 h-5 w-px flex-none bg-white/12" />
            {pinned.length === 0 ? (
              <span className="flex-none select-none px-2 text-[9.5px] leading-[1.25] text-[#7a8087]" title="Quick launch — right-click an app → Pin to quicklaunch">
                Drop application icons
                <br />
                here
              </span>
            ) : (
              <div className="flex min-w-0 flex-none items-center gap-0.5 overflow-x-auto os-scroll-nobar">
                {pinned.map((appId) => {
                  const qwin = running.find((w) => w.appId === appId)
                  const qname = appId.startsWith('inst:') ? installedApps.find((a) => a.id === appId.slice(5))?.name || 'App' : APP_META[appId]?.name || appId
                  return (
                    <button
                      key={appId}
                      onClick={() => {
                        if (!qwin) openApp(appId)
                        else if (focusedWin === qwin.id && !qwin.minimized) minimizeWindow(qwin.id)
                        else focusWindow(qwin.id)
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        openCtx(e.clientX, e.clientY, [
                          { label: taskbarPinned.includes(appId) ? 'Unpin from quicklaunch' : 'Pin to quicklaunch', icon: '📌', onClick: () => togglePin(appId) },
                          { label: 'Open new window', icon: '🪟', onClick: () => openApp(appId, { fresh: Date.now() }) },
                        ])
                      }}
                      title={qname}
                      className={`flex ${sq} flex-none items-center justify-center rounded-[4px] ${th.appBtn(!!(qwin && focusedWin === qwin.id && !qwin.minimized))}`}
                    >
                      <AppIcon appId={appId} size={lxqtIcon} />
                    </button>
                  )
                })}
              </div>
            )}
            <span aria-hidden className="mx-0.5 h-5 w-px flex-none bg-white/12" />
          </>
        )}

        {/* task buttons — running windows (icon + title on LXQt, icon-only elsewhere) */}
        <div
          className={vertical
            ? `flex min-w-0 flex-1 flex-col items-center overflow-y-auto os-scroll-nobar py-1`
            : `flex min-w-0 flex-1 items-center overflow-x-auto os-scroll-nobar ${align === 'center' ? 'justify-center' : 'justify-start'}`}
          style={{ gap: iconPad }}
        >
          {taskIds.map((appId) => {
            const win = running.find((w) => w.appId === appId)
            const isRunning = !!win
            const isFocused = win && focusedWin === win.id && !win.minimized
            const name = appId.startsWith('inst:') ? installedApps.find((a) => a.id === appId.slice(5))?.name || 'App' : APP_META[appId]?.name || appId
            return (
              <div key={appId} className="relative flex-none">
                <button
                  data-appbtn=""
                  onClick={() => appClick(appId)}
                  onWheel={(e) => appWheel(appId, e)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    openCtx(e.clientX, e.clientY, [
                      { label: taskbarPinned.includes(appId) ? 'Unpin from taskbar' : 'Pin to taskbar', icon: '📌', onClick: () => togglePin(appId) },
                      ...(win ? [{ label: 'Close window', icon: '❌', danger: true, onClick: () => closeWindow(win.id) } as never] : []),
                      { label: 'Open new window', icon: '🪟', onClick: () => openApp(appId, { fresh: Date.now() }) },
                    ])
                  }}
                  onMouseEnter={(e) => enterBtn(appId, e)}
                  onMouseLeave={leaveBtn}
                  title={tooltip ? name : undefined}
                  className={`group relative flex ${sq} items-center justify-center ${isLxqt ? 'gap-1.5 rounded-[4px] px-2' : 'rounded-xl'} ${animateHover ? 'd2p-hover-anim' : ''} ${popIds.has(appId) && !isLxqt ? 'animate-[panelPop_0.38s_cubic-bezier(0.34,1.56,0.64,1)]' : ''} ${th.appBtn(!!isFocused)}`}
                  style={isLxqt ? undefined : { width: iconSize + 20, height: Math.min(40, Math.max(30, barH - 12)) }}
                >
                  <span className="d2p-icon flex items-center justify-center">
                    <AppIcon appId={appId} size={isLxqt ? lxqtIcon : iconSize} />
                  </span>
                  {isLxqt && isRunning && !vertical && (
                    <span className={`max-w-[130px] truncate text-[11px] leading-none ${win?.minimized ? 'italic text-[#8a9097]' : 'text-[#d8dbde]'}`}>{name}</span>
                  )}
                  {isRunning && !isLxqt && indicatorEl(!!isFocused)}
                </button>
              </div>
            )
          })}
        </div>

        {/* right tray — LXQt slim set: guard · notifications · night light · volume · clock */}
        <div
          data-taskbar-tray
          className={vertical ? 'mt-auto flex flex-none flex-col items-center gap-0.5 pb-1' : 'ml-auto flex flex-none items-center gap-0.5'}
          style={{ gap: itemPad >= 0 ? itemPad : undefined, fontSize: trayFont > 0 ? trayFont : undefined }}
        >
          {recording && !vertical && (
            <span className="mr-1 flex items-center gap-1.5 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" /> REC
            </span>
          )}
          {isLxqt ? (
            <>
              {showTray && (
                <>
                  {/* red monitor dot — Velikan applet (reference panel) */}
                  <TrayBtn
                    icon={<span aria-hidden className="block h-[13px] w-[13px] rounded-full border-[3px] border-[#2eb84a] bg-[#0e110e]" />}
                    title="Booster App — system monitor"
                    sizeCls={`${sq} ${sqW} rounded-[4px]`}
                    cls={th.iconBtn(false)}
                    onClick={() => openApp('gpu')}
                  />
                  <TrayBtn
                    icon={useOS.getState().dnd ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                    title="Notifications"
                    sizeCls={`${sq} ${sqW} rounded-[4px]`}
                    iconCls={tbIcon}
                    cls={th.iconBtn(!!useOS.getState().notifOpen)}
                    onClick={() => set({ notifOpen: !useOS.getState().notifOpen, widgetOpen: false, startOpen: false })}
                  />
                  <TrayBtn
                    icon={nightLight ? <Moon className="h-4 w-4 text-amber-300" /> : <Sun className="h-4 w-4" />}
                    title="Night light"
                    sizeCls={`${sq} ${sqW} rounded-[4px]`}
                    iconCls={tbIcon}
                    cls={th.iconBtn(false)}
                    onClick={() => useOS.getState().set({ nightLight: !nightLight })}
                  />
                  <TrayBtn
                    icon={volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    title={`Volume ${volume}% — quick settings`}
                    sizeCls={`${sq} ${sqW} rounded-[4px]`}
                    iconCls={tbIcon}
                    cls={th.iconBtn(!!useOS.getState().widgetOpen)}
                    onClick={() => set({ widgetOpen: !useOS.getState().widgetOpen, notifOpen: false, startOpen: false })}
                  />
                </>
              )}
              {showClock && (
                <button
                  onClick={() => set({ notifOpen: !useOS.getState().notifOpen, widgetOpen: false, startOpen: false })}
                  title="Clock — notifications & calendar"
                  className={`relative flex ${sq} flex-none items-center justify-center rounded-[4px] px-1.5 font-medium tabular-nums text-[#d6d9dc] ${th.iconBtn(!!useOS.getState().notifOpen)}`}
                  style={trayFont > 0 ? { fontSize: trayFont } : undefined}
                >
                  {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {useOS.getState().notifications.length > 0 && (
                    <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-sky-400" />
                  )}
                </button>
              )}
            </>
          ) : (
            <>
              {showTray && (
                <>
                  <TrayBtn
                    icon={fsActive ? <Minimize className="h-4 w-4 text-sky-300" /> : <Maximize className="h-4 w-4" />}
                    title={fsActive ? `Exit full screen (F11) — ${window.screen.width} × ${window.screen.height}` : `Full screen — ${window.screen.width} × ${window.screen.height} (F11)`}
                    cls={th.iconBtn(fsActive)}
                    onClick={() => void toggleFullscreen()}
                  />
                  <TrayBtn icon={<Home className="h-4 w-4" />} title="Show desktop" cls={th.iconBtn(false)} onClick={() => { windows.filter((w) => (w.desk ?? 0) === vdeskActive).forEach((w) => minimizeWindow(w.id)) }} />
                  <TrayBtn icon={airplane ? <Plane className="h-4 w-4 text-amber-300" /> : wifi ? <Wifi className="h-4 w-4 text-sky-300" /> : <WifiOff className="h-4 w-4 text-slate-500" />} title="WiFi" cls={th.iconBtn(false)} onClick={() => useOS.getState().set({ wifi: !wifi, airplane: false })} />
                  <TrayBtn icon={bluetooth && !airplane ? <Bluetooth className="h-4 w-4 text-sky-300" /> : <BluetoothOff className="h-4 w-4 text-slate-500" />} title="Bluetooth" cls={th.iconBtn(false)} onClick={() => useOS.getState().set({ bluetooth: !airplane && !bluetooth ? true : !bluetooth, airplane: false })} />
                  <TrayBtn icon={nightLight ? <Moon className="h-4 w-4 text-amber-300" /> : <Sun className="h-4 w-4" />} title="Night light" cls={th.iconBtn(false)} onClick={() => useOS.getState().set({ nightLight: !nightLight })} />
                  <TrayBtn icon={<LayoutGrid className="h-4 w-4" />} title="Widgets & quick settings" cls={th.iconBtn(!!useOS.getState().widgetOpen)} onClick={() => set({ widgetOpen: !useOS.getState().widgetOpen, notifOpen: false, startOpen: false })} />
                </>
              )}
              {showClock && (
                <button
                  onClick={() => set({ notifOpen: !useOS.getState().notifOpen, widgetOpen: false, startOpen: false })}
                  title="Notifications & clock"
                  className={`relative flex h-10 ${vertical ? 'w-10 flex-col items-center' : 'flex-col items-end'} justify-center rounded-xl px-2 leading-tight ${th.iconBtn(!!useOS.getState().notifOpen)}`}
                >
                  <span className="font-semibold tabular-nums text-slate-200 transition-colors" style={trayFont > 0 ? { fontSize: trayFont } : undefined}>
                    {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {!vertical && (
                    <span className="tabular-nums text-slate-400 transition-colors" style={trayFont > 0 ? { fontSize: Math.max(9, trayFont - 1) } : undefined}>
                      {now.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' })}
                    </span>
                  )}
                  {useOS.getState().notifications.length > 0 && (
                    <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-sky-400" />
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </>
  )
}

function TrayBtn({ icon, title, onClick, active, cls, sizeCls, iconCls }: { icon: React.ReactNode; title: string; onClick: () => void; active?: boolean; cls?: string; sizeCls?: string; iconCls?: string }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`flex items-center justify-center ${sizeCls || 'h-10 w-9 rounded-xl'} ${cls || `text-slate-300 transition-all hover:bg-white/10 ${active ? 'bg-white/10' : ''}`}`}
    >
      {iconCls ? <span className={`flex ${iconCls}`}>{icon}</span> : icon}
    </button>
  )
}
