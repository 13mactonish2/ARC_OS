// REDSEC v7.0 — /api/glonass/transit : REAL public-transport network (server proxy, no key).
// GET ?bbox=minLon,minLat,maxLon,maxLat → { routes: TransitRoute[], source }
// Chain (mirrors the /api/glonass/nodes resilience pattern):
//   1) Overpass mirrors — route relations with inline member geometry (`out geom`),
//      full clamped window (~0.2°×0.3°), then one batched id query for stop names.
//   2) OSM /api/0.6/map — when Overpass is unreachable (restricted egress): a tighter
//      window (~±1.2 km) whose XML carries nodes+ways+relations; paths and stop names
//      are resolved locally. Same real OSM data, smaller window.
// Every line keeps its real tags: ref, name, from/to/via, operator, network, colour,
// interval (headway), duration (one-way time), opening_hours (service window).
import { NextResponse } from 'next/server'
import { KIND_META, TRANSIT_KIND_ORDER, parseServiceWindow, type TransitKind, type TransitRoute, type TransitStop } from '@/lib/os/glonassTransit'

export const dynamic = 'force-dynamic'

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]

const ROUTE_RE = '^(bus|trolleybus|minibus|tram|subway|light_rail|monorail|train|railway|ferry|coach|shared_taxi)$'
const MAX_ROUTES = 64

const CACHE = new Map<string, { at: number; routes: TransitRoute[]; source: string }>()
const TTL_MS = 15 * 60 * 1000
const CACHE_MAX = 48

let overpassDeadUntil = 0

/* bbox clamp for the Overpass window — city-scale */
const MAX_LAT_SPAN = 0.2
const MAX_LON_SPAN = 0.3
/* OSM /map window (fallback) — the endpoint is area-limited, keep it small */
const MAP_HALF_LAT = 0.011
const MAP_HALF_LON = 0.013

interface OvMember {
  type?: string
  ref?: number
  role?: string
  lat?: number
  lon?: number
  geometry?: { lat?: number; lon?: number }[]
}
interface OvRel {
  type?: string
  id?: number
  tags?: Record<string, string>
  members?: OvMember[]
}
interface OvEl {
  type?: string
  id?: number
  lat?: number
  lon?: number
  center?: { lat?: number; lon?: number }
  tags?: Record<string, string>
}

interface RawStop {
  lat: number
  lon: number
  ref: number
  isWay: boolean
  role: string
  name?: string
}
interface RawRel {
  id: number
  kind: TransitKind
  tags: Record<string, string>
  path: Pt[]
  stops: RawStop[]
}

type Pt = [number, number]

const near = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 2.5e-4 && Math.abs(a[1] - b[1]) < 2.5e-4

/** order member-way segments into one continuous path (greedy endpoint chaining) */
function assemblePath(segs: Pt[][]): Pt[] {
  if (!segs.length) return []
  const used = new Array<boolean>(segs.length).fill(false)
  const out: Pt[] = []
  // longest segment first so the chain follows the main carriageway
  let best = 0
  for (let i = 1; i < segs.length; i++) if (segs[i].length > segs[best].length) best = i
  used[best] = true
  out.push(...segs[best])
  let changed = true
  while (changed) {
    changed = false
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue
      const s = segs[i]
      if (!s.length) {
        used[i] = true
        continue
      }
      const last = out[out.length - 1]
      const first = out[0]
      if (near(s[0], last)) {
        out.push(...s.slice(1))
        used[i] = true
        changed = true
      } else if (near(s[s.length - 1], last)) {
        out.push(...s.slice(0, -1).reverse())
        used[i] = true
        changed = true
      } else if (near(s[0], first)) {
        out.unshift(...s.slice(0, -1))
        used[i] = true
        changed = true
      } else if (near(s[s.length - 1], first)) {
        out.unshift(...s.slice(1).reverse())
        used[i] = true
        changed = true
      }
    }
  }
  return out
}

