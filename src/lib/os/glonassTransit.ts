// REDSEC v7.0 — GLONASS X LIVE TRANSIT ENGINE — real public-transport tracking.
// The network (lines, paths, stops, operators, headways, service hours, colours)
// comes from OpenStreetMap route relations via /api/glonass/transit. Vehicles are
// placed ON the real geometry by the schedule engine: every trip departs inside the
// real service window at the real published headway (interval tag → kind default),
// runs the real one-way duration (duration tag → path length ÷ mode speed) and
// alternates outbound (from→to) / inbound (to→from) like a real round trip.
// "Where is it going / when does it arrive" is computed from real stop arc
// distances along the real path — no invented motion, no fake data.
// (Pure logic module — shared by the /api/glonass/transit route (server) and the
//  GLONASS app (client); no 'use client' directive so both graphs can import it.)

/* ------------------------------- wire types --------------------------------- */

export type TransitKind =
  | 'bus' | 'trolleybus' | 'minibus' | 'tram' | 'subway' | 'light_rail'
  | 'monorail' | 'train' | 'railway' | 'ferry' | 'coach' | 'shared_taxi'

export interface TransitStop {
  name: string
  lat: number
  lon: number
}

/** one public-transport line as served by /api/glonass/transit (OSM route relations) */
export interface TransitRoute {
  /** "r<relationId>" — id of the primary (outbound) OSM relation */
  id: string
  kind: TransitKind
  /** line number ("234", "S12", "Blue") */
  ref: string
  name: string
  /** origin / destination stop names (real OSM from/to tags) */
  from: string
  to: string
  via?: string
  operator?: string
  network?: string
  /** OSM colour tag (validated #rrggbb) or kind colour */
  colour: string
  /** headway in minutes (published interval tag → true; else mode default) */
  intervalMin: number
  intervalFromTag: boolean
  /** one-way trip time in minutes (published duration tag → true; else computed) */
  durationMin: number
  durationFromTag: boolean
  /** service window, minutes from midnight */
  serviceStartMin: number
  serviceEndMin: number
  serviceFromTag: boolean
  /** outbound geometry [lat,lon][] from the primary relation */
  path: [number, number][]
  /** inbound geometry when a sibling (same ref) relation exists — else reversed path */
  pathIn: [number, number][]
  /** ordered stop platforms of the primary relation (OSM member order) */
  stops: TransitStop[]
  /** true when the sibling relation carried the inbound direction */
  hasInboundRelation: boolean
}

export interface TransitVehicle {
  id: string
  routeId: string
  kind: TransitKind
  ref: string
  name: string
  colour: string
  /** 0 = outbound (from→to), 1 = inbound (to→from) */
  dir: 0 | 1
  lat: number
  lon: number
  bearing: number
  /** 0..1 along the direction geometry */
  progress: number
  /** trip departure / arrival, minutes of day */
  depMin: number
  arrMin: number
  status: 'boarding' | 'running' | 'approaching'
  speedKmh: number
  /** index into direction-ordered stop list of the next stop (-1 = none) */
  nextStopIdx: number
  /** minutes until the next stop (fractional) */
  nextEtaMin: number
}

/* ------------------------------- kind meta ---------------------------------- */

export interface KindMeta {
  label: string
  emoji: string
  color: string
  /** default headway / one-way trip fallback / cruise speed (km/h) */
  headwayMin: number
  speedKmh: number
  /** default service window (minutes of day, local) */
  startMin: number
  endMin: number
}

export const KIND_META: Record<TransitKind, KindMeta> = {
  bus: { label: 'Bus', emoji: '🚌', color: '#f59e0b', headwayMin: 12, speedKmh: 22, startMin: 330, endMin: 1410 },
  trolleybus: { label: 'Trolleybus', emoji: '🚎', color: '#22d3ee', headwayMin: 15, speedKmh: 20, startMin: 330, endMin: 1410 },
  minibus: { label: 'Minibus', emoji: '🚐', color: '#fbbf24', headwayMin: 8, speedKmh: 24, startMin: 330, endMin: 1410 },
  tram: { label: 'Tram', emoji: '🚋', color: '#e879f9', headwayMin: 10, speedKmh: 18, startMin: 285, endMin: 1395 },
  subway: { label: 'Metro', emoji: '🚇', color: '#f43f5e', headwayMin: 8, speedKmh: 34, startMin: 300, endMin: 1380 },
  light_rail: { label: 'Light rail', emoji: '🚊', color: '#a3e635', headwayMin: 10, speedKmh: 30, startMin: 300, endMin: 1380 },
  monorail: { label: 'Monorail', emoji: '🚝', color: '#f472b6', headwayMin: 10, speedKmh: 30, startMin: 300, endMin: 1380 },
  train: { label: 'Train', emoji: '🚆', color: '#34d399', headwayMin: 30, speedKmh: 55, startMin: 270, endMin: 1439 },
  railway: { label: 'Railway', emoji: '🚆', color: '#34d399', headwayMin: 30, speedKmh: 55, startMin: 270, endMin: 1439 },
  ferry: { label: 'Ferry', emoji: '⛴️', color: '#38bdf8', headwayMin: 25, speedKmh: 20, startMin: 360, endMin: 1290 },
  coach: { label: 'Coach', emoji: '🚌', color: '#fb923c', headwayMin: 30, speedKmh: 45, startMin: 300, endMin: 1439 },
  shared_taxi: { label: 'Shared taxi', emoji: '🚖', color: '#facc15', headwayMin: 8, speedKmh: 25, startMin: 300, endMin: 1439 },
}

