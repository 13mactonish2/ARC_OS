// REDSEC v5.0 — Root component: phases, overlays, global shortcuts, voice, updates
'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useOS, osNow, APP_META, FONT_STACKS } from '@/lib/os/store'
import { REDSEC } from '@/lib/os/redsec'
import { fs } from '@/lib/os/fs'
import { takeScreenshot, startScreenRecording, shotThumbs } from '@/lib/os/media'
import { voiceEngine, speak } from '@/lib/os/speech'
import { osSound } from '@/lib/os/sound'
import { BootScreen, OsSetupScreen, PowerSeqScreen } from './screens/BootScreens'
import { WelcomeScreen, SetupWizard, AdsWelcomeScreen, LoginScreen } from './screens/SetupScreens'
import { startMixerLoop } from '@/lib/os/mixer'
import { Desktop } from './Desktop'
import { Taskbar } from './Taskbar'
import { WindowFrame } from './WindowFrame'
import { ContextMenu } from './ContextMenu'
import { OnScreenKeyboard } from './OnScreenKeyboard'
import { WindowSwitcher } from './WindowSwitcher'
import { useWallpaperUrl } from './useWallpaper'
import { CUSTOM_FONT_FAMILY, useCustomFontFace } from '@/lib/os/skin'
import { useClock } from './apps/_shared'
import { APP_COMPONENTS, InstalledHost } from './registry'
import { PowerDialogs } from './PowerDialogs'
import { SnapAssist } from './SnapAssist'
import { RegionCapture } from './RegionCapture'
import { QuickNotes } from './QuickNotes'
import { TaskView } from './TaskView'
import { Power, ShieldAlert, Zap, AlertTriangle, XCircle, Lock, LogIn, Wifi, WifiOff, BellOff, Maximize, X, RefreshCw, SquareTerminal } from 'lucide-react'
import { UnlockMethods } from './LockMethods'
import QRCode from 'qrcode'
import { isFullscreen, enterFullscreen, toggleFullscreen, displayLine } from '@/lib/os/fullscreen'
import { readGuestIntent } from '@/lib/os/comm'
import GuestComm from './guest/GuestComm'
import FleetUpdateToast from './FleetUpdateToast'
import OsUpdateWatcher from './OsUpdateWatcher'
import { ensureOwner, trackDevice } from '@/lib/os/owner'
import { installSecurityGuard } from '@/lib/os/guard'
import { securityKernel } from '@/lib/os/security'
import { ProfileAvatar } from './ProfileAvatar'
import dynamic from 'next/dynamic'
import {
  BREACH_EVENT,
  deviceId as blackseaDeviceId,
  handshake as blackseaHandshake,
  reportBreach,
  startBanWatchdog,
  type BanInfo,
} from '@/lib/os/security/blacksea'
import { BanScreen, CompatGate } from './screens/BlackSeaGate'
import AiDoctorGuard from './AiDoctorGuard'

/** Task 16/18 — the RedSec Mobile OS VM (loaded only when scanned) */
/** Task 18 — the mobile-only Owner Console (opens via /?owner=<token> QR) */
const MobileOwnerConsole = dynamic(() => import('./owner/MobileOwnerConsole'), {
  loading: () => (
    <div className="flex h-dvh w-full items-center justify-center bg-[#050608]" aria-hidden="true">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-rose-500/30 border-t-rose-400" />
    </div>
  ),
  ssr: false,
})

const MobileOS = dynamic(() => import('./mobile/MobileOS'), {
  loading: () => (
    <div className="flex h-dvh w-full items-center justify-center bg-[#050608]" aria-hidden="true">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-rose-500/30 border-t-rose-400" />
    </div>
  ),
  ssr: false,
})

let recordingSession: { stop: () => Promise<string> } | null = null