/** drop near-duplicate vertices; cap length */
function simplify(path: Pt[], cap = 900): Pt[] {
  if (path.length < 3) return path
  const out: Pt[] = [path[0]]
  for (let i = 1; i < path.length; i++) {
    const p = out[out.length - 1]
    if (Math.abs(path[i][0] - p[0]) > 8e-5 || Math.abs(path[i][1] - p[1]) > 8e-5) out.push(path[i])
  }
  if (out.length > cap) {
    const step = out.length / cap
    const thin: Pt[] = []
    for (let i = 0; i < cap; i++) thin.push(out[Math.floor(i * step)])
    thin[cap - 1] = out[out.length - 1]
    return thin
  }
  return out
}

/** OSM interval tag → minutes ("10", "10 mins", "every 12 minutes") */
function parseInterval(v: string | undefined): number | null {
  if (!v) return null
  const m = /(\d{1,3})/.exec(v)
  if (!m) return null
  const n = Number(m[1])
  return n >= 2 && n <= 120 ? n : null
}

/** OSM duration tag → minutes ("00:45", "00:45:30", "45") */
function parseDuration(v: string | undefined): number | null {
  if (!v) return null
  const hm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v.trim())
  if (hm) {
    const m = Number(hm[1]) * 60 + Number(hm[2])
    return m >= 3 && m <= 360 ? m : null
  }
  const n = Number(v.trim())
  return Number.isFinite(n) && n >= 3 && n <= 360 ? n : null
}

function parseColour(v: string | undefined): string | null {
  if (!v) return null
  const m = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec(v.trim())
  if (!m) return null
  let hex = m[1]
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('')
  return `#${hex.toLowerCase()}`
}

const kindOf = (tags: Record<string, string>): TransitKind | null => {
  const k = tags.route || ''
  return (TRANSIT_KIND_ORDER.includes(k as TransitKind) ? k : null) as TransitKind | null
}

function dedupeStops(stops: RawStop[], cap = 48): RawStop[] {
  const out: RawStop[] = []
  for (const s of stops) {
    const prev = out[out.length - 1]
    if (prev && Math.abs(prev.lat - s.lat) < 1.2e-4 && Math.abs(prev.lon - s.lon) < 1.2e-4) continue
    out.push(s)
    if (out.length >= cap) break
  }
  return out
}

/* --------------------- source 1: Overpass (out geom) -------------------------- */

function parseRelationOverpass(rel: OvRel): RawRel | null {
  const tags = rel.tags || {}
  const kind = kindOf(tags)
  if (!kind || !rel.members?.length) return null

  const segs: Pt[][] = []
  const stopCand: RawStop[] = []
  let platformCand: RawStop[] = []

  for (const m of rel.members) {
    const role = m.role || ''
    if (m.type === 'way' && Array.isArray(m.geometry) && m.geometry.length >= 2) {
      const seg: Pt[] = []
      for (const g of m.geometry) {
        if (Number.isFinite(g.lat) && Number.isFinite(g.lon)) seg.push([g.lat as number, g.lon as number])
      }
      if (seg.length >= 2) {
        if (role === '' || role === 'route') segs.push(seg)
        else if (role.startsWith('platform')) {
          const mid = seg[Math.floor(seg.length / 2)]
          platformCand.push({ lat: mid[0], lon: mid[1], ref: m.ref ?? 0, isWay: true, role })
        }
      }
    } else if (m.type === 'node' && Number.isFinite(m.lat) && Number.isFinite(m.lon)) {
      const p: RawStop = { lat: m.lat as number, lon: m.lon as number, ref: m.ref ?? 0, isWay: false, role }
      if (role.startsWith('stop')) stopCand.push(p)
      else if (role.startsWith('platform')) platformCand.push(p)
    }
  }

  const path = simplify(assemblePath(segs))
  if (path.length < 2) return null
  const stopsRaw = stopCand.length ? stopCand : platformCand
  return { id: rel.id ?? 0, kind, tags, path, stops: dedupeStops(stopsRaw) }
}

