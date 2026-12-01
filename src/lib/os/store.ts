// REDSEC v5.0 — OS Store (zustand, persisted)
'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type {
  ClipItem,
  DesktopItem,
  InstalledApp,
  MenuItem,
  Notif,
  OSStore,
  OSStoreWithActions,
  OSUpdate,
  Phase,
  SnapZone,
  WinState,
} from './types'
import { SNAP_FRACTIONS, panelPx, workAreaRect } from './types'
import type { QuickNote } from './types'
import { fs } from './fs'
import { clearDevGrant } from './owner'
import { SEC_CHAIN_UPGRADE_LEVELS } from './security/patches'

export const APP_META: Record<
  string,
  { name: string; icon: string; color: string; w: number; h: number; desktop?: boolean; web?: boolean }
> = {
  filemanager: { name: 'File Manager', icon: 'FolderOpen', color: '#60a5fa', w: 960, h: 600, desktop: true },
  /* Task 66 — Web Browser → FasterNet (the OS fast-lane network browser) */
  browser: { name: 'FasterNet', icon: 'Globe', color: '#0ea5e9', w: 1100, h: 700, desktop: true, web: true },
  youtube: { name: 'YouTube', icon: 'Youtube', color: '#ef4444', w: 1240, h: 760, desktop: true, web: true },
  dictionary: { name: 'Dictionary', icon: 'BookOpen', color: '#818cf8', w: 900, h: 640, web: true },
  news: { name: 'News', icon: 'Newspaper', color: '#f97316', w: 980, h: 660, web: true },
  gaming: { name: 'Gaming Hub', icon: 'Gamepad2', color: '#22d3ee', w: 1080, h: 700, desktop: true, web: true },
  /* Krita-class painting studio — real canvas engine, no web embed */
  photoeditor: { name: 'Enna E/Dtor', icon: 'Brush', color: '#e879f9', w: 1280, h: 800, desktop: true },
  /* M/Ø — kdenlive-class timeline video editor (multi-track, transitions, real export) */
  mvideo: { name: 'M/Ø Video', icon: 'Clapperboard', color: '#f43f5e', w: 1300, h: 820, desktop: true },
  paint: { name: 'Paint', icon: 'Palette', color: '#ec4899', w: 1000, h: 680, desktop: true },
  /* Task 66 — App Store → Open Store */
  appstore: { name: 'Open Store', icon: 'Store', color: '#38bdf8', w: 1000, h: 680, desktop: true },
  sheet: { name: 'Sheet', icon: 'Table', color: '#22c55e', w: 1340, h: 820, desktop: true },
  word: { name: 'Word', icon: 'FileText', color: '#3b82f6', w: 1340, h: 820, desktop: true },
  presentation: { name: 'Presentation', icon: 'Presentation', color: '#f59e0b', w: 1340, h: 820, desktop: true },
  notes: { name: 'Notes', icon: 'NotebookPen', color: '#fbbf24', w: 860, h: 600, desktop: true },
  settings: { name: 'Settings', icon: 'Settings', color: '#7dd3fc', w: 1020, h: 680, desktop: true },
  /* Task 37 — Calculator + Graphic Calc + Sci Converter merged into ONE app:
   * Kalkulator (scientific keypad, grapher, algebra, integrals, units,
   * electricity, currency). The old ids are remapped by the v22 migration. */
  kalkulator: { name: 'Kalkulator', icon: 'Calculator', color: '#818cf8', w: 1020, h: 680, desktop: true },
  /* ---- Task 58: the 'ai' app is REMOVED FOREVER — BlueStringRay-N1 lives in
   * the Terminal (AI command) and controls every app from the shell ---- */
  onecompiler: { name: 'OneCompiler', icon: 'Code2', color: '#0ea5e9', w: 1150, h: 720, web: true },
  camera: { name: 'Camera', icon: 'Camera', color: '#64748b', w: 760, h: 600, desktop: true },
  /* ---- Task 48: Map renamed GLONASS — OpenStreetMap embed (osm.org /export/embed format) ---- */
  map: { name: 'GLONASS', icon: 'Satellite', color: '#38bdf8', w: 1080, h: 680, desktop: true, web: true },
  /* Task 66 — Songs → Audio Fly (full-length streaming, premium streaming-class) */
  songs: { name: 'Audio Fly', icon: 'Music', color: '#fb7185', w: 960, h: 640, web: true },
  /* Task 66 — Terminal → Term X */
  terminal: { name: 'Term X', icon: 'TerminalSquare', color: '#0f2a44', w: 880, h: 560, desktop: true },
  weather: { name: 'Weather', icon: 'CloudSun', color: '#38bdf8', w: 940, h: 640, desktop: true, web: true },
  mirror: { name: 'Mirror TV', icon: 'MonitorPlay', color: '#dc2626', w: 1150, h: 720, web: true },
  pdfviewer: { name: 'PDF Viewer', icon: 'File', color: '#fb923c', w: 960, h: 700, desktop: true },
  provide: { name: 'Provide App', icon: 'Mic', color: '#38bdf8', w: 940, h: 640, desktop: true },
  svr: { name: 'SVR', icon: 'Image', color: '#fca5a5', w: 960, h: 640, desktop: true },
  bin: { name: 'Bin', icon: 'Trash2', color: '#78716c', w: 900, h: 600, desktop: true },
  shield: { name: 'Velikan', icon: 'ShieldCheck', color: '#ef4444', w: 1020, h: 680, desktop: true },
  /* ---- REDSEC 5.0 — Code Studio retired in 5.0.1 (was: code / Code Studio) ----
   * Task 47 — Clock + Calendar retired: merged into WDT (World Date Time) ---- */
  wdt: { name: 'WDT', icon: 'Globe2', color: '#60a5fa', w: 1060, h: 700, desktop: true },
  game2048: { name: '2048', icon: 'Gamepad2', color: '#fbbf24', w: 520, h: 700 },
  /* ---- Task 46: Backup Center retired as an app — its full backup/restore now lives in Settings ▸ Backup ---- */
  /* ---- Comm suite (Video Call & Mail retired in v5.0) ----
   * Task 77 — Chat → Text ER → NeoChat (Matrix-class messenger, saved forever):
   * Discord is REMOVED FOREVER — the app is now the KDE NeoChat experience:
   * secure text, photos, videos and audio over the OS network. */
  chat: { name: 'NeoChat', icon: 'MessagesSquare', color: '#8b5cf6', w: 1020, h: 680, desktop: true },
  /* ---- Task 78: Caterpillar: GitHub tools / repacks / real OS tool packs + git terminal ---- */
  caterpillar: { name: 'Caterpillar', icon: 'Bug', color: '#a3e635', w: 1100, h: 720, desktop: true, web: true },
  /* ---- REDSEC 7.0 "Black Sea" — DevKit RETIRED AS AN APP (v7.0.1): the whole
   * development kit is ported into Settings ▸ Developer options. ---- */
  /* ---- REDSEC 7.0 "Black Sea" — DeepClean: RAM + storage memory cleaner ---- */
  cleaner: { name: 'DeepClean', icon: 'Sparkles', color: '#34d399', w: 980, h: 660, desktop: true },
  /* ---- Task 13: GPU card → Task 18-final: Booster App (old GPU app renamed; Task
         Manager & Performance monitor are merged into it and retired as apps) ---- */
  gpu: { name: 'Booster App', icon: 'Rocket', color: '#38bdf8', w: 1080, h: 700, desktop: true },
  /* ---- Task 16/18: Mobile Link (RedSec Mobile VM bridge) ---- */
  mobilelink: { name: 'Mobile Link', icon: 'Smartphone', color: '#e4002b', w: 1040, h: 700, desktop: true },
  /* Task 20: 'website' (Our Website) app REMOVED in v5.1 — the showcase stays a public page only.
   * ---- Task 21: Secret Tab — zero-history browser window (opened from the Web Browser, hidden from every menu) ---- */
  secret: { name: 'Secret Tab', icon: 'Ghost', color: '#0a0a0a', w: 1020, h: 700 },
  /* Task 18-final: Owner Console retired as an app — its fleet cockpit is ported into Velikan */
  /* ---- Task 26d: OpenCode — the OS code IDE (real Run for 60+ languages, AI chat, saves to File Manager) ---- */
  opencode: { name: 'OpenCode', icon: 'Code2', color: '#22d3ee', w: 1150, h: 720, desktop: true },
  /* ---- Task 53: Cone Player — VLC-class media player (any video/audio, text→synth-stream converter) ---- */
  coneplayer: { name: 'Cone Player', icon: 'Cone', color: '#f97316', w: 1080, h: 680, desktop: true },
  /* ---- Unkernel — emulated Linux virtual desktop: kernel boot, window manager,
   * bash terminal, files, editor, monitor — all in-process, zero network ---- */
  unkernel: { name: 'Unkernel', icon: 'Cpu', color: '#22c55e', w: 1180, h: 740, desktop: true },
  /* ---- Task 30: the standalone Driver Manager + C / C++ Compiler apps are retired —
   * C and C++ compile inside OpenCode; drivers install from App Store ▸ Drivers ---- */
}

export const DEFAULT_DESKTOP = [
  'shield',
  'filemanager',
  'browser',
  'terminal',
  'appstore',
  'settings',
  'youtube',
  'camera',
  'provide',
  'bin',
  'paint',
  /* REDSEC 5.0 */
  'wdt',
  /* Comm suite */
  'chat',
  'gpu',
  /* Task 16: Mobile Link */
  'mobilelink',
  /* Task 18-final: Owner Console retired — fleet command lives inside Velikan */
  /* Task 26d: OpenCode */
  'opencode',
  /* Task 30: Driver Manager + C / C++ compilers retired (OpenCode + App Store ▸ Drivers) */
  /* Task 53: Cone Player */
  'coneplayer',
  /* M/Ø — kdenlive-class video editor */
  'mvideo',
  /* Unkernel — emulated Linux virtual desktop */
  'unkernel',
  /* Task 78: Caterpillar — GitHub tool packs */
  'caterpillar',
  /* REDSEC 7.0 "Black Sea" — DeepClean (DevKit retired into Settings ▸ Developer) */
  'cleaner',
]

const WALLPAPERS = 18

/* Task 35 — breach-notification guard. Matches any alarm-style wording that
   claims the OS/user was breached, hacked or compromised. Such notifications
   are dropped inside store.notify before they can reach the screen. */