export function OSRoot() {
  const phase = useOS((s) => s.phase)
  const powerSeq = useOS((s) => s.powerSeq)
  const setPhase = useOS((s) => s.setPhase)
  const setupComplete = useOS((s) => s.setupComplete)
  const themeBg = useOS((s) => s.themeBg)
  const fsReady = useRef(false)
  const [ready, setReady] = useState(false)
  const [destroying, setDestroying] = useState(false)
  /* mobile QR join: /?app=call|chat|mail&join=CODE, /?mobile=1, or legacy
     /?join=CODE / /?chatjoin=CODE — the phone lands straight on the REDSEC
     Mobile hub (or the deep-linked app) instead of booting the whole OS.
     Detected in an effect (never during SSR/hydration render) so server and
     client agree on the first paint — a dark splash covers the swap. */
  const [guest, setGuest] = useState<{ mode: 'chat' | 'workspace' | 'hub' | 'mobileos' | 'owner'; code: string } | null>(null)
  const [detecting, setDetecting] = useState(true)
  /* REDSEC v7.0 "Black Sea" — boot handshake against the server ban registry +
     trusted-browser allowlist, then a realtime watchdog for the whole session. */
  const browserGuard = useOS((s) => s.browserGuard)
  const [blacksea, setBlacksea] = useState<{
    checked: boolean
    banned: BanInfo | null
    browserAllowed: boolean
    trusted: string[]
    browser: string
  }>({ checked: false, banned: null, browserAllowed: true, trusted: [], browser: '' })
  /* Task 19 — realtime theme: 'light' inverts the whole shell (no reload), 'auto' follows the OS */
  const uiTheme = useOS((s) => s.uiTheme)
  /* global OS font (Settings → Personalize) — every surface inside #os-root inherits it */
  const osFont = useOS((s) => s.osFont)
  /* uploaded custom font (Settings → Fonts) — the file lives in the OS file
     system; the hook turns it into a FontFace named 'REDSEC Custom'. Gated on
     `ready` so the FS is loaded before the blob is fetched. */
  const customFontId = useOS((s) => s.customFontId)
  const customFont = useCustomFontFace(ready && customFontId ? customFontId : null)
  const [systemLight, setSystemLight] = useState(false)
  useEffect(() => {
    if (uiTheme !== 'auto' || typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    queueMicrotask(() => setSystemLight(mq.matches))
    const fn = (e: MediaQueryListEvent) => setSystemLight(e.matches)
    mq.addEventListener?.('change', fn)
    return () => mq.removeEventListener?.('change', fn)
  }, [uiTheme])
  const lightSkin = uiTheme === 'light' || (uiTheme === 'auto' && systemLight)
  useEffect(() => {
    const t = setTimeout(() => {
      setGuest(readGuestIntent())
      setDetecting(false)
    }, 0)
    return () => clearTimeout(t)
  }, [])

  /* Task 42 — office share links: /?share=<id> lands on the desktop, the file
     is fetched from /api/share, dropped into Documents and opened in the
     matching app (Word / PowerPoint / Excel) via the existing open-with flow */
  const shareHandled = useRef(false)
  useEffect(() => {
    if (detecting || phase !== 'desktop' || shareHandled.current) return
    let id = ''
    try {
      id = new URLSearchParams(window.location.search).get('share') || ''
    } catch {
      id = ''
    }
    if (!id) return
    shareHandled.current = true
    try {
      window.history.replaceState(null, '', '/')
    } catch { /* noop */ }
    void (async () => {
      const st = useOS.getState()
      try {
        const { fetchShare } = await import('@/lib/os/share')
        const { fsAddFile } = await import('@/lib/os/fs')
        const { app, name, blob } = await fetchShare(id)
        const node = await fsAddFile('documents', name, { blob })
        st.notify({ title: 'Shared document received', body: `${name} — opening in the matching app…`, kind: 'success', emoji: '🔗', app })
        setTimeout(() => useOS.getState().openApp(app, { nodeId: node.id }, name), 700)
      } catch (e) {
        st.notify({ title: 'Share link failed', body: e instanceof Error ? e.message : String(e), kind: 'error', emoji: '🔗' })
      }
    })()
  }, [detecting, phase])

  /* Task 67 — Chat v2: every OS instance parks a presence socket in the
     Global Lounge the moment the desktop is up, so ANY user on ANY device
     is visible to everyone else in the Chat app's People list (no code,
     no invite — it just works while the OS runs). */
  const osUsername = useOS((s) => s.username)
  const presenceStarted = useRef(false)
  useEffect(() => {
    if (phase !== 'desktop' || presenceStarted.current) return
    presenceStarted.current = true
    void (async () => {
      const { lobbyPresenceJoin } = await import('@/lib/os/comm')
      lobbyPresenceJoin(osUsername || 'User')
    })()
  }, [phase, osUsername])

  /* QA / debug hook — lets automation & power users drive the OS from console */
  useEffect(() => {
    ;(window as unknown as { __os?: unknown }).__os = useOS
  }, [])

  /* split-screen: keep every snapped window perfectly tiled when the viewport
     resizes (browser zoom, device rotation, devtools open) */
  useEffect(() => {
    const relayout = () => useOS.getState().relayoutSnapped()
    window.addEventListener('resize', relayout)
    return () => window.removeEventListener('resize', relayout)
  }, [])

  /* split-screen: re-fit snapped windows when the dock moves or resizes
     (Settings → Taskbar position/size changes the usable work area) */
  const tbPos = useOS((s) => s.taskbarPos)
  const tbTheme = useOS((s) => s.taskbarTheme)
  const tbPanelSize = useOS((s) => s.panelSize)
  useEffect(() => {
    useOS.getState().relayoutSnapped()
  }, [tbPos, tbTheme, tbPanelSize])

  /* per-app volume mixer: keep media levels in sync with the store (1.5s loop) */
  useEffect(() => {
    startMixerLoop()
  }, [])

  /* boot: load fs then decide phase */
  useEffect(() => {
    if (fsReady.current) return
    fsReady.current = true
    fs.load().then(() => {
      setReady(true)
      const st = useOS.getState()
      if (!st.bootedOnce && !st.setupComplete) {
        useOS.setState({ phase: 'boot', bootedOnce: true })
      } else if (st.phase === 'boot' || st.phase === 'shutdown') {
        // stay in boot → BootScreen drives next phase
      }
    })
  }, [])

  /* night light & brightness & theme overlays as body-level effects are handled in DOM below */

  /* apply custom updates (css/js) */
  const updates = useOS((s) => s.updates)
  useEffect(() => {
    if (phase !== 'desktop') return
    document.getElementById('os-custom-css')?.remove()
    const css = updates.filter((u) => u.kind === 'css').map((u) => u.content).join('\n')
    if (css) {
      const style = document.createElement('style')
      style.id = 'os-custom-css'
      style.textContent = css
      document.head.appendChild(style)
    }
    const js = updates.filter((u) => u.kind === 'js').map((u) => u.content).join('\n;\n')
    if (js) {
      try {
        new Function(js)()
      } catch (e) {
        console.warn('OS update JS error:', e)
      }
    }
  }, [updates, phase])

  /* listen for OS destruction (downloading OS files) */
  useEffect(() => {
    const h = () => {
      setDestroying(true)
      setTimeout(() => useOS.getState().destroyOS(), 4200)
    }
    window.addEventListener('os-destroy', h)
    return () => window.removeEventListener('os-destroy', h)
  }, [])

  /* full-screen engine sync: keep fullscreenActive in lockstep with the real
     Fullscreen API and announce entering full screen with the live resolution */
  useEffect(() => {
    const sync = () => {
      const active = isFullscreen()
      if (useOS.getState().fullscreenActive === active) return
      useOS.setState({ fullscreenActive: active })
      if (active) {
        useOS.getState().notify({
          title: '⛶ Full screen ON',
          body: `${displayLine()} — press F11 or Esc to exit`,
          emoji: '⛶',
          kind: 'success',
        })
      }
    }
    const onErr = () => {
      useOS.getState().notify({
        title: 'Full screen blocked by the browser',
        body: 'Click the page once, then press F11 or the ⛶ taskbar button — or open the OS in its own tab.',
        emoji: '⛶',
        kind: 'warn',
      })
    }
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    document.addEventListener('fullscreenerror', onErr)
    document.addEventListener('webkitfullscreenerror', onErr)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
      document.removeEventListener('fullscreenerror', onErr)
      document.removeEventListener('webkitfullscreenerror', onErr)
    }
  }, [])

  /* auto full screen at login when enabled in Settings → Display. Browsers only
     allow fullscreen inside a user gesture, so try right away (the login click may
     still count as one) and otherwise arm the first tap/click anywhere. */
  useEffect(() => {
    if (phase !== 'desktop') return
    if (!useOS.getState().fullscreenWanted || isFullscreen()) return
    void enterFullscreen()
    const arm = () => void enterFullscreen()
    document.addEventListener('pointerdown', arm, { once: true, capture: true })
    return () => document.removeEventListener('pointerdown', arm, { capture: true })
  }, [phase])

  /* virtual desktop switch: briefly flag the root so windows replay the deskIn animation */
  const vdeskActive = useOS((s) => s.vdeskActive)
  const firstDesk = useRef(true)
  useEffect(() => {
    if (firstDesk.current) {
      firstDesk.current = false
      return
    }
    const root = document.getElementById('os-root')
    if (!root) return
    root.classList.add('desk-switching')
    const t = setTimeout(() => root.classList.remove('desk-switching'), 240)
    return () => clearTimeout(t)
  }, [vdeskActive])

  // OS shortcuts: P screenshot, V record, K keyboard, M voice
  const voiceEnabled = useOS((s) => s.voiceEnabled)
  const [listening, setListening] = useState(false)
  const [partial, setPartial] = useState('')

  /* voice engine control */
  const toggleVoice = useCallback(() => {
    const st = useOS.getState()
    const next = !st.voiceEnabled
    st.set({ voiceEnabled: next })
    if (next) {
      voiceEngine.start({
        final: (text) => {
          setPartial('')
          const resp = useOS.getState().executeVoiceCommand(text)
          speak(resp)
        },
        partial: (p) => setPartial(p),
        state: (l) => setListening(l),
      })
      st.notify({ title: 'Voice command ON — press M to stop', body: 'Say: “open app …”, “what time”, “close all”…', kind: 'voice', emoji: '🎙️' })
    } else {
      voiceEngine.stop()
      setPartial('')
      st.notify({ title: 'Voice command OFF', kind: 'info', emoji: '🎙️' })
    }
  }, [])

  const toggleRecording = useCallback(() => {
    const st = useOS.getState()
    if (recordingSession) {
      recordingSession.stop().finally(() => {
        recordingSession = null
        useOS.getState().set({ recording: false })
      })
      return
    }
    st.notify({ title: 'Screen recording starting…', body: 'Choose what to share • mic enabled', kind: 'info', emoji: '🎥' })
    startScreenRecording(true)
      .then((s) => {
        recordingSession = s
        useOS.getState().set({ recording: true })
      })
      .catch(() => {
        startScreenRecording(false)
          .then((s) => {
            recordingSession = s
            useOS.getState().set({ recording: true })
          })
          .catch(() => useOS.getState().notify({ title: 'Screen recording cancelled', kind: 'warn' }))
      })
  }, [])

  /* voice "take a screenshot" event from the voice engine */
  useEffect(() => {
    const h = () => {
      takeScreenshot().catch((err) => useOS.getState().notify({ title: 'Screenshot failed', body: String(err), kind: 'error' }))
    }
    window.addEventListener('os-shot-request', h)
    return () => window.removeEventListener('os-shot-request', h)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return
      const st = useOS.getState()
      /* Game Mode — while a Gaming Hub emulation is running, ALL OS keyboard
         shortcuts are handed to the game: no F11, no Win-combos, no P/V/K/M,
         no Alt+F4, nothing. The emulator owns the keyboard. */
      if (st.phase === 'desktop' && document.documentElement.dataset.gameMode === 'on') return
      /* F11 works in every phase (boot, login, desktop) — OS-level full screen */
      if (e.key === 'F11') {
        e.preventDefault()
        void toggleFullscreen()
        return
      }
      if (st.phase !== 'desktop') return
      /* Start-button "1" — inside the start menu's own EMPTY search box a bare
         1 closes the just-opened menu (like clicking Start again); mid-search
         it types normally. Must run before the typing guard below. */
      if (e.key === '1' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && st.startOpen && !st.locked) {
        const tgt0 = e.target as HTMLElement | null
        const menuBox = tgt0 && typeof tgt0.closest === 'function' ? tgt0.closest('[data-start-menu]') : null
        if (menuBox) {
          const inp0 = tgt0 as HTMLInputElement
          if (!inp0.value) {
            e.preventDefault()
            st.set({ startOpen: false })
            return
          }
        }
      }
      /* Win-combos work even while typing (like Windows) — Win+Ctrl combos handled first */
      if (e.metaKey && e.ctrlKey) {
        const ck = e.key === 'F4' ? 'f4' : e.key.toLowerCase()
        if (ck === 'arrowleft' || ck === 'arrowright') {
          e.preventDefault()
          st.cycleDesktop(ck === 'arrowleft' ? -1 : 1)
          return
        }
        if (ck === 'd') {
          e.preventDefault()
          st.addDesktop()
          return
        }
        if (ck === 'f4') {
          e.preventDefault()
          st.removeDesktop(st.vdeskActive)
          return
        }
        return
      }
      if (e.metaKey) {
        const kk = e.key.toLowerCase()
        if (kk === 'r') {
          e.preventDefault()
          st.set({ runOpen: !st.runOpen, startOpen: false, searchOpen: false, clipOpen: false, emojiOpen: false, widgetOpen: false, notifOpen: false })
          return
        }
        if (kk === 'v') {
          e.preventDefault()
          st.set({ clipOpen: !st.clipOpen, startOpen: false, searchOpen: false, runOpen: false, emojiOpen: false, widgetOpen: false, notifOpen: false })
          return
        }
        if (e.shiftKey && kk === 's') {
          /* Win+Shift+S — region snip (Snipping Tool) */
          e.preventDefault()
          window.dispatchEvent(new Event('os-region-shot'))
          return
        }
        if (kk === 'n') {
          /* Win+N — sticky quick notes */
          e.preventDefault()
          window.dispatchEvent(new Event('os-quick-notes'))
          return
        }
        if (e.key === '.') {
          e.preventDefault()
          st.set({ emojiOpen: !st.emojiOpen, runOpen: false, clipOpen: false, startOpen: false, searchOpen: false })
          return
        }
        if (kk === 'z') {
          e.preventDefault()
          window.dispatchEvent(new Event('os-snap-layouts'))
          return
        }
        if (kk === 'l') {
          e.preventDefault()
          /* Task 55 — Developer Options keep the screen lock unlocked */
          if (st.devMode) {
            devLockToast()
            return
          }
          st.set({ locked: true, startOpen: false, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false })
          return
        }
        if (kk === 'tab') {
          /* Win+Tab — Task View */
          e.preventDefault()
          st.set({ taskViewOpen: !st.taskViewOpen, startOpen: false, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false })
          return
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          if (!st.focusedWin) return
          if (e.key === 'ArrowLeft') st.snapWindow(st.focusedWin, 'left')
          else if (e.key === 'ArrowRight') st.snapWindow(st.focusedWin, 'right')
          else st.snapWindow(st.focusedWin, 'top')
          return
        }
      }
      const el = e.target as HTMLElement
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (typing && e.key !== 'Escape') return
      /* Task 41 — the keydown landed INSIDE an app window (spreadsheet grid, slide
         canvas, document page…). Apps own the bare keyboard there: single-key OS
         shortcuts (1 → Start, L → lock, P/V/K/M, Esc → close window) must NOT
         fire, or typing “1500” pops the Start menu and “Utilities” locks the
         screen. Win-combos keep working because they carry a real modifier. */
      const inWin = !!(el && typeof el.closest === 'function' && el.closest('[data-win-id]'))
      const k = e.key.toLowerCase()
      if (e.altKey && k === 'f4') {
        // Alt+F4 → close focused window
        e.preventDefault()
        if (st.focusedWin) st.closeWindow(st.focusedWin)
        return
      }
      /* single-key shortcuts — never fire while typing, never fire on the lock
         screen; paused in Game Mode by the early-return above */
      if (!st.locked) {
        /* Esc — the close button on your keyboard: any open OS panel closes
           first (start menu, widgets, notifications…); with nothing open it
           acts like the focused window's ✕ close button. While typing, apps
           keep their own Esc (Monaco IntelliSense, dialogs). */
        if (e.key === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey) {
          const overlayOpen = st.startOpen || st.searchOpen || st.widgetOpen || st.notifOpen || st.runOpen || st.clipOpen || st.emojiOpen || st.taskViewOpen || st.keyboardOpen
          if (overlayOpen) {
            e.preventDefault()
            st.set({ startOpen: false, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false, taskViewOpen: false, keyboardOpen: false })
          } else if (!typing && !inWin && st.focusedWin) {
            e.preventDefault()
            st.closeWindow(st.focusedWin)
          }
          return
        }
        /* L — lock the screen instantly (same state as Win+L / taskbar lock) */
        if (k === 'l' && !inWin && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          /* Task 55 — Developer Options keep the screen lock unlocked */
          if (st.devMode) {
            devLockToast()
            return
          }
          st.set({ locked: true, startOpen: false, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false })
          return
        }
        /* 1 — the Start button on your keyboard: toggle the start menu
             (the menu's own empty-search case is handled above the typing
             guard; mid-search digits type normally) */
        if (e.key === '1' && !inWin && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          st.set({ startOpen: !st.startOpen, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false, taskViewOpen: false })
          return
        }
      }
      if (inWin) return /* app windows own the bare keyboard (Task 41) */
      if (k === 'p' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        takeScreenshot().catch((err) => st.notify({ title: 'Screenshot failed', body: String(err), kind: 'error' }))
      } else if (k === 'v' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        toggleRecording()
      } else if (k === 'k') {
        e.preventDefault()
        st.set({ keyboardOpen: !st.keyboardOpen })
      } else if (k === 'm') {
        e.preventDefault()
        toggleVoice()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleRecording, toggleVoice])

  /* clipboard history capture: any Ctrl+C / copy anywhere records into Win+V */
  useEffect(() => {
    const onCopy = () => {
      const st = useOS.getState()
      if (st.phase !== 'desktop') return
      const sel = document.getSelection()?.toString() || ''
      if (sel) st.pushClipboard(sel)
    }
    window.addEventListener('copy', onCopy)
    return () => window.removeEventListener('copy', onCopy)
  }, [])

  /* security hardening: block right-click/Inspect + DevTools shortcuts on
     EVERY surface (boot, setup, desktop, guest, mobile VM, owner console) —
     idempotent global install, runs before any phase early-return.
     Task 46 — the REDSEC Kernel Guard (anti-cheat / anti-hack / anti-breach /
     anti-lag daemons in src/lib/os/security/) boots here too. */
  useEffect(() => {
    installSecurityGuard()
    securityKernel.start()
  }, [])

  /* ---- Black Sea enforcement ---- boot handshake, breach bus, realtime ban
     watchdog. A banned device is blocked in EVERY phase (boot/setup/desktop). */
  const runBlackseaHandshake = useCallback(() => {
    void blackseaHandshake().then((r) => {
      setBlacksea({
        checked: true,
        banned: r.banned,
        browserAllowed: r.browserAllowed,
        trusted: r.trusted,
        browser: r.browser,
      })
    })
  }, [])
  useEffect(() => {
    runBlackseaHandshake()
    /* any surface can fire a breach: File Manager password breaches, OS-file
       tamper, kernel daemons — the server decides, the shell enforces */
    const onBreach = (e: Event): void => {
      const d = (e as CustomEvent<{ kind: string; detail: string }>).detail || { kind: 'unknown', detail: '' }
      void reportBreach(d.kind, d.detail).then((r) => {
        if (r.banned && r.ban) setBlacksea((p) => ({ ...p, banned: r.ban }))
      })
    }
    window.addEventListener(BREACH_EVENT, onBreach)
    /* realtime watchdog — a ban issued on ANOTHER device/browser shows up here */
    const stop = startBanWatchdog((ban) => {
      setBlacksea((p) => ({ ...p, banned: ban }))
    })
    return () => {
      window.removeEventListener(BREACH_EVENT, onBreach)
      stop()
    }
  }, [runBlackseaHandshake])

  if (detecting) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-[#0b0f19]" aria-hidden="true">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-500/30 border-t-sky-400" />
      </div>
    )
  }

  /* ---- Black Sea gate #1: a FOREVER-banned device never sees the OS — not
     the boot screen, not setup, not even the guest surfaces. Device-wide. */
  if (blacksea.banned) {
    return <BanScreen ban={blacksea.banned} deviceId={blackseaDeviceId()} />
  }

  if (guest) {
    if (guest.mode === 'mobileos') return <MobileOS pairToken={guest.code} />
    if (guest.mode === 'owner') return <MobileOwnerConsole />
    return <GuestComm mode={guest.mode} code={guest.code} />
  }

  /* ---- Black Sea gate #2: browser compatibility. The OS boots only in a
     browser brand on the trusted allowlist (respects Settings ▸ Security). */
  if (blacksea.checked && browserGuard && !blacksea.browserAllowed) {
    return (
      <CompatGate
        browser={blacksea.browser || 'This browser'}
        trusted={blacksea.trusted}
        deviceId={blackseaDeviceId()}
        onRetry={runBlackseaHandshake}
      />
    )
  }

  if (!ready || phase === 'boot') {
    return (
      <>
        <BootScreen
          duration={20}
          onDone={() => {
            const st = useOS.getState()
            if (st.drivers.sound) osSound.boot(st.volume)
            if (!st.setupComplete) st.setPhase('welcome')
            else st.setPhase('login')
          }}
        />
        <OvpEffects />
      </>
    )
  }

  /* font chain for #os-root: the uploaded custom font renders first (once its
     FontFace is loaded) with the chosen preset stack as the fallback; without
     a custom font this is the exact pre-existing behavior. */
  const presetFontStack = osFont ? (FONT_STACKS[osFont]?.stack || undefined) : undefined
  const rootFontFamily = customFont
    ? `'${CUSTOM_FONT_FAMILY}', ${osFont ? (FONT_STACKS[osFont]?.stack || 'system-ui') : 'system-ui'}`
    : presetFontStack

  return (
    <div id="os-root" className={`relative h-screen w-screen overflow-hidden ${lightSkin ? 'os-light' : ''}`} style={{ background: themeBg, fontFamily: rootFontFamily }}>
      {phase === 'welcome' && <WelcomeScreen />}
      {phase === 'setup' && <SetupWizard />}
      {phase === 'ossetup' && <OsSetupScreen duration={30} onDone={() => setPhase('ads')} />}
      {phase === 'ads' && <AdsWelcomeScreen />}
      {phase === 'login' && <LoginScreen />}
      <LoginChime />

      {phase === 'desktop' && (
        <>
          <Desktop />
          <WindowLayer />
          <Taskbar />
          <ContextMenu />
          <OnScreenKeyboard />
          <WindowSwitcher />
          <PowerDialogs />
          <SnapAssist />
          <RegionCapture />
          <QuickNotes />
          <TaskView />
          <VoiceHud listening={listening || voiceEnabled} partial={partial} onToggle={toggleVoice} />
          <AutoLockGuard />
          <LockScreen />
          <ShotToast />
          <FsPrompt />
          <FleetUpdateToast />
          <OsUpdateWatcher />
          <AiDoctorGuard />
        </>
      )}

      {phase === 'shutting' && (
        /* Task 69 — the fake power log: 30 service codes (20 [ DONE ] + 10
           [ ERROR ]) then land on the off screen or replay the full boot */
        <PowerSeqScreen
          mode={powerSeq}
          onDone={() => {
            const st = useOS.getState()
            if (st.powerSeq === 'shutdown') st.setPhase('shutdown')
            else st.setPhase('boot')
          }}
        />
      )}

      {phase === 'shutdown' && (
        <ShutdownScreen />
      )}

      {phase === 'sleep' && (
        <button
          aria-label="Wake up"
          className="h-screen w-screen cursor-pointer bg-black text-slate-700"
          onClick={() => useOS.getState().setPhase('login')}
        >
          <div className="flex h-full flex-col items-center justify-center gap-4">
            <Power className="h-10 w-10 animate-pulse" />
            <span className="text-sm">Sleeping… click to wake</span>
          </div>
        </button>
      )}

      <OvpEffects />
      {destroying && <DestroyOverlay />}
      <ToastLayer />
    </div>
  )
}

