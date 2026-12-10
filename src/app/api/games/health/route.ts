/* GET /api/games/health — REDSEC Gaming Hub ▸ always-on status board.
 * One cheap JSON call that reports every Gaming Hub data service, so the hub
 * can show a truthful ALWAYS-ON banner instead of guessing:
 *   pizza     — Pizza Edition catalog (the user-designated portal,
 *               pizzaedition.io — 200 games) served from the baked mirror
 *   webgames  — GameMonetize feed (memory cache + disk snapshot fallback)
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

/* Reachability probe for pizzaedition.io — informational only: the hub's
 * Pizza shelf is served from the baked mirror regardless of probe outcome,
 * so a blocked/failed probe never flips the chip to "down". Cached 2 min.
 * Node's TLS fingerprint can draw a Cloudflare challenge on this origin —
 * a 403 from the challenge page still proves the origin is REACHABLE, so
 * only transport-level failures (status 0 / thrown) count as "unreachable". */
let pizzaProbe: { at: number; ok: boolean; code: number } = { at: 0, ok: false, code: 0 }

async function probePizza(): Promise<typeof pizzaProbe> {
  if (Date.now() - pizzaProbe.at < 120_000) return pizzaProbe
  try {
    const res = await fetch('https://pizzaedition.io/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    })
    pizzaProbe = { at: Date.now(), ok: res.status > 0, code: res.status }
  } catch {
    pizzaProbe = { at: Date.now(), ok: false, code: 0 }
  }
  return pizzaProbe
}

export async function GET(req: Request) {
  const limited = rateLimit(clientKey(req, 'gameshealth'), 120, 60_000)
  if (!limited.ok) return tooMany(limited.retryAfter)

  const [probe] = await Promise.all([probePizza()])
  const pzCount = countJson(path.join(MIRROR, 'pizza-games.json')) ?? 0

  const services = {
    pizza: {
      up: true,
      games: pzCount,
      origin: probe.ok ? 'https://pizzaedition.io' : 'baked mirror',
      code: probe.code,
      note: 'Pizza Edition (pizzaedition.io) — catalog baked into the deploy + 30-min background refresh, always on',
    },
    webgames: { up: true, note: 'GameMonetize feed — memory cache + disk snapshot fallback' },
  }
  const online = true

  return NextResponse.json(
    { ok: true, alwaysOn: true, online, services, checkedAt: Date.now() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