async function resolveStopNames(refs: { ref: number; isWay: boolean }[]): Promise<Map<number, string>> {
  const nodeIds: number[] = []
  const wayIds: number[] = []
  const seen = new Set<string>()
  for (const r of refs.slice(0, 1400)) {
    const k = `${r.isWay ? 'w' : 'n'}${r.ref}`
    if (seen.has(k) || r.ref <= 0) continue
    seen.add(k)
    if (r.isWay && wayIds.length < 350) wayIds.push(r.ref)
    else if (!r.isWay && nodeIds.length < 350) nodeIds.push(r.ref)
  }
  const names = new Map<number, string>()
  const parts: string[] = []
  if (nodeIds.length) parts.push(`node(id:${nodeIds.join(',')});`)
  if (wayIds.length) parts.push(`way(id:${wayIds.join(',')});`)
  if (!parts.length) return names
  const ql = `[out:json][timeout:15];(${parts.join('')});out tags center;`
  for (const ep of OVERPASS) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'REDSEC-OS/7.0 GLONASS transit' },
        body: `data=${encodeURIComponent(ql)}`,
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      })
      if (!res.ok) throw new Error(`overpass ${res.status}`)
      const raw = (await res.json()) as { elements?: OvEl[] }
      for (const e of raw.elements || []) {
        const nm = e.tags?.name || e.tags?.['name:en'] || e.tags?.ref || ''
        if (e.id !== undefined && nm) names.set(e.id, nm)
      }
      return names
    } catch {
      /* try next mirror */
    }
  }
  return names
}

/* --------------------- source 2: OSM /map + /relation/full -------------------
 * 1) a small /map discovery window yields the transit relations near the view
 *    centre (with their real tags); 2) each selected line is then fetched via
 *    /relation/{id}/full — the COMPLETE line geometry + every member node, so
 *    stops are fully named no matter where the view was. */

interface DiscRel {
  id: number
  tags: Record<string, string>
  routeWays: number
}

const xmlUnesc = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

function scanDiscoveryWindow(xml: string): DiscRel[] {
  const rels: DiscRel[] = []
  const tagRe = /<tag\s+k="([^"]+)"\s+v="([^"]*)"\s*\/>/g
  const memberRe = /<member\s+type="(node|way|relation)"\s+ref="(\d+)"\s+role="([^"]*)"\s*\/>/g
  const relRe = /<relation\s+id="(\d+)"[^>]*>([\s\S]*?)<\/relation>/g
  let m: RegExpExecArray | null
  while ((m = relRe.exec(xml)) !== null) {
    const body = m[2]
    const tags: Record<string, string> = {}
    let t: RegExpExecArray | null
    tagRe.lastIndex = 0
    while ((t = tagRe.exec(body)) !== null) tags[xmlUnesc(t[1])] = xmlUnesc(t[2])
    if (!kindOf(tags)) continue
    let routeWays = 0
    let mm: RegExpExecArray | null
    memberRe.lastIndex = 0
    while ((mm = memberRe.exec(body)) !== null) {
      if (mm[1] === 'way' && (mm[3] === '' || mm[3] === 'route')) routeWays++
    }
    rels.push({ id: Number(m[1]), tags, routeWays })
  }
  return rels
}