/* login chime — plays once per desktop entry + silent Velikan boot scan */
function LoginChime() {
  const phase = useOS((s) => s.phase)
  const prev = useRef<string>('')
  useEffect(() => {
    if (phase === 'desktop' && prev.current !== 'desktop') {
      const st = useOS.getState()
      if (st.drivers.sound) osSound.login(st.volume)
      // Task 18 — OS distribution: register the owner (first setup account),
      // then track this device (username + browser + device) for the fleet.
      try {
        void ensureOwner(st.username)
        trackDevice(st.username)
      } catch { /* tracking is best-effort */ }
      // v7.0 — one-time upgrade welcome (per namespace install)
      try {
        if (!localStorage.getItem('redsec5.v5welcomed')) {
          localStorage.setItem('redsec5.v5welcomed', '1')
          setTimeout(() => {
            useOS.getState().notify({
              title: '🛡️ Welcome to REDSEC v7.0 — Black Sea',
              body: 'New: Black Sea Shield (anti-tamper extreme + device bans + browser guard), DevKit in Settings ▸ Developer options, Deep Research in Term X, real Rust/C/C++/Java/PHP/Node/Scratch sources in OS ▸ blacksea. Open Terminal → changelog.',
              kind: 'success',
              emoji: '🎉',
            })
          }, 2600)
        }
      } catch { /* storage unavailable */ }
      /* Task 66 — the boot-time Velikan scan is now FULLY SILENT on the desktop:
       * no more "🦠 N threats during boot scan" toasts, no scare pop-ups.
       * Scans still run audit-only inside the Velikan app on demand. */
      void import('@/lib/os/av')
        .then(({ ensureAvSamples }) => ensureAvSamples())
        .catch(() => undefined)
    }
    prev.current = phase
  }, [phase])
  return null
}

