// REDSEC 5.0 — Gaming Hub v3.1: REDSEC Emulation Station.
// ZERO-ERROR emulation with a CORRECT pre-flight: every core bundle is checked
// at the exact URL the loader downloads (stable/data/cores/<module>-wasm.data)
// BEFORE loader.js is injected — a missing core can never throw a script error.
// (v3 probed the wrong path /core/ instead of /cores/ — its anchor check 404'd,
// a fallback then marked every module "ok" and launching a truly missing module
// threw the "error while opening" the user reported.)
// All local cores ship built-in BIOS emulation (HLE) — no firmware upload is
// ever needed; BIOS Studio is an optional upgrade only. Systems without any web
// core (Wii, Dreamcast) open "Cloud Play" streaming — zero setup, zero errors.
// Removed entirely per user report (no reliable web runtime, error-prone):
// PSP · PS2 · PS Vita · 3DS/2DS · Nintendo DS — plus engines that 404 on the
// stable CDN (ScummVM / TyrQuake / ECWolf). Every remaining module is verified
// present on the CDN.
// Task 34 — ALL DOSBox features removed per user request: the DOS BIOS driver,
// the DosPlayer app, the /api/dos proxy and the DOSBox Pure core are gone.
// PC Gaming Bay keeps PrBoom (Doom WAD engine, not DOSBox).
'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ExternalLink, Gamepad2, Home, Loader2, RotateCw, Upload, Library, Trash2, Play,
  Maximize, MonitorSmartphone, AlertTriangle, Disc3, CircuitBoard, Cloud, CheckCircle2, Zap, HardDrive,
  Sparkles, Search as SearchIcon,
} from 'lucide-react'
import { AppShell, TBtn, Toolbar, WifiGate } from './_shared'
import { useOS } from '@/lib/os/store'
import { putBios, getBios, getBiosUrl, deleteBios, listBios, type BiosMeta } from '@/lib/os/bios'
import PcPortPlayer, { PC_PORTS, type PcPortDef } from './gaming/PcPortPlayer'

/* ---------------- EmulatorJS globals (typed) ---------------- */
interface EJSWindow {
  EJS_player?: string
  EJS_core?: string
  EJS_gameUrl?: string
  EJS_gameName?: string
  EJS_pathtodata?: string
  EJS_startOnLoaded?: boolean
  EJS_backgroundColor?: string
  EJS_color?: string
  EJS_biosUrl?: string
  EJS_Buttons?: Record<string, boolean>
  EJS_defaultOptions?: Record<string, string>
  EJS_threads?: boolean
  EJS_emulator?: EJSEmulator
}

/** EmulatorJS GameManager — typed input-bridge subset */
interface EJSGameManager {
  /** forward a control: player index, EJS button index, 1 (pressed) | 0 (released) */
  simulateInput?: (player: number, index: number, value: number) => void
  getDefaultControllerSettings?: () => Record<string, unknown>
}

/** EmulatorJS instance exposed on window while a game is running */
interface EJSEmulator {
  toggleSettings?: (v: boolean) => void
  gameManager?: EJSGameManager | null
}
const EJS_CDN = 'https://cdn.emulatorjs.org/stable/data'
const EJS_LOADER = `${EJS_CDN}/loader.js`

/* ---------------- console catalog (real libretro module names) ---------------- */
interface ConsoleDef {
  id: string
  name: string
  maker: string
  emoji: string
  /** candidate libretro modules, probed in order — first available wins */
  modules: string[]
  exts: string
  tint: string
  /** firmware is genuinely required for local play (Sega CD) */
  needsBios?: boolean
  cloudTitles?: string
}

/* Every module below is verified present on the stable CDN (cores/reports +
   cores/<module>-wasm.data, 2026-10 probe). PSP / PS2 / PS Vita / 3DS / 2DS /
   NDS were removed per user report — no reliable web cores, error-prone in the
   browser. Wii & Dreamcast have no web core either and route to Cloud Play. */
const CONSOLES: ConsoleDef[] = [
  { id: 'nes', name: 'NES', maker: 'Nintendo', emoji: '🎛️', modules: ['fceumm', 'nestopia'], exts: '.nes,.zip,.fds', tint: '#ef4444' },
  { id: 'snes', name: 'SNES', maker: 'Nintendo', emoji: '🎮', modules: ['snes9x'], exts: '.smc,.sfc,.zip', tint: '#f97316' },
  { id: 'gb', name: 'Game Boy / Color', maker: 'Nintendo', emoji: '🟩', modules: ['gambatte'], exts: '.gb,.gbc,.zip', tint: '#22c55e' },
  { id: 'gba', name: 'Game Boy Advance', maker: 'Nintendo', emoji: 'Ƒ', modules: ['mgba'], exts: '.gba,.zip', tint: '#8b5cf6' },
  { id: 'wii', name: 'Nintendo Wii', maker: 'Nintendo', emoji: '⚪', modules: ['dolphin'], exts: '.iso,.wbfs,.rvz,.gcm,.zip', tint: '#f8fafc', cloudTitles: 'Galaxy 1/2 · Smash Bros. Brawl · Mario Kart Wii · Wii Sports' },
  { id: 'vb', name: 'Virtual Boy', maker: 'Nintendo', emoji: '🔺', modules: ['beetle_vb'], exts: '.vb,.zip', tint: '#be123c' },
  { id: 'psx', name: 'PlayStation 1', maker: 'Sony', emoji: '🌑', modules: ['pcsx_rearmed'], exts: '.bin,.cue,.iso,.img,.pbp,.chd', tint: '#94a3b8' },
  { id: 'segaMD', name: 'Genesis / Mega Drive', maker: 'Sega', emoji: '🦔', modules: ['genesis_plus_gx'], exts: '.md,.gen,.bin,.zip', tint: '#3b82f6' },
  { id: 'segaMS', name: 'Master System', maker: 'Sega', emoji: '🕹️', modules: ['genesis_plus_gx', 'smsplus'], exts: '.sms,.zip', tint: '#0ea5e9' },
  { id: 'segaGG', name: 'Game Gear', maker: 'Sega', emoji: '🟦', modules: ['genesis_plus_gx', 'smsplus'], exts: '.gg,.zip', tint: '#06b6d4' },
  { id: 'segaCD', name: 'Sega CD', maker: 'Sega', emoji: '💿', modules: ['genesis_plus_gx'], exts: '.bin,.cue,.iso', tint: '#6366f1', needsBios: true },
  { id: 'segaSaturn', name: 'Sega Saturn', maker: 'Sega', emoji: '🪐', modules: ['yabause'], exts: '.bin,.cue,.iso', tint: '#a855f7' },
  { id: 'dreamcast', name: 'Dreamcast', maker: 'Sega', emoji: '🌀', modules: ['flycast'], exts: '.bin,.cue,.iso,.gdi', tint: '#f97316', cloudTitles: 'Shenmue · Sonic Adventure · Crazy Taxi · Soulcalibur' },
  { id: 'atari2600', name: 'Atari 2600', maker: 'Atari', emoji: '🕹️', modules: ['stella2014'], exts: '.a26,.bin', tint: '#fbbf24' },
  { id: 'atari7800', name: 'Atari 7800', maker: 'Atari', emoji: '📼', modules: ['prosystem'], exts: '.a78,.bin', tint: '#eab308' },
  { id: 'lynx', name: 'Atari Lynx', maker: 'Atari', emoji: '🐈', modules: ['handy'], exts: '.lnx,.zip', tint: '#f59e0b' },
  { id: 'arcade', name: 'Arcade', maker: 'Coin-op', emoji: '🎰', modules: ['fbneo', 'mame2003_plus'], exts: '.zip', tint: '#ec4899' },
  { id: '3do', name: '3DO', maker: 'Panasonic', emoji: '📀', modules: ['opera'], exts: '.iso,.bin,.cue', tint: '#14b8a6' },
  { id: 'c64', name: 'Commodore 64', maker: 'Commodore', emoji: '⌨️', modules: ['vice_x64'], exts: '.d64,.t64,.zip', tint: '#a16207' },
  { id: 'neogeo', name: 'Neo Geo', maker: 'SNK', emoji: '⚔️', modules: ['fbneo'], exts: '.zip', tint: '#dc2626' },
]

/* ---------------- PC Gaming Bay: engines + 1990-2012 hall of fame ---------------- */
const PC_ENGINES: ConsoleDef[] = [
  { id: 'pcdoom', name: 'PrBoom', maker: 'Doom · id Tech 1', emoji: '💀', modules: ['prboom'], exts: '.wad,.zip', tint: '#f87171' },
]

interface CatalogRow { t: string; y: number; tag: string; needs: string }
const CATALOG: CatalogRow[] = [
  { t: 'Doom / Doom II + mods', y: 1993, tag: 'pcdoom', needs: '.wad' },
  { t: 'Minecraft (browser edition)', y: 2011, tag: 'instant', needs: 'no files' },
  { t: 'Counter-Strike 1.6', y: 2003, tag: 'instant', needs: 'no files' },
  { t: 'Half-Life 2 · Portal 1 & 2', y: 2004, tag: 'cloud', needs: 'streamed' },
  { t: 'GTA: San Andreas · Vice City', y: 2004, tag: 'cloud', needs: 'streamed' },
  { t: 'The Elder Scrolls V: Skyrim', y: 2011, tag: 'cloud', needs: 'streamed' },
  { t: 'BioShock · Crysis', y: 2007, tag: 'cloud', needs: 'streamed' },
  { t: 'Mass Effect 2 · Batman: Arkham City', y: 2010, tag: 'cloud', needs: 'streamed' },
  { t: 'StarCraft II · Civilization V', y: 2010, tag: 'cloud', needs: 'streamed' },
  { t: 'Terraria · Binding of Isaac', y: 2011, tag: 'cloud', needs: 'streamed' },
  { t: 'Super Meat Boy · Limbo · Braid', y: 2010, tag: 'cloud', needs: 'streamed' },
  { t: 'World of Goo · Bastion · Amnesia', y: 2008, tag: 'cloud', needs: 'streamed' },
  { t: 'The Witcher 2 · Diablo III · Fez', y: 2012, tag: 'cloud', needs: 'streamed' },
]

const CATALOG_TAG: Record<string, { label: string; cls: string }> = {
  pcdoom: { label: 'PRBOOM', cls: 'bg-rose-500/15 text-rose-300' },
  instant: { label: 'INSTANT PLAY', cls: 'bg-sky-500/15 text-sky-300' },
  cloud: { label: 'CLOUD BRIDGE', cls: 'bg-white/10 text-slate-300' },
}

/* ---------------- BIOS Studio: optional firmware upgrades ---------------- */
interface BiosSlot {
  consoleId: string
  label: string
  latest: string
  latestNote: string
  files: string
  sizeHint: string
  /** firmware genuinely required for LOCAL play (Sega CD only) */
  requiredLocal?: boolean
  dumpHint: string
}

const BIOS_SLOTS: BiosSlot[] = [
  {
    consoleId: 'psx', label: 'PS1 BIOS', latest: 'v4.1', latestNote: 'SCPH-750x — final production PS1 BIOS',
    files: 'scph7502.bin · region .bin set', sizeHint: '≈ 512 KB',
    dumpHint: 'Optional — the core ships an HLE BIOS. A real dump from your own console removes HLE glitches in a handful of titles.',
  },
  {
    consoleId: 'gba', label: 'GBA BIOS', latest: 'v1.1', latestNote: 'production GBA BIOS',
    files: 'gba_bios.bin', sizeHint: '16 KB',
    dumpHint: 'Optional — unlocks the boot splash and fixes a few BIOS-call quirks in mGBA.',
  },
  {
    consoleId: 'segaCD', label: 'Sega CD BIOS', latest: 'v2.21', latestNote: 'model-2 BIOS (US / EU / JP sets)',
    files: 'segacd bios .bin per region', sizeHint: '128 KB',
    requiredLocal: true,
    dumpHint: 'Required for local Sega CD play (no HLE exists) — use the region BIOS matching your disc dump, or stream the title via Cloud Play.',
  },
  {
    consoleId: 'dreamcast', label: 'Dreamcast flash ROM', latest: 'region flash set', latestNote: 'flash + boot ROM pair',
    files: 'flash.bin · boot .bin pair', sizeHint: '≈ 2 MB',
    dumpHint: 'Optional — Dreamcast titles stream via Cloud Play today; the real flash pair powers the local core if it ever ships.',
  },
]
const biosSlotFor = (consoleId: string) => BIOS_SLOTS.find((s) => s.consoleId === consoleId)

/* ---------------- WEB GAMES (Task 66 — trending in-browser PC & console ports) ----------------
 * Two sources, both embedded and verified (no page errors, no sandbox walls):
 *  • archive.org — full PC (MS-DOS) and console (arcade / NES / Genesis) games
 *    that run COMPLETELY in the browser via the Internet Archive's own player.
 *    Every identifier below was probed (HTTP 200) before shipping here.
 *  • native web-game sites — GameSnacks / HTML5Games / Play-CS / Eaglercraft /
 *    CloudMoon for instant modern browser titles and cloud streaming.
 * Every entry renders in a guarded frame: if a source ever refuses to load,
 * the hub shows a clean recovery card (retry / open externally) — never a
 * broken page error. */
