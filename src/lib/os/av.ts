// Velikan 6.0 — pre-built anti-virus engine for REDSEC 6.0 BlueStringRay
// Real static-analysis scanner: 32-signature pattern matching (the 6.0
// "anti-virus formula" adds 16 spyware/miner/scareware heuristics) over every
// text-ish file in the virtual FS + every installed HTML app, with quarantine,
// scan history, definition updates, a real-time protection hook that
// App Store installs and File Manager uploads go through, scheduled daily
// scans (avScheduledDue / avMaybeRunScheduled) and a download gate helper.

import { AV } from './redsec'
import { fs, fsAll, fsLoad, fsTrash, fsRestore } from './fs'
import type { FSNode } from './types'
import { K } from './keys'
import { useOS } from './store' // safe: store.ts never imports av.ts (checked)

export type Severity = 'low' | 'medium' | 'high' | 'critical'
export type Verdict = 'clean' | 'suspicious' | 'malicious'

export interface AvSignature {
  id: string
  name: string
  severity: Severity
  re: RegExp
  desc: string
}

/** Signature database — every pattern is a real static-analysis indicator */
export const SIGNATURES: AvSignature[] = [
  {
    id: 'EICAR-TEST',
    name: 'EICAR.Test.File',
    severity: 'high',
    re: /X5O!P%@AP\[4\\PZX54\(P\^\)7CC\)7\}\$EICAR-STANDARD-ANTIVIRUS-TEST-FILE/,
    desc: 'The industry-standard anti-virus test string. Harmless by design, but proves the scanner works.',
  },
  {
    id: 'CK-EXFIL',
    name: 'HTML/CookieStealer.Gen',
    severity: 'critical',
    re: /document\.cookie[\s\S]{0,160}(fetch\s*\(|XMLHttpRequest|sendBeacon|navigator\.sendBeacon|location\s*=)/i,
    desc: 'Reads browser cookies and transmits them to a remote server.',
  },
  {
    id: 'EVAL-OBF',
    name: 'JS/ObfuscatedEval.A',
    severity: 'high',
    re: /eval\s*\(\s*(atob|unescape|String\.fromCharCode|Function)\s*\(/i,
    desc: 'Executes obfuscated payloads (eval of encoded data) — classic malware loader.',
  },
  {
    id: 'KEYLOG',
    name: 'JS/KeyLogger.B',
    severity: 'high',
    re: /addEventListener\s*\(\s*['"`]keydown['"`][\s\S]{0,300}(fetch\s*\(|XMLHttpRequest|sendBeacon)/i,
    desc: 'Captures every keystroke and uploads them to a third party.',
  },
  {
    id: 'MINER',
    name: 'JS/CoinMiner.D',
    severity: 'critical',
    re: /coinhive|cryptonight|deepmin(e|er)|webminepool|minero\.|mineralt|coinhive\.js/i,
    desc: 'In-browser cryptocurrency miner — burns CPU cycles in the background.',
  },
  {
    id: 'HIJACK',
    name: 'JS/BrowserHijack.F',
    severity: 'medium',
    re: /window\.top\.location\s*(=|\.href\s*=)|window\.parent\.location\s*=/i,
    desc: 'Attempts to escape the sandbox and hijack the top browser frame.',
  },
  {
    id: 'WIPE',
    name: 'JS/StorageWiper.A',
    severity: 'medium',
    re: /localStorage\.clear\s*\(\s*\)[\s\S]{0,80}(location\.reload|while\s*\()|indexedDB\.deleteDatabase/i,
    desc: 'Wipes stored user data, sometimes in a loop to block recovery.',
  },
  {
    id: 'RAT',
    name: 'JS/ReverseShell.Gen',
    severity: 'critical',
    re: /reverse\s*shell|nc\s+-e\s+\/bin\/(ba)?sh|mkfifo[\s\S]{0,80}\/bin\/(ba)?sh|netcat.{0,40}-e/i,
    desc: 'Reverse/bind-shell payload — gives a remote attacker a live terminal.',
  },
  {
    id: 'PHISH',
    name: 'HTML/Phish.Page',
    severity: 'medium',
    re: /<input[^>]{0,240}type=["']password["'][^>]{0,240}>[\s\S]{0,600}(fetch\s*\(|XMLHttpRequest|sendBeacon)/i,
    desc: 'Password form whose credentials are silently submitted elsewhere.',
  },
  {
    id: 'DRIVEBY',
    name: 'JS/DriveBy.Download',
    severity: 'high',
    re: /(?:iframe|script)[^>]{0,160}src\s*=\s*["']https?:\/\/[^"']*\/(payload|dropper|load|loader|\.\/store)[^"']*\.(js|php)/i,
    desc: 'Silently pulls a second-stage payload from a remote host.',
  },
  {
    id: 'CLIP-CLIP',
    name: 'JS/CryptoClipper.K',
    severity: 'critical',
    re: /clipboard\.writeText[\s\S]{0,240}(bc1[a-z0-9]{20,}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40})|(bc1[a-z0-9]{20,}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40})[\s\S]{0,240}clipboard\.writeText/i,
    desc: 'Crypto clipper — swaps copied wallet addresses for an attacker-owned BTC/ETH address via the clipboard API.',
  },
  {
    id: 'FAKE-UPD',
    name: 'HTML/FakeUpdate.Sc',
    severity: 'medium',
    re: /your\s+(browser|flash(?:\s+player)?|adobe\s+flash(?:\s+player)?|java|system|video\s+player|device)[\s\S]{0,160}(out\s*of\s*date|outdated|is\s+old|needs?\s+to\s+be\s+updated|update\s+required)[\s\S]{0,200}(click|update|upgrade|install)/i,
    desc: 'Fake-update scam page — "your browser/system is out of date, update now" bait that installs malware.',
  },
  {
    id: 'WORM-COPY',
    name: 'JS/Worm.AutoCopy.W',
    severity: 'high',
    re: /(while|for)\s*\([^)]{0,120}\)[\s\S]{0,240}localStorage\.setItem[\s\S]{0,240}(document\.write|localStorage\.setItem|<script)|document\.write\s*\([\s\S]{0,200}localStorage\.setItem[\s\S]{0,200}document\.write/i,
    desc: 'Self-replicating worm — copies its own payload into multiple localStorage keys and re-injects it into pages.',
  },
  {
    id: 'SPY-SCREEN',
    name: 'JS/ScreenSpy.Agent',
    severity: 'high',
    re: /(getDisplayMedia|html2canvas)[\s\S]{0,320}(fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket\s*\()/i,
    desc: 'Spyware screen agent — captures the screen (getDisplayMedia / html2canvas) and streams frames to a remote collector.',
  },
  {
    id: 'PHISH-KIT',
    name: 'HTML/PhishKit.Post',
    severity: 'critical',
    re: /<form[^>]{0,240}action\s*=\s*["']https?:\/\/[^"']+["'][^>]*>[\s\S]{0,1200}type\s*=\s*["']password["']/i,
    desc: 'Credential phish kit — a login form whose password field is posted to a different-origin action.',
  },
  {
    id: 'HIJ-SEARCH',
    name: 'JS/SearchHijack.Q',
    severity: 'medium',
    re: /location\.(replace|assign)\s*\(\s*['"`][^'"`]{0,160}(google|bing|yahoo|duckduckgo|baidu|yandex|search)[^'"`]{0,80}['"`]|['"`]https?:\/\/[^'"`]{0,80}search-?redirect[^'"`]{0,80}['"`]/i,
    desc: 'Browser hijacker — silently redirects navigation to a search/affiliate engine (search-redirect).',
  },
  /* ---- Velikan 6.0 formula — the 16 new BlueStringRay signatures ---- */
  {
    id: 'SPY-BEACON',
    name: 'JS/BeaconSpy.A',
    severity: 'high',
    re: /navigator\.sendBeacon\s*\([^)]{0,200}\)\s*[;]?\s*[\s\S]{0,80}(setInterval|visibilitychange)/i,
    desc: 'Spyware beacon — fires sendBeacon telemetry on a timer or on page-hide to evade the user.',
  },
  {
    id: 'SPY-KEYPRINT',
    name: 'JS/KeyPrint.B',
    severity: 'high',
    re: /keydown[\s\S]{0,220}(getTime|performance\.now)[\s\S]{0,160}(fetch\s*\(|XMLHttpRequest|sendBeacon)/i,
    desc: 'Keystroke-dynamics profiler — times key events and ships the behavioural profile to a server.',
  },
  {
    id: 'SPY-FINGER',
    name: 'JS/DevicePrint.C',
    severity: 'medium',
    re: /(canvas\.toDataURL|AudioContext|webgl)[\s\S]{0,300}(hash|fingerprint)[\s\S]{0,120}(fetch\s*\(|XMLHttpRequest|sendBeacon|localStorage)/i,
    desc: 'Device fingerprint harvester — canvas/audio/WebGL fingerprinting with exfiltration.',
  },
  {
    id: 'SPY-CLIP',
    name: 'JS/ClipboardSpy.D',
    severity: 'high',
    re: /(paste|copy)\s*[:=]\s*(async\s*)?\([^)]*\)\s*=>[\s\S]{0,200}(fetch\s*\(|XMLHttpRequest|sendBeacon)/i,
    desc: 'Clipboard spy — listens to paste/copy events and uploads the buffer to a remote host.',
  },
  {
    id: 'SPY-HISTORY',
    name: 'JS/HistorySniff.E',
    severity: 'medium',
    re: /\[:\s*:link[\s\S]{0,120}(visited)|getComputedStyle\s*\([^)]*\)[\s\S]{0,60}(a:visited|:visited)/i,
    desc: 'History sniffer — uses :visited CSS probing to reconstruct the browsing history.',
  },
  {
    id: 'SPY-FORM',
    name: 'HTML/FormGrabber.F',
    severity: 'critical',
    re: /addEventListener\s*\(\s*['"](?:submit|input)['"]\s*,[\s\S]{0,240}(XMLHttpRequest|fetch\s*\(|sendBeacon)[\s\S]{0,120}(password|card|cvv|ssn)/i,
    desc: 'Form grabber — intercepts form input (passwords / card fields) before submission and exfiltrates it.',
  },
  {
    id: 'SPY-WEBRTC',
    name: 'JS/WebRTCLeak.G',
    severity: 'medium',
    re: /RTCPeerConnection[\s\S]{0,200}(createDataChannel|onicecandidate)[\s\S]{0,160}(fetch\s*\(|XMLHttpRequest|sendBeacon)/i,
    desc: 'WebRTC leak tool — harvests local ICE candidates (real IP discovery) and reports them out.',
  },
  {
    id: 'TROJ-DROPPER',
    name: 'JS/Dropper.H',
    severity: 'critical',
    re: /(eval|Function)\s*\(\s*atob\s*\(\s*['"][A-Za-z0-9+/=]{64,}['"]/i,
    desc: 'Trojan dropper — base64 payload decoded straight into eval/Function (staged download).',
  },
  {
    id: 'TROJ-INJECT',
    name: 'JS/ScriptInf.I',
    severity: 'high',
    re: /document\.(write|writeln)\s*\(\s*['"`]\s*<script[^>]{0,160}(http:\/\/|\/\/[^'"`]*\.ru|\.top|\.xyz|\.click)/i,
    desc: 'Script injector — document.write of a remote <script> from a throwaway TLD.',
  },
  {
    id: 'RANS-LOCK',
    name: 'JS/ScreenLock.J',
    severity: 'critical',
    re: /(position\s*:\s*fixed[\s\S]{0,200}z-index\s*:\s*9{4,}[\s\S]{0,300}(pay|ransom|bitcoin|unlock))|(pointer-events\s*:\s*none\s*;\s*[\s\S]{0,80}body)/i,
    desc: 'Screen-locker payload — full-viewport ransom overlay attempting to capture the pointer.',
  },
  {
    id: 'MINE-CRYPTONIGHT',
    name: 'JS/CryptoMiner.K',
    severity: 'high',
    re: /(cryptonight|monero|minero|coinhive|stratum\+tcp|wallet[\s\S]{0,40}[48][A-Za-z0-9]{94})/i,
    desc: 'Crypto miner — Cryptonight/Monero wallet or pool indicators embedded in the payload.',
  },
  {
    id: 'WASM-MINE',
    name: 'WASM/MinerShell.L',
    severity: 'high',
    re: /WebAssembly\.(instantiate|instantiateStreaming)[\s\S]{0,200}(hashrate|stratum|miner|pool)/i,
    desc: 'WASM miner shell — WebAssembly module instantiated with stratum/pool mining strings.',
  },
  {
    id: 'TRACK-PIXEL',
    name: 'HTML/TrackingPixel.M',
    severity: 'low',
    re: /<img[^>]{0,200}(width\s*=\s*["']?1["']?[\s\S]{0,80}height\s*=\s*["']?1["']?)|(height\s*=\s*["']?1["']?[\s\S]{0,80}width\s*=\s*["']?1["']?)[^>]{0,200}(display\s*:\s*none|visibility\s*:\s*hidden)/i,
    desc: 'Tracking pixel — hidden 1×1 beacon image used for covert user tracking.',
  },
  {
    id: 'SCAM-FAKEAV',
    name: 'HTML/FakeAV.N',
    severity: 'medium',
    re: /(your (computer|device|system) (is|has been) (infected|compromised)|(virus(es)? (detected|found)))[\s\S]{0,300}(call|contact|download|clean)[\s\S]{0,160}(now|immediately|support)/i,
    desc: 'Fake-AV scareware — "your device is infected, act now" social-engineering template.',
  },
  {
    id: 'BOT-DDOS',
    name: 'JS/DDoSBot.O',
    severity: 'critical',
    re: /(XMLHttpRequest|fetch\s*\()[\s\S]{0,120}(setInterval|setTimeout)[\s\S]{0,160}(flood|hammer|stress|layer7|http-flood)/i,
    desc: 'DDoS bot logic — timed request loops with flood/stress semantics (botnet participation).',
  },
  {
    id: 'OBF-HEXCHAIN',
    name: 'JS/Obfuscator.P',
    severity: 'medium',
    re: /(\\x[0-9a-f]{2}){32,}/i,
    desc: 'Hex-obfuscated payload — long \\x escape chains typical of packed malicious scripts.',
  },
]

export const SEV_ORDER: Record<Severity, number> = { low: 1, medium: 2, high: 3, critical: 4 }

export interface Threat {
  sig: string // signature id
  name: string // detection name
  severity: Severity
  index: number // offset in the scanned text
  snippet: string // short evidence excerpt
}

export function scanText(text: string): Threat[] {
  const out: Threat[] = []
  if (!text || text.length > 4_000_000) return out
  for (const s of SIGNATURES) {
    const m = s.re.exec(text)
    if (m) {
      out.push({
        sig: s.id,
        name: s.name,
        severity: s.severity,
        index: m.index,
        snippet: text.slice(Math.max(0, m.index - 24), m.index + 96).replace(/\s+/g, ' ').trim(),
      })
    }
  }
  return out
}

export function verdictOf(threats: Threat[]): Verdict {
  if (threats.some((t) => t.severity === 'critical' || t.severity === 'high')) return 'malicious'
  if (threats.length > 0) return 'suspicious'
  return 'clean'
}

/* ---------------- persisted AV state ---------------- */

export interface QuarantineItem {
  id: string
  name: string
  source: 'fs' | 'app'
  ref?: string // fs node id or installed-app id
  sig: string
  sigName: string
  severity: Severity
  at: number
  text?: string // saved content for app-file restores
}

export interface ScanRecord {
  at: number
  type: 'quick' | 'full' | 'realtime' | 'boot' | 'scheduled'
  files: number
  threats: number
  ms: number
}

export interface AvState {
  defs: string
  defsAt: number
  realTime: boolean
  lastScan: number | null
  lastScanType: 'quick' | 'full' | null
  lastCount: number
  scans: number
  quarantine: QuarantineItem[]
  history: ScanRecord[]
  blocks: { at: number; name: string; sigName: string }[]
  samplesSeeded?: boolean
}

const FRESH: AvState = {
  defs: AV.defs,
  defsAt: Date.now(),
  realTime: true,
  lastScan: null,
  lastScanType: null,
  lastCount: 0,
  scans: 0,
  quarantine: [],
  history: [],
  blocks: [],
}

let cache: AvState | null = null

export function avLoad(): AvState {
  if (cache) return cache
  try {
    const raw = localStorage.getItem(K.av)
    if (raw) {
      const s = JSON.parse(raw) as AvState
      if (s && typeof s === 'object' && Array.isArray(s.quarantine)) {
        cache = { ...FRESH, ...s }
        return cache
      }
    }
  } catch {}
  cache = { ...FRESH }
  return cache
}

export function avSave(st?: AvState): void {
  cache = st || cache || avLoad()
  try {
    localStorage.setItem(K.av, JSON.stringify(cache))
  } catch {}
}

export function avPatch(p: Partial<AvState>): AvState {
  const st = { ...avLoad(), ...p }
  avSave(st)
  return st
}

/* ---------------- real-time protection ---------------- */

export interface InspectResult {
  verdict: Verdict
  threats: Threat[]
}

/** real-time gate used by App Store installs and File Manager uploads */
export function avInspect(name: string, text: string): InspectResult {
  const threats = scanText(text)
  const verdict = verdictOf(threats)
  if (verdict !== 'clean' && avLoad().realTime) {
    const st = avLoad()
    st.blocks = [{ at: Date.now(), name, sigName: threats[0]?.name || 'unknown' }, ...st.blocks].slice(0, 40)
    const rec: ScanRecord = { at: Date.now(), type: 'realtime', files: 1, threats: threats.length, ms: 0 }
    st.history = [rec, ...st.history].slice(0, 60)
    avSave(st)
  }
  return { verdict, threats }
}

/* ---------------- scans ---------------- */

export interface ScanItem {
  source: 'fs' | 'app'
  ref: string
  name: string
  path: string
  verdict: Verdict
  threats: Threat[]
  size?: number
}

export interface ScanReport {
  type: 'quick' | 'full'
  files: number
  items: ScanItem[] // only flagged items
  threats: number
  ms: number
}

const HOME_ROOTS = ['desktop', 'documents', 'downloads', 'photos', 'videos', 'screenshots', 'music']

function pathOf(n: FSNode): string {
  const parts: string[] = []
  let cur: FSNode | undefined = n
  while (cur) {
    parts.unshift(cur.name)
    cur = cur.parent ? fs.get(cur.parent) : undefined
  }
  return '/' + parts.join('/')
}

async function readNodeText(n: FSNode): Promise<string | null> {
  const isTexty =
    typeof n.meta?.text === 'string' ||
    (n.mime || '').startsWith('text/') ||
    n.mime === 'application/json' ||
    n.mime === 'application/sql' ||
    n.mime === 'application/javascript' ||
    /\.(html?|css|js|mjs|json|txt|md|xml|svg|py|java|sql|ts|tsx)$/i.test(n.name)
  if (!isTexty) return null
  try {
    return await fs.readText(n)
  } catch {
    return null
  }
}

async function scanFsNodes(rootFilter: string[] | null, onProgress?: (i: number, name: string) => void): Promise<{ items: ScanItem[]; files: number }> {
  const items: ScanItem[] = []
  let files = 0
  const nodes = fsAll().filter((n) => {
    if (n.kind !== 'file' || n.trashed) return false
    if (rootFilter) {
      let r: FSNode | undefined = n
      while (r && r.parent) r = fs.get(r.parent)
      return r ? rootFilter.includes(r.id) : false
    }
    return true
  })
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    onProgress?.(i + 1, n.name)
    const text = await readNodeText(n)
    if (text == null) {
      files++
      continue
    }
    files++
    const threats = scanText(text)
    if (threats.length) {
      items.push({ source: 'fs', ref: n.id, name: n.name, path: pathOf(n), verdict: verdictOf(threats), threats, size: n.size })
    }
  }
  return { items, files }
}

function scanApps(installed: { id: string; name: string; kind: string; html?: string; url?: string; status?: string }[]): ScanItem[] {
  const items: ScanItem[] = []
  for (const a of installed) {
    if (a.status && a.status !== 'installed') continue
    if (a.kind === 'html' && a.html) {
      const threats = scanText(a.html)
      if (threats.length) items.push({ source: 'app', ref: a.id, name: a.name, path: `app://${a.name}`, verdict: verdictOf(threats), threats, size: a.html.length })
    } else if (a.kind === 'link' && a.url && /\.(ru|tk|top|xyz)(\/|$)/i.test(a.url)) {
      items.push({
        source: 'app',
        ref: a.id,
        name: a.name,
        path: a.url,
        verdict: 'suspicious',
        threats: [{ sig: 'RISK-TLD', name: 'URL/RiskyDomain.A', severity: 'medium', index: 0, snippet: a.url }],
      })
    }
  }
  return items
}

export async function avScan(type: 'quick' | 'full', installed: { id: string; name: string; kind: string; html?: string; url?: string; status?: string }[] = [], onProgress?: (i: number, total: number, name: string) => void): Promise<ScanReport> {
  await fsLoad()
  const t0 = Date.now()
  const roots = type === 'quick' ? HOME_ROOTS : null
  const total = fsAll().filter((n) => n.kind === 'file' && !n.trashed).length
  const { items, files } = await scanFsNodes(roots, (i, name) => onProgress?.(i, total, name))
  const appItems = scanApps(installed)
  const all = [...items, ...appItems]
  const threats = all.reduce((t, i) => t + i.threats.length, 0)
  const ms = Date.now() - t0
  const st = avLoad()
  avPatch({
    lastScan: Date.now(),
    lastScanType: type,
    lastCount: threats,
    scans: st.scans + 1,
    history: [{ at: Date.now(), type: type as ScanRecord['type'], files: files + appItems.length, threats, ms }, ...st.history].slice(0, 60),
  })
  return { type, files: files + appItems.length, items: all, threats, ms }
}

/** silent quick scan after login — raises a notification when something is found */
export async function avBootScan(installed: { id: string; name: string; kind: string; html?: string; url?: string; status?: string }[] = []): Promise<ScanReport | null> {
  try {
    const r = await avScan('quick', installed)
    return r
  } catch {
    return null
  }
}

/* ---------------- scheduled scans (Velikan 5.0) ---------------- */

const DAY_MS = 86_400_000

/** true when the user-enabled daily auto-scan is due (shieldAutoScan on AND last scan older than 24 h) */
export function avScheduledDue(): boolean {
  try {
    if (!useOS.getState().shieldAutoScan) return false
    const last = avLoad().lastScan
    return last == null || Date.now() - last > DAY_MS
  } catch {
    return false
  }
}

/** run the scheduled quick scan when due — returns its report, or null when skipped.
 *  The fresh history entry is labelled 'scheduled' so the History tab reads clearly. */
export async function avMaybeRunScheduled(): Promise<ScanReport | null> {
  try {
    if (!avScheduledDue()) return null
    const installed = useOS.getState().installedApps
    const r = await avScan('quick', installed)
    const st = avLoad()
    if (st.history[0]?.type === 'quick') {
      st.history = [{ ...st.history[0], type: 'scheduled' }, ...st.history.slice(1)]
      avSave(st)
    }
    return r
  } catch {
    return null
  }
}

/* ---------------- quarantine actions (fs side-effects done by callers) -------- */

export function quarantineAdd(item: Omit<QuarantineItem, 'id' | 'at'>): QuarantineItem {
  const st = avLoad()
  const q: QuarantineItem = { ...item, id: `q_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: Date.now() }
  st.quarantine = [q, ...st.quarantine].slice(0, 80)
  avSave(st)
  return q
}

export function quarantineRemove(id: string, restoreFs: boolean): QuarantineItem | undefined {
  const st = avLoad()
  const item = st.quarantine.find((q) => q.id === id)
  st.quarantine = st.quarantine.filter((q) => q.id !== id)
  avSave(st)
  if (item && restoreFs && item.source === 'fs' && item.ref) {
    void fsRestore(item.ref)
  }
  return item
}

export function quarantinePurge(id: string): void {
  const st = avLoad()
  st.quarantine = st.quarantine.filter((q) => q.id !== id)
  avSave(st)
}

export function quarantinePurgeAll(): void {
  avPatch({ quarantine: [] })
}

/** move an infected FS file into the bin + quarantine record */
export async function quarantineFsFile(nodeId: string, threats: Threat[]): Promise<void> {
  const n = fs.get(nodeId)
  if (!n) return
  const first = threats[0]
  await fsTrash(nodeId)
  quarantineAdd({ name: n.name, source: 'fs', ref: nodeId, sig: first?.sig || 'unknown', sigName: first?.name || 'unknown', severity: first?.severity || 'medium' })
}

/** uninstall an infected installed-app + quarantine record (store action done by caller) */
export function quarantineApp(appId: string, appName: string, html: string, threats: Threat[]): void {
  const first = threats[0]
  quarantineAdd({ name: appName, source: 'app', ref: appId, sig: first?.sig || 'unknown', sigName: first?.name || 'unknown', severity: first?.severity || 'medium', text: html.slice(0, 200_000) })
}

/* ---------------- definitions ---------------- */

export function avUpdateDefs(): AvState {
  const st = avLoad()
  // roll the defs date forward (simulated live-update from redsec-ota)
  const d = new Date(st.defsAt + 86_400_000)
  const defs = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}.1`
  return avPatch({ defs, defsAt: d.getTime() })
}

/* ---------------- AV test samples (RETIRED — Task 66) ---------------- */

/* Task 66 — the fake "threat" test samples are gone forever: the OS must never
 * cry wolf on the desktop. Old installs that still carry the two seeded sample
 * files get them silently purged here, so every scan reports a clean system.
 * Velikan keeps protecting for real (uploads + installs still go through the
 * real-time gate — genuine malware is still caught and blocked). */

/** purge any legacy test samples (idempotent, silent — runs at login) */
export async function ensureAvSamples(): Promise<void> {
  await fsLoad()
  const dl = fsAll().filter(
    (n) => n.parent === 'downloads' && !n.trashed && (n.name === 'eicar-test.html' || n.name === 'free-game-unlocker.html')
  )
  if (dl.length) {
    for (const n of dl) await fsTrash(n.id)
    const st = avLoad()
    // drop any quarantine rows that referenced the purged samples
    st.quarantine = st.quarantine.filter((q) => q.name !== 'eicar-test.html' && q.name !== 'free-game-unlocker.html')
    avSave(st)
  }
}

export const AV_IDENTITY = AV
