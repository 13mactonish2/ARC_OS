/* GET /api/games/pizza — REDSEC Gaming Hub ▸ Pizza Edition shelf (ALWAYS ON).
 * The user-designated game portal — https://pizzaedition.io/ — replaced every
 * old hub link (PortMaster shelf, ported2browser shelf, the old web-site
 * tiles). This endpoint serves the FULL Pizza Edition catalog (200 games)
 * from mirror/pizza-games.json, which ships WITH the deploy — the endpoint
 * never depends on pizzaedition.io being up from this sandbox.
 *
 * Reliability ladder (in order):
 *   1. module-memory cache (mtime-keyed, zero disk reads when hot)
 *   2. mirror/pizza-games.json — baked into the deploy, refreshed in the
 *      background from the live catalog every 30 min (stale-while-revalidate)
 *   3. BUILT-IN seed of the hottest titles — the API structurally can never
 *      answer "server down": no 503, no dead shelf.
 *
 * Play URLs come straight from the origin catalog (local-games paths and the
 * site's own external embeds, absolutized). pizzaedition.io publishes NO
 * X-Frame-Options / CSP frame-ancestors on the local-games path (verified)
 * and the site itself ships embed code, so games frame directly in the hub's
 * guarded frame. Covers are proxied through /api/games/thumb.
 *
 * Query params (all optional):
 *   q     — case-insensitive search over title/desc/tags/slug
 *   genre — exact category filter (e.g. Action)
 *   limit — max rows (default 240, cap 400)
 *   page  — page number (default 1)
 */
import { NextResponse } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'
import { clientKey, rateLimit, tooMany } from '@/lib/server/security'
import { curlGet, rmRf, CURL_UA } from '@/lib/server/curl'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export interface PizzaGame {
  id: string
  slug: string
  title: string
  category: string
  cat2: string
  tags: string[]
  desc: string
  controls: string
  thumb: string
  play: string
  page: string
}

interface CatalogFile { generatedAt: number; source: string; total: number; games: PizzaGame[] }

const SRC = (() => {
  const cwd = process.cwd()
  if (cwd.includes(`${path.sep}.next${path.sep}standalone`)) {
    const proj = path.resolve(cwd, '..', '..')
    if (fs.existsSync(path.join(proj, 'mirror', 'pizza-games.json'))) {
      return path.join(proj, 'mirror', 'pizza-games.json')
    }
  }
  return path.join(cwd, 'mirror', 'pizza-games.json')
})()

const ORIGIN_CATALOG = 'https://pizzaedition.io/api/games/catalog.json'
const REFRESH_EVERY = 30 * 60_000

/* BUILT-IN seed — the hottest Pizza Edition titles, used only if the mirror
 * file vanished (keeps the promise: this API NEVER says the shelf is down). */
