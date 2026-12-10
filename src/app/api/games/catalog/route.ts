/* GET /api/games/catalog — REDSEC Gaming Hub ▸ Ported Games catalog.
 * Returns the full crawler-built catalog of browser-ported games
 * (mirror/ported-games.json — one row per game: name, genre, description,
 * thumbnail, embed kind). The response is cached in module memory keyed by
 * the source file mtime, so repeated hits cost nothing.
 *
 * Query params (all optional):
 *   q     — case-insensitive search over name/description/genre
 *   genre — exact genre filter (e.g. Puzzle)
 *   shelf — one of the hub shelves (play-here, editors-picks, …)
 *   limit — max rows (default: all)
 */
import { NextResponse } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'
import { clientKey, rateLimit, tooMany } from '@/lib/server/security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SRC = (() => {
  const cwd = process.cwd()
  if (cwd.includes(`${path.sep}.next${path.sep}standalone`)) {
    const proj = path.resolve(cwd, '..', '..')
    if (fs.existsSync(path.join(proj, 'mirror', 'ported-games.json'))) return path.join(proj, 'mirror', 'ported-games.json')
  }
  return path.join(cwd, 'mirror', 'ported-games.json')
})()

export interface PortedGame {
  slug: string
  name: string
  desc: string
  genre: string
  thumb: string
  embed: string
  local: boolean
  pageError?: string
  shelves: string[]
  collections: string[]
  /** deploy-refix 5 — fully-resolvable in-OS play URL. Relative origin paths
   * (/runtime/<slug>/, /arcade-player/?…) 404'd inside the OS frame because
   * they were origin-relative — this maps every catalog row onto a route
   * that actually exists here, so ALL 532 games are playable. */
  playUrl?: string
}

interface CatalogFile { generatedAt: number; source: string; total: number; games: PortedGame[] }

/* deploy-refix 5 — map a catalog row's raw embed onto a URL that WORKS inside
 * the OS:
 *   · local games + origin-relative /runtime/<slug>/ → the caching mirror
 *     route /api/games/file/<slug> (disk cache, rewrite, stampede guard);
 *   · origin-relative /arcade-player/… (171 flash/arcade titles) → the curl
 *     passthrough pipe /api/games/p2b/… (Cloudflare only passes the curl
 *     handshake + iframe Sec-Fetch headers, never the Node TLS fingerprint);
 *   · absolute http(s) embeds pass through untouched (external hosts).
 */
function playUrlFor(g: PortedGame): string | undefined {
  if (g.local) return `/api/games/file/${g.slug}`
  const e = g.embed || ''
  if (e.startsWith('/runtime/')) return `/api/games/file/${g.slug}`
  if (e.startsWith('/arcade-player')) return `/api/games/p2b${e}`
  if (e) return e
  return undefined
}

let cache: { mtime: number; data: CatalogFile } | null = null

function load(): CatalogFile | { error: string } {
  try {
    const st = fs.statSync(SRC)
    if (cache && cache.mtime === st.mtimeMs) return cache.data
    const data = JSON.parse(fs.readFileSync(SRC, 'utf8')) as CatalogFile
    cache = { mtime: st.mtimeMs, data }
    return data
  } catch (e) {
    return { error: `catalog not built yet (${(e as Error).message.slice(0, 80)})` }
  }
}

export async function GET(req: Request) {
  const limited = rateLimit(clientKey(req, 'gamescatalog'), 120, 60_000)
  if (!limited.ok) return tooMany(limited.retryAfter)

  const cat = load()
  if ('error' in cat) {
    return NextResponse.json({ ok: false, error: 'catalog unavailable', detail: cat.error, games: [], total: 0 }, { status: 503 })
  }

  const url = new URL(req.url)
  const q = (url.searchParams.get('q') || '').trim().toLowerCase()
  const genre = (url.searchParams.get('genre') || '').trim().toLowerCase()
  const shelf = (url.searchParams.get('shelf') || '').trim().toLowerCase()
  const limit = Math.min(1200, Math.max(1, Number(url.searchParams.get('limit')) || cat.total || 1200))

  let games = cat.games
  if (q) {
    games = games.filter((g) =>
      g.name.toLowerCase().includes(q) ||
      g.desc.toLowerCase().includes(q) ||
      g.genre.toLowerCase().includes(q) ||
      g.slug.includes(q.replace(/\s+/g, '-')),
    )
  }
  if (genre) games = games.filter((g) => g.genre.toLowerCase() === genre)
  if (shelf) games = games.filter((g) => g.shelves.some((s) => s.toLowerCase() === shelf))

  const genres = [...new Set(cat.games.map((g) => g.genre).filter(Boolean))].sort()
  const shelves = [...new Set(cat.games.flatMap((g) => g.shelves))]

  /* attach the resolvable play URL (computed from the raw row, cache-free) */
  const out = games.slice(0, limit).map((g) => {
    const playUrl = playUrlFor(g)
    return playUrl ? { ...g, playUrl } : g
  })

  return NextResponse.json(
    {
      ok: true,
      generatedAt: cat.generatedAt,
      total: cat.total,
      matches: games.length,
      genres,
      shelves,
      games: out,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