const BREACH_ALARM_RE =
  /\b(breach(ed|er)?|you['’]?ve been hack|hacked you|system hack|got hack|being hack|compromis\w*|intruder (detected|alert)|backdoor (detected|found)|ransomware|malware (detected|found|alert)|virus (detected|found|alert)|keylogger (detected|found)|your (os|device|pc|computer) (is|has been) hack)\b/i

function isBreachAlarm(n: { title: string; body?: string }): boolean {
  return BREACH_ALARM_RE.test(n.title) || BREACH_ALARM_RE.test(n.body || '')
}

/* after snapping into a zone, these zones make up the rest of the layout (snap-assist chain) */
export const SNAP_CHAIN: Record<SnapZone, SnapZone[]> = {
  left: ['right'],
  right: ['left'],
  top: [],
  'third-l': ['third-c', 'third-r'],
  'third-c': ['third-l', 'third-r'],
  'third-r': ['third-l', 'third-c'],
  twoleft: ['third-r'],
  tworight: ['third-l'],
  tl: ['tr', 'bl', 'br'],
  tr: ['tl', 'bl', 'br'],
  bl: ['tl', 'tr', 'br'],
  br: ['tl', 'tr', 'bl'],
}

function initialDesktopItems(): DesktopItem[] {
  const items: DesktopItem[] = []
  DEFAULT_DESKTOP.forEach((appId, i) => {
    const col = Math.floor(i / 7)
    const row = i % 7
    items.push({ id: `desk_${appId}`, type: 'app', appId, label: APP_META[appId]?.name || appId, x: 24 + col * 104, y: 24 + row * 100 })
  })
  return items
}

const initial: OSStore = {
  setupComplete: false,
  username: 'User',
  password: null,
  pin: null,
  pattern: null,
  prefUnlock: 'password',
  continent: '',
  /* storage plan chosen in Settings (all tiers free — the old QR + 6-digit
     code vault gate was removed by request) */
  storageTier: 50,
  wallpaper: 'stock:0',
  themeBg: '#0f172a',
  taskbarColor: '#0a1424',
  taskbarAlign: 'left',
  taskbarPos: 'bottom' as const,
  taskbarAutoHide: false,
  taskbarTheme: 'redsec6',
  taskbarPinned: ['shield', 'filemanager', 'browser', 'terminal', 'wdt', 'appstore', 'opencode'],
  panelSize: 'small',
  /* Task 76 — Dash to Panel: full panel customization, permanent (persisted) */
  panelThickness: null as number | null, // 24–96px, null = theme default
  panelLength: 100, // % of the screen edge the panel spans
  panelAnchor: 'center' as const, // where the shortened panel sits: start/center/end
  /* v38 — user mandate: a MAXIMIZED app owns the whole screen, so the panel
     HIDES while it is up and RETURNS the moment it is closed, minimized or
     restored (desktop/background visible again). 'off' (permanent panel) and
     'always' (classic edge-reveal) remain selectable in Settings ▸ Panel. */
  panelIntellihide: 'maximized' as const, // maximized (default — hide over maximized apps) | off (permanent panel) | always (legacy autohide)
  panelShowStart: true,
  panelShowSearch: true,
  panelShowTaskView: true,
  panelShowFavs: true, // show favorite (pinned) applications
  panelShowRunning: true, // show running applications
  panelShowTray: true,
  panelShowClock: true,
  panelIconPad: 2, // px gap between app buttons (0–12)
  panelIconSize: 24, // app icon px (16–32)
  panelIndPos: 'bottom' as const, // running-indicator position
  panelIndStyle: 'dots' as const, // dots | dash | solid | none
  panelBgOverride: false, // override theme background color
  panelBgColor: '#0b1220',
  panelBgOpacity: 97, // % (40–100)
  panelGradient: false, // override theme with a vertical gradient
  panelGradTop: '#0b1220',
  panelGradBottom: '#183153',
  panelAnimateHover: true, // animate hovering app icons
  panelTooltip: true, // show tooltip on hover
  panelPreviews: true, // show window previews on hover
  panelClickAction: 'cycle-min' as const, // cycle-min | cycle | minimize | launch
  panelScrollPanel: 'desk' as const, // none | desk | cycle
  panelScrollIcon: 'cycle' as const, // none | cycle | min
  panelHotkeys: false, // Super+0..9 activates panel apps
  panelTrayFont: 0, // 0 = theme default
  panelItemPad: -1, // -1 = theme default
  panelAnimLaunch: true, // pop animation when a new window joins the panel

  /* ============ Task 77 — WINDOW PANEL (titlebar button customization) ============
     close / maximize / minimize buttons: WHERE they sit, their shape, size
     and color — customized in Settings ▸ Window Panel, applied to EVERY
     window, saved forever like the rest of the OS settings. */
  winBtnPos: 'right' as const, // right | center | left — where the cluster sits
  winBtnShape: 'rounded' as const, // macos | circle | square | rounded | pill
  winBtnSize: 13, // button diameter/edge px (9–20)
  winBtnGap: 7, // px between buttons (2–16)
  winBtnColorMin: '#f6c343', // minimize button color
  winBtnColorMax: '#3ecf6f', // maximize button color
  winBtnColorClose: '#f4574d', // close button color
  winBtnGlyph: true, // show the tiny − ▢ ✕ glyphs inside the buttons
  winBtnOrder: 'min-max-close' as const, // min-max-close | close-max-min
  taskbarLocked: false, // Task 77 — Lock taskbar (GNOME dash-to-panel behavior)
  startMenuStyle: 'chromeos' as const, // chromeos (Black Sea launcher bubble) | auto (theme-based) | modern | category
  widgetWorldClocks: true, // world clocks card in the widget panel
  wifi: true,
  bluetooth: true,
  airplane: false,
  nightLight: false,
  brightness: 100,
  volume: 70,
  sharing: true,
  autoTime: true,
  manualClock: null,
  desktopItems: initialDesktopItems(),
  installedApps: [],
  updates: [],
  drivers: { sound: true, internet: true, sharing: true, gpu: true, gamepad: true },
  installedDrivers: {}, // Task 30 App Store ▸ Drivers — nothing installed on a fresh OS
  osLock: { attempts: 0, lockedUntil: 0 },
  storeAgreed: false,
  voiceEnabled: false,
  /* v40 — the v5.0 patch series is retired: fresh installs start on the
   * v7.0 "Black Sea" baseline (the 4-patch chain upgrade pre-installed). */
  securityPatchLevel: 4,
  desktopWidgets: true,
  dnd: false,
  clipboardHistory: [],
  wallpaperSlideshow: { enabled: false, intervalMin: 15, scope: 'stock' },
  emojiRecents: [],
  appVolumes: {},
  mixerSolo: null,
  notifPrefs: {},
  recentApps: [],
  fullscreenWanted: false,
  shieldAutoScan: true,
  uiTheme: 'dark',
  skinStartIcon: null,
  skinTaskbarImage: null,
  customIconIds: {},
  startBarColor: null,
  taskbarCustomColor: null,
  windowBarColor: null,
  webDrivers: {},
  emuCores: {},
  browserBgColor: '',
  browserWallpaperId: '',
  browserWallpaperVideo: false,
  browserHistory: [],
  profilePhoto: null,
  autoLock: true,
  autoLockMins: 2,
  devMode: false, // Task 55 — Developer Options (off until the QR + 6-digit handshake verifies)
  devSince: null as number | null,
  /* ---- REDSEC v7.0 "Black Sea" — security enforcement ----
   * securityExtreme : tampering with OS files without Developer Options = PERMANENT device ban
   * browserGuard    : browsers outside the trusted allowlist get the DEVICE NOT COMPATIBLE gate
   * termxTextColor  : Term X custom text colour (Settings ▸ Fonts) — saved forever
   * devWinRadius    : Developer window shape — corner radius override (px, null = stock)
   * devWinScale     : Developer window size — default size scale (1 = stock) */
  securityExtreme: true,
  browserGuard: true,
  termxTextColor: null as string | null,
  devWinRadius: null as number | null,
  devWinScale: null as number | null,
  osFont: '',
  customFontId: '',
  widgetClock: true,
  widgetClockStyle: 'digital' as const,
  widgetWeather: true,
  widgetNews: true,
  widgetCalendar: true,
  /* Task 66 — live performance widget: GPU / CPU / FPS on the desktop */
  widgetPerf: true,
  /* Task 66 — Boot Loader customization (Settings › Boot Loader):
   * up to 50 custom boot lines, custom colors + title. null → stock code. */
  bootCustom: null as null | {
    enabled: boolean
    title: string
    lines: string[]
    okColor: string
    warnColor: string
    textColor: string
    accentColor: string
    showLoader: boolean
  },

  phase: 'boot',
  powerSeq: 'shutdown', // Task 69 — transient: which power log 'shutting' renders
  bootedOnce: false,
  locked: false,
  lockScreen: { wrong: 0, level: 0, until: 0 },
  windows: [],
  zCounter: 10,
  focusedWin: null,
  startOpen: false,
  widgetOpen: false,
  notifOpen: false,
  searchOpen: false,
  runOpen: false,
  clipOpen: false,
  emojiOpen: false,
  keyboardOpen: false,
  recording: false,
  notifications: [],
  ctx: null,
  snapPreview: null,
  snapAssist: null,
  mixerOpen: false,
  quickNotes: [],
  quickNotesOpen: false,
  sessionStart: Date.now(),
  closing: [],
  minimizing: [],
  vdeskActive: 0,
  taskViewOpen: false,
  vdeskCount: 1,
  shakeRestore: [],
  deskPicker: false,
  fullscreenActive: false,
  fsPromptOff: false,
}

/* ---------- aero shake ---------- */

export const useOS = create<OSStoreWithActions>()(
  persist(
    (set, get) => ({
      ...initial,

      /* ---------- boot / phase ---------- */
      setPhase: (p: Phase) => set({ phase: p, startOpen: false, widgetOpen: false, notifOpen: false, searchOpen: false, runOpen: false, clipOpen: false, emojiOpen: false }),
      completeSetup: (opts: { username: string; password: string | null; continent: string }) => {
        set({
          setupComplete: true,
          username: opts.username,
          password: opts.password,
          continent: opts.continent,
        })
      },
      login: () => set({ phase: 'desktop', sessionStart: Date.now() }),
      /* Task 69 — shutdown/restart first play the fake power log (30 service
         codes: 20 [ DONE ] + 10 [ ERROR ]) in the 'shutting' phase, THEN land:
         shutdown → off screen · restart → full boot sequence. Every window is
         wiped the same way as before. */
      shutdown: () => set({ phase: 'shutting', powerSeq: 'shutdown', windows: [], focusedWin: null, closing: [], minimizing: [], startOpen: false, widgetOpen: false, notifOpen: false }),
      restart: () => {
        set({ phase: 'shutting', powerSeq: 'restart', windows: [], focusedWin: null, closing: [], minimizing: [], startOpen: false, widgetOpen: false, notifOpen: false })
      },
      factoryReset: (keepUpdates: boolean) => {
        const updates = keepUpdates ? get().updates : []
        try {
          for (const k of Object.keys(localStorage)) if (k.startsWith('redsec4.')) localStorage.removeItem(k)
        } catch {}
        fs.wipeAll()
        set({ ...initial, updates, phase: 'boot' })
        setTimeout(() => window.location.reload(), 300)
      },
      destroyOS: () => {
        try {
          localStorage.clear()
        } catch {}
        fs.wipeAll()
        set({ ...initial, phase: 'boot' })
        setTimeout(() => window.location.reload(), 400)
      },

      /* ---------- windows ---------- */
      openApp: (appId: string, args?: Record<string, unknown>, titleOverride?: string) => {
        const st = get()
        // REDSEC 6.0 — the Neural Core learns from every real app launch
        import('./neural').then((m) => m.neuralTouch('open', appId)).catch(() => {})
        // focus existing window if same app & no args (except when args given)
        const existing = st.windows.find((w) => w.appId === appId && !args)
        // track for the start-menu "Recommended" section (most recent first, 8 kept)
        const recents = [{ appId, at: Date.now() }, ...st.recentApps.filter((r) => r.appId !== appId)].slice(0, 8)
        if (existing) {
          set({
            windows: st.windows.map((w) =>
              w.id === existing.id ? { ...w, minimized: false, z: st.zCounter + 1 } : w
            ),
            zCounter: st.zCounter + 1,
            focusedWin: existing.id,
            startOpen: false,
            searchOpen: false,
            runOpen: false,
            clipOpen: false,
            emojiOpen: false,
            recentApps: recents,
          })
          return existing.id
        }
        const meta = APP_META[appId.split(':')[0]] || { w: 900, h: 620, name: appId }
        const instName = appId.startsWith('inst:')
          ? st.installedApps.find((a) => a.id === appId.slice(5))?.name
          : undefined
        const n = st.windows.length
        /* Black Sea — developer window size: default size scale (Settings ▸
           Developer ▸ DevKit ▸ Window). 1/null = stock. */
        const scale = typeof st.devWinScale === 'number' && st.devWinScale > 0 ? st.devWinScale : 1
        const maxW = Math.min(Math.round(meta.w * scale), typeof window !== 'undefined' ? window.innerWidth - 80 : 1200)
        const maxH = Math.min(Math.round(meta.h * scale), typeof window !== 'undefined' ? window.innerHeight - 120 : 800)
        const win: WinState = {
          id: `win_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
          appId,
          title: titleOverride || instName || APP_META[appId.split(':')[0]]?.name || 'App',
          x: Math.max(12, 60 + (n % 8) * 34 - (maximizedSafe() ? 0 : 0)),
          y: Math.max(12, 48 + (n % 8) * 26),
          w: maxW,
          h: maxH,
          z: st.zCounter + 1,
          minimized: false,
          maximized: false,
          snap: null,
          prev: null,
          args,
          desk: st.vdeskActive,
        }
        set({ windows: [...st.windows, win], zCounter: st.zCounter + 1, focusedWin: win.id, startOpen: false, searchOpen: false, runOpen: false, clipOpen: false, emojiOpen: false, recentApps: recents })
        return win.id
      },
      closeWindow: (id: string) => {
        const st = get()
        if (!st.windows.some((w) => w.id === id)) return
        if (st.closing.includes(id)) return
        // play the close animation first, then really remove
        set({ closing: [...st.closing, id], focusedWin: st.focusedWin === id ? null : st.focusedWin })
        if (st.snapAssist?.forWin === id) set({ snapAssist: null })
        setTimeout(() => {
          const s2 = get()
          const windows = s2.windows.filter((w) => w.id !== id)
          const alive = windows.filter((w) => !w.minimized)
          const focused = alive.length ? alive[alive.length - 1].id : null
          set({ windows, focusedWin: focused, closing: s2.closing.filter((c) => c !== id), snapAssist: s2.snapAssist?.forWin === id ? null : s2.snapAssist })
        }, 170)
      },
      closeAll: () => {
        const st = get()
        st.windows.forEach((w) => get().closeWindow(w.id))
      },
      focusWindow: (id: string) => {
        const st = get()
        set({
          windows: st.windows.map((w) => (w.id === id ? { ...w, minimized: false, z: st.zCounter + 1 } : w)),
          zCounter: st.zCounter + 1,
          focusedWin: id,
        })
      },
      minimizeWindow: (id: string) => {
        const st = get()
        if (st.minimizing.includes(id)) return
        set({
          minimizing: [...st.minimizing, id],
          focusedWin: st.focusedWin === id ? null : st.focusedWin,
        })
        setTimeout(() => {
          const s2 = get()
          set({
            windows: s2.windows.map((w) => (w.id === id ? { ...w, minimized: true } : w)),
            minimizing: s2.minimizing.filter((m) => m !== id),
          })
        }, 150)
      },
      toggleMaximize: (id: string) => {
        const st = get()
        set({
          windows: st.windows.map((w) => {
            if (w.id !== id) return w
            if (w.maximized || w.snap) {
              const p = w.prev || { x: 60, y: 40, w: 900, h: 600 }
              return { ...w, maximized: false, snap: null, ...p, prev: null }
            }
            return { ...w, maximized: true, snap: null, prev: { x: w.x, y: w.y, w: w.w, h: w.h } }
          }),
        })
      },
      snapWindow: (id: string, zone: SnapZone, assist = true) => {
        const st = get()
        /* split geometry is computed against the DOCK-AWARE work area — with the
           taskbar on top/left/right the old innerWidth/innerHeight math put split
           windows under the dock or left gaps at the screen edge */
        const wa = workAreaRect(st.taskbarPos, panelPx(st.taskbarTheme, st.panelSize, st.panelThickness), st.panelThickness ?? undefined)
        /* snap assist (Windows 11): after filling a zone, offer other windows for the NEXT
           empty zone of the layout — chains through halves → thirds → quads.
           Already-filled zones are skipped. */
        const occupied = new Set(st.windows.filter((w) => w.id !== id).map((w) => w.snap))
        const chain = (SNAP_CHAIN[zone] || []).filter((z) => !occupied.has(z))
        const others = assist && chain.length > 0 ? st.windows.filter((w) => w.id !== id) : []
        set({
          windows: st.windows.map((w) => {
            if (w.id !== id) return w
            const prev = w.prev || { x: w.x, y: w.y, w: w.w, h: w.h }
            if (zone === 'top' || !SNAP_FRACTIONS[zone]) return { ...w, maximized: true, snap: null, prev }
            const f = SNAP_FRACTIONS[zone]
            return {
              ...w,
              maximized: false,
              snap: zone,
              prev,
              x: wa.x + Math.round(f.fx * wa.w),
              y: wa.y + Math.round(f.fy * wa.h),
              w: Math.round(f.fw * wa.w),
              h: Math.round(f.fh * wa.h),
            }
          }),
          snapPreview: null,
          snapAssist: others.length > 0 && chain.length > 0 ? { forWin: id, zone, chain } : null,
        })
      },
      setSnapAssist: (a) => set({ snapAssist: a }),
      setSnapPreview: (zone) => set({ snapPreview: zone }),
      /* viewport resize / device rotation / dock moved → re-fit every snapped
         window to its zone so split-screen layouts never drift out of alignment */
      relayoutSnapped: () => {
        const st = get()
        if (!st.windows.some((w) => w.snap)) return
        const wa = workAreaRect(st.taskbarPos, panelPx(st.taskbarTheme, st.panelSize, st.panelThickness), st.panelThickness ?? undefined)
        set({
          windows: st.windows.map((w) => {
            if (!w.snap || w.minimized) return w
            const f = SNAP_FRACTIONS[w.snap]
            if (!f) return w
            return {
              ...w,
              x: wa.x + Math.round(f.fx * wa.w),
              y: wa.y + Math.round(f.fy * wa.h),
              w: Math.round(f.fw * wa.w),
              h: Math.round(f.fh * wa.h),
            }
          }),
        })
      },

      /* ---------- virtual desktops ---------- */
      switchDesktop: (n: number) => {
        const st = get()
        const next = Math.min(st.vdeskCount - 1, Math.max(0, n))
        if (next === st.vdeskActive && !st.taskViewOpen) return
        // focus the topmost visible window of the target desktop
        const targets = st.windows.filter((w) => (w.desk ?? 0) === next && !w.minimized).sort((a, b) => a.z - b.z)
        const top = targets[targets.length - 1]
        set({ vdeskActive: next, taskViewOpen: false, focusedWin: top ? top.id : null, startOpen: false, searchOpen: false, widgetOpen: false, notifOpen: false, runOpen: false, clipOpen: false, emojiOpen: false, ctx: null })
      },
      cycleDesktop: (dir: 1 | -1) => {
        const st = get()
        get().switchDesktop(st.vdeskActive + dir)
      },
      addDesktop: (stayInOverview = false) => {
        const st = get()
        if (st.vdeskCount >= 9) {
          st.notify({ title: 'Desktop limit reached (9)', kind: 'warn' })
          return
        }
        set({ vdeskCount: st.vdeskCount + 1, vdeskActive: st.vdeskCount, taskViewOpen: stayInOverview ? st.taskViewOpen : false, focusedWin: null, startOpen: false, searchOpen: false, widgetOpen: false, notifOpen: false })
        st.notify({ title: `Desktop ${st.vdeskCount + 1} created`, body: 'Win+Ctrl+←/→ to switch • Win+Tab for Task View', kind: 'success', emoji: '🖥️' })
      },
      removeDesktop: (n: number) => {
        const st = get()
        if (st.vdeskCount <= 1) return
        const fallback = n === 0 ? 0 : n - 1 // windows merge into the previous desktop
        set({
          windows: st.windows.map((w) => ((w.desk ?? 0) === n ? { ...w, desk: fallback } : w)),
          vdeskCount: st.vdeskCount - 1,
        })
        const s2 = get()
        // renumber desks above n down by one
        set({
          windows: s2.windows.map((w) => ((w.desk ?? 0) > n ? { ...w, desk: (w.desk ?? 0) - 1 } : w)),
        })
        const target = s2.vdeskActive === n ? fallback : s2.vdeskActive > n ? s2.vdeskActive - 1 : s2.vdeskActive
        get().switchDesktop(Math.min(target, s2.vdeskCount - 1))
      },
      moveWinToDesktop: (winId: string, desk: number) => {
        const st = get()
        if (desk < 0 || desk >= st.vdeskCount) return
        set({ windows: st.windows.map((w) => (w.id === winId ? { ...w, desk } : w)) })
        const s2 = get()
        if (desk !== st.vdeskActive && s2.focusedWin === winId) set({ focusedWin: null })
      },
      moveFocusedToDesktop: (desk: number) => {
        const st = get()
        if (st.focusedWin) get().moveWinToDesktop(st.focusedWin, desk)
      },

      /* ---------- quick notes (Win+N) ---------- */
      addQuickNote: () => {
        const st = get()
        const n = st.quickNotes.length
        const colors: QuickNote['color'][] = ['amber', 'emerald', 'rose', 'slate']
        const note: QuickNote = {
          id: `qn_${Date.now().toString(36)}`,
          text: '',
          color: colors[n % colors.length],
          x: Math.min(window.innerWidth - 280, 120 + (n % 5) * 36),
          y: Math.min(window.innerHeight - 320, 90 + (n % 5) * 32),
        }
        set({ quickNotes: [...st.quickNotes, note], quickNotesOpen: true })
      },
      updateQuickNote: (id, patch) =>
        set({ quickNotes: get().quickNotes.map((q) => (q.id === id ? { ...q, ...patch } : q)) }),
      removeQuickNote: (id) => set({ quickNotes: get().quickNotes.filter((q) => q.id !== id) }),

      /* ---------- clipboard history ---------- */
      pushClipboard: (text: string) => {
        if (!text || !text.trim()) return
        const items = get().clipboardHistory
        if (items[0]?.text === text) return
        const item: ClipItem = { id: `cl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, text, at: Date.now(), pinned: false }
        const next = [item, ...items.filter((i) => i.text !== text)].slice(0, 25)
        set({ clipboardHistory: next })
      },
      removeClipboard: (id) => set({ clipboardHistory: get().clipboardHistory.filter((c) => c.id !== id) }),
      togglePinClipboard: (id) =>
        set({ clipboardHistory: get().clipboardHistory.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)) }),
      clearClipboard: () => set({ clipboardHistory: get().clipboardHistory.filter((c) => c.pinned) }),
      pushBrowserHistory: (e) =>
        set({ browserHistory: [e, ...get().browserHistory].slice(0, 150) }),
      clearBrowserHistory: () => set({ browserHistory: [] }),
      moveWindow: (id, x, y) =>
        set({ windows: get().windows.map((w) => (w.id === id ? { ...w, x, y, maximized: false, snap: null } : w)) }),
      resizeWindow: (id, w, h) =>
        set({ windows: get().windows.map((win) => (win.id === id ? { ...win, w, h, maximized: false, snap: null } : win)) }),
      setWindowTitle: (id, title) =>
        set({ windows: get().windows.map((w) => (w.id === id ? { ...w, title } : w)) }),

      /* ---------- desktop items ---------- */
      addDesktopItem: (item) => set({ desktopItems: [...get().desktopItems, item] }),
      removeDesktopItem: (id) => set({ desktopItems: get().desktopItems.filter((d) => d.id !== id) }),
      moveDesktopItem: (id, x, y) =>
        set({ desktopItems: get().desktopItems.map((d) => (d.id === id ? { ...d, x, y } : d)) }),
      renameDesktopItem: (id, label) => {
        const clean = label.trim()
        if (!clean) return
        set({ desktopItems: get().desktopItems.map((d) => (d.id === id ? { ...d, label: clean } : d)) })
      },
      sortDesktop: (by: 'name' | 'size' | 'type') => {
        const items = [...get().desktopItems]
        const st = get()
        items.sort((a, b) => {
          if (by === 'name') return a.label.localeCompare(b.label)
          if (by === 'type') return a.type.localeCompare(b.type) || a.label.localeCompare(b.label)
          const sa = sizeOfItem(a, st)
          const sb = sizeOfItem(b, st)
          return sb - sa
        })
        const perCol = Math.max(2, Math.floor((window.innerHeight - 140) / 100))
        const placed = items.map((it, i) => ({ ...it, x: 24 + Math.floor(i / perCol) * 104, y: 24 + (i % perCol) * 100 }))
        set({ desktopItems: placed })
      },
      installDesktopApp: (app: InstalledApp) => {
        const items = get().desktopItems
        const exists = items.some((i) => i.type === 'app' && i.appId === `inst:${app.id}`)
        const maxRow = Math.max(-1, ...items.filter((i) => i.x < 140).map((i) => Math.round((i.y - 24) / 100)))
        if (!exists) {
          set({
            desktopItems: [
              ...items,
              { id: `desk_inst_${app.id}`, type: 'app', appId: `inst:${app.id}`, label: app.name, x: 24, y: 24 + (maxRow + 1) * 100 },
            ],
          })
        }
      },

      /* ---------- installed apps ---------- */
      installApp: (app) => set({ installedApps: [...get().installedApps, app] }),
      uninstallApp: (id) =>
        set({
          installedApps: get().installedApps.map((a) => (a.id === id ? { ...a, status: 'uninstalled' } : a)),
          desktopItems: get().desktopItems.filter((d) => !(d.type === 'app' && d.appId === `inst:${id}`)),
          taskbarPinned: get().taskbarPinned.filter((p) => p !== `inst:${id}`),
        }),

      /* ---------- settings ---------- */
      set: (patch: Partial<OSStore>) => set(patch as OSStore),
      /* ---------- UI skin (Task 19) — custom images for start button / panel / icons ---------- */
      setSkinImage: (slot, nodeId, appId) =>
        set(
          slot === 'start'
            ? { skinStartIcon: nodeId }
            : slot === 'taskbar'
              ? { skinTaskbarImage: nodeId }
              : { customIconIds: { ...get().customIconIds, [appId || '']: nodeId } }
        ),
      clearSkinImage: (slot, appId) =>
        set(
          slot === 'start'
            ? { skinStartIcon: null }
            : slot === 'taskbar'
              ? { skinTaskbarImage: null }
              : (() => {
                  const next = { ...get().customIconIds }
                  if (appId) delete next[appId]
                  return { customIconIds: next }
                })()
        ),
      togglePin: (appId) => {
        /* Task 77 — Lock taskbar: a locked panel refuses pin/unpin everywhere */
        if (get().taskbarLocked) {
          get().notify({ title: 'Taskbar is locked', body: 'Unlock it: right-click the panel ▸ Lock taskbar.', kind: 'info', emoji: '🔒' })
          return
        }
        const p = get().taskbarPinned
        set({ taskbarPinned: p.includes(appId) ? p.filter((x) => x !== appId) : [...p, appId] })
      },
      notify: (n: Omit<Notif, 'id' | 'at'>) => {
        // per-app notification switch — blocked apps are dropped entirely (not even recorded)
        if (n.app && get().notifPrefs[n.app] === false) return ''
        /* OS policy — kernel messages NEVER reach the notification center.
           Kernel Guard incidents live in the security log (Settings ▸ Security)
           and Task Manager only; the toast panel is for user-facing app events. */
        if (n.app === 'kernel') return ''
        /* Task 35 — breach-notification guard (kernel policy: breach-alerts=OFF).
           Any notification that claims a breach/hack/intrusion is blocked at the
           source — Velikan neutralizes threats silently, it never scares. */
        if (isBreachAlarm(n)) {
          if (typeof console !== 'undefined') console.info('[shield] breach-style notification suppressed:', n.title)
          return ''
        }
        const dnd = get().dnd
        const item: Notif = { ...n, id: `nt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: Date.now(), ...(dnd ? { silent: true } : {}) }
        set({ notifications: [item, ...get().notifications].slice(0, 50) })
        return item.id
      },
      setNotifPref: (appId, allowed) => {
        const p = { ...get().notifPrefs }
        if (allowed) delete p[appId]
        else p[appId] = false
        set({ notifPrefs: p })
      },
      dismissNotif: (id) => set({ notifications: get().notifications.filter((n) => n.id !== id) }),
      clearNotifs: () => set({ notifications: [] }),
      addUpdate: (u: OSUpdate) => set({ updates: [...get().updates, u] }),
      removeUpdate: (id) => set({ updates: get().updates.filter((u) => u.id !== id) }),
      setOsLock: (lock) => set({ osLock: lock }),
      setLockScreen: (s) => set({ lockScreen: s }),
      /* Task 55 — Developer Options: on only after the REDSEC Mobile handshake;
         turning OFF instantly restores every protection (screen lock, OS files,
         text editing, Owner Console vault) and revokes the r5dev-… fleet grant */
      setDevMode: (on) => {
        if (!on) clearDevGrant()
        set(
          on
            ? { devMode: true, devSince: Date.now(), autoLock: false, lockScreen: { wrong: 0, level: 0, until: 0 } }
            : { devMode: false, devSince: null, autoLock: true, osLock: { attempts: 0, lockedUntil: 0 }, lockScreen: { wrong: 0, level: 0, until: 0 } }
        )
      },

      /* ---------- volume mixer ---------- */
      setAppVolume: (appId: string, vol: number) =>
        set({ appVolumes: { ...get().appVolumes, [appId]: Math.min(100, Math.max(0, Math.round(vol))) } }),

      /* ---------- aero shake ---------- */
      aeroShake: (winId: string) => {
        const st = get()
        const win = st.windows.find((w) => w.id === winId)
        if (!win) return
        const restore = st.shakeRestore
        // second shake of the same window → bring back everything it hid
        if (restore.length > 0 && restore[0] === winId) {
          set({
            windows: st.windows.map((w) => (restore.includes(w.id) ? { ...w, minimized: false } : w)),
            shakeRestore: [],
          })
          return
        }
        // first shake → minimize every other visible window on the same desktop
        const desk = win.desk ?? 0
        const others = st.windows.filter((w) => w.id !== winId && (w.desk ?? 0) === desk && !w.minimized)
        if (others.length === 0) return
        const ids = others.map((w) => w.id)
        set({
          windows: st.windows.map((w) => (ids.includes(w.id) ? { ...w, minimized: true } : w)),
          shakeRestore: [winId, ...ids],
        })
      },

      /* ---------- voice ---------- */
      executeVoiceCommand: (raw: string): string => {
        const st = get()
        const text = raw.trim()
        const t = text.toLowerCase()
        const say = (resp: string, emoji?: string) => {
          get().notify({ title: resp, emoji, kind: 'voice' })
          return resp
        }
        if (!t) return ''

        // sentiment emojis -> notification panel
        const pos2 = ['excellent', 'wow', 'yay', 'yeah', 'love', 'kiss', 'beautiful', 'amazing']
        if (/\b(good|nice|great|ok)\b/.test(t)) return say('😊 Good to hear!', '😊')
        if (pos2.some((w) => t.includes(w))) return say('😘❤️ Thank you! Love you too!', '😘')
        if (/\b(angry|sad|unhappy|mad|happened|upset)\b/.test(t)) return say('😢 Sorry… hope you feel better.', '😢')
        if (/\b(wtf|damn|hell|scary|fear|trauma|horrible)\b/.test(t)) return say('💀 Whoa, stay strong!', '💀')

        // time / date
        if (/\b(time|what.*time|time now)\b/.test(t) && !/\btime(r|s)\b/.test(t)) {
          const d = osNow(st.autoTime, st.manualClock)
          const resp = `It's ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
          return say(`🕐 ${resp}`, '🕐')
        }
        if (/\b(date|day|today|month|year)\b/.test(t)) {
          const d = osNow(st.autoTime, st.manualClock)
          const resp = `Today is ${d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`
          return say(`📅 ${resp}`, '📅')
        }

        // power
        if (/\b(shut ?down|power off|turn off the (os|computer|pc))\b/.test(t)) {
          setTimeout(() => get().shutdown(), 600)
          return say('⏻ Shutting down…', '⏻')
        }
        if (/\brestart|reboot\b/.test(t)) {
          setTimeout(() => get().restart(), 600)
          return say('🔄 Restarting…', '🔄')
        }
        if (/\bsleep\b/.test(t)) {
          set({ phase: 'sleep' })
          return say('🌙 Going to sleep…', '🌙')
        }
        if (/\block\b/.test(t)) {
          set({ locked: true })
          return say('🔒 OS locked', '🔒')
        }
        if (/\bscreenshot\b|\bscreen shot\b/.test(t)) {
          window.dispatchEvent(new CustomEvent('os-shot-request'))
          return say('📸 Taking a screenshot…', '📸')
        }
        // anti-virus (Velikan)
        if (/\b(virus|malware|antivirus|anti[- ]virus|shield|velikan|scan)\b/.test(t)) {
          const full = /\bfull\b/.test(t)
          const runIt = /\b(run|start|do|quick|full|launch|scan)\b/.test(t)
          get().openApp('shield', runIt ? { autoscan: full ? 'full' : 'quick' } : undefined)
          return say(
            runIt ? `🛡️ Running a ${full ? 'full' : 'quick'} virus scan…` : '🛡️ Opening Velikan — real-time protection is active.',
            '🛡️'
          )
        }
        // REDSEC 5.0 — backup & changelog
        if (/\b(back ?up|backup|restore)\b/.test(t)) {
          get().openApp('settings', { section: 'backup' })
          return say('🛢️ Opening Settings ▸ Backup — your OS, safely saved.', '🛢️')
        }
        if (/\b(what.?s new|changelog|new features|new in (this|the) (os|version|update)|five point o|5\.0)\b/.test(t)) {
          get().openApp('terminal', { command: 'changelog' })
          return say('📋 Showing the REDSEC 5.0 changelog in Terminal.', '📋')
        }
        // full screen (checked after screenshot so "screenshot" never collides)
        if (/\bfull ?screen\b|\bfullscreen\b/.test(t)) {
          void import('./fullscreen').then(({ isFullscreen, enterFullscreen, exitFullscreen }) => {
            const active = isFullscreen()
            const on = /\bon\b|enable|enter|go (?:to |into )?full|activate|fill (?:the )?screen|make it full/.test(t)
            const off = /\boff\b|disable|exit|leave|windowed/.test(t)
            const wantOn = off ? false : on ? true : !active
            if (wantOn && !active) void enterFullscreen()
            if (!wantOn && active) void exitFullscreen()
          })
          return say('⛶ Full screen — switching…', '⛶')
        }
        if (/\bdo not disturb\b|\bdnd\b|\bquiet mode\b/.test(t)) {
          const on = /\bon\b|enable|activate/.test(t)
          const off = /\boff\b|disable|deactivate/.test(t)
          const next = on ? true : off ? false : !st.dnd
          set({ dnd: next })
          return say(next ? '🔕 Do Not Disturb ON — notifications silenced' : '🔔 Do Not Disturb OFF', next ? '🔕' : '🔔')
        }
        if (/\bclipboard\b|\bclipboard history\b/.test(t)) {
          set({ clipOpen: true, startOpen: false, searchOpen: false })
          return say('📋 Clipboard history opened', '📋')
        }
        if (/\brun dialog\b|^run$|\bopen run\b/.test(t)) {
          set({ runOpen: true, startOpen: false, searchOpen: false })
          return say('🏃 Run dialog opened — type an app name', '🏃')
        }
        if (/\bemoji panel\b|\bopen emoji\b/.test(t)) {
          set({ emojiOpen: true })
          return say('😀 Emoji panel opened', '😀')
        }
        if (/\bvolume mixer\b|\bopen mixer\b|\baudio mixer\b/.test(t)) {
          set({ mixerOpen: true, startOpen: false, searchOpen: false, widgetOpen: false })
          return say('🎚️ Volume mixer opened', '🎚️')
        }
        // mute / unmute a specific app ("mute youtube", "unmute songs")
        const muteM = t.match(/^(un)?mute\s+(.+)$/)
        if (muteM) {
          const on = !muteM[1] // plain "mute X" → volume 0
          const name = muteM[2].trim()
          const target = findAppByName(name, st.installedApps)
          if (target) {
            get().setAppVolume(target, on ? 0 : 100)
            const label = APP_META[target.split(':')[0]]?.name || name
            return say(`${on ? '🔇' : '🔊'} ${label} ${on ? 'muted' : 'unmuted'}`, on ? '🔇' : '🔊')
          }
          return say(`❓ No app named "${name}" found`, '❓')
        }
        // solo mode ("solo youtube", "solo off", "stop solo")
        const soloM = t.match(/^(?:solo|focus audio)\s+(.+)$/)
        if (soloM) {
          const name = soloM[1].trim()
          if (/^(off|stop|end|exit|cancel|none)$/.test(name)) {
            set({ mixerSolo: null })
            return say('🔊 Solo off — all apps back to their own levels', '🔊')
          }
          const target = findAppByName(name, st.installedApps)
          if (target) {
            set({ mixerSolo: target })
            const label = APP_META[target.split(':')[0]]?.name || name
            return say(`🎧 Solo: ${label} — every other app muted`, '🎧')
          }
          return say(`❓ No app named "${name}" found`, '❓')
        }

        // toggles
        if (/\bwifi\b|\bwi-?fi\b/.test(t)) {
          const on = /\bon\b|enable/.test(t)
          const off = /\boff\b|disable/.test(t)
          if (on || off) {
            set({ wifi: on, airplane: on ? false : st.airplane })
            return say(`📶 WiFi ${on ? 'ON' : 'OFF'}`, '📶')
          }
        }
        if (/\bbluetooth\b|\bbt\b/.test(t)) {
          const on = /\bon\b|enable/.test(t)
          if (on || /\boff\b|disable/.test(t)) {
            set({ bluetooth: on })
            return say(`🔵 Bluetooth ${on ? 'ON' : 'OFF'}`, '🔵')
          }
        }
        if (/\bairplane\b|\bflight mode\b/.test(t)) {
          const on = /\bon\b|enable/.test(t)
          if (on || /\boff\b|disable/.test(t)) {
            set({ airplane: on, wifi: !on && st.wifi, bluetooth: !on && st.bluetooth })
            return say(`✈️ Airplane mode ${on ? 'ON' : 'OFF'}`, '✈️')
          }
        }
        if (/\bnight ?light\b/.test(t)) {
          const on = /\bon\b|enable/.test(t)
          if (on || /\boff\b|disable/.test(t)) {
            set({ nightLight: on })
            return say(`🌙 Night light ${on ? 'ON' : 'OFF'}`, '🌙')
          }
        }
        if (/\bsharing\b|\bhotspot\b/.test(t)) {
          const on = /\bon\b|enable/.test(t)
          if (on || /\boff\b|disable/.test(t)) {
            set({ sharing: on })
            return say(`📡 Sharing ${on ? 'ON' : 'OFF'}`, '📡')
          }
        }

        // volume & brightness
        const volUp = /\b(volume|sound).*(up|increase|raise|higher)\b/.test(t) || /\bturn up\b/.test(t)
        const volDown = /\b(volume|sound).*(down|decrease|lower|reduce)\b/.test(t) || /\bturn down\b/.test(t)
        if (volUp || volDown) {
          const pctMatch = t.match(/(\d+)\s*%?/)
          const step = pctMatch ? Math.min(100, Math.max(5, parseInt(pctMatch[1]))) : 10
          const v = Math.min(100, Math.max(0, st.volume + (volUp ? step : -step)))
          set({ volume: v })
          return say(`🔊 Volume ${v}%`, '🔊')
        }
        const brUp = /\b(brightness).*(up|increase|raise|higher)\b/.test(t)
        const brDown = /\b(brightness).*(down|decrease|lower|reduce|dim)\b/.test(t)
        if (brUp || brDown) {
          const v = Math.min(100, Math.max(10, st.brightness + (brUp ? 10 : -10)))
          set({ brightness: v })
          return say(`☀️ Brightness ${v}%`, '☀️')
        }

        if (/(next|switch to next|second) desktop/.test(t)) {
          get().cycleDesktop(1)
          return say('🖥️ Next desktop', '🖥️')
        }
        if (/(previous desktop|last desktop|back one desktop)/.test(t) || /switch to desktop (\d)/.test(t)) {
          const m = t.match(/switch to desktop (\d)/)
          if (m) {
            get().switchDesktop(parseInt(m[1]) - 1)
            return say(`🖥️ Desktop ${m[1]}`, '🖥️')
          }
          get().cycleDesktop(-1)
          return say('🖥️ Previous desktop', '🖥️')
        }
        if (/(new|create|add) (virtual )?desktop/.test(t)) {
          get().addDesktop()
          return say('🖥️ New desktop created', '🖥️')
        }
        if (/(task view|show desktops|all desktops|overview)/.test(t)) {
          set({ taskViewOpen: true })
          return say('🗂️ Task View opened', '🗂️')
        }
        if (/\b(move (this |focused |the )?window to desktop (\d))\b/.test(t)) {
          const m = t.match(/move (?:this |focused |the )?window to desktop (\d)/)
          if (m) {
            get().moveFocusedToDesktop(parseInt(m[1]) - 1)
            return say(`🖥️ Window moved to desktop ${m[1]}`, '🖥️')
          }
        }

        // window management
        if (/\bclose all\b/.test(t)) {
          get().closeAll()
          return say('❌ All windows closed', '❌')
        }
        if (/\b(maximize|max)\b/.test(t)) {
          if (st.focusedWin) get().toggleMaximize(st.focusedWin)
          return say('⬆️ Maximized', '⬆️')
        }
        if (/\bminimize\b/.test(t)) {
          if (st.focusedWin) get().minimizeWindow(st.focusedWin)
          return say('⬇️ Minimized', '⬇️')
        }
        if (/\b(close|quit)\b/.test(t)) {
          if (st.focusedWin) get().closeWindow(st.focusedWin)
          return say('❌ Closed', '❌')
        }
        if (/\bwidget panel\b|\bwidgets\b/.test(t)) {
          set({ widgetOpen: !st.widgetOpen })
          return say('🧩 Widget panel toggled', '🧩')
        }

        // uninstall app by voice
        const uni = t.match(/uninstall (.+)/)
        if (uni) {
          const name = uni[1].replace(/app|application/g, '').trim()
          const found = st.installedApps.find((a) => a.status === 'installed' && a.name.toLowerCase().includes(name))
          if (found) {
            get().uninstallApp(found.id)
            return say(`🗑️ ${found.name} uninstalled`, '🗑️')
          }
          const desk = st.desktopItems.find((d) => d.type === 'app' && d.label.toLowerCase().includes(name))
          if (desk) {
            get().removeDesktopItem(desk.id)
            return say(`🗑️ ${desk.label} removed from desktop`, '🗑️')
          }
          return say(`❓ No app named "${name}" found`, '❓')
        }

        // file manager navigation
        const folderMap: Record<string, string> = {
          photo: 'photos', photos: 'photos', picture: 'photos', pictures: 'photos',
          video: 'videos', videos: 'videos',
          document: 'documents', documents: 'documents',
          download: 'downloads', downloads: 'downloads',
          screenshot: 'screenshots', screenshots: 'screenshots',
          music: 'music', songs: 'music',
        }
        const nav = t.match(/go to (?:my |the )?([a-z]+)/) || t.match(/open (?:my |the )?(photos|videos|documents|downloads|screenshots|music)/)
        if (nav) {
          const root = folderMap[nav[1]]
          if (root) {
            get().openApp('filemanager', { folder: root })
            return say(`📂 Opening ${root}`, '📂')
          }
        }

        // open app
        const openMatch = t.match(/^(?:open|launch|start|run)\s+(.+)$/)
        if (openMatch) {
          const target = openMatch[1].replace(/\bapp\b|\bapplication\b|\bplease\b/g, '').trim()
          const appId = findAppByName(target, st.installedApps)
          if (appId) {
            get().openApp(appId)
            return say(`🚀 Opening ${APP_META[appId.split(':')[0]]?.name || target}`, '🚀')
          }
        }

        // search web
        const searchMatch = t.match(/^(?:search(?: for| in browser)?|google)\s+(.+)$/)
        if (searchMatch) {
          get().openApp('browser', { search: searchMatch[1] })
          return say(`🔍 Searching "${searchMatch[1]}"`, '🔍')
        }

        // type into focused app
        if (t.startsWith('type ') || t.startsWith('write ')) {
          const content = text.replace(/^(type|write)\s+/i, '')
          window.dispatchEvent(new CustomEvent('os-voice-type', { detail: { text: content } }))
          return say(`⌨️ Typed: ${content}`, '⌨️')
        }

        // default: if an app is focused, type into it; else not recognized
        if (st.focusedWin) {
          window.dispatchEvent(new CustomEvent('os-voice-type', { detail: { text } }))
          return say(`⌨️ Typed: ${text}`, '⌨️')
        }
        return say(`🤔 Not recognized: "${text}" — try "open app", "what time", "close all"…`, '🤔')
      },
    }),
    {
      name: 'redsec5.settings',
      storage: createJSONStorage(() => localStorage),
      // v1: panel/taskbar turned into the LXQt panel — installs still on the old 'default'
      // theme are migrated once; niri/hyprland picks are respected.
      // v2: REDSEC v5.0 — the pre-built Velikan anti-virus joins the desktop + panel.
      // v3: REDSEC 5.0 — Code Studio, Clock, Calendar, Task Manager, 2048, Backup Center +
      //     Velikan 5.0 scheduled scanning. No structural migration needed: new fields fall
      //     back to their defaults via the shallow merge.
      // v4: (retired) AI Voice joined the desktop.
      // v5: AI Voice is REMOVED FOREVER from the OS — the desktop icon and any taskbar
      //     pin are stripped from every existing install, and the app cannot come back.
      // v11: Owner Console app retired — fleet command ported into Velikan;
      //     desktop icon, dock pin and recents are stripped everywhere.
      // v12: Task Manager & Performance apps retired — both are merged into the
      //     GPU app which is renamed "Booster App". Old desktop icons, dock pins
      //     and recents are stripped; the gpu desktop icon is relabeled.
      // v13: Code Studio retires from the OS (desktop icon, dock pin and recents
      //     stripped everywhere — the Terminal `code` command now opens OneCompiler).
      //     v13 also lands UI personalization: uiTheme (dark/light/auto), skin
      //     images (start button / panel / icons), panel color overrides, and the
      //     App Store web-drivers & emulation-core registries. New fields fall
      //     back to their defaults via the shallow merge.
      // v22: Task 37 — Graphic Calc & Sci Converter retire; their tools are
      //     ported into the renamed Kalkulator app. Old desktop icons, dock
      //     pins and recents are remapped onto 'kalkulator' everywhere.
      // v23: Task 45 — Private App + QR/6-digit gates removed.
      // v24: Task 46 — Backup Center retires as an app: the full backup /
      //     restore moves into Settings ▸ Backup. The desktop icon, dock pin
      //     and recents entries are stripped from every existing install.
      // v25: Task 47 — Clock + Calendar retire as separate apps; both merge
      //     into WDT (World Date Time). The two old desktop icons collapse
      //     into one WDT icon, dock pins and recents are remapped, and the
      //     Terminal `clock` / `calendar` commands now open WDT tabs.
      // v32: Task 76 — Dash to Panel lands: panel thickness/length/anchor, Intellihide
      //     modes, running-indicator position/style, background color/opacity/gradient
      //     overrides, icon padding/size, hover animation, tooltips, window previews,
      //     click/scroll actions, Super+0..9 hotkeys, tray fine-tune, start-menu style
      //     and the world-clocks widget card. New fields fall back to their defaults
      //     via the shallow merge — no destructive migration needed.
      // v34: REDSEC 7.0 "Black Sea" — the panel is PERMANENT: autohide defaults
      //     to OFF and the ChromeOS launcher bubble becomes the start menu on
      //     every install (both can still be changed in Settings ▸ Panel).
      // v35: Black Sea enforcement — the DevKit app is retired into Settings ▸
      //     Developer options (icons/pins/recents stripped), extreme anti-tamper
      //     + browser guard default ON, Term X custom text colour + developer
      //     window shape/size overrides land with safe defaults.
      // v36: user mandate — panel Intellihide defaults to 'maximized': the
      //     panel hides while any maximized app fills the screen and returns
      //     when it is closed, minimized or restored. Supersedes v34's
      //     permanent-panel default on every existing install.
      // v37: user mandate REVERSED — the panel is PERMANENT again: it never
      //     hides (apps open, maximized, even true full screen). Every
      //     install moves back to 'off' — permanent panel.
      // v38: user mandate — Intellihide defaults to 'maximized' again: the
      //     panel hides while a maximized app fills the screen and returns
      //     the moment it is closed, minimized or restored.
      // v40: SECURITY SERIES UPGRADE v5.0 → v7.0 — every install lands on the
      //     Black Sea patch series (same features re-forged, +4 chain patches,
      //     loader.efi 4.0 boot chain re-signed).
      version: 40,
      migrate: (persisted: unknown, version: number) => {
        const p = (persisted || {}) as Partial<OSStore>
        if (version < 1 && (!p.taskbarTheme || p.taskbarTheme === 'default')) p.taskbarTheme = 'lxqt'
        if (version < 2) {
          // add the Velikan desktop icon (first slot)
          const items = p.desktopItems
          if (Array.isArray(items) && !items.some((i) => i.appId === 'shield')) {
            items.push({ id: 'desk_shield', type: 'app', appId: 'shield', label: 'Velikan', x: 24, y: 24 + (items.filter((i) => i.x < 140).length % 7) * 100 })
          }
          const pins = p.taskbarPinned
          if (Array.isArray(pins) && !pins.includes('shield')) pins.unshift('shield')
        }
        if (version < 3) {
          // REDSEC 5.0 — the whole desktop environment moves to the new RedSec Shell 5.0
          if (!p.taskbarTheme || p.taskbarTheme === 'lxqt') p.taskbarTheme = 'redsec5'
          if (typeof p.shieldAutoScan !== 'boolean') p.shieldAutoScan = true
          // add the new 5.0 app icons to the desktop (existing items keep their positions)
          const items = p.desktopItems
          if (Array.isArray(items)) {
            const v5Apps: Array<[string, string]> = [
              ['code', 'Code Studio'],
              ['clock', 'Clock'],
              ['calendar', 'Calendar'],
              ['backup', 'Backup Center'],
              ['taskmgr', 'Task Manager'],
            ]
            const col = Math.max(...items.map((i) => Math.floor(i.x / 104)), 0) + 1
            v5Apps.forEach(([appId, label], i) => {
              if (!items.some((it) => it.appId === appId)) {
                items.push({ id: `desk_${appId}`, type: 'app', appId, label, x: 24 + col * 104, y: 24 + i * 100 })
              }
            })
          }
          const pins = p.taskbarPinned
          if (Array.isArray(pins)) {
            if (!pins.includes('code')) pins.splice(4, 0, 'code')
            if (!pins.includes('clock')) pins.splice(5, 0, 'clock')
          }
        }
        if (version < 5) {
          // REDSEC 5.0.5 — AI Voice is removed forever: strip the desktop icon,
          // any taskbar pin and recents entries on every existing install.
          const items = p.desktopItems
          if (Array.isArray(items)) {
            const idx = items.findIndex((it) => it.appId === 'voice')
            if (idx >= 0) items.splice(idx, 1)
          }
          const pins = p.taskbarPinned
          if (Array.isArray(pins)) {
            const pi = pins.indexOf('voice')
            if (pi >= 0) pins.splice(pi, 1)
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'voice')
        }
        if (version < 6) {
          // REDSEC 5.6 — InterCore suite lands: Video Call, Chat, Mail,
          // InterCore vault + Security Core join the desktop for existing installs.
          const items = p.desktopItems
          if (Array.isArray(items)) {
            const v6Apps: Array<[string, string]> = [
              ['videocall', 'Video Call'],
              ['chat', 'Chat'],
              ['mail', 'Mail'],
              ['intercore', 'InterCore'],
              ['seccore', 'Security Core'],
            ]
            const col = Math.max(...items.map((i) => Math.floor(i.x / 104)), 0) + 1
            v6Apps.forEach(([appId, label], i) => {
              if (!items.some((it) => it.appId === appId)) {
                items.push({ id: `desk_${appId}`, type: 'app', appId, label, x: 24 + col * 104, y: 24 + i * 100 })
              }
            })
          }
          const pins = p.taskbarPinned
          if (Array.isArray(pins)) {
            if (!pins.includes('videocall')) pins.push('videocall')
            if (!pins.includes('chat')) pins.push('chat')
          }
        }
        if (version < 7) {
          // REDSEC 5.7 — Security Core retires; its heir Velikan ('shield')
          // already lives on the desktop. Strip seccore everywhere and add the
          // new GPU card to existing installs.
          const items = p.desktopItems
          if (Array.isArray(items)) {
            const idx = items.findIndex((it) => it.appId === 'seccore')
            if (idx >= 0) items.splice(idx, 1)
            if (!items.some((it) => it.appId === 'gpu')) {
              const maxRow = Math.max(...items.map((i) => Math.floor(i.y / 100)), 0)
              items.push({ id: 'desk_gpu', type: 'app', appId: 'gpu', label: 'GPU', x: 24, y: 24 + (maxRow + 1) * 100 })
            }
          }
          const pins7 = p.taskbarPinned
          if (Array.isArray(pins7)) {
            const pi = pins7.indexOf('seccore')
            if (pi >= 0) pins7.splice(pi, 1)
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'seccore')
        }
        if (version < 8) {
          // REDSEC 5.8 — Mobile Link lands: the RedSec Mobile VM
          // bridge joins the desktop (icon after GPU, pinned on the dock).
          const items = p.desktopItems
          if (Array.isArray(items) && !items.some((it) => it.appId === 'mobilelink')) {
            const maxCol = Math.max(...items.map((i) => Math.floor(i.x / 104)), 0)
            items.push({ id: 'desk_mobilelink', type: 'app', appId: 'mobilelink', label: 'Mobile Link', x: 24 + (maxCol + 1) * 104, y: 24 })
          }
          const pins = p.taskbarPinned
          if (Array.isArray(pins) && !pins.includes('mobilelink')) pins.push('mobilelink')
        }
        if (version < 9) {
          // REDSEC 5.9 — InterCore retires: the secure-archive vault moves into
          // the File Manager (Archive root). Strip the app from the desktop,
          // the dock and recents everywhere.
          const items = p.desktopItems
          if (Array.isArray(items)) {
            const idx = items.findIndex((it) => it.appId === 'intercore')
            if (idx >= 0) items.splice(idx, 1)
          }
          const pins9 = p.taskbarPinned
          if (Array.isArray(pins9)) {
            const pi = pins9.indexOf('intercore')
            if (pi >= 0) pins9.splice(pi, 1)
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'intercore')
        }
        if (version < 10) {
          // REDSEC 5.0 final — Video Call & Mail retire: strip both apps from
          // the desktop, the dock and recents everywhere (Chat remains).
          const items = p.desktopItems
          if (Array.isArray(items)) {
            for (const gone of ['videocall', 'mail']) {
              const idx = items.findIndex((it) => it.appId === gone)
              if (idx >= 0) items.splice(idx, 1)
            }
          }
          const pins10 = p.taskbarPinned
          if (Array.isArray(pins10)) {
            for (const gone of ['videocall', 'mail']) {
              const pi = pins10.indexOf(gone)
              if (pi >= 0) pins10.splice(pi, 1)
            }
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'videocall' && r?.appId !== 'mail')
        }
        if (version < 11) {
          // REDSEC 5.0 hardening — the Owner Console app retires: its fleet
          // cockpit is ported into Velikan (owner section). Strip the
          // desktop icon, dock pin and recents from every existing install.
          const items11 = p.desktopItems
          if (Array.isArray(items11)) {
            const idx = items11.findIndex((it) => it.appId === 'ownerconsole')
            if (idx >= 0) items11.splice(idx, 1)
          }
          const pins11 = p.taskbarPinned
          if (Array.isArray(pins11)) {
            const pi = pins11.indexOf('ownerconsole')
            if (pi >= 0) pins11.splice(pi, 1)
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'ownerconsole')
        }
        if (version < 12) {
          // REDSEC 5.0 — Task Manager & Performance retire into the Booster App
          // (the GPU app, renamed). Strip both old icons everywhere and relabel
          // the gpu desktop icon so every install shows the new name.
          const items12 = p.desktopItems
          if (Array.isArray(items12)) {
            for (const gone of ['performance', 'taskmgr']) {
              const idx = items12.findIndex((it) => it.appId === gone)
              if (idx >= 0) items12.splice(idx, 1)
            }
            const gpuItem = items12.find((it) => it.appId === 'gpu')
            if (gpuItem) gpuItem.label = 'Booster App'
          }
          const pins12 = p.taskbarPinned
          if (Array.isArray(pins12)) {
            for (const gone of ['performance', 'taskmgr']) {
              const pi = pins12.indexOf(gone)
              if (pi >= 0) pins12.splice(pi, 1)
            }
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'performance' && r?.appId !== 'taskmgr')
        }
        if (version < 14) {
          // (the v14 'Our Website' app was removed again in v15 — nothing to add)
        }
        if (version < 16) {
          // REDSEC 5.1 — OpenCode (the programming app) lands on every existing
          // desktop + dock: new column after the last icon, pinned on the dock.
          const items16 = p.desktopItems
          if (Array.isArray(items16) && !items16.some((it) => it.appId === 'opencode')) {
            const maxRow16 = Math.max(...items16.map((i) => Math.floor(i.y / 100)), 0)
            items16.push({ id: 'desk_opencode', type: 'app', appId: 'opencode', label: 'OpenCode', x: 24, y: 24 + (maxRow16 + 1) * 100 })
          }
          const pins16 = p.taskbarPinned
          if (Array.isArray(pins16) && !pins16.includes('opencode')) pins16.push('opencode')
        }
        if (version < 15) {
          // REDSEC 5.1 — the 'Our Website' app is removed from the OS forever
          // (the showcase stays a public page at /website, not an app). Strip the
          // desktop icon, dock pin and recents from every existing install.
          const items15 = p.desktopItems
          if (Array.isArray(items15)) {
            const idx = items15.findIndex((it) => it.appId === 'website')
            if (idx >= 0) items15.splice(idx, 1)
          }
          const pins15 = p.taskbarPinned
          if (Array.isArray(pins15)) {
            const pi = pins15.indexOf('website')
            if (pi >= 0) pins15.splice(pi, 1)
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'website')
        }
        if (version < 13) {
          // REDSEC 5.0.1 — Code Studio is removed from the OS forever: strip the
          // desktop icon, dock pin and recents from every existing install.
          const items13 = p.desktopItems
          if (Array.isArray(items13)) {
            const idx = items13.findIndex((it) => it.appId === 'code')
            if (idx >= 0) items13.splice(idx, 1)
          }
          const pins13 = p.taskbarPinned
          if (Array.isArray(pins13)) {
            const pi = pins13.indexOf('code')
            if (pi >= 0) pins13.splice(pi, 1)
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'code')
        }
        if (version < 18) {
          // Task 30 — the standalone C / C++ Compiler apps and the Driver Manager are
          // RETIRED: C and C++ compile inside OpenCode, drivers install from the
          // App Store ▸ Drivers tab. Strip their desktop icons, dock pins and
          // recents from every existing install (fresh installs never get them).
          const gone = ['drivers', 'capp', 'cppapp']
          const items18 = p.desktopItems
          if (Array.isArray(items18)) {
            for (let i = items18.length - 1; i >= 0; i--) {
              const aid = items18[i]?.appId
              if (aid && gone.includes(aid)) items18.splice(i, 1)
            }
          }
          const pins18 = p.taskbarPinned
          if (Array.isArray(pins18)) {
            for (let i = pins18.length - 1; i >= 0; i--) {
              const pid = pins18[i]
              if (pid && gone.includes(pid)) pins18.splice(i, 1)
            }
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => !(r?.appId && gone.includes(r.appId)))
        }
        if (version < 19) {
          // Task 34 — DOSBox left the OS: the "DOS BIOS & DOSBox" system driver is
          // gone (no DosPlayer, no /api/dos proxy, no DOS views in the Gaming Hub).
          // Strip any leftover install record so the driver stack reads 5 items.
          if (p.installedDrivers && typeof p.installedDrivers === 'object') {
            delete (p.installedDrivers as Record<string, unknown>).dosbios
          }
        }
        if (version < 20) {
          // Task 35 — storage plans (50 free / 100 / 150 GB QR+code gated):
          // default every existing install onto the free 50 GB tier.
          const t = (p as { storageTier?: unknown }).storageTier
          if (t !== 50 && t !== 100 && t !== 150) (p as { storageTier?: number }).storageTier = 50
          if (!Array.isArray((p as { storageUnlockedTiers?: unknown }).storageUnlockedTiers)) {
            ;(p as { storageUnlockedTiers?: number[] }).storageUnlockedTiers = [50]
          }
          if (typeof (p as { storagePin?: unknown }).storagePin !== 'string') {
            ;(p as { storagePin?: string | null }).storagePin = null
          }
        }
        if (version < 21) {
          // Task 36 — the Focus/Pomodoro feature is removed from the OS entirely:
          // strip every persisted focus field from existing installs.
          const gone21 = ['focus', 'lastFocusMins', 'focusStreak', 'breakSuggest', 'focusLog', 'focusGoalMins']
          for (const k of gone21) delete (p as Record<string, unknown>)[k]
        }
        if (version < 22) {
          // Task 37 — Graphic Calc & Sci Converter retire into the Kalkulator.
          // The Calculator app is renamed "Kalkulator": old ids are remapped on
          // the desktop / dock pins / recents, duplicates collapse to one icon.
          const KMAP: Record<string, string> = { calculator: 'kalkulator', converter: 'kalkulator', graphcalc: 'kalkulator' }
          const items22 = p.desktopItems
          if (Array.isArray(items22)) {
            let remapped = false
            for (let i = items22.length - 1; i >= 0; i--) {
              const aid = items22[i]?.appId
              if (aid && KMAP[aid]) {
                if (!remapped) {
                  items22[i].appId = 'kalkulator'
                  items22[i].label = 'Kalkulator'
                  items22[i].id = 'desk_kalkulator'
                  remapped = true
                } else {
                  items22.splice(i, 1)
                }
              }
            }
            // make sure every install keeps a math app on the desktop
            if (!remapped && !items22.some((it) => it.appId === 'kalkulator')) {
              items22.push({ id: 'desk_kalkulator', type: 'app', appId: 'kalkulator', label: 'Kalkulator', x: 24, y: 24 + (items22.filter((i) => i.x < 140).length % 7) * 100 })
            }
          }
          const pins22 = p.taskbarPinned
          if (Array.isArray(pins22)) {
            for (let i = 0; i < pins22.length; i++) {
              if (pins22[i] && KMAP[pins22[i]]) pins22[i] = 'kalkulator'
            }
            ;(p as { taskbarPinned?: string[] }).taskbarPinned = Array.from(new Set(pins22))
          }
          if (Array.isArray(p.recentApps)) {
            const seen22 = new Set<string>()
            p.recentApps = p.recentApps
              .map((r) => (r?.appId && KMAP[r.appId] ? { ...r, appId: 'kalkulator' } : r))
              .filter((r) => {
                if (!r?.appId) return true
                if (seen22.has(r.appId)) return false
                seen22.add(r.appId)
                return true
              })
          }
        }
        if (version < 23) {
          // The Private App is removed from the OS forever, and the storage
          // vault QR / 6-digit-code gate is gone (all tiers free). Strip the
          // private desktop icon, dock pin, recents and every leftover
          // gate field from existing installs.
          const items23 = p.desktopItems
          if (Array.isArray(items23)) {
            const idx = items23.findIndex((it) => it.appId === 'private')
            if (idx >= 0) items23.splice(idx, 1)
          }
          const pins23 = p.taskbarPinned
          if (Array.isArray(pins23)) {
            const pi = pins23.indexOf('private')
            if (pi >= 0) pins23.splice(pi, 1)
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'private')
          const gone23 = ['withPrivate', 'privateAuth', 'privateOpen', 'storagePin', 'storageUnlockedTiers']
          for (const k of gone23) delete (p as Record<string, unknown>)[k]
        }
        if (version < 24) {
          // Task 46 — Backup Center is retired as an app (it now lives in
          // Settings ▸ Backup): strip the desktop icon, dock pin and recents
          // from every existing install.
          const items24 = p.desktopItems
          if (Array.isArray(items24)) {
            const idx = items24.findIndex((it) => it.appId === 'backup')
            if (idx >= 0) items24.splice(idx, 1)
          }
          const pins24 = p.taskbarPinned
          if (Array.isArray(pins24)) {
            const pi = pins24.indexOf('backup')
            if (pi >= 0) pins24.splice(pi, 1)
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'backup')
        }
        if (version < 25) {
          // Task 47 — Clock + Calendar retire as separate apps and merge into
          // WDT (World Date Time): the two old desktop icons collapse into one
          // WDT icon (first slot wins), dock pins are remapped, and any recents
          // entries for the old ids now point at 'wdt'.
          const items25 = p.desktopItems
          if (Array.isArray(items25)) {
            const keepIdx = items25.findIndex((it) => it.appId === 'clock' || it.appId === 'calendar')
            if (keepIdx >= 0) {
              items25[keepIdx] = { ...items25[keepIdx], appId: 'wdt', label: 'WDT' }
              for (let pass = 0; pass < 2; pass++) {
                const di = items25.findIndex((it) => it.appId === 'clock' || it.appId === 'calendar')
                if (di < 0) break
                items25.splice(di, 1)
              }
            }
          }
          const pins25 = p.taskbarPinned
          if (Array.isArray(pins25)) {
            let hadPin = false
            for (let i = pins25.length - 1; i >= 0; i--) {
              if (pins25[i] === 'clock' || pins25[i] === 'calendar') {
                if (!hadPin) {
                  pins25[i] = 'wdt'
                  hadPin = true
                } else pins25.splice(i, 1)
              }
            }
          }
          if (Array.isArray(p.recentApps)) {
            let hadRecent = false
            p.recentApps = p.recentApps.filter((r) => {
              if (r?.appId === 'clock' || r?.appId === 'calendar') {
                if (hadRecent) return false
                hadRecent = true
                r.appId = 'wdt'
              }
              return true
            })
          }
        }
        if (version < 26) {
          // REDSEC 6.0 “BlueStringRay” — every install moves to the Carbon Blue
          // RedSec Shell 6.0 panel (redsec5 stays selectable in Settings › Taskbar).
          if (p.taskbarTheme === 'redsec5') p.taskbarTheme = 'redsec6'
        }
        if (version < 27) {
          // Task 53 — Cone Player (VLC-class media player) joins the desktop
          // for every existing install (new column when the last one is full).
          const items27 = p.desktopItems
          if (Array.isArray(items27) && !items27.some((it) => it.appId === 'coneplayer')) {
            const maxCol = Math.max(...items27.map((i) => Math.floor(i.x / 104)), 0)
            const colRows = items27.filter((i) => Math.floor(i.x / 104) === maxCol).length
            const col = colRows >= 7 ? maxCol + 1 : maxCol
            items27.push({
              id: 'desk_coneplayer',
              type: 'app',
              appId: 'coneplayer',
              label: 'Cone Player',
              x: 24 + col * 104,
              y: 24 + (colRows % 7) * 100,
            })
          }
        }
        if (version < 28) {
          // Task 55 — Developer Options: every existing install starts with the
          // developer handshake OFF (the QR + 6-digit ceremony grants it).
          if (typeof p.devMode !== 'boolean') p.devMode = false
          if (typeof p.devSince !== 'number') p.devSince = null
        }
        if (version < 30) {
          // Task 63 — REDSEC Shield is retired as a name: the app is now
          // VELIKAN. Every existing desktop icon is relabeled in place (the
          // 'shield' app id, dock pin and recents stay untouched — same app,
          // new name).
          const items30 = p.desktopItems
          if (Array.isArray(items30)) {
            for (const it of items30) {
              if (it.appId === 'shield' && typeof it.label === 'string' && /shield/i.test(it.label)) it.label = 'Velikan'
            }
          }
        }
        if (version < 31) {
          // Task 66 — the Drivers shape gains `gamepad`; normalize every
          // existing install so the driver flags stay total.
          if (p.drivers && typeof p.drivers === 'object' && typeof (p.drivers as { gamepad?: boolean }).gamepad !== 'boolean') {
            p.drivers = { ...p.drivers, gamepad: true }
          }
          // Task 66 — the four renamed apps relabel every existing desktop icon
          // in place (app ids, dock pins and recents stay untouched — same
          // app, new name). Also arms the new perf widget + boot customizer.
          const RENAMES31: Record<string, string> = {
            appstore: 'Open Store',
            terminal: 'Term X',
            browser: 'FasterNet',
            songs: 'Audio Fly',
          }
          const items31 = p.desktopItems
          if (Array.isArray(items31)) {
            for (const it of items31) {
              const next = it.appId ? RENAMES31[it.appId] : undefined
              if (next && typeof it.label === 'string' && it.label !== next) it.label = next
            }
          }
          if (typeof p.widgetPerf !== 'boolean') p.widgetPerf = true
        }
        if (version < 33) {
          // Task 77 — Chat → Text ER: every desktop icon, widget label and start
          // entry relabels to the new name (the app id stays 'chat' — history,
          // rooms and saved data all survive). The panel also starts AUTO-HIDING
          // (user mandate) unless the user already picked a mode deliberately.
          const items33 = p.desktopItems
          if (Array.isArray(items33)) {
            for (const it of items33) {
              if (it.appId === 'chat' && (it.label === 'Chat' || typeof it.label === 'string')) it.label = 'Text ER'
            }
          }
          if (p.panelIntellihide === undefined || p.panelIntellihide === 'off') p.panelIntellihide = 'always'
        }
        if (version < 34) {
          // REDSEC 7.0 "Black Sea" — panel PERMANENT (autohide off) + the new
          // ChromeOS launcher bubble takes over the start menu. The v33 rule
          // above is intentionally reversed: permanence wins.
          p.panelIntellihide = 'off'
          p.taskbarAutoHide = false
          p.startMenuStyle = 'chromeos'
        }
        if (version < 35) {
          // REDSEC v7.0 "Black Sea" — the DevKit app is retired FOREVER: the
          // whole development kit now lives in Settings ▸ Developer options.
          // Strip every desktop icon, panel pin and recent pointing at it.
          if (Array.isArray(p.desktopItems)) {
            p.desktopItems = p.desktopItems.filter((it) => it?.appId !== 'devkit')
          }
          if (Array.isArray(p.taskbarPinned)) {
            p.taskbarPinned = p.taskbarPinned.filter((x) => x !== 'devkit')
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'devkit')
          // Black Sea enforcement defaults: extreme anti-tamper + browser guard
          if (typeof p.securityExtreme !== 'boolean') p.securityExtreme = true
          if (typeof p.browserGuard !== 'boolean') p.browserGuard = true
        }
        if (version < 36) {
          // v36 — (SUPERSEDED by v37) panel Intellihide moved to 'maximized'
          // for the hide-over-maximized behavior. Kept for migration history.
          p.panelIntellihide = 'maximized'
          p.taskbarAutoHide = false
        }
        if (version < 37) {
          // v37 — (SUPERSEDED by v38) the panel was made permanent ('off').
          // Kept for migration history.
          p.panelIntellihide = 'off'
          p.taskbarAutoHide = false
        }
        if (version < 38) {
          // v38 — user mandate: MAXIMIZED APP ⇒ PANEL HIDES · desktop visible ⇒
          // PANEL SHOWS. Every install moves to the 'maximized' Intellihide
          // mode; 'off' (permanent) / 'always' (edge-reveal) stay in Settings.
          p.panelIntellihide = 'maximized'
          p.taskbarAutoHide = false
        }
        if (version < 39) {
          // v39 — NeoChat: Text ER drops Discord forever and becomes the KDE
          // NeoChat experience; Photo Editor becomes Enna E/Dtor (real canvas
          // engine); M/Ø Video joins the dock. Every existing label updates in
          // place — app ids, history and saved data all survive.
          const RENAMES39: Record<string, string> = {
            chat: 'NeoChat',
            photoeditor: 'Enna E/Dtor',
            mvideo: 'M/Ø Video',
          }
          const items39 = p.desktopItems
          if (Array.isArray(items39)) {
            for (const it of items39) {
              const next = it.appId ? RENAMES39[it.appId] : undefined
              if (next && typeof it.label === 'string' && it.label !== next) it.label = next
            }
          }
        }
        if (version < 40) {
          // v40 — SECURITY SERIES UPGRADE v5.0 → v7.0 "Black Sea": the whole
          // patch series moves to v7.0 with the SAME security features the
          // user runs (six kernel guards, Velikan real-time + AI heuristics +
          // SIG-SHIELD, anti-spyware probe, IMA, secure boot, redfw, audit
          // journal) — re-signed and re-forged on the redsec7.0-native kernel.
          // The 4-patch chain upgrade installs automatically and is logged.
          const lvl40 = typeof p.securityPatchLevel === 'number' ? p.securityPatchLevel : 1
          p.securityPatchLevel = lvl40 + SEC_CHAIN_UPGRADE_LEVELS
          const ups40 = Array.isArray(p.updates) ? p.updates : []
          const at40 = Date.now()
          p.updates = [
            ...ups40,
            { id: `upd_blacksea_chain_${at40.toString(36)}`, name: 'Security series upgraded v5.0 → v7.0 — Black Sea (4-patch chain installed)', kind: 'security', at: at40 },
            { id: `upd_loader4_${(at40 + 1).toString(36)}`, name: 'loader.efi 4.0 — GRUB-class EFI boot manager re-signed (PCR[0..9], rollback protection)', kind: 'security', at: at40 + 1 },
          ] as OSUpdate[]
        }
        if (version < 29) {
          // Task 58 — the standalone AI app is REMOVED FOREVER (the AI now lives
          // in the Terminal `AI` command; activation lives in the Provide App):
          // strip EVERY desktop icon, dock pin and recent pointing at it from
          // every existing install. It can never come back. (Task 65 — filter,
          // not a single findIndex/splice, so duplicate legacy icons die too.)
          if (Array.isArray(p.desktopItems)) {
            p.desktopItems = p.desktopItems.filter((it) => it?.appId !== 'ai')
          }
          if (Array.isArray(p.taskbarPinned)) {
            p.taskbarPinned = p.taskbarPinned.filter((x) => x !== 'ai')
          }
          if (Array.isArray(p.recentApps)) p.recentApps = p.recentApps.filter((r) => r?.appId !== 'ai')
        }
        return p as OSStore
      },
      partialize: (s) => {
        const { windows, zCounter, focusedWin, ctx, snapPreview, snapAssist, phase, powerSeq, startOpen, widgetOpen, notifOpen, searchOpen, runOpen, clipOpen, emojiOpen, keyboardOpen, recording, sessionStart, locked, closing, minimizing, vdeskActive, taskViewOpen, mixerOpen, shakeRestore, deskPicker, fullscreenActive, fsPromptOff, ...rest } = s
        return rest as unknown as OSStore
      },
    }
  )
)