/* brightness / night-light overlays + custom background */
function OvpEffects() {
  const brightness = useOS((s) => s.brightness)
  const nightLight = useOS((s) => s.nightLight)
  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-[9800] bg-black transition-opacity duration-300" style={{ opacity: (100 - brightness) / 180 }} />
      {nightLight && <div className="pointer-events-none fixed inset-0 z-[9801] bg-amber-500 transition-opacity duration-300" style={{ opacity: 0.16, mixBlendMode: 'multiply' }} />}
    </>
  )
}

/* window layer — every window stays MOUNTED across virtual desktops (Task 69):
   off-desk windows are just parked invisible by WindowFrame (deskHidden) so
   their tasks keep running and their state survives desk switches */
function WindowLayer() {
  const windows = useOS((s) => s.windows)
  const vdeskActive = useOS((s) => s.vdeskActive)
  return (
    <>
      {windows.map((win) => {
        const deskHidden = (win.desk ?? 0) !== vdeskActive
        if (win.appId.startsWith('inst:')) {
          return (
            <WindowFrame key={win.id} win={win} deskHidden={deskHidden}>
              <InstalledHost appId={win.appId} />
            </WindowFrame>
          )
        }
        const Cmp = APP_COMPONENTS[win.appId]
        return (
          <WindowFrame key={win.id} win={win} deskHidden={deskHidden}>
            {Cmp ? <Cmp winId={win.id} args={win.args} /> : <MissingApp appId={win.appId} />}
          </WindowFrame>
        )
      })}
    </>
  )
}