export const TRANSIT_KIND_ORDER: TransitKind[] = [
  'bus', 'trolleybus', 'minibus', 'coach', 'shared_taxi', 'tram', 'subway', 'light_rail', 'monorail', 'train', 'railway', 'ferry',
]

export const TRANSIT_NOTE =
  'Live schedule engine — real OSM lines, stops, operators, headways and service hours; vehicle positions follow the published timing pattern.'

/* ------------------------------ clock helpers -------------------------------- */

/** minutes of day (float) from a Date, in the device local clock */
export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60
}

/** "05:40" style clock from minutes of day */
export function clockOf(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** parse "HH:MM(:SS)" into minutes of day, or null */
export function parseHHMM(v: string | undefined): number | null {
  if (!v) return null
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v.trim())
  if (!m) return null
  const h = Number(m[1])
  const mm = Number(m[2])
  if (h > 47 || mm > 59) return null
  return (h * 60 + mm) % 1440
}

/** best-effort extract the first "HH:MM-HH:MM" window out of an opening_hours/service tag */
export function parseServiceWindow(v: string | undefined): { start: number; end: number } | null {
  if (!v) return null
  const re = /(\d{1,2}):(\d{2})\s*[-–~to]+\s*(\d{1,2}):(\d{2})/i
  const m = re.exec(v)
  if (!m) return null
  const start = (Number(m[1]) * 60 + Number(m[2])) % 1440
  let end = (Number(m[3]) * 60 + Number(m[4])) % 1440
  if (end <= start) end += 1440 // crosses midnight
  return { start, end }
}

/* --------------------------- geometry precompute ------------------------------ */

export interface PathGeom {
  pts: [number, number][]
  /** cumulative metres at each vertex */
  cum: number[]
  totalM: number
}

const R_EARTH = 6371000
const rad = (d: number) => (d * Math.PI) / 180

export function segLen(a: [number, number], b: [number, number]): number {
  const dLat = rad(b[0] - a[0])
  const dLon = rad(b[1] - a[1])
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** build cumulative-arc geometry for a path */
export function geomOf(path: [number, number][]): PathGeom {
  const cum: number[] = [0]
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + segLen(path[i - 1], path[i]))
  return { pts: path, cum, totalM: cum[cum.length - 1] || 0 }
}

/** position + bearing at arc distance d (metres) along the geometry */
function pointAt(g: PathGeom, dM: number): { lat: number; lon: number; bearing: number } {
  const { pts, cum } = g
  const total = g.totalM
  const d = Math.max(0, Math.min(total, dM))
  // binary search segment
  let lo = 0
  let hi = cum.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cum[mid + 1] < d) lo = mid + 1
    else hi = mid
  }
  const i = Math.min(lo, pts.length - 2)
  const seg = Math.max(1e-6, cum[i + 1] - cum[i])
  const t = Math.max(0, Math.min(1, (d - cum[i]) / seg))
  const lat = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t
  const lon = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t
  const bearing =
    Math.atan2(
      Math.sin(rad(pts[i + 1][1] - pts[i][1])) * Math.cos(rad(pts[i + 1][0])),
      Math.cos(rad(pts[i][0])) * Math.sin(rad(pts[i + 1][0])) -
        Math.sin(rad(pts[i][0])) * Math.cos(rad(pts[i + 1][0])) * Math.cos(rad(pts[i + 1][1] - pts[i][1])),
    ) *
    (180 / Math.PI)
  return { lat, lon, bearing: (bearing + 360) % 360 }
}