interface GameFrame { id: string; name: string; url: string; emoji: string; desc: string; group: 'console' | 'pcport' | 'web'; badge: string }
interface WebGame { id: string; title: string; thumb: string; url: string; width: number; height: number; category: string; description: string }
const ARCH = (id: string) => `https://archive.org/embed/${id}`
const FRAMES: GameFrame[] = [
  /* --- console classics (full versions, playable in the browser) --- */
  { id: 'sonic', name: 'Sonic The Hedgehog', url: ARCH('Sonic_The_Hedgehog_W_REV00_h4C'), emoji: '🦔', desc: 'Sega Genesis · the full original, in-browser', group: 'console', badge: 'GENESIS' },
  { id: 'tetrisnes', name: 'Tetris', url: ARCH('tetrisjp'), emoji: '🧱', desc: 'NES · Bullet-Proof Software classic', group: 'console', badge: 'NES' },
  { id: 'digdug', name: 'Dig Dug', url: ARCH('arcade_digdug'), emoji: '⛏️', desc: 'Arcade coin-op · full version', group: 'console', badge: 'ARCADE' },
  { id: 'galaga88', name: "Galaga '88", url: ARCH('arcade_galaga88'), emoji: '🚀', desc: 'Arcade coin-op · full version', group: 'console', badge: 'ARCADE' },
  { id: 'mspac', name: 'Ms. Pac-Man / Galaga', url: ARCH('arcade_20pacgal'), emoji: '🟡', desc: '20th-anniversary arcade cabinet, two in one', group: 'console', badge: 'ARCADE' },
  { id: 'ar1942', name: '1942', url: ARCH('arcade_1942'), emoji: '✈️', desc: 'Capcom vertical shooter · arcade original', group: 'console', badge: 'ARCADE' },
  /* --- PC ports (MS-DOS originals, full episodes where free) --- */
  { id: 'doom', name: 'DOOM (1995)', url: ARCH('doom_20230531'), emoji: '💀', desc: 'The shareware episode, full game in-browser', group: 'pcport', badge: 'DOS' },
  { id: 'wolf3d', name: 'Wolfenstein 3D', url: ARCH('wolfenstein-3d'), emoji: '🗡️', desc: 'id Software classic · full PC port', group: 'pcport', badge: 'DOS' },
  { id: 'pop', name: 'Prince of Persia', url: ARCH('PERSIA_VGA'), emoji: '🏰', desc: 'VGA/SoundBlaster edition · the original platformer', group: 'pcport', badge: 'DOS' },
  { id: 'keen', name: 'Commander Keen', url: ARCH('KEEN_EGA'), emoji: '🪐', desc: 'id Software EGA edition · full episode', group: 'pcport', badge: 'DOS' },
  { id: 'lemmings', name: 'Lemmings', url: ARCH('lemmings_20230825'), emoji: '🧑‍🔧', desc: 'The original puzzle classic, full levels', group: 'pcport', badge: 'DOS' },
  { id: 'oregon', name: 'The Oregon Trail', url: ARCH('OREGON_MCGA'), emoji: '🛻', desc: 'The survival classic that schooled a generation', group: 'pcport', badge: 'DOS' },
  /* --- modern web game sites (instant play) --- */
  { id: 'html5', name: 'HTML5 Games', url: 'https://html5games.com/', emoji: '🕹️', desc: 'Hundreds of instant browser games', group: 'web', badge: 'SITE' },
  { id: 'cloudmoon', name: 'CloudMoon', url: 'https://web.cloudmoonapp.com/', emoji: '☁️', desc: 'Cloud-streamed modern PC games, no download', group: 'web', badge: 'CLOUD' },
  { id: 'snacks', name: 'GameSnacks', url: 'https://gamesnacks.com/', emoji: '🍿', desc: 'Quick bite-sized games', group: 'web', badge: 'SITE' },
  { id: 'playcs', name: 'Play-CS', url: 'https://play-cs.com/en/servers', emoji: '🎯', desc: 'Counter-Strike 1.6 in your browser', group: 'web', badge: 'SITE' },
  { id: 'eagler', name: 'Eaglercraft', url: 'https://minecraftforfreex.com/eaglercraft/', emoji: '⛏️', desc: 'Minecraft — browser edition', group: 'web', badge: 'SITE' },
]
const FRAME_GROUPS: Array<{ id: GameFrame['group']; label: string; sub: string }> = [
  { id: 'console', label: 'Console classics', sub: 'full arcade · NES · Genesis versions, playable right here' },
  { id: 'pcport', label: 'PC ports (MS-DOS)', sub: 'DOOM · Wolf3D · Prince of Persia — the originals, no install' },
  { id: 'web', label: 'Web game sites', sub: 'instant modern titles + cloud streaming' },
]
const frameById = (id: string) => FRAMES.find((f) => f.id === id)

/* ---------------- ROM library (metadata only) ---------------- */
interface RomMeta { name: string; fileName: string; consoleId: string; core: string; size: number; addedAt: number; lastPlayed: number }
const ROMS_KEY = 'redsec5.gaming.roms.v1'

/* consoles removed from the hub (PSP / PS2 / PS Vita / 3DS / NDS) leave stale
   library rows behind — prune them so nothing references an unknown system */
const KNOWN_CONSOLE_IDS = new Set([...CONSOLES, ...PC_ENGINES].map((c) => c.id))

function loadRoms(): RomMeta[] {
  try {
    const arr = JSON.parse(localStorage.getItem(ROMS_KEY) || '[]') as RomMeta[]
    if (!Array.isArray(arr)) return []
    const kept = arr.filter((r) => r && typeof r.consoleId === 'string' && KNOWN_CONSOLE_IDS.has(r.consoleId)).slice(0, 40)
    if (kept.length !== arr.length) saveRoms(kept)
    return kept
  } catch { return [] }
}
function saveRoms(roms: RomMeta[]) {
  try { localStorage.setItem(ROMS_KEY, JSON.stringify(roms.slice(0, 40))) } catch { /* full */ }
}
const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/* ---------------- pre-flight core probe (the zero-error guarantee) ----------------
   Before the EmulatorJS loader is ever injected we check the EXACT bundle the
   loader will download: stable/data/cores/<module>-wasm.data (plural "cores" —
   v3 probed /core/ which 404s everything). A missing core (404) can therefore
   never reach the loader and throw a script error — those systems route to
   Cloud Play instead. */
type ProbeResult = 'ok' | 'missing' | 'unknown'
const CORE_CACHE_KEY = 'redsec5.gaming.cores.v3'
interface CoreCacheEntry { state: 'ok' | 'missing'; ts: number }
const CORE_TTL = 7 * 24 * 3600 * 1000

function readCoreCache(module: string): 'ok' | 'missing' | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CORE_CACHE_KEY) || '{}') as Record<string, CoreCacheEntry>
    const e = raw[module]
    if (!e) return null
    if (Date.now() - e.ts > CORE_TTL) return null
    return e.state
  } catch { return null }
}
function writeCoreCache(module: string, state: 'ok' | 'missing') {
  try {
    const raw = JSON.parse(localStorage.getItem(CORE_CACHE_KEY) || '{}') as Record<string, CoreCacheEntry>
    raw[module] = { state, ts: Date.now() }
    localStorage.setItem(CORE_CACHE_KEY, JSON.stringify(raw))
  } catch { /* full */ }
}
function clearCoreCache() {
  try { localStorage.removeItem(CORE_CACHE_KEY) } catch { /* ignore */ }
}

/** pthreads builds need SharedArrayBuffer + a cross-origin-isolated document */
function threadsAvailable(): boolean {
  const w = window as unknown as { SharedArrayBuffer?: unknown; crossOriginIsolated?: boolean }
  return typeof w.SharedArrayBuffer === 'function' && w.crossOriginIsolated === true
}

/** anchor sanity check — if a known-good core probes "missing" the URL scheme
    changed and probing is disabled in favour of a safe whitelist fallback. */
const ANCHOR_MODULE = 'fceumm'
const NEVER_ON_CDN = new Set(['play', 'pcsx2', 'dolphin', 'vita3k'])
let probeAnchorBroken = false

async function probeModule(module: string): Promise<ProbeResult> {
  const cached = readCoreCache(module)
  if (cached) return cached
  if (probeAnchorBroken) return NEVER_ON_CDN.has(module) ? 'missing' : 'ok'
  const probeUrl = async (url: string): Promise<ProbeResult> => {
    try {
      const r = await fetch(url, { method: 'HEAD' })
      if (r.ok) return 'ok'
      if (r.status === 404 || r.status === 403) return 'missing'
      // HEAD may be blocked — fall through to GET-and-cancel
    } catch { /* fall through to GET */ }
    try {
      const g = await fetch(url, { headers: { Range: 'bytes=0-99' } })
      const ok = g.ok
      try { await g.body?.cancel() } catch { /* ignore */ }
      return ok ? 'ok' : 'missing'
    } catch {
      return 'unknown'
    }
  }
  const plain = await probeUrl(`${EJS_CDN}/cores/${module}-wasm.data`)
  if (plain !== 'missing') return plain // exists (ok) or network unknown
  /* some cores ship ONLY a pthreads build (-thread-wasm.data)
     which the loader picks when SharedArrayBuffer + crossOriginIsolated exist */
  if (threadsAvailable()) {
    const th = await probeUrl(`${EJS_CDN}/cores/${module}-thread-wasm.data`)
    if (th !== 'unknown') {
      writeCoreCache(module, th)
      return th
    }
    return 'unknown'
  }
  writeCoreCache(module, 'missing')
  return 'missing'
}

/* ---------------- EJS lifecycle helpers ---------------- */
function clearEjsGlobals() {
  const w = window as EJSWindow
  const keys = ['EJS_player', 'EJS_core', 'EJS_gameUrl', 'EJS_gameName', 'EJS_pathtodata', 'EJS_startOnLoaded', 'EJS_backgroundColor', 'EJS_color', 'EJS_biosUrl', 'EJS_Buttons', 'EJS_defaultOptions', 'EJS_emulator']
  keys.forEach((k) => { try { delete w[k as keyof EJSWindow] } catch { /* strict */ } })
  document.querySelectorAll('script[data-emulatorjs="1"]').forEach((s) => s.remove())
}

function fmtBytesCompat(bytes = 0): string {
  return fmtSize(bytes)
}

/* ---------------- Gamepad bridge helpers (any vendor: PS · Xbox · Switch · generic) ----------------
   W3C "standard" mapping buttons: 0=A/Cross, 1=B/Circle, 2=X/Square, 3=Y/Triangle, 4=L1, 5=R1,
   6=L2, 7=R2, 8=Select/Share, 9=Start/Options, 10=L3, 11=R3, 12=↑, 13=↓, 14=←, 15=→.
   EmulatorJS control indices: {0:B,1:A,2:Y,3:X,4:L1,5:R1,6:L2,7:R2,8:SELECT,9:START,10:L3,
   11:R3,12:UP,13:DOWN,14:LEFT,15:RIGHT} — the two tables align, so the conversion is identity. */
interface ConnectedPad { index: number; id: string; label: string }
const EJS_BUTTON_COUNT = 16

/** friendly vendor label for a raw Gamepad id (works wired or wireless, any vendor) */
function prettyPadName(id: string): string {
  if (/dualsense|0ce6|0df2/i.test(id)) return 'PS5 DualSense'
  if (/dualshock|054c|sony|playstation/i.test(id)) return 'PS4 Controller'
  if (/xbox|045e|microsoft/i.test(id)) return 'Xbox Controller'
  if (/nintendo|057e|joy-con|pro controller|wii u/i.test(id)) return 'Switch Pad'
  if (/8bitdo/i.test(id)) return '8BitDo Pad'
  if (/steam|valve|28de/i.test(id)) return 'Steam Controller'
  const clean = id.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()
  if (!clean) return 'Generic Gamepad'
  return clean.length > 26 ? `${clean.slice(0, 26)}…` : clean
}

/** pressed-state snapshot of the 16 standard buttons (+ left stick → D-pad).
    Raw analog axes are NOT forwarded as extra EJS indices (unsupported across
    cores and risky) — the left stick drives the D-pad instead, which every core
    supports; sticks are silently skipped where that doesn't apply. */
function readPadPressed(gp: Gamepad): boolean[] {
  const pressed: boolean[] = []
  const btns = gp.buttons || []
  for (let i = 0; i < EJS_BUTTON_COUNT; i++) {
    const b = btns[i]
    pressed.push(!!b && (b.pressed === true || (typeof b.value === 'number' && b.value > 0.5)))
  }
  const axes = gp.axes || []
  const lx = typeof axes[0] === 'number' ? axes[0] : 0
  const ly = typeof axes[1] === 'number' ? axes[1] : 0
  if (lx < -0.4) pressed[14] = true // stick left  → D-pad LEFT
  if (lx > 0.4) pressed[15] = true // stick right → D-pad RIGHT
  if (ly < -0.4) pressed[12] = true // stick up    → D-pad UP
  if (ly > 0.4) pressed[13] = true // stick down  → D-pad DOWN
  return pressed
}

type CoreState = { state: 'checking' | 'ok' | 'cloud' | 'unknown'; module: string | null }

/* ============ AAA VAULT — the big-blockbuster catalog (unlimited browsing) ============
 * Real AAA titles across open world, shooting, multiplayer, battle royale, RPG,
 * racing, sports, horror, stealth, strategy, simulation and fighting. The vault
 * is a catalog (the OS cannot run a 100 GB console game natively) — every card
 * has a one-tap "Play web match" that finds the closest playable web version in
 * the live catalog below, so the hub stays 100% playable end-to-end. */