function parseRelationFull(xml: string): RawRel | null {
  const nodes = new Map<number, { lat: number; lon: number; name?: string }>()
  const ways = new Map<number, number[]>()
  const tagRe = /<tag\s+k="([^"]+)"\s+v="([^"]*)"\s*\/>/g
  const grabTags = (body: string): Record<string, string> => {
    const tags: Record<string, string> = {}
    let t: RegExpExecArray | null
    tagRe.lastIndex = 0
    while ((t = tagRe.exec(body)) !== null) tags[xmlUnesc(t[1])] = xmlUnesc(t[2])
    return tags
  }
  const nodeRe = /<node\s([^>]*?)(?:\/>|>([\s\S]*?)<\/node>)/g
  let m: RegExpExecArray | null
  while ((m = nodeRe.exec(xml)) !== null) {
    const a = m[1]
    const id = /id="(\d+)"/.exec(a)?.[1]
    const lat = /lat="(-?[\d.]+)"/.exec(a)?.[1]
    const lon = /lon="(-?[\d.]+)"/.exec(a)?.[1]
    if (!id || !lat || !lon) continue
    const tags = grabTags(m[2] || '')
    nodes.set(Number(id), { lat: Number(lat), lon: Number(lon), name: tags.name || tags['name:en'] })
  }
  const ndRe = /<nd\s+ref="(\d+)"\s*\/>/g
  const wayRe = /<way\s+id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g
  while ((m = wayRe.exec(xml)) !== null) {
    const body = m[2]
    const nds: number[] = []
    let n: RegExpExecArray | null
    ndRe.lastIndex = 0
    while ((n = ndRe.exec(body)) !== null) nds.push(Number(n[1]))
    ways.set(Number(m[1]), nds)
  }
  const memberRe = /<member\s+type="(node|way|relation)"\s+ref="(\d+)"\s+role="([^"]*)"\s*\/>/g
  const relRe = /<relation\s+id="(\d+)"[^>]*>([\s\S]*?)<\/relation>/g
  while ((m = relRe.exec(xml)) !== null) {
    const body = m[2]
    const tags = grabTags(body)
    const kind = kindOf(tags)
    if (!kind) continue
    const members: { type: string; ref: number; role: string }[] = []
    let mm: RegExpExecArray | null
    memberRe.lastIndex = 0
    while ((mm = memberRe.exec(body)) !== null) members.push({ type: mm[1], ref: Number(mm[2]), role: mm[3] })

    const segs: Pt[][] = []
    const stopCand: RawStop[] = []
    let platformCand: RawStop[] = []
    for (const mem of members) {
      const role = mem.role || ''
      if (mem.type === 'way') {
        const w = ways.get(mem.ref)
        if (!w || w.length < 2) continue
        const pts: Pt[] = []
        for (const nid of w) {
          const n = nodes.get(nid)
          if (!n) continue // tolerate gaps (rare with /full)
          pts.push([n.lat, n.lon])
        }
        if (pts.length >= 2) {
          if (role === '' || role === 'route') segs.push(pts)
          else if (role.startsWith('platform')) {
            const mid = pts[Math.floor(pts.length / 2)]
            platformCand.push({ lat: mid[0], lon: mid[1], ref: mem.ref, isWay: true, role, name: nodes.get(w[0])?.name })
          }
        }
      } else if (mem.type === 'node') {
        const n = nodes.get(mem.ref)
        if (!n) continue
        const s: RawStop = { lat: n.lat, lon: n.lon, ref: mem.ref, isWay: false, role, name: n.name }
        if (role.startsWith('stop')) stopCand.push(s)
        else if (role.startsWith('platform')) platformCand.push(s)
      }
    }
    const path = simplify(assemblePath(segs))
    if (path.length < 2) return null
    const stopsRaw = stopCand.length ? stopCand : platformCand
    return { id: Number(m[1]), kind, tags, path, stops: dedupeStops(stopsRaw) }
  }
  return null
}

/** pick the lines to fully fetch — diverse kinds, schedule-tagged lines first */
function pickForFullFetch(cands: DiscRel[], cap = 16): DiscRel[] {
  const score = (r: DiscRel) =>
    (r.tags.interval ? 4 : 0) + (r.tags.duration ? 2 : 0) + (r.tags.ref ? 1 : 0) + (r.tags.from && r.tags.to ? 1 : 0) + Math.min(2, Math.floor(r.routeWays / 12))
  const ranked = [...cands].sort((a, b) => score(b) - score(a))
  const perKindCap: Partial<Record<TransitKind, number>> = { bus: 8, tram: 3, subway: 4, train: 3, railway: 2, trolleybus: 3, minibus: 3, coach: 2, light_rail: 3, monorail: 2, ferry: 2, shared_taxi: 2 }
  const taken: DiscRel[] = []
  const byKind = new Map<TransitKind, number>()
  for (const r of ranked) {
    const kind = kindOf(r.tags) as TransitKind
    const used = byKind.get(kind) ?? 0
    if (used >= (perKindCap[kind] ?? 3)) continue
    if (r.routeWays > 320) continue // intercity monsters (Sealdah→New Delhi) stay out of a city map
    byKind.set(kind, used + 1)
    taken.push(r)
    if (taken.length >= cap) break
  }
  return taken
}

/* ------------------------- shared line assembly -------------------------------- */

interface Group {
  key: string
  kind: TransitKind
  refs: RawRel[]
}

