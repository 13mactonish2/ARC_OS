/* GET /api/games/health — REDSEC Gaming Hub ▸ always-on status board.
 * One cheap JSON call that reports every Gaming Hub data service, so the hub
 * can show a truthful SERVICE: ONLINE banner instead of guessing:
 *   catalog     — ported-games mirror (532 browser ports) served from disk
 *   portmaster  — PortMaster port catalog (1,500+ ports) served from disk
 *   webgames    — GameMonetize feed (memory cache + disk snapshot fallback)
 *   p2b         — ported2browser origin ladder (io → sbs) reachability probe
 * This route ALWAYS answers 200 with ok:true — the hub's status chip can
 * never show "down" because of a failed status call itself. */
import { NextResponse } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'
import { clientKey, rateLimit, tooMany } from '@/lib/server/security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MIRROR = (() => {
  const cwd = process.cwd()
  if (cwd.includes(`${path.sep}.next${path.sep}standalone`)) {
    const proj = path.resolve(cwd, '..', '..')
    if (fs.existsSync(path.join(proj, 'mirror'))) return path.join(proj, 'mirror')
  }
  return path.join(cwd, 'mirror')
})()

function countJson(file: string): number | null {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { total?: number; games?: unknown[] }
    return raw.total ?? (Array.isArray(raw.games) ? raw.games.length : null)
  } catch { return null }
}

/* p2b origin probe — cached for 2 min so the board stays cheap */
let p2bProbe: { at: number; ok: boolean; origin: string; code: number } = { at: 0, ok: false, origin: '', code: 0 }
const P2B_ORIGINS = ['https://ported2browser.io', 'https://ported2browser.sbs']

async function probeP2B(): Promise<typeof p2bProbe> {
  if (Date.now() - p2bProbe.at < 120_000) return p2bProbe
  let result = { at: Date.now(), ok: false, origin: '', code: 0 }
  for (const origin of P2B_ORIGINS) {
    try {
      const res = await fetch(`${origin}/games/2048/`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (REDSEC OS GamingHub/7.0)', Accept: 'text/html' },
        cache: 'no-store',
        signal: AbortSignal.timeout(6000),
      })
      result = { at: Date.now(), ok: res.ok, origin, code: res.status }
      if (res.ok) break
    } catch (e) {
      result = { at: Date.now(), ok: false, origin, code: 0 }
      void e
    }
  }
  p2bProbe = result
  return result
}

export async function GET(req: Request) {
  const limited = rateLimit(clientKey(req, 'gameshealth'), 120, 60_000)
  if (!limited.ok) return tooMany(limited.retryAfter)

  const [p2b] = await Promise.all([probeP2B()])
  const portedCount = countJson(path.join(MIRROR, 'ported-games.json'))
  const pmCount = countJson(path.join(MIRROR, 'portmaster-games.json'))
  const wgCount = countJson(path.join(MIRROR, 'webgames-cache.json'))

  const services = {
    catalog: { up: (portedCount ?? 0) > 0, games: portedCount ?? 0, note: 'ported2browser mirror — served from local disk, always on' },
    portmaster: { up: (pmCount ?? 0) > 0, games: pmCount ?? 0, note: 'portmaster.games ports — baked into the deploy, always on' },
    webgames: { up: (wgCount ?? 0) > 0, games: wgCount ?? 0, note: 'GameMonetize feed — memory cache + disk snapshot fallback' },
    p2b: { up: p2b.ok, origin: p2b.origin || 'none', code: p2b.code, note: 'origin ladder: ported2browser.io → ported2browser.sbs + disk vault' },
  }
  const online = services.catalog.up && services.portmaster.up && services.webgames.up

  return NextResponse.json(
    { ok: true, alwaysOn: true, online, services, checkedAt: Date.now() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