function maximizedSafe() {
  return false
}

function sizeOfItem(a: DesktopItem, st: OSStore): number {
  if (a.type === 'folder') return 1000
  const app = a.appId?.startsWith('inst:') ? st.installedApps.find((x) => x.id === a.appId?.slice(5)) : null
  return app?.html?.length || 500
}

export function findAppByName(name: string, installed: InstalledApp[]): string | null {
  const n = name.toLowerCase().trim()
  if (!n) return null
  /* Task 47 — retired-app aliases (clock / calendar → wdt) resolve first so
     voice commands, Spotlight and Run all land on the merged app */
  const alias = RUN_ALIASES[n]
  if (alias && APP_META[alias]) return alias
  for (const [id, meta] of Object.entries(APP_META)) {
    if (id === n || meta.name.toLowerCase() === n || meta.name.toLowerCase().includes(n) || n.includes(meta.name.toLowerCase().split(' ')[0])) {
      if (meta.name.toLowerCase().split(' ')[0].length > 2 || id === n) return id
    }
  }
  const inst = installed.find((a) => a.status === 'installed' && (a.name.toLowerCase() === n || a.name.toLowerCase().includes(n)))
  if (inst) return `inst:${inst.id}`
  return null
}

/* aliases for the Run dialog / terminal `run` / Win+R */
export const RUN_ALIASES: Record<string, string> = {
  cmd: 'terminal',
  console: 'terminal',
  /* Task 66 — the renamed apps answer to BOTH names forever */
  'term x': 'terminal',
  termx: 'terminal',
  terminal: 'terminal',
  fasternet: 'browser',
  'web browser': 'browser',
  'open store': 'appstore',
  'app store': 'appstore',
  'audio fly': 'songs',
  audiofly: 'songs',
  songs: 'songs',
  music: 'songs',
  notepad: 'notes',
  /* Task 77 — the messenger answers to every name it ever had */
  neochat: 'chat',
  'neo chat': 'chat',
  matrix: 'chat',
  'text er': 'chat',
  texter: 'chat',
  text: 'chat',
  chat: 'chat',
  messages: 'chat',
  /* Enna E/Dtor + M/Ø Video */
  enna: 'photoeditor',
  'enna e/dtor': 'photoeditor',
  edtor: 'photoeditor',
  photoeditor: 'photoeditor',
  'photo editor': 'photoeditor',
  krita: 'photoeditor',
  'm/ø': 'mvideo',
  'm/ø video': 'mvideo',
  mvideo: 'mvideo',
  videoeditor: 'mvideo',
  'video editor': 'mvideo',
  kdenlive: 'mvideo',
  /* Task 78 — Caterpillar (GitHub tool packs) */
  caterpillar: 'caterpillar',
  cater: 'caterpillar',
  github: 'caterpillar',
  tools: 'caterpillar',
  /* Task 63 — the app once named REDSEC Shield answers to Velikan now */
  velikan: 'shield',
  /* Task 65 — the standalone AI app is gone: "AI" now points at the Terminal,
     the app where the neural core lives (also stops the fuzzy match on Paint) */
  ai: 'terminal',
  /* Task 37 — everything math-related lands on the Kalkulator */
  calc: 'kalkulator',
  kalkulator: 'kalkulator',
  converter: 'kalkulator',
  sciconv: 'kalkulator',
  graphcalc: 'kalkulator',
  graph: 'kalkulator',
  explorer: 'filemanager',
  files: 'filemanager',
  mycomputer: 'filemanager',
  paint: 'paint',
  word: 'word',
  excel: 'sheet',
  ppt: 'presentation',
  powerpoint: 'presentation',
  store: 'appstore',
  /* Task 53 — Cone Player (the VLC of REDSEC) */
  vlc: 'coneplayer',
  player: 'coneplayer',
  media: 'coneplayer',
  coneplayer: 'coneplayer',
  /* Unkernel — the Linux desktop answers to all its names */
  unkernel: 'unkernel',
  linux: 'unkernel',
  'virtual desktop': 'unkernel',
  taskmgr: 'gpu',
  performance: 'gpu',
  booster: 'gpu',
  boost: 'gpu',
  control: 'settings',
  settings: 'settings',
  'ms-settings': 'settings',

  secret: 'secret',
  'secret tab': 'secret',
  incognito: 'secret',

  /* Task 26d: OpenCode (code IDE) */
  opencode: 'opencode',
  code: 'opencode',
  ide: 'opencode',

  /* Task 47: WDT — World Date Time (Clock + Calendar merged) */
  clock: 'wdt',
  calendar: 'wdt',
  wdt: 'wdt',
  'world date time': 'wdt',
  'world clock': 'wdt',
  alarm: 'wdt',
  stopwatch: 'wdt',
  timer: 'wdt',
}