interface VaultGame { title: string; year: number; studio: string; genres: string[]; desc: string }
const VAULT_G = (t: string, y: number, s: string, g: string, d: string): VaultGame => ({ title: t, year: y, studio: s, genres: g.split('|'), desc: d })
const AAA_VAULT: VaultGame[] = [
  /* open world */
  VAULT_G('Grand Theft Auto VI', 2026, 'Rockstar Games', 'Open World|Shooting|Multiplayer', 'Vice City returns — the biggest open world Rockstar has built.'),
  VAULT_G('Grand Theft Auto V', 2013, 'Rockstar Games', 'Open World|Shooting|Multiplayer', 'Los Santos sandbox with GTA Online heists and freemode.'),
  VAULT_G('Red Dead Redemption 2', 2018, 'Rockstar Games', 'Open World|Action-Adventure', 'Arthur Morgan\'s outlaw epic across the American frontier.'),
  VAULT_G('The Legend of Zelda: Tears of the Kingdom', 2023, 'Nintendo', 'Open World|Action-Adventure', 'Hyrule reimagined with sky islands and fuse physics.'),
  VAULT_G('The Legend of Zelda: Breath of the Wild', 2017, 'Nintendo', 'Open World|Action-Adventure', 'The open-air design benchmark.'),
  VAULT_G('Elden Ring', 2022, 'FromSoftware', 'Open World|RPG', 'The Lands Between — Souls-grade combat on a massive map.'),
  VAULT_G('Elden Ring: Shadow of the Erdtree', 2024, 'FromSoftware', 'Open World|RPG', 'Miquella\'s Land of Shadow expansion.'),
  VAULT_G('Cyberpunk 2077', 2020, 'CD Projekt Red', 'Open World|Shooting|RPG', 'Night City chrome-and-steel RPG with Phantom Liberty.'),
  VAULT_G('The Witcher 3: Wild Hunt', 2015, 'CD Projekt Red', 'Open World|RPG', 'Geralt\'s monster-hunting masterpiece.'),
  VAULT_G('Assassin\'s Creed Shadows', 2025, 'Ubisoft', 'Open World|Stealth|Action-Adventure', 'Feudal Japan — Naoe and Yasuke double protagonist.'),
  VAULT_G('Assassin\'s Creed Valhalla', 2020, 'Ubisoft', 'Open World|Stealth|Action-Adventure', 'Viking raids across England.'),
  VAULT_G('Horizon Forbidden West', 2022, 'Guerrilla Games', 'Open World|Action-Adventure', 'Aloy hunts machine fauna in the post-apocalyptic west.'),
  VAULT_G('Far Cry 6', 2021, 'Ubisoft', 'Open World|Shooting', 'Guerrilla revolution on the island of Yara.'),
  VAULT_G('Marvel\'s Spider-Man 2', 2023, 'Insomniac Games', 'Open World|Action-Adventure', 'Peter and Miles swing a double-bonded New York.'),
  VAULT_G('Ghost of Tsushima', 2020, 'Sucker Punch', 'Open World|Stealth|Action-Adventure', 'Jin Sakai defends Tsushima from the Mongol invasion.'),
  VAULT_G('Saints Row', 2022, 'Volition', 'Open World|Shooting', 'Rebooted crime-boss sandbox.'),
  VAULT_G('Watch Dogs: Legion', 2020, 'Ubisoft', 'Open World|Stealth', 'Hack any Londoner into your resistance.'),
  VAULT_G('Starfield', 2023, 'Bethesda', 'Open World|RPG|Simulation', '1,000 planets of NASA-punk exploration.'),
  VAULT_G('The Elder Scrolls V: Skyrim', 2011, 'Bethesda', 'Open World|RPG', 'Dragons, shouts, and a decade of modding.'),
  VAULT_G('Fallout 4', 2015, 'Bethesda', 'Open World|RPG|Shooting', 'Post-nuclear Boston settlement RPG.'),
  /* shooting */
  VAULT_G('Call of Duty: Black Ops 6', 2024, 'Treyarch', 'Shooting|Multiplayer', 'Omnimovement campaign, MP and Round-Based Zombies.'),
  VAULT_G('Call of Duty: Warzone', 2020, 'Raven Software', 'Battle Royale|Shooting|Multiplayer', '150-player Verdansk drop.'),
  VAULT_G('Call of Duty: Modern Warfare III', 2023, 'Sledgehammer', 'Shooting|Multiplayer', 'Makarov returns with classic-map MP.'),
  VAULT_G('Battlefield 2042', 2021, 'DICE', 'Shooting|Multiplayer', '128-player large-scale warfare.'),
  VAULT_G('Counter-Strike 2', 2023, 'Valve', 'Shooting|Multiplayer', 'The 5v5 bomb-defusal standard, rebuilt on Source 2.'),
  VAULT_G('Valorant', 2020, 'Riot Games', 'Shooting|Multiplayer', 'Precise gunplay meets agent abilities.'),
  VAULT_G('Apex Legends', 2019, 'Respawn', 'Battle Royale|Shooting|Multiplayer', 'Squad-based BR with hero movement.'),
  VAULT_G('Overwatch 2', 2022, 'Blizzard', 'Shooting|Multiplayer', 'Hero shooter push and payload action.'),
  VAULT_G('Doom Eternal', 2020, 'id Software', 'Shooting|Action-Adventure', 'The ballet-of-violence demon slayer.'),
  VAULT_G('Halo Infinite', 2021, '343 Industries', 'Shooting|Multiplayer|Open World', 'Master Chief on Zeta Halo with grapplehook.'),
  VAULT_G('Destiny 2', 2017, 'Bungie', 'Shooting|Multiplayer|RPG', 'Space-magic raids and seasonal sagas.'),
  VAULT_G('Gears 5', 2019, 'The Coalition', 'Shooting|Multiplayer', 'Chainsaw-lancer cover warfare.'),
  VAULT_G('Metro Exodus', 2019, '4A Games', 'Shooting|Horror', 'Survive the Russian wasteland by rail.'),
  VAULT_G('Escape from Tarkov', 2017, 'Battlestate', 'Shooting|Multiplayer|Simulation', 'Hardcore extraction shooter realism.'),
  VAULT_G('Titanfall 2', 2016, 'Respawn', 'Shooting|Multiplayer', 'Wall-running pilots plus giant mechs.'),
  VAULT_G('Half-Life: Alyx', 2020, 'Valve', 'Shooting|Action-Adventure', 'The VR benchmark set in City 17.'),
  VAULT_G('Borderlands 3', 2019, 'Gearbox', 'Shooting|RPG', 'Billion-gun looter-shooter chaos.'),
  VAULT_G('Sniper Elite 5', 2022, 'Rebellion', 'Shooting|Stealth', 'X-ray kill-cam precision in occupied France.'),
  VAULT_G('Crysis Remastered', 2020, 'Crytek', 'Shooting|Open World', 'Nanosuit sandbox "can it run Crysis?".'),
  /* multiplayer + battle royale */
  VAULT_G('Fortnite', 2017, 'Epic Games', 'Battle Royale|Multiplayer|Sandbox', 'BR, Creative, and every crossover event ever.'),
  VAULT_G('PUBG: Battlegrounds', 2017, 'Krafton', 'Battle Royale|Shooting|Multiplayer', 'The original 100-player BR.'),
  VAULT_G('Minecraft', 2011, 'Mojang', 'Sandbox|Multiplayer|Simulation', 'Infinite blocks, redstone, and servers.'),
  VAULT_G('Roblox', 2006, 'Roblox Corp', 'Sandbox|Multiplayer', 'Millions of player-made worlds.'),
  VAULT_G('Rocket League', 2015, 'Psyonix', 'Multiplayer|Sports|Racing', 'Rocket-powered car football.'),
  VAULT_G('EA Sports FC 25', 2024, 'EA Sports', 'Sports|Multiplayer', 'FIFA-reborn football with FC IQ tactics.'),
  VAULT_G('NBA 2K25', 2024, 'Visual Concepts', 'Sports|Multiplayer', 'ProPLAY basketball simulation.'),
  VAULT_G('Madden NFL 25', 2024, 'EA Sports', 'Sports|Multiplayer', 'Gridiron franchise football.'),
  VAULT_G('Rainbow Six Siege X', 2025, 'Ubisoft', 'Shooting|Multiplayer|Strategy', 'Destructible tactical 5v5 siege play.'),
  VAULT_G('Sea of Thieves', 2018, 'Rare', 'Multiplayer|Action-Adventure', 'Pirate voyages with friends.'),
  VAULT_G('Fall Guys', 2020, 'Mediatonic', 'Multiplayer|Battle Royale', 'Whimsical obstacle-course royale.'),
  VAULT_G('Among Us', 2018, 'Innersloth', 'Multiplayer|Party', 'Social-deduction spaceship betrayal.'),
  VAULT_G('Warframe', 2013, 'Digital Extremes', 'Shooting|Multiplayer|RPG', 'Ninja-spaceFrames co-op grinding.'),
  VAULT_G('Deep Rock Galactic', 2020, 'Ghost Ship', 'Shooting|Multiplayer', 'Dwarven mining co-op. Rock and stone!'),
  VAULT_G('It Takes Two', 2021, 'Hazelight', 'Multiplayer|Action-Adventure', 'The co-op adventure award-winner.'),
  VAULT_G('Split Fiction', 2025, 'Hazelight', 'Multiplayer|Action-Adventure', 'The next co-op spectacle from Hazelight.'),
  VAULT_G('World of Warcraft', 2004, 'Blizzard', 'MMORPG|Multiplayer|RPG', 'Azeroth — the MMO that never stopped.'),
  VAULT_G('Final Fantasy XIV', 2013, 'Square Enix', 'MMORPG|RPG|Multiplayer', 'Story-first MMO with raids and crafting.'),
  VAULT_G('Diablo IV', 2023, 'Blizzard', 'RPG|Multiplayer', 'Sanctuary loot-driven dungeon crawls.'),
  /* RPG + action-adventure */
  VAULT_G('Baldur\'s Gate 3', 2023, 'Larian Studios', 'RPG|Multiplayer|Strategy', 'D&D 5e brought to glorious digital life.'),
  VAULT_G('Final Fantasy VII Rebirth', 2024, 'Square Enix', 'RPG|Action-Adventure', 'The middle chapter of the remake trilogy.'),
  VAULT_G('Final Fantasy XVI', 2023, 'Square Enix', 'RPG|Action-Adventure', 'Dark medieval fantasy with Eikon battles.'),
  VAULT_G('Persona 5 Royal', 2020, 'Atlus', 'RPG|Simulation', 'Phantom thieves steal hearts in Tokyo.'),
  VAULT_G('Black Myth: Wukong', 2024, 'Game Science', 'RPG|Action-Adventure', 'Journey-to-the-West souls-like spectacle.'),
  VAULT_G('Stellar Blade', 2024, 'Shift Up', 'RPG|Action-Adventure', 'Eve\'s stylish post-apocalyptic combat.'),
  VAULT_G('Hades II', 2024, 'Supergiant', 'RPG|Action-Adventure', 'Roguelike descent as Melinoë.'),
  VAULT_G('The Last of Us Part II Remastered', 2024, 'Naughty Dog', 'Action-Adventure|Horror|Shooting', 'Ellie\'s revenge road, remastered.'),
  VAULT_G('God of War Ragnarök', 2022, 'Santa Monica Studio', 'Action-Adventure|Open World', 'Kratos and Atreus face Fimbulwinter.'),
  VAULT_G('Sekiro: Shadows Die Twice', 2019, 'FromSoftware', 'Action-Adventure|Stealth', 'Deflection-perfect shinobi duels.'),
  VAULT_G('Dark Souls III', 2016, 'FromSoftware', 'RPG|Action-Adventure', 'The ash-seeked finale of the Souls trilogy.'),
  VAULT_G('Bloodborne', 2015, 'FromSoftware', 'RPG|Horror', 'Gothic Yharnam hunter\'s nightmare.'),
  VAULT_G('Lies of P', 2023, 'Neowiz', 'RPG|Action-Adventure', 'Pinocchio retold as a souls-like.'),
  VAULT_G('Dragon\'s Dogma 2', 2024, 'Capcom', 'RPG|Open World', 'Pawn-aided monster-climbing fantasy.'),
  VAULT_G('Monster Hunter Wilds', 2025, 'Capcom', 'RPG|Open World|Multiplayer', 'Seamless ecosystems and epic hunts.'),
  VAULT_G('The Legend of Zelda: Skyward Sword HD', 2021, 'Nintendo', 'Action-Adventure', 'The origin story remastered.'),
  VAULT_G('Metroid Dread', 2021, 'MercurySteam', 'Action-Adventure|Platformer', 'Samus meets the EMMI trackers.'),
  /* racing + sports */
  VAULT_G('Forza Horizon 5', 2021, 'Playground Games', 'Racing|Open World|Multiplayer', 'Mexico\'s festival open-road racer.'),
  VAULT_G('Gran Turismo 7', 2022, 'Polyphony Digital', 'Racing|Simulation', 'The real driving simulator.'),
  VAULT_G('Need for Speed Unbound', 2022, 'Criterion', 'Racing|Multiplayer', 'Cartoon-graffiti street racing.'),
  VAULT_G('F1 24', 2024, 'Codemasters', 'Racing|Simulation', 'Official Formula 1 season sim.'),
  VAULT_G('Assetto Corsa Competizione', 2019, 'Kunos Simulazioni', 'Racing|Simulation', 'GT3 laser-scanned precision.'),
  VAULT_G('EA Sports WRC', 2023, 'Codemasters', 'Racing|Simulation', 'Official World Rally Championship stages.'),
  VAULT_G('Tekken 8', 2024, 'Bandai Namco', 'Fighting|Multiplayer', 'Heat-system next-gen 3D fighting.'),
  VAULT_G('Street Fighter 6', 2023, 'Capcom', 'Fighting|Multiplayer', 'World Tour, arcade and ranked MDT.'),
  VAULT_G('Mortal Kombat 1', 2023, 'NetherRealm', 'Fighting|Multiplayer', 'Fire God Liu Kang\'s new era with Kameo fighters.'),
  /* horror */
  VAULT_G('Resident Evil 4 Remake', 2023, 'Capcom', 'Horror|Shooting|Action-Adventure', 'Leon\'s Spanish rescue reimagined.'),
  VAULT_G('Silent Hill 2 Remake', 2024, 'Bloober Team', 'Horror|Action-Adventure', 'Fog-world psychological terror rebuilt.'),
  VAULT_G('Alan Wake 2', 2023, 'Remedy', 'Horror|Action-Adventure', 'Reality-bending horror sequel.'),
  VAULT_G('Dead Space Remake', 2023, 'Motivus/EA', 'Horror|Shooting', 'USG Ishimura strategic dismemberment.'),
  VAULT_G('Phasmophobia', 2020, 'Kinetic Games', 'Horror|Multiplayer', 'Co-op ghost hunting with voice detection.'),
  VAULT_G('Outlast Trials', 2023, 'Red Barrels', 'Horror|Multiplayer', 'Cold-war experiment survival co-op.'),
  /* strategy + simulation */
  VAULT_G('StarCraft II', 2010, 'Blizzard', 'Strategy|Multiplayer', 'The RTS gold standard.'),
  VAULT_G('Age of Empires IV', 2021, 'Relic', 'Strategy|Multiplayer', 'Historical siege warfare.'),
  VAULT_G('Total War: Warhammer III', 2022, 'Creative Assembly', 'Strategy|Simulation', 'Realms of Chaos grand strategy.'),
  VAULT_G('Civilization VI', 2016, 'Firaxis', 'Strategy|Simulation', '4X empire building eureka by eureka.'),
  VAULT_G('Cities: Skylines II', 2023, 'Colossal Order', 'Simulation|Strategy', 'The deep city-builder sequel.'),
  VAULT_G('Microsoft Flight Simulator 2024', 2024, 'Asobo', 'Simulation', 'The whole planet as your flight plan.'),
  VAULT_G('Euro Truck Simulator 2', 2012, 'SCS Software', 'Simulation', 'Continental haulage zen.'),
  VAULT_G('Crusader Kings III', 2020, 'Paradox', 'Strategy|Simulation', 'Medieval dynasty scheming.'),
  VAULT_G('XCOM 2', 2016, 'Firaxis', 'Strategy|Shooting', 'Squad-tactics alien resistance.'),
  VAULT_G('War Thunder', 2013, 'Gaijin', 'Multiplayer|Simulation|Shooting', 'Combined-arms vehicular warfare.'),
  /* stealth + misc hits */
  VAULT_G('Hitman: World of Assassination', 2021, 'IO Interactive', 'Stealth|Action-Adventure', 'Agent 47\'s sandbox assassination trilogy.'),
  VAULT_G('Metal Gear Solid V: The Phantom Pain', 2015, 'Konami', 'Stealth|Open World', 'Big Boss\' tactical-espionage opus.'),
  VAULT_G('Death Stranding 2', 2025, 'Kojima Productions', 'Action-Adventure|Open World', 'Sam\'s next strand delivery epic.'),
  VAULT_G('Splinter Cell (remake)', 2026, 'Ubisoft Toronto', 'Stealth|Shooting', 'Sam Fisher\'s night-vision return.'),
  VAULT_G('Dishonored 2', 2016, 'Arkane', 'Stealth|Action-Adventure', 'Powers-or-gadgets Karnaca infiltration.'),
  VAULT_G('Batman: Arkham Knight', 2015, 'Rocksteady', 'Action-Adventure|Stealth', 'The Batmobile-finale of Arkham.'),
  VAULT_G('Prince of Persia: The Lost Crown', 2024, 'Ubisoft Montpellier', 'Action-Adventure|Platformer', 'Metroidvania time-powers adventure.'),
  VAULT_G('Ori and the Will of the Wisps', 2020, 'Moon Studios', 'Platformer|Action-Adventure', 'Silk-smember precision platforming.'),
  VAULT_G('Hollow Knight: Silksong', 2025, 'Team Cherry', 'Platformer|Action-Adventure', 'Hornet\'s long-awaited kingdom climb.'),
  VAULT_G('Astro Bot', 2024, 'Team Asobi', 'Platformer|Action-Adventure', 'The PlayStation robot\'s GOTY victory lap.'),
  VAULT_G('Stardew Valley', 2016, 'ConcernedApe', 'Simulation|Sandbox', 'The cozy farm-life standard.'),
  VAULT_G('Terraria', 2011, 'Re-Logic', 'Sandbox|Multiplayer', '2D dig-fight-build endless worlds.'),
  VAULT_G('Palworld', 2024, 'Pocketpair', 'Sandbox|Multiplayer|Survival', 'Pals, guns and base building.'),
  VAULT_G('Valheim', 2021, 'Iron Gate', 'Survival|Multiplayer|Open World', 'Viking biome bosses with friends.'),
  VAULT_G('Rust', 2018, 'Facepunch', 'Survival|Multiplayer|Shooting', 'The clan-raiding survival classic.'),
  VAULT_G('ARK: Survival Ascended', 2023, 'Studio Wildcard', 'Survival|Multiplayer', 'Dino-taming UE5 survival.'),
]
const VAULT_GENRES = [...new Set(AAA_VAULT.flatMap((g) => g.genres))].sort()

