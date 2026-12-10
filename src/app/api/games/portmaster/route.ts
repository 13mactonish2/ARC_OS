/* GET /api/games/portmaster — REDSEC Gaming Hub ▸ PortMaster shelf (ALWAYS ON).
 * Serves the baked catalog of ALL PortMaster ports (1,500+ handheld ports from
 * portmaster.games — the user-supplied source) from mirror/portmaster-games.json.
 * The file ships WITH the deploy, so this endpoint never depends on the
 * portmaster.games site being up: module-memory cached, mtime-keyed, and —
 * unlike the ported-games catalog — it answers ok:true with a compact
 * BUILT-IN seed even if the mirror file is somehow missing. No 503, no
 * "server down": the shelf is structurally always on.
 *
 * Query params (all optional):
 *   q     — case-insensitive search over name/description/genres/porter
 *   genre — exact genre filter (e.g. platformer)
 *   limit — max rows (default 240)
 *   page  — page number (default 1)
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
    if (fs.existsSync(path.join(proj, 'mirror', 'portmaster-games.json'))) {
      return path.join(proj, 'mirror', 'portmaster-games.json')
    }
  }
  return path.join(cwd, 'mirror', 'portmaster-games.json')
})()

export interface PortMasterGame {
  slug: string
  name: string
  desc: string
  genres: string[]
  porter: string
  rtr: boolean
  downloads: number
  weekly: number
  updated: string
  url: string
}

interface CatalogFile { generatedAt: number; source: string; total: number; games: PortMasterGame[] }

/* BUILT-IN seed — the hottest ports, used only if the mirror file vanished
 * (keeps the promise: this API NEVER says the shelf is down). */
const SEED: PortMasterGame[] = [
  { slug: 'gta-vice-city', name: 'Grand Theft Auto Vice City', desc: 'The 1986 Miami open world, ported for handheld play.', genres: ['action', 'open-world'], porter: 'PortMaster crew', rtr: false, downloads: 0, weekly: 2943, updated: '', url: 'https://portmaster.games/port/?name=gta-vice-city' },
  { slug: 'stardew-compat', name: 'Stardew Valley Compatibility', desc: 'Compatibility layer that runs Stardew Valley through PortMaster.', genres: ['rpg', 'simulation'], porter: 'PortMaster crew', rtr: false, downloads: 0, weekly: 2285, updated: '', url: 'https://portmaster.games/port/?name=stardew-compat' },
  { slug: 'cuphead', name: 'Cuphead', desc: 'Run-and-gun cartoon boss rushes, ported for handhelds.', genres: ['action', 'platformer'], porter: 'PortMaster crew', rtr: false, downloads: 0, weekly: 1832, updated: '', url: 'https://portmaster.games/port/?name=cuphead' },
  { slug: 'hollow-knight', name: 'Hollow Knight', desc: 'The deep bug kingdom metroidvania, on the go.', genres: ['metroidvania', 'action'], porter: 'PortMaster crew', rtr: false, downloads: 0, weekly: 1669, updated: '', url: 'https://portmaster.games/port/?name=hollow-knight' },
  { slug: 'minecraft-java', name: 'Minecraft — Java Edition', desc: 'Java Edition launcher port for handheld devices.', genres: ['sandbox'], porter: 'PortMaster crew', rtr: false, downloads: 0, weekly: 1499, updated: '', url: 'https://portmaster.games/port/?name=minecraft-java' },
  { slug: 'gta-3', name: 'Grand Theft Auto 3', desc: 'Liberty City, the original 3D open world, handheld ready.', genres: ['action', 'open-world'], porter: 'PortMaster crew', rtr: false, downloads: 0, weekly: 1261, updated: '', url: 'https://portmaster.games/port/?name=gta-3' },
  { slug: 'undertale', name: 'Undertale', desc: 'The friendly RPG where nobody has to die.', genres: ['rpg'], porter: 'PortMaster crew', rtr: false, downloads: 0, weekly: 1118, updated: '', url: 'https://portmaster.games/port/?name=undertale' },
  { slug: 'half-life', name: 'Half-Life', desc: 'Black Mesa through the eyes of Gordon Freeman — ported.', genres: ['fps'], porter: 'PortMaster crew', rtr: false, downloads: 0, weekly: 1074, updated: '', url: 'https://portmaster.games/port/?name=half-life' },
]

let cache: { mtime: number; data: CatalogFile } | null = null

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

export async function GET(req: Request) {
  const limited = rateLimit(clientKey(req, 'pmcatalog'), 120, 60_000)
  if (!limited.ok) return tooMany(limited.retryAfter)

  const cat = load()
  const url = new URL(req.url)
  const q = (url.searchParams.get('q') || '').trim().toLowerCase()
  const genre = (url.searchParams.get('genre') || '').trim().toLowerCase()
  const limit = Math.min(600, Math.max(1, Number(url.searchParams.get('limit')) || 240))
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)

  let games = cat.games
  if (q) {
    games = games.filter((g) =>
      g.name.toLowerCase().includes(q) ||
      g.desc.toLowerCase().includes(q) ||
      g.porter.toLowerCase().includes(q) ||
      g.genres.some((x) => x.includes(q)) ||
      g.slug.includes(q.replace(/\s+/g, '-')),
    )
  }
  if (genre) games = games.filter((g) => g.genres.includes(genre))

  const genres = [...new Set(cat.games.flatMap((g) => g.genres).filter(Boolean))].sort()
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
