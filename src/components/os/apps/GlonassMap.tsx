// REDSEC v6.0/v7.0/v7.1 — GLONASS X map engine (Leaflet): basemaps, OSM node markers, public GPS
// trace polylines, route line, A/B pins, measure overlay, drop pin, context clicks,
// v7.0 LIVE TRANSIT: real line polylines + live vehicle chips (schedule engine) + follow cam.
// v7.1: clickable STOP markers (departures board) + the live trail — the path a
// tracked vehicle already covered (dim) vs the path still ahead (bright).
// Loaded only client-side (registry imports GlonassApp with ssr:false → leaflet is safe here).
'use client'

import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { BASEMAPS, catById } from '@/lib/os/glonass'
import { KIND_META } from '@/lib/os/glonassTransit'
import type { TransitRoute, TransitVehicle } from '@/lib/os/glonassTransit'
import type { GNode, GRoute, GTrace, View } from '@/lib/os/glonass'

/** a transit stop as shown on the map — `active` = stop of the selected line;
 *  `lines` = the refs of every scanned line serving it (interchange info) */
export interface TransitStopView {
  name: string
  lat: number
  lon: number
  active: boolean
  lines: string[]
}

/** the trail overlay for the tracked vehicle — real geometry split at its progress */
export interface SelTrail {
  traveled: [number, number][]
  remaining: [number, number][]
  colour: string
}

export interface GlonassMapApi {
  zoomIn: () => void
  zoomOut: () => void
  fitTraces: () => void
  /** fit one public GPS trace by id (Task 70) */
  fitTrace: (id: string) => void
  /** v7.0 — fit one transit line's real geometry by route id */
  fitTransitRoute: (routeId: string) => void
}

export interface MapClickInfo {
  lat: number
  lon: number
  x: number
  y: number
}

interface Props {
  initial: View
  fly: { lat: number; lon: number; zoom?: number; k: number } | null
  basemapId: string
  /** Task 70 — resolved tile URL (keys already injected); overrides the basemapId lookup */
  tileUrl?: string
  tileAttribution?: string
  tileMaxZoom?: number
  tileSubdomains?: string
  /** Task 70 — fired (debounced) with the accumulated tile-error count of the active layer */
  onTileStatus?: (errors: number) => void
  nodes: GNode[]
  traces: GTrace[]
  route: GRoute | null
  measurePoints: [number, number][]
  dropPin: { lat: number; lon: number } | null
  routeEnds: { from?: [number, number]; to?: [number, number] }
  pickMode: string | null
  /* ---- v7.0 live transit ---- */
  transitRoutes: TransitRoute[]
  vehicles: TransitVehicle[]
  selVehicleId: string | null
  selRouteId: string | null
  /** when tracking a vehicle, its latest position — the camera pans along */
  followPos: { lat: number; lon: number } | null
  /* ---- v7.1 stops + trail ---- */
  /** deduped stop markers of the scanned network (selected line's stops first) */
  transitStops: TransitStopView[]
  /** trail overlay of the tracked vehicle (traveled dim vs remaining bright) */
  selTrail: SelTrail | null
  onVehicle: (v: TransitVehicle | null) => void
  onTransitRoute: (r: TransitRoute) => void
  onTransitStop: (s: TransitStopView) => void
  onMapClick: (info: MapClickInfo) => void
  onContext: (info: MapClickInfo) => void
  onNode: (n: GNode | null) => void
  onTrace: (t: GTrace) => void
  onView: (v: View) => void
  /** called once the map is ready (and with null on unmount) */
  onApi: (api: GlonassMapApi | null) => void
}

/* ----------------------------- marker HTML builders ---------------------------- */