function MissingApp({ appId }: { appId: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-400">
      <AlertTriangle className="h-10 w-10 text-amber-400" />
      <div className="text-sm">App “{appId}” could not be loaded.</div>
    </div>
  )
}

/* floating voice HUD */
function VoiceHud({ listening, partial, onToggle }: { listening: boolean; partial: string; onToggle: () => void }) {
  if (!listening) return null
  return (
    <div className="fixed bottom-16 left-1/2 z-[9300] -translate-x-1/2">
      <button
        onClick={onToggle}
        className="flex items-center gap-2.5 rounded-full border border-sky-400/40 bg-black/80 px-4 py-2 text-xs text-sky-200 shadow-xl backdrop-blur"
      >
        <span className="relative flex h-3 w-3">
          <span className="absolute h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
          <span className="h-3 w-3 rounded-full bg-sky-400" />
        </span>
        {partial ? <span className="max-w-64 truncate">{partial}…</span> : <span>Voice command active — press M to stop</span>}
      </button>
    </div>
  )
}

/* ⛶ full-screen pill — one tap into true full screen (1920×1080-class display fill).
   Shows on the desktop until fullscreen is entered or dismissed (this session). */
function FsPrompt() {
  const fsActive = useOS((s) => s.fullscreenActive)
  const off = useOS((s) => s.fsPromptOff)
  const locked = useOS((s) => s.locked)
  const [gone, setGone] = useState(false)
  const [line, setLine] = useState(() => displayLine())
  useEffect(() => {
    const upd = () => setLine(displayLine())
    window.addEventListener('resize', upd)
    document.addEventListener('fullscreenchange', upd)
    return () => {
      window.removeEventListener('resize', upd)
      document.removeEventListener('fullscreenchange', upd)
    }
  }, [])
  if (fsActive || off || gone || locked) return null
  return (
    <div
      role="group"
      aria-label="Full screen suggestion"
      className="fixed right-4 top-4 z-[9400] flex animate-[slideUp_0.2s_ease] items-center gap-2.5 rounded-2xl border border-sky-400/25 bg-[#10141f]/92 py-2.5 pl-3.5 pr-2.5 shadow-2xl shadow-black/50 backdrop-blur"
    >
      <Maximize className="h-4 w-4 flex-none text-sky-300" />
      <div className="min-w-0">
        <div className="text-[11.5px] font-semibold text-slate-100">Go full screen</div>
        <div className="text-[10px] tabular-nums text-slate-400">{line}</div>
      </div>
      <button
        onClick={() => void enterFullscreen()}
        className="ml-1 flex h-8 flex-none items-center gap-1.5 rounded-xl bg-sky-600 px-3 text-[11px] font-bold text-white transition-colors hover:bg-sky-500"
      >
        Enter
      </button>
      <button
        onClick={() => setGone(true)}
        aria-label="Dismiss full screen suggestion"
        title="Dismiss"
        className="flex h-7 w-7 flex-none items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/10 hover:text-slate-200"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

/* transient toasts */
const TOAST_ACCENT: Record<string, string> = {
  info: 'bg-sky-400',
  success: 'bg-sky-400',
  warn: 'bg-amber-400',
  error: 'bg-rose-500',
  voice: 'bg-fuchsia-400',
  shot: 'bg-sky-400',
}

function ToastLayer() {
  const notifications = useOS((s) => s.notifications)
  const [visible, setVisible] = useState<string[]>([])
  const shown = useRef(new Set<string>())

  useEffect(() => {
    const latest = notifications[0]
    if (latest && !shown.current.has(latest.id)) {
      shown.current.add(latest.id)
      if (latest.silent) return // Do-Not-Disturb: recorded in center only
      const st = useOS.getState()
      if (st.drivers.sound) {
        if (latest.kind === 'error') osSound.error(st.volume)
        else osSound.notify(st.volume)
      }
      const t = setTimeout(() => {
        setVisible((v) => [latest.id, ...v].slice(0, 3))
        setTimeout(() => setVisible((v) => v.filter((id) => id !== latest.id)), 4400)
      }, 0)
      return () => clearTimeout(t)
    }
  }, [notifications])

  const toasts = notifications.filter((n) => visible.includes(n.id) && n.kind !== 'shot')
  return (
    <div className="pointer-events-none fixed bottom-16 right-3 z-[9600] flex w-80 flex-col gap-2">
      {toasts.map((n) => (
        <button
          key={n.id}
          onClick={() => setVisible((v) => v.filter((id) => id !== n.id))}
          className="group pointer-events-auto relative flex animate-[toastIn_0.25s_cubic-bezier(0.21,1.02,0.73,1)] items-start gap-2.5 overflow-hidden rounded-xl border border-white/12 bg-[#1a2130]/95 px-3.5 py-3 text-left shadow-xl backdrop-blur transition-colors hover:bg-[#1f2739]/95"
        >
          <span className={`absolute inset-y-0 left-0 w-[3px] ${TOAST_ACCENT[n.kind || 'info']}`} />
          {n.emoji && <span className="text-xl leading-none">{n.emoji}</span>}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-slate-100">{n.title}</span>
              {n.app && APP_META[n.app]?.name && (
                <span className="flex-none rounded bg-white/8 px-1.5 py-px text-[8.5px] font-semibold uppercase tracking-wide text-slate-400">{APP_META[n.app].name}</span>
              )}
            </div>
            {n.body && <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">{n.body}</div>}
          </div>
          {/* quick-mute: block this app's notifications straight from the toast */}
          {n.app && APP_META[n.app]?.name && (
            <span
              role="button"
              aria-label={`Mute notifications from ${APP_META[n.app]?.name || n.app}`}
              title={`Mute ${APP_META[n.app]?.name || n.app} notifications`}
              onClick={(e) => {
                e.stopPropagation()
                const st = useOS.getState()
                if (!n.app) return
                st.setNotifPref(n.app, false)
                setVisible((v) => v.filter((id) => id !== n.id))
                st.notify({ title: `🔕 ${APP_META[n.app]?.name || n.app} muted`, body: 'Re-enable in Settings → Notifications or the notification center.', kind: 'info' })
              }}
              className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-md text-slate-500 opacity-0 transition-all hover:bg-amber-500/20 hover:text-amber-300 group-hover:opacity-100"
            >
              <BellOff className="h-3 w-3" />
            </span>
          )}
          <span className="absolute bottom-0 left-0 h-[2px] w-full origin-left animate-[progShrink_4.4s_linear] bg-sky-400/50" />
        </button>
      ))}
    </div>
  )
}

/* screenshot pop-out card with live thumbnail */
function ShotToast() {
  const [shots, setShots] = useState<{ nodeId: string; name: string }[]>([])
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ nodeId: string; name: string }>).detail
      setShots((s) => [{ nodeId: d.nodeId, name: d.name }, ...s].slice(0, 2))
      setTimeout(() => setShots((s) => s.filter((x) => x.nodeId !== d.nodeId)), 5200)
    }
    window.addEventListener('os-shot', h)
    return () => window.removeEventListener('os-shot', h)
  }, [])
  if (shots.length === 0) return null
  return (
    <div className="fixed bottom-16 left-3 z-[9620] flex flex-col gap-2">
      {shots.map((s) => {
        const url = shotThumbs.get(s.nodeId)
        return (
          <button
            key={s.nodeId}
            onClick={() => {
              useOS.getState().openApp('svr')
              setShots((x) => x.filter((y) => y.nodeId !== s.nodeId))
            }}
            className="w-[228px] overflow-hidden rounded-xl border border-sky-400/30 bg-[#141a28]/97 text-left shadow-2xl shadow-black/60 backdrop-blur transition-transform hover:scale-[1.03] animate-[shotPop_0.3s_ease]"
            title="Open SVR"
          >
            {url ? (
              <img src={url} alt="Screenshot preview" className="h-[104px] w-full object-cover object-top" />
            ) : (
              <div className="flex h-[104px] items-center justify-center bg-black/40 text-3xl">📸</div>
            )}
            <div className="flex items-center gap-1.5 px-2.5 py-2">
              <span className="text-sm leading-none">📸</span>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-slate-100">Screenshot saved</div>
                <div className="truncate text-[10px] text-slate-500">{s.name}</div>
              </div>
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">SVR</span>
            </div>
          </button>
        )
      })}
    </div>
  )
}