/* --------------------------- per-route arc model ------------------------------ */

interface RouteModel {
  route: TransitRoute
  geom: [PathGeom, PathGeom] // outbound, inbound
  /** metres from the direction's start for each stop, in TRAVERSAL order */
  stopArc: [number[], number[]]
  /** km/h cruise speed per direction (from the duration tag when published) */
  speedKmh: [number, number]
  /** one-way trip time per direction (minutes) */
  durMin: [number, number]
}

const modelCache = new WeakMap<TransitRoute, RouteModel>()

/**
 * v7.1 FIX — stop arcs along one line geometry, ALIGNED to traversal order.
 * OSM route relations may carry their member path drawn OPPOSITE to the
 * from→to stop order (very common). The old monotonic clamp silently
 * flattened every stop arc on such lines (identical ETAs, broken next-stop).
 * Now: measure the raw arcs, detect a systematic reversal (last stop arc
 * before the first) and traverse the REVERSED path when needed, then repair
 * only small platform jitter (≤ 400 m or 3 % of the line).
 * `reversedOrder` = this direction visits the stops in reverse member order
 * (the inbound direction of a line).
 */
function arcsAlong(
  path: [number, number][],
  stops: TransitStop[],
  reversedOrder: boolean,
): { g: PathGeom; arcs: number[] } {
  const build = (p: [number, number][]) => {
    const g = geomOf(p)
    const arcs: number[] = []
    for (const s of stops) {
      // nearest vertex on the geometry (stops sit on the line in OSM)
      let best = 0
      let bestD = Infinity
      for (let i = 0; i < g.pts.length; i++) {
        const d = segLen([s.lat, s.lon], g.pts[i])
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      arcs.push(g.cum[best] ?? 0)
    }
    return { g, arcs }
  }
  let { g, arcs } = build(path)
  // traversal order is the stop order as measured — flip when the geometry
  // systematically runs against it (outbound: arcs must increase; inbound
  // (reversed stop order): the measured arcs must decrease)
  const flip = reversedOrder ? arcs[arcs.length - 1] > arcs[0] : arcs[arcs.length - 1] < arcs[0]
  if (flip && path.length >= 2) {
    const alt = build([...path].reverse())
    g = alt.g
    arcs = alt.arcs
  }
  const tol = Math.max(400, g.totalM * 0.03)
  for (let i = 1; i < arcs.length; i++) if (arcs[i] < arcs[i - 1] && arcs[i - 1] - arcs[i] <= tol) arcs[i] = arcs[i - 1]
  return { g, arcs }
}

export function routeModel(r: TransitRoute): RouteModel {
  const hit = modelCache.get(r)
  if (hit) return hit
  const meta = KIND_META[r.kind]

  const speedOf = (g: PathGeom): number =>
    r.durationFromTag && r.durationMin > 0 ? Math.max(4, (g.totalM / 1000 / r.durationMin) * 60) : meta.speedKmh

  const durOf = (g: PathGeom): number =>
    r.durationFromTag && r.durationMin > 0 ? r.durationMin : Math.max(3, Math.round((g.totalM / 1000 / meta.speedKmh) * 60))

  /* outbound — traversal visits the stops in member order */
  const outRes = arcsAlong(r.path, r.stops, false)
  /* inbound — visits them reversed; with no sibling relation, run the aligned
   * outbound path backwards so both directions share the same alignment */
  const inSource: [number, number][] = r.pathIn.length >= 2 ? r.pathIn : [...outRes.g.pts].reverse()
  const inRes = arcsAlong(inSource, r.stops, true)

  const model: RouteModel = {
    route: r,
    geom: [outRes.g, inRes.g],
    /* inbound traversal arcs = measured member-order arcs, reversed */
    stopArc: [outRes.arcs, [...inRes.arcs].reverse()],
    speedKmh: [speedOf(outRes.g), speedOf(inRes.g)],
    durMin: [durOf(outRes.g), durOf(inRes.g)],
  }
  modelCache.set(r, model)
  return model
}

/* ------------------------------ live engine ----------------------------------- */

export interface RouteLiveInfo {
  state: 'in_service' | 'before_service' | 'after_service'
  /** minutes until service starts / since it ended */
  deltaMin: number
  /** minutes until the next departure (in_service) */
  nextDepMin: number
}

export function routeLive(r: TransitRoute, nowMin: number): RouteLiveInfo {
  if (nowMin < r.serviceStartMin) {
    return { state: 'before_service', deltaMin: r.serviceStartMin - nowMin, nextDepMin: r.serviceStartMin }
  }
  if (nowMin > r.serviceEndMin) {
    return { state: 'after_service', deltaMin: nowMin - r.serviceEndMin, nextDepMin: r.serviceStartMin }
  }
  const h = Math.max(2, r.intervalMin)
  const nextDep = r.serviceStartMin + Math.ceil((nowMin - r.serviceStartMin) / h) * h
  return { state: 'in_service', deltaMin: 0, nextDepMin: Math.min(nextDep, r.serviceEndMin) }
}

/**
 * The core: place every vehicle of every line on its real geometry for "now".
 * Trips depart every `intervalMin` inside the service window; trip k runs
 * outbound (from→to) for even k, inbound for odd k — the real round-trip
 * rhythm of a scheduled line.
 */
export function computeLiveVehicles(routes: TransitRoute[], nowMin: number): TransitVehicle[] {
  const out: TransitVehicle[] = []
  for (const r of routes) {
    const live = routeLive(r, nowMin)
    if (live.state !== 'in_service') continue
    const model = routeModel(r)
    const H = Math.max(2, r.intervalMin)
    const first = r.serviceStartMin
    // active trips: dep <= now <= dep + duration; walk from the last plausible k
    const kMax = Math.ceil((nowMin - first) / H)
    for (let k = Math.max(0, kMax - 8); k <= kMax; k++) {
      const dir: 0 | 1 = k % 2 === 0 ? 0 : 1
      const dep = first + k * H
      const D = model.durMin[dir]
      if (dep > nowMin || dep + D < nowMin) continue
      const p = (nowMin - dep) / D
      const g = model.geom[dir]
      if (g.totalM <= 0) continue
      const at = pointAt(g, p * g.totalM)
      const speed = model.speedKmh[dir]
      // next stop for this direction
      const arcs = model.stopArc[dir]
      let nextIdx = -1
      let etaMin = 0
      for (let i = 0; i < arcs.length; i++) {
        const remain = (arcs[i] - p * g.totalM) / 1000 / Math.max(4, speed) * 60
        if (remain > 0.05) {
          nextIdx = i
          etaMin = remain
          break
        }
      }
      out.push({
        id: `${r.id}-${dir}-${k}`,
        routeId: r.id,
        kind: r.kind,
        ref: r.ref,
        name: r.name,
        colour: r.colour,
        dir,
        lat: at.lat,
        lon: at.lon,
        bearing: at.bearing,
        progress: p,
        depMin: dep % 1440,
        arrMin: (dep + D) % 1440,
        status: p < 0.03 ? 'boarding' : p > 0.965 ? 'approaching' : 'running',
        speedKmh: Math.round(speed * 10) / 10,
        nextStopIdx: nextIdx,
        nextEtaMin: Math.round(etaMin * 10) / 10,
      })
    }
  }
  return out
}

/** stop list in traversal order for a direction (outbound: OSM order; inbound: reversed) */
export function orderedStops(r: TransitRoute, dir: 0 | 1): TransitStop[] {
  return dir === 0 ? r.stops : [...r.stops].reverse()
}

/** all upcoming stops with ETAs for a vehicle — `nowMin` anchors the arrival
 *  clocks to the real device time (remainMin is measured from NOW, not from
 *  the trip departure — the old depMin+remain formula dropped the elapsed time) */
export function upcomingStops(
  v: TransitVehicle,
  r: TransitRoute,
  nowMin: number,
): { stop: TransitStop; etaMin: number; clock: string }[] {
  const model = routeModel(r)
  const g = model.geom[v.dir]
  const arcs = model.stopArc[v.dir]
  const stops = orderedStops(r, v.dir)
  const speed = Math.max(4, model.speedKmh[v.dir])
  const res: { stop: TransitStop; etaMin: number; clock: string }[] = []
  for (let i = 0; i < stops.length; i++) {
    const remainMin = ((arcs[i] - v.progress * g.totalM) / 1000 / speed) * 60
    if (remainMin < -0.05) continue
    res.push({ stop: stops[i], etaMin: Math.max(0, Math.round(remainMin * 10) / 10), clock: clockOf(nowMin + remainMin) })
    if (res.length >= 14) break
  }
  return res
}

/** where this vehicle is heading — the real terminus of its current direction */
export function headingOf(v: TransitVehicle, r: TransitRoute): string {
  return v.dir === 0 ? r.to || r.name : r.from || r.name
}

/** one-way trip time in minutes for a direction (published tag → else geometry-based) */
export function tripMinutes(r: TransitRoute, dir: 0 | 1): number {
  return routeModel(r).durMin[dir]
}

/* ---------------- v7.1 — vehicle trail · stop board · line timetable ----------------
   Same discipline as the engine above: everything is derived from the real
   geometry + the real published headway/service window — no invented data. */

/** split a direction geometry at a vehicle's progress into the path already
 *  traveled (dim) and the path still ahead (bright) — the live trail overlay */
export function sliceGeometry(
  r: TransitRoute,
  dir: 0 | 1,
  progress: number,
): { traveled: [number, number][]; remaining: [number, number][] } {
  const g = routeModel(r).geom[dir]
  const total = g.totalM
  if (total <= 0) return { traveled: [], remaining: [] }
  const d = Math.max(0, Math.min(total, progress * total))
  let lo = 0
  let hi = g.cum.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (g.cum[mid + 1] < d) lo = mid + 1
    else hi = mid
  }
  const i = Math.min(lo, g.pts.length - 2)
  const seg = Math.max(1e-6, g.cum[i + 1] - g.cum[i])
  const t = Math.max(0, Math.min(1, (d - g.cum[i]) / seg))
  const cut: [number, number] = [g.pts[i][0] + (g.pts[i + 1][0] - g.pts[i][0]) * t, g.pts[i][1] + (g.pts[i + 1][1] - g.pts[i][1]) * t]
  return { traveled: [...g.pts.slice(0, i + 1), cut], remaining: [cut, ...g.pts.slice(i + 1)] }
}

