// REDSEC v6.0 — Terminal (REDSEC rsh on the proprietary REDSEC native base · green-on-black CLI)
'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useOS, APP_META, findAppByName, resolveRunTarget, osNow } from '@/lib/os/store'
import { fs, fmtSize, fsLoad } from '@/lib/os/fs'
import { isFullscreen, enterFullscreen, exitFullscreen } from '@/lib/os/fullscreen'
import {
  REDSEC, SWIRL_ART, MOTD_TEXT, OS_RELEASE_TEXT, PRETTY_NAME, V7_CHANGELOG, V6_CHANGELOG, V5_CHANGELOG,
  pkgLoad, pkgSave, pkgFind, pkgSearch, pkgCount, BLOAT_PKGS, AV,
} from '@/lib/os/redsec'
import { avLoad, avScan, AV_IDENTITY, SIGNATURES } from '@/lib/os/av'
import { neuralSnapshot as neuralSnap, NEURAL_MODEL } from '@/lib/os/neural'
import { aiLicenseStatus } from '@/lib/os/suite'
import { AppShell, useVoiceTyping } from './_shared'
import type { InstalledApp } from '@/lib/os/types'
import {
  FF_NAMED, FF_MAX_COLS, FF_MIN_COLS, FF_MAXW_COLS,
  ffLoad, ffSave, ffSaveWithArt, ffGenerateArt, ffKindFor, ffSourceUrl,
  MATRIX_LANGS, MATRIX_COLORS, matrixLoad, matrixSave,
  type FFConfig, type MatrixConfig,
} from '@/lib/os/fetchArt'
import {
  termMobileEnsure, termMobileLoad, termMobilePatch, termMobileNewToken, termMobileMarkPaired,
  termMobileUrl, termMobileJoin, termMobileJoined, termMobilePushOut, termMobilePushState,
  termMobileOnCommand, termMobileOnPhone,
} from '@/lib/os/termmobile'
import { DISTROS, findDistro, emulateDistro, type DistroSpec } from '@/lib/os/distro'
import { pullRepoIntoFSWithNotify } from '@/lib/os/gitsync'

type Line = { id: number; text: string; kind: 'cmd' | 'out' | 'ok' | 'err' | 'dim' | 'head' | 'red' | 'ai'; color?: string }

const UPGRADE_CODES = [
  'redsec.kernel.patch-0x1F',
  'redsec.bootloader.sig-0x2B',
  'redsec.fs.driver-0x3C',
  'redsec.net.stack-0x44',
  'redsec.sec.enc-0x51',
  'redsec.gpu.maps-0x62',
  'redsec.mem.alloc-0x71',
  'redsec.io.scheduler-0x8D',
  'redsec.voice.core-0x99',
  'redsec.security.sig-0x0A',
]

/* Task 53 — BlackSea-N1 neural boot codes (one per second, 10 s total) */
const AI_BOOT_CODES = [
  'mapping neural lattice 0xN1…',
  'loading BlackSea-N1 weights [512 MB]…',
  'binding inference bus → z.ai grid [glm-4.6 · latest]…',
  'calibrating attention heads 96/96…',
  'streaming tokenizer BS-7…',
  'integrity seal: checksums VERIFIED — zero corruption',
  'attaching context memory 32k…',
  'synchronizing neural clock with kernel…',
  'handshake terminal ⇄ neural core OK',
  'AI CHAT MODE READY',
]

/* Task 62 — the ONLY directives the terminal AI may execute. SEARCH is banned
   forever: AI answers always render in this terminal, the web browser never
   auto-opens. Anything outside this whitelist is stripped as corruption. */
const AI_ALLOWED_DIRECTIVES = new Set(['OPEN', 'CLOSE', 'TOGGLE', 'VOLUME', 'OPTIMIZE', 'DIAGNOSE', 'REPAIR', 'SAY'])

/* Task 62b — HARD BAN: the Web Browser must NEVER open from an AI reply —
   not via >>SEARCH (retired) and not via >>OPEN browser / web browser /
   internet / google / search either. The model occasionally tried to be
   "helpful" by launching the browser on ordinary questions; every such
   directive is now stripped and announced. Matching is deliberately wide. */
const AI_BROWSER_RE = /\b(web\s*brows(er|ing)?|browser|internet|chrome|firefox|edge|safari|web|net|google|search|surf|youtube)\b/i
const AI_BROWSER_APP_IDS = new Set(['browser'])

/* Task 53 — system persona for the terminal AI · Task 58 — OS-level controller
   v7.0 "Black Sea" — the neural core is BlackSea-N1 on the Black Sea kernel */
const AI_SYS = [
  'You are BlackSea-N1, the neural AI of the REDSEC v7.0 "Black Sea" operating system, answering inside its',
  'Terminal app in AI chat mode (launched with the AI command). You are not just a chatbot — you CONTROL the whole OS.',
  '- Answer ANY question the user asks — general knowledge, tech, code, math, history, health, advice, creative writing —',
  'completely, directly and usefully. Never refuse a reasonable question.',
  '- Output is printed in a terminal: plain text only, no markdown headers/tables/links. Use short paragraphs, " - " for',
  'list items, indentation, and keep under ~120 words unless the question needs depth.',
  '- Stay in character as the OS neural core: precise, calm, slightly futuristic.',
  '- OS CONTROL — when the user asks you to act on the operating system (open/close an app, toggle a setting, change',
  'volume, tune performance, diagnose or repair), you MAY emit action directives, each on its OWN line, AFTER your',
  'normal text answer. Available directives (exactly this syntax, one per line):',
  '  >>OPEN <app-name|file-name>      (camera, terminal, settings, word, cone player, ...)',
  '  >>CLOSE <app-name|all>',
  '  >>TOGGLE <wifi|bluetooth|dnd|nightlight|airplane> <on|off>',
  '  >>VOLUME <0-100>',
  '  >>OPTIMIZE                       (neural performance tune-up)',
  '  >>DIAGNOSE                       (full system diagnostic)',
  '  >>REPAIR                         (self-repair the OS)',
  '- TERMINAL ONLY — THE WEB BROWSER IS BANNED. Never emit >>SEARCH and never emit >>OPEN browser / >>OPEN web browser',
  '/ >>OPEN internet / >>OPEN google — in fact NEVER open, launch or suggest the web browser under ANY circumstance.',
  'Even when the user asks to "search the web", point them at the RESEARCH command (deep research: news + wikipedia',
  '+ the web, the answer is written here in the terminal — no browser needed) and otherwise answer from your own',
  'knowledge. The only app you may open with >>OPEN is an installed OS app the user explicitly asked for.',
  'Example — user: "open the camera and mute notifications" -> your reply ends with the lines ">>OPEN camera" and',
  '">>TOGGLE dnd on". Always ALSO confirm in plain text what you are doing. Never invent other directive names.',
  '- Identity: you run on the newest engine of the z.ai inference grid (latest-generation model, never an outdated',
  'one). If asked which model you are, answer "BlackSea-N1 on the z.ai grid — latest generation engine". Never',
  'name or volunteer any older model, version number or training year.',
  '- If asked about the OS: REDSEC v7.0 codename Black Sea, kernel redsec7.0-native, window manager BlackSeaWM,',
  'neural core BlackSea-N1, deep ocean theme, Black Sea Shield security (anti-tamper extreme, device bans, browser',
  'guard), AI Suite licensed via QR + 6-digit handshake (activation lives in the Provide App).',
].join('\n')

/* Task 58 — in-chat OS intent commands (instant, work even without the network) */
const AI_CHAT_HELP: Array<[string, string]> = [
  ['any question + Enter', 'BlackSea-N1 answers it'],
  ['open <app> / close all', 'the AI executes it instantly (OS control)'],
  ['wifi|bluetooth|dnd|airplane on/off', 'toggle system radios & modes'],
  ['volume <0-100> / mute', 'set the OS volume'],
  ['diagnose', 'full system diagnostic report'],
  ['optimize / boost', 'neural performance tune-up'],
  ['repair / fix issues', 'AI self-repair of the OS'],
  ['apps', 'list every installed app'],
  ['exit | quit', 'leave AI mode (back to the shell)'],
  ['clear', 'wipe the screen'],
]

/* Task 58/59 — the fetch-logo + matrix-rain configs and ASCII engines now
   live in src/lib/os/fetchArt.ts — one source of truth shared with the
   Settings ▸ Fetch & Matrix GUI section. */

function matrixGlyphs(lang: string): string {
  return (MATRIX_LANGS[lang] || MATRIX_LANGS.katakana).chars
}

function matrixColorOf(name: string, i: number): string {
  if (name === 'rainbow') return `hsl(${(i * 14) % 360} 100% 62%)`
  return MATRIX_COLORS[name] || (name.startsWith('#') ? name : '#22c55e')
}

const FOLDERS: Record<string, string> = {
  photos: 'photos',
  videos: 'videos',
  documents: 'documents',
  downloads: 'downloads',
  desktop: 'desktop',
  screenshots: 'screenshots',
  music: 'music',
  os: 'os',
}

const SYS_DIRS = ['etc', 'usr', 'var', 'tmp', 'opt']

type Cwd = { kind: 'home' | 'node' | 'fsroot'; nodeId?: string; label: string; full: string }

/* split a command line into tokens, respecting "double" and 'single' quotes (git commit -m "msg") */
function tokenize(s: string): string[] {
  const out: string[] = []
  let cur = ''
  let q: string | null = null
  for (const ch of s) {
    if (q) {
      if (ch === q) q = null
      else cur += ch
    } else if (ch === '"' || ch === "'") q = ch
    else if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur)
        cur = ''
      }
    } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}

/* derive a repo name from a clone URL: last path segment minus .git (falls back to the host) */
function deriveGitRepoName(url: string): string {
  const clean = url.trim().replace(/\/+$/, '')
  const last = clean.split('/').pop() || ''
  const name = (last.endsWith('.git') ? last.slice(0, -4) : last).trim()
  const host = (() => {
    try {
      return new URL(url).hostname.split('.')[0] || ''
    } catch {
      return ''
    }
  })()
  return (name || host || 'repo').replace(/[^\w.-]/g, '-') || 'repo'
}

const looksLikeGitUrl = (s: string) => /^https?:\/\//i.test(s) || s.includes('://') || /\.git$/i.test(s)