/* Win+L lock screen over the live desktop — Task 22: power cluster (shutdown /
   restart / recovery terminal), escalating lockout (5 wrongs → 30s → 60s → 1
   day, persisted) and the QR remote-unlock pairing terminal. */
/* Lock screen avatar — personal photo when set, letter avatar otherwise.
   Lives in ProfileAvatar.tsx (shared with the login screen + start menu chip). */

/* Task 55 — while Developer Options is ON, lock attempts (L / Win+L / taskbar)
   never engage the lock screen; this throttled toast explains why instead. */
let devLockToastAt = 0
function devLockToast() {
  if (Date.now() - devLockToastAt < 3000) return
  devLockToastAt = Date.now()
  useOS.getState().notify({
    title: 'Screen lock is unlocked',
    body: 'Developer Options keep the OS unlocked — turn them off in Settings › Developer options to restore the lock.',
    kind: 'info',
    emoji: '🧑‍💻',
  })
}

/* Idle auto-lock — while the OS is running, any idle period longer than the
   configured minutes locks the screen (Settings → Security). Any pointer/key
   activity resets the idle timer. Disabled while a Gaming Hub emulation runs
   (the game owns the input) and never fires outside the desktop phase. */
function AutoLockGuard() {
  const autoLock = useOS((s) => s.autoLock)
  const autoLockMins = useOS((s) => s.autoLockMins)
  const devMode = useOS((s) => s.devMode) // Task 55 — Developer Options keep the OS unlocked
  const lastActivity = useRef(Date.now())
  useEffect(() => {
    if (!autoLock || devMode) return
    const mark = () => {
      lastActivity.current = Date.now()
    }
    const evs: Array<keyof WindowEventMap> = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']
    evs.forEach((e) => window.addEventListener(e, mark, { passive: true }))
    const iv = setInterval(() => {
      const st = useOS.getState()
      if (st.phase !== 'desktop' || st.locked) return
      if (document.documentElement.dataset.gameMode === 'on') return // gaming owns the machine
      if (Date.now() - lastActivity.current >= Math.max(1, autoLockMins) * 60_000) {
        st.set({ locked: true, startOpen: false, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false })
        st.notify({ title: 'Screen locked', body: `Idle for ${autoLockMins} min — unlock with your password, PIN or pattern`, kind: 'info', emoji: '🔒' })
        lastActivity.current = Date.now()
      }
    }, 5_000)
    return () => {
      evs.forEach((e) => window.removeEventListener(e, mark))
      clearInterval(iv)
    }
  }, [autoLock, autoLockMins, devMode])
  return null
}