function groupRelations(parsed: RawRel[]): Group[] {
  const groups = new Map<string, Group>()
  for (const r of parsed) {
    const refKey = (r.tags.ref || r.tags.name || `rel-${r.id}`).toLowerCase().trim()
    const k = `${r.kind}|${refKey}`
    let g = groups.get(k)
    if (!g) {
      g = { key: k, kind: r.kind, refs: [] }
      groups.set(k, g)
    }
    g.refs.push(r)
  }
  /* rank lines: published schedule tags first, then richer relations */
  return Array.from(groups.values()).sort((a, b) => {
    const score = (g: Group) => {
      const t = g.refs[0].tags
      return (t.interval ? 4 : 0) + (t.duration ? 2 : 0) + (t.ref ? 1 : 0) + Math.min(2, g.refs.length)
    }
    return score(b) - score(a)
  })
}

async function buildRoutes(groups: Group[], withNameLookup: boolean): Promise<TransitRoute[]> {
  if (withNameLookup) {
    const nameRefs: { ref: number; isWay: boolean }[] = []
    for (const g of groups.slice(0, MAX_ROUTES)) for (const r of g.refs) for (const s of r.stops) nameRefs.push({ ref: s.ref, isWay: s.isWay })
    const names = await resolveStopNames(nameRefs)
    for (const g of groups.slice(0, MAX_ROUTES)) {
      for (const r of g.refs) {
        for (const s of r.stops) {
          if (!s.name && names.has(s.ref)) s.name = names.get(s.ref)
        }
      }
    }
  }

  const routes: TransitRoute[] = []
  for (const g of groups.slice(0, MAX_ROUTES)) {
    const meta = KIND_META[g.kind]
    const a = g.refs[0]
    const b = g.refs.length > 1 ? g.refs[1] : null
    const tags = a.tags

    const stopsOf = (r: RawRel): TransitStop[] =>
      r.stops.map((s) => ({ lat: s.lat, lon: s.lon, name: s.name || 'Stop' }))
    const stops = (a.stops.length ? stopsOf(a) : b && b.stops.length ? stopsOf(b) : []).slice(0, 48)

    const svc = parseServiceWindow(tags.opening_hours || b?.tags.opening_hours)
    const intervalTag = parseInterval(tags.interval) || parseInterval(b?.tags.interval)
    const durationTag = parseDuration(tags.duration) || parseDuration(b?.tags.duration)

    const lineName = tags.name || b?.tags.name || `${meta.label} ${tags.ref || a.id}`
    routes.push({
      id: `r${a.id}`,
      kind: g.kind,
      ref: tags.ref || b?.tags.ref || lineName,
      name: lineName,
      from: tags.from || b?.tags.from || stops[0]?.name || '',
      to: tags.to || b?.tags.to || stops[stops.length - 1]?.name || '',
      via: tags.via || b?.tags.via,
      operator: tags.operator || b?.tags.operator,
      network: tags.network || b?.tags.network,
      colour: parseColour(tags.colour || b?.tags.colour) || meta.color,
      intervalMin: intervalTag ?? meta.headwayMin,
      intervalFromTag: intervalTag !== null,
      durationMin: durationTag ?? 0,
      durationFromTag: durationTag !== null,
      serviceStartMin: svc?.start ?? meta.startMin,
      serviceEndMin: svc?.end ?? meta.endMin,
      serviceFromTag: svc !== null,
      path: a.path,
      pathIn: b ? b.path : [],
      stops,
      hasInboundRelation: !!b,
    })
  }
  return routes
}