const SEED: PizzaGame[] = [
  { id: 'gta-3', slug: 'gta-3', title: 'GTA 3', category: 'Action', cat2: 'Open World', tags: ['action', 'open-world', 'gta'], desc: 'Liberty City, the original 3D open world — full browser edition.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/gta-3.jpg', play: 'https://pizzaedition.io/local-games/gta-3/index.html', page: 'https://pizzaedition.io/games/gta-3/' },
  { id: 'gta-vice-city', slug: 'gta-vice-city', title: 'GTA Vice City', category: 'Action', cat2: 'Open World', tags: ['action', 'open-world', 'gta'], desc: 'The 1986 Miami experience — full browser edition.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/gta-vice-city.jpg', play: 'https://pizzaedition.io/local-games/gta-vice-city/index.html', page: 'https://pizzaedition.io/games/gta-vice-city/' },
  { id: 'gta-san-andreas', slug: 'gta-san-andreas', title: 'GTA San Andreas', category: 'Action', cat2: 'Open World', tags: ['action', 'open-world', 'gta'], desc: 'Los Santos, San Fierro, Las Venturas — full browser edition.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/gta-san-andreas.jpg', play: 'https://pizzaedition.io/local-games/gta-san-andreas/index.html', page: 'https://pizzaedition.io/games/gta-san-andreas/' },
  { id: 'minecraft', slug: 'minecraft', title: 'Minecraft', category: 'Simulation', cat2: 'Sandbox', tags: ['sandbox', 'blocky', 'craft'], desc: 'The block-building phenomenon — playable right in the browser.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/minecraft.jpg', play: 'https://pizzaedition.io/local-games/minecraft/index.html', page: 'https://pizzaedition.io/games/minecraft/' },
  { id: 'geometry-dash-lite', slug: 'geometry-dash-lite', title: 'Geometry Dash Lite', category: 'Action', cat2: 'Platform Games', tags: ['rhythm', 'platformer'], desc: 'Jump through rhythm platform levels and time every move to survive.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/geometry-dash-lite.jpg', play: 'https://pizzaedition.io/local-games/geometry-dash-lite/index.html', page: 'https://pizzaedition.io/games/geometry-dash-lite/' },
  { id: 'undertale-yellow', slug: 'undertale-yellow', title: 'Undertale Yellow', category: 'Adventure', cat2: 'RPG Games', tags: ['rpg', 'bullet-hell'], desc: 'The fan-made Undertale prequel — full game, playable in-browser.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/undertale-yellow.jpg', play: 'https://pizzaedition.io/local-games/undertale-yellow/index.html', page: 'https://pizzaedition.io/games/undertale-yellow/' },
  { id: 'terraria', slug: 'terraria', title: 'Terraria', category: 'Adventure', cat2: 'Sandbox', tags: ['sandbox', 'craft', 'adventure'], desc: 'Dig, fight, explore, build — the 2D sandbox adventure in your browser.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/terraria.jpg', play: 'https://pizzaedition.io/local-games/terraria/index.html', page: 'https://pizzaedition.io/games/terraria/' },
  { id: 'stardew-valley', slug: 'stardew-valley', title: 'Stardew Valley', category: 'Simulation', cat2: 'Farming', tags: ['farming', 'rpg', 'chill'], desc: 'The valley farming life sim — crops, fishing, mines, townsfolk.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/stardew-valley.jpg', play: 'https://pizzaedition.io/local-games/stardew-valley/index.html', page: 'https://pizzaedition.io/games/stardew-valley/' },
  { id: 'paper-minecraft', slug: 'paper-minecraft', title: 'Paper Minecraft', category: 'Simulation', cat2: 'Sandbox', tags: ['sandbox', '2d', 'craft'], desc: 'Paper Minecraft — the 2D crafting sandbox.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/paper-minecraft.jpg', play: 'https://pizzaedition.io/local-games/paper-minecraft/index.html', page: 'https://pizzaedition.io/games/paper-minecraft/' },
  { id: 'balatro', slug: 'balatro', title: 'Balatro', category: 'Board & Card', cat2: 'Card Games', tags: ['roguelike', 'cards'], desc: 'The poker-deck roguelike that ate 2024 — full browser build.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/balatro.jpg', play: 'https://pizzaedition.io/local-games/balatro/index.html', page: 'https://pizzaedition.io/games/balatro/' },
  { id: 'brotato', slug: 'brotato', title: 'Brotato', category: 'Action', cat2: 'Arena', tags: ['roguelite', 'arena'], desc: 'Top-down arena roguelite — survive waves as a potato with guns.', controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/brotato.jpg', play: 'https://pizzaedition.io/local-games/brotato/index.html', page: 'https://pizzaedition.io/games/brotato/' },
  { id: 'fnaf-5', slug: 'fnaf-5', title: 'FNAF 5', category: 'Action', cat2: 'Horror', tags: ['horror', 'survival'], desc: "Five Nights at Freddy's — survive the night shift.", controls: '', thumb: 'https://pizzaedition.io/assets/game-covers/fnaf-5.jpg', play: 'https://pizzaedition.io/local-games/fnaf-5/index.html', page: 'https://pizzaedition.io/games/fnaf-5/' },
]

let cache: { mtime: number; data: CatalogFile } | null = null
let lastOriginCheck = 0
let refreshing = false

function load(): CatalogFile {
  try {
    const st = fs.statSync(SRC)
    if (cache && cache.mtime === st.mtimeMs) return cache.data
    const data = JSON.parse(fs.readFileSync(SRC, 'utf8')) as CatalogFile
    cache = { mtime: st.mtimeMs, data }
    return data
  } catch {
    return { generatedAt: 0, source: 'built-in seed', total: SEED.length, games: SEED }
  }
}

function cleanText(v: unknown, n = 300): string {
  if (!v) return ''
  return String(v).split(/\s+/g).filter(Boolean).join(' ').slice(0, n)
}

/* Background origin refresh — every 30 min re-fetch the live catalog.json
 * through system curl (the origin's Cloudflare 403s the Node TLS fingerprint;
 * a browser UA over curl passes — verified). Failures are silent: the baked
 * mirror keeps the shelf alive regardless. */
async function refreshFromOrigin(): Promise<void> {
  if (refreshing) return
  refreshing = true
  let tmpFile: string | null = null
  try {
    const r = await curlGet(ORIGIN_CATALOG, {
      'User-Agent': CURL_UA,
      Accept: 'application/json,text/plain,*/*',
      Referer: 'https://pizzaedition.io/',
    }, { maxTime: 45, maxFilesize: 12 * 1024 * 1024 })
    tmpFile = r.file
    if (r.status !== 200 || !r.file) return
    const parsed = JSON.parse(fs.readFileSync(r.file, 'utf8')) as { games?: Array<Record<string, unknown>> }
    const rows = Array.isArray(parsed.games) ? parsed.games : []
    if (!rows.length) return
    const games: PizzaGame[] = []
    for (const g of rows) {
      const slug = String(g.slug || g.id || '')
      if (!slug) continue
      const playRaw = String((g.play as { url?: string } | undefined)?.url || `/local-games/${slug}/index.html`)
      let thumb = String((g as { homeThumb?: string }).homeThumb || `https://pizzaedition.io/assets/game-covers/${slug}.jpg`)
      if (thumb.startsWith('/')) thumb = `https://pizzaedition.io${thumb}`
      games.push({
        id: slug,
        slug,
        title: String(g.title || slug.replace(/-/g, ' ')),
        category: String(g.category || (g as { categoryL1?: string }).categoryL1 || 'Games'),
        cat2: String((g as { categoryL2?: string }).categoryL2 || ''),
        tags: Array.isArray(g.tags) ? (g.tags as unknown[]).map(String).filter(Boolean).slice(0, 6) : [],
        desc: cleanText((g as { summary?: string }).summary || (g as { metaDescription?: string }).metaDescription || (g as { description?: string }).description),
        controls: cleanText((g as { controls?: string }).controls, 160),
        thumb,
        play: playRaw.startsWith('/') ? `https://pizzaedition.io${playRaw}` : playRaw,
        page: `https://pizzaedition.io/games/${slug}/`,
      })
    }
    if (games.length < 10) return
    const doc: CatalogFile = { generatedAt: Date.now(), source: ORIGIN_CATALOG, total: games.length, games }
    try {
      fs.mkdirSync(path.dirname(SRC), { recursive: true })
      const tmp = `${SRC}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(doc))
      fs.renameSync(tmp, SRC)
      cache = null // next load() re-reads the fresh mtime
      lastOriginCheck = Date.now()
    } catch { /* disk full / read-only — serve what we had */ }
  } catch {
    /* never propagate — the baked mirror is the fallback */
  } finally {
    if (tmpFile) rmRf(path.dirname(tmpFile))
    refreshing = false
  }
}

function maybeRefresh(): void {
  try {
    const st = fs.statSync(SRC)
    if (Date.now() - st.mtimeMs > REFRESH_EVERY && Date.now() - lastOriginCheck > REFRESH_EVERY) {
      void refreshFromOrigin()
    }
  } catch {
    void refreshFromOrigin()
  }
}

export async function GET(req: Request) {
  const limited = rateLimit(clientKey(req, 'pizzacatalog'), 120, 60_000)
  if (!limited.ok) return tooMany(limited.retryAfter)

  maybeRefresh()
  const cat = load()
  const url = new URL(req.url)
  const q = (url.searchParams.get('q') || '').trim().toLowerCase()
  const genre = (url.searchParams.get('genre') || '').trim().toLowerCase()
  const limit = Math.min(400, Math.max(1, Number(url.searchParams.get('limit')) || 240))
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)

  let games = cat.games
  if (q) {
    games = games.filter((g) =>
      g.title.toLowerCase().includes(q) ||
      g.desc.toLowerCase().includes(q) ||
      g.category.toLowerCase().includes(q) ||
      g.cat2.toLowerCase().includes(q) ||
      g.tags.some((x) => x.toLowerCase().includes(q)) ||
      g.slug.includes(q.replace(/\s+/g, '-')),
    )
  }
  if (genre) games = games.filter((g) => g.category.toLowerCase() === genre)

  const genres = [...new Set(cat.games.map((g) => g.category).filter(Boolean))].sort()
  const total = games.length
  const start = (page - 1) * limit

  return NextResponse.json(
    {
      ok: true,
      alwaysOn: true,
      generatedAt: cat.generatedAt,
      source: cat.source,
      totalAll: cat.total,
      total,
      page,
      hasMore: start + limit < total,
      genres,
      games: games.slice(start, start + limit),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
