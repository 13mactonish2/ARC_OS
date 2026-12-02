// REDSEC OS — Fasternet Tri-Element Shield (client-side security engine).
//
// Three independent elements guard every Fasternet navigation and any OS
// surface that opens links:
//   Element 1 — PRE-FLIGHT: every URL is judged before a single byte loads
//               (scheme, credentials-in-URL, private/metadata IP ranges,
//               punycode look-alikes, dangerous file types, phishing and
//               crypto-miner patterns, the persisted blocklist and the live
//               /api/sec/feed threat indicators).
//   Element 2 — IN-FLIGHT: once a page is open, its reachable HTML (same-origin
//               proxy frames) is scanned for crypto-miners, obfuscated script
//               blobs, javascript: frames and credential-harvesting forms.
//   Element 3 — POST-SESSION: every verdict is persisted (localStorage, capped
//               at 100), mirrored into the OS security feed via logSecEvent,
//               and blocked origins can be quarantined (permanent blocklist).
//
// Pure TypeScript, zero dependencies, never throws — a failing feed fetch or a
// storage miss degrades to the built-in heuristics only.
'use client'

import { logSecEvent } from './comm'

export type TriVerdict = 'allow' | 'warn' | 'block'

export interface TriFinding {
  layer: 1 | 2 | 3
  reason: string
}

export interface TriDecision {
  url: string
  verdict: TriVerdict
  findings: TriFinding[]
  at: number
}

export interface TriLogEntry {
  at: number
  url: string
  verdict: TriVerdict
  reasons: string[]
}

const BLOCKLIST_KEY = 'redsec.trishield.blocklist'
const LOG_KEY = 'redsec.trishield.log'
const FEED_CACHE_KEY = 'redsec.trishield.feed'
const FEED_TTL = 5 * 60_000
const LOG_CAP = 100

/* ---------- Element 1: built-in threat knowledge ---------- */
const BLOCKED_SCHEME = /^(javascript|data|vbscript|file|blob):/i
const PRIVATE_HOST =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|\[fc|\[fd|172\.(1[6-9]|2\d|3[01])\.)/i
const METADATA_HOST = /^169\.254\.169\.254$|^metadata\.google\.internal$/i
const DANGEROUS_EXT = /\.(exe|scr|bat|cmd|com|msi|vbs|ps1|jar|hta|cpl|pif|dll)(\?|#|$)/i
const MINER_SIG = /(coinhive|coinimp|coinhave|cryptoloot|deepminer|mineralt|webminepool|monerohash|cryptonight)/i
const PHISH_SIG = /(login-verify|verify-account|account-verify|secure-login|wallet-connect|confirm-account|update-billing|gift-?card-|free-giveaway)/i
const SAFE_PORTS = new Set(['', '80', '443', '8080', '8443'])

/* ---------- threat feed (Element 1 — live indicators, cached) ---------- */
let feedCache: { at: number; indicators: Set<string> } | null = null

async function refreshFeed(): Promise<Set<string>> {
  if (feedCache && Date.now() - feedCache.at < FEED_TTL) return feedCache.indicators
  try {
    const r = await fetch('/api/sec/feed', { cache: 'no-store' })
    if (!r.ok) throw new Error(String(r.status))
    const j = (await r.json()) as unknown
    const out = new Set<string>()
    const collect = (x: unknown): void => {
      if (typeof x === 'string' && x.length >= 4) out.add(x.toLowerCase())
      else if (Array.isArray(x)) x.forEach(collect)
      else if (x && typeof x === 'object') Object.values(x).forEach(collect)
    }
    collect(j)
    feedCache = { at: Date.now(), indicators: out }
    try {
      localStorage.setItem(FEED_CACHE_KEY, JSON.stringify({ at: Date.now(), indicators: [...out].slice(0, 500) }))
    } catch {
      /* private mode */
    }
    return out
  } catch {
    /* feed unreachable — the persisted copy still applies */
    return persistedFeed()
  }
}

function persistedFeed(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FEED_CACHE_KEY) || '{}') as { indicators?: string[] }
    return new Set(Array.isArray(raw.indicators) ? raw.indicators : [])
  } catch {
    return new Set()
  }
}

function feedSetSync(): Set<string> {
  if (feedCache && Date.now() - feedCache.at < FEED_TTL) return feedCache.indicators
  return persistedFeed()
}

/** Pull the live threat feed into the sync cache. Call once on browser mount. */
export async function warmTriFeed(): Promise<void> {
  try {
    await refreshFeed()
  } catch {
    /* never throws */
  }
}

/* ---------- blocklist (Element 3) ---------- */
export function triBlocklist(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(BLOCKLIST_KEY) || '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter((x): x is string => typeof x === 'string')
  } catch {
    return []
  }
}

function addBlocklist(host: string): void {
  try {
    const all = triBlocklist()
    if (!all.includes(host)) localStorage.setItem(BLOCKLIST_KEY, JSON.stringify([...all, host].slice(-200)))
  } catch {
    /* private mode */
  }
}

/* ---------- verdict log (Element 3) ---------- */
export function triLog(entry: TriLogEntry): void {
  try {
    const raw = JSON.parse(localStorage.getItem(LOG_KEY) || '[]') as unknown
    const all = Array.isArray(raw) ? (raw as TriLogEntry[]) : []
    all.unshift(entry)
    localStorage.setItem(LOG_KEY, JSON.stringify(all.slice(0, LOG_CAP)))
  } catch {
    /* private mode */
  }
}