function nodeIcon(cat: string, selected: boolean): L.DivIcon {
  const c = catById(cat)
  const color = c?.color || '#38bdf8'
  const emoji = c?.emoji || '📍'
  const size = selected ? 32 : 24
  return L.divIcon({
    className: '',
    html:
      `<div style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;` +
      `border-radius:9999px;background:#10141f;border:2px solid ${color};box-shadow:0 0 ${selected ? 14 : 6}px ${color}66, 0 2px 6px rgba(0,0,0,.5);` +
      `font-size:${selected ? 16 : 12}px;line-height:1;transform:translateZ(0);${selected ? 'outline:2px solid #ffffffaa;outline-offset:2px;' : ''}">` +
      emoji +
      `</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

function pinIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html:
      `<div style="width:26px;height:26px;background:linear-gradient(135deg,#38bdf8,#0ea5e9);transform:rotate(-45deg);` +
      `border-radius:50% 50% 50% 0;box-shadow:0 3px 10px rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;">` +
      `<div style="width:8px;height:8px;background:#fff;border-radius:9999px;transform:rotate(45deg);"></div></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 26],
  })
}

function endIcon(label: string, color: string): L.DivIcon {
  return L.divIcon({
    className: '',
    html:
      `<div style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;` +
      `background:${color};color:#0b0f19;font:700 12px/1 ui-sans-serif,system-ui;border:2px solid #ffffffcc;box-shadow:0 2px 8px rgba(0,0,0,.5);">${label}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })
}

const dotIcon = (color: string) =>
  L.divIcon({
    className: '',
    html:
      `<div style="width:10px;height:10px;border-radius:9999px;background:${color};border:2px solid #fff;` +
      `box-shadow:0 1px 4px rgba(0,0,0,.5);"></div>`,
    iconSize: [10, 10],
    iconAnchor: [5, 5],
  })

/* v7.1 — stop marker: bus-stop sign dot; selected-line stops glow emerald,
   interchanges (2+ lines) get an amber ring */
function stopIcon(s: TransitStopView): L.DivIcon {
  const inter = s.lines.length >= 2
  const active = s.active
  const size = active ? 20 : inter ? 16 : 13
  const ring = active ? '#34d399' : inter ? '#fbbf24' : '#94a3b8'
  const fill = active ? '#064e3b' : '#111827'
  return L.divIcon({
    className: 'glx-stop',
    html:
      `<div style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;` +
      `border-radius:${active ? '7px' : '9999px'};background:${fill};border:2px solid ${ring};` +
      `box-shadow:0 0 ${active ? 12 : 5}px ${ring}77,0 1px 4px rgba(0,0,0,.55);">` +
      `<div style="width:${active ? 8 : 5}px;height:${active ? 8 : 5}px;border-radius:9999px;background:${ring};"></div></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

/* live vehicle chip — colored pill with the mode emoji + line number */
function vehicleIcon(v: TransitVehicle, selected: boolean): L.DivIcon {
  const meta = KIND_META[v.kind]
  const c = v.colour || meta.color
  const h = selected ? 30 : 24
  const fs = selected ? 13 : 11
  return L.divIcon({
    className: 'glx-vehicle',
    html:
      `<div style="display:flex;align-items:center;gap:3px;height:${h}px;padding:0 7px;border-radius:9999px;` +
      `background:#0b0f19;border:2px solid ${c};box-shadow:0 0 ${selected ? 16 : 7}px ${c}88,0 2px 6px rgba(0,0,0,.6);` +
      `${selected ? 'outline:2px solid #ffffffcc;outline-offset:2px;' : ''}position:relative;">
       <span style="font-size:${fs - 2}px;line-height:1;transform:translateZ(0);">${meta.emoji}</span>` +
      `<span style="color:${c};font:${fs}px/1 ui-sans-serif,system-ui;font-weight:800;white-space:nowrap;max-width:64px;overflow:hidden;text-overflow:ellipsis;">` +
      `${(v.ref || '').slice(0, 8)}</span>` +
      `<span style="position:absolute;right:3px;bottom:2px;width:5px;height:5px;border-radius:9999px;background:#34d399;box-shadow:0 0 5px #34d399;"></span>` +
      `</div>`,
    iconSize: [h + 40, h],
    iconAnchor: [h / 2, h / 2],
  })
}

/* --------------------------------- component ---------------------------------- */

export default function GlonassMap(props: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileRef = useRef<L.TileLayer | null>(null)
  const nodeLayer = useRef<L.LayerGroup | null>(null)
  const traceLayer = useRef<L.LayerGroup | null>(null)
  const tracePolys = useRef<Map<string, L.Polyline>>(new Map())
  const routeLayer = useRef<L.LayerGroup | null>(null)
  const measureLayer = useRef<L.LayerGroup | null>(null)
  const endLayer = useRef<L.LayerGroup | null>(null)
  const transitPathLayer = useRef<L.LayerGroup | null>(null)
  const trailLayer = useRef<L.LayerGroup | null>(null)
  const stopLayer = useRef<L.LayerGroup | null>(null)
  const vehicleLayer = useRef<L.LayerGroup | null>(null)
  const transitPolys = useRef<Map<string, L.Polyline>>(new Map())
  const vehicleMarkers = useRef<Map<string, L.Marker>>(new Map())
  const pinMarker = useRef<L.Marker | null>(null)
  const cbRef = useRef(props)
  useEffect(() => {
    cbRef.current = props
  })

  /* mount / unmount */
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const map = L.map(host, {
      center: [props.initial.lat, props.initial.lon],
      zoom: props.initial.zoom,
      minZoom: 3,
      maxZoom: 19,
      zoomControl: false,
      attributionControl: false,
      worldCopyJump: true,
      preferCanvas: true,
    })
    mapRef.current = map

    nodeLayer.current = L.layerGroup().addTo(map)
    traceLayer.current = L.layerGroup().addTo(map)
    routeLayer.current = L.layerGroup().addTo(map)
    measureLayer.current = L.layerGroup().addTo(map)
    endLayer.current = L.layerGroup().addTo(map)
    transitPathLayer.current = L.layerGroup().addTo(map)
    trailLayer.current = L.layerGroup().addTo(map)
    stopLayer.current = L.layerGroup().addTo(map)
    vehicleLayer.current = L.layerGroup().addTo(map)

    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map)

    map.on('moveend zoomend', () => {
      const c = map.getCenter()
      cbRef.current.onView({ lat: c.lat, lon: c.lng, zoom: map.getZoom() })
    })
    map.on('click', (e: L.LeafletMouseEvent) => {
      cbRef.current.onMapClick({ lat: e.latlng.lat, lon: e.latlng.lng, x: e.containerPoint.x, y: e.containerPoint.y })
    })
    map.on('contextmenu', (e: L.LeafletMouseEvent) => {
      cbRef.current.onContext({ lat: e.latlng.lat, lon: e.latlng.lng, x: e.containerPoint.x, y: e.containerPoint.y })
    })

    cbRef.current.onApi({
      zoomIn: () => mapRef.current?.zoomIn(),
      zoomOut: () => mapRef.current?.zoomOut(),
      fitTraces: () => {
        const g = traceLayer.current
        if (!g) return
        const b = L.latLngBounds([])
        g.eachLayer((l) => {
          const pl = l as L.Polyline
          if (pl.getBounds) b.extend(pl.getBounds())
        })
        if (b.isValid()) mapRef.current?.fitBounds(b, { padding: [40, 40], maxZoom: 15 })
      },
      fitTrace: (id) => {
        const pl = tracePolys.current.get(id)
        if (pl && mapRef.current) {
          const b = pl.getBounds()
          if (b.isValid()) mapRef.current.fitBounds(b, { padding: [48, 48], maxZoom: 16 })
        }
      },
      fitTransitRoute: (routeId) => {
        const pl = transitPolys.current.get(routeId)
        if (pl && mapRef.current) {
          const b = pl.getBounds()
          if (b.isValid()) mapRef.current.fitBounds(b, { padding: [44, 44], maxZoom: 16 })
        }
      },
    })

    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(host)

    return () => {
      ro.disconnect()
      cbRef.current.onApi(null)
      map.remove()
      mapRef.current = null
    }
  }, [])

  /* basemap swap — uses the app-resolved tileUrl (keys injected) when present;
     counts tile errors so the app can flag missing/blocked keys (Task 70) */
  const tileUrl = props.tileUrl
  const tileAttribution = props.tileAttribution
  const tileMaxZoom = props.tileMaxZoom
  const tileSubdomains = props.tileSubdomains
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const def = BASEMAPS.find((b) => b.id === props.basemapId) || BASEMAPS[0]
    if (tileRef.current) {
      map.removeLayer(tileRef.current)
      tileRef.current = null
    }
    const url = tileUrl || def.url
    const tl = L.tileLayer(url, {
      maxZoom: tileMaxZoom ?? def.maxZoom,
      subdomains: tileSubdomains || def.subdomains || 'abc',
      crossOrigin: true,
    })
    let errors = 0
    let t: ReturnType<typeof setTimeout> | null = null
    tl.on('tileerror', () => {
      errors += 1
      if (t) clearTimeout(t)
      t = setTimeout(() => cbRef.current.onTileStatus?.(errors), 600)
    })
    tl.addTo(map)
    tileRef.current = tl
    map.setMaxZoom(tileMaxZoom ?? def.maxZoom)
    cbRef.current.onTileStatus?.(0)
  }, [props.basemapId, tileUrl, tileMaxZoom, tileSubdomains, tileAttribution])

  /* node markers */
  useEffect(() => {
    const g = nodeLayer.current
    if (!g) return
    g.clearLayers()
    for (const n of props.nodes) {
      const m = L.marker([n.lat, n.lon], { icon: nodeIcon(n.cat, false), riseOnHover: true })
      m.on('click', (e) => {
        L.DomEvent.stopPropagation(e as unknown as Event)
        cbRef.current.onNode(n)
      })
      m.addTo(g)
    }
  }, [props.nodes])

  /* trace polylines */
  useEffect(() => {
    const g = traceLayer.current
    if (!g) return
    g.clearLayers()
    tracePolys.current.clear()
    for (const t of props.traces) {
      const pl = L.polyline(t.points, { color: t.color, weight: 2.5, opacity: 0.85 })
      pl.on('click', (e) => {
        L.DomEvent.stopPropagation(e as unknown as Event)
        cbRef.current.onTrace(t)
      })
      pl.addTo(g)
      tracePolys.current.set(t.id, pl)
    }
  }, [props.traces])

  /* route line (casing + core) + fit */
  useEffect(() => {
    const g = routeLayer.current
    const map = mapRef.current
    if (!g || !map) return
    g.clearLayers()
    const r = props.route
    if (r && r.coords.length >= 2) {
      L.polyline(r.coords, { color: '#0c4a6e', weight: 8, opacity: 0.5 }).addTo(g)
      L.polyline(r.coords, { color: '#38bdf8', weight: 4, opacity: 0.95 }).addTo(g)
      map.fitBounds(L.latLngBounds(r.coords), { padding: [46, 46], maxZoom: 16 })
    }
  }, [props.route])

  /* measure vertices + dashed line */
  useEffect(() => {
    const g = measureLayer.current
    if (!g) return
    g.clearLayers()
    const pts = props.measurePoints
    if (pts.length >= 2) L.polyline(pts, { color: '#fbbf24', weight: 3, dashArray: '6 6', opacity: 0.95 }).addTo(g)
    for (const p of pts) L.marker(p, { icon: dotIcon('#fbbf24'), interactive: false }).addTo(g)
  }, [props.measurePoints])

  /* A/B route ends */
  useEffect(() => {
    const g = endLayer.current
    if (!g) return
    g.clearLayers()
    const { from, to } = props.routeEnds
    if (from) L.marker(from, { icon: endIcon('A', '#34d399') }).addTo(g)
    if (to) L.marker(to, { icon: endIcon('B', '#fb7185') }).addTo(g)
  }, [props.routeEnds])

  /* search / locate drop pin */
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (pinMarker.current) {
      map.removeLayer(pinMarker.current)
      pinMarker.current = null
    }
    const p = props.dropPin
    if (p) pinMarker.current = L.marker([p.lat, p.lon], { icon: pinIcon(), zIndexOffset: 900 }).addTo(map)
  }, [props.dropPin])

  /* ---- v7.0 live transit: line polylines (real OSM geometry) ---- */
  useEffect(() => {
    const g = transitPathLayer.current
    if (!g) return
    g.clearLayers()
    transitPolys.current.clear()
    for (const r of props.transitRoutes) {
      const sel = props.selRouteId === r.id
      const col = r.colour
      const line = L.polyline(r.path, {
        color: '#0b0f19',
        weight: sel ? 6 : 4,
        opacity: 0.5,
        interactive: false,
      })
      const core = L.polyline(r.path, {
        color: col,
        weight: sel ? 4 : 2.5,
        opacity: sel ? 0.95 : 0.62,
      })
      core.on('click', (e) => {
        L.DomEvent.stopPropagation(e as unknown as Event)
        cbRef.current.onTransitRoute(r)
      })
      line.addTo(g)
      core.addTo(g)
      transitPolys.current.set(r.id, core)
      if (r.pathIn.length >= 2) {
        const inn = L.polyline(r.pathIn, { color: col, weight: 1.6, opacity: 0.38, dashArray: '4 5', interactive: false })
        inn.addTo(g)
      }
    }
  }, [props.transitRoutes, props.selRouteId])

  /* ---- v7.1 tracked-vehicle trail: traveled dim + remaining bright, redrawn per tick ---- */
  const selTrail = props.selTrail
  useEffect(() => {
    const g = trailLayer.current
    if (!g) return
    g.clearLayers()
    if (!selTrail) return
    if (selTrail.traveled.length >= 2) {
      L.polyline(selTrail.traveled, { color: '#0b0f19', weight: 7, opacity: 0.45, interactive: false }).addTo(g)
      L.polyline(selTrail.traveled, { color: selTrail.colour, weight: 2.5, opacity: 0.32, dashArray: '2 8', interactive: false }).addTo(g)
    }
    if (selTrail.remaining.length >= 2) {
      L.polyline(selTrail.remaining, { color: '#0b0f19', weight: 9, opacity: 0.8, interactive: false }).addTo(g)
      L.polyline(selTrail.remaining, { color: selTrail.colour, weight: 4.5, opacity: 0.98, interactive: false }).addTo(g)
    }
  }, [selTrail])

  /* ---- v7.1 stop markers: clickable → the departures board; tooltips on hover ---- */
  const transitStops = props.transitStops
  useEffect(() => {
    const g = stopLayer.current
    if (!g) return
    g.clearLayers()
    for (const s of transitStops) {
      const m = L.marker([s.lat, s.lon], { icon: stopIcon(s), zIndexOffset: 350, riseOnHover: true })
      m.bindTooltip(s.name, { direction: 'top', offset: [0, -7], opacity: 0.92, className: 'glx-stop-tip' })
      m.on('click', (e) => {
        L.DomEvent.stopPropagation(e as unknown as Event)
        cbRef.current.onTransitStop(s)
      })
      m.addTo(g)
    }
  }, [transitStops])

  /* ---- v7.0 live vehicles: reconcile chips every tick (smooth via CSS transform transition) ---- */
  useEffect(() => {
    const g = vehicleLayer.current
    if (!g) return
    const seen = new Set<string>()
    const cap = 170
    const list = props.vehicles.slice(0, cap)
    for (const v of list) {
      seen.add(v.id)
      let m = vehicleMarkers.current.get(v.id)
      const selected = props.selVehicleId === v.id
      if (!m) {
        m = L.marker([v.lat, v.lon], { icon: vehicleIcon(v, selected), zIndexOffset: 700, riseOnHover: true })
        m.on('click', (e) => {
          L.DomEvent.stopPropagation(e as unknown as Event)
          cbRef.current.onVehicle(v)
        })
        m.addTo(g)
        vehicleMarkers.current.set(v.id, m)
      } else {
        m.setLatLng([v.lat, v.lon])
        const cur = m.getIcon() as L.DivIcon
        if (!cur?.options?.html || (cur.options.html.includes('outline') !== selected)) {
          m.setIcon(vehicleIcon(v, selected))
        }
      }
    }
    for (const [id, m] of vehicleMarkers.current) {
      if (!seen.has(id)) {
        g.removeLayer(m)
        vehicleMarkers.current.delete(id)
      }
    }
  }, [props.vehicles, props.selVehicleId])

  /* follow camera — pans along with the tracked vehicle every tick */
  const followPos = props.followPos
  useEffect(() => {
    const map = mapRef.current
    if (!map || !followPos) return
    map.panTo([followPos.lat, followPos.lon], { animate: true, duration: 1.1, easeLinearity: 0.4 })
  }, [followPos?.lat, followPos?.lon])

  /* clear vehicle chips + stop markers when the transit layer is emptied */
  useEffect(() => {
    if (props.transitRoutes.length === 0) {
      if (vehicleMarkers.current.size) {
        vehicleLayer.current?.clearLayers()
        vehicleMarkers.current.clear()
      }
      stopLayer.current?.clearLayers()
    }
  }, [props.transitRoutes.length])

  /* external fly requests */
  useEffect(() => {
    const map = mapRef.current
    const f = props.fly
    if (!map || !f) return
    map.flyTo([f.lat, f.lon], f.zoom ?? map.getZoom(), { duration: 0.9 })
  }, [props.fly?.k])

  /* cursor for pick modes */
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.style.cursor = props.pickMode ? 'crosshair' : ''
  }, [props.pickMode])

  return (
    <>
      <style>{`
        .leaflet-container { background:#0b0f19; font-family: inherit; }
        .leaflet-control-scale-line { background: rgba(10,14,25,.78) !important; color:#cbd5e1 !important; border-color:#475569 !important; }
        /* live vehicle chips glide between schedule-engine ticks */
        .glx-vehicle { transition: transform 2.4s linear; }
        /* stop tooltips — dark, compact */
        .glx-stop-tip {
          background: rgba(11,15,25,.92) !important;
          border: 1px solid #34d39955 !important;
          color: #d1fae5 !important;
          font-size: 10px !important;
          padding: 2px 7px !important;
          border-radius: 6px !important;
          box-shadow: 0 3px 10px rgba(0,0,0,.5) !important;
        }
        .glx-stop-tip::before { border-top-color: #34d39955 !important; }
      `}</style>
      <div ref={hostRef} className="h-full w-full" aria-label="GLONASS X interactive map" />
    </>
  )
}