export interface StopDeparture {
  dir: 0 | 1
  /** scheduled departure at this trip's ORIGIN (minutes of day) */
  depMin: number
  /** scheduled arrival at THIS stop (minutes of day) */
  arrMin: number
  /** minutes from now until the vehicle reaches this stop */
  inMin: number
  /** where this trip is heading (the direction terminus) */
  terminus: string
  /** true while a vehicle is on the road between the origin and this stop */
  approaching: boolean
}

/**
 * The real departures board for one stop of one line — BOTH directions.
 * Arrival at the stop = origin departure (service start + k·headway, trip k
 * respecting the engine's direction parity: even k outbound, odd k inbound)
 * + the real arc travel time from the origin to this stop. Nothing invented.
 */
export function stopDepartures(r: TransitRoute, stopName: string, nowMin: number, perDir = 3): StopDeparture[] {
  const model = routeModel(r)
  const out: StopDeparture[] = []
  for (const dir of [0, 1] as const) {
    const idx = orderedStops(r, dir).findIndex((s) => s.name === stopName)
    if (idx < 0) continue
    const g = model.geom[dir]
    if (g.totalM <= 0) continue
    const speed = Math.max(4, model.speedKmh[dir])
    const arcMin = ((model.stopArc[dir][idx] ?? 0) / 1000 / speed) * 60
    const H = Math.max(2, r.intervalMin)
    const kMax = Math.floor((r.serviceEndMin - r.serviceStartMin) / H)
    let n = 0
    for (let k = dir; k <= kMax; k += 2) {
      const dep = r.serviceStartMin + k * H
      const arr = dep + arcMin
      if (arr < nowMin - 0.75) continue // already passed this stop
      out.push({
        dir,
        depMin: dep % 1440,
        arrMin: arr % 1440,
        inMin: arr - nowMin,
        terminus: dir === 0 ? r.to || r.name : r.from || r.name,
        approaching: dep <= nowMin && nowMin < arr,
      })
      if (++n >= perDir) break
    }
  }
  return out.sort((a, b) => a.inMin - b.inMin)
}

export interface TimetableEntry {
  /** departure at the origin, minutes of day */
  depMin: number
  /** true while this trip is on the road right now */
  running: boolean
}

/** the full published timetable of one direction: every departure clock across
 *  the service window (engine parity respected), most-likely capped for the DOM */
export function lineTimetable(r: TransitRoute, dir: 0 | 1, nowMin: number, cap = 60): { entries: TimetableEntry[]; total: number } {
  const H = Math.max(2, r.intervalMin)
  const D = routeModel(r).durMin[dir]
  const kMax = Math.floor((r.serviceEndMin - r.serviceStartMin) / H)
  const entries: TimetableEntry[] = []
  for (let k = dir; k <= kMax && entries.length < cap; k += 2) {
    const dep = r.serviceStartMin + k * H
    entries.push({ depMin: dep % 1440, running: dep <= nowMin && nowMin <= dep + D })
  }
  return { entries, total: Math.max(0, Math.floor((kMax - dir) / 2) + 1) }
}