export function triLogAll(): TriLogEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LOG_KEY) || '[]') as unknown
    if (!Array.isArray(raw)) return []
    return (raw as TriLogEntry[]).filter((x) => !!x && typeof x.url === 'string' && typeof x.at === 'number')
  } catch {
    return []
  }
}

let lastFeedLog = 0

/** Mirror a block/warn verdict into the OS security feed (rate-limited, silent on failure). */
export function triNotifyOS(decision: TriDecision): void {
  if (decision.verdict === 'allow') return
  const now = Date.now()
  if (now - lastFeedLog < 4000) return
  lastFeedLog = now
  try {
    let host = decision.url
    try {
      host = new URL(decision.url).hostname
    } catch {
      /* keep raw */
    }
    logSecEvent(
      'shield',
      `Fasternet Tri-Element Shield ${decision.verdict === 'block' ? 'blocked' : 'flagged'} ${host} — ${decision.findings[0]?.reason || 'threat heuristic'}`,
      decision.verdict === 'block' ? 'block' : 'warn',
    )
  } catch {
    /* security feed is best-effort */
  }
}

/* ---------- Element 1: PRE-FLIGHT ---------- */
export function triInspect(input: string): TriDecision {
  const url = input.trim()
  const findings: TriFinding[] = []
  let hard = 0
  let soft = 0
  let host = ''
  let path = ''

  try {
    const u = new URL(url)
    host = u.hostname.toLowerCase()
    path = u.pathname
    if (u.username || u.password) {
      hard++
      findings.push({ layer: 1, reason: 'Credentials embedded in the URL' })
    }
    if (BLOCKED_SCHEME.test(url) || (u.protocol !== 'https:' && u.protocol !== 'http:')) {
      hard++
      findings.push({ layer: 1, reason: `Blocked URL scheme (${u.protocol || 'unknown'})` })
    } else if (u.protocol === 'http:') {
      soft++
      findings.push({ layer: 1, reason: 'Insecure transport (http) — content is not encrypted' })
    }
    if (PRIVATE_HOST.test(host) || METADATA_HOST.test(host)) {
      hard++
      findings.push({ layer: 1, reason: 'Private / cloud-metadata address range' })
    }
    if (host.startsWith('xn--') || host.includes('.xn--')) {
      soft++
      findings.push({ layer: 1, reason: 'Punycode host — possible look-alike domain' })
    }
    if (DANGEROUS_EXT.test(path)) {
      hard++
      findings.push({ layer: 1, reason: 'Direct link to a dangerous executable type' })
    }
    if (!SAFE_PORTS.has(u.port)) {
      soft++
      findings.push({ layer: 1, reason: `Unusual port ${u.port}` })
    }
    if (PHISH_SIG.test(host)) {
      soft++
      findings.push({ layer: 1, reason: 'Host matches a phishing page naming pattern' })
    }
  } catch {
    hard++
    findings.push({ layer: 1, reason: 'URL could not be parsed' })
  }

  if (MINER_SIG.test(url)) {
    hard++
    findings.push({ layer: 1, reason: 'Known crypto-miner infrastructure' })
  }

  if (host && triBlocklist().includes(host)) {
    hard++
    findings.push({ layer: 1, reason: 'Origin is quarantined in the shield blocklist' })
  }

  const feed = feedSetSync()
  if (host && (feed.has(host) || feed.has(`http://${host}`) || feed.has(`https://${host}`))) {
    hard++
    findings.push({ layer: 1, reason: 'Listed by the live server threat feed' })
  }

  const verdict: TriVerdict = hard > 0 ? 'block' : soft > 0 ? 'warn' : 'allow'
  return { url, verdict, findings, at: Date.now() }
}

/* ---------- Element 2: IN-FLIGHT content scan ---------- */
export function triScanHtml(html: string, url: string): TriDecision {
  const findings: TriFinding[] = []
  const lower = typeof html === 'string' ? html.slice(0, 400_000).toLowerCase() : ''

  if (/src=["'][^"']*(coinhive|coinimp|coinhave|deepminer|webminepool|cryptoloot|mineralt)[^"']*\.js/.test(lower)) {
    findings.push({ layer: 2, reason: 'Crypto-miner script loaded by the page' })
  }
  if (/eval\s*\(\s*(atob|unescape|string\.fromcharcode)/.test(lower)) {
    findings.push({ layer: 2, reason: 'Obfuscated script execution (packed eval payload)' })
  }
  if (/<iframe[^>]+src=["']javascript:/i.test(lower)) {
    findings.push({ layer: 2, reason: 'javascript: iframe injection' })
  }
  if (/document\.write\s*\(\s*unescape/.test(lower)) {
    findings.push({ layer: 2, reason: 'document.write unescape injection' })
  }
  if (/type=["']password["']/.test(lower) && !/^https:/i.test(url)) {
    findings.push({ layer: 2, reason: 'Password form served over unencrypted http' })
  }

  return { url, verdict: findings.length ? 'block' : 'allow', findings, at: Date.now() }
}

/* ---------- Element 3: POST-SESSION quarantine ---------- */
export function triQuarantine(url: string): TriLogEntry {
  let host = url
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    /* keep raw */
  }
  addBlocklist(host)
  const entry: TriLogEntry = {
    at: Date.now(),
    url,
    verdict: 'block',
    reasons: [`Origin ${host} quarantined — permanent blocklist entry (Element 3)`],
  }
  triLog(entry)
  try {
    logSecEvent('shield', `Fasternet quarantined origin ${host}`, 'block')
  } catch {
    /* best-effort */
  }
  return entry
}
