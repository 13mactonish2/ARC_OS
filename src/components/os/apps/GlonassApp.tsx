// REDSEC v6.0 — GLONASS X: Leaflet map engine · 26 map layers (8 FREE + 18 PREMIUM via
// provider API keys) · API-key vault (saved forever, live tile-probe verification) ·
// OSM node scanner · public GPS traces · A→B routing · measure · drop pin · data panel.
// (Task 48 original embed retired in favour of the real tile renderer; Task 70 keys.)
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronRight,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Footprints,
  Home,
  KeyRound,
  Layers,
  Loader2,
  Locate,
  Lock,
  MapPin,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Ruler,
  Satellite,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { AppShell, TBtn, Toolbar, WifiGate, useVoiceTyping } from './_shared'
import GlonassMap, { type GlonassMapApi, type MapClickInfo } from './GlonassMap'
import {
  BASEMAPS,
  GLONASS_KEYS,
  NODE_CATEGORIES,
  PREMIUM_BASEMAPS,
  applyKey,
  fmtDist,
  fmtDur,
  haversine,
  keyDefById,
  layerById,
  loadGlonassKeys,
  saveGlonassKeys,
  verifyGlonassKey,
  viewBbox,
  type BaseMapDef,
  type GNode,
  type GRoute,
  type GTrace,
  type GlonassKeyStore,
  type KeyStatus,
  type View,
} from '@/lib/os/glonass'

/* Home — Kolkata, the default redsec vantage point */
const HOME_LABEL = 'Kolkata, West Bengal, India'
const HOME: View = { lat: 22.5726, lon: 88.3639, zoom: 14 }

const GROUP_LABEL: Record<BaseMapDef['group'], string> = {
  streets: 'streets',
  terrain: 'terrain',
  imagery: 'imagery',
  theme: 'dark & theme',
}

type PanelId = 'layers' | 'keys' | 'nodes' | 'traces' | 'route' | 'data' | null
type PickMode = 'from' | 'to' | 'measure' | null
type RouteProfile = 'bus' | 'car' | 'train' | 'bike' | 'foot'

const ROUTE_MODES: { id: RouteProfile; emoji: string }[] = [
  { id: 'bus', emoji: '🚌' },
  { id: 'car', emoji: '🚗' },
  { id: 'train', emoji: '🚆' },
  { id: 'bike', emoji: '🚲' },
  { id: 'foot', emoji: '🚶' },
]

/** bbox string "minLon,minLat,maxLon,maxLat" for the glonass APIs, from the live view */
function bboxOf(v: View): string {
  const { lonSpan, latSpan } = viewBbox(v)
  const minLat = Math.max(-85, v.lat - latSpan / 2)
  const maxLat = Math.min(85, v.lat + latSpan / 2)
  const f = (n: number) => n.toFixed(5)
  return `${f(v.lon - lonSpan / 2)},${f(minLat)},${f(v.lon + lonSpan / 2)},${f(maxLat)}`
}

function largerMapUrl(v: View): string {
  return `https://www.openstreetmap.org/#map=${v.zoom}/${v.lat.toFixed(5)}/${v.lon.toFixed(5)}`
}

