// REDSEC v5.0 — Window frame: drag, resize, snap, snap-layouts flyout, split-screen, min/max/close
'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { X, Minus } from 'lucide-react'
import { useOS } from '@/lib/os/store'
import { APP_META, openCtx } from '@/lib/os/store'
import type { SnapZone, WinState } from '@/lib/os/types'
import { panelPx, taskbarMaxRect, workAreaRect, SNAP_FRACTIONS, SNAP_EAST_PARTNER, SNAP_SOUTH_PARTNER } from '@/lib/os/types'
import { AppIcon } from './AppIcon'
import { pickColor } from '@/lib/os/skin'

/* Win-11-style snap layout templates: each cell is a clickable zone
   gridTemplate shorthand = rows / columns */
const SNAP_LAYOUTS: { zones: SnapZone[]; grid: string; label: string }[] = [
  { zones: ['left', 'right'], grid: '1fr / 1fr 1fr', label: 'Side by side' },
  { zones: ['third-l', 'third-c', 'third-r'], grid: '1fr / 1fr 1fr 1fr', label: 'Thirds' },
  { zones: ['twoleft', 'tworight'], grid: '1fr / 2fr 1fr', label: 'Big left' },
  { zones: ['tl', 'tr', 'bl', 'br'], grid: '1fr 1fr / 1fr 1fr', label: 'Quad' },
]

const ZONE_TITLE: Record<SnapZone, string> = {
  left: 'Left half', right: 'Right half', top: 'Full screen',
  'third-l': 'Left third', 'third-c': 'Center third', 'third-r': 'Right third',
  twoleft: 'Wide left — two thirds', tworight: 'Wide right — two thirds',
  tl: 'Top-left quarter', tr: 'Top-right quarter', bl: 'Bottom-left quarter', br: 'Bottom-right quarter',
}

/* Fixed-position flyout anchored to the maximize button — escapes the window's
   overflow-hidden so it can never be clipped. Hover-intent lives in the parent:
   onEnter/onLeave keep it alive only while the pointer is over button OR flyout. */