function LockScreen() {
  const locked = useOS((s) => s.locked)
  const username = useOS((s) => s.username)
  const password = useOS((s) => s.password)
  const pin = useOS((s) => s.pin)
  const pattern = useOS((s) => s.pattern)
  const autoTime = useOS((s) => s.autoTime)
  const manualClock = useOS((s) => s.manualClock)
  const wifi = useOS((s) => s.wifi)
  const lockScreen = useOS((s) => s.lockScreen)
  const wallpaper = useWallpaperUrl()
  useClock(1000) // re-renders every second — drives the big clock AND the lockout countdown
  const [termOpen, setTermOpen] = useState(false)
  const d = osNow(autoTime, manualClock)
  const nowMs = Date.now()
  const hardLocked = lockScreen.until > nowMs
  const remainMs = Math.max(0, lockScreen.until - nowMs)
  const remainLabel = `${Math.floor(remainMs / 60000)}:${String(Math.floor((remainMs % 60000) / 1000)).padStart(2, '0')}`
  const hasMethods = !!(password || pin || (pattern && pattern.length >= 4))

  const success = () => {
    const st = useOS.getState()
    st.setLockScreen({ wrong: 0, level: 0, until: 0 })
    st.set({ locked: false })
  }

  const fail = () => {
    const st = useOS.getState()
    const t = Date.now()
    if (st.lockScreen.until > t) return // hard-locked — wait out the countdown
    const wrong = st.lockScreen.wrong + 1
    if (wrong >= 5) {
      // 5 wrongs → escalate: 30s → 60s → 1 day (tier capped at 2, persists across reloads)
      const DUR = [30_000, 60_000, 86_400_000]
      const level = Math.min(st.lockScreen.level, 2)
      st.setLockScreen({ wrong: 0, level: level + 1, until: t + DUR[level] })
    } else {
      st.setLockScreen({ ...st.lockScreen, wrong })
    }
  }

  if (!locked) return null
  return (
    <>
      <div className="fixed inset-0 z-[9700] flex animate-[lockIn_0.3s_ease] flex-col items-center justify-center bg-black/55 backdrop-blur-2xl select-none" onDoubleClick={hasMethods ? undefined : success}>
        {wallpaper && (
          <div className="pointer-events-none absolute inset-0 animate-[lockZoom_0.5s_ease] bg-cover bg-center opacity-35" style={{ backgroundImage: `url(${wallpaper})` }} />
        )}
        <div className="relative flex flex-col items-center text-slate-100">
          <div className="text-[76px] font-bold leading-none tabular-nums tracking-tight drop-shadow-[0_4px_18px_rgba(0,0,0,0.8)]">
            {d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
          <div className="mt-1 text-base font-medium text-white/80">
            {d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </div>

          <div className="mt-12 flex flex-col items-center">
            <ProfileAvatar size={64} />
            <div className="mt-2 text-sm font-semibold">{username}</div>
            {hardLocked ? (
              <div className="mt-4 flex flex-col items-center gap-1.5 rounded-2xl border border-rose-500/30 bg-rose-950/40 px-6 py-4">
                <Lock className="h-5 w-5 text-rose-400" />
                <div className="text-sm font-semibold text-rose-400">Too many wrong attempts</div>
                <div className="text-xs tabular-nums text-rose-300/80">Try again in {remainLabel}</div>
              </div>
            ) : (
              <div className="mt-4 flex min-h-52 flex-col items-center justify-center gap-3">
                <UnlockMethods onSuccess={success} onFail={fail} wrongCount={lockScreen.wrong} maxWrong={5} noAuthLabel="Unlock" />
              </div>
            )}
          </div>
        </div>
        <div className="absolute bottom-5 left-5 flex items-center gap-1.5 text-xs text-white/60">
          {wifi ? <Wifi className="h-3.5 w-3.5 text-sky-300" /> : <WifiOff className="h-3.5 w-3.5" />}
          {wifi ? 'Connected' : 'Offline'}
        </div>
        <div className="absolute bottom-5 right-5 flex flex-col items-end gap-2.5">
          <div role="group" aria-label="Lock screen power options" className="flex items-center gap-2 rounded-2xl border border-white/10 bg-black/45 p-1.5 backdrop-blur">
            <LockPowerBtn label="Shutdown" tint="text-rose-400 hover:bg-rose-500/15" onClick={() => useOS.getState().shutdown()}>
              <Power className="h-4 w-4" />
            </LockPowerBtn>
            <LockPowerBtn label="Restart" tint="text-amber-300 hover:bg-amber-400/15" onClick={() => useOS.getState().restart()}>
              <RefreshCw className="h-4 w-4" />
            </LockPowerBtn>
            <LockPowerBtn label="Terminal" tint="text-sky-300 hover:bg-sky-500/15" onClick={() => setTermOpen(true)}>
              <SquareTerminal className="h-4 w-4" />
            </LockPowerBtn>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-white/45">
            <Lock className="h-3 w-3" /> {REDSEC.distro} {REDSEC.version} locked — L or Win+L locks, everything stays open
          </div>
        </div>
      </div>
      {termOpen && <LockTerminal password={password} onClose={() => setTermOpen(false)} />}
    </>
  )
}

/* Task 22 — one labeled power button on the lock screen (shutdown / restart / terminal) */
function LockPowerBtn({ label, tint, onClick, children }: { label: string; tint: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`flex h-10 items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition-colors ${tint}`}
    >
      {children}
      <span className="text-white/85">{label}</span>
    </button>
  )
}

/* Task 22 — REDSEC Recovery Terminal: opened from the lock screen's Terminal button.
   Full-screen black overlay whose ONLY chrome is the X close button. Commands:
   help / lock (QR remote-unlock pairing) / clear / exit. While a pairing session
   is active it polls the lockpair API every 3s — a remote factory reset armed
   from the phone wipes the OS immediately; the 6-digit code shown on the phone
   unlocks the PC. */
type TermLine = { id: number; kind: 'cmd' | 'out' | 'ok' | 'err' | 'dim'; text: string }

const TERM_LINE_COLOR: Record<Exclude<TermLine['kind'], 'cmd'>, string> = {
  out: 'text-slate-300',
  ok: 'text-sky-400',
  err: 'text-rose-400',
  dim: 'text-slate-500',
}

function LockTerminal({ password, onClose }: { password: string | null; onClose: () => void }) {
  const [lines, setLines] = useState<TermLine[]>([
    { id: 0, kind: 'out', text: 'REDSEC Recovery Terminal — type help for commands' },
  ])
  const [input, setInput] = useState('')
  const [pair, setPair] = useState<{ token: string; code: string; expiresAt: number } | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [codeInput, setCodeInput] = useState('')
  const [codeErr, setCodeErr] = useState(false)
  const idRef = useRef(1)
  const bodyRef = useRef<HTMLDivElement>(null)
  useClock(1000) // re-render every second — drives the session expiry countdown

  const push = useCallback((kind: TermLine['kind'], text: string) => {
    setLines((ls) => [...ls.slice(-200), { id: idRef.current++, kind, text }])
  }, [])

  /* generate the QR for /unlock?t=<token> whenever a pairing session starts */
  useEffect(() => {
    if (!pair) return
    let alive = true
    const url = `${location.origin}/unlock?t=${pair.token}`
    QRCode.toDataURL(url, { width: 240, margin: 1, color: { dark: '#000000', light: '#ffffff' } })
      .then((data) => {
        if (alive) setQr(data)
      })
      .catch(() => {
        if (alive) push('err', 'qr generation failed — open the URL printed below on your phone')
      })
    return () => {
      alive = false
    }
  }, [pair, push])

  /* critical: poll the pairing session every 3s while it is active — a remote
     factory reset must fire even if the user never types the code on the PC */
  useEffect(() => {
    if (!pair) return
    let stopped = false
    let warned = false
    const check = async () => {
      if (stopped) return
      if (Date.now() > pair.expiresAt) {
        stopped = true
        push('err', 'session expired — type lock again')
        setPair(null)
        setQr(null)
        return
      }
      try {
        const r = await fetch(`/api/os/lockpair?token=${pair.token}`, { cache: 'no-store' })
        const data = (await r.json().catch(() => null)) as { ok?: boolean; action?: string; unlocked?: boolean } | null
        if (stopped) return
        warned = false
        if (!data || !data.ok) {
          // session vanished server-side (process restart) — treat as expired
          push('err', 'pairing session lost — type lock again')
          setPair(null)
          setQr(null)
          return
        }
        if (data.action === 'factory_reset') {
          stopped = true
          push('err', 'REMOTE FACTORY RESET armed — wiping the OS…')
          useOS.getState().factoryReset(false)
          return
        }
        // unlocked:true without a code typed here is harmless — keep polling
      } catch {
        if (!warned) {
          warned = true
          push('dim', 'network unreachable — will retry…')
        }
      }
    }
    const t = setInterval(() => void check(), 3000)
    void check()
    return () => {
      stopped = true
      clearInterval(t)
    }
  }, [pair, push])

  /* auto-scroll the history to the bottom */
  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines, qr, pair])

  const startPairing = useCallback(async () => {
    if (pair && Date.now() < pair.expiresAt) {
      push('dim', 'pairing already active — scan the QR or type the 6-digit code')
      return
    }
    push('dim', 'starting remote-unlock pairing…')
    try {
      const r = await fetch('/api/os/lockpair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', password: password ?? '' }),
      })
      const data = (await r.json().catch(() => null)) as { ok?: boolean; token?: string; code?: string; expiresAt?: number } | null
      if (!r.ok || !data?.ok || !data.token || !data.code) {
        push('err', 'pairing failed — try again')
        return
      }
      setCodeInput('')
      setCodeErr(false)
      setPair({ token: data.token, code: data.code, expiresAt: data.expiresAt ?? Date.now() + 600_000 })
      push('ok', 'pairing ready — scan the QR with your phone')
    } catch {
      push('err', 'pairing failed — network unreachable')
    }
  }, [pair, password, push])

  const run = (raw: string) => {
    const cmd = raw.trim()
    if (!cmd) return
    push('cmd', cmd)
    const name = cmd.split(/\s+/)[0].toLowerCase()
    if (name === 'help') {
      push('out', 'commands: help — this list · lock — pair your phone (QR remote unlock) · clear — clear the screen · exit — close the terminal')
    } else if (name === 'lock') {
      void startPairing()
    } else if (name === 'clear') {
      setLines([])
    } else if (name === 'exit') {
      onClose()
    } else {
      push('err', `command not found: ${name} (try 'help')`)
    }
  }

  const verifyCode = () => {
    if (!pair) return
    if (codeInput.trim() === pair.code) {
      useOS.getState().setLockScreen({ wrong: 0, level: 0, until: 0 })
      void fetch('/api/os/lockpair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'complete', token: pair.token }),
      }).catch(() => { /* best-effort — the PC is already unlocking */ })
      useOS.getState().set({ locked: false })
      onClose()
    } else {
      setCodeErr(true)
      push('err', 'Wrong code — check your phone screen')
    }
  }

  const nowMs = Date.now()
  const expired = !!pair && nowMs > pair.expiresAt
  const remainMs = pair ? Math.max(0, pair.expiresAt - nowMs) : 0
  const remainLabel = `${Math.floor(remainMs / 60000)}:${String(Math.floor((remainMs % 60000) / 1000)).padStart(2, '0')}`
  const origin = typeof location !== 'undefined' ? location.origin : ''

  return (
    <div className="fixed inset-0 z-[9800] flex select-none flex-col bg-black font-mono" role="dialog" aria-modal="true" aria-label="REDSEC Recovery Terminal">
      {/* top bar — the ONLY control is the X close button */}
      <div className="flex h-10 flex-none items-center justify-between border-b border-sky-500/15 pl-4 pr-2">
        <div className="text-[10px] uppercase tracking-[0.25em] text-slate-500">REDSEC Recovery Terminal</div>
        <button onClick={onClose} aria-label="Close terminal" title="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100">
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* history */}
      <div ref={bodyRef} className="os-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[13px] leading-relaxed">
        {lines.map((l) => (
          <div key={l.id} className={`whitespace-pre-wrap break-words ${l.kind === 'cmd' ? 'text-slate-400' : TERM_LINE_COLOR[l.kind]}`}>
            {l.kind === 'cmd' ? (
              <span>
                <span className="font-bold text-sky-400">redsec-lock &gt; </span>
                {l.text}
              </span>
            ) : (
              l.text
            )}
          </div>
        ))}

        {pair && !expired && (
          <div className="my-3 inline-flex flex-col gap-2">
            <div className="rounded-xl bg-white p-2.5 shadow-[0_0_40px_rgba(14,165,233,0.25)]">
              {qr ? (
                <img src={qr} alt="QR code — scan with your phone to open the remote unlock page" className="h-[240px] w-[240px]" />
              ) : (
                <div className="flex h-[240px] w-[240px] items-center justify-center text-[11px] text-slate-500">generating QR…</div>
              )}
            </div>
            <div className="text-[12px] text-slate-300">Scan with your phone</div>
            <div className="break-all text-[11px] text-slate-600">{origin}/unlock?t={pair.token}</div>
            <div className="text-[11px] text-slate-500">
              Session expires in <span className="tabular-nums text-slate-400">{remainLabel}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <input
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value)
                  setCodeErr(false)
                }}
                onKeyDown={(e) => e.key === 'Enter' && verifyCode()}
                inputMode="numeric"
                autoComplete="off"
                aria-label="6-digit code from phone"
                placeholder="6-digit code from phone"
                className="w-48 rounded-lg border border-sky-500/30 bg-black px-3 py-2 text-center text-sm tracking-[0.25em] text-sky-200 outline-none placeholder:tracking-normal placeholder:text-slate-600 focus:border-sky-400"
              />
              <button onClick={verifyCode} className="h-9 rounded-lg bg-sky-600 px-3.5 text-xs font-bold text-white transition-colors hover:bg-sky-500">
                Verify
              </button>
            </div>
            {codeErr && <div className="text-[12px] text-rose-400">Wrong code — check your phone screen</div>}
          </div>
        )}
        {expired && <div className="mt-2 text-rose-400">session expired — type lock again</div>}
      </div>

      {/* prompt */}
      <form
        className="flex flex-none items-center gap-2 border-t border-sky-500/15 px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault()
          run(input)
          setInput('')
        }}
      >
        <span className="text-[13px] font-bold text-sky-400">redsec-lock &gt;</span>
        <input
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          aria-label="Terminal command"
          placeholder="type 'help' for commands"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-sky-100 caret-sky-400 outline-none placeholder:text-slate-600"
        />
      </form>
    </div>
  )
}