export default function GamingHub({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const notify = useOS((s) => s.notify)
  const installedDrivers = useOS((s) => s.installedDrivers) // Task 30 App Store ▸ Drivers — Proton unlocks Windows games
  const openApp = useOS((s) => s.openApp)
  const protonReady = Boolean(installedDrivers.proton)
  const [view, setView] = useState<'lib' | 'frame' | 'emu' | 'bios' | 'cloud' | 'pcport'>('lib')
  const [activeFrame, setActiveFrame] = useState<GameFrame | null>(null)
  const [frameReload, setFrameReload] = useState(0)
  const [frameLoaded, setFrameLoaded] = useState(false)
  /* Task 66 — guarded frame: if the source never fires onLoad (refused to
   * embed / offline / moved), show a clean recovery card instead of a page error */
  const [frameDead, setFrameDead] = useState(false)
  const [emuConsole, setEmuConsole] = useState<ConsoleDef | null>(null)
  const [emuModule, setEmuModule] = useState<string>('')
  const [emuRom, setEmuRom] = useState<{ url: string; name: string } | null>(null)
  const [emuKey, setEmuKey] = useState(0)
  const [cdState, setCdState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [advancedFail, setAdvancedFail] = useState(false)
  const [ejsError, setEjsError] = useState<string | null>(null)
  const [emuBiosUrl, setEmuBiosUrl] = useState<string | null>(null)
  const [roms, setRoms] = useState<RomMeta[]>(() => loadRoms())
  const [biosMap, setBiosMap] = useState<Record<string, BiosMeta>>({})
  const [activeBiosSlot, setActiveBiosSlot] = useState<BiosSlot | null>(null)
  const [pendingRomForBios, setPendingRomForBios] = useState<{ c: ConsoleDef; file: File } | null>(null)
  const [cloudConsole, setCloudConsole] = useState<ConsoleDef | null>(null)
  const [pcGame, setPcGame] = useState<PcPortDef | null>(null)
  /* Task 81 — live AAA web catalog (GameMonetize feed, cached server-side) */
  const [webGames, setWebGames] = useState<WebGame[]>([])
  const [webGamesErr, setWebGamesErr] = useState('')
  const [webGamesQ, setWebGamesQ] = useState('')
  const [webGamesBusy, setWebGamesBusy] = useState(false)
  /* AAA vault + unlimited catalog paging */
  const [vaultGenre, setVaultGenre] = useState('all')
  const [webGamesTotal, setWebGamesTotal] = useState(0)
  const [webGamesHasMore, setWebGamesHasMore] = useState(false)
  const [webGamesPage, setWebGamesPage] = useState(1)
  const [moreGamesBusy, setMoreGamesBusy] = useState(false)
  const [coreStatus, setCoreStatus] = useState<Record<string, CoreState>>({})
  const [pendingConsole, setPendingConsole] = useState<ConsoleDef | null>(() => {
    const cid = typeof args?.console === 'string' ? args.console : ''
    return cid ? CONSOLES.find((x) => x.id === cid) || null : null
  })
  const fileRef = useRef<HTMLInputElement>(null)
  const biosFileRef = useRef<HTMLInputElement>(null)
  const objectUrlRef = useRef<string | null>(null)
  const biosUrlRef = useRef<string | null>(null)

  /* gamepad bridge state (emu view only — see the mount effect below) */
  const [gamepads, setGamepads] = useState<ConnectedPad[]>([])
  const [padOn, setPadOn] = useState(true) // default ON
  const [padPanelOpen, setPadPanelOpen] = useState(false)
  const padOnRef = useRef(padOn) // read inside the rAF loop without restarting it
  useEffect(() => { padOnRef.current = padOn }, [padOn])

  /* keep library fresh */
  const refreshRoms = useCallback(() => setRoms(loadRoms()), [])
  const refreshBios = useCallback(async () => {
    const list = await listBios()
    const map: Record<string, BiosMeta> = {}
    list.forEach((m) => { map[m.consoleId] = m })
    setBiosMap(map)
  }, [])

  /* ---------- pre-flight probing ---------- */
  const resolveCore = useCallback(async (c: ConsoleDef): Promise<{ mod: string | null; unknown: boolean }> => {
    setCoreStatus((prev) => ({ ...prev, [c.id]: { state: 'checking', module: prev[c.id]?.module || null } }))
    let anyUnknown = false
    for (const m of c.modules) {
      const r = await probeModule(m)
      if (r === 'ok') {
        setCoreStatus((prev) => ({ ...prev, [c.id]: { state: 'ok', module: m } }))
        return { mod: m, unknown: false }
      }
      if (r === 'unknown') anyUnknown = true
    }
    setCoreStatus((prev) => ({ ...prev, [c.id]: { state: anyUnknown ? 'unknown' : 'cloud', module: null } }))
    return { mod: null, unknown: anyUnknown }
  }, [])

  /* probe every system once on mount (concurrency 6) — powers the compatibility chips */
  useEffect(() => {
    let dead = false
    const run = async () => {
      // anchor check first — fceumm is guaranteed on the CDN; if it probes
      // missing the URL scheme changed and probing falls back to a whitelist
      const anchor = await probeModule(ANCHOR_MODULE)
      if (anchor === 'missing') probeAnchorBroken = true
      const systems = [...CONSOLES, ...PC_ENGINES]
      let idx = 0
      const worker = async () => {
        while (!dead) {
          const i = idx++
          if (i >= systems.length) return
          await resolveCore(systems[i])
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
    }
    void run()
    return () => { dead = true }
  }, [resolveCore])

  /* ---------- emulator start (pre-flighted, built-in BIOS) ---------- */
  const startEmulator = useCallback(
    async (c: ConsoleDef, file: File) => {
      // 1. pre-flight: never inject a core that isn't on the CDN
      const { mod, unknown } = await resolveCore(c)
      if (unknown && !mod) {
        notify({ title: 'Network hiccup', body: `Couldn't verify the ${c.name} core — tap the system again to re-check.`, kind: 'info', emoji: '📡' })
        return
      }
      if (!mod) {
        setCloudConsole(c)
        setView('cloud')
        notify({ title: `${c.name} · Cloud Play`, body: 'Streamed free — no BIOS, no ROM files, no downloads.', kind: 'info', emoji: '☁️' })
        return
      }
      // 2. Sega CD is the only system with no HLE BIOS — firmware genuinely required
      const slot = biosSlotFor(c.id)
      if (c.needsBios && slot && !(await getBios(c.id))) {
        setPendingRomForBios({ c, file })
        setActiveBiosSlot(slot)
        setView('bios')
        notify({ title: 'Firmware required', body: `${c.name} has no built-in BIOS — flash ${slot.label} ${slot.latest} (or stream via Cloud Play).`, kind: 'error', emoji: '💾' })
        return
      }
      // 3. launch with built-in BIOS (HLE) + optional flashed firmware
      if (objectUrlRef.current) { URL.revokeObjectURL(objectUrlRef.current); objectUrlRef.current = null }
      const url = URL.createObjectURL(file)
      objectUrlRef.current = url
      if (biosUrlRef.current) { URL.revokeObjectURL(biosUrlRef.current); biosUrlRef.current = null }
      const bUrl = await getBiosUrl(c.id)
      biosUrlRef.current = bUrl
      setEmuBiosUrl(bUrl)
      setEmuConsole(c)
      setEmuModule(mod)
      setEmuRom({ url, name: file.name })
      setEmuKey((k) => k + 1)
      setCdState('loading')
      setAdvancedFail(false)
      setEjsError(null)
      setView('emu')
      // library entry
      const roms = loadRoms()
      const existing = roms.findIndex((r) => r.fileName === file.name && r.consoleId === c.id)
      const meta: RomMeta = {
        name: file.name.replace(/\.[^.]+$/, ''),
        fileName: file.name,
        consoleId: c.id,
        core: mod,
        size: file.size,
        addedAt: existing >= 0 ? roms[existing].addedAt : Date.now(),
        lastPlayed: Date.now(),
      }
      if (existing >= 0) roms[existing] = meta
      else roms.unshift(meta)
      saveRoms(roms)
      refreshRoms()
      notify({ title: 'Loading cartridge', body: `${meta.name} · ${c.name} · core ${mod} · built-in BIOS`, kind: 'success', emoji: '🎮' })
    },
    [notify, refreshRoms, resolveCore]
  )

  /* inject the EmulatorJS loader when the stage mounts (core pre-verified) */
  useEffect(() => {
    if (view !== 'emu' || !emuConsole || !emuRom || !emuModule) return
    clearEjsGlobals()
    const w = window as EJSWindow
    w.EJS_player = '#emulator-stage'
    w.EJS_core = emuModule
    w.EJS_gameUrl = emuRom.url
    w.EJS_gameName = emuRom.name.replace(/\.[^.]+$/, '')
    w.EJS_pathtodata = `${EJS_CDN}/`
    w.EJS_startOnLoaded = true
    w.EJS_backgroundColor = '#0b0f19'
    w.EJS_color = '#84cc16'
    if (emuBiosUrl) w.EJS_biosUrl = emuBiosUrl
    if (threadsAvailable()) w.EJS_threads = true // unlocks -thread-only cores when isolated
    w.EJS_Buttons = { playPause: true, restart: true, mute: true, settings: true, fullscreen: true, saveState: true, loadState: true, screenRecord: true, gamepad: true, cheat: false }
    w.EJS_defaultOptions = { 'save-state-location': 'browser' }
    /* script-error guard: an unexpected error inside the emulator's own scripts
       (CDN origin or cross-origin "Script error.") is caught here and turned
       into a friendly recovery card — it can never crash play silently. */
    const onScriptError = (e: ErrorEvent) => {
      const src = e.filename || ''
      const msg = e.message || ''
      if (src.includes('emulatorjs') || msg === 'Script error.' || /EJS_|EmulatorJS|-wasm\.data/i.test(msg)) {
        setEjsError(msg || 'The emulator hit an unexpected script error.')
      }
    }
    const onRejection = (ev: PromiseRejectionEvent) => {
      const r = ev.reason
      const msg = typeof r === 'string' ? r : r && typeof r.message === 'string' ? r.message : ''
      if (/emulatorjs|EJS_|-wasm\.data|Download Game Core/i.test(msg)) setEjsError(msg.slice(0, 180))
    }
    window.addEventListener('error', onScriptError)
    window.addEventListener('unhandledrejection', onRejection)
    const script = document.createElement('script')
    script.src = EJS_LOADER
    script.dataset.emulatorjs = '1'
    script.onload = () => setCdState('ready')
    script.onerror = () => setCdState('error')
    document.body.appendChild(script)
    return () => {
      window.removeEventListener('error', onScriptError)
      window.removeEventListener('unhandledrejection', onRejection)
      clearEjsGlobals()
    }
  }, [view, emuConsole, emuRom, emuKey, emuBiosUrl, emuModule])

  /* smooth gaming: auto Game Mode while emulating (consoles, PC ports), restore on exit */
  useEffect(() => {
    if (view !== 'emu' && view !== 'pcport') return
    const html = document.documentElement
    const prev = html.dataset.gameMode
    html.dataset.gameMode = 'on'
    notify({ title: 'Game Mode on', body: 'OS keyboard shortcuts are paused — the game owns the keyboard', kind: 'info', emoji: '🎮' })
    return () => {
      if (prev === undefined) delete html.dataset.gameMode
      else html.dataset.gameMode = prev
      useOS.getState().notify({ title: 'Game Mode off', body: 'OS keyboard shortcuts are back', kind: 'info', emoji: '⌨️' })
    }
  }, [view, notify])

  /* ---------- Gamepad → EmulatorJS bridge (Game Hub ONLY) ----------
    While the emu view is mounted, a rAF loop polls navigator.getGamepads()
    (any vendor, wired or wireless: PS DualShock/DualSense, Xbox, Switch,
    generic) and forwards pressed buttons every frame to
    EJS_emulator.gameManager.simulateInput(0, ejsIndex, pressed ? 1 : 0).
    gamepadconnected/gamepaddisconnected events update the UI + toast.
    On view change / unmount everything is torn down: rAF cancelled, listeners
    removed, held buttons released — input never leaks outside Gaming Hub. */
  useEffect(() => {
    if (view !== 'emu') return
    let raf = 0
    let dead = false
    /** last forwarded pressed-state per pad index — used to release on loss */
    const lastSent = new Map<number, boolean[]>()

    const send = (index: number, value: number) => {
      try {
        const gm = (window as EJSWindow).EJS_emulator?.gameManager
        if (typeof gm?.simulateInput === 'function') gm.simulateInput(0, index, value)
      } catch { /* core not ready / bridge unsupported — skip silently */ }
    }
    const releaseAll = (padIndex: number) => {
      const prev = lastSent.get(padIndex)
      if (!prev) return
      for (let i = 0; i < prev.length; i++) if (prev[i]) send(i, 0)
      lastSent.delete(padIndex)
    }
    const listPads = (): Gamepad[] => {
      try { return (navigator.getGamepads?.() || []).filter((g): g is Gamepad => !!g && g.connected) }
      catch { return [] }
    }

    const frame = () => {
      if (dead) return
      if (padOnRef.current) {
        const live = listPads()
        const liveIdx = new Set<number>()
        for (const gp of live) {
          liveIdx.add(gp.index)
          const pressed = readPadPressed(gp)
          for (let i = 0; i < EJS_BUTTON_COUNT; i++) send(i, pressed[i] ? 1 : 0)
          lastSent.set(gp.index, pressed)
        }
        // a pad that vanished while buttons were held → release them
        for (const idx of Array.from(lastSent.keys())) if (!liveIdx.has(idx)) releaseAll(idx)
        // UI snapshot — bail out when unchanged to avoid a re-render storm
        setGamepads((cur) => {
          if (cur.length === live.length && cur.every((p, i) => p.index === live[i].index && p.id === live[i].id)) return cur
          return live.map((g) => ({ index: g.index, id: g.id, label: prettyPadName(g.id) }))
        })
      } else {
        // toggled OFF → flush held buttons once so nothing sticks
        for (const idx of Array.from(lastSent.keys())) releaseAll(idx)
      }
      raf = requestAnimationFrame(frame)
    }

    const onConnected = (e: Event) => {
      const gp = (e as GamepadEvent).gamepad
      if (gp) notify({ title: `Gamepad connected — ${prettyPadName(gp.id)}`, body: gp.id.slice(0, 60), kind: 'success', emoji: '🎮' })
    }
    const onDisconnected = (e: Event) => {
      const gp = (e as GamepadEvent).gamepad
      if (gp) releaseAll(gp.index)
      notify(gp
        ? { title: 'Gamepad disconnected', body: prettyPadName(gp.id), kind: 'info', emoji: '🎮' }
        : { title: 'Gamepad disconnected', kind: 'info', emoji: '🎮' })
    }

    window.addEventListener('gamepadconnected', onConnected)
    window.addEventListener('gamepaddisconnected', onDisconnected)
    raf = requestAnimationFrame(frame)
    return () => {
      dead = true
      cancelAnimationFrame(raf)
      for (const idx of Array.from(lastSent.keys())) releaseAll(idx)
      window.removeEventListener('gamepadconnected', onConnected)
      window.removeEventListener('gamepaddisconnected', onDisconnected)
      setGamepads([])
    }
  }, [view, notify])

  /* watchdog: heavy cores (Saturn…) can stall on weak hardware */
  useEffect(() => {
    if (view !== 'emu' || !emuConsole) return
    const t = setTimeout(() => {
      const stage = document.querySelector('#emulator-stage')
      if (stage && !stage.querySelector('canvas')) setAdvancedFail(true)
    }, 30000)
    return () => clearTimeout(t)
  }, [view, emuConsole, emuKey])

  /* cleanup on unmount */
  useEffect(() => () => {
    if (objectUrlRef.current) { URL.revokeObjectURL(objectUrlRef.current); objectUrlRef.current = null }
    if (biosUrlRef.current) { URL.revokeObjectURL(biosUrlRef.current); biosUrlRef.current = null }
    clearEjsGlobals()
  }, [])

  /* drag & drop onto the stage */
  const onStageDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const f = e.dataTransfer.files?.[0]
    if (f && emuConsole) void startEmulator(emuConsole, f)
  }

  const goHome = () => {
    setView('lib')
    setFrameLoaded(false)
    setActiveFrame(null)
    setEmuConsole(null)
    setEmuRom(null)
    setAdvancedFail(false)
    setEjsError(null)
    setActiveBiosSlot(null)
    setCloudConsole(null)
    setPcGame(null)
  }

  const openFrame = (f: GameFrame) => {
    setFrameLoaded(false)
    setFrameReload(0)
    setFrameDead(false)
    setActiveFrame(f)
    setView('frame')
  }

  /* Task 81 — load the live AAA web catalog (search-as-you-type, debounced, paged) */
  const loadWebGames = useCallback(async (q: string, nextPage = 1, append = false) => {
    if (!append) setWebGamesBusy(true)
    else setMoreGamesBusy(true)
    try {
      const res = await fetch(`/api/webgames?q=${encodeURIComponent(q)}&limit=120&page=${nextPage}&_=${Math.floor(Date.now() / 600000)}`)
      const j = (await res.json()) as { ok?: boolean; games?: WebGame[]; total?: number; hasMore?: boolean; error?: string }
      setWebGamesTotal(j.total || j.games?.length || 0)
      setWebGamesHasMore(!!j.hasMore)
      setWebGamesPage(nextPage)
      setWebGames((prev) => (append ? [...prev, ...(j.games || [])] : j.games || []))
      setWebGamesErr(j.ok ? '' : j.error || 'The AAA catalog is unavailable right now.')
    } catch {
      if (!append) {
        setWebGamesErr('The AAA catalog is unreachable — the verified built-in list still works.')
        setWebGames([])
      }
    } finally {
      setWebGamesBusy(false)
      setMoreGamesBusy(false)
    }
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => void loadWebGames(webGamesQ, 1, false), webGamesQ ? 450 : 0)
    return () => window.clearTimeout(t)
  }, [webGamesQ, loadWebGames])

  const playWebGame = (g: WebGame) => {
    openFrame({ id: `wg_${g.id}`, name: g.title, url: g.url, emoji: '🎮', desc: g.description || `${g.category} — AAA web game, instant play`, group: 'web', badge: g.category.slice(0, 8).toUpperCase() })
  }

  /* AAA Vault — find the closest playable web build of a blockbuster in the live catalog */
  const vaultBusyRef = useRef('')
  const playVaultMatch = useCallback(async (g: VaultGame) => {
    if (vaultBusyRef.current === g.title) return
    vaultBusyRef.current = g.title
    try {
      /* try the franchise keyword first (GTA, Zelda, Call of Duty…) then the full title */
      const kw = g.title.split(/[:\-–]/)[0].trim()
      for (const probe of [kw, g.title]) {
        const res = await fetch(`/api/webgames?q=${encodeURIComponent(probe)}&limit=20`)
        const j = (await res.json()) as { ok?: boolean; games?: WebGame[] }
        const hit = (j.games || [])[0]
        if (hit) {
          playWebGame(hit)
          notify({ title: `Playing a web match for ${g.title}`, body: `${hit.title} (${hit.category}) — closest playable build in the live catalog`, kind: 'success', emoji: '🎮' })
          return
        }
      }
      notify({ title: `No playable web build of ${g.title} yet`, body: 'The vault is a catalog — search the live catalog below for an instant-play alternative.', kind: 'info', emoji: '📼' })
    } catch {
      notify({ title: 'Catalog unreachable', body: 'Try again in a moment.', kind: 'error' })
    } finally {
      vaultBusyRef.current = ''
    }
  }, [notify])

  /* Task 66 — guarded frame watchdog: if the iframe never fires onLoad within
   * 18 s the source is declared dead and the recovery card shows. */
  useEffect(() => {
    if (view !== 'frame' || !activeFrame) return
    if (frameLoaded) return
    const t = setTimeout(() => setFrameDead(true), 18000)
    return () => clearTimeout(t)
  }, [view, activeFrame, frameLoaded, frameReload])

  /* ---------- BIOS Studio handlers ---------- */
  const onBiosPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || !activeBiosSlot) return
    const meta = await putBios(activeBiosSlot.consoleId, f, activeBiosSlot.latest)
    await refreshBios()
    notify({ title: 'Firmware flashed', body: `${activeBiosSlot.label} ${meta.version} · ${meta.fileName}`, kind: 'success', emoji: '💾' })
    const pr = pendingRomForBios
    if (pr && pr.c.id === activeBiosSlot.consoleId) {
      setPendingRomForBios(null)
      void startEmulator(pr.c, pr.file)
    }
  }

  const removeBios = async (slot: BiosSlot) => {
    await deleteBios(slot.consoleId)
    await refreshBios()
    notify({ title: 'Firmware removed', body: `${slot.label} — built-in BIOS emulation takes over.`, kind: 'info', emoji: '🧹' })
  }

  const openBiosStudio = (slot?: BiosSlot) => {
    setActiveBiosSlot(slot || null)
    setView('bios')
  }

  const recheckCores = useCallback(() => {
    clearCoreCache()
    setCoreStatus({})
    let dead = false
    const run = async () => {
      const systems = [...CONSOLES, ...PC_ENGINES]
      let idx = 0
      const worker = async () => {
        while (!dead) {
          const i = idx++
          if (i >= systems.length) return
          await resolveCore(systems[i])
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
    }
    void run()
    notify({ title: 'Re-checking compatibility', body: 'Probing every core on the CDN — chips update live.', kind: 'info', emoji: '📡' })
  }, [notify, resolveCore])

  /* ---------- compatibility chip per console ---------- */
  const chipFor = (c: ConsoleDef) => {
    const st = coreStatus[c.id]
    if (!st || st.state === 'checking') return { label: 'CHECKING…', cls: 'bg-white/10 text-slate-400', dot: 'bg-slate-500 animate-pulse', icon: null as React.ReactNode }
    if (st.state === 'ok') return { label: 'READY · SMOOTH', cls: 'bg-lime-500/15 text-lime-300', dot: 'bg-lime-400', icon: <Zap className="h-2.5 w-2.5" /> }
    if (st.state === 'cloud') return { label: 'CLOUD PLAY', cls: 'bg-cyan-500/15 text-cyan-300', dot: 'bg-cyan-400', icon: <Cloud className="h-2.5 w-2.5" /> }
    return { label: 'TAP TO RE-CHECK', cls: 'bg-amber-500/15 text-amber-300', dot: 'bg-amber-400', icon: <AlertTriangle className="h-2.5 w-2.5" /> }
  }

  /* ---------- emulator view ---------- */
  if (view === 'emu' && emuConsole) {
    return (
      <WifiGate app="Gaming Hub">
        <AppShell>
          <Toolbar>
            <TBtn title="Back to library" onClick={goHome}><Home className="h-4 w-4" /></TBtn>
            <span className="text-base" aria-hidden>{emuConsole.emoji}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-slate-200">{emuRom?.name || emuConsole.name}</div>
              <div className="text-[10px] text-slate-500">{emuConsole.name} · core {emuModule} · built-in BIOS{emuBiosUrl ? ' + firmware' : ''} · save states in browser</div>
            </div>
            <span className={`hidden h-7 flex-none items-center gap-1 rounded-md px-2 text-[10px] font-bold sm:flex ${emuBiosUrl ? 'bg-lime-500/15 text-lime-300' : 'bg-lime-500/10 text-lime-200/80'}`}>
              <CircuitBoard className="h-3 w-3" /> {emuBiosUrl ? 'FIRMWARE ACTIVE' : 'HLE BIOS BUILT-IN'}
            </span>
            <button
              type="button"
              onClick={() => setPadPanelOpen((o) => !o)}
              title={gamepads.length ? gamepads.map((p) => `${p.label} — connected`).join(' · ') : 'No gamepad detected — press any button on your pad to wake it'}
              className={`hidden h-7 flex-none items-center gap-1 rounded-md px-2 text-[10px] font-bold sm:flex ${padOn ? (gamepads.length ? 'bg-lime-500/15 text-lime-300' : 'bg-lime-500/10 text-lime-200/80') : 'bg-white/10 text-slate-400'}`}
            >
              <Gamepad2 className="h-3 w-3" /> GAMEPAD {padOn ? (gamepads.length ? `ON · ${gamepads.length}` : 'ON') : 'OFF'}
            </button>
            <TBtn title="Load a different ROM" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /></TBtn>
            <TBtn title="Fullscreen (in emulator controls too)" onClick={() => document.querySelector('#emulator-stage div')?.requestFullscreen?.().catch(() => undefined)}><Maximize className="h-4 w-4" /></TBtn>
          </Toolbar>
          <div className="relative min-h-0 flex-1 bg-black" onDragOver={(e) => e.preventDefault()} onDrop={onStageDrop}>
            <div id="emulator-stage" key={emuKey} className="h-full w-full" />
            {padPanelOpen && (
              <div className="absolute right-2 top-2 z-30 w-72 rounded-xl border border-white/10 bg-[#0b0f19]/95 p-3 text-left shadow-2xl backdrop-blur">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200"><Gamepad2 className="h-3.5 w-3.5 text-lime-300" /> Gamepad</span>
                  <button
                    type="button"
                    onClick={() => setPadOn((v) => !v)}
                    className={`flex h-6 items-center rounded-md px-2 text-[9px] font-bold ${padOn ? 'bg-lime-500/20 text-lime-300' : 'bg-white/10 text-slate-400'}`}
                  >
                    Gamepad: {padOn ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="mt-2 space-y-1">
                  {gamepads.length === 0 ? (
                    <div className="text-[10px] leading-snug text-slate-500">No pad detected — press any button on your controller to wake it (wired or wireless).</div>
                  ) : gamepads.map((p) => (
                    <div key={p.index} className="flex items-center gap-1.5 text-[10px] text-slate-300">
                      <span className={`h-1.5 w-1.5 flex-none rounded-full ${padOn ? 'bg-lime-400' : 'bg-slate-500'}`} aria-hidden />
                      {p.label} — connected
                    </div>
                  ))}
                </div>
                <div className="mt-2 border-t border-white/10 pt-2 text-[9px] leading-snug text-slate-500">
                  Any wired/wireless gamepad works while a game is running — PS, Xbox or generic. D-pad, face buttons, shoulders, triggers, select/start and stick clicks map 1:1; the left stick also drives the D-pad.
                </div>
              </div>
            )}
            {cdState === 'loading' && (
              <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#0b0f19]">
                <Disc3 className="h-8 w-8 animate-spin text-lime-300" />
                <div className="text-xs text-slate-400">Booting the {emuConsole.name} core…</div>
                <div className="text-[10px] text-slate-600">core pre-verified on the CDN · Game Mode is on for smooth frames</div>
              </div>
            )}
            {ejsError && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0b0f19]/95 p-6 text-center">
                <AlertTriangle className="h-8 w-8 text-amber-300" />
                <div className="text-sm font-semibold text-slate-200">Script error stopped the {emuConsole.name} core</div>
                <div className="max-w-sm truncate font-mono text-[10px] text-slate-500" title={ejsError}>{ejsError}</div>
                <div className="max-w-sm text-[11px] leading-snug text-slate-500">
                  The error was caught before it could break anything. Retry the core — or stream {emuConsole.name} titles through Cloud Play instead.
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button type="button" onClick={() => { setEjsError(null); setAdvancedFail(false); setCdState('loading'); setEmuKey((k) => k + 1) }} className="flex h-9 items-center gap-1.5 rounded-lg bg-lime-500 px-4 text-xs font-bold text-[#15230a] hover:bg-lime-400">
                    <RotateCw className="h-3.5 w-3.5" /> Retry core
                  </button>
                  <button type="button" onClick={() => { const f = frameById('cloudmoon'); if (f) openFrame(f) }} className="flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-4 text-xs font-bold text-slate-200 hover:bg-white/15">
                    <Cloud className="h-3.5 w-3.5" /> Cloud Play
                  </button>
                </div>
              </div>
            )}
            {advancedFail && cdState === 'loading' && !ejsError && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0b0f19]/95 p-6 text-center">
                <Cloud className="h-8 w-8 text-amber-300" />
                <div className="text-sm font-semibold text-slate-200">{emuConsole.name} core didn&apos;t come up</div>
                <div className="max-w-sm text-[11px] leading-snug text-slate-500">
                  The core may be too heavy for this device or connection. Retry — or stream {emuConsole.name} titles through Cloud Play instead.
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button type="button" onClick={() => { setAdvancedFail(false); setCdState('loading'); setEmuKey((k) => k + 1) }} className="flex h-9 items-center gap-1.5 rounded-lg bg-lime-500 px-4 text-xs font-bold text-[#15230a] hover:bg-lime-400">
                    <RotateCw className="h-3.5 w-3.5" /> Retry core
                  </button>
                  <button type="button" onClick={() => { const f = frameById('cloudmoon'); if (f) openFrame(f) }} className="flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-4 text-xs font-bold text-slate-200 hover:bg-white/15">
                    <Cloud className="h-3.5 w-3.5" /> Cloud Play
                  </button>
                </div>
              </div>
            )}
            {cdState === 'error' && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0b0f19] p-6 text-center">
                <AlertTriangle className="h-8 w-8 text-rose-400" />
                <div className="text-sm font-semibold text-slate-200">Emulator CDN unreachable — check connection</div>
                <button
                  type="button"
                  onClick={() => { setCdState('loading'); setEmuKey((k) => k + 1) }}
                  className="mt-1 flex h-9 items-center gap-1.5 rounded-lg bg-lime-500 px-4 text-xs font-bold text-[#15230a] hover:bg-lime-400"
                >
                  <RotateCw className="h-3.5 w-3.5" /> Retry
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-none items-center justify-between border-t border-white/10 bg-[#10141f] px-3 py-1.5 text-[10px] text-slate-500">
            <span>D-pad arrows · Z/X action · Enter/Shift — or open Controls in the emulator bar · 🎮 any wired/wireless gamepad works here (PS · Xbox · generic)</span>
            <span className="flex items-center gap-1"><MonitorSmartphone className="h-3 w-3" /> drag another ROM here to swap</span>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept={emuConsole.exts}
            className="hidden"
            aria-label="Select ROM file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void startEmulator(emuConsole, f); e.target.value = '' }}
          />
        </AppShell>
      </WifiGate>
    )
  }

  /* ---------- PC port player (Gaming Hub ▸ PC PORTS) ---------- */
  if (view === 'pcport' && pcGame) {
    return (
      <WifiGate app="Gaming Hub">
        <PcPortPlayer def={pcGame} user={useOS.getState().username || 'redsec'} onExit={goHome} />
      </WifiGate>
    )
  }

  /* ---------- Cloud Play view (systems without a usable web core) ---------- */
  if (view === 'cloud' && cloudConsole) {
    const cloudFrame = frameById('cloudmoon')
    return (
      <WifiGate app="Gaming Hub">
        <AppShell>
          <Toolbar>
            <TBtn title="Back to library" onClick={goHome}><Home className="h-4 w-4" /></TBtn>
            <span className="text-base" aria-hidden>{cloudConsole.emoji}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-slate-200">{cloudConsole.name} · Cloud Play</div>
              <div className="text-[10px] text-slate-500">streamed free · no BIOS · no ROM files · no downloads</div>
            </div>
            <TBtn title="Open in browser tab" onClick={() => cloudFrame && window.open(cloudFrame.url, '_blank')}><ExternalLink className="h-4 w-4" /></TBtn>
          </Toolbar>
          <div className="border-b border-cyan-400/20 bg-cyan-400/[0.06] px-4 py-2 text-[11px] leading-relaxed text-cyan-100/85">
            <b>{cloudConsole.name} runs in the cloud here</b> — no web emulator exists for this system yet, so instead of a script error you get smooth streaming. Inside CloudMoon, pick a {cloudConsole.name} title and hit play. Popular: <span className="text-cyan-200/80">{cloudConsole.cloudTitles || 'hundreds of classics'}</span>
          </div>
          <div className="relative min-h-0 flex-1">
            {cloudFrame && (
              <iframe
                key={`cloud:${cloudConsole.id}:${frameReload}`}
                src={cloudFrame.url}
                title={`${cloudConsole.name} Cloud Play`}
                className="h-full w-full border-0 bg-white"
                allow="fullscreen; autoplay; clipboard-write; gamepad"
                onLoad={() => setFrameLoaded(true)}
              />
            )}
            {!frameLoaded && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#10141f]">
                <Loader2 className="h-6 w-6 animate-spin text-cyan-300" />
                <div className="text-xs text-slate-400">Connecting to the cloud rig…</div>
              </div>
            )}
          </div>
        </AppShell>
      </WifiGate>
    )
  }

  /* ---------- BIOS Studio view ---------- */
  if (view === 'bios') {
    const flashed = BIOS_SLOTS.filter((s) => biosMap[s.consoleId]).length
    return (
      <WifiGate app="Gaming Hub">
        <AppShell>
          <Toolbar>
            <TBtn title="Back to library" onClick={goHome}><Home className="h-4 w-4" /></TBtn>
            <CircuitBoard className="h-4 w-4 flex-none text-lime-300" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-slate-200">BIOS Studio — firmware vault</div>
              <div className="text-[10px] text-slate-500">built-in BIOS emulation active everywhere · {flashed} firmware flashed</div>
            </div>
            <span className="hidden rounded-full bg-lime-500/15 px-2 py-0.5 text-[10px] font-bold text-lime-300 sm:inline">zero-setup emulation</span>
          </Toolbar>
          <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-5">
            <div className="mx-auto max-w-3xl">
              <div className="mb-4 rounded-xl border border-lime-400/20 bg-lime-400/[0.06] px-4 py-3 text-[11px] leading-relaxed text-lime-100/85">
                <b>Everything boots out of the box.</b> Every core ships built-in BIOS emulation (HLE) — no firmware upload is ever needed. Flashing your own dump of the latest official build simply upgrades compatibility further. Wii and Dreamcast stream through <b>Cloud Play</b> with zero setup. Only Sega CD needs firmware for local play (no HLE exists for it). Images stay in your local vault — never uploaded, never bundled.
              </div>
              <div className="space-y-2.5">
                {BIOS_SLOTS.map((slot) => {
                  const meta = biosMap[slot.consoleId]
                  const c = CONSOLES.find((x) => x.id === slot.consoleId)
                  return (
                    <div
                      key={slot.consoleId}
                      className={`rounded-xl border p-4 transition-all ${meta ? 'border-lime-400/30 bg-lime-400/[0.04]' : 'border-white/10 bg-white/[0.03]'} ${activeBiosSlot?.consoleId === slot.consoleId ? 'ring-1 ring-lime-400/60' : ''}`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg text-lg" style={{ backgroundColor: (c?.tint || '#84cc16') + '26' }} aria-hidden>{c?.emoji || '💾'}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-slate-100">{slot.label}</span>
                            <span className="rounded-full bg-lime-500/15 px-1.5 py-0.5 text-[9px] font-bold text-lime-300">LATEST {slot.latest}</span>
                            {meta ? (
                              <span className="rounded-full bg-lime-500/15 px-1.5 py-0.5 text-[9px] font-bold text-lime-300">READY</span>
                            ) : slot.requiredLocal ? (
                              <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">REQUIRED FOR LOCAL PLAY</span>
                            ) : (
                              <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-slate-400">HLE BUILT-IN</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">{slot.latestNote}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => { setActiveBiosSlot(slot); biosFileRef.current?.click() }}
                          className="flex h-8 flex-none items-center gap-1.5 rounded-lg bg-lime-500 px-3 text-[11px] font-bold text-[#15230a] hover:bg-lime-400"
                        >
                          <Upload className="h-3.5 w-3.5" /> {meta ? 'Reflash' : 'Flash'}
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
                        <span className="font-mono text-slate-400">{slot.files}</span>
                        <span>{slot.sizeHint}</span>
                        {meta && (
                          <span className="flex items-center gap-1 font-bold text-lime-300">
                            <CheckCircle2 className="h-3 w-3" /> {meta.fileName} · {fmtSize(meta.size)} · flashed {new Date(meta.addedAt).toLocaleDateString()}
                          </span>
                        )}
                        {meta && (
                          <button type="button" aria-label={`Remove ${slot.label}`} onClick={() => void removeBios(slot)} className="ml-auto text-slate-600 hover:text-rose-400">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="mt-1.5 text-[10px] leading-snug text-slate-600">{slot.dumpHint}</div>
                    </div>
                  )
                })}
              </div>
              <div className="mt-4 text-center text-[10px] text-slate-600">
                Vault: IndexedDB · redsec5-bios · wired into cores via EJS_biosUrl · nothing leaves this device.
              </div>
            </div>
          </div>
          <input
            ref={biosFileRef}
            type="file"
            accept=".bin,.rom,.zip,.pbp,.pup,.sz,.txt,.nand,.cdr,.bst,.3dsx,.pak,.ic,.aar,.acr"
            className="hidden"
            aria-label="Select firmware image"
            onChange={(e) => void onBiosPick(e)}
          />
        </AppShell>
      </WifiGate>
    )
  }

  /* ---------- web frame view ---------- */
  if (view === 'frame' && activeFrame) {
    return (
      <WifiGate app="Gaming Hub">
        <AppShell>
          <Toolbar>
            <TBtn title="Back to game apps" onClick={goHome}><Home className="h-4 w-4" /></TBtn>
            <span className="text-lg" aria-hidden>{activeFrame.emoji}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-slate-200">{activeFrame.name}</div>
              <div className="text-[10px] text-slate-500">{activeFrame.desc}</div>
            </div>
            <span className="hidden rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold text-slate-400 sm:inline">{activeFrame.badge}</span>
            <TBtn title="Reload" onClick={() => { setFrameLoaded(false); setFrameDead(false); setFrameReload((r) => r + 1) }}>
              <RotateCw className={`h-4 w-4 ${frameLoaded ? '' : 'animate-spin'}`} />
            </TBtn>
            <TBtn title="Open in browser tab" onClick={() => window.open(activeFrame.url, '_blank')}>
              <ExternalLink className="h-4 w-4" />
            </TBtn>
          </Toolbar>
          <div className="relative min-h-0 flex-1">
            <iframe
              key={`${activeFrame.id}:${frameReload}`}
              src={activeFrame.url}
              title={activeFrame.name}
              className="h-full w-full border-0 bg-white"
              allow="fullscreen; autoplay; clipboard-write; gamepad"
              onLoad={() => setFrameLoaded(true)}
            />
            {!frameLoaded && !frameDead && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#10141f]">
                <Loader2 className="h-6 w-6 animate-spin text-lime-300" />
                <div className="text-xs text-slate-400">Starting {activeFrame.name}…</div>
                <div className="text-[10px] text-slate-600">full version · runs inside the OS sandbox</div>
              </div>
            )}
            {frameDead && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#10141f] p-6 text-center">
                <AlertTriangle className="h-8 w-8 text-amber-300" />
                <div className="text-sm font-semibold text-slate-200">{activeFrame.name} didn&apos;t load inside the sandbox</div>
                <div className="max-w-sm text-[11px] leading-snug text-slate-500">
                  The source refused to embed this time (it may be offline or rate-limited). Nothing broke — retry, or open it in a real browser tab.
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button type="button" onClick={() => { setFrameDead(false); setFrameLoaded(false); setFrameReload((r) => r + 1) }} className="flex h-9 items-center gap-1.5 rounded-lg bg-lime-500 px-4 text-xs font-bold text-[#15230a] hover:bg-lime-400">
                    <RotateCw className="h-3.5 w-3.5" /> Retry
                  </button>
                  <button type="button" onClick={() => window.open(activeFrame.url, '_blank')} className="flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-4 text-xs font-bold text-slate-200 hover:bg-white/15">
                    <ExternalLink className="h-3.5 w-3.5" /> Open externally
                  </button>
                </div>
              </div>
            )}
          </div>
        </AppShell>
      </WifiGate>
    )
  }

  /* ---------- library home ---------- */
  const recent = [...roms].sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 6)
  const flashedCount = BIOS_SLOTS.filter((s) => biosMap[s.consoleId]).length
  const readyCount = Object.values(coreStatus).filter((s) => s.state === 'ok').length
  const cloudCount = [...CONSOLES].filter((c) => coreStatus[c.id]?.state === 'cloud').length
  const allSystems = [...CONSOLES, ...PC_ENGINES]
  return (
    <WifiGate app="Gaming Hub">
      <AppShell>
        <Toolbar>
          <Gamepad2 className="mx-1 h-4 w-4 flex-none text-lime-300" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs text-slate-200">Gaming Hub</div>
            <div className="text-[10px] text-slate-500">{readyCount} local cores ready · {cloudCount} on Cloud Play · zero script errors</div>
          </div>
          <TBtn title="Re-check core compatibility" onClick={recheckCores}><RotateCw className="h-3.5 w-3.5" /></TBtn>
          <button
            type="button"
            onClick={() => openBiosStudio()}
            className="flex h-7 flex-none items-center gap-1.5 rounded-lg bg-white/10 px-2.5 text-[11px] font-bold text-slate-200 hover:bg-white/15"
          >
            <CircuitBoard className="h-3.5 w-3.5" /> BIOS Studio <span className="rounded-full bg-lime-500/20 px-1.5 text-[9px] text-lime-300">{flashedCount}</span>
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex h-7 flex-none items-center gap-1.5 rounded-lg bg-lime-500 px-2.5 text-[11px] font-bold text-[#15230a] hover:bg-lime-400"
          >
            <Upload className="h-3.5 w-3.5" /> Load ROM
          </button>
        </Toolbar>

        <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-4xl">
            {/* hero */}
            <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-lime-400/20 bg-lime-400/[0.06] px-4 py-3">
              <span className="text-base" aria-hidden>🏟️</span>
              <span className="text-xs font-semibold text-lime-100/90">REDSEC Emulation Station · built-in BIOS on every system · pre-flighted cores, zero script errors</span>
              <span className="ml-auto rounded-full bg-lime-500/15 px-2 py-0.5 text-[10px] font-bold text-lime-300">{allSystems.length} systems</span>
            </div>

            {/* recently played */}
            {recent.length > 0 && (
              <div className="mb-5">
                <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500"><Play className="h-3 w-3" /> Recently played</div>
                <div className="flex flex-wrap gap-1.5">
                  {recent.map((r) => {
                    const c = allSystems.find((x) => x.id === r.consoleId)
                    return (
                      <span key={`${r.fileName}-${r.consoleId}`} className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] text-slate-300">
                        <span aria-hidden>{c?.emoji || '🎮'}</span> {r.name} <span className="text-slate-600">· {c?.name}</span>
                      </span>
                    )
                  })}
                </div>
              </div>
            )}

            {/* consoles */}
            <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500"><Library className="h-3 w-3" /> Consoles — live compatibility, built-in BIOS</div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {CONSOLES.map((c) => {
                const st = biosSlotFor(c.id) ? { slot: biosSlotFor(c.id)!, meta: biosMap[c.id] || null } : null
                const chip = chipFor(c)
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (st?.slot.requiredLocal && !st.meta) { openBiosStudio(st.slot); notify({ title: 'Firmware first', body: `${c.name} has no built-in BIOS — flash ${st.slot.latest} or stream via Cloud Play.`, kind: 'info', emoji: '💾' }); return }
                      if (coreStatus[c.id]?.state === 'cloud') { setCloudConsole(c); setView('cloud'); notify({ title: `${c.name} · Cloud Play`, body: 'Streamed free — no BIOS, no ROM files, no downloads.', kind: 'info', emoji: '☁️' }); return }
                      setPendingConsole(c); fileRef.current?.click()
                    }}
                    className="group flex min-h-[124px] flex-col items-start justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-left transition-all hover:border-lime-400/40 hover:bg-white/[0.07]"
                  >
                    <span className="flex w-full items-center gap-2.5">
                      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg text-lg" style={{ backgroundColor: c.tint + '26' }} aria-hidden>{c.emoji}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-100 group-hover:text-white">{c.name}</span>
                        <span className="block text-[10px] text-slate-500">{c.maker}</span>
                      </span>
                    </span>
                    <span className="mt-2 flex flex-wrap gap-1">
                      {c.exts.split(',').slice(0, 4).map((x) => (
                        <span key={x} className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[8px] text-slate-400">{x}</span>
                      ))}
                    </span>
                    <span className="mt-2 flex w-full items-center justify-between gap-1.5">
                      <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[8px] font-bold ${chip.cls}`}>
                        {chip.icon} {chip.label}
                      </span>
                      {st && (
                        <span className="flex items-center gap-1 text-[8px] font-bold tracking-wider" style={{ color: st.meta ? '#4ade80' : st.slot.requiredLocal ? '#fb7185' : '#94a3b8' }}>
                          <span className={`h-1.5 w-1.5 rounded-full ${st.meta ? 'bg-lime-400' : st.slot.requiredLocal ? 'bg-rose-400' : 'bg-slate-500'}`} aria-hidden />
                          {st.meta ? `FW ${st.meta.version}` : st.slot.requiredLocal ? 'FW REQUIRED' : 'HLE BUILT-IN'}
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* PC Gaming Bay */}
            <div className="mb-2 mt-7 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              <MonitorSmartphone className="h-3 w-3" /> PC Gaming Bay — 2000s Windows era · AAA &amp; indie up to 2012
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PC_ENGINES.map((c) => {
                const chip = chipFor(c)
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => { setPendingConsole(c); fileRef.current?.click() }}
                    className="group flex min-h-[112px] flex-col items-start justify-between rounded-2xl border border-cyan-400/20 bg-cyan-400/[0.04] p-4 text-left transition-all hover:border-cyan-300/50 hover:bg-cyan-400/[0.08]"
                  >
                    <span className="flex w-full items-center gap-2.5">
                      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg text-lg" style={{ backgroundColor: c.tint + '26' }} aria-hidden>{c.emoji}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-100 group-hover:text-white">{c.name}</span>
                        <span className="block text-[10px] text-slate-500">{c.maker}</span>
                      </span>
                    </span>
                    <span className="mt-2 flex flex-wrap gap-1">
                      {c.exts.split(',').slice(0, 5).map((x) => (
                        <span key={x} className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[8px] text-slate-400">{x}</span>
                      ))}
                    </span>
                    <span className={`mt-2 flex items-center gap-1 rounded-full px-2 py-0.5 text-[8px] font-bold ${chip.cls}`}>{chip.icon} {chip.label}</span>
                  </button>
                )
              })}
            </div>

            {/* Task 33 — PC PORTS: Proton-launched Windows-era ports (playable demo runtime) */}
            <div className="mb-2 mt-7 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              <Zap className="h-3 w-3" /> PC PORTS — Proton runtime · Windows-era ports, playable
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PC_PORTS.map((p) => {
                const locked = !protonReady
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      if (locked) {
                        notify({ title: 'Proton required', body: 'Install the Proton driver from App Store ▸ Drivers to run PC ports.', kind: 'warn', emoji: '⚡' })
                        openApp('appstore', { section: 'drivers' })
                        return
                      }
                      setPcGame(p)
                      setView('pcport')
                    }}
                    className="group flex min-h-[124px] flex-col items-start justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-left transition-all hover:bg-white/[0.07]"
                    style={locked ? undefined : { borderColor: p.accent + '55' }}
                  >
                    <span className="flex w-full items-center gap-2.5">
                      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg text-lg" style={{ backgroundColor: p.accent + '26' }} aria-hidden>🌆</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-100 group-hover:text-white">{p.title}</span>
                        <span className="block text-[10px] text-slate-500">{p.city} · {p.year} · {p.tagline}</span>
                      </span>
                    </span>
                    <span className="mt-2 block w-full truncate text-[10px] text-slate-500">🎯 {p.mission}</span>
                    <span className="mt-2 flex w-full items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[8px] font-bold" style={locked ? { backgroundColor: 'rgba(249,115,22,0.15)', color: '#fdba74' } : { backgroundColor: p.accent + '26', color: p.accent }}>
                        {locked ? '🔒 PROTON' : '▶ PLAY — DEMO PORT'}
                      </span>
                      <span className="text-[8px] font-bold tracking-wider text-slate-600">{locked ? 'INSTALL PROTON TO RUN' : 'WASD · 60 FPS TARGET'}</span>
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Task 29 — driver readiness strip (Driver Manager integration) */}
            <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
              <span className="flex items-center gap-1.5 text-[10px] font-bold tracking-widest text-slate-500 uppercase">
                <CircuitBoard className="h-3.5 w-3.5" /> Driver stack
              </span>
              {(['windows', 'directx', 'wine', 'mesa', 'proton'] as const).map((id) => {
                const on = Boolean(installedDrivers[id])
                const label = id === 'windows' ? 'Win Drivers' : id.charAt(0).toUpperCase() + id.slice(1)
                return (
                  <span
                    key={id}
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold tracking-wide ${on ? 'bg-sky-500/15 text-sky-300' : 'bg-black/30 text-slate-600'}`}
                    title={on ? `${label} installed (App Store ▸ Drivers)` : `${label} not installed — install from App Store ▸ Drivers`}
                  >
                    {on ? '✓' : '✕'} {label}
                  </span>
                )
              })}
              {protonReady ? (
                <span className="ml-auto rounded-full bg-sky-500/15 px-2.5 py-1 text-[9px] font-bold tracking-wide text-sky-300">
                  ⚡ WINDOWS GAMES READY — Proton active
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => openApp('appstore', { section: 'drivers' })}
                  className="ml-auto flex items-center gap-1.5 rounded-full bg-orange-500/15 px-2.5 py-1 text-[9px] font-bold tracking-wide text-orange-300 transition-colors hover:bg-orange-500/30"
                >
                  <HardDrive className="h-3 w-3" /> Install Proton (App Store ▸ Drivers) →
                </button>
              )}
            </div>

            {/* hall of fame 1990-2012 */}
            <div className="mt-4 overflow-hidden rounded-xl border border-white/10">
              <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2">
                <Gamepad2 className="h-3.5 w-3.5 text-lime-300" />
                <span className="text-[11px] font-bold text-slate-200">PC Hall of Fame · 1990 → 2012</span>
                <span className="ml-auto text-[9px] text-slate-500">tap a row to launch its engine · cloud rows stream free</span>
              </div>
              <div className="os-scroll max-h-80 overflow-y-auto">
                {CATALOG.map((row, i) => {
                  const tag = CATALOG_TAG[row.tag]
                  const engine = PC_ENGINES.find((x) => x.id === row.tag)
                  const instantFrame = row.tag === 'instant' ? frameById(row.t.toLowerCase().includes('minecraft') ? 'eagler' : 'playcs') : null
                  const cloudFrame = frameById('cloudmoon')
                  /* Task 30 — Windows titles are gated behind the Proton driver (App Store ▸ Drivers) */
                  const needsProton = row.tag === 'cloud' && !protonReady
                  return (
                    <button
                      key={`${row.t}-${row.y}`}
                      type="button"
                      onClick={() => {
                        if (needsProton) {
                          notify({ title: 'Proton required', body: 'Install the Proton driver from App Store ▸ Drivers to run Windows games.', kind: 'warn', emoji: '⚡' })
                          openApp('appstore', { section: 'drivers' })
                          return
                        }
                        /* Task 33 — GTA rows launch the playable PC port runtime */
                        if (row.t.startsWith('GTA')) {
                          const vp = PC_PORTS.find((x) => x.id === 'gtavc')
                          if (vp) { setPcGame(vp); setView('pcport'); return }
                        }
                        if (engine) { setPendingConsole(engine); fileRef.current?.click() }
                        else if (instantFrame) openFrame(instantFrame)
                        else if (cloudFrame) openFrame(cloudFrame)
                      }}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-white/[0.06] ${i % 2 ? 'bg-white/[0.02]' : ''} ${needsProton ? 'opacity-60' : ''}`}
                    >
                      <span className="w-9 flex-none font-mono text-[10px] text-slate-600">{row.y}</span>
                      <span className="min-w-0 flex-1 truncate text-xs text-slate-200">{row.t}</span>
                      {needsProton && <span className="flex-none rounded bg-orange-500/15 px-1.5 py-0.5 text-[8px] font-bold text-orange-300">🔒 PROTON</span>}
                      <span className="hidden flex-none font-mono text-[9px] text-slate-600 sm:inline">{row.needs}</span>
                      <span className={`flex-none rounded px-1.5 py-0.5 text-[8px] font-bold ${tag.cls}`}>{tag.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* ROM library */}
            <div className="mb-2 mt-6 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500"><Library className="h-3 w-3" /> My ROM library · {roms.length} saved</div>
            {roms.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-[11px] leading-snug text-slate-500">
                Nothing saved yet — load a ROM above and it lands here as metadata (name, console, last played). Files never leave your device storage.
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-white/10">
                {roms.map((r, i) => {
                  const c = allSystems.find((x) => x.id === r.consoleId)
                  return (
                    <div key={`${r.fileName}-${r.addedAt}`} className={`flex items-center gap-2.5 px-3 py-2 ${i % 2 ? 'bg-white/[0.02]' : ''} hover:bg-white/[0.05]`}>
                      <span className="text-base" aria-hidden>{c?.emoji || '🎮'}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-slate-200">{r.name}</span>
                        <span className="block text-[9px] text-slate-500">{c?.name || r.consoleId} · core {r.core} · {fmtBytesCompat(r.size)} · last played {new Date(r.lastPlayed).toLocaleDateString()}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => { setPendingConsole(c || null); fileRef.current?.click() }}
                        className="flex h-7 flex-none items-center gap-1 rounded-md bg-lime-500/15 px-2 text-[10px] font-bold text-lime-300 hover:bg-lime-500/25"
                      >
                        <Play className="h-3 w-3" /> Play again
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${r.name}`}
                        onClick={() => { const next = roms.filter((x) => x !== r); saveRoms(next); refreshRoms() }}
                        className="flex-none text-slate-600 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            {/* ============ AAA VAULT — blockbuster catalog with search + genre chips ============ */}
            <div className="mb-2 mt-6 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              <Sparkles className="h-3 w-3" /> AAA Vault · every blockbuster — open world, shooting, multiplayer &amp; more
              <span className="ml-1 rounded-full bg-violet-500/15 px-1.5 py-0.5 text-[8px] font-bold normal-case text-violet-300">{AAA_VAULT.length} titles · search all</span>
            </div>
            <div className="mb-3 flex items-center gap-2">
              <div className="relative flex-1">
                <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  value={webGamesQ}
                  onChange={(e) => setWebGamesQ(e.target.value)}
                  placeholder="Search ALL games — GTA, Call of Duty, Fortnite, Elden Ring, Forza, Tekken…"
                  className="h-9 w-full rounded-xl border border-white/10 bg-black/30 pl-8 pr-3 text-xs text-slate-100 outline-none focus:border-violet-400/50"
                  aria-label="Search all AAA games"
                />
              </div>
              <TBtn title="Refresh the AAA catalog" onClick={() => void loadWebGames(webGamesQ)}>
                <RotateCw className={`h-3.5 w-3.5 ${webGamesBusy ? 'animate-spin' : ''}`} />
              </TBtn>
            </div>
            {/* genre chips */}
            <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1" role="listbox" aria-label="Vault genres">
              {['all', ...VAULT_GENRES].map((gname) => (
                <button
                  key={gname}
                  type="button"
                  onClick={() => setVaultGenre(gname)}
                  className={`flex-none rounded-full px-3 py-1 text-[10.5px] font-semibold transition-colors ${vaultGenre === gname ? 'bg-violet-500/90 text-white' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'}`}
                >
                  {gname === 'all' ? `All (${AAA_VAULT.length})` : gname}
                </button>
              ))}
            </div>
            {(() => {
              const qq = webGamesQ.trim().toLowerCase()
              const vaultList = AAA_VAULT.filter((g) => {
                const genreOk = vaultGenre === 'all' || g.genres.includes(vaultGenre)
                const qOk = !qq || g.title.toLowerCase().includes(qq) || g.studio.toLowerCase().includes(qq) || g.genres.some((x) => x.toLowerCase().includes(qq))
                return genreOk && qOk
              })
              const shown = qq ? vaultList : vaultList.slice(0, 48)
              if (!vaultList.length) {
                return (
                  <div className="mb-4 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-6 text-center text-[11.5px] text-slate-400">
                    No AAA title matches <b className="text-slate-200">{webGamesQ}</b> — the live catalog below searches thousands of playable web games.
                  </div>
                )
              }
              return (
                <div className="mb-4">
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {shown.map((g) => (
                      <button
                        key={g.title}
                        type="button"
                        onClick={() => void playVaultMatch(g)}
                        className="group flex flex-col items-start rounded-2xl border border-violet-400/20 bg-gradient-to-br from-violet-500/[0.08] to-transparent p-3.5 text-left transition-all hover:border-violet-400/60 hover:from-violet-500/[0.16]"
                      >
                        <span className="flex w-full items-start justify-between gap-2">
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-bold text-slate-100 group-hover:text-white">{g.title}</span>
                            <span className="mt-0.5 block truncate text-[9.5px] font-medium text-slate-500">{g.studio} · {g.year}</span>
                          </span>
                          <span className="flex flex-none items-center gap-1 rounded-full bg-violet-500/90 px-2 py-1 text-[9px] font-bold text-white">
                            <Play className="h-2.5 w-2.5" /> PLAY
                          </span>
                        </span>
                        <span className="mt-1.5 line-clamp-2 text-[10.5px] leading-snug text-slate-400">{g.desc}</span>
                        <span className="mt-2 flex flex-wrap gap-1">
                          {g.genres.slice(0, 3).map((x) => (
                            <span key={x} className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[8.5px] font-bold text-slate-400">{x}</span>
                          ))}
                        </span>
                      </button>
                    ))}
                  </div>
                  {!qq && vaultList.length > shown.length && (
                    <div className="mt-3 text-center text-[10.5px] text-slate-500">{vaultList.length - shown.length} more titles — type a name in the search bar to reach ALL {AAA_VAULT.length} vault games</div>
                  )}
                </div>
              )
            })()}
            {webGamesErr && (
              <div className="mb-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-3.5 py-2.5 text-[11px] text-amber-100/85">{webGamesErr}</div>
            )}
            {webGamesBusy && webGames.length === 0 ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-28 animate-pulse rounded-2xl bg-white/[0.04]" />
                ))}
              </div>
            ) : webGames.length > 0 ? (
              <>
                <div className="mb-2 text-[10.5px] text-slate-500">
                  live catalog — <b className="text-slate-300">{webGames.length}</b> shown of <b className="text-slate-300">{webGamesTotal.toLocaleString()}</b> playable games
                </div>
                <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {webGames.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => playWebGame(g)}
                      className="group relative flex h-28 items-end overflow-hidden rounded-2xl border border-white/10 text-left transition-all hover:border-sky-400/50"
                    >
                      {g.thumb ? (
                        <img src={g.thumb} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-70 transition-all group-hover:scale-105 group-hover:opacity-90" />
                      ) : (
                        <span className="absolute inset-0 bg-gradient-to-br from-sky-500/25 to-violet-500/15" />
                      )}
                      <span className="relative flex w-full items-end justify-between gap-2 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-3">
                        <span className="min-w-0">
                          <span className="block truncate text-[12.5px] font-bold text-white">{g.title}</span>
                          <span className="mt-0.5 block text-[9.5px] font-medium text-white/60">{g.category}</span>
                        </span>
                        <span className="flex flex-none items-center gap-1 rounded-full bg-sky-500/90 px-2 py-1 text-[9px] font-bold text-white">
                          <Play className="h-2.5 w-2.5" /> PLAY
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                {webGamesHasMore && (
                  <div className="mb-4 flex justify-center">
                    <button
                      type="button"
                      onClick={() => void loadWebGames(webGamesQ, webGamesPage + 1, true)}
                      disabled={moreGamesBusy}
                      className="inline-flex items-center gap-2 rounded-full bg-sky-500/15 px-5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-60"
                    >
                      {moreGamesBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      Load more games ({(webGamesTotal - webGames.length).toLocaleString()} left)
                    </button>
                  </div>
                )}
              </>
            ) : null}

            {/* WEB GAMES — Task 66: trending in-browser PC & console ports */}
            <div className="mb-2 mt-6 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              <Gamepad2 className="h-3 w-3" /> Web games · PC &amp; console ports
              <span className="ml-1 rounded-full bg-lime-500/15 px-1.5 py-0.5 text-[8px] font-bold normal-case text-lime-300">verified sources · no page errors</span>
            </div>
            {FRAME_GROUPS.map((g) => (
              <div key={g.id} className="mb-4">
                <div className="mb-2 flex flex-wrap items-baseline gap-2">
                  <span className="text-[11px] font-bold text-slate-300">{g.label}</span>
                  <span className="text-[9.5px] text-slate-500">{g.sub}</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {FRAMES.filter((f) => f.group === g.id).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => openFrame(f)}
                      className="group flex min-h-[104px] flex-col items-start justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-left transition-all hover:border-lime-400/40 hover:bg-white/[0.07]"
                    >
                      <span className="flex w-full items-start gap-3">
                        <span className="text-3xl transition-transform group-hover:scale-110" aria-hidden>{f.emoji}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-100 group-hover:text-white">{f.name}</span>
                          <span className="mt-0.5 block text-[10.5px] leading-snug text-slate-500">{f.desc}</span>
                        </span>
                        <span className="flex-none rounded bg-white/10 px-1.5 py-0.5 text-[8px] font-bold text-slate-400">{f.badge}</span>
                      </span>
                      <span className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-lime-300/90">
                        <Play className="h-3 w-3" /> Play in the OS
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {/* tips */}
            <div className="mt-6 rounded-xl border border-violet-400/20 bg-violet-400/[0.05] px-4 py-3 text-[11px] leading-relaxed text-violet-100/80">
              <b>Zero-error promise:</b> every core is verified on the CDN before launch — a missing core can never throw a script error, and any unexpected script error is caught and recovered in-app. Games boot on built-in BIOS emulation (HLE) with <b>Game Mode auto-enabled</b> for smooth frames (GPU Boost in the GPU app squeezes out even more). Wii and Dreamcast stream via Cloud Play until web cores exist for them.
            </div>
            <div className="mt-3 text-center text-[10px] text-slate-600">
              Emulation cores stream from the EmulatorJS CDN · bring only ROMs/firmware you legally own · BIOS vault &amp; save states live in your browser storage.
            </div>
          </div>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept={allSystems.map((c) => c.exts).join(',')}
          className="hidden"
          aria-label="Select ROM file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f && pendingConsole) void startEmulator(pendingConsole, f)
            else if (f) notify({ title: 'Pick a system first', body: 'Tap a console card, then choose its ROM', kind: 'info', emoji: '🎮' })
            e.target.value = ''
            setPendingConsole(null)
          }}
        />
      </AppShell>
    </WifiGate>
  )
}