/* apps hidden from the Start menu / search lists (Secret Tab is reachable only
   from the Web Browser — that's the point of it being secret) */
export const MENU_HIDDEN = new Set(['secret'])

/* global OS font stacks (Settings → Personalize fonts) — web-safe only, zero CDN */
export const FONT_STACKS: Record<string, { label: string; stack: string; note: string }> = {
  '': { label: 'System Default', stack: '', note: 'The classic REDSEC look' },
  modern: { label: 'Modern Sans', stack: "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif", note: 'Clean & neutral' },
  elegant: { label: 'Elegant Serif', stack: "Georgia, 'Palatino Linotype', 'Book Antiqua', serif", note: 'Refined & classic' },
  mono: { label: 'Terminal Mono', stack: "ui-monospace, 'Cascadia Code', 'Courier New', monospace", note: 'Hacker energy' },
  rounded: { label: 'Rounded Playful', stack: "'Comic Sans MS', 'Chalkboard SE', 'Trebuchet MS', sans-serif", note: 'Soft & friendly' },
  bold: { label: 'Bold Impact', stack: "Impact, 'Arial Black', 'Franklin Gothic Bold', sans-serif", note: 'Loud & heavy' },
  handwriting: { label: 'Handwriting', stack: "'Segoe Script', 'Brush Script MT', 'Savoye LET', cursive", note: 'Personal & warm' },
  vintage: { label: 'Vintage Type', stack: "'Times New Roman', 'Georgia', 'Garamond', serif", note: 'Old-school press' },
}

export function resolveRunTarget(raw: string, installed: InstalledApp[]): string | null {
  const low = raw.toLowerCase().trim().replace(/\s+/g, '')
  if (RUN_ALIASES[low]) return RUN_ALIASES[low]
  return findAppByName(raw, installed)
}

export function osNow(autoTime: boolean, manual: { base: number; at: number } | null): Date {
  if (autoTime || !manual) return new Date()
  return new Date(manual.base + (Date.now() - manual.at))
}

/* ---------- context menu helper ---------- */
export function openCtx(x: number, y: number, items: MenuItem[]): void {
  useOS.getState().set({ ctx: { open: true, x, y, items } } as Partial<OSStore>)
}
export function closeCtx(): void {
  useOS.getState().set({ ctx: null } as Partial<OSStore>)
}

/* ---------- voice typing event helper ---------- */
export function emitVoiceType(text: string): void {
  window.dispatchEvent(new CustomEvent('os-voice-type', { detail: { text } }))
}

export { WALLPAPERS }