function ShutdownScreen() {
  const setPhase = useOS((s) => s.setPhase)
  return (
    <div className="flex h-screen w-screen flex-col items-center justify-center bg-black text-slate-500 select-none">
      <div className="text-sm">It is now safe to close this tab.</div>
      <div className="mt-1 text-xs text-slate-700">{REDSEC.distro} {REDSEC.version} is powered off — everything stays saved.</div>
      <button
        onClick={() => setPhase('boot')}
        className="group mt-10 flex h-20 w-20 items-center justify-center rounded-full border border-slate-700 transition-all hover:border-sky-500 hover:shadow-[0_0_30px_rgba(14,165,233,0.3)]"
        title="Power on"
      >
        <Power className="h-8 w-8 text-slate-600 transition-colors group-hover:text-sky-400" />
      </button>
    </div>
  )
}

/* OS destruction cinematic */
function DestroyOverlay() {
  return (
    <div className="fixed inset-0 z-[10050] flex flex-col items-center justify-center gap-4 bg-black/95 p-6 text-center">
      <style>{`@keyframes glitchFlicker { 0%,100%{opacity:1} 20%{opacity:.4} 40%{opacity:.9} 60%{opacity:.2} 80%{opacity:.7} }`}</style>
      <ShieldAlert className="h-16 w-16 animate-[glitchFlicker_0.6s_infinite] text-rose-500" />
      <div className="text-2xl font-bold text-rose-400">SECURITY LOCKDOWN — OS INTEGRITY COMPROMISED</div>
      <div className="max-w-lg text-sm text-slate-400">
        OS core files were extracted. <Zap className="inline h-4 w-4 text-amber-400" /> Self-destruct sequence triggered — {REDSEC.distro} {REDSEC.version}
        is being deleted and moved to the <b className="text-rose-300">real system trash</b>.
      </div>
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <XCircle className="h-4 w-4" /> Restoring will show: “harmful — delete it”.
      </div>
      <div className="mt-2 h-1 w-64 overflow-hidden rounded-full bg-white/10">
        <div className="h-full w-full origin-left animate-[grow_4s_linear] bg-rose-500" />
      </div>
      <style>{`@keyframes grow { from { transform: scaleX(0) } to { transform: scaleX(1) } }`}</style>
    </div>
  )
}