function SnapLayoutsFlyout({
  onPick, onClose, onEnter, onLeave, activeZone, pos,
}: {
  onPick: (z: SnapZone) => void
  onClose: () => void
  onEnter: () => void
  onLeave: () => void
  activeZone?: SnapZone | null
  pos: { top: number; right: number }
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const t = setTimeout(() => {
      window.addEventListener('mousedown', h)
      window.addEventListener('keydown', k)
    }, 0)
    return () => {
      clearTimeout(t)
      window.removeEventListener('mousedown', h)
      window.removeEventListener('keydown', k)
    }
  }, [onClose])
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Snap layouts"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="fixed z-[10050] w-[228px] rounded-xl border border-white/12 bg-[#161b29]/98 p-2.5 shadow-2xl shadow-black/70 backdrop-blur-xl animate-[popIn_0.14s_ease] max-h-[calc(100vh-56px)] overflow-y-auto os-scroll"
      style={{ top: pos.top, right: pos.right }}
    >
      <div className="mb-1.5 flex items-center justify-between px-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Snap layouts</span>
        <kbd className="rounded bg-white/8 px-1 py-px text-[9px] text-slate-400">Win+Z</kbd>
      </div>
      <div className="space-y-1.5">
        {SNAP_LAYOUTS.map((L, li) => (
          <div key={li}>
            <div
              className="grid gap-[3px] rounded-lg"
              style={{ gridTemplate: L.grid, height: li === 3 ? 52 : 40 }}
            >
              {L.zones.map((z) => {
                const active = z === activeZone
                return (
                  <button
                    key={z}
                    onClick={() => onPick(z)}
                    title={active ? `${ZONE_TITLE[z]} — current` : ZONE_TITLE[z]}
                    aria-label={ZONE_TITLE[z]}
                    className={`rounded-[5px] border transition-all duration-100 ${
                      active
                        ? 'border-sky-300/90 bg-sky-400/30 shadow-[0_0_10px_rgba(56,189,248,0.35)]'
                        : 'border-white/10 bg-slate-700/50 hover:scale-[1.05] hover:border-sky-400/70 hover:bg-sky-500/25'
                    }`}
                  />
                )
              })}
            </div>
            <div className="mt-0.5 px-0.5 text-[9px] text-slate-600">{L.label}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

interface DragState {
  mode: 'move' | 'resize-e' | 'resize-s' | 'resize-se'
  startX: number
  startY: number
  origX: number
  origY: number
  origW: number
  origH: number
  /* split-screen partners sharing the dragged divider — they resize in
     lock-step so the tiled layout never leaves gaps or overlaps */
  ePair?: { id: string; origX: number; origW: number } | null
  sPair?: { id: string; origY: number; origH: number } | null
}

/* Aero-Shake detector: ≥4 horizontal direction reversals (≥10px each) within 1.1s */
interface ShakeSample {
  t: number
  x: number
}
function shakeDetected(samples: ShakeSample[]): boolean {
  const now = performance.now()
  const recent = samples.filter((s) => now - s.t < 1100)
  if (recent.length < 6) return false
  let reversals = 0
  let dir = 0
  let lastX = recent[0].x
  for (let i = 1; i < recent.length; i++) {
    const dx = recent[i].x - lastX
    if (Math.abs(dx) < 10) continue
    const nd = dx > 0 ? 1 : -1
    if (dir !== 0 && nd !== dir) reversals++
    dir = nd
    lastX = recent[i].x
  }
  return reversals >= 4
}

/* ================= Task 77 — WINDOW PANEL button cluster =================
   The min / max / close buttons rendered from the user's Settings ▸ Window
   Panel customization: position, shape (macOS traffic lights, circles,
   squares, rounded, pill), size, gap, per-button colors and order —
   permanent for the whole OS. */
function btnRadius(shape: WinShape, size: number): string {
  switch (shape) {
    case 'macos': return '50%'
    case 'circle': return '50%'
    case 'square': return '0px'
    case 'pill': return `${size}px`
    case 'rounded':
    default: return '6px'
  }
}

type WinShape = 'macos' | 'circle' | 'square' | 'rounded' | 'pill'

function WinBtnCluster({ win, layoutsOpen, maxBtnRef, openLayouts, cancelLayouts, closeLayouts }: {
  win: WinState
  layoutsOpen: boolean
  maxBtnRef: React.RefObject<HTMLButtonElement | null>
  openLayouts: () => void
  cancelLayouts: () => void
  closeLayouts: () => void
}) {
  const toggleMaximize = useOS((s) => s.toggleMaximize)
  const minimizeWindow = useOS((s) => s.minimizeWindow)
  const closeWindow = useOS((s) => s.closeWindow)
  const pos = useOS((s) => s.winBtnPos)
  const shape = useOS((s) => s.winBtnShape) as WinShape
  const size = useOS((s) => s.winBtnSize)
  const gap = useOS((s) => s.winBtnGap)
  const cMin = useOS((s) => s.winBtnColorMin)
  const cMax = useOS((s) => s.winBtnColorMax)
  const cClose = useOS((s) => s.winBtnColorClose)
  const glyph = useOS((s) => s.winBtnGlyph)
  const order = useOS((s) => s.winBtnOrder)

  const h = Math.max(9, Math.min(20, size))
  const w = shape === 'pill' ? Math.round(h * 1.55) : h
  const radius = btnRadius(shape, h)
  const glyphColor = 'rgba(0,0,0,0.62)'
  const glyphSize = Math.max(7, Math.round(h * 0.62))

  const btnStyle = (color: string): React.CSSProperties => ({
    width: w, height: h, minWidth: w,
    borderRadius: radius,
    background: color,
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.32), 0 1px 2.5px rgba(0,0,0,0.45)',
    border: '1px solid rgba(0,0,0,0.22)',
  })

  const Min = (
    <button key="min" onClick={() => minimizeWindow(win.id)} title="Minimize" style={btnStyle(cMin)}
      className="inline-flex items-center justify-center transition-transform hover:brightness-110 active:scale-90">
      {glyph && <Minus style={{ width: glyphSize, height: glyphSize, color: glyphColor }} strokeWidth={3.2} />}
    </button>
  )
  const Max = (
    <button key="max" ref={maxBtnRef}
      onClick={() => { closeLayouts(); toggleMaximize(win.id) }}
      onMouseEnter={openLayouts}
      onMouseLeave={cancelLayouts}
      title={win.maximized ? 'Restore — hover for snap layouts' : 'Maximize — hover for snap layouts'}
      style={{ ...btnStyle(cMax), opacity: layoutsOpen ? 0.85 : 1 }}
      className="inline-flex items-center justify-center transition-transform hover:brightness-110 active:scale-90">
      {glyph && (win.maximized
        ? <svg width={glyphSize} height={glyphSize} viewBox="0 0 10 10" fill="none"><rect x="1" y="3" width="6" height="6" rx="1" stroke={glyphColor} strokeWidth="1.4" /><path d="M3.4 3V1.6h5V6.6H7" stroke={glyphColor} strokeWidth="1.4" /></svg>
        : <svg width={glyphSize} height={glyphSize} viewBox="0 0 10 10" fill="none"><rect x="1.2" y="1.2" width="7.6" height="7.6" rx="1.4" stroke={glyphColor} strokeWidth="1.5" /></svg>)}
    </button>
  )
  const Close = (
    <button key="close" onClick={() => closeWindow(win.id)} title="Close" style={btnStyle(cClose)}
      className="inline-flex items-center justify-center transition-transform hover:brightness-110 active:scale-90">
      {glyph && <X style={{ width: glyphSize, height: glyphSize, color: glyphColor }} strokeWidth={3.2} />}
    </button>
  )

  const cluster = order === 'close-max-min' ? [Close, Max, Min] : [Min, Max, Close]
  return (
    <div
      className="flex items-center"
      style={{ gap: Math.max(2, Math.min(16, gap)), flexDirection: pos === 'left' ? 'row' : 'row' }}
      data-win-panel-btns=""
    >
      {cluster}
    </div>
  )
}

export function WindowFrame({ win, children, deskHidden }: { win: WinState; children: React.ReactNode; deskHidden?: boolean }) {
  const { focusWindow, closeWindow, minimizeWindow, toggleMaximize, snapWindow, setSnapPreview, moveWindow, focusedWin } = useOS()
  const snapPreview = useOS((s) => s.snapPreview)
  const isClosing = useOS((s) => s.closing.includes(win.id))
  const isMinimizing = useOS((s) => s.minimizing.includes(win.id))
  const tbH = useOS((s) => panelPx(s.taskbarTheme, s.panelSize, s.panelThickness))
  const taskbarPos = useOS((s) => s.taskbarPos)
  /* Task 76 — Dash to Panel: vertical docks use the custom thickness as their width */
  const sideW = useOS((s) => (taskbarPos === 'left' || taskbarPos === 'right') && typeof s.panelThickness === 'number' && s.panelThickness >= 24 ? s.panelThickness : undefined)
  /* Task 19 — window panel (title bar) custom color, set from Settings → Theme or the title-bar menu */
  const windowBarColor = useOS((s) => s.windowBarColor)
  /* Black Sea dev customization — developer window shape (corner radius) */
  const devWinRadius = useOS((s) => s.devWinRadius)
  /* Task 77 — Window Panel customization (position of the button cluster) */
  const winBtnPos = useOS((s) => s.winBtnPos)
  const dragRef = useRef<DragState | null>(null)
  const [dragging, setDragging] = useState(false)
  const [layoutsOpen, setLayoutsOpen] = useState(false)
  const [flyoutPos, setFlyoutPos] = useState({ top: 40, right: 12 })
  const [shaken, setShaken] = useState(false) // wobble animation on aero-shake trigger
  const shakeSamples = useRef<ShakeSample[]>([])
  const layoutTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const maxBtnRef = useRef<HTMLButtonElement>(null)
  const meta = APP_META[win.appId.split(':')[0]]
  const focused = focusedWin === win.id

  const onPointerDown = useCallback(
    (e: React.PointerEvent, mode: DragState['mode']) => {
      e.preventDefault()
      focusWindow(win.id)
      /* split-screen: find the neighbour zone(s) sharing the dragged divider so
         both halves resize together (Windows-style split) */
      let ePair: DragState['ePair'] = null
      let sPair: DragState['sPair'] = null
      if (win.snap) {
        const zone = win.snap
        const wins = useOS.getState().windows
        if (mode === 'resize-e' || mode === 'resize-se') {
          const ez = SNAP_EAST_PARTNER[zone]
          const p = ez ? wins.find((w) => w.id !== win.id && !w.minimized && w.snap === ez) : undefined
          if (p) ePair = { id: p.id, origX: p.x, origW: p.w }
        }
        if (mode === 'resize-s' || mode === 'resize-se') {
          const sz = SNAP_SOUTH_PARTNER[zone]
          const p = sz ? wins.find((w) => w.id !== win.id && !w.minimized && w.snap === sz) : undefined
          if (p) sPair = { id: p.id, origY: p.y, origH: p.h }
        }
      }
      dragRef.current = { mode, startX: e.clientX, startY: e.clientY, origX: win.x, origY: win.y, origW: win.w, origH: win.h, ePair, sPair }
      setDragging(true)
      ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    },
    [win, focusWindow]
  )

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const dx = e.clientX - d.startX
      const dy = e.clientY - d.startY
      if (d.mode === 'move') {
        // dragging a maximized/snapped window restores it under cursor
        if (win.maximized || win.snap) {
          const prev = win.prev || { x: 60, y: 40, w: Math.min(960, window.innerWidth - 120), h: Math.min(640, window.innerHeight - 160) }
          const nx = e.clientX - prev.w / 2
          const ny = Math.max(0, e.clientY - 18)
          useOS.setState({ windows: useOS.getState().windows.map((w) => (w.id === win.id ? { ...w, maximized: false, snap: null, x: nx, y: ny, w: prev.w, h: prev.h, prev: null } : w)) })
          dragRef.current = { ...d, startX: e.clientX, startY: e.clientY, origX: nx, origY: ny, origW: prev.w, origH: prev.h }
          return
        }
        moveWindow(win.id, Math.max(-win.w + 120, d.origX + dx), Math.max(0, d.origY + dy))
        // aero-shake: jiggle the window left/right rapidly → focus it by hiding the rest
        shakeSamples.current.push({ t: performance.now(), x: e.clientX })
        if (shakeDetected(shakeSamples.current)) {
          shakeSamples.current = []
          useOS.getState().aeroShake(win.id)
          setShaken(true)
          setTimeout(() => setShaken(false), 350)
        }
        // snap zones detection: corners → quarters, left/right edges → halves,
        // top edge → maximize (the right edge was dead before — it never snapped)
        const H = window.innerHeight
        const W = window.innerWidth
        const edge = 28
        const corner = 72
        if (e.clientX <= corner && e.clientY <= corner) setSnapPreview('tl')
        else if (e.clientX >= W - corner && e.clientY <= corner) setSnapPreview('tr')
        else if (e.clientX <= corner && e.clientY >= H - corner) setSnapPreview('bl')
        else if (e.clientX >= W - corner && e.clientY >= H - corner) setSnapPreview('br')
        else if (e.clientX <= edge) setSnapPreview('left')
        else if (e.clientX >= W - edge) setSnapPreview('right')
        else if (e.clientY <= 6) setSnapPreview('top')
        else setSnapPreview(null)
        // hovering the Task-View button while dragging → open the desktop drop picker.
        // The picker LATCHES open (no auto-close when the pointer leaves for a card);
        // it is always dismissed on pointerup.
        const tvBtn = document.querySelector('[data-taskview-btn]')
        if (tvBtn) {
          const r = tvBtn.getBoundingClientRect()
          const over = e.clientX >= r.left - 6 && e.clientX <= r.right + 6 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 14
          if (over && !useOS.getState().deskPicker) useOS.setState({ deskPicker: true })
        }
      } else {
        /* resize: snapped (split-screen) windows keep their snap flag, move the
           shared divider together with their partner zone, and stay clamped to
           the dock-aware work area. Free windows resize as before. */
        const minW = 360
        const minH = 240
        const st = useOS.getState()
        const wa = workAreaRect(st.taskbarPos, panelPx(st.taskbarTheme, st.panelSize, st.panelThickness), st.panelThickness ?? undefined)
        const patch: { w?: number; h?: number } = {}
        let ePartner: { id: string; x: number; w: number } | null = null
        let sPartner: { id: string; y: number; h: number } | null = null
        if (d.mode === 'resize-e' || d.mode === 'resize-se') {
          let w = Math.max(minW, d.origW + dx)
          if (d.ePair) {
            // divider travel is clamped so the partner keeps its minimum width
            w = Math.min(w, Math.max(minW, d.ePair.origX + d.ePair.origW - minW - d.origX))
            ePartner = { id: d.ePair.id, x: d.origX + w, w: d.ePair.origX + d.ePair.origW - (d.origX + w) }
          } else {
            w = Math.min(w, wa.x + wa.w - d.origX)
          }
          patch.w = w
        }
        if (d.mode === 'resize-s' || d.mode === 'resize-se') {
          let h = Math.max(minH, d.origH + dy)
          if (d.sPair) {
            h = Math.min(h, Math.max(minH, d.sPair.origY + d.sPair.origH - minH - d.origY))
            sPartner = { id: d.sPair.id, y: d.origY + h, h: d.sPair.origY + d.sPair.origH - (d.origY + h) }
          } else {
            h = Math.min(h, wa.y + wa.h - d.origY)
          }
          patch.h = h
        }
        useOS.setState({
          windows: useOS.getState().windows.map((w2) => {
            if (w2.id === win.id) return { ...w2, ...patch }
            if (ePartner && w2.id === ePartner.id) return { ...w2, x: ePartner.x, w: ePartner.w }
            if (sPartner && w2.id === sPartner.id) return { ...w2, y: sPartner.y, h: sPartner.h }
            return w2
          }),
        })
      }
    }
    const onUp = (e: PointerEvent) => {
      const zone = useOS.getState().snapPreview
      // dropping on the desktop-picker popover (or taskbar area) → move between virtual desktops
      if (dragRef.current?.mode === 'move') {
        const dropEl = document.elementsFromPoint(e.clientX, e.clientY).find((el) => (el as HTMLElement).dataset?.deskDrop !== undefined) as HTMLElement | undefined
        if (dropEl) {
          const target = dropEl.dataset.deskDrop
          const st = useOS.getState()
          if (target === 'new') {
            st.addDesktop(false)
            const nd = useOS.getState().vdeskCount - 1
            st.moveWinToDesktop(win.id, nd)
            st.notify({ title: `Window moved to new Desktop ${nd + 1}`, kind: 'info', emoji: '🖥️', app: 'taskview' })
          } else if (target !== undefined && parseInt(target) !== (win.desk ?? 0)) {
            const nd = parseInt(target)
            st.moveWinToDesktop(win.id, nd)
            st.notify({ title: `Window moved to Desktop ${nd + 1}`, kind: 'info', emoji: '🖥️', app: 'taskview' })
          }
        } else if (zone) {
          snapWindow(win.id, zone)
        } else {
          setSnapPreview(null)
        }
      } else {
        setSnapPreview(null)
      }
      if (useOS.getState().deskPicker) useOS.setState({ deskPicker: false })
      shakeSamples.current = []
      dragRef.current = null
      setDragging(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [dragging, win, moveWindow, snapWindow, setSnapPreview])

  /* ---------- snap-layouts flyout: hover-intent open/close ----------
     Opens ~380ms after hovering the maximize button; closes when the pointer
     leaves BOTH the button and the flyout (320ms grace so crossing the gap
     never flickers), on Escape, on outside mousedown, on window drag/resize,
     and when the button itself is clicked. No more latched/stuck popup. */
  const disarmClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }, [])

  const closeLayouts = useCallback(() => {
    disarmClose()
    if (layoutTimer.current) {
      clearTimeout(layoutTimer.current)
      layoutTimer.current = null
    }
    setLayoutsOpen(false)
  }, [disarmClose])

  const armClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null
      setLayoutsOpen(false)
    }, 320)
  }, [])

  const openFlyoutNow = useCallback(() => {
    const r = maxBtnRef.current?.getBoundingClientRect()
    if (r) {
      setFlyoutPos({
        top: Math.min(r.bottom + 6, window.innerHeight - 60),
        right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - 240)),
      })
    }
    disarmClose()
    setLayoutsOpen(true)
  }, [disarmClose])

  const openLayouts = useCallback(() => {
    disarmClose()
    if (layoutTimer.current) clearTimeout(layoutTimer.current)
    layoutTimer.current = setTimeout(() => {
      layoutTimer.current = null
      openFlyoutNow()
    }, 380)
  }, [disarmClose, openFlyoutNow])

  /* pointer left the maximize button: cancel the pending open; if the flyout is
     already on screen, start the grace timer (the flyout's onEnter cancels it) */
  const cancelLayouts = useCallback(() => {
    if (layoutTimer.current) {
      clearTimeout(layoutTimer.current)
      layoutTimer.current = null
    }
    armClose()
  }, [armClose])

  /* unmount (minimize/close mid-hover): drop any pending timers */
  useEffect(
    () => () => {
      if (layoutTimer.current) clearTimeout(layoutTimer.current)
      if (closeTimer.current) clearTimeout(closeTimer.current)
    },
    []
  )

  /* Win+Z → toggle snap layouts for the focused window (before early return to keep hook order) */
  useEffect(() => {
    const h = () => {
      if (useOS.getState().focusedWin === win.id) {
        if (layoutsOpen) closeLayouts()
        else openFlyoutNow()
      }
    }
    window.addEventListener('os-snap-layouts', h)
    return () => window.removeEventListener('os-snap-layouts', h)
  }, [win.id, layoutsOpen, closeLayouts, openFlyoutNow])

  /* Task 69 — minimize/other-desk windows are NEVER unmounted. The old
     `if (win.minimized) return null` destroyed the whole app subtree on every
     minimize, so restoring an app restarted its task from scratch. Windows now
     stay MOUNTED and are only parked invisible (visibility+opacity, pointer
     events + inert off) — timers, streams, media, AI answers and every bit of
     app state keep running while minimized and survive the restore. */
  const hidden = win.minimized || !!deskHidden

  const anim = isClosing
    ? 'animate-[winClose_0.17s_ease_forwards] pointer-events-none'
    : isMinimizing
      ? 'animate-[winMin_0.15s_ease_forwards] pointer-events-none'
      : hidden
        ? '' /* parked: no animation — winOpen replays on restore for the pop */
        : 'animate-[winOpen_0.18s_ease]'

  const style: React.CSSProperties = {
    left: win.x,
    top: win.y,
    width: win.w,
    height: win.h,
    zIndex: win.z,
  }
  /* Black Sea — developer window shape: custom corner radius (stock = undefined) */
  if (devWinRadius != null && !win.maximized && !win.snap) {
    style.borderRadius = devWinRadius
  }
  /* maximized = fill the ENTIRE screen on the taskbar's side of the dock
     (Task 26: dock can be bottom / top / left / right). Viewport units survive resizes. */
  if (win.maximized) {
    const rect = taskbarMaxRect(taskbarPos, tbH, sideW)
    style.left = rect.left
    style.top = rect.top
    style.width = rect.width
    style.height = rect.height
  }

  return (
    <>
      {/* snap preview — dock-aware: the highlighted zone is drawn INSIDE the
          work area (halves, thirds, quarters and full), never over the dock */}
      {win.id === focusedWin && snapPreview && SNAP_FRACTIONS[snapPreview] && (() => {
        const f = SNAP_FRACTIONS[snapPreview]
        const wa = workAreaRect(taskbarPos, tbH, sideW)
        const inset = f.fw >= 0.99 && f.fh >= 0.99 ? 6 : 0
        const cls =
          inset > 0
            ? 'rounded-xl'
            : f.fx <= 0 && f.fx + f.fw >= 0.99
              ? 'rounded-xl'
              : f.fx <= 0
                ? 'rounded-r-xl'
                : f.fx + f.fw >= 0.99
                  ? 'rounded-l-xl'
                  : 'rounded-lg'
        return (
          <div
            className={`pointer-events-none fixed z-[9999] border-2 border-sky-400/60 bg-sky-400/10 backdrop-blur-sm ${cls}`}
            style={{
              left: wa.x + f.fx * wa.w + inset,
              top: wa.y + f.fy * wa.h + inset,
              width: f.fw * wa.w - inset * 2,
              height: f.fh * wa.h - inset * 2,
            }}
          />
        )
      })()}
      <div
        data-win-id={win.id}
        data-win-frame=""
        aria-hidden={hidden || undefined}
        inert={hidden || undefined}
        className={`fixed flex ${anim} flex-col overflow-hidden border shadow-2xl ${
          focused ? 'border-sky-400/30 shadow-black/70' : 'border-white/10 shadow-black/40'
        } ${win.maximized || win.snap ? 'rounded-none' : devWinRadius != null ? '' : 'rounded-xl'} ${dragging ? 'select-none' : ''} ${shaken ? 'animate-[shakeW_0.32s_ease]' : ''} ${hidden ? 'invisible opacity-0' : ''}`}
        style={{
          ...style,
          background: '#10141f',
          pointerEvents: hidden ? 'none' : undefined,
          transition: dragging
            ? 'none'
            : 'left 0.16s ease, top 0.16s ease, width 0.16s ease, height 0.16s ease, box-shadow 0.2s ease, border-color 0.2s ease',
        }}
        onPointerDown={() => focusWindow(win.id)}
      >
        {/* title bar */}
        <div
          className={`relative flex h-9 flex-none cursor-default items-center justify-between border-b px-2.5 ${
            focused ? 'border-sky-400/15 bg-[#1a2130]' : 'border-white/8 bg-[#151a26]'
          }`}
          style={
            windowBarColor
              ? { background: focused ? windowBarColor : `${windowBarColor}cc` }
              : focused
                ? { backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.045) 0%, rgba(255,255,255,0) 55%)' }
                : undefined
          }
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return
            closeLayouts()
            onPointerDown(e, 'move')
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            const st = useOS.getState()
            const desks = Array.from({ length: st.vdeskCount }, (_, i) => i)
            openCtx(e.clientX, e.clientY, [
              { label: 'Title-bar color…', icon: '🎨', onClick: () => pickColor((c) => useOS.getState().set({ windowBarColor: c }), useOS.getState().windowBarColor || '#1a2130') },
              { label: 'Reset title-bar color', icon: '↺', disabled: !useOS.getState().windowBarColor, onClick: () => useOS.getState().set({ windowBarColor: null }) },
              { separator: true },
              { label: 'Restore', icon: '🗗', disabled: !win.maximized && !win.snap, onClick: () => st.toggleMaximize(win.id) },
              { label: 'Minimize', icon: '—', onClick: () => st.minimizeWindow(win.id) },
              { label: win.maximized ? 'Unmaximize' : 'Maximize', icon: '□', onClick: () => st.toggleMaximize(win.id) },
              { separator: true },
              { label: 'Snap left', icon: '◧', onClick: () => st.snapWindow(win.id, 'left') },
              { label: 'Snap right', icon: '◨', onClick: () => st.snapWindow(win.id, 'right') },
              { label: 'Shake to focus', icon: '🫨', onClick: () => { st.aeroShake(win.id); setShaken(true); setTimeout(() => setShaken(false), 350) } },
              { separator: true },
              ...desks.map((d) => ({
                label: d === (win.desk ?? 0) ? `Desktop ${d + 1} (current)` : `Move to desktop ${d + 1}`,
                icon: '🖥️',
                disabled: d === (win.desk ?? 0),
                onClick: () => {
                  st.moveWinToDesktop(win.id, d)
                  st.notify({ title: `Window moved to Desktop ${d + 1}`, kind: 'info', emoji: '🖥️' })
                },
              })),
              { separator: true },
              { label: 'Close', icon: '✕', danger: true, onClick: () => st.closeWindow(win.id) },
            ])
          }}
          onDoubleClick={() => toggleMaximize(win.id)}
        >
          <div className="flex items-center gap-2 overflow-hidden">
            <AppIcon appId={win.appId} size={16} />
            <span className={`truncate text-xs font-medium ${focused ? 'text-slate-100' : 'text-slate-400'}`}>
              {win.title || meta?.name || 'App'}
            </span>
          </div>
          {/* ============ Task 77 — WINDOW PANEL: fully customizable buttons ============
             Position (right / center / left), shape, size, gap, per-button color
             and order are set in Settings ▸ Window Panel and apply to EVERY
             window, permanently. The snap-layouts flyout stays anchored to the
             maximize button wherever the cluster sits. */}
          {winBtnPos === 'left' && (
            <WinBtnCluster win={win} layoutsOpen={layoutsOpen} maxBtnRef={maxBtnRef} openLayouts={openLayouts} cancelLayouts={cancelLayouts} closeLayouts={closeLayouts} />
          )}
          {winBtnPos === 'center' && (
            <div className="pointer-events-none absolute inset-y-0 left-1/2 flex -translate-x-1/2 items-center">
              <div className="pointer-events-auto">
                <WinBtnCluster win={win} layoutsOpen={layoutsOpen} maxBtnRef={maxBtnRef} openLayouts={openLayouts} cancelLayouts={cancelLayouts} closeLayouts={closeLayouts} />
              </div>
            </div>
          )}
          {winBtnPos === 'right' && (
            <div className="ml-auto flex items-center">
              <WinBtnCluster win={win} layoutsOpen={layoutsOpen} maxBtnRef={maxBtnRef} openLayouts={openLayouts} cancelLayouts={cancelLayouts} closeLayouts={closeLayouts} />
            </div>
          )}
          {winBtnPos === 'left' && <span className="ml-auto" />}
          {layoutsOpen && (
            <SnapLayoutsFlyout
              pos={flyoutPos}
              activeZone={win.snap}
              onPick={(z) => {
                closeLayouts()
                snapWindow(win.id, z)
              }}
              onClose={closeLayouts}
              onEnter={disarmClose}
              onLeave={armClose}
            />
          )}
        </div>

        {/* body */}
        <div className="relative min-h-0 flex-1 overflow-hidden bg-[#0e1220]">{children}</div>

        {/* resize handles — kept on snapped windows so the split divider can
            still be dragged after tiling (partner follows in lock-step) */}
        {!win.maximized && (
          <>
            <div className="absolute bottom-0 right-0 h-4 w-4 cursor-se-resize" onPointerDown={(e) => { closeLayouts(); onPointerDown(e, 'resize-se') }} />
            <div className="absolute bottom-0 left-0 right-4 h-1.5 cursor-s-resize" onPointerDown={(e) => { closeLayouts(); onPointerDown(e, 'resize-s') }} />
            <div className="absolute bottom-4 right-0 top-9 w-1.5 cursor-e-resize" onPointerDown={(e) => { closeLayouts(); onPointerDown(e, 'resize-e') }} />
          </>
        )}
      </div>
    </>
  )
}

function MinimizeGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
      <rect x="0.5" y="0.5" width="10" height="10" rx="1.5" stroke="currentColor" />
      <rect x="3" y="3" width="5" height="5" fill="currentColor" opacity="0.9" />
    </svg>
  )
}