const KEY_CHIP: Record<KeyStatus | 'missing', { cls: string; label: string }> = {
  ok: { cls: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30', label: 'verified' },
  set: { cls: 'bg-amber-400/15 text-amber-300 border-amber-400/30', label: 'set · unverified' },
  bad: { cls: 'bg-rose-400/15 text-rose-300 border-rose-400/30', label: 'rejected' },
  missing: { cls: 'bg-white/5 text-slate-400 border-white/10', label: 'no key' },
}

export default function GlonassApp({ args }: { winId: string; args?: Record<string, unknown> }) {
  /* ------------------------------- core state -------------------------------- */
  const [q, setQ] = useState('')
  const [view, setView] = useState<View>(HOME)
  const [place, setPlace] = useState<string>(HOME_LABEL)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [basemapId, setBasemapId] = useState('standard')
  const [keys, setKeys] = useState<GlonassKeyStore>(() => loadGlonassKeys())
  const [panel, setPanel] = useState<PanelId>(null)
  const [keyFocus, setKeyFocus] = useState<string | null>(null)
  const [tileErr, setTileErr] = useState(0)
  const [fly, setFly] = useState<{ lat: number; lon: number; zoom?: number; k: number } | null>(null)
  const [ctx, setCtx] = useState<MapClickInfo | null>(null)
  const [mapApi, setMapApi] = useState<GlonassMapApi | null>(null)
  const mapWrapRef = useRef<HTMLDivElement | null>(null)
  const flyK = useRef(0)
  const basemapIdRef = useRef(basemapId)
  basemapIdRef.current = basemapId
  const viewRef = useRef(view)
  viewRef.current = view

  /* tools */
  const [pickMode, setPickMode] = useState<PickMode>(null)
  const [routeEnds, setRouteEnds] = useState<{ from?: [number, number]; to?: [number, number] }>({})
  const routeEndsRef = useRef(routeEnds)
  routeEndsRef.current = routeEnds
  const [routeProfile, setRouteProfile] = useState<RouteProfile>('car')
  const [route, setRoute] = useState<GRoute | null>(null)
  const [routeBusy, setRouteBusy] = useState(false)
  const [routeErr, setRouteErr] = useState('')
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([])
  const [dropPin, setDropPin] = useState<{ lat: number; lon: number } | null>(null)

  /* nodes + traces */
  const [nodeCats, setNodeCats] = useState<string[]>(['cafe'])
  const nodeCatsRef = useRef(nodeCats)
  nodeCatsRef.current = nodeCats
  const [nodes, setNodes] = useState<GNode[]>([])
  const [nodeBusy, setNodeBusy] = useState(false)
  const [nodeSrc, setNodeSrc] = useState('')
  const [nodeScanned, setNodeScanned] = useState<Record<string, number>>({})
  const [traces, setTraces] = useState<GTrace[]>([])
  const [traceBusy, setTraceBusy] = useState(false)
  const [traceInfo, setTraceInfo] = useState('')

  /* keys panel drafts */
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [reveal, setReveal] = useState<Record<string, boolean>>({})
  const [keyBusy, setKeyBusy] = useState<string | null>(null)

  useVoiceTyping((text) => setQ((prev) => (prev ? `${prev} ${text}` : text)))

  /* ------------------------------ active layer ------------------------------- */
  const layer = layerById(basemapId) || BASEMAPS[0]
  const keyEntry = layer.needsKey ? keys[layer.needsKey] : undefined
  const hasKey = !!keyEntry?.key.trim()
  const tileUrl = useMemo(() => applyKey(layer.url, keyEntry?.key), [layer, keyEntry?.key])

  const activeKeys = GLONASS_KEYS.filter((k) => keys[k.id]?.key.trim()).length

  const flyTo = useCallback((lat: number, lon: number, zoom?: number) => {
    flyK.current += 1
    setFly({ lat, lon, zoom, k: flyK.current })
  }, [])

  const onView = useCallback((v: View) => setView(v), [])
  const onTileStatus = useCallback((errors: number) => setTileErr(errors), [])

  /* ------------------------------- layer select ------------------------------ */
  const selectLayer = (def: BaseMapDef) => {
    if (def.needsKey) {
      const entry = keys[def.needsKey]
      if (!entry?.key.trim()) {
        setKeyFocus(def.needsKey)
        setPanel('keys')
        setStatus(`${def.label} is locked — add a ${keyDefById(def.needsKey)?.label} API key first`)
        return
      }
      if (entry.status === 'bad') {
        setKeyFocus(def.needsKey)
        setPanel('keys')
        setStatus(`Your ${keyDefById(def.needsKey)?.label} key was rejected — check or replace it`)
        return
      }
    }
    setTileErr(0)
    setBasemapId(def.id)
    setStatus(`${def.label} active`)
  }

  /* --------------------------------- keys ----------------------------------- */
  const writeKey = useCallback((id: string, key: string, st: KeyStatus) => {
    setKeys((prev) => {
      const next: GlonassKeyStore = { ...prev, [id]: { key, status: st, at: Date.now() } }
      saveGlonassKeys(next)
      return next
    })
  }, [])

  const saveKey = useCallback(
    async (id: string) => {
      /* fall back to the stored key so Save always acts on what's visible in the input */
      const val = (drafts[id] ?? keys[id]?.key ?? '').trim()
      if (!val) return
      setKeyBusy(id)
      writeKey(id, val, 'set')
      const r = await verifyGlonassKey(id, val)
      writeKey(id, val, r)
      setKeyBusy(null)
      if (r === 'bad') {
        /* rejected key on the active premium layer → fall back so tiles never break */
        if (layerById(basemapIdRef.current)?.needsKey === id) {
          setBasemapId('standard')
          setTileErr(0)
        }
        setStatus(`${keyDefById(id)?.label} key rejected (403) or unreachable — saved, but fix it to unlock the layer`)
      } else {
        setStatus(`${keyDefById(id)?.label} key verified — premium layers unlocked`)
      }
    },
    [drafts, keys, writeKey],
  )

  const clearKey = useCallback(
    (id: string) => {
      setKeys((prev) => {
        const next = { ...prev }
        delete next[id]
        saveGlonassKeys(next)
        return next
      })
      setDrafts((d) => ({ ...d, [id]: '' }))
      /* if the active layer belonged to this provider, fall back to Standard */
      if (layer.needsKey === id) {
        setBasemapId('standard')
        setTileErr(0)
      }
      setStatus(`${keyDefById(id)?.label} key removed — premium layers locked`)
    },
    [layer.needsKey],
  )

  /* ------------------------------- search ----------------------------------- */
  const doSearch = useCallback(
    async (raw?: string) => {
      const query = (raw ?? q).trim()
      if (!query) return
      setBusy(true)
      setStatus('')
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`)
        const data = (await res.json()) as { results?: { label: string; lat: number; lon: number }[] }
        const hit = data.results?.[0]
        if (!hit) {
          setStatus(`No place found for “${query}”`)
        } else {
          setPlace(hit.label)
          flyTo(hit.lat, hit.lon, Math.max(viewRef.current.zoom, 14))
          setDropPin({ lat: hit.lat, lon: hit.lon })
          setStatus(hit.label)
        }
      } catch {
        setStatus('Geocoder unavailable — check connection')
      } finally {
        setBusy(false)
      }
    },
    [q, flyTo],
  )

  /* deep-link search: openApp('map', { query: '…' }) */
  const initialQuery = typeof args?.query === 'string' ? args.query.trim() : ''
  useEffect(() => {
    if (initialQuery) void doSearch(initialQuery)
  }, [])

  /* ------------------------------ nodes scan --------------------------------- */
  const scanNodes = useCallback(async (at?: View) => {
    const v = at || viewRef.current
    const cats = nodeCatsRef.current
    if (!cats.length) {
      setStatus('Pick at least one node category first')
      return
    }
    setNodeBusy(true)
    setStatus('Scanning OSM nodes…')
    const bbox = bboxOf(v)
    const out: GNode[] = []
    const counts: Record<string, number> = {}
    let src = ''
    try {
      for (let i = 0; i < cats.length; i += 4) {
        const part = cats.slice(i, i + 4)
        const rs = await Promise.all(
          part.map(async (c) => {
            try {
              const res = await fetch(`/api/glonass/nodes?bbox=${encodeURIComponent(bbox)}&cat=${encodeURIComponent(c)}`)
              const data = (await res.json()) as { nodes?: GNode[]; source?: string }
              return { c, list: data.nodes || [], source: data.source || '' }
            } catch {
              return { c, list: [] as GNode[], source: '' }
            }
          }),
        )
        for (const r of rs) {
          out.push(...r.list)
          counts[r.c] = r.list.length
          if (!src && r.source) src = r.source
        }
      }
      setNodes(out)
      setNodeSrc(src)
      setNodeScanned(counts)
      setStatus(out.length ? `${out.length} OSM nodes scanned · ${src}` : 'No nodes found in this area')
    } finally {
      setNodeBusy(false)
    }
  }, [])

  const clearNodes = () => {
    setNodes([])
    setNodeScanned({})
    setNodeSrc('')
    setStatus('Node scan cleared')
  }

  /* ------------------------------ GPS traces --------------------------------- */
  const loadTraces = useCallback(async (at?: View) => {
    const v = at || viewRef.current
    setTraceBusy(true)
    try {
      const res = await fetch(`/api/glonass/traces?bbox=${encodeURIComponent(bboxOf(v))}`)
      const data = (await res.json()) as { traces?: GTrace[]; totalPoints?: number }
      const list = data.traces || []
      setTraces(list)
      setTraceInfo(`${list.length} traces · ${data.totalPoints ?? 0} points`)
      setStatus(list.length ? `${list.length} public GPS traces loaded` : 'No public GPS traces in this area')
    } catch {
      setTraces([])
      setTraceInfo('Traces unavailable')
      setStatus('Public GPS traces unavailable — check connection')
    } finally {
      setTraceBusy(false)
    }
  }, [])

  /* -------------------------------- routing ---------------------------------- */
  const fetchRoute = useCallback(async (from: [number, number], to: [number, number], profile: string) => {
    setRouteBusy(true)
    setRouteErr('')
    try {
      /* the router wants lon,lat pairs */
      const res = await fetch(`/api/glonass/route?from=${from[1]},${from[0]}&to=${to[1]},${to[0]}&profile=${profile}`)
      const data = (await res.json()) as { route?: GRoute; error?: string }
      if (data.route && data.route.coords.length >= 2) {
        setRoute(data.route)
        setStatus(`Route · ${fmtDist(data.route.distance)} · ${fmtDur(data.route.duration)}`)
      } else {
        setRoute(null)
        setRouteErr(data.error || 'No route found between those points')
      }
    } catch {
      setRoute(null)
      setRouteErr('Router unreachable — check connection')
    } finally {
      setRouteBusy(false)
    }
  }, [])

  const setEnd = (which: 'from' | 'to', pt: [number, number]) => {
    const next = { ...routeEndsRef.current, [which]: pt } as { from?: [number, number]; to?: [number, number] }
    setRouteEnds(next)
    routeEndsRef.current = next
    setPickMode(null)
    if (next.from && next.to) void fetchRoute(next.from, next.to, routeProfile)
  }

  const clearRoute = () => {
    setRoute(null)
    setRouteEnds({})
    routeEndsRef.current = {}
    setRouteErr('')
  }

  /* ------------------------------ map events --------------------------------- */
  const onMapClick = (info: MapClickInfo) => {
    setCtx(null)
    if (pickMode === 'from') setEnd('from', [info.lat, info.lon])
    else if (pickMode === 'to') setEnd('to', [info.lat, info.lon])
    else if (pickMode === 'measure') setMeasurePoints((p) => [...p, [info.lat, info.lon]])
  }
  const onContext = (info: MapClickInfo) => setCtx(info)
  const onNode = useCallback((n: GNode | null) => {
    if (!n) return
    const c = NODE_CATEGORIES.find((x) => x.id === n.cat)
    setPlace(n.name || c?.label || 'OSM node')
    setStatus(`${c?.emoji || '📍'} ${n.name || c?.label || 'node'} · ${Object.entries(n.tags).slice(0, 3).map(([k, v]) => `${k}=${v}`).join(' · ')}`)
  }, [])
  const onTrace = useCallback((t: GTrace) => {
    setPanel('traces')
    setStatus(`GPS trace · ${t.name} · ${t.points.length} points`)
  }, [])

  /* measure helpers */
  const measureLen = useMemo(() => {
    let t = 0
    for (let i = 1; i < measurePoints.length; i++)
      t += haversine({ lat: measurePoints[i - 1][0], lon: measurePoints[i - 1][1] }, { lat: measurePoints[i][0], lon: measurePoints[i][1] })
    return t
  }, [measurePoints])

  /* ESC cancels everything */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setCtx(null)
      if (pickMode) setPickMode(null)
      else if (panel) setPanel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickMode, panel])

  /* ------------------------------ context menu ------------------------------- */
  const ctxAct = (fn: () => void) => () => {
    setCtx(null)
    fn()
  }
  const copyCoords = async (lat: number, lon: number) => {
    try {
      await navigator.clipboard.writeText(`${lat.toFixed(6)}, ${lon.toFixed(6)}`)
      setStatus('Coordinates copied')
    } catch {
      setStatus('Clipboard unavailable')
    }
  }

  /* ------------------------------ toolbar bits ------------------------------- */
  const togglePanel = (p: Exclude<PanelId, null>) => {
    setPanel((cur) => (cur === p ? null : p))
    if (p === 'keys') setKeyFocus(null)
  }

  const zoomBy = (d: number) =>
    setView((v) => ({ ...v, zoom: Math.min(19, Math.max(3, v.zoom + d)) }))

  const goHome = () => {
    setPlace(HOME_LABEL)
    setStatus('')
    flyTo(HOME.lat, HOME.lon, HOME.zoom)
  }

  const pickBtn = (mode: Exclude<PickMode, null>) => setPickMode((cur) => (cur === mode ? null : mode))

  /* ================================ render =================================== */
  return (
    <WifiGate app="GLONASS X">
      <AppShell>
        <Toolbar className="overflow-x-auto">
          <Satellite className="mx-1 h-4 w-4 flex-none text-sky-300" />
          <span className="hidden flex-none text-[11px] font-semibold tracking-wide text-slate-400 lg:block">GLONASS X</span>
          <div className="relative mx-1 min-w-0 flex-1">
            <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void doSearch()
                if (e.key === 'Escape') setQ('')
              }}
              placeholder="Search a place, address or landmark…"
              aria-label="Search places with GLONASS X"
              className="h-9 w-full rounded-full border border-white/10 bg-[#0e1320] pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:ring-2 focus:ring-sky-400/20 focus:outline-none"
            />
            {busy && <Loader2 className="absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-sky-300" />}
          </div>
          <TBtn title="Search location" onClick={() => void doSearch()} disabled={busy}>
            <Locate className="h-4 w-4" />
          </TBtn>
          <TBtn title="Zoom in" onClick={() => zoomBy(1)}>
            <Plus className="h-4 w-4" />
          </TBtn>
          <TBtn title="Zoom out" onClick={() => zoomBy(-1)}>
            <Minus className="h-4 w-4" />
          </TBtn>
          <div className="mx-0.5 h-6 w-px flex-none bg-white/10" />
          <TBtn title="Map layers (8 free + premium with API keys)" active={panel === 'layers'} onClick={() => togglePanel('layers')}>
            <Layers className="h-4 w-4" />
            <span className="hidden md:inline">Layers</span>
          </TBtn>
          <TBtn title={`API keys (${activeKeys}/${GLONASS_KEYS.length} providers active)`} active={panel === 'keys'} onClick={() => togglePanel('keys')}>
            <KeyRound className="h-4 w-4" />
            <span className="hidden md:inline">Keys</span>
            {activeKeys > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-400/20 px-1 text-[9px] font-bold text-emerald-300">{activeKeys}</span>}
          </TBtn>
          <TBtn title="OSM map nodes scanner" active={panel === 'nodes'} onClick={() => togglePanel('nodes')}>
            <MapPin className="h-4 w-4" />
            <span className="hidden md:inline">Nodes</span>
            {nodeCats.length > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-sky-400/20 px-1 text-[9px] font-bold text-sky-300">{nodeCats.length}</span>}
          </TBtn>
          <TBtn title="Public GPS traces" active={panel === 'traces'} onClick={() => togglePanel('traces')}>
            <Footprints className="h-4 w-4" />
            <span className="hidden md:inline">Traces</span>
          </TBtn>
          <TBtn title="Directions A → B" active={panel === 'route'} onClick={() => togglePanel('route')}>
            <RouteIcon className="h-4 w-4" />
            <span className="hidden md:inline">Route</span>
          </TBtn>
          <TBtn title="Measure distance (click points)" active={pickMode === 'measure'} onClick={() => pickBtn('measure')}>
            <Ruler className="h-4 w-4" />
            <span className="hidden md:inline">Measure</span>
          </TBtn>
          <TBtn title="Map data & stats" active={panel === 'data'} onClick={() => togglePanel('data')}>
            <Database className="h-4 w-4" />
            <span className="hidden md:inline">Data</span>
          </TBtn>
          <div className="mx-0.5 h-6 w-px flex-none bg-white/10" />
          <TBtn title="Default view (Kolkata)" onClick={goHome}>
            <Home className="h-4 w-4" />
          </TBtn>
          <TBtn
            title="Reload map tiles"
            onClick={() => {
              setTileErr(0)
              flyTo(viewRef.current.lat, viewRef.current.lon)
            }}
          >
            <RefreshCw className="h-4 w-4" />
          </TBtn>
        </Toolbar>

        <div className="relative flex min-h-0 flex-1">
          {/* --------------------------------- map -------------------------------- */}
          <div ref={mapWrapRef} className="relative min-h-0 min-w-0 flex-1">
            <GlonassMap
              initial={HOME}
              fly={fly}
              basemapId={basemapId}
              tileUrl={tileUrl}
              tileAttribution={layer.attribution}
              tileMaxZoom={layer.maxZoom}
              tileSubdomains={layer.subdomains}
              onTileStatus={onTileStatus}
              nodes={nodes}
              traces={traces}
              route={route}
              measurePoints={measurePoints}
              dropPin={dropPin}
              routeEnds={routeEnds}
              pickMode={pickMode}
              onMapClick={onMapClick}
              onContext={onContext}
              onNode={onNode}
              onTrace={onTrace}
              onView={onView}
              onApi={setMapApi}
            />

            {/* pick-mode banner */}
            {pickMode && (
              <div className="absolute top-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-sky-400/40 bg-sky-950/85 px-3 py-1.5 text-[11px] font-medium text-sky-200 shadow-lg backdrop-blur-sm">
                <Crosshairish />
                {pickMode === 'measure' ? `Measure — click points (${measurePoints.length}) · ${fmtDist(measureLen)}` : `Click the map to set ${pickMode === 'from' ? 'START (A)' : 'END (B)'}`} · ESC to cancel
              </div>
            )}

            {/* tile-failure banner — missing/blocked key or network */}
            {tileErr >= 6 && (
              <div className="absolute top-2 left-1/2 z-20 flex max-w-[92%] -translate-x-1/2 items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-950/85 px-3 py-2 text-[11px] text-amber-200 shadow-lg backdrop-blur-sm">
                <AlertTriangle className="h-4 w-4 flex-none" />
                <span className="min-w-0">
                  <b>{layer.label}</b> tiles are failing — {layer.needsKey ? (hasKey ? 'key invalid or quota exhausted' : 'API key missing') : 'provider unreachable'}
                </span>
                {layer.needsKey && (
                  <button
                    onClick={() => {
                      setKeyFocus(layer.needsKey || null)
                      setPanel('keys')
                    }}
                    className="flex-none rounded bg-amber-400/20 px-2 py-1 font-semibold hover:bg-amber-400/30"
                  >
                    Open Keys
                  </button>
                )}
                <button
                  onClick={() => {
                    setBasemapId('standard')
                    setTileErr(0)
                  }}
                  className="flex-none rounded bg-white/10 px-2 py-1 font-semibold hover:bg-white/20"
                >
                  Standard
                </button>
              </div>
            )}

            {/* status chip — resolved place + live coordinates */}
            <div className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[70%] rounded-md border border-white/10 bg-black/65 px-2.5 py-1.5 backdrop-blur-sm">
              <div className="truncate text-[11px] font-medium text-slate-100">{status || place}</div>
              <div className="font-mono text-[10px] text-sky-300/90">
                {view.lat.toFixed(5)}, {view.lon.toFixed(5)} · z{view.zoom} · {layer.label}
              </div>
            </div>

            {/* context menu */}
            {ctx && (
              <>
                <div className="absolute inset-0 z-30" onClick={() => setCtx(null)} onContextMenu={(e) => e.preventDefault()} />
                <div
                  className="absolute z-40 w-48 overflow-hidden rounded-lg border border-white/10 bg-[#0e1320] py-1 shadow-2xl"
                  style={{
                    left: Math.max(4, Math.min(ctx.x, (mapWrapRef.current?.clientWidth ?? ctx.x + 200) - 200)),
                    top: Math.max(4, Math.min(ctx.y, (mapWrapRef.current?.clientHeight ?? ctx.y + 40) - 40)),
                  }}
                >
                  {[
                    { icon: <RouteIcon className="h-3.5 w-3.5 text-emerald-300" />, label: 'Directions FROM here', fn: () => setEnd('from', [ctx.lat, ctx.lon]) },
                    { icon: <RouteIcon className="h-3.5 w-3.5 text-rose-300" />, label: 'Directions TO here', fn: () => setEnd('to', [ctx.lat, ctx.lon]) },
                    { icon: <MapPin className="h-3.5 w-3.5 text-sky-300" />, label: 'Drop pin here', fn: () => { setDropPin({ lat: ctx.lat, lon: ctx.lon }); setStatus('Pin dropped') } },
                    { icon: <Ruler className="h-3.5 w-3.5 text-amber-300" />, label: 'Measure from here', fn: () => { setMeasurePoints([[ctx.lat, ctx.lon]]); setPickMode('measure') } },
                    { icon: <MapPin className="h-3.5 w-3.5 text-fuchsia-300" />, label: 'Scan nodes here', fn: () => { flyTo(ctx.lat, ctx.lon); setTimeout(() => void scanNodes({ ...viewRef.current, lat: ctx.lat, lon: ctx.lon }), 950) } },
                    { icon: <Footprints className="h-3.5 w-3.5 text-cyan-300" />, label: 'Load GPS traces here', fn: () => { flyTo(ctx.lat, ctx.lon); setTimeout(() => void loadTraces({ ...viewRef.current, lat: ctx.lat, lon: ctx.lon }), 950) } },
                    { icon: <Copy className="h-3.5 w-3.5 text-slate-300" />, label: 'Copy coordinates', fn: () => void copyCoords(ctx.lat, ctx.lon) },
                    { icon: <Navigation className="h-3.5 w-3.5 text-slate-300" />, label: 'Center map here', fn: () => flyTo(ctx.lat, ctx.lon) },
                  ].map((it) => (
                    <button
                      key={it.label}
                      onClick={ctxAct(it.fn)}
                      className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[11px] text-slate-200 hover:bg-white/8"
                    >
                      {it.icon}
                      {it.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* ------------------------------ side panel ---------------------------- */}
          {panel && (
            <aside className="flex w-[290px] flex-none flex-col border-l border-white/10 bg-[#0e1320] max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:shadow-2xl">
              <div className="flex flex-none items-center justify-between border-b border-white/10 px-3 py-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-200">
                  {panel === 'layers' && <><Layers className="h-3.5 w-3.5 text-sky-300" /> MAP LAYERS</>}
                  {panel === 'keys' && <><KeyRound className="h-3.5 w-3.5 text-amber-300" /> API KEYS</>}
                  {panel === 'nodes' && <><MapPin className="h-3.5 w-3.5 text-fuchsia-300" /> MAP NODES</>}
                  {panel === 'traces' && <><Footprints className="h-3.5 w-3.5 text-cyan-300" /> PUBLIC GPS TRACES</>}
                  {panel === 'route' && <><RouteIcon className="h-3.5 w-3.5 text-emerald-300" /> DIRECTIONS</>}
                  {panel === 'data' && <><Database className="h-3.5 w-3.5 text-slate-300" /> MAP DATA</>}
                </div>
                <button onClick={() => setPanel(null)} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white" title="Close panel" aria-label="Close panel">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="redsec-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
                {/* ------------------------------ LAYERS ------------------------------ */}
                {panel === 'layers' && (
                  <>
                    <div className="px-0.5 text-[10px] font-bold tracking-widest text-emerald-300">FREE — NO KEY NEEDED</div>
                    {BASEMAPS.map((l) => (
                      <LayerRow key={l.id} def={l} active={basemapId === l.id} onSelect={selectLayer} />
                    ))}
                    <div className="px-0.5 pt-1.5 text-[10px] font-bold tracking-widest text-amber-300">PREMIUM — API KEY</div>
                    <p className="px-0.5 text-[10px] leading-relaxed text-slate-500">
                      These providers hand out free keys. Paste yours in the <b className="text-slate-300">Keys</b> tab — it is saved forever and verified against a live tile.
                    </p>
                    {GLONASS_KEYS.map((kd) => {
                      const set = !!keys[kd.id]?.key.trim()
                      return (
                        <div key={kd.id}>
                          <div className="flex items-center justify-between px-0.5 py-1">
                            <span className="text-[10px] font-semibold text-slate-300">{kd.label}</span>
                            <span className={`rounded border px-1.5 py-0.5 text-[9px] ${KEY_CHIP[keys[kd.id]?.status || 'missing'].cls}`}>{set ? KEY_CHIP[keys[kd.id].status].label : 'no key'}</span>
                          </div>
                          {PREMIUM_BASEMAPS.filter((l) => l.needsKey === kd.id).map((l) => (
                            <LayerRow key={l.id} def={l} active={basemapId === l.id} locked={!set} onSelect={selectLayer} />
                          ))}
                        </div>
                      )
                    })}
                  </>
                )}

                {/* ------------------------------- KEYS ------------------------------- */}
                {panel === 'keys' && (
                  <>
                    <div className="rounded-lg border border-sky-400/20 bg-sky-400/5 p-2.5 text-[10px] leading-relaxed text-slate-300">
                      GLONASS X premium layers need a provider API key. Free keys take a minute to make — paste, save, and the layer unlocks on every boot. Keys live in this OS profile only.
                    </div>
                    {GLONASS_KEYS.map((kd) => {
                      const entry = keys[kd.id]
                      const val = drafts[kd.id] ?? entry?.key ?? ''
                      const chip = KEY_CHIP[entry ? entry.status : 'missing']
                      return (
                        <div key={kd.id} className={`rounded-lg border p-2.5 ${keyFocus === kd.id ? 'border-amber-400/50 bg-amber-400/5' : 'border-white/10 bg-white/2'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                              {kd.label}
                              {entry?.status === 'ok' && <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />}
                            </span>
                            <span className={`rounded border px-1.5 py-0.5 text-[9px] ${chip.cls}`}>{entry ? chip.label : 'no key'}</span>
                          </div>
                          <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{kd.note}</p>
                          <div className="mt-2 flex items-center gap-1.5">
                            <div className="relative min-w-0 flex-1">
                              <input
                                type={reveal[kd.id] ? 'text' : 'password'}
                                value={val}
                                onChange={(e) => setDrafts((d) => ({ ...d, [kd.id]: e.target.value }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void saveKey(kd.id)
                                }}
                                placeholder={kd.hint}
                                aria-label={`${kd.label} API key`}
                                className="h-8 w-full rounded-md border border-white/10 bg-[#0a0e18] pr-8 pl-2 font-mono text-[11px] text-slate-100 placeholder:font-sans placeholder:text-slate-600 focus:border-sky-400/60 focus:outline-none"
                              />
                              <button
                                onClick={() => setReveal((r) => ({ ...r, [kd.id]: !r[kd.id] }))}
                                className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                                title={reveal[kd.id] ? 'Hide key' : 'Show key'}
                                aria-label={reveal[kd.id] ? 'Hide key' : 'Show key'}
                              >
                                {reveal[kd.id] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              </button>
                            </div>
                            <button
                              onClick={() => void saveKey(kd.id)}
                              disabled={keyBusy === kd.id || !val.trim()}
                              className="flex h-8 flex-none items-center gap-1 rounded-md bg-sky-600/80 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-600 disabled:opacity-40"
                            >
                              {keyBusy === kd.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                              Save
                            </button>
                            {entry && (
                              <button onClick={() => clearKey(kd.id)} className="flex h-8 flex-none items-center rounded-md bg-white/5 px-2 text-[11px] text-rose-300 hover:bg-rose-400/10" title="Remove key">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <a href={kd.keyUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-sky-300 hover:underline">
                            Get a free {kd.label} key <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )
                    })}
                    <div className="px-0.5 text-[10px] text-slate-500">
                      {activeKeys} of {GLONASS_KEYS.length} providers active · keys persist in the OS profile (localStorage) · verification loads one live z0 tile per key.
                    </div>
                  </>
                )}

                {/* ------------------------------- NODES ------------------------------ */}
                {panel === 'nodes' && (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {NODE_CATEGORIES.map((c) => {
                        const on = nodeCats.includes(c.id)
                        return (
                          <button
                            key={c.id}
                            onClick={() => setNodeCats((prev) => (on ? prev.filter((x) => x !== c.id) : [...prev, c.id]))}
                            className={`flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] transition-colors ${on ? 'border-transparent text-[#0b0f19]' : 'border-white/10 text-slate-300 hover:bg-white/5'}`}
                            style={on ? { background: c.color } : undefined}
                          >
                            <span>{c.emoji}</span>
                            {c.label}
                            {nodeScanned[c.id] !== undefined && <span className={on ? 'font-bold' : 'text-slate-500'}>· {nodeScanned[c.id]}</span>}
                          </button>
                        )
                      })}
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => void scanNodes()}
                        disabled={nodeBusy || !nodeCats.length}
                        className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md bg-fuchsia-600/70 text-[11px] font-semibold text-white hover:bg-fuchsia-600 disabled:opacity-40"
                      >
                        {nodeBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                        Scan this area
                      </button>
                      {nodes.length > 0 && (
                        <button onClick={clearNodes} className="flex h-8 items-center gap-1 rounded-md bg-white/5 px-2.5 text-[11px] text-slate-300 hover:bg-white/10">
                          <Ban className="h-3.5 w-3.5" /> Clear
                        </button>
                      )}
                    </div>
                    {nodeSrc && <div className="px-0.5 text-[10px] text-slate-500">source · {nodeSrc}</div>}
                    {nodes.length === 0 && !nodeBusy && <div className="px-0.5 pt-1 text-[11px] text-slate-500">Pick categories, then scan the current view — real OpenStreetMap nodes appear as markers.</div>}
                    {nodes.length > 0 && (
                      <div className="redsec-scroll max-h-72 space-y-1 overflow-y-auto pr-0.5">
                        {nodes.map((n) => {
                          const c = NODE_CATEGORIES.find((x) => x.id === n.cat)
                          const d = haversine({ lat: viewRef.current.lat, lon: viewRef.current.lon }, { lat: n.lat, lon: n.lon })
                          return (
                            <button
                              key={`${n.cat}-${n.id}`}
                              onClick={() => flyTo(n.lat, n.lon, Math.max(view.zoom, 17))}
                              className="flex w-full items-center gap-2 rounded-md border border-white/5 bg-white/2 px-2 py-1.5 text-left hover:bg-white/8"
                            >
                              <span className="text-sm">{c?.emoji || '📍'}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[11px] font-medium text-slate-100">{n.name || c?.label || 'Unnamed node'}</span>
                                <span className="block font-mono text-[9px] text-slate-500">{n.lat.toFixed(4)}, {n.lon.toFixed(4)} · {fmtDist(d)} away</span>
                              </span>
                              <ChevronRight className="h-3 w-3 flex-none text-slate-600" />
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </>
                )}

                {/* ------------------------------ TRACES ------------------------------ */}
                {panel === 'traces' && (
                  <>
                    <div className="rounded-lg border border-cyan-400/20 bg-cyan-400/5 p-2.5 text-[10px] leading-relaxed text-slate-300">
                      Public GPS traces shared by OpenStreetMap contributors — real recorded tracks around the current view.
                    </div>
                    <button
                      onClick={() => void loadTraces()}
                      disabled={traceBusy}
                      className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-cyan-600/70 text-[11px] font-semibold text-white hover:bg-cyan-600 disabled:opacity-40"
                    >
                      {traceBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Footprints className="h-3.5 w-3.5" />}
                      Load traces in this view
                    </button>
                    {traceInfo && <div className="px-0.5 text-[10px] text-slate-500">{traceInfo}</div>}
                    {traces.length > 0 && (
                      <>
                        <button onClick={() => mapApi?.fitTraces()} className="flex h-7 w-full items-center justify-center gap-1 rounded-md bg-white/5 text-[10px] text-slate-300 hover:bg-white/10">
                          <Locate className="h-3 w-3" /> Fit all traces
                        </button>
                        <div className="redsec-scroll max-h-72 space-y-1 overflow-y-auto pr-0.5">
                          {traces.map((t) => (
                            <button
                              key={t.id}
                              onClick={() => mapApi?.fitTrace(t.id)}
                              className="flex w-full items-center gap-2 rounded-md border border-white/5 bg-white/2 px-2 py-1.5 text-left hover:bg-white/8"
                            >
                              <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: t.color, boxShadow: `0 0 6px ${t.color}` }} />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[11px] font-medium text-slate-100">{t.name}</span>
                                <span className="block text-[9px] text-slate-500">{t.points.length} recorded points</span>
                              </span>
                              <ChevronRight className="h-3 w-3 flex-none text-slate-600" />
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    {!traces.length && !traceBusy && <div className="px-0.5 pt-1 text-[11px] text-slate-500">Zoom to a city area with recorded activity, then load — traces draw as coloured polylines.</div>}
                  </>
                )}

                {/* ------------------------------- ROUTE ------------------------------ */}
                {panel === 'route' && (
                  <>
                    <div className="grid grid-cols-5 gap-1">
                      {ROUTE_MODES.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => {
                            setRouteProfile(m.id)
                            if (routeEnds.from && routeEnds.to) void fetchRoute(routeEnds.from, routeEnds.to, m.id)
                          }}
                          title={`${m.id} directions — computed live`}
                          className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-md font-semibold capitalize transition-colors ${routeProfile === m.id ? 'bg-emerald-600/80 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
                        >
                          <span className="text-[13px] leading-none">{m.emoji}</span>
                          <span className="text-[9px]">{m.id}</span>
                        </button>
                      ))}
                    </div>
                    {(['from', 'to'] as const).map((which) => {
                      const pt = routeEnds[which]
                      return (
                        <div key={which} className="flex items-center gap-2 rounded-md border border-white/10 bg-white/2 px-2 py-1.5">
                          <span className={`flex h-5 w-5 flex-none items-center justify-center rounded-full text-[10px] font-bold ${which === 'from' ? 'bg-emerald-400 text-[#0b0f19]' : 'bg-rose-400 text-[#0b0f19]'}`}>{which === 'from' ? 'A' : 'B'}</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-300">{pt ? `${pt[0].toFixed(5)}, ${pt[1].toFixed(5)}` : 'not set'}</span>
                          <button
                            onClick={() => setPickMode(which)}
                            className={`flex h-6 flex-none items-center gap-1 rounded px-1.5 text-[10px] font-semibold ${pickMode === which ? 'bg-sky-500 text-white' : 'bg-white/5 text-sky-300 hover:bg-white/10'}`}
                          >
                            <CrosshairishSmall /> {pickMode === which ? 'click map…' : 'pick'}
                          </button>
                          {pt && (
                            <button
                              onClick={() => {
                                const next = { ...routeEndsRef.current, [which]: undefined } as { from?: [number, number]; to?: [number, number] }
                                setRouteEnds(next)
                                routeEndsRef.current = next
                              }}
                              className="text-slate-500 hover:text-rose-300"
                              title="Clear"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )
                    })}
                    {routeBusy && (
                      <div className="flex items-center gap-2 px-0.5 text-[11px] text-slate-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-300" /> Finding the best route…
                      </div>
                    )}
                    {routeErr && <div className="rounded-md border border-rose-400/30 bg-rose-400/10 px-2 py-1.5 text-[10px] text-rose-300">{routeErr}</div>}
                    {route && (
                      <>
                        <div className="flex gap-1.5">
                          <div className="flex-1 rounded-md border border-emerald-400/20 bg-emerald-400/5 px-2 py-1.5 text-center">
                            <div className="text-[9px] tracking-wider text-slate-500">DISTANCE</div>
                            <div className="text-xs font-bold text-emerald-300">{fmtDist(route.distance)}</div>
                          </div>
                          <div className="flex-1 rounded-md border border-sky-400/20 bg-sky-400/5 px-2 py-1.5 text-center">
                            <div className="text-[9px] tracking-wider text-slate-500">ESTIMATED</div>
                            <div className="text-xs font-bold text-sky-300">{fmtDur(route.duration)}</div>
                          </div>
                        </div>
                        <div className="redsec-scroll max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
                          {route.steps.map((s, i) => (
                            <div key={i} className="flex items-start gap-2 rounded px-1.5 py-1 text-[10px] text-slate-300 odd:bg-white/3">
                              <span className="flex h-4 w-4 flex-none items-center justify-center rounded-full bg-white/10 text-[8px] font-bold text-slate-400">{i + 1}</span>
                              <span className="min-w-0 flex-1">{s.text}</span>
                              <span className="flex-none font-mono text-slate-500">{fmtDist(s.distance)}</span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                    {(route || routeEnds.from || routeEnds.to || routeErr) && (
                      <button onClick={clearRoute} className="flex h-7 w-full items-center justify-center gap-1 rounded-md bg-white/5 text-[10px] text-slate-300 hover:bg-white/10">
                        <Trash2 className="h-3 w-3" /> Clear route
                      </button>
                    )}
                    {!route && !routeBusy && !routeErr && <div className="px-0.5 text-[11px] text-slate-500">Set A and B — right-click the map also offers “Directions from/to here”. Every route is computed live in realtime for the chosen mode.</div>}
                  </>
                )}

                {/* -------------------------------- DATA ------------------------------ */}
                {panel === 'data' && (
                  <>
                    <div className="rounded-lg border border-white/10 bg-white/2 p-2.5">
                      <div className="mb-1.5 text-[10px] font-bold tracking-widest text-slate-400">VIEW</div>
                      {[
                        ['center', `${view.lat.toFixed(5)}, ${view.lon.toFixed(5)}`],
                        ['zoom', `z${view.zoom}`],
                        ['bbox', bboxOf(view)],
                      ].map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between gap-2 py-0.5 text-[10px]">
                          <span className="text-slate-500">{k}</span>
                          <span className="truncate font-mono text-slate-200">{v}</span>
                        </div>
                      ))}
                      <button onClick={() => void copyCoords(view.lat, view.lon)} className="mt-1 flex h-6 items-center gap-1 rounded bg-white/5 px-2 text-[10px] text-slate-300 hover:bg-white/10">
                        <Copy className="h-3 w-3" /> Copy center
                      </button>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/2 p-2.5">
                      <div className="mb-1.5 text-[10px] font-bold tracking-widest text-slate-400">ACTIVE LAYER</div>
                      <div className="flex items-center justify-between py-0.5 text-[10px]">
                        <span className="text-slate-500">layer</span>
                        <span className="font-mono text-slate-200">{layer.label}</span>
                      </div>
                      <div className="flex items-center justify-between py-0.5 text-[10px]">
                        <span className="text-slate-500">group</span>
                        <span className="font-mono text-slate-200">{GROUP_LABEL[layer.group]}</span>
                      </div>
                      <div className="flex items-center justify-between py-0.5 text-[10px]">
                        <span className="text-slate-500">key</span>
                        <span className={`rounded border px-1.5 py-0.5 text-[9px] ${KEY_CHIP[layer.needsKey ? (keys[layer.needsKey]?.status || 'missing') : 'ok'].cls}`}>{layer.needsKey ? (keys[layer.needsKey] ? KEY_CHIP[keys[layer.needsKey].status].label : 'missing') : 'not required'}</span>
                      </div>
                      <div className="flex items-center justify-between py-0.5 text-[10px]">
                        <span className="text-slate-500">tile errors</span>
                        <span className={`font-mono ${tileErr >= 6 ? 'text-rose-300' : 'text-slate-200'}`}>{tileErr}</span>
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/2 p-2.5">
                      <div className="mb-1.5 text-[10px] font-bold tracking-widest text-slate-400">LOADED DATA</div>
                      {[
                        ['map nodes', `${nodes.length}${nodeSrc ? ` · ${nodeSrc}` : ''}`],
                        ['gps traces', traceInfo || 'not loaded'],
                        ['route', route ? `${route.profile} · ${fmtDist(route.distance)} · ${route.steps.length} steps` : 'none'],
                        ['measure', measurePoints.length ? `${measurePoints.length} pts · ${fmtDist(measureLen)}` : '—'],
                        ['drop pin', dropPin ? `${dropPin.lat.toFixed(4)}, ${dropPin.lon.toFixed(4)}` : 'none'],
                        ['keys active', `${activeKeys}/${GLONASS_KEYS.length}`],
                      ].map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between gap-2 py-0.5 text-[10px]">
                          <span className="text-slate-500">{k}</span>
                          <span className="truncate font-mono text-slate-200">{v}</span>
                        </div>
                      ))}
                    </div>
                    <button
                      onClick={() => {
                        void loadTraces()
                        void scanNodes()
                      }}
                      disabled={nodeBusy || traceBusy}
                      className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-sky-600/70 text-[11px] font-semibold text-white hover:bg-sky-600 disabled:opacity-40"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${nodeBusy || traceBusy ? 'animate-spin' : ''}`} /> Refresh nodes + traces
                    </button>
                  </>
                )}
              </div>
            </aside>
          )}
        </div>

        {/* footer — attribution matches the active provider */}
        <div className="flex flex-none items-center justify-between gap-2 border-t border-white/10 bg-[#0b0f19] px-3 py-1.5">
          <small className="truncate text-[11px] text-slate-500">{layer.attribution} · REDSEC GLONASS X</small>
          <div className="flex flex-none items-center gap-2">
            <span className={`hidden items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] sm:inline-flex ${activeKeys > 0 ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-white/10 bg-white/5 text-slate-400'}`}>
              <KeyRound className="h-3 w-3" /> {activeKeys}/{GLONASS_KEYS.length} keys
            </span>
            <a href={largerMapUrl(view)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-sky-300 hover:bg-sky-400/10 hover:underline">
              View Larger Map <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </AppShell>
    </WifiGate>
  )
}

/* ------------------------------ small components ------------------------------ */

function LayerRow({ def, active, locked, onSelect }: { def: BaseMapDef; active: boolean; locked?: boolean; onSelect: (d: BaseMapDef) => void }) {
  return (
    <button
      onClick={() => onSelect(def)}
      className={`group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${active ? 'bg-sky-400/15 text-sky-200' : locked ? 'text-slate-500 hover:bg-white/5' : 'text-slate-300 hover:bg-white/5'}`}
    >
      <span className={`h-1.5 w-1.5 flex-none rounded-full ${active ? 'bg-sky-300' : locked ? 'bg-slate-700' : 'bg-slate-600 group-hover:bg-slate-400'}`} />
      <span className={`min-w-0 flex-1 truncate ${locked ? 'italic' : ''}`}>{def.label}</span>
      <span className="hidden flex-none text-[9px] tracking-wider text-slate-600 sm:block">{GROUP_LABEL[def.group]}</span>
      {locked ? <Lock className="h-3 w-3 flex-none text-amber-400/70" /> : active ? <Check className="h-3 w-3 flex-none text-sky-300" /> : null}
    </button>
  )
}

/* tiny inline crosshair glyphs (avoid extra lucide imports drift) */
function Crosshairish() {
  return (
    <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-sky-300 shadow-[0_0_8px_#38bdf8]" aria-hidden />
  )
}
function CrosshairishSmall() {
  return (
    <span className="inline-block h-1.5 w-1.5 rounded-full bg-sky-300" aria-hidden />
  )
}