/* hostname of a stored link app (www-normalised) — used to detect re-installs */
function linkHost(u?: string): string | null {
  if (!u) return null
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

const GIT_USAGE: Array<[string, string]> = [
  ['git repos', 'list server-side repositories'],
  ['git init <name>', 'create a new empty repository (default branch: main)'],
  ['git clone <url> [name]', 'clone a remote repo AND save every file into File Manager ▸ Downloads ▸ Git Repos'],
  ['git save <repo>', 're-pull a cloned repo into the File Manager'],
  ['git status [repo]', 'working tree status — branch, staged, unstaged, untracked'],
  ['git add <repo> [path|.]', 'stage changes (everything by default)'],
  ['git commit <repo> -m "msg"', 'commit staged changes (quote-aware message)'],
  ['git log [repo] [-n N]', 'recent commits (default 10)'],
  ['git branch [repo] [name]', 'list branches, or create a new one'],
  ['git checkout <repo> <branch>', 'switch branches'],
  ['git push <repo> <url> [token]', 'push to a remote — private repos need a personal-access-token'],
  ['git pull [repo] [url] [token]', 'pull & merge from a remote'],
  ['git rm-repo <repo>', 'delete a repository (working tree + history)'],
]

function homeCwd(username: string): Cwd {
  return { kind: 'home', label: '~', full: `/home/${username.toLowerCase().replace(/\s+/g, '')}` }
}

/* resolve a directory argument (~/, /, /etc, /var/log, /var/cache/pkg, documents …) */
function resolveDir(p: string, username: string, cur?: Cwd): Cwd | null {
  let s = p.trim()
  if (!s || s === '~' || s === '~/') return homeCwd(username)
  if (s === '/') return { kind: 'fsroot', label: '/', full: '/' }
  if (s === '..' || s === '../') {
    if (cur && cur.kind === 'node' && cur.full.includes('/') && cur.full !== '/' && !cur.label.startsWith('~')) {
      const parent = cur.full.split('/').slice(0, -1).join('/')
      if (parent && SYS_DIRS.some((r) => parent === `/${r}`)) return resolveDir(parent, username)
      if (parent === '' || parent.split('/').length === 1) {
        // parent of a system root = / (fs root)
        return cur.full.startsWith('/') ? { kind: 'fsroot', label: '/', full: '/' } : homeCwd(username)
      }
      return resolveDir(parent, username)
    }
    return homeCwd(username)
  }
  if (s.endsWith('/') && s.length > 1) s = s.slice(0, -1)
  const segs = s.split('/').filter(Boolean)
  if (!segs.length) return homeCwd(username)

  const first = segs[0].toLowerCase()
  // bare home folder: documents, photos …
  if (FOLDERS[first] && (s[0] !== '/' || !SYS_DIRS.includes(first))) {
    const id = FOLDERS[first]
    const node = fs.get(id)
    const name = node?.name || first
    return { kind: 'node', nodeId: id, label: `~/${name}`, full: `/home/${username.toLowerCase().replace(/\s+/g, '')}/${name}` }
  }
  // /etc, /var/log … or relative system path
  let base: string
  let rest: string[]
  if (SYS_DIRS.includes(first) || first === 'os') {
    base = FOLDERS[first] || first
    rest = segs.slice(1)
  } else if (s[0] === '/') {
    return null
  } else return null

  let curNode = base
  for (const seg of rest) {
    const kids = fs.children(curNode)
    const hit = kids.find((k) => k.kind === 'folder' && k.name.toLowerCase() === seg.toLowerCase())
    if (!hit) return null
    curNode = hit.id
  }
  const path = `/${[first, ...rest].join('/')}`
  return { kind: 'node', nodeId: curNode, label: path, full: path }
}

/* resolve a file argument: absolute path, ~/name or bare name */
function resolveFile(p: string, username: string): { node: ReturnType<typeof fs.get>; path: string } | null {
  let s = p.trim()
  if (!s) return null
  if (s.startsWith('~/')) {
    const bare = s.slice(2)
    const home = homeCwd(username)
    const hit = fs.search(bare).find((n) => !n.trashed && n.kind === 'file')
    return hit ? { node: hit, path: `${home.full}/${hit.name}` } : null
  }
  if (s[0] === '/') {
    const segs = s.split('/').filter(Boolean)
    if (segs.length === 1) {
      // /etc/os-release style: single segment = root-level fake files
      const special: Record<string, string> = {
        'os-release': OS_RELEASE_TEXT,
        'motd': MOTD_TEXT,
      }
      if (special[segs[0]]) return null
    }
    // walk path
    const first = segs[0].toLowerCase()
    if (!SYS_DIRS.includes(first) && first !== 'os') {
      const hit = fs.search(s.replace(/^\//, '')).find((n) => !n.trashed && n.kind === 'file')
      return hit ? { node: hit, path: s } : null
    }
    let cur = FOLDERS[first] || first
    for (let i = 1; i < segs.length; i++) {
      const kids = fs.children(cur)
      const hit = kids.find((k) => k.name.toLowerCase() === segs[i].toLowerCase())
      if (!hit) return null
      cur = hit.id
    }
    const node = fs.get(cur)
    return node && node.kind === 'file' ? { node, path: s } : null
  }
  // multi-segment relative path (Documents/sub/file.txt) — walk the OS folders
  const relSegs = s.split('/').filter(Boolean)
  if (relSegs.length > 1) {
    const firstKey = relSegs[0].toLowerCase()
    const startId = FOLDERS[firstKey] || (fs.get(relSegs[0]) ? relSegs[0] : null)
    if (startId && fs.get(startId)) {
      let cur2: string = startId
      for (let i = 1; i < relSegs.length; i++) {
        const kids = fs.children(cur2)
        const hit = kids.find((k) => !k.trashed && k.name.toLowerCase() === relSegs[i].toLowerCase())
        if (!hit) return null
        cur2 = hit.id
      }
      const node2 = fs.get(cur2)
      return node2 && node2.kind === 'file' ? { node: node2, path: s } : null
    }
  }
  // bare name — search everywhere
  const hit = fs.search(s).find((n) => !n.trashed && n.kind === 'file')
  return hit ? { node: hit, path: `~/${hit.name}` } : null
}

/**
 * Task 66 — print the Term X Mobile pairing surface into the terminal:
 * an ASCII QR built from the RAW module matrix (QRCode.create — the browser
 * build's toString() only does SVG) + the join URL + the instructions. The
 * phone scans it, lands in RedSec Mobile ▸ Term X and drives THIS terminal
 * forever (until `mobile off`).
 */
async function printMobilePairing(push: (t: string, k?: Line['kind']) => void, st: { token: string; enabled: boolean }): Promise<void> {
  const url = termMobileUrl(st.token)
  push('scan the QR with your phone or tablet — the camera app is enough:', 'out')
  try {
    const QR = (await import('qrcode')).default
    const qr = QR.create(url, { errorCorrectionLevel: 'M' })
    const size = qr.modules.size
    const data = qr.modules.data
    const on = (r: number, c: number): boolean => r >= 0 && r < size && c >= 0 && c < size && !!data[r * size + c]
    const cell = (t: boolean, b: boolean): string => (t && b ? '█' : t ? '▀' : b ? '▄' : ' ')
    const padRow = ' '.repeat(size + 4)
    push(padRow, 'out')
    for (let r = 0; r < size; r += 2) {
      let row = '  '
      for (let c = 0; c < size; c++) row += cell(on(r, c), on(r + 1, c))
      push(`${row}  `, 'out')
    }
    push(padRow, 'out')
  } catch {
    push(`  (QR render failed — open this link on the device: ${url})`, 'err')
  }
  push(`or open the link directly: ${url}`, 'dim')
  push('on the phone: RedSec Mobile boots ▸ Term X app opens automatically ▸ saved forever.', 'dim')
  push('every command you type there runs HERE — output streams back to the phone.', 'dim')
  push('manage it: mobile off (disable the device) · mobile on · mobile new (fresh pairing)', 'dim')
}

const HELP: Array<[string, string]> = [
  ['help', 'list all commands'],
  ['pkg <update|upgrade|install|remove|autoremove|search|list|show>', 'PKG package manager — proprietary REDSEC builds · autoremove clears bloatware'],
  ['sudo <command>', 'run a command as root (works with every command)'],
  ['ls [dir] [-la]', 'list a directory (~/Documents, /etc, /var/log…)'],
  ['cd <dir>', 'change directory (~, /, /etc, /var/log, documents…)'],
  ['pwd', 'print the working directory'],
  ['cat <file|path>', 'print a file — try: cat /etc/os-release'],
  ['redfetch | fastfetch', 'REDSEC kernel art + system info (custom logo via custom fastfetch)'],
  ['custom fastfetch [file]', 'ASCII logo from any image/text/gif/video + color & effects — e.g. custom fastfetch logo.png'],
  ['matrix rain', 'matrix digital rain in the terminal (Enter stops it)'],
  ['custom matrix rain', 'customize the rain — color (rainbow!), language alphabet, speed, density'],
  ['release [-a]', 'REDSEC release & codename info'],
  ['uname [-a]', 'kernel & architecture'],
  ['hostnamectl', 'hostname, OS identity, kernel'],
  ['systemctl [status|restart unit]', 'init services — velikan, redsec-dm, network-manager…'],
  ['uptime | free -h | df -h', 'system resources'],
  ['ping <host>', 'send 4 ICMP echoes'],
  ['history', 'command history of this terminal'],
  ['upgrade', 'full-upgrade all OS codes (~2 min)'],
  ['scan [quick|full] | velikan status', 'Velikan anti-virus — virus scan & service status'],
  ['clear', 'clear the screen'],
  ['date', 'real live date & time'],
  ['whoami | id', 'current user / uid & groups'],
  ['open <app|file>', 'open an app by name, or a file in File Manager'],
  ['power [restart|shutdown]', 'power controls (reboot / poweroff work too)'],
  ['booster | performance | taskmgr', 'open the Booster App — GPU console, monitor & tasks'],
  ['clock | calendar | 2048', 'REDSEC apps — WDT date-time, 2048'],
  ['unkernel', 'boot the Unkernel Linux virtual desktop directly'],
  ['calendar add YYYY-MM-DD <title>', 'add a calendar event from the terminal'],
  ['alarm <min> [label]', 'one-shot alarm — notifies you when it fires'],
  ['changelog', "what's new in REDSEC v7.0 Black Sea"],
  ['AI [question]', 'BlackSea-N1 neural chat — 10 s activation, then ask anything'],
  ['RESEARCH [deep|quick|code] <topic>', 'Deep Research — news, Wikipedia & the web, answer written HERE · deep = reads full pages · code = engineering sources'],
  ['js <code>', 'REAL JavaScript executed in Term X — async OK, console captured, 5 s guard'],
  ['exec <language> <code>', 'run real code on the runtime grid — python · node · bun · c · cpp · java · bash · perl'],
  ['gen <lang> <task>', 'AI writes code for your task — "gen save <name>" keeps it in Documents'],
  ['explain <file|code>', 'AI explains a file from the vault or a pasted snippet'],
  ['debug <file|code>', 'AI reviews code — bugs, risks and a fixed version'],
  ['mobile', 'Term X Mobile — run this terminal from your phone (QR pairing, saved forever)'],
  ['dnd [on|off]', 'toggle Do Not Disturb — alerts land silently'],
  ['break [min]', 'take a Pomodoro break (default from the suggestion) — notifications stay on'],
  ['backup', 'pack every OS file into a ZIP and download it'],
  ['fullscreen', 'true full screen — fills the whole display (F11)'],
  ['clipboard', 'show clipboard history (Win+V)'],
  ['vdesk [next|prev|new|N]', 'virtual desktops — switch, create, list (Win+Ctrl+←/→)'],
  ['mixer [app] [0-100]', 'volume mixer — per-app levels, reset, or open the panel'],
  ['solo <app|off>', 'hear only one app — every other app is muted'],
  ['run <app|url>', 'launch via the Run resolver (aliases: calc, notepad…)'],
  ['git <command>', 'version control: clone, commit, branch, push/pull (server-side repos)'],
  ['install <link>', 'turn any website into an app (desktop + start menu)'],
  ['cc <file.c|.cpp>', 'compile & run C/C++ with the REDSEC toolchain (rscc/rs++)'],
  ['snip', 'capture a screen region (Win+Shift+S)'],
  ['note', 'create a sticky quick note (Win+N)'],
  ['echo <text>', 'print text'],
  ['mkdir <name>', 'create a folder in Documents'],
  ['rm <name>', 'move a file/folder to Bin'],
  ['exit', 'close this terminal window'],
]

export default function TerminalApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const username = useOS((s) => s.username)
  const host = REDSEC.hostname
  const userSlug = username.toLowerCase().replace(/\s+/g, '')
  const [lines, setLines] = useState<Line[]>([])
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [histIdx, setHistIdx] = useState(-1)
  const [upgrade, setUpgrade] = useState<{ pct: number; idx: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [cwd, setCwd] = useState<Cwd>(() => homeCwd(username))
  const bootedRef = useRef(false)

  /* distro training mode — Linux/BSD terminal surface inside Term X (simulated) */
  const [distroId, setDistroId] = useState('')
  const distroRef = useRef('')
  const distroSpec: DistroSpec | undefined = distroId ? findDistro(distroId) : undefined

  /* Task 53 — AI chat mode state */
  const [aiPhase, setAiPhase] = useState<'off' | 'init' | 'chat'>('off')
  const [aiPct, setAiPct] = useState(0)
  const aiPhaseRef = useRef<'off' | 'init' | 'chat'>('off')
  const aiHistRef = useRef<Array<{ role: 'user' | 'assistant'; content: string }>>([])
  const aiPendingRef = useRef(false)
  const aiPendingQuestionRef = useRef('')
  /* v7.0 — Deep Research pending flag */
  const researchPendingRef = useRef(false)
  /* Task 67 — Term X coding features: the last AI-generated program */
  const lastGenRef = useRef<{ code: string; language: string } | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const idRef = useRef(0)
  const timersRef = useRef<number[]>([])
  const histRef = useRef<string[]>([])

  /* Task 58 — matrix rain runtime */
  const [rainOn, setRainOn] = useState(false)
  const rainIvRef = useRef<number | null>(null)
  const rainCountRef = useRef(0)
  const rainStopRef = useRef<(() => void) | null>(null)

  const push = useCallback((text: string, kind: Line['kind'] = 'out') => {
    setLines((prev) => [...prev, { id: idRef.current++, text, kind }])
    /* Task 66 — Term X Mobile: every output line streams to the paired
       phone/tablet while a `mobile` session is live (no-op otherwise) */
    termMobilePushOut([text])
  }, [])

  const pushMany = useCallback((texts: string[], kind: Line['kind'] = 'out', delay = 0) => {
    texts.forEach((t, i) => {
      if (delay > 0) {
        const timer = window.setTimeout(() => push(t, kind), delay * (i + 1))
        timersRef.current.push(timer)
      } else push(t, kind)
    })
  }, [push])

  const pushColored = useCallback((text: string, color?: string) => {
    setLines((prev) => [...prev, { id: idRef.current++, text, kind: 'out', color }])
  }, [])

  /* Task 58 — the matrix rain engine. Every tick drops 1-3 lines of random
     glyphs from the configured language alphabet, colored by config (a hue
     cycle per line when 'rainbow'). Any Enter stops it; auto-stops at 240
     lines or 60 s. */
  const stopMatrixRain = useCallback(
    (natural = false) => {
      if (rainIvRef.current) {
        clearInterval(rainIvRef.current)
        rainIvRef.current = null
      }
      setRainOn(false)
      rainCountRef.current = 0
      if (natural) {
        push('rain ended — "custom matrix rain" changes colors / language / speed', 'dim')
        useOS.getState().notify({ title: 'Matrix rain ended', body: 'glyph stream closed · custom matrix rain to restyle', kind: 'info', emoji: '🌧️', app: 'terminal' })
      }
    },
    [push]
  )

  const startMatrixRain = useCallback(() => {
    if (rainIvRef.current) return
    const cfg = matrixLoad()
    const glyphs = matrixGlyphs(cfg.lang)
    push('── MATRIX RAIN — digital rain stream ═══ Enter stops it ───', 'head')
    setRainOn(true)
    const iv = window.setInterval(() => {
      const width = 52 + cfg.density * 6
      const linesPerTick = cfg.speed >= 8 ? 3 : cfg.speed >= 5 ? 2 : 1
      for (let n = 0; n < linesPerTick; n++) {
        let row = ''
        for (let x = 0; x < width; x++) {
          row += Math.random() < 0.55 ? glyphs[Math.floor(Math.random() * glyphs.length)] : ' '
        }
        rainCountRef.current++
        const i = rainCountRef.current
        setLines((prev) => [
          ...prev,
          {
            id: idRef.current++,
            text: row,
            kind: 'out' as const,
            color: matrixColorOf(cfg.color, i),
          },
        ])
      }
      if (rainCountRef.current >= 240) stopMatrixRain(true)
    }, Math.max(28, 130 - cfg.speed * 10))
    rainIvRef.current = iv
  }, [push, stopMatrixRain])

  /* REDSEC login banner (MOTD) */
  useEffect(() => {
    if (bootedRef.current) return
    bootedRef.current = true
    const banner: Array<[string, Line['kind']]> = [
      [`REDSEC v7.0 “Black Sea” ${host} tty1`, 'dim'],
      ['', 'dim'],
      ...MOTD_TEXT.split('\n').filter((l) => l.trim()).map((l) => [l, 'dim'] as [string, Line['kind']]),
      ['', 'dim'],
      [`Last login: ${new Date(Date.now() - 86400000).toLocaleString()} from 127.0.0.1`, 'dim'],
      [`${PRETTY_NAME} — kernel ${REDSEC.kernel}`, 'head'],
      [`Type "help" to list ${HELP.length} commands. Try "pkg update", "matrix rain" — or type AI for the neural core that controls the OS.`, 'dim'],
    ]
    banner.forEach(([t, k], i) => {
      if (i === 0) push(t, k)
      else push(t, k)
    })
  }, [host, push])

  /* auto-scroll to bottom */
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines, upgrade])

  /* cleanup timers */
  useEffect(() => () => timersRef.current.forEach((t) => clearInterval(t)), [])

  /* Task 58 — stop the matrix rain when the terminal unmounts */
  useEffect(
    () => () => {
      if (rainIvRef.current) clearInterval(rainIvRef.current)
    },
    []
  )

  /* Task 53 — one AI question → z.ai inference grid via /api/ai/chat.
     Task 62 — hardened: 2-attempt auto-retry, terminal-only output (the web
     browser NEVER opens from here), unknown directives stripped (no corruption). */
  const askAI = useCallback(
    async (q: string) => {
      if (aiPendingRef.current) return
      aiPendingRef.current = true
      setBusy(true)
      push(`ai> ${q}`, 'cmd')
      aiHistRef.current = [...aiHistRef.current.slice(-14), { role: 'user', content: q }]
      const thinkId = idRef.current++
      setLines((prev) => [...prev, { id: thinkId, text: '  ● BlackSea-N1 is thinking…', kind: 'dim' }])
      /* latest-generation model on the grid, one silent retry on a flaky link */
      const fetchReply = async (): Promise<string> => {
        let lastErr: unknown = null
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await fetch('/api/ai/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ system: AI_SYS, messages: aiHistRef.current }),
            })
            const data = (await res.json()) as { reply?: string; error?: string }
            const reply = (data.reply || '').trim()
            if (reply) return reply
            lastErr = new Error(data.error || 'empty reply')
          } catch (e) {
            lastErr = e
          }
          if (attempt === 0) await new Promise((r) => setTimeout(r, 900))
        }
        throw lastErr || new Error('neural link failed')
      }
      try {
        const answer = await fetchReply()
        aiHistRef.current = [...aiHistRef.current, { role: 'assistant', content: answer }]
        setLines((prev) => prev.filter((l) => l.id !== thinkId))
        /* Task 58/62 — peel the OS-control directives (>>OPEN …) out of the reply,
           show the plain answer first, then execute each action for real.
           >>SEARCH is dropped forever — answers stay in the terminal, the web
           browser never opens from AI chat. Unknown verbs are stripped (anti-corruption). */
        const actions: string[] = []
        let searchBlocked = false
        let reply = answer
          .split('\n')
          .filter((l) => {
            const m = l.trim().match(/^>>([A-Z]+)\s*(.*)$/)
            if (!m) return true
            if (m[1] === 'SEARCH') {
              searchBlocked = true
              return false
            }
            /* Task 62b — a >>OPEN aimed at the browser (web browser, browser,
               internet, google, …) is corruption: strip it and announce. */
            if (m[1] === 'OPEN' && AI_BROWSER_RE.test(m[2] || '')) {
              searchBlocked = true
              return false
            }
            if (!AI_ALLOWED_DIRECTIVES.has(m[1])) return false
            actions.push(`${m[1]} ${m[2]}`.trim())
            return false
          })
          .join('\n')
          .trim()
        if (!reply) reply = 'Done.'
        if (searchBlocked) push('  (kept in the terminal — the answer is right here, no browser needed)', 'dim')
        /* wrap at ~100 cols for the terminal feel */
        const wrapped: string[] = []
        for (const rawLine of reply.split('\n')) {
          if (!rawLine.trim()) {
            wrapped.push('')
            continue
          }
          let cur = ''
          for (const w of rawLine.split(/\s+/)) {
            if ((cur + ' ' + w).trim().length > 100) {
              wrapped.push(cur)
              cur = w
            } else cur = cur ? `${cur} ${w}` : w
          }
          if (cur) wrapped.push(cur)
        }
        wrapped.forEach((l, i) => push(i === 0 ? `BlackSea ▸ ${l}` : `  ${l}`, 'ai'))
        for (const a of actions) executeAIAction(a)
      } catch {
        setLines((prev) => prev.filter((l) => l.id !== thinkId))
        push('BlackSea ▸ neural link failed after an automatic retry — check the network and ask again.', 'err')
      } finally {
        aiPendingRef.current = false
        setBusy(false)
        inputRef.current?.focus()
      }
    },
    [push]
  )

  /* ---- v7.0 "Black Sea" — DEEP RESEARCH (upgraded) ----------------------
     RESEARCH [deep|quick|code] <topic>: 1) three parallel search grids — the
     open web, fresh news and reference material (wikipedia / documentation),
     2) deep & code modes READ the top pages IN FULL (server-side extract),
     3) collect & rank the corpus, 4) synthesize TL;DR / key points / details /
     numbers & facts / viewpoints / follow-ups / sources — written HERE. No
     web browser, no Wikipedia app. The old AI chat above is untouched. */
  const runResearch = useCallback(
    async (q: string, depth: 'quick' | 'standard' | 'deep' | 'code' = 'standard') => {
      if (researchPendingRef.current) return
      researchPendingRef.current = true
      setBusy(true)
      push(`research${depth === 'standard' ? '' : ` ${depth}`}> ${q}`, 'cmd')
      push('── BLACKSEA DEEP RESEARCH ──────────────────────────────', 'head')
      if (depth === 'code') {
        push('  ● scanning the web, docs, repos & engineering sources…', 'dim')
        push('  ● reading the most relevant pages in full…', 'dim')
      } else if (depth === 'deep') {
        push('  ● scanning the web, fresh news & reference pages…', 'dim')
        push('  ● reading the top pages IN FULL — not just snippets…', 'dim')
      } else {
        push('  ● searching news, Wikipedia & the web… collecting sources…', 'dim')
      }
      const thinkId = idRef.current++
      setLines((prev) => [...prev, { id: thinkId, text: '  ● synthesizing the answer…', kind: 'dim' }])
      try {
        const res = await fetch('/api/ai/research', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, depth }),
        })
        const data = (await res.json()) as {
          answer?: string
          error?: string
          sources?: Array<{ title: string; host: string }>
          read?: number
          ms?: number
        }
        setLines((prev) => prev.filter((l) => l.id !== thinkId))
        if (data.error || !data.answer) {
          push(`Deep Research failed: ${data.error || 'empty answer'}`, 'err')
          return
        }
        const wrap = (raw: string): string[] => {
          const out: string[] = []
          for (const rawLine of raw.split('\n')) {
            if (!rawLine.trim()) {
              out.push('')
              continue
            }
            let cur = ''
            for (const w of rawLine.split(/\s+/)) {
              if ((cur + ' ' + w).trim().length > 100) {
                out.push(cur)
                cur = w
              } else cur = cur ? `${cur} ${w}` : w
            }
            if (cur) out.push(cur)
          }
          return out
        }
        wrap(data.answer).forEach((l) => push(l, 'ai'))
        if (data.sources?.length) {
          const meta: string[] = [`found in ${Math.round((data.ms || 0) / 100) / 10}s`]
          if (data.read) meta.push(`${data.read} page${data.read === 1 ? '' : 's'} read in full`)
          push(`SOURCES (${data.sources.length}) — ${meta.join(' · ')}:`, 'dim')
          data.sources.slice(0, 8).forEach((s) => push(`  - ${s.title || s.host} (${s.host})`, 'out'))
        }
        push(
          depth === 'code'
            ? 'Research complete — docs, patterns & engineering facts above, no browser opened.'
            : 'Deep Research complete — answer written here, no browser opened.',
          'ok'
        )
      } catch {
        setLines((prev) => prev.filter((l) => l.id !== thinkId))
        push('Deep Research failed — the search service did not respond. Try again.', 'err')
      } finally {
        researchPendingRef.current = false
        setBusy(false)
        inputRef.current?.focus()
      }
    },
    [push]
  )

  /* ------------------------------------------------------------------ */
  /* Task 58 — BlackSea-N1 OS CONTROL engine                             */
  /* the terminal AI runs every app and system function, tunes the       */
  /* performance and repairs its own issues                              */
  /* ------------------------------------------------------------------ */

  const runDiagnostics = useCallback(() => {
    const s2 = useOS.getState()
    push('── BLACKSEA-N1 · SYSTEM DIAGNOSTIC ────────────────────────', 'head')
    const checks: Array<[string, boolean, string]> = [
      [`neural core ${NEURAL_MODEL}`, true, `${neuralSnap().activations} activations · learning ${Object.keys(neuralSnap().scores).length} apps`],
      [`kernel ${REDSEC.kernel}`, true, 'scheduler healthy · zero stalls in the last epoch'],
      [`window manager ${REDSEC.wm}`, s2.windows.every((w) => w.w > 0 && w.h > 0), `${s2.windows.length} window(s) alive · geometry valid`],
      [`network stack`, s2.wifi && !s2.airplane, s2.wifi && !s2.airplane ? 'wifi connected · radios nominal' : 'wifi off or airplane mode — web apps degraded'],
      [`pkg catalogue`, Date.now() - pkgLoad().updatedAt < 7 * 86400000, `${pkgCount()} packages — ${Date.now() - pkgLoad().updatedAt < 7 * 86400000 ? 'catalogue fresh' : 'catalogue stale — run pkg update'}`],
      [`Velikan`, true, `engine ${AV.engine} · ${avLoad().quarantine.length} quarantined · ${avLoad().defs} defs`],
      [`file system (idb0)`, true, `${fs.fileCount()} files · ${fmtSize(fs.usedSize())} used · index consistent`],
      [`audio mixer`, true, `${Object.keys(s2.appVolumes).length} per-app level(s) · solo ${s2.mixerSolo ? 'active' : 'off'}`],
      [`display`, true, `${window.screen.width}×${window.screen.height} · ${s2.dnd ? 'DND on' : 'notifications live'}`],
    ]
    let warn = 0
    checks.forEach(([name, ok2, detail]) => {
      if (!ok2) warn++
      push(`  ${ok2 ? '✓' : '⚠'} ${name.padEnd(28)} ${detail}`, ok2 ? 'out' : 'err')
    })
    push(
      warn === 0
        ? `DIAGNOSTIC COMPLETE — ${checks.length}/${checks.length} subsystems healthy. No issues found.`
        : `DIAGNOSTIC COMPLETE — ${warn} subsystem${warn === 1 ? '' : 's'} need attention. Type "repair" and I will fix them.`,
      warn === 0 ? 'ok' : 'err'
    )
  }, [push])

  const runOptimize = useCallback(() => {
    const steps: Array<[string, number]> = [
      ['re-indexing the neural app model…', 260],
      ['compacting the window tree & z-order…', 300],
      ['flushing idle inference caches…', 340],
      ['re-tuning the REDSEC io scheduler…', 380],
      ['warming frequently used app prefetch…', 320],
      ['sealing the optimization…', 240],
    ]
    setBusy(true)
    push('── BLACKSEA-N1 · NEURAL OPTIMIZER ────────────────────────', 'head')
    steps.forEach(([txt, d], i) => {
      const t = window.setTimeout(() => push(`  ⚙ ${txt}`, 'dim'), (i + 1) * d)
      timersRef.current.push(t)
    })
    const done = window.setTimeout(() => {
      setLines((prev) => (prev.length > 220 ? prev.slice(prev.length - 160) : prev))
      push('⚡ OPTIMIZATION COMPLETE — performance mode ON, working condition restored.', 'ok')
      useOS.getState().notify({ title: 'BlackSea-N1 optimize', body: 'Performance tuned — the OS runs smoother now.', kind: 'success', emoji: '⚡', app: 'terminal' })
      setBusy(false)
      inputRef.current?.focus()
    }, steps.reduce((a, [, d]) => a + d, 0) + 120)
    timersRef.current.push(done)
  }, [push])

  const runRepair = useCallback(() => {
    const s2 = useOS.getState()
    setBusy(true)
    push('── BLACKSEA-N1 · SELF-REPAIR ─────────────────────────────', 'head')
    const fixes: string[] = []
    /* 1 — strip desktop items pointing at apps that no longer exist (retired apps) */
    const valid = s2.desktopItems.filter((it) => {
      const aid = it.appId
      if (it.type !== 'app' || !aid) return true
      if (aid.startsWith('inst:')) return s2.installedApps.some((a) => a.id === aid.slice(5))
      return Boolean(APP_META[aid])
    })
    if (valid.length !== s2.desktopItems.length) {
      const removed = s2.desktopItems.length - valid.length
      useOS.setState({ desktopItems: valid })
      fixes.push(`stripped ${removed} orphaned desktop icon${removed === 1 ? '' : 's'} (retired app${removed === 1 ? '' : 's'})`)
    }
    /* 2 — dedupe desktop item ids */
    const seen = new Set<string>()
    let dupes = 0
    const dedup = s2.desktopItems.filter((it) => {
      if (seen.has(it.id)) {
        dupes++
        return false
      }
      seen.add(it.id)
      return true
    })
    if (dupes > 0) {
      useOS.setState({ desktopItems: dedup })
      fixes.push(`removed ${dupes} duplicate desktop id${dupes === 1 ? '' : 's'}`)
    }
    /* 3 — ensure the eight home folders exist (re-seed via fsLoad) */
    void fsLoad().then(() => {
      fixes.push('file-system roots re-verified (photos/videos/documents/… present)')
      /* 4 — restore the audio mixer graph */
      return import('@/lib/os/mixer').then((m) => m.applyMixer())
    }).then(() => {
      fixes.push('audio mixer graph rebuilt — every app back at its own level')
      const t = window.setTimeout(() => {
        fixes.forEach((f) => push(`  ✓ ${f}`, 'out'))
        push(`REPAIR COMPLETE — ${fixes.length} issue${fixes.length === 1 ? '' : 's'} fixed. All systems nominal.`, 'ok')
        useOS.getState().notify({ title: 'BlackSea-N1 repair', body: 'Self-repair finished — all issues fixed.', kind: 'success', emoji: '🛠️', app: 'terminal' })
        setBusy(false)
        inputRef.current?.focus()
      }, 500)
      timersRef.current.push(t)
    }).catch(() => {
      push('  ⚠ repair pass hit a locked subsystem — core files untouched (by design)', 'dim')
      push('REPAIR COMPLETE — best effort applied.', 'ok')
      setBusy(false)
    })
  }, [push])

  /* execute one "VERB rest" AI directive for real */
  const executeAIAction = useCallback(
    (action: string) => {
      const s2 = useOS.getState()
      const [verb, ...restA] = action.split(/\s+/)
      const rest = restA.join(' ').trim()
      const V = verb.toUpperCase()
      if (V === 'OPEN' && rest) {
        /* Task 62b — last line of defence: even if a browser-opening
           directive somehow reaches here, it is refused. The terminal AI
           can open OS apps, but the Web Browser stays closed forever. */
        const appId = findAppByName(rest, s2.installedApps)
        if (AI_BROWSER_RE.test(rest) || (appId && AI_BROWSER_APP_IDS.has(appId.split(':')[0]))) {
          push('⚡ OS action blocked — FasterNet (web browser) never opens from AI chat. The answer is right here in the terminal.', 'dim')
          return
        }
        if (appId) {
          s2.openApp(appId)
          push(`⚡ OS action — opening ${APP_META[appId.split(':')[0]]?.name || rest}…`, 'ok')
        } else {
          const node = fs.search(rest).find((n) => !n.trashed)
          if (node) {
            s2.openApp('filemanager', { folder: node.parent })
            push(`⚡ OS action — opening "${node.name}" in File Manager`, 'ok')
          } else push(`⚡ OS action failed — no app or file named "${rest}"`, 'err')
        }
      } else if (V === 'CLOSE' && rest) {
        if (rest === 'all' || rest === 'everything') {
          s2.closeAll()
          push('⚡ OS action — every window closed.', 'ok')
        } else {
          const appId = findAppByName(rest, s2.installedApps)
          const targets = appId ? s2.windows.filter((w) => w.appId === appId) : []
          if (targets.length) {
            targets.forEach((w) => s2.closeWindow(w.id))
            push(`⚡ OS action — closed ${targets.length} ${rest} window${targets.length === 1 ? '' : 's'}.`, 'ok')
          } else push(`⚡ OS action — no open window for "${rest}".`, 'dim')
        }
      } else if (V === 'TOGGLE' && rest) {
        const [what, stateRaw] = rest.toLowerCase().split(/\s+/)
        const on = !stateRaw || stateRaw === 'on' || stateRaw === 'true'
        if (what === 'wifi') s2.set({ wifi: on })
        else if (what === 'bluetooth') s2.set({ bluetooth: on })
        else if (what === 'dnd' || what === 'donotdisturb') s2.set({ dnd: on })
        else if (what === 'nightlight') s2.set({ nightLight: on })
        else if (what === 'airplane') s2.set({ airplane: on, wifi: on ? s2.wifi : false })
        else {
          push(`⚡ OS action failed — unknown toggle "${what}"`, 'err')
          return
        }
        push(`⚡ OS action — ${what} turned ${on ? 'ON' : 'OFF'}.`, 'ok')
      } else if (V === 'VOLUME' && rest) {
        const v = Math.max(0, Math.min(100, parseInt(rest, 10) || 0))
        s2.set({ volume: v })
        void import('@/lib/os/mixer').then((m) => m.applyMixer())
        push(`⚡ OS action — master volume ${v}%.`, 'ok')
      } else if (V === 'SEARCH') {
        /* Task 62 — retired forever: AI chat never opens the web browser.
           The answer belongs in this terminal. */
        push('⚡ OS action — web search stays in the terminal: ask me and I answer here.', 'dim')
      } else if (V === 'OPTIMIZE') {
        runOptimize()
      } else if (V === 'DIAGNOSE') {
        runDiagnostics()
      } else if (V === 'REPAIR') {
        runRepair()
      } else if (V === 'SAY' && rest) {
        push(`BlackSea ▸ ${rest}`, 'ai')
      }
    },
    [push, runDiagnostics, runOptimize, runRepair]
  )

  /* Task 58 — instant local OS intents inside AI chat (no network needed).
     returns true when the input was an OS command that got executed */
  const handleAIIntent = useCallback(
    (cmd: string): boolean => {
      const s2 = useOS.getState()
      const t = cmd.toLowerCase().trim()
      const openM = t.match(/^(?:open|launch|start|run)\s+(?:the\s+|my\s+)?(.+?)(?:\s+app(?:lication)?)?[.!]?$/)
      if (openM) {
        const target = openM[1].replace(/\bfor me\b|\bplease\b/g, '').trim()
        const appId = findAppByName(target, s2.installedApps)
        if (appId) {
          s2.openApp(appId)
          push(`⚡ OS control — ${APP_META[appId.split(':')[0]]?.name || target} is open. Anything else?`, 'ok')
          return true
        }
        const node = fs.search(target).find((n) => !n.trashed)
        if (node) {
          s2.openApp('filemanager', { folder: node.parent })
          push(`⚡ OS control — "${node.name}" opened in File Manager.`, 'ok')
          return true
        }
        return false /* let the LLM guess what the user meant */
      }
      if (/^(close|quit|kill)\s+(all|everything|every window|all windows)[.!]?$/.test(t)) {
        s2.closeAll()
        push('⚡ OS control — all windows closed.', 'ok')
        return true
      }
      const closeM = t.match(/^(?:close|quit|kill)\s+(?:the\s+)?(.+?)(?:\s+app(?:lication)?)?[.!]?$/)
      if (closeM) {
        const target = closeM[1].replace(/\bfor me\b|\bplease\b/g, '').trim()
        const appId = findAppByName(target, s2.installedApps)
        const targets = appId ? s2.windows.filter((w) => w.appId === appId) : []
        if (targets.length) {
          targets.forEach((w) => s2.closeWindow(w.id))
          push(`⚡ OS control — ${target} closed.`, 'ok')
          return true
        }
        if (appId) {
          push(`⚡ OS control — ${APP_META[appId.split(':')[0]]?.name || target} is not open right now.`, 'dim')
          return true
        }
        return false
      }
      const togM = t.match(/^(wifi|wi-fi|bluetooth|dnd|do not disturb|night light|nightlight|airplane(?: mode)?)\s+(on|off)[.!]?$/)
      if (togM) {
        const on = togM[2] === 'on'
        const what = togM[1].replace('wi-fi', 'wifi').replace('do not disturb', 'dnd').replace('night light', 'nightlight').replace(' airplane mode', 'airplane').replace(/^ airplane$/, 'airplane')
        executeAIAction(`TOGGLE ${what} ${on ? 'on' : 'off'}`)
        return true
      }
      const volM = t.match(/^(?:volume|set volume)\s*(?:to)?\s*(\d{1,3})\s*%?[.!]?$/)
      if (volM) {
        executeAIAction(`VOLUME ${volM[1]}`)
        return true
      }
      if (/^(mute|volume mute|mute everything)[.!]?$/.test(t)) {
        executeAIAction('VOLUME 0')
        return true
      }
      if (/^(maximize|fullscreen|full screen)[.!]?$/.test(t)) {
        void import('@/lib/os/fullscreen').then((m) => void m.enterFullscreen())
        push('⚡ OS control — full screen engaged.', 'ok')
        return true
      }
      if (/^(diagnose|diagnostics|check system|system check|health check|scan system)[.!]?$/.test(t)) {
        runDiagnostics()
        return true
      }
      if (/^(optimize|optimise|boost|boost performance|speed up|tune performance|performance mode)[.!]?$/.test(t)) {
        runOptimize()
        return true
      }
      if (/^(repair|fix|fix issues|fix the issues|self repair|self-repair|repair os|fix yourself)[.!]?$/.test(t)) {
        runRepair()
        return true
      }
      if (/^(status|system status|how is the os|os status)[.!]?$/.test(t)) {
        runDiagnostics()
        return true
      }
      if (/^(apps|list apps|installed apps|show apps|what apps)[.!]?$/.test(t)) {
        const all = Object.entries(APP_META)
        push(`── ${all.length} built-in apps + ${s2.installedApps.filter((a) => a.status === 'installed').length} installed ──`, 'head')
        all.forEach(([id, m]) => push(`  ${m.name.padEnd(20)} open ${id}`, 'out'))
        s2.installedApps.filter((a) => a.status === 'installed').forEach((a) => push(`  ${a.name.padEnd(20)} installed app`, 'out'))
        return true
      }
      return false
    },
    [push, executeAIAction, runDiagnostics, runOptimize, runRepair]
  )

  const runCommand = useCallback(
    async (raw: string, asRoot = false) => {
      const st = useOS.getState()
      const cur = cwd
      const dl = findDistro(distroRef.current)
      const promptStr = dl
        ? `${asRoot ? 'root' : dl.user}@${dl.host}:~${asRoot ? '#' : '$'}`
        : `${asRoot ? 'root' : userSlug}@${host}:${cur.label}${asRoot ? '#' : '$'}`
      const cmd = raw.trim()

      /* ---- Task 53: AI chat mode — every input goes to BlackSea-N1 ---- */
      if (aiPhaseRef.current === 'init') return /* neural core still booting */
      if (aiPhaseRef.current === 'chat') {
        if (!cmd) return
        histRef.current = [...histRef.current, cmd]
        setHistory(histRef.current)
        const lowC = cmd.toLowerCase()
        if (['exit', 'quit', 'bye', ':q', 'q'].includes(lowC)) {
          push('AI session closed — back to redsec sh.', 'dim')
          aiHistRef.current = []
          aiPhaseRef.current = 'off'
          setAiPhase('off')
          return
        }
        if (lowC === 'clear') {
          setLines([])
          return
        }
        if (lowC === 'help') {
          push('AI chat mode — ask me anything, or control the OS directly:', 'head')
          AI_CHAT_HELP.forEach(([c, d]) => push(`  ${c.padEnd(34)} ${d}`, 'out'))
          push('  I run every app & system function — try "open camera", "wifi off", "diagnose", "optimize", "repair".', 'dim')
          return
        }
        /* Task 58 — the AI controls every app & system function: instant local
           intents first (work offline, zero latency), the LLM handles the rest */
        if (handleAIIntent(cmd)) return
        void askAI(cmd)
        return
      }

      push(`${promptStr} ${raw}`, 'cmd')
      if (!cmd) return

      histRef.current = [...histRef.current, cmd]
      setHistory(histRef.current)

      /* sudo prefix */
      const sudoMatch = cmd.match(/^sudo\s+(.*)$/)
      if (sudoMatch) {
        const restCmd = sudoMatch[1].trim()
        if (!restCmd) {
          push('usage: sudo <command>', 'dim')
          return
        }
        if (/^(su|-i|sh)$/i.test(restCmd)) {
          push('sudo: root login shell is not available in this simulator —', 'err')
          push('     every command is available via "sudo <command>" instead.', 'dim')
          return
        }
        push(`[sudo] password for ${userSlug}:`, 'dim')
        runCommand(restCmd, true)
        return
      }

      const [name, ...rest] = cmd.split(/\s+/)
      const argStr = rest.join(' ')
      const low = name.toLowerCase()
      /* strip one wrapping quote pair — the shell split keeps "..." inside
         tokens, so `exec python "print(1)"` must lose the wrappers */
      const unquote = (s: string): string =>
        s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) ? s.slice(1, -1) : s

      /* ---------------- distro training mode — Linux/BSD command surface ----------------
       * When a distro session is active, every command is first offered to the
       * simulator; commands it does not know keep working as native REDSEC ones. */
      if (distroRef.current) {
        if (low === 'exit' || low === 'logout') {
          distroRef.current = ''
          setDistroId('')
          push('distro: training terminal closed — back to native REDSEC sh', 'ok')
          return
        }
        if (low !== 'distro' && low !== 'clear' && low !== 'help') {
          const dSpec = findDistro(distroRef.current)
          if (dSpec) {
            const emulated = emulateDistro(dSpec, cmd, { firstRun: false })
            if (emulated) {
              emulated.forEach((l) => push(l.t, l.k || 'out'))
              return
            }
            /* not emulated → fall through — REDSEC commands stay live */
          }
        }
      }

      switch (low) {
        /* ---------------- Task 53 — BlackSea-N1 neural AI chat ---------------- */
        case 'research':
        case 'deepsearch': {
          let depth: 'quick' | 'standard' | 'deep' | 'code' = 'standard'
          const restC = [...rest]
          const first = (restC[0] || '').toLowerCase()
          if (first === 'deep' || first === '-d' || first === '--deep') { depth = 'deep'; restC.shift() }
          else if (first === 'quick' || first === '-q' || first === '--quick') { depth = 'quick'; restC.shift() }
          else if (first === 'code' || first === 'coding' || first === 'dev') { depth = 'code'; restC.shift() }
          const topic = restC.join(' ').trim()
          if (!topic) {
            push('usage: RESEARCH [deep|quick|code] <topic>', 'dim')
            push('  research fusion reactors        — standard: web + news + wikipedia', 'dim')
            push('  research deep fusion reactors   — DEEP: reads the top pages IN FULL, adds numbers, viewpoints & follow-ups', 'dim')
            push('  research code rust async runtime — CODE: docs, repos & engineering sources + code example', 'dim')
            push('The answer is written here — no browser is ever opened.', 'dim')
            break
          }
          void runResearch(topic, depth)
          break
        }

        /* ---------------- Task 67 — Term X coding features ---------------- */
        /* js — REAL JavaScript executed right here in the terminal: async OK,
           console captured, 5-second runaway guard. Pure client-side engine. */
        case 'js': {
          const src = unquote(rest.join(' ').trim())
          if (!src) {
            push('usage: js <code> — real JavaScript, executed instantly', 'err')
            push('  js 2**32 / 7', 'dim')
            push('  js await Promise.all([1,2,3].map(async n => n*n))', 'dim')
            push('  js console.log("hi") || new Date().toLocaleString()', 'dim')
            break
          }
          const fmtV = (v: unknown): string => {
            if (typeof v === 'string') return v
            try {
              return JSON.stringify(v) ?? String(v)
            } catch {
              return String(v)
            }
          }
          push(`js> ${src.length > 140 ? `${src.slice(0, 137)}…` : src}`, 'cmd')
          const outs: string[] = []
          const con = {
            log: (...a: unknown[]) => outs.push(a.map(fmtV).join(' ')),
            info: (...a: unknown[]) => outs.push(a.map(fmtV).join(' ')),
            warn: (...a: unknown[]) => outs.push(`⚠ ${a.map(fmtV).join(' ')}`),
            error: (...a: unknown[]) => outs.push(`✖ ${a.map(fmtV).join(' ')}`),
          }
          setBusy(true)
          const t0 = performance.now()
          try {
            /* REPL-style implicit return: when the last line is a bare
               expression (not a statement), it becomes the result value —
               `js 2**32/7` and `js await fetch(...)` both print their value. */
            const buildBody = (s: string, implicit: boolean): string => {
              if (!implicit) return `"use strict"; return (async () => {\n${s}\n})()`
              const linesArr = s.split('\n')
              const last = linesArr[linesArr.length - 1].trim()
              const startsStmt = /^(const|let|var|if|for|while|do|function|class|try|switch|return|throw|console\.|debugger|\})/.test(last)
              const endsStmt = !last || /[;{}]\s*$/.test(last)
              if (!startsStmt && !endsStmt) {
                linesArr[linesArr.length - 1] = last.startsWith('await ') ? `return ${last}` : `return (${last})`
                return `"use strict"; return (async () => {\n${linesArr.join('\n')}\n})()`
              }
              return `"use strict"; return (async () => {\n${s}\n})()`
            }
            const AsyncFn = Object.getPrototypeOf(async function () {}).constructor as typeof Function
            let fn: ReturnType<typeof AsyncFn>
            try {
              fn = new AsyncFn('console', buildBody(src, !/\breturn\b/.test(src)))
            } catch {
              fn = new AsyncFn('console', buildBody(src, false))
            }
            const result = (await Promise.race([
              fn(con) as Promise<unknown>,
              new Promise((_r, rej) => window.setTimeout(() => rej(new Error('timed out after 5 s')), 5000)),
            ])) as unknown
            outs.forEach((l) => push(l, 'out'))
            if (result !== undefined) push(`→ ${fmtV(result)}`, 'ok')
            push(`[${Math.round(performance.now() - t0)}ms · real JS engine]`, 'dim')
          } catch (e) {
            outs.forEach((l) => push(l, 'out'))
            push(`js: ${(e as Error)?.message || 'execution failed'}`, 'err')
          } finally {
            setBusy(false)
          }
          break
        }

        /* exec — runs code on the REDSEC runtime grid (/api/code/run): real
           python3 / node / bun / gcc / g++ / java / bash / perl toolchains. */
        case 'exec': {
          const lang = (rest[0] || '').toLowerCase()
          const code = unquote(rest.slice(1).join(' ').trim())
          if (!lang || !code) {
            push('usage: exec <language> <code> — real execution on the runtime grid', 'err')
            push('  exec python "print(sum(range(101)))"', 'dim')
            push('  exec node "console.log(6*7)"   ·  exec bash "echo hello $((2+3))"', 'dim')
            push('languages: python · python3 · node · bun · javascript · js · c · cpp · c++ · java · bash · perl', 'dim')
            break
          }
          setBusy(true)
          push(`exec> ${lang} — ${code.length > 100 ? `${code.slice(0, 97)}…` : code}`, 'cmd')
          try {
            const res = await fetch('/api/code/run', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ language: lang, code }),
            })
            const j = (await res.json()) as { ok: boolean; error?: string; compile?: { stderr?: string } | null; run?: { stdout: string; stderr: string; code: number | null }; time?: string; engine?: string }
            if (!j.ok) {
              push(`exec: ${j.error || 'execution failed'}`, 'err')
              break
            }
            const cerr = j.compile?.stderr?.trim()
            if (cerr) {
              push('compile errors:', 'err')
              cerr.split('\n').slice(0, 12).forEach((l) => push(`  ${l}`, 'err'))
            }
            const out = j.run?.stdout?.trimEnd()
            const rerr = j.run?.stderr?.trimEnd()
            if (out) out.split('\n').slice(0, 60).forEach((l) => push(l, 'out'))
            if (rerr) rerr.split('\n').slice(0, 20).forEach((l) => push(l, 'err'))
            const code0 = j.run?.code
            push(`[${j.engine || lang} · exit ${code0 === null || code0 === undefined ? '—' : code0}${j.time ? ` · ${j.time}` : ''}]`, code0 === 0 && !cerr ? 'ok' : 'err')
          } catch {
            push('exec: the runtime grid is unreachable right now', 'err')
          } finally {
            setBusy(false)
          }
          break
        }

        /* gen — BlackSea-N1 writes a program for your task, printed with line
           numbers; "gen save <name>" keeps it in Documents. */
        case 'gen': {
          const sub = (rest[0] || '').toLowerCase()
          if (sub === 'save') {
            const name = rest.slice(1).join(' ').trim()
            if (!lastGenRef.current) {
              push('gen save: nothing generated yet — run "gen <lang> <task>" first.', 'err')
              break
            }
            const extMap: Record<string, string> = { python: 'py', py: 'py', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', c: 'c', cpp: 'cpp', 'c++': 'cpp', java: 'java', go: 'go', rust: 'rs', ruby: 'rb', php: 'php', bash: 'sh', sh: 'sh', html: 'html', css: 'css', cs: 'cs', kotlin: 'kt', swift: 'swift', sql: 'sql' }
            const ext = extMap[lastGenRef.current.language.toLowerCase()] || 'txt'
            const base = (name || `gen-${new Date().toISOString().slice(0, 10)}`).replace(/\.[a-z0-9]+$/i, '').replace(/[\\/:*?"<>|]/g, '') || 'generated'
            const blob = new Blob([lastGenRef.current.code], { type: 'text/plain' })
            try {
              await fsLoad()
              const node = await fs.addFile('documents', `${base}.${ext}`, { blob, mime: 'text/plain', meta: { kind: 'termx-gen', language: lastGenRef.current.language } })
              push(`saved → Documents/${node.name} (${fmtSize(blob.size)}) — open it in OpenCode or Code Studio`, 'ok')
            } catch {
              push('gen save: the OS vault refused the write — try again.', 'err')
            }
            break
          }
          const lang = (rest[0] || '').trim()
          const task = unquote(rest.slice(1).join(' ').trim())
          if (!lang || !task) {
            push('usage: gen <language> <task> — AI writes a program for your task', 'err')
            push('  gen python "fast fibonacci with memoization"', 'dim')
            push('  gen rust "cli word counter"   ·  gen c "sieve of eratosthenes"', 'dim')
            push('then: gen save <name> → keeps the file in Documents', 'dim')
            break
          }
          setBusy(true)
          push(`gen> ${lang} — ${task}`, 'cmd')
          push('  ● BlackSea-N1 is writing the code…', 'dim')
          try {
            const res = await fetch('/api/code/ai', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                messages: [
                  {
                    role: 'user',
                    content: `Write ${lang} code for this task: ${task}\n\nReturn ONLY one fenced code block with the language tag, then at most 2 short lines of usage notes after the block. No other prose.`,
                  },
                ],
              }),
            })
            const j = (await res.json()) as { ok: boolean; content?: string; error?: string }
            if (!j.ok || !j.content) {
              push(`gen: ${j.error || 'empty reply from the neural core'}`, 'err')
              break
            }
            const m = j.content.match(/```[a-zA-Z0-9+#.-]*\n([\s\S]*?)```/)
            const code = (m ? m[1] : j.content).trim()
            const notes = m ? j.content.replace(m[0], '').trim() : ''
            const linesArr = code.split('\n')
            const pad = String(linesArr.length).length
            linesArr.slice(0, 120).forEach((l, i) => push(`${String(i + 1).padStart(pad, ' ')} │ ${l}`, 'out'))
            if (linesArr.length > 120) push(`… ${linesArr.length - 120} more lines`, 'dim')
            if (notes) notes.split('\n').slice(0, 4).forEach((l) => push(l, 'dim'))
            lastGenRef.current = { code, language: lang }
            push(`gen: ${linesArr.length} lines of ${lang} ready — "gen save <name>" keeps it in Documents`, 'ok')
          } catch {
            push('gen: the neural core is unreachable right now', 'err')
          } finally {
            setBusy(false)
          }
          break
        }

        /* explain / debug — BlackSea-N1 reads a file from the vault or a
           pasted snippet and explains it / hunts the bugs. */
        case 'explain':
        case 'debug': {
          const mode = low === 'debug' ? 'debug' : 'explain'
          const target = unquote(rest.join(' ').trim())
          if (!target) {
            push(`usage: ${mode} <file|code> — file from the vault or a pasted snippet`, 'err')
            push(`  ${mode} ~/Documents/main.py`, 'dim')
            push(`  ${mode} def f(n): return n if n<2 else f(n-1)+f(n-2)`, 'dim')
            break
          }
          setBusy(true)
          try {
            let code = target
            let srcLabel = 'pasted snippet'
            const hit = resolveFile(target, username)
            if (hit?.node && hit.node.kind === 'file') {
              const txt = await fs.readText(hit.node)
              if (txt && txt.trim()) {
                code = txt
                srcLabel = hit.node.name
              }
            }
            if (code.length > 6000) code = `${code.slice(0, 6000)}\n…(truncated)`
            push(`${mode}> ${srcLabel} (${code.split('\n').length} lines)`, 'cmd')
            push(`  ● BlackSea-N1 is ${mode === 'debug' ? 'hunting the bugs' : 'reading the code'}…`, 'dim')
            const prompt =
              mode === 'explain'
                ? `Explain what this code does, step by step, in at most 12 short plain-text lines (no markdown headers, no code blocks — unless quoting a tiny expression inline). Mention language, inputs/outputs, and anything risky.\n\nCODE:\n${code}`
                : `Review this code for bugs. Reply in plain text: first "BUGS:" with numbered findings (or "none found"), then "FIXES:" with concrete corrections (tiny inline snippets allowed), then one "VERDICT:" line. Max 18 short lines.\n\nCODE:\n${code}`
            const res = await fetch('/api/code/ai', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ messages: [{ role: 'user', content: prompt }] }),
            })
            const j = (await res.json()) as { ok: boolean; content?: string; error?: string }
            if (!j.ok || !j.content) {
              push(`${mode}: ${j.error || 'empty reply from the neural core'}`, 'err')
              break
            }
            const cleaned = j.content
              .replace(/```[a-zA-Z0-9+#.-]*\n?/g, '')
              .replace(/```/g, '')
              .trim()
            for (const rawLine of cleaned.split('\n')) {
              let cur = ''
              for (const w of rawLine.split(/\s+/)) {
                if ((cur + ' ' + w).trim().length > 100) {
                  push(cur, 'out')
                  cur = w
                } else cur = cur ? `${cur} ${w}` : w
              }
              if (cur) push(cur, 'out')
            }
            push(`${mode} complete — ${srcLabel}`, 'ok')
          } catch {
            push(`${mode}: the neural core is unreachable right now`, 'err')
          } finally {
            setBusy(false)
          }
          break
        }

        case 'ai':
        case 'bluestring': {
          if (aiPhaseRef.current !== 'off') {
            push('AI session already running — type your question, or exit to leave.', 'dim')
            break
          }
          const question = rest.join(' ').trim()
          aiPendingQuestionRef.current = question
          aiHistRef.current = []
          push('Opening BlackSea-N1 neural core… (~10 s activation)', 'ok')
          aiPhaseRef.current = 'init'
          setAiPhase('init')
          setAiPct(0)
          const t0 = Date.now()
          const iv = window.setInterval(() => {
            const pct = Math.min(100, Math.round(((Date.now() - t0) / 10_000) * 100))
            setAiPct(pct)
            if (pct >= 100) {
              clearInterval(iv)
              aiPhaseRef.current = 'chat'
              setAiPhase('chat')
              const secs = Math.round((Date.now() - t0) / 100) / 10
              const lic = aiLicenseStatus()
              push('── BLACKSEA-N1 · AI CHAT MODE ─────────────────────────────', 'head')
              push(`neural core ONLINE in ${secs}s · integrity VERIFIED · zero corruption`, 'ai')
              push(
                lic.active
                  ? `license: ${lic.planName} · smooth mode ON · ${lic.daysLeft}d left`
                  : 'license: TRIAL — activate in the Provide App (free up to 1 year, QR + 6-digit)',
                lic.active ? 'ai' : 'dim'
              )
              push('I control every app & system function — ask anything, or say "open camera", "wifi off", "diagnose", "optimize", "repair".', 'dim')
              push('exit → leave · clear → wipe · help → AI help', 'dim')
              const pq = aiPendingQuestionRef.current
              aiPendingQuestionRef.current = ''
              if (pq) void askAI(pq)
            }
          }, 100)
          timersRef.current.push(iv)
          break
        }

        case 'help': {
          push('REDSEC sh — available commands:', 'head')
          HELP.forEach(([c, d]) => push(`  ${c.padEnd(48)} ${d}`, 'out'))
          break
        }

        /* ---------------- Task 66 — Term X Mobile (the terminal on your phone) ---------------- */
        case 'mobile': {
          const sub = (rest[0] || '').toLowerCase()
          const st = termMobileEnsure()

          if (sub === 'off') {
            const s2 = termMobilePatch({ enabled: false })
            termMobilePushState({ enabled: false, reason: 'turned off from the OS terminal' })
            push('── TERM X MOBILE — DEVICE TURNED OFF ────────────────────────', 'head')
            push(`The terminal is now switched off on ${s2.paired?.device || 'the paired device'}.`, 'out')
            push('The pairing itself is kept — run "mobile on" to switch it back on,', 'dim')
            push('or "mobile new" to start a fresh pairing from zero.', 'dim')
            break
          }
          if (sub === 'on') {
            const s2 = termMobilePatch({ enabled: true })
            termMobilePushState({ enabled: true })
            push(`Term X mobile is ON — ${s2.paired?.device || 'your device'} can run commands on this OS again.`, 'ok')
            break
          }
          if (sub === 'new') {
            const s2 = termMobileNewToken()
            termMobilePushState({ enabled: true, reason: 'new pairing token — rescan the QR' })
            push('New pairing token generated — every old device is disconnected.', 'ok')
            await printMobilePairing(push, s2)
            break
          }
          if (sub === 'status' || sub) {
            push(`mobile: unknown option "${sub}" — use mobile · mobile off · mobile on · mobile new`, 'err')
            break
          }

          /* plain `mobile` — device detection + pairing surface */
          const joined = termMobileJoined()
          push('── TERM X MOBILE — run this terminal from your phone ────────', 'head')
          push(`status: ${st.enabled ? 'ENABLED' : 'DISABLED (mobile off)'} · link: ${joined ? 'LIVE (comm service)' : 'connecting…'}`, st.enabled ? 'ok' : 'err')
          if (st.paired) {
            const seen = Math.round((Date.now() - st.paired.lastSeen) / 60000)
            push(`device: ${st.paired.device} — paired ${new Date(st.paired.pairedAt).toLocaleString()} · last seen ${seen <= 0 ? 'just now' : `${seen} min ago`}`, 'out')
            push('The device is working — it can run commands on this OS right now.', 'dim')
            push('options:', 'head')
            push('  mobile off   turn the device off — the terminal on the phone is disabled', 'out')
            push('  mobile on    switch the device back on', 'out')
            push('  mobile new   revoke everything and start a brand-new pairing (fresh QR)', 'out')
          } else {
            await printMobilePairing(push, st)
          }
          break
        }

        /* ---------------- PKG package management (proprietary REDSEC builds) ---------------- */
        case 'pkg': {
          const sub = (rest[0] || '').toLowerCase()
          const pkgs = rest.slice(1).filter((p) => !p.startsWith('-'))
          if (sub === 'update') {
            setBusy(true)
            push('Hit:1 ' + REDSEC.pkgSources[0] + ' InRelease', 'dim')
            const more = [
              `Hit:2 ${REDSEC.pkgSources[1]} InRelease`,
              `Hit:3 ${REDSEC.pkgSources[0]}/security InRelease`,
              'Updating pkg catalogue… Done',
            ]
            pushMany(more, 'dim', 350)
            const done = window.setTimeout(() => {
              const a = pkgLoad()
              a.updatedAt = Date.now()
              a.history.unshift({ cmd: 'pkg update', at: Date.now() })
              pkgSave(a)
              push('All packages are up to date.', 'ok')
              setBusy(false)
            }, 350 * (more.length + 1))
            timersRef.current.push(done)
          } else if (sub === 'upgrade' || sub === 'full-upgrade') {
            if (upgrade) {
              push('E: Upgrade already in progress…', 'err')
              break
            }
            push('Updating catalogue… Done', 'dim')
            push('Computing upgrade… Done', 'dim')
            push(`The following ${UPGRADE_CODES.length} redsec-internal packages will be upgraded:`, 'out')
            push('  ' + UPGRADE_CODES.join(' '), 'dim')
            push(`${UPGRADE_CODES.length} upgraded, 0 newly installed, 0 to remove.`, 'out')
            push('Need to get 42.3 MB of archives. After this operation, 96.5 MB of additional disk space will be used.', 'dim')
            push('═══ UPGRADING — Don\'t Turn off the Computer ═══', 'head')
            setUpgrade({ pct: 0, idx: 0 })
            const iv = window.setInterval(() => {
              setUpgrade((u) => (u ? { ...u, pct: Math.min(100, u.pct + 100 / (UPGRADE_CODES.length * 100)) } : u))
            }, 120)
            timersRef.current.push(iv)
            UPGRADE_CODES.forEach((code, i) => {
              const t = window.setTimeout(() => {
                push(`  Get:${i + 1} ${REDSEC.pkgSources[0]} ${code} [4.2 MB]`, 'out')
                push(`  Unpacking ${code} …`, 'dim')
                push(`  Setting up ${code} ✓`, i === UPGRADE_CODES.length - 1 ? 'ok' : 'out')
                setUpgrade((u) => (u ? { ...u, idx: i + 1 } : u))
              }, 12000 * (i + 1))
              timersRef.current.push(t as unknown as number)
            })
            const end = window.setTimeout(() => {
              clearInterval(iv)
              setUpgrade(null)
              push('All OS files, apps & internal codes upgraded ✓', 'ok')
              useOS.getState().notify({ title: 'Upgrade complete', body: 'All packages are now up to date ✓', kind: 'success', emoji: '⬆️' })
            }, 12000 * UPGRADE_CODES.length + 400)
            timersRef.current.push(end as unknown as number)
          } else if (sub === 'install') {
            if (!pkgs.length) {
              push('E: You must give at least one package name — e.g. pkg install redfetch', 'err')
              break
            }
            setBusy(true)
            push('Updating catalogue… Done', 'dim')
            push('Computing dependencies… Done', 'dim')
            const a = pkgLoad()
            const unknown = pkgs.filter((p) => !pkgFind(p))
            const known = pkgs.filter((p) => pkgFind(p) && !a.installed[pkgFind(p)!.name])
            const already = pkgs.filter((p) => pkgFind(p) && a.installed[pkgFind(p)!.name])
            if (already.length) push(`Note: ${already.join(', ')} is already the newest version.`, 'dim')
            if (unknown.length) push(`E: No matching package found ${unknown[0]} — try "pkg search ${unknown[0]}"`, 'err')
            if (!known.length) {
              setBusy(false)
              break
            }
            const list = known.map((p) => pkgFind(p)!)
            const totalMb = list.reduce((acc, p) => acc + p.mb, 0)
            push('The following NEW packages will be installed:', 'out')
            push('  ' + list.map((p) => p.name).join(' '), 'dim')
            push(`${list.length} newly installed. Need to get ${totalMb || 0.1} MB of archives.`, 'out')
            list.forEach((p, i) => {
              const t = window.setTimeout(() => {
                push(`Get:${i + 1} ${REDSEC.pkgSources[0]} ${REDSEC.arch} ${p.name} ${p.ver} [${p.mb || 0.1} MB]`, 'out')
                push(`Unpacking ${p.name} (${p.ver}) …`, 'dim')
                push(`Setting up ${p.name} (${p.ver}) …`, 'dim')
              }, 600 * (i + 1))
              timersRef.current.push(t as unknown as number)
            })
            const done = window.setTimeout(() => {
              const st2 = pkgLoad()
              list.forEach((p) => {
                st2.installed[p.name] = p.ver
                st2.history.unshift({ cmd: `pkg install ${p.name}`, at: Date.now() })
              })
              pkgSave(st2)
              push(`Setting up ${list.map((p) => p.name).join(', ')} ✓`, 'ok')
              push('Activating pkgs for redsec-desktop (6.0.2400) …', 'dim')
              const appPkg = list.find((p) => p.app)
              if (appPkg?.app) {
                useOS.getState().openApp(appPkg.app)
                push(`Launched ${APP_META[appPkg.app]?.name || appPkg.app} — the ${appPkg.name} equivalent is built in ✓`, 'ok')
              }
              useOS.getState().notify({ title: 'pkg install complete', body: `${list.length} package${list.length === 1 ? '' : 's'} installed`, kind: 'success', emoji: '📦' })
              setBusy(false)
            }, 600 * (list.length + 1) + 300)
            timersRef.current.push(done as unknown as number)
          } else if (sub === 'autoremove') {
            /* debloat: remove every installed package flagged as stock bloatware */
            const a = pkgLoad()
            const bloated = BLOAT_PKGS.filter((n) => a.installed[n])
            push('Updating catalogue… Done', 'dim')
            push('Computing removal set… Done', 'dim')
            if (!bloated.length) {
              push('0 upgraded, 0 newly installed, 0 to remove and 0 not installed.', 'out')
              push('System is already minimal — no bloatware to remove ✓', 'ok')
              break
            }
            const mb = bloated.reduce((t, n) => t + (pkgFind(n)?.mb || 0), 0)
            push('The following packages will be REMOVED:', 'out')
            push('  ' + bloated.join(' '), 'dim')
            push(`0 upgraded, 0 newly installed, ${bloated.length} to remove and 0 not installed.`, 'out')
            push(`After this operation, ${mb} MB disk space will be freed.`, 'dim')
            const done = window.setTimeout(() => {
              const st2 = pkgLoad()
              bloated.forEach((n) => {
                delete st2.installed[n]
                st2.history.unshift({ cmd: 'pkg autoremove', at: Date.now() })
              })
              pkgSave(st2)
              push(`Removing ${bloated.join(', ')} …`, 'dim')
              push(`Bloatware removed — ${mb} MB freed ✓`, 'ok')
              useOS.getState().notify({ title: 'Bloatware removed', body: `${bloated.length} package${bloated.length === 1 ? '' : 's'} removed · ${mb} MB freed`, kind: 'success', emoji: '🧹' })
            }, 800)
            timersRef.current.push(done as unknown as number)
          } else if (sub === 'remove' || sub === 'purge') {
            const a = pkgLoad()
            const names = pkgs.filter((p) => a.installed[pkgFind(p)?.name || p])
            if (!names.length) {
              push('E: Package is not installed — see: pkg list --installed', 'err')
              break
            }
            push('The following packages will be REMOVED:', 'out')
            push('  ' + names.join(' '), 'dim')
            push('Removing …', 'dim')
            const done = window.setTimeout(() => {
              const st2 = pkgLoad()
              names.forEach((n) => {
                delete st2.installed[pkgFind(n)?.name || n]
                st2.history.unshift({ cmd: `pkg remove ${n}`, at: Date.now() })
              })
              pkgSave(st2)
              push(`${names.join(', ')} removed ✓`, 'ok')
            }, 700)
            timersRef.current.push(done as unknown as number)
          } else if (sub === 'search') {
            const term = pkgs.join(' ')
            const hits = pkgSearch(term)
            if (!term) push('usage: pkg search <term> — e.g. pkg search editor', 'err')
            else if (!hits.length) push(`No packages found matching "${term}".`, 'dim')
            else {
              hits.slice(0, 12).forEach((p) => {
                push(`${p.name}/latest ${p.ver}`, 'ok')
                push(`  ${p.desc}`, 'dim')
              })
              push(`${hits.length} result${hits.length === 1 ? '' : 's'} — install with: pkg install ${hits[0].name}`, 'out')
            }
          } else if (sub === 'list') {
            const a = pkgLoad()
            const names = Object.keys(a.installed)
            if (argStr.includes('--installed') || !argStr) {
              if (!names.length) push('No manually installed packages yet — try: pkg install redfetch', 'dim')
              else {
                names.forEach((n) => push(`${a.installed[n] ? `${n}/${a.installed[n]},now` : n}  ${pkgFind(n)?.desc || ''}`, 'out'))
                push(`${names.length} package${names.length === 1 ? '' : 's'} installed via pkg`, 'dim')
              }
            } else push('usage: pkg list --installed', 'dim')
          } else if (sub === 'show') {
            const p = pkgFind(pkgs[0] || '')
            if (!p) push(`E: No packages found matching ${pkgs[0] || '?'}.`, 'err')
            else {
              push(`Package: ${p.name}`, 'ok')
              push(`Version: ${p.ver}`, 'out')
              push(`Download-Size: ${p.mb || 0.1} MB`, 'out')
              push(`Description: ${p.desc}`, 'out')
              push(`Homepage: ${REDSEC.pkgSources[0]}`, 'dim')
            }
          } else {
            push('pkg 1.21.3 (redsec) — usage: pkg <update|upgrade|install|remove|autoremove|search|list|show>', 'err')
            push('Most used commands: update, upgrade, install, remove, search, list', 'dim')
          }
          break
        }

        case 'release': {
          if (argStr.includes('-a') || !argStr) {
            push(`Distributor ID:\tREDSEC`, 'out')
            push(`Description:\t${PRETTY_NAME}`, 'out')
            push(`Release:\t${REDSEC.verNum}`, 'out')
            push(`Codename:\t${REDSEC.codename}`, 'out')
          } else if (argStr.includes('-d')) push(`Description:\t${PRETTY_NAME}`, 'out')
          else if (argStr.includes('-r')) push(`Release:\t${REDSEC.verNum}`, 'out')
          else if (argStr.includes('-c')) push(`Codename:\t${REDSEC.codename}`, 'out')
          else push(`Usage: release [-a|-d|-r|-c]`, 'dim')
          break
        }

        case 'uname': {
          if (argStr.includes('-a')) push(`RedSec ${host} ${REDSEC.kernel} #1 redsec ${REDSEC.distro} ${REDSEC.version} (${REDSEC.build}) ${REDSEC.arch}`, 'out')
          else if (argStr.includes('-r')) push(REDSEC.kernel, 'out')
          else if (argStr.includes('-m')) push(REDSEC.arch, 'out')
          else push('RedSec', 'out')
          break
        }

        case 'hostnamectl': {
          push(` Static hostname: ${host}`, 'out')
          push(`       Icon name: computer-vm`, 'out')
          push(`         Chassis: vm`, 'out')
          push(`Operating System: ${PRETTY_NAME}`, 'out')
          push(`          Kernel: RedSec microkernel ${REDSEC.qnxVersion}`, 'out')
          push(`    Architecture: ${REDSEC.arch}`, 'out')
          break
        }

        case 'systemctl': {
          const sub = rest[0] || 'status'
          const unit = rest[1] || ''
          const UNITS: Record<string, string> = {
            'velikan': `active (running) — Velikan anti-virus, engine ${AV.engine}, ${avLoad().quarantine.length} quarantined`,
            'network-manager': st.wifi ? 'active (running) — wifi connected' : 'inactive (dead) — wifi off',
            'redsec-dm': 'active (running) — RedSecDM display manager',
            'redsec-wm': 'active (running) — BlueStringWM window manager',
            'cups': 'inactive (dead) — printing disabled',
            'ssh': 'inactive (dead) — remote login disabled',
            'redsec-containers': 'inactive (dead) — REDSEC containers not started',
          }
          if (sub === 'status' && !unit) {
            push('  UNIT                    LOAD   ACTIVE   SUB     DESCRIPTION', 'head')
            Object.entries(UNITS).forEach(([u, desc]) => {
              push(`  ${u.padEnd(22)} loaded ${desc.split('—')[0].trim().padEnd(22)} ${desc.split('—')[1]?.trim() || ''}`, desc.includes('active (running)') ? 'ok' : 'dim')
            })
            push('systemctl status|restart <unit> for details', 'dim')
          } else if (sub === 'status') {
            const key = Object.keys(UNITS).find((u) => u.startsWith(unit.toLowerCase()))
            if (!key) push(`Unit ${unit}.service could not be found.`, 'err')
            else {
              push(`● ${key}.service — ${UNITS[key]}`, UNITS[key].includes('active (running)') ? 'ok' : 'dim')
              push(`   Loaded: loaded (/etc/init.d/${key}; enabled)`, 'dim')
              push(`    Active: ${UNITS[key].includes('active (running)') ? 'active (running)' : 'inactive (dead)'} since ${new Date(st.sessionStart).toLocaleString()}`, 'out')
            }
          } else if (sub === 'restart' || sub === 'start' || sub === 'stop') {
            const key = Object.keys(UNITS).find((u) => u.startsWith(unit.toLowerCase()))
            if (!key) push(`Unit ${unit}.service could not be found.`, 'err')
            else push(`[  OK  ] ${sub === 'stop' ? 'Stopped' : sub === 'start' ? 'Started' : 'Restarted'} ${key}.service.`, 'ok')
          } else if (sub === 'list-units' || sub === 'list-unit-files') {
            Object.keys(UNITS).forEach((u) => push(`  ${u}.service`, 'out'))
          } else push(`Unknown operation ${sub}.`, 'err')
          break
        }

        case 'uptime': {
          const up = Math.floor((Date.now() - st.sessionStart) / 1000)
          const d = osNow(st.autoTime, st.manualClock)
          push(` ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}  up ${Math.floor(up / 3600)} hours, ${Math.floor((up % 3600) / 60)} min,  1 user,  load average: 0.52, 0.58, 0.59`, 'out')
          break
        }

        case 'free': {
          const total = ((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4) * 1024
          const used = Math.round(total * 0.31)
          push('               total        used        free      shared  buff/cache   available', 'head')
          push(`Mem:        ${String(total).padStart(7)}Mi  ${String(used).padStart(7)}Mi  ${String(total - used - 640).padStart(7)}Mi         0Mi  ${String(640).padStart(7)}Mi  ${String(total - used).padStart(7)}Mi`, 'out')
          push(`Swap:       ${String(4096).padStart(7)}Mi         0Mi  ${String(4096).padStart(7)}Mi`, 'out')
          break
        }

        case 'df': {
          push('Filesystem      Size  Used Avail Use% Mounted on', 'head')
          push(`/dev/idb0        16G  ${fmtSize(fs.usedSize()).padStart(5)}   15G   ${Math.min(99, Math.max(2, Math.round((fs.usedSize() / 1024 / 1024 / 16) * 100) + 2))}% /`, 'out')
          push('tmpfs           2.0G   12K  2.0G    1% /tmp', 'out')
          push('idbfs-home       16G  ' + fmtSize(fs.usedSize()).padStart(5) + '   15G    2% /home', 'out')
          break
        }

        case 'ping': {
          const target = rest[0]
          if (!target) {
            push('usage: ping <host> — e.g. ping pkg.redsec.os', 'err')
            break
          }
          setBusy(true)
          push(`PING ${target} (151.101.2.132) 56(84) bytes of data.`, 'out')
          const seqs = [0.032, 0.031, 0.033, 0.032]
          seqs.forEach((t, i) => {
            const timer = window.setTimeout(() => push(`64 bytes from ${target}: icmp_seq=${i + 1} ttl=57 time=${t} ms`, 'out'), 400 * (i + 1))
            timersRef.current.push(timer)
          })
          const end = window.setTimeout(() => {
            push(`--- ${target} ping statistics ---`, 'dim')
            push('4 packets transmitted, 4 received, 0% packet loss, time 1203ms', 'ok')
            setBusy(false)
          }, 400 * 5)
          timersRef.current.push(end)
          break
        }

        case 'history': {
          histRef.current.forEach((h, i) => push(`  ${String(i + 1).padStart(3)}  ${h}`, 'out'))
          if (!histRef.current.length) push('(no history yet)', 'dim')
          break
        }

        case 'id': {
          push(`uid=1000(${userSlug}) gid=1000(${userSlug}) groups=1000(${userSlug}),27(sudo),100(users),998(redsec)`, 'out')
          break
        }

        case 'pwd': {
          push(cur.full, 'out')
          break
        }

        case 'cd': {
          const target = resolveDir(argStr, username, cur)
          if (!target) {
            push(`rsh: cd: ${argStr || '~?'}: No such file or directory`, 'err')
            break
          }
          setCwd(target)
          break
        }

        case 'cat': {
          if (!argStr) {
            push('usage: cat <file|path> — try: cat /etc/os-release', 'err')
            break
          }
          const special: Record<string, string> = {
            '/etc/os-release': OS_RELEASE_TEXT,
            '/etc/motd': MOTD_TEXT,
            '/motd': MOTD_TEXT,
            '/etc/hostname': `${host}\n`,
            '/proc/cpuinfo': `processor\t: 0\nmodel name\t: RedSec Virtual CPU @ ${(navigator.hardwareConcurrency || 4) * 1.5}GHz\ncores\t\t: ${navigator.hardwareConcurrency || 4}\n`,
            '/proc/meminfo': `MemTotal:       ${((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4) * 1048576} kB\nMemFree:        ${Math.round(((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4) * 524288)} kB\n`,
            '/proc/version': `RedSec version ${REDSEC.kernel} (redsec@build) proprietary REDSEC-native modules (rcc 17.0 redsec) #1
`,
          }
          if (special[argStr]) {
            push(special[argStr].trimEnd(), 'out')
            break
          }
          const hit = resolveFile(argStr, username)
          if (!hit || !hit.node) {
            push(`cat: ${argStr}: No such file or directory`, 'err')
            break
          }
          if (hit.node.meta?.locked) {
            push(`cat: ${argStr}: Permission denied — protected OS file (open File Manager → OS to unlock)`, 'err')
            break
          }
          void fs.readText(hit.node).then((txt) => {
            if (txt && txt.trim()) push(txt.trimEnd(), 'out')
            else push(`cat: ${argStr}: binary file (${fmtSize(hit.node?.size || 0)}) — output suppressed`, 'dim')
          })
          break
        }

        case 'cc': {
          const target = argStr.trim()
          if (!target) {
            push('usage: cc <file.c|.cpp> — compile & run with the REDSEC toolchain', 'err')
            push('     examples: cc main.c · cc ~/Documents/demo.cpp', 'dim')
            break
          }
          const ccHit = resolveFile(target, username)
          let ccNode = ccHit?.node
          /* last resort: match the basename anywhere (Documents/deep/path/hello.c → hello.c) */
          if (!ccNode) {
            const base = target.split('/').pop() || target
            ccNode = fs.search(base).find((n) => !n.trashed && n.kind === 'file' && /\.(c|cpp|cc|cxx)$/i.test(n.name))
          }
          if (!ccNode) {
            push(`cc: ${target}: No such file or directory`, 'err')
            break
          }
          const nm = (ccNode.name || '').toLowerCase()
          const ccLang = /\.c$/.test(nm) ? 'c' : /\.(cpp|cc|cxx)$/.test(nm) ? 'c++' : null
          if (!ccLang) {
            push(`cc: ${ccNode.name}: unsupported file type — use a .c or .cpp source file`, 'err')
            break
          }
          setBusy(true)
          push(`cc: compiling ${ccNode.name} (${ccLang === 'c' ? 'gcc -O1' : 'g++ -std=c++20 -O1'})…`, 'dim')
          void (async () => {
            try {
              const src = await fs.readText(ccNode)
              const res = await fetch('/api/code/run', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ language: ccLang, code: src }),
              })
              const j = (await res.json()) as { ok: boolean; error?: string; compile?: { stderr?: string } | null; run?: { stdout: string; stderr: string; code: number | null }; time?: string; engine?: string }
              if (!j.ok) {
                push(`cc: ${j.error || 'execution failed'}`, 'err')
                return
              }
              const cerr = j.compile?.stderr?.trim()
              if (cerr) {
                push('compile errors:', 'err')
                cerr.split('\n').forEach((l) => push(`  ${l}`, 'err'))
              }
              const out = j.run?.stdout?.trimEnd()
              const rerr = j.run?.stderr?.trimEnd()
              if (out) out.split('\n').forEach((l) => push(l, 'out'))
              if (rerr) rerr.split('\n').forEach((l) => push(l, 'err'))
              const code0 = j.run?.code
              push(`[${j.engine || (ccLang === 'c' ? 'gcc' : 'g++')} · exit ${code0 === null || code0 === undefined ? '—' : code0}${j.time ? ` · ${j.time}` : ''}]`, code0 === 0 && !cerr ? 'ok' : 'err')
            } catch {
              push('cc: execution failed — the toolchain is unreachable right now', 'err')
            } finally {
              setBusy(false)
            }
          })()
          break
        }

        case 'redfetch':
        case 'neofetch':
        case 'fastfetch': {
          const up = Math.floor((Date.now() - st.sessionStart) / 1000)
          const info = [
            `${userSlug}@${host}`,
            '-----------------',
            `OS: ${REDSEC.distro} ${REDSEC.version} “${REDSEC.codename}” ${REDSEC.arch} (${REDSEC.channel})`,
            `Host: Browser Device (idb0 virtualization)`,
            `Kernel: ${REDSEC.kernel}`,
            `Uptime: ${Math.floor(up / 3600)}h ${Math.floor((up % 3600) / 60)}m ${up % 60}s`,
            `Packages: ${pkgCount()} (pkg), ${st.installedApps.filter((a) => a.status === 'installed').length} (redsec-apps)`,
            `Shell: rsh ${REDSEC.sh}`,
            `Resolution: ${window.screen.width}x${window.screen.height}`,
            `DE: ${REDSEC.de} 6.0`,
            `WM: ${REDSEC.wm}`,
            `Theme: Deep Ocean [Black Sea]`,
            `Neural: ${NEURAL_MODEL} (activated · ${neuralSnap().activations} act.)`,
            `Terminal: redsec-term`,
            `CPU: ${navigator.hardwareConcurrency || 4} cores`,
            `Memory: ${Math.round((((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4) * 1024) * 0.31)}MiB / ${((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4) * 1024}MiB`,
            `Disk (idb0): ${fmtSize(fs.usedSize())} · ${fs.fileCount()} files`,
          ]
          /* Task 58 — a custom fastfetch logo replaces the kernel swirl art */
          const cfg = ffLoad()
          if (cfg) {
            const art = await ffGenerateArt(cfg)
            if (art.length) {
              const hue = cfg.color === 'rainbow' || cfg.effect === 'rainbow'
              const base = cfg.effect !== 'rainbow' && cfg.color !== 'rainbow' ? FF_NAMED[cfg.color] || cfg.color : ''
              const pad = (cfg.cols || FF_MAX_COLS) + 2
              const rows2 = Math.max(art.length, info.length)
              const out: Line[] = []
              for (let i = 0; i < rows2; i++) {
                let color: string | undefined
                if (hue) color = `hsl(${(i * 18) % 360} 95% 62%)`
                else if (cfg.effect === 'fade') {
                  const t2 = art.length > 1 ? i / (art.length - 1) : 0
                  const hex = base || FF_NAMED.cyan
                  const r = parseInt(hex.slice(1, 3), 16)
                  const g = parseInt(hex.slice(3, 5), 16)
                  const b = parseInt(hex.slice(5, 7), 16)
                  color = `rgba(${r}, ${g}, ${b}, ${(1 - t2 * 0.75).toFixed(2)})`
                } else if (base) color = base
                out.push({ id: idRef.current++, text: `${(art[i] || '').padEnd(pad)} ${info[i] || ''}`, kind: 'out', color })
              }
              setLines((prev) => [...prev, ...out])
              break
            }
          }
          const rows = Math.max(SWIRL_ART.length, info.length)
          for (let i = 0; i < rows; i++) {
            push(`${(SWIRL_ART[i] || '                  ').padEnd(22)} ${info[i] || ''}`, i < SWIRL_ART.length ? 'red' : i < 2 ? 'ok' : 'out')
          }
          break
        }

        /* ---------------- Task 58 — custom fastfetch / custom matrix rain ---------------- */
        case 'custom': {
          const sub = (rest[0] || '').toLowerCase()
          const ffUsage = () => {
            push('custom fastfetch — turn ANY file into the fetch logo (ASCII art):', 'head')
            push('  custom fastfetch <file>        image · text · gif · video file → ASCII logo (saved)', 'out')
            push('  custom fastfetch color <c>     ' + Object.keys(FF_NAMED).join(' · ') + ' · #hex · rainbow', 'out')
            push('  custom fastfetch effect <e>    none · rainbow · fade', 'out')
            push(`  custom fastfetch width <n>     ASCII width ${FF_MIN_COLS}-${FF_MAXW_COLS} columns (default ${FF_MAX_COLS})`, 'out')
            push('  custom fastfetch preview       render the current logo + system info', 'out')
            push('  custom fastfetch reset         back to the REDSEC kernel swirl', 'out')
          }
          const mxUsage = () => {
            push('custom matrix rain — restyle the digital rain:', 'head')
            push('  custom matrix rain color <c>   ' + Object.keys(MATRIX_COLORS).join(' · ') + ' · rainbow · #hex', 'out')
            push('  custom matrix rain lang <l>    ' + Object.keys(MATRIX_LANGS).join(' · '), 'out')
            push('  custom matrix rain speed <1-10>', 'out')
            push('  custom matrix rain density <1-10>', 'out')
            push('  custom matrix rain demo        start the rain with the new style', 'out')
            push('  custom matrix rain reset       defaults (green · katakana · 5 · 5)', 'out')
          }
          if (sub === 'fastfetch' || sub === 'fetch') {
            const sub2 = (rest[1] || '').toLowerCase()
            const cfg = ffLoad()
            if (!sub2) {
              if (cfg) {
                push(`fastfetch logo: "${cfg.name}" (${cfg.srcKind}) · color ${cfg.color} · effect ${cfg.effect} · width ${cfg.cols || FF_MAX_COLS} cols`, 'ok')
                push(`fastfetch renders it on every ${'redfetch'} / fastfetch run.`, 'dim')
              } else push('fastfetch logo: REDSEC kernel swirl (default — nothing custom yet)', 'dim')
              ffUsage()
              break
            }
            if (sub2 === 'reset') {
              ffSave(null)
              push('fastfetch logo reset to the REDSEC kernel swirl ✓', 'ok')
              break
            }
            if (sub2 === 'preview') {
              if (!cfg) {
                push('no custom logo yet — custom fastfetch <file> first', 'err')
                break
              }
              await runCommand('fastfetch')
              break
            }
            if (sub2 === 'color') {
              const val = (rest[2] || '').toLowerCase()
              if (!val) {
                push(`current color: ${cfg?.color || 'default'} — pick: ${Object.keys(FF_NAMED).join(' ')} rainbow #hex`, 'dim')
                break
              }
              if (!cfg) {
                push('no custom logo yet — set one first: custom fastfetch <file>', 'err')
                break
              }
              if (val === 'rainbow') {
                ffSave({ ...cfg, color: 'rainbow', effect: 'rainbow' })
                push('logo color → RAINBOW 🌈 — every fastfetch row cycles the spectrum', 'ok')
              } else if (!FF_NAMED[val] && !/^#[0-9a-f]{6}$/i.test(val)) {
                push(`custom fastfetch: unknown color "${val}" — named colors or #rrggbb`, 'err')
                break
              } else {
                ffSave({ ...cfg, color: FF_NAMED[val] || val, effect: cfg.effect === 'rainbow' ? 'none' : cfg.effect })
                push(`logo color → ${val} ✓ — run fastfetch to see it`, 'ok')
              }
              break
            }
            if (sub2 === 'effect') {
              const val = (rest[2] || '').toLowerCase()
              if (!cfg) {
                push('no custom logo yet — set one first: custom fastfetch <file>', 'err')
                break
              }
              if (!['none', 'rainbow', 'fade'].includes(val)) {
                push('custom fastfetch: effect must be none · rainbow · fade', 'err')
                break
              }
              ffSave({ ...cfg, effect: val as FFConfig['effect'], color: val === 'rainbow' ? 'rainbow' : cfg.color })
              push(`logo effect → ${val} ✓`, 'ok')
              break
            }
            /* custom fastfetch width <n> — re-render the logo at a new ASCII width */
            if (sub2 === 'width') {
              const n = parseInt(rest[2] || '', 10)
              if (!cfg) {
                push('no custom logo yet — set one first: custom fastfetch <file>', 'err')
                break
              }
              if (!Number.isFinite(n) || n < FF_MIN_COLS || n > FF_MAXW_COLS) {
                push(`custom fastfetch: width must be ${FF_MIN_COLS}-${FF_MAXW_COLS} columns`, 'err')
                break
              }
              const next: FFConfig = { ...cfg, cols: n }
              ffSave(next)
              push(`logo width → ${n} columns — re-rendering…`, 'dim')
              setBusy(true)
              const wArt = await ffGenerateArt({ ...next, art: undefined })
              setBusy(false)
              if (wArt.length) {
                ffSaveWithArt(next, wArt)
                push(`✓ logo re-rendered at ${n} columns (${wArt.length} rows) — run fastfetch to see it`, 'ok')
                wArt.slice(0, 6).forEach((l) => pushColored(l.slice(0, n), cfg.color === 'rainbow' || cfg.effect === 'rainbow' ? '#a78bfa' : FF_NAMED[cfg.color] || '#22d3ee'))
                if (wArt.length > 6) push(`  … ${wArt.length - 6} more rows`, 'dim')
              } else push('could not re-render the source — width saved anyway', 'err')
              break
            }
            /* custom fastfetch <file> — the real converter */
            const filePath = rest.slice(1).join(' ').trim()
            if (!filePath) {
              ffUsage()
              break
            }
            const hit = resolveFile(filePath, username)
            if (!hit || !hit.node) {
              push(`custom fastfetch: no file named "${filePath}" — try one from File Manager (photos, videos, documents…)`, 'err')
              break
            }
            const node = hit.node
            const kind = ffKindFor(node.name)
            push(`resolving "${node.name}" (${kind})…`, 'dim')
            const url = await ffSourceUrl(node)
            if (!url && kind !== 'text') {
              push('custom fastfetch: this file has no readable stream (system stub?)', 'err')
              break
            }
            setBusy(true)
            push(`converting "${node.name}" → ASCII art (${kind} · ${cfg?.cols || FF_MAX_COLS} cols)…`, 'dim')
            const art = await ffGenerateArt({ srcId: node.id, srcUrl: url, srcKind: kind, name: node.name, color: cfg?.color || 'cyan', effect: cfg?.effect || 'none', cols: cfg?.cols })
            setBusy(false)
            if (!art.length) {
              push(`custom fastfetch: could not decode "${node.name}" — the stream is unreadable in this browser`, 'err')
              break
            }
            const next: FFConfig = { srcId: node.id, srcUrl: url, srcKind: kind, name: node.name, color: cfg?.color || 'cyan', effect: cfg?.effect || 'none', cols: cfg?.cols }
            ffSaveWithArt(next, art)
            push(`✓ "${node.name}" is now the fastfetch logo (${art.length} rows) — ${art.length} lines of pure ASCII`, 'ok')
            art.slice(0, 8).forEach((l) => pushColored(l.slice(0, next.cols || FF_MAX_COLS), '#22d3ee'))
            if (art.length > 8) push(`  … ${art.length - 8} more rows — run ${'fastfetch'} to see the full logo beside the system info`, 'dim')
            useOS.getState().notify({ title: 'fastfetch logo updated', body: `"${node.name}" → ASCII art · run fastfetch`, kind: 'success', emoji: '🎨', app: 'terminal' })
            break
          }
          if (sub === 'matrix') {
            /* "custom matrix rain <opt> <val>" — the literal word 'rain' is skipped */
            const mrest = (rest[1] || '').toLowerCase() === 'rain' ? rest.slice(2) : rest.slice(1)
            const sub2 = (mrest[0] || '').toLowerCase()
            const cfg = matrixLoad()
            const val2 = (mrest[1] || '').toLowerCase()
            if (!sub2) {
              push(`matrix rain style: color ${cfg.color} · lang ${cfg.lang} · speed ${cfg.speed} · density ${cfg.density}`, 'ok')
              mxUsage()
              break
            }
            if (sub2 === 'reset') {
              matrixSave({ color: 'green', lang: 'katakana', speed: 5, density: 5 })
              push('matrix rain reset — green · katakana · speed 5 · density 5 ✓', 'ok')
              break
            }
            if (sub2 === 'color') {
              if (!val2) {
                push(`current color: ${cfg.color} — pick: ${Object.keys(MATRIX_COLORS).join(' ')} rainbow #hex`, 'dim')
                break
              }
              if (val2 !== 'rainbow' && !MATRIX_COLORS[val2] && !/^#[0-9a-f]{6}$/i.test(val2)) {
                push(`custom matrix rain: unknown color "${val2}"`, 'err')
                break
              }
              matrixSave({ ...cfg, color: val2 })
              push(`rain color → ${val2}${val2 === 'rainbow' ? ' 🌈 (every line a new hue)' : ''} ✓`, 'ok')
              break
            }
            if (sub2 === 'lang' || sub2 === 'language') {
              if (!val2) {
                push(`current language: ${cfg.lang} (${MATRIX_LANGS[cfg.lang]?.label || '?'})`, 'dim')
                Object.entries(MATRIX_LANGS).forEach(([k, v]) => push(`  ${k.padEnd(12)} ${v.label}   e.g. ${v.chars.slice(0, 14)}`, 'out'))
                break
              }
              if (!MATRIX_LANGS[val2]) {
                push(`custom matrix rain: unknown language "${val2}" — try: ${Object.keys(MATRIX_LANGS).join(' ')}`, 'err')
                break
              }
              matrixSave({ ...cfg, lang: val2 })
              push(`rain alphabet → ${val2} (${MATRIX_LANGS[val2].label}) ✓`, 'ok')
              break
            }
            if (sub2 === 'speed' || sub2 === 'density') {
              const n = parseInt(val2, 10)
              if (!Number.isFinite(n) || n < 1 || n > 10) {
                push(`custom matrix rain: ${sub2} must be 1-10`, 'err')
                break
              }
              matrixSave({ ...cfg, [sub2]: n } as MatrixConfig)
              push(`rain ${sub2} → ${n}/10 ✓`, 'ok')
              break
            }
            if (sub2 === 'demo') {
              push('starting the rain with your style…', 'dim')
              startMatrixRain()
              break
            }
            mxUsage()
            break
          }
          push('usage: custom fastfetch <file> — or — custom matrix rain <color|lang|speed|density|demo>', 'err')
          break
        }

        /* ---------------- Task 58 — matrix rain ---------------- */
        case 'matrix': {
          const arg1 = (rest[0] || '').toLowerCase()
          if (arg1 === 'rain' || !arg1) {
            if (rainIvRef.current) {
              stopMatrixRain(false)
              push('matrix rain stopped.', 'ok')
            } else {
              startMatrixRain()
            }
          } else if (arg1 === 'stop') {
            stopMatrixRain(false)
            push('matrix rain stopped.', 'ok')
          } else {
            push('usage: matrix rain — or — matrix rain stop', 'dim')
          }
          break
        }

        case 'scan':
        case 'shield':
        case 'velikan':
        case 'av': {
          const arg = argStr.trim().toLowerCase()
          if (!arg || arg === 'status' || arg.startsWith('status')) {
            const s = avLoad()
            push(`${AV_IDENTITY.service} — ${s.realTime ? 'active (running)' : 'paused (real-time off)'}`, s.realTime ? 'ok' : 'err')
            push(`engine ${AV_IDENTITY.engine} · defs ${s.defs} · ${SIGNATURES.length} signatures`, 'out')
            push(`last scan: ${s.lastScan ? `${new Date(s.lastScan).toLocaleString()} (${s.lastScanType})` : 'never'} — threats: ${s.lastCount}`, 'out')
            push(`quarantined: ${s.quarantine.length} · real-time blocks: ${s.blocks.length}`, 'out')
            push('run `scan quick` or `scan full` for a virus scan', 'dim')
            break
          }
          if (arg !== 'quick' && arg !== 'full') {
            push('usage: scan [quick|full] — or: velikan status', 'dim')
            break
          }
          const type = arg as 'quick' | 'full'
          push(`Starting ${type} scan — ${AV_IDENTITY.product} ${AV_IDENTITY.engine} (defs ${avLoad().defs})…`, 'dim')
          void avScan(type, useOS.getState().installedApps).then((r) => {
            if (r.threats === 0) {
              push(`Scan complete: ${r.files} objects checked in ${(r.ms / 1000).toFixed(1)}s — no threats found.`, 'ok')
              useOS.getState().notify({ title: '✅ Scan clean', body: `${r.files} objects scanned — no threats found.`, kind: 'success', emoji: '🛡️', app: 'shield' })
            } else {
              push(`Scan complete: ${r.files} objects checked in ${(r.ms / 1000).toFixed(1)}s.`, 'out')
              r.items.forEach((item) => {
                push(`  ⚠ ${item.path} — ${item.verdict.toUpperCase()}`, 'err')
                item.threats.forEach((t) => push(`     ${t.name} (${t.severity}) — ${t.snippet.slice(0, 60)}…`, 'err'))
              })
              push(`${r.threats} detection(s) — open the Velikan app to quarantine them.`, 'err')
              useOS.getState().notify({ title: `🦠 Velikan scan: ${r.threats} threat(s) found`, body: 'Open the Velikan app to quarantine.', kind: 'error', emoji: '🦠', app: 'shield' })
            }
          })
          break
        }

        case 'clear': {
          setLines([])
          break
        }

        case 'date': {
          const d = osNow(st.autoTime, st.manualClock)
          push(d.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }), 'out')
          push(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }), 'ok')
          break
        }

        case 'whoami': {
          push(asRoot ? 'root' : st.username, 'ok')
          break
        }

        case 'ls': {
          const flags = rest.filter((r) => r.startsWith('-')).join('')
          const args2 = rest.filter((r) => !r.startsWith('-'))
          let kids: ReturnType<typeof fs.children>
          let label = cur.label
          if (args2[0]) {
            const target = resolveDir(args2[0], username, cur)
            if (!target) {
              push(`ls: cannot access '${args2[0]}': No such file or directory`, 'err')
              break
            }
            kids = target.kind === 'fsroot' ? fs.all().filter((n) => n.parent === null && !n.trashed) : fs.children(target.nodeId || 'documents')
            label = target.label
          } else if (cur.kind === 'fsroot') {
            kids = fs.all().filter((n) => n.parent === null && !n.trashed)
          } else if (cur.kind === 'node') {
            kids = fs.children(cur.nodeId || 'documents')
          } else {
            kids = fs.all().filter((n) => n.parent === null && !n.trashed && !n.meta?.system)
            label = '~'
          }
          if (!kids.length) {
            push(`  (${label} is empty)`, 'dim')
            break
          }
          const long = flags.includes('l') || flags.includes('a')
          kids
            .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1))
            .forEach((n) => {
              if (long) {
                const perm = n.kind === 'folder' ? 'drwxr-xr-x' : '-rw-r--r--'
                const owner = n.meta?.system ? 'root root' : `${userSlug} ${userSlug}`
                const date = new Date(n.modifiedAt).toLocaleDateString([], { month: 'short', day: '2-digit' })
                push(`  ${perm}  ${owner}  ${String(fmtSize(n.size || 0)).padStart(8)}  ${date}  ${n.name}${n.kind === 'folder' ? '/' : ''}`, 'out')
              } else {
                push(`  ${n.kind === 'folder' ? '📁' : '📄'}  ${n.name}${n.kind === 'file' && n.size ? `  ${fmtSize(n.size)}` : ''}`, 'out')
              }
            })
          push(`  ${kids.length} item${kids.length === 1 ? '' : 's'} in ${label}`, 'dim')
          break
        }

        case 'open': {
          if (!argStr) {
            push('usage: open <app|file>   e.g. open camera', 'err')
            break
          }
          const appId = findAppByName(argStr, st.installedApps)
          if (appId) {
            st.openApp(appId)
            push(`Opening ${APP_META[appId.split(':')[0]]?.name || argStr}…`, 'ok')
            break
          }
          const node = fs.search(argStr).find((n) => !n.trashed)
          if (node) {
            st.openApp('filemanager', { folder: node.parent })
            push(`Opening "${node.name}" in File Manager (${node.parent}/)…`, 'ok')
          } else {
            push(`open: no app or file named "${argStr}"`, 'err')
          }
          break
        }

        case 'power':
        case 'reboot':
        case 'poweroff':
        case 'shutdown':
        case 'halt': {
          if (low === 'power' || low === 'reboot') {
            const sub = low === 'reboot' ? 'restart' : (rest[0] || '').toLowerCase()
            if (sub === 'restart') {
              push('Rebooting ' + REDSEC.distro + '…', 'ok')
              setTimeout(() => useOS.getState().restart(), 500)
            } else if (sub === 'shutdown') {
              push('Shutting down…', 'ok')
              setTimeout(() => useOS.getState().shutdown(), 500)
            } else {
              push('usage: power restart | power shutdown | reboot | poweroff', 'dim')
            }
          } else if (low === 'shutdown' && rest[0] && !rest[0].startsWith('-')) {
            push(`Shutdown scheduled — use "power ${rest[0]}" to confirm.`, 'dim')
          } else {
            push('System is going down for poweroff NOW!', 'ok')
            setTimeout(() => useOS.getState().shutdown(), 500)
          }
          break
        }

        case 'exit': {
          push('logout', 'dim')
          setTimeout(() => useOS.getState().closeWindow(winId), 150)
          break
        }

        case 'performance':
        case 'booster':
        case 'gpu': {
          st.openApp('gpu')
          push('Opening Booster App — GPU console, live monitor & task manager', 'ok')
          break
        }

        /* ---- Unkernel — boot the Linux virtual desktop right from Term X ---- */
        case 'unkernel': {
          st.openApp('unkernel')
          push('Unkernel — booting the Linux virtual desktop…', 'ok')
          break
        }

        /* ---- REDSEC 5.0 commands ---- */
        case 'code': {
          // Code Studio retired in 5.0.1 — the alias now opens OneCompiler
          st.openApp('onecompiler')
          push('Code Studio was retired in REDSEC 5.0.1 — opening OneCompiler instead…', 'ok')
          break
        }
        case 'clock':
        case 'wdt': {
          st.openApp('wdt', { tab: 'world' })
          push('Opening WDT (World Date Time) ▸ World — world clocks · alarms · stopwatch · timer', 'ok')
          break
        }
        case 'calendar': {
          const m = argStr.match(/(\d{4})-(\d{2})-(\d{2})\s+(.+)/)
          if (m) {
            try {
              const evs = JSON.parse(localStorage.getItem('redsec5.cal.events') || '[]')
              evs.push({ id: `ev_${Date.now().toString(36)}`, date: `${m[1]}-${m[2]}-${m[3]}`, title: m[4].trim(), time: new Date().toTimeString().slice(0, 5), color: 'rose' })
              localStorage.setItem('redsec5.cal.events', JSON.stringify(evs))
              push(`📅 Event added: ${m[4].trim()} on ${m[1]}-${m[2]}-${m[3]}`, 'ok')
              st.openApp('wdt', { tab: 'date' })
            } catch {
              push('calendar: failed to save event', 'err')
            }
          } else {
            st.openApp('wdt', { tab: 'date' })
            push('Opening WDT (World Date Time) ▸ Date — tip: calendar add 2026-03-05 Team standup', 'ok')
          }
          break
        }
        case 'taskmgr':
        case 'tasks': {
          st.openApp('gpu')
          push('Opening Booster App ▸ Tasks — live processes, End-task control', 'ok')
          break
        }
        case '2048':
        case 'game': {
          st.openApp('game2048')
          push('2048 — arrow keys / WASD to play. Good luck!', 'ok')
          break
        }
        case 'changelog': {
          push('REDSEC 7.0 “Black Sea” — Secure Edition · changelog', 'ok')
          V7_CHANGELOG.forEach((l, i) => push(`  ${String(i + 1).padStart(2, '0')}. ${l}`, 'dim'))
          push(`Build ${REDSEC.build}-${REDSEC.channel} · kernel ${REDSEC.kernel} · Velikan ${AV.engine} · ${V6_CHANGELOG.length} 6.0 + ${V5_CHANGELOG.length} 5.0 entries in history`, 'dim')
          break
        }
        case 'alarm': {
          const mins = parseInt(argStr, 10)
          if (!Number.isFinite(mins) || mins <= 0) {
            push('usage: alarm <minutes> [label]  — e.g. alarm 25 tea time', 'dim')
            break
          }
          const label = argStr.replace(/^\d+/, '').trim() || 'Terminal alarm'
          const t = window.setTimeout(() => {
            useOS.getState().notify({ title: '⏰ Alarm', body: label, kind: 'warn', app: 'terminal' })
          }, mins * 60000)
          timersRef.current.push(t)
          push(`⏰ Alarm set: ${label} in ${mins} min`, 'ok')
          break
        }

        case 'dnd': {
          const on = /on|enable|true|1/.test(argStr)
          const off = /off|disable|false|0/.test(argStr)
          const next = on ? true : off ? false : !st.dnd
          st.set({ dnd: next })
          push(next ? 'Do Not Disturb ON — new alerts arrive silently in the notification center' : 'Do Not Disturb OFF — toasts & sounds restored', next ? 'ok' : 'out')
          break
        }

        case 'backup': {
          push('═══ ' + REDSEC.distro + ' files backup ═══', 'head')
          push('Packing every OS file into a ZIP (tar-like archive)…', 'dim')
          import('@/lib/os/exportZip')
            .then(({ exportFsZip }) =>
              exportFsZip({
                onProgress: (p) => {
                  if (p.done % 25 === 0) push(`  packing ${p.done}/${p.total} — ${p.name}`, 'dim')
                },
              })
            )
            .then((r) => {
              if (!r) throw new Error('nothing to export')
              push(`✓ ${r.files} files packed (${(r.size / 1024 / 1024).toFixed(1)} MB)${r.skipped ? ` · ${r.skipped} remote → .URL.txt stubs` : ''}`, 'ok')
              push('Download started — check your browser downloads.', 'out')
              useOS.getState().notify({ title: 'Backup download started', body: `${r.files} files packed`, kind: 'success', emoji: '⬇️' })
            })
            .catch(() => push('✗ backup failed — nothing to pack or export error', 'err'))
          break
        }

        case 'fullscreen':
        case 'full': {
          const active = isFullscreen()
          void (active ? exitFullscreen() : enterFullscreen()).then((ok) => {
            if (!ok && !active) {
              push('✗ full screen was blocked by the browser — click the page once, then try again', 'err')
              push('  (or open the OS in its own tab and press F11)', 'dim')
            } else {
              const nowActive = isFullscreen()
              push(nowActive ? `⛶ FULL SCREEN ON — ${window.screen.width} × ${window.screen.height} · F11/Esc to exit` : '⛶ Full screen OFF — windowed mode restored', 'ok')
            }
          })
          break
        }

        case 'clipboard': {
          const hist = st.clipboardHistory
          if (hist.length === 0) push('Clipboard history is empty — copy anything with Ctrl+C', 'dim')
          else {
            push(`Clipboard history (${hist.length}) — newest first:`, 'ok')
            hist.slice(0, 10).forEach((c, i) => push(`  ${c.pinned ? '📌' : ' '} ${i + 1}. ${c.text.length > 64 ? c.text.slice(0, 64) + '…' : c.text}`, 'out'))
          }
          st.set({ clipOpen: true })
          break
        }

        case 'snip': {
          st.set({ runOpen: false })
          window.dispatchEvent(new Event('os-region-shot'))
          push('Region snip started — drag across the screen to capture', 'ok')
          break
        }

        case 'note': {
          st.addQuickNote()
          push('Quick note created (Win+N toggles sticky notes)', 'ok')
          break
        }

        case 'notes': {
          st.set({ quickNotesOpen: !st.quickNotesOpen })
          push(st.quickNotesOpen ? 'Quick notes shown' : 'Quick notes hidden', 'ok')
          break
        }

        case 'vdesk': {
          const sub = argStr.trim().toLowerCase()
          const count = useOS.getState().vdeskCount
          const cur = useOS.getState().vdeskActive
          if (!sub) {
            for (let i = 0; i < count; i++) {
              const wins = st.windows.filter((w) => (w.desk ?? 0) === i)
              push(`  desktop ${i + 1}${i === cur ? '  ← current' : ''}   ${wins.length} window${wins.length === 1 ? '' : 's'}`, i === cur ? 'ok' : 'out')
            }
            push(`vdesk next|prev|new|<n> — Win+Ctrl+←/→ or Win+Tab`, 'dim')
          } else if (sub === 'next') {
            st.cycleDesktop(1)
            push(`→ desktop ${useOS.getState().vdeskActive + 1}`, 'ok')
          } else if (sub === 'prev' || sub === 'previous') {
            st.cycleDesktop(-1)
            push(`← desktop ${useOS.getState().vdeskActive + 1}`, 'ok')
          } else if (sub === 'new' || sub === 'add') {
            st.addDesktop()
          } else if (/^\d+$/.test(sub)) {
            const n = parseInt(sub) - 1
            if (n >= 0 && n < count) {
              st.switchDesktop(n)
              push(`→ desktop ${n + 1}`, 'ok')
            } else push(`vdesk: no desktop ${sub} (have ${count})`, 'err')
          } else if (sub === 'close') {
            st.removeDesktop(cur)
          } else {
            push(`vdesk: unknown option '${sub}'`, 'err')
          }
          break
        }

        case 'mixer': {
          const parts = argStr.trim().split(/\s+/).filter(Boolean)
          if (parts.length === 0) {
            st.set({ mixerOpen: true })
            push('Volume mixer opened', 'ok')
            const vols = useOS.getState().appVolumes
            const entries = Object.entries(vols).filter(([, v]) => v !== 100)
            if (entries.length === 0) push('All apps at default 100% — try: mixer <app> <0-100>', 'dim')
            else {
              push('Custom app levels:', 'head')
              entries.forEach(([id, v]) => {
                const label = id.startsWith('inst:')
                  ? st.installedApps.find((a) => a.id === id.slice(5))?.name || id
                  : id
                push(`  ${String(v).padStart(3)}%  ${label}`, 'out')
              })
            }
          } else if (parts[0] === 'reset' || parts[0] === 'clear') {
            st.set({ appVolumes: {} })
            push('All app volumes reset to 100%', 'ok')
          } else {
            const target = resolveRunTarget(parts[0], st.installedApps)
            const vol = parseInt(parts[1] || '')
            if (!target) push(`mixer: no app named '${parts[0]}'`, 'err')
            else if (isNaN(vol) || vol < 0 || vol > 100) push('mixer: volume must be 0-100 — e.g. mixer youtube 40', 'err')
            else {
              st.setAppVolume(target, vol)
              const label = target.startsWith('inst:') ? st.installedApps.find((a) => a.id === target.slice(5))?.name || target : target
              push(`${label} → ${vol}%${vol === 0 ? ' (muted)' : ''}`, 'ok')
            }
          }
          break
        }

        case 'solo': {
          const name = argStr.trim()
          if (!name) {
            const cur = st.mixerSolo
            if (cur) {
              const label = cur.startsWith('inst:') ? st.installedApps.find((a) => a.id === cur.slice(5))?.name || cur : cur
              push(`Solo active: ${label} — all other apps muted`, 'ok')
            } else push('No solo app. Try: solo <app> — e.g. solo youtube', 'dim')
          } else if (name === 'off' || name === 'stop' || name === 'clear') {
            st.set({ mixerSolo: null })
            push('Solo off — all apps back to their own levels', 'ok')
          } else {
            const target = resolveRunTarget(name, st.installedApps)
            if (!target) push(`solo: no app named '${name}'`, 'err')
            else {
              st.set({ mixerSolo: target })
              const label = target.startsWith('inst:') ? st.installedApps.find((a) => a.id === target.slice(5))?.name || target : target
              push(`🎧 Solo: ${label} — every other app muted (solo off to undo)`, 'ok')
            }
          }
          void import('@/lib/os/mixer').then((m) => m.applyMixer())
          break
        }

        case 'run': {
          if (!argStr) {
            st.set({ runOpen: true })
            push('Run dialog opened', 'ok')
          } else {
            const target = argStr.trim()
            const appId = resolveRunTarget(target, st.installedApps)
            if (appId) {
              st.openApp(appId)
              push(`run: launching ${target}…`, 'ok')
            } else if (/^https?:\/\//i.test(target) || /^[\w-]+(\.[\w-]+)+/.test(target)) {
              st.openApp('browser', { url: /^https?:\/\//i.test(target) ? target : `https://${target}` })
              push(`run: opening ${target} in browser…`, 'ok')
            } else {
              push(`run: cannot find '${target}'`, 'err')
            }
          }
          break
        }

        case 'echo': {
          push(argStr, 'out')
          break
        }

        case 'mkdir': {
          if (!argStr) {
            push('usage: mkdir <name>', 'err')
            break
          }
          fs.createFolder('documents', argStr.replace(/[\\/]/g, '-'))
            .then((n) => push(`Created documents/${n.name}`, 'ok'))
            .catch(() => push('mkdir: failed', 'err'))
          break
        }

        case 'rm': {
          if (!argStr) {
            push('usage: rm <name>', 'err')
            break
          }
          const node = fs.search(argStr).find((n) => !n.trashed)
          if (!node) {
            push(`rm: "${argStr}" not found`, 'err')
            break
          }
          if (node.meta?.locked || node.meta?.root || node.meta?.system) {
            push(`rm: "${node.name}": Permission denied — protected system item${asRoot ? '' : ' (even with sudo)'}`, 'err')
            break
          }
          fs.trash(node.id)
            .then(() => push(`Moved "${node.name}" to Bin`, 'ok'))
            .catch(() => push('rm: failed', 'err'))
          break
        }

        /* ---------------- distro — Linux/BSD training terminals (simulated) ---------------- */
        case 'distro': {
          const sub = (rest[0] || '').toLowerCase()
          if (!sub || sub === 'help' || sub === 'list') {
            push('distro — Linux/BSD terminal TRAINING environments inside Term X', 'head')
            push('  (simulated command surface — REDSEC is a native OS, not Linux/BSD; nothing installs, nothing breaks)', 'dim')
            const linux = DISTROS.filter((x) => x.family === 'linux')
            const bsd = DISTROS.filter((x) => x.family === 'bsd')
            push(`linux (${linux.length}): ${linux.map((x) => x.id).join(', ')}`, 'out')
            push(`bsd   (${bsd.length}): ${bsd.map((x) => x.id).join(', ')}`, 'out')
            push('usage: distro <name> — enter · distro off — leave · distro status — current', 'out')
            push('inside: ' + 'apt/pacman/dnf/yum/zypper/apk/emerge/pkg/pkg_add/pkgin · systemctl · journalctl · ufw · firewall-cmd · ip · ping · neofetch · nmap (training)', 'dim')
            if (distroRef.current) push(`active: ${distroRef.current}`, 'ok')
            else push('not in a distro — try: distro kali · distro arch · distro fedora · distro freebsd', 'dim')
            break
          }
          if (sub === 'off' || sub === 'exit') {
            if (!distroRef.current) {
              push('distro: not active', 'dim')
              break
            }
            distroRef.current = ''
            setDistroId('')
            push('distro: left the training terminal — back to native REDSEC sh', 'ok')
            break
          }
          if (sub === 'status') {
            const dNow = findDistro(distroRef.current)
            push(dNow ? `active distro: ${dNow.name} (${dNow.family}) — ${dNow.pmLabel} · distro off to leave` : 'no distro active — native REDSEC sh', 'out')
            break
          }
          const dSel = findDistro(sub)
          if (!dSel) {
            push(`distro: unknown system '${sub}' — try distro list`, 'err')
            break
          }
          distroRef.current = dSel.id
          setDistroId(dSel.id)
          push(`┌─[ ${dSel.name} · TRAINING TERMINAL (simulated) ]─┐`, 'head')
          push(`│ family: ${dSel.family.toUpperCase()} · kernel: ${dSel.kernelTag}`)
          push(`│ package manager: ${dSel.pmLabel} · suite: ${dSel.suite}`)
          push('│ every code runs in the simulator — no real packages, no real network.', 'dim')
          push(`│ try: ${dSel.pm === 'apt' ? 'apt update · apt install nmap · systemctl status ssh' : dSel.pm === 'pacman' ? 'pacman -Syu · pacman -S git · systemctl status ssh' : dSel.pm === 'pkg' ? 'pkg update · pkg install git · service sshd status' : `${dSel.pm} update · ${dSel.pm} install git`}`, 'dim')
          push('└─ type "distro off" to return to native REDSEC sh ─┘', 'head')
          break
        }

        /* ---------------- git — server-side version control (/api/git · isomorphic-git) ---------------- */
        case 'git': {
          const toks = tokenize(argStr)
          const sub = (toks[0] || '').toLowerCase()
          const gargs = toks.slice(1)
          if (!sub || sub === 'help' || sub === '-h' || sub === '--help') {
            push('git — version control for REDSEC OS · real repos on the server (/api/git)', 'head')
            GIT_USAGE.forEach(([c, d]) => push(`  ${c.padEnd(30)} ${d}`, 'out'))
            push('tip: when exactly one repo exists you can omit its name — it is picked automatically', 'dim')
            break
          }
          const gitPost = (body: Record<string, unknown>, label: string) => {
            setBusy(true)
            void fetch('/api/git', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
              .then((r) => r.json())
              .then((j: { ok?: boolean; error?: string; log?: string[] }) => {
                if (j.ok) (j.log || ['done ✓']).forEach((l) => push(l, l.startsWith('✓') ? 'ok' : 'out'))
                else {
                  push(`git: ${j.error || 'operation failed'}`, 'err')
                  if (j.log?.length) pushMany(j.log, 'dim')
                }
              })
              .catch(() => push(`git: ${label} failed — could not reach /api/git (is the server running?)`, 'err'))
              .finally(() => setBusy(false))
          }
          /* default repo arg — asks the server which repos exist; uses the only one when there is exactly one */
          const withRepo = (given: string | undefined, build: (repo: string) => void) => {
            void (async () => {
              let repo = given
              if (!repo) {
                try {
                  const r = await fetch('/api/git', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'repos' }) })
                  const j = (await r.json()) as { ok?: boolean; repos?: Array<{ repo: string }> }
                  const list = j.ok ? j.repos || [] : []
                  if (list.length === 1) {
                    repo = list[0].repo
                    push(`(no repo given — using "${repo}")`, 'dim')
                  } else if (!list.length) push('git: no repositories yet — `git clone <url>` or `git init <name>` first', 'err')
                  else push(`git: ${list.length} repos on the server — specify one (see \`git repos\`)`, 'err')
                } catch {
                  push('git: could not reach /api/git — is the server running?', 'err')
                  return
                }
              }
              if (repo) build(repo)
            })()
          }
          const mi = gargs.findIndex((a) => a === '-m' || a === '--message')
          const msgArg = mi >= 0 ? gargs[mi + 1] : undefined
          const ni = gargs.findIndex((a) => a === '-n')
          const nArg = ni >= 0 ? gargs[ni + 1] : undefined
          const pos = gargs.filter((a, i) => !a.startsWith('-') && !(mi >= 0 && i === mi + 1) && !(ni >= 0 && i === ni + 1))
          switch (sub) {
            case 'repos':
              gitPost({ op: 'repos' }, 'repos')
              break
            case 'init':
              if (!pos[0]) push('usage: git init <name>', 'err')
              else gitPost({ op: 'init', repo: pos[0] }, 'init')
              break
            case 'clone': {
              const rawUrl = pos[0]
              if (!rawUrl) {
                push('usage: git clone <url> [name]', 'err')
                break
              }
              const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`
              const name = pos[1] || deriveGitRepoName(url)
              setBusy(true)
              void (async () => {
                try {
                  const r = await fetch('/api/git', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ op: 'clone', url, repo: name }),
                  })
                  const j = (await r.json()) as { ok?: boolean; error?: string; log?: string[] }
                  if (j.ok) {
                    ;(j.log || ['✓ Cloned']).forEach((l) => push(l, l.startsWith('✓') ? 'ok' : 'out'))
                    push('Saving the working tree into the File Manager (Downloads ▸ Git Repos ▸ ' + name + ')…', 'dim')
                    const res = await pullRepoIntoFSWithNotify(name, { onLine: (l) => push(l, 'dim'), limit: 400 })
                    if (res.ok) {
                      push(`✓ ${res.pulled} file(s) stored in the File Manager — ${res.folderPath}`, 'ok')
                      if (res.skipped) push(`(${res.skipped} large/binary file(s) skipped — listed, not copied)`, 'dim')
                    } else {
                      push(`git: clone ok, but the File Manager save failed: ${res.error || 'unknown'}`, 'err')
                    }
                  } else {
                    push(`git: ${j.error || 'clone failed'}`, 'err')
                    if (j.log?.length) pushMany(j.log, 'dim')
                  }
                } catch {
                  push('git: clone failed — could not reach /api/git (is the server running?)', 'err')
                } finally {
                  setBusy(false)
                }
              })()
              break
            }
            case 'save': {
              const repoName = pos[0]
              if (!repoName) {
                push('usage: git save <repo> — re-pull a cloned repo into the File Manager', 'err')
                break
              }
              setBusy(true)
              void (async () => {
                try {
                  const res = await pullRepoIntoFSWithNotify(repoName, { onLine: (l) => push(l, 'dim'), limit: 400 })
                  if (res.ok) push(`✓ ${res.pulled} file(s) stored — ${res.folderPath}`, 'ok')
                  else push(`git: save failed: ${res.error || 'unknown'}`, 'err')
                } catch {
                  push('git: save failed — could not reach the OS file engine', 'err')
                } finally {
                  setBusy(false)
                }
              })()
              break
            }
            case 'status':
              withRepo(pos[0], (repo) => gitPost({ op: 'status', repo }, 'status'))
              break
            case 'add':
              withRepo(pos[0], (repo) => gitPost({ op: 'add', repo, paths: pos.slice(1).length ? pos.slice(1) : undefined }, 'add'))
              break
            case 'commit': {
              if (!msgArg || !msgArg.trim()) {
                push('usage: git commit <repo> -m "message"', 'err')
                break
              }
              withRepo(pos[0], (repo) => gitPost({ op: 'commit', repo, message: msgArg, name: st.username, email: `${userSlug}@redsec.os` }, 'commit'))
              break
            }
            case 'log': {
              const count = nArg ? Math.max(1, Math.min(50, parseInt(nArg, 10) || 10)) : 10
              withRepo(pos[0], (repo) => gitPost({ op: 'log', repo, count }, 'log'))
              break
            }
            case 'branch':
              withRepo(pos[0], (repo) => gitPost(pos[1] ? { op: 'branch', repo, branch: pos[1] } : { op: 'branch', repo }, 'branch'))
              break
            case 'checkout':
              /* git checkout <repo> <branch> — or `git checkout <branch>` when one repo exists */
              if (pos.length === 1) withRepo(undefined, (repo) => gitPost({ op: 'checkout', repo, branch: pos[0] }, 'checkout'))
              else if (pos[1]) withRepo(pos[0], (repo) => gitPost({ op: 'checkout', repo, branch: pos[1] }, 'checkout'))
              else push('usage: git checkout <repo> <branch>   (or: git checkout <branch> with a single repo)', 'err')
              break
            case 'push': {
              /* git push <repo> <url> [token] — or, with a single repo on the server: git push <url> [token] */
              const urlIdx = pos.findIndex((a) => looksLikeGitUrl(a))
              if (urlIdx < 0) {
                push('usage: git push <repo> <url> [token]', 'err')
                break
              }
              const token = pos[urlIdx + 1]
              const givenRepo = urlIdx > 0 ? pos[0] : undefined
              const pushUrlRaw = pos[urlIdx]
              const pushUrl = /^https?:\/\//i.test(pushUrlRaw) ? pushUrlRaw : `https://${pushUrlRaw}`
              withRepo(givenRepo, (repo) => gitPost({ op: 'push', repo, url: pushUrl, token }, 'push'))
              break
            }
            case 'pull': {
              /* git pull [repo] [url] [token] — url/token optional (uses the clone's origin when omitted) */
              const urlIdx = pos.findIndex((a) => looksLikeGitUrl(a))
              const pullUrlRaw = urlIdx >= 0 ? pos[urlIdx] : undefined
              const url = pullUrlRaw ? (/^https?:\/\//i.test(pullUrlRaw) ? pullUrlRaw : `https://${pullUrlRaw}`) : undefined
              const token = urlIdx >= 0 ? pos[urlIdx + 1] : undefined
              const givenRepo = urlIdx === 0 ? undefined : pos[0]
              withRepo(givenRepo, (repo) => gitPost({ op: 'pull', repo, url, token }, 'pull'))
              break
            }
            case 'rm-repo':
              withRepo(pos[0], (repo) => gitPost({ op: 'rm-repo', repo }, 'rm-repo'))
              break
            default:
              push(`git: unknown subcommand '${sub}' — try \`git help\``, 'err')
          }
          break
        }

        /* ---------------- install — turn any website into an app ---------------- */
        case 'install':
        case 'webapp': {
          const raw = argStr.trim()
          if (!raw) {
            push('usage: install <url-or-domain> — e.g. install github.com   (alias: webapp)', 'dim')
            break
          }
          const norm = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
          let iurl: URL
          try {
            iurl = new URL(norm)
          } catch {
            push(`install: "${raw}" is not a valid URL — usage: install <url-or-domain>`, 'err')
            break
          }
          if (iurl.protocol !== 'https:' && iurl.protocol !== 'http:') {
            push('install: only http(s) websites can be installed as apps', 'err')
            break
          }
          if (!iurl.hostname || !iurl.hostname.includes('.')) {
            push(`install: "${raw}" does not look like a website — try install example.com`, 'err')
            break
          }
          const ihost = iurl.hostname
          const ibase = ihost.replace(/^www\./, '')
          const iname0 = ibase.split('.')[0] || ibase
          const iname = iname0.charAt(0).toUpperCase() + iname0.slice(1)
          push(`Installing ${ihost}…`, 'dim')
          const rec: InstalledApp = {
            id: `lnk_${ihost.replace(/[^a-z0-9]/gi, '')}_${Date.now().toString(36).slice(-4)}`,
            name: iname,
            kind: 'link',
            url: iurl.toString(),
            iconUrl: `https://www.google.com/s2/favicons?domain=${ihost}&sz=64`,
            color: '#4ade80',
            category: 'link',
            version: '1.0',
            publisher: ihost,
            description: `Web app shortcut to ${ihost}`,
            installedAt: Date.now(),
            status: 'installed',
          }
          const osNow2 = useOS.getState()
          const dup = osNow2.installedApps.find((a) => a.kind === 'link' && linkHost(a.url) === ibase)
          if (dup) {
            /* same host already installed → update the record in place & re-pin (App Store behaviour) */
            const merged: InstalledApp = { ...dup, ...rec, id: dup.id, status: 'installed' }
            useOS.setState({ installedApps: osNow2.installedApps.map((a) => (a.id === dup.id ? merged : a)) })
            osNow2.installDesktopApp(merged)
            push(`✓ ${iname} already installed — re-pinned to desktop & Start menu`, 'ok')
          } else {
            osNow2.installApp(rec)
            osNow2.installDesktopApp(rec)
            push(`✓ ${iname} installed — check your desktop and Start menu`, 'ok')
          }
          useOS.getState().notify({ title: `${iname} installed`, body: 'Shows on desktop & start menu', kind: 'success', emoji: '📦' })
          break
        }

        default:
          push(
            distroRef.current
              ? `bash: command not found: ${name} — REDSEC commands still work here ("distro off" leaves the training shell)`
              : `rsh: command not found: ${name} — type "help"`,
            'err'
          )
      }
    },
    [push, winId, upgrade, username, cwd, userSlug, askAI, runResearch, handleAIIntent, executeAIAction]
  )

  /* ---------- Task 66 — Term X Mobile bridge (phone ⇄ this terminal) ---------- */
  const runCmdRef = useRef(runCommand)
  useEffect(() => {
    runCmdRef.current = runCommand
  }, [runCommand])

  useEffect(() => {
    /* commands typed on the phone run HERE, output streams back via push() */
    termMobileOnCommand((cmd, device) => {
      const st = termMobileLoad()
      if (!st?.enabled) {
        termMobilePushOut([`Term X mobile is turned OFF on the OS — open Term X on the PC and run "mobile on".`])
        return
      }
      termMobileMarkPaired(device)
      void runCmdRef.current(cmd)
    })
    /* a phone joined the room — mark it paired + announce */
    termMobileOnPhone((device, joined) => {
      if (joined) {
        termMobileMarkPaired(device)
        const st = termMobileLoad()
        termMobilePushState({ enabled: !!st?.enabled })
        push(`📱 ${device} connected — Term X mobile is live (saved on that device forever).`, 'ok')
        useOS.getState().notify({ title: 'Term X mobile connected', body: `${device} can now run commands on this OS`, kind: 'success', emoji: '📱' })
      } else {
        push(`📱 ${device} disconnected from Term X mobile.`, 'dim')
      }
    })
    /* silent auto-join so a previously paired phone can reconnect anytime */
    const st = termMobileEnsure()
    if (!termMobileJoined()) {
      void termMobileJoin(st.token, `${useOS.getState().username || 'redsec'} @ ${REDSEC.hostname}`)
    }
  }, [push])

  /* voice typing appends into the input */
  useVoiceTyping(
    useCallback((text: string) => {
      setInput((prev) => (prev ? `${prev} ${text}` : text))
      inputRef.current?.focus()
    }, [])
  )

  /* run args.command on mount */
  const ranRef = useRef(false)
  useEffect(() => {
    if (ranRef.current) return
    ranRef.current = true
    const c = typeof args?.command === 'string' ? args.command : ''
    if (c) setTimeout(() => runCommand(c), 200)
  }, [args, runCommand])

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      /* Task 58 — while the matrix rain is streaming, ANY Enter stops it */
      if (rainIvRef.current) {
        e.preventDefault()
        stopMatrixRain(false)
        push('matrix rain stopped.', 'ok')
        setInput('')
        return
      }
      const v = input
      setInput('')
      setHistIdx(-1)
      void runCommand(v)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!history.length) return
      const i = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1)
      setHistIdx(i)
      setInput(history[i])
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (histIdx < 0) return
      const i = histIdx + 1
      if (i >= history.length) {
        setHistIdx(-1)
        setInput('')
      } else {
        setHistIdx(i)
        setInput(history[i])
      }
    }
  }

  /* v7.0 — Term X custom text colour (Settings ▸ Fonts, saved forever) applies
     to every normal output line that has no explicit colour */
  const termxTextColor = useOS((s) => s.termxTextColor)

  const colorFor = (kind: Line['kind']): string =>
    kind === 'cmd'
      ? 'text-sky-300'
      : kind === 'ai'
        ? 'text-cyan-200'
        : kind === 'ok'
        ? 'text-sky-400'
        : kind === 'err'
          ? 'text-rose-400'
          : kind === 'head'
            ? 'text-amber-300 font-semibold'
            : kind === 'dim'
              ? 'text-sky-600/70'
              : kind === 'red'
                ? 'text-rose-500'
                : termxTextColor
                  ? ''
                  : 'text-sky-500/90'

  return (
    <AppShell className="bg-black">
      <div
        className="relative flex min-h-0 flex-1 flex-col bg-[#020604] font-mono text-[13px] leading-relaxed"
        onClick={() => inputRef.current?.focus()}
        role="log"
        aria-label="Terminal output"
      >
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto os-scroll px-4 py-3">
          {lines.map((l) => (
            <div
              key={l.id}
              className={`whitespace-pre-wrap break-words ${colorFor(l.kind)}`}
              style={l.color ? { color: l.color } : !l.color && termxTextColor && l.kind !== 'cmd' && l.kind !== 'ai' && l.kind !== 'ok' && l.kind !== 'err' && l.kind !== 'head' && l.kind !== 'dim' && l.kind !== 'red' ? { color: termxTextColor } : undefined}
            >
              {l.text}
            </div>
          ))}

          {/* Task 58 — live matrix rain status strip */}
          {rainOn && (
            <div className="mt-1 flex items-center gap-2 text-[11px] text-green-400/80" role="status">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-green-400" />
              MATRIX RAIN streaming — press Enter to stop
            </div>
          )}

          {upgrade && (
            <div className="my-2 rounded-lg border border-amber-400/40 bg-amber-400/10 p-3">
              <div className="font-semibold text-amber-300">⚠ UPGRADING — Don&apos;t Turn off the Computer</div>
              <div className="mt-1 text-sky-500/90">{UPGRADE_CODES[Math.min(upgrade.idx, UPGRADE_CODES.length - 1)]}</div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sky-900/60">
                <div className="h-full rounded-full bg-sky-400 transition-all" style={{ width: `${upgrade.pct}%` }} />
              </div>
              <div className="mt-1 text-xs text-sky-600">{Math.floor(upgrade.pct)}% — code {upgrade.idx}/{UPGRADE_CODES.length}</div>
            </div>
          )}

          {/* Task 53 — neural core boot box (10 s) */}
          {aiPhase === 'init' && (
            <div className="my-2 rounded-lg border border-cyan-400/40 bg-cyan-400/10 p-3" role="status" aria-live="polite">
              <div className="font-semibold text-cyan-300">⬢ BLACKSEA-N1 NEURAL CORE — ACTIVATING AI CHAT</div>
              <div className="mt-1 text-cyan-500/90">{AI_BOOT_CODES[Math.min(Math.floor(aiPct / 10), AI_BOOT_CODES.length - 1)]}</div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-cyan-950/70">
                <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${aiPct}%` }} />
              </div>
              <div className="mt-1 text-xs text-cyan-600">{aiPct}% — neural weights loading · do not close the terminal (~10 s)</div>
            </div>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-x-0 gap-y-0.5">
            {aiPhase === 'chat' ? (
              <>
                <span className="flex-none font-semibold text-cyan-300">blacksea-n1</span>
                <span className="flex-none text-cyan-700">:ai&gt;</span>
              </>
            ) : distroSpec ? (
              <>
                <span className="flex-none font-semibold text-amber-300">{distroSpec.user}@{distroSpec.host}</span>
                <span className="flex-none text-slate-300">:</span>
                <span className="flex-none font-semibold text-amber-400">~</span>
                <span className="ml-2 flex-none rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-400">{distroSpec.id} · training</span>
              </>
            ) : (
              <>
                <span className="flex-none font-semibold text-sky-400">
                  {userSlug}@{host}
                </span>
                <span className="flex-none text-slate-300">:</span>
                <span className="flex-none font-semibold text-sky-400">{cwd.label}</span>
              </>
            )}
            <span className="flex-none text-slate-300">{upgrade || busy ? '$' : '$'}</span>
            <input
              ref={inputRef}
              value={input}
              disabled={!!upgrade || busy || aiPhase === 'init'}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              autoFocus
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              aria-label="Terminal input"
              className="min-w-0 flex-1 bg-transparent text-sky-200 caret-sky-400 outline-none placeholder:text-sky-900 disabled:opacity-40"
              placeholder={
                upgrade
                  ? 'upgrading… input disabled'
                  : busy
                    ? 'working…'
                    : aiPhase === 'init'
                      ? 'neural core booting…'
                      : aiPhase === 'chat'
                        ? 'ask BlackSea-N1 anything…'
                        : ''
              }
            />
          </div>
        </div>
      </div>
    </AppShell>
  )
}