/* --------------------------------- handler ------------------------------------ */

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const bbox = (searchParams.get('bbox') || '').trim()
  if (!/^-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+$/.test(bbox)) {
    return NextResponse.json({ routes: [], error: 'bad bbox' }, { status: 400 })
  }
  const [minLon0, minLat0, maxLon0, maxLat0] = bbox.split(',').map(Number)
  // clamp the Overpass window around its centre
  const cLat = (minLat0 + maxLat0) / 2
  const cLon = (minLon0 + maxLon0) / 2
  const minLat = Math.max(-85, cLat - MAX_LAT_SPAN / 2)
  const maxLat = Math.min(85, cLat + MAX_LAT_SPAN / 2)
  const minLon = Math.max(-179.9, cLon - MAX_LON_SPAN / 2)
  const maxLon = Math.min(179.9, cLon + MAX_LON_SPAN / 2)

  const key = `${minLat.toFixed(3)},${minLon.toFixed(3)},${maxLat.toFixed(3)},${maxLon.toFixed(3)}`
  const hit = CACHE.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) {
    return NextResponse.json({ routes: hit.routes, source: hit.source, cached: true })
  }

  /* ---- 1) Overpass mirrors ---- */
  if (Date.now() > overpassDeadUntil) {
    const ql = `[out:json][timeout:25];relation["route"~"${ROUTE_RE}"](${minLat.toFixed(4)},${minLon.toFixed(4)},${maxLat.toFixed(4)},${maxLon.toFixed(4)});out geom;`
    let lastErr = ''
    for (const ep of OVERPASS) {
      try {
        const res = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'REDSEC-OS/7.0 GLONASS transit' },
          body: `data=${encodeURIComponent(ql)}`,
          cache: 'no-store',
          signal: AbortSignal.timeout(28000),
        })
        if (!res.ok) throw new Error(`overpass ${res.status}`)
        const raw = (await res.json()) as { elements?: OvRel[] }
        const parsed: RawRel[] = []
        for (const el of raw.elements || []) {
          if (el.type !== 'relation') continue
          const r = parseRelationOverpass(el as OvRel)
          if (r) parsed.push(r)
        }
        if (!parsed.length) throw new Error('overpass returned no transit relations')
        const routes = await buildRoutes(groupRelations(parsed), true)
        if (CACHE.size >= CACHE_MAX) {
          const oldest = CACHE.keys().next().value
          if (oldest !== undefined) CACHE.delete(oldest)
        }
        CACHE.set(key, { at: Date.now(), routes, source: 'overpass' })
        return NextResponse.json({ routes, source: 'overpass', count: routes.length })
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err)
      }
    }
    // all mirrors failed — trip the breaker for 8 min
    overpassDeadUntil = Date.now() + 8 * 60 * 1000
    console.error('[glonass/transit] all overpass mirrors failed →', lastErr)
  }

  /* ---- 2) OSM /map discovery + /relation/{id}/full per line (no key, works under restricted egress) ---- */
  try {
    const f = (n: number) => n.toFixed(4)
    const mb = `${f(cLon - MAP_HALF_LON)},${f(cLat - MAP_HALF_LAT)},${f(cLon + MAP_HALF_LON)},${f(cLat + MAP_HALF_LAT)}`
    const dRes = await fetch(`https://api.openstreetmap.org/api/0.6/map?bbox=${mb}`, {
      headers: { 'User-Agent': 'REDSEC-OS/7.0 GLONASS transit scan', Accept: 'application/xml' },
      cache: 'no-store',
      signal: AbortSignal.timeout(45000),
    })
    if (!dRes.ok) throw new Error(`map ${dRes.status}`)
    const dXml = await dRes.text()
    const cands = scanDiscoveryWindow(dXml)
    if (!cands.length) throw new Error('map window has no transit relations')

    const chosen = pickForFullFetch(cands)
    /* fetch complete line geometry — batches of 5, each /full carries every member node */
    const raws: RawRel[] = []
    const BATCH = 5
    for (let i = 0; i < chosen.length; i += BATCH) {
      const part = chosen.slice(i, i + BATCH)
      const got = await Promise.all(
        part.map(async (c) => {
          try {
            const res = await fetch(`https://api.openstreetmap.org/api/0.6/relation/${c.id}/full`, {
              headers: { 'User-Agent': 'REDSEC-OS/7.0 GLONASS transit line', Accept: 'application/xml' },
              cache: 'no-store',
              signal: AbortSignal.timeout(25000),
            })
            if (!res.ok) return null
            return parseRelationFull(await res.text())
          } catch {
            return null
          }
        }),
      )
      for (const r of got) if (r) raws.push(r)
    }
    if (!raws.length) throw new Error('no line geometry could be fetched')

    const routes = await buildRoutes(groupRelations(raws), false) // stop names already resolved from the /full payloads
    if (CACHE.size >= CACHE_MAX) {
      const oldest = CACHE.keys().next().value
      if (oldest !== undefined) CACHE.delete(oldest)
    }
    CACHE.set(key, { at: Date.now(), routes, source: 'osm-map' })
    return NextResponse.json({ routes, source: 'osm-map', count: routes.length })
  } catch (err) {
    console.error('[glonass/transit] osm-map fallback failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ routes: [], error: 'Transit network unavailable — try again shortly' }, { status: 502 })
  }
}
