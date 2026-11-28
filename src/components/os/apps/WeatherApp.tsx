// REDSEC v5.0 — Weather (Open-Meteo via /api/weather, real-time)
// Real-time contract: auto-refreshes every 3 min + manual refresh (cache
// bypass), "updated X ago" freshness chip, and a recharts temperature graph
// with a real time axis (24h / 48h) + now marker. Location search is proxied
// through the server route too.
'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from 'recharts'
import { Droplets, Loader2, MapPin, RefreshCw, Search, Thermometer, Wind, CloudSun } from 'lucide-react'
import { AppShell, EmptyState, TBtn, Toolbar, WifiGate, useVoiceTyping } from './_shared'

interface GeoPlace {
  name: string
  admin?: string
  country?: string
  lat: number
  lon: number
}

interface Forecast {
  ok?: boolean
  simulated?: boolean // true → data came from the offline seasonal model (banner shown)
  source?: string
  fetchedAt?: number // server time of this observation (ms epoch)
  current?: {
    temperature_2m: number
    relative_humidity_2m: number
    apparent_temperature: number
    weather_code: number
    wind_speed_10m: number
    is_day?: number
    time?: string
  }
  daily?: {
    time: string[]
    temperature_2m_max: number[]
    temperature_2m_min: number[]
    weather_code: number[]
  }
  hourly?: {
    time: string[]
    temperature_2m: number[]
  }
}

const DEFAULT_PLACE: GeoPlace = { name: 'Kolkata', admin: 'West Bengal', country: 'India', lat: 22.5726, lon: 88.3639 }

function wmo(code: number): { emoji: string; desc: string } {
  if (code === 0) return { emoji: '☀️', desc: 'Clear sky' }
  if (code === 1 || code === 2) return { emoji: '🌤️', desc: 'Partly cloudy' }
  if (code === 3) return { emoji: '☁️', desc: 'Overcast' }
  if (code === 45 || code === 48) return { emoji: '🌫️', desc: 'Fog' }
  if (code >= 51 && code <= 57) return { emoji: '🌦️', desc: 'Drizzle' }
  if (code >= 61 && code <= 67) return { emoji: '🌧️', desc: 'Rain' }
  if (code >= 71 && code <= 77) return { emoji: '🌨️', desc: 'Snow' }
  if (code >= 80 && code <= 82) return { emoji: '🌦️', desc: 'Rain showers' }
  if (code === 85 || code === 86) return { emoji: '🌨️', desc: 'Snow showers' }
  if (code >= 95) return { emoji: '⛈️', desc: 'Thunderstorm' }
  return { emoji: '🌡️', desc: 'Unknown' }
}

function dayLabel(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { weekday: 'short' })
}

/** minutes since the server fetched this observation → "just now / 2m ago" */
function agoLabel(fetchedAt: number | undefined, tick: number): string {
  if (!fetchedAt) return 'syncing…'
  void tick
  const s = Math.max(0, Math.floor((Date.now() - fetchedAt) / 1000))
  if (s < 45) return 'just now'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  return `${Math.floor(m / 60)}h ago`
}

const tipStyle = {
  background: '#161b28',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 10,
  fontSize: 11,
  color: '#e2e8f0',
  boxShadow: '0 8px 24px rgba(0,0,0,.45)',
} as const

export default function WeatherApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  void winId
  void args
  const [place, setPlace] = useState<GeoPlace>(DEFAULT_PLACE)
  const [q, setQ] = useState('')
  const [suggestions, setSuggestions] = useState<GeoPlace[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [suggErr, setSuggErr] = useState('')
  const [unit, setUnit] = useState<'C' | 'F'>('C')
  const [data, setData] = useState<Forecast | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [err, setErr] = useState('')
  const [range, setRange] = useState<24 | 48>(24)
  const [agoTick, setAgoTick] = useState(0) // re-render the "updated X ago" chip

  /* forecast fetch — bypass=true hits Open-Meteo live (manual refresh) */
  const load = useCallback(
    (bypass: boolean) => {
      if (bypass) setRefreshing(true)
      const url = `/api/weather?lat=${place.lat}&lon=${place.lon}&place=${encodeURIComponent(place.name)}${bypass ? '&refresh=1' : ''}`
      return fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`Weather service responded ${r.status}`)
          return r.json() as Promise<Forecast>
        })
        .then((j) => {
          setData(j)
          setErr('')
        })
        .catch((e: unknown) => {
          setErr(e instanceof Error ? e.message : 'Forecast failed')
        })
        .finally(() => {
          setLoading(false)
          setRefreshing(false)
        })
    },
    [place]
  )

  /* fetch on place change + real-time auto-refresh every 3 min */
  useEffect(() => {
    setLoading(true)
    void load(false)
    const iv = setInterval(() => void load(false), 3 * 60 * 1000)
    return () => clearInterval(iv)
  }, [load])

  /* freshness chip ticker */
  useEffect(() => {
    const iv = setInterval(() => setAgoTick((v) => v + 1), 10_000)
    return () => clearInterval(iv)
  }, [])

  /* location search — proxied through /api/weather (server-side, cached) */
  const doSearch = useCallback(async () => {
    const query = q.trim()
    if (!query) return
    setSearching(true)
    setSuggErr('')
    try {
      const res = await fetch(`/api/weather?geocode=${encodeURIComponent(query)}`)
      const j = (await res.json()) as { ok?: boolean; results?: GeoPlace[]; error?: string }
      if (!j.ok) setSuggErr(j.error || 'Location search failed — try again.')
      else setSuggestions(j.results ?? [])
    } catch {
      setSuggErr('Location search failed — try again.')
    } finally {
      setSearching(false)
    }
  }, [q])

  useVoiceTyping((text) => setQ((prev) => (prev ? `${prev} ${text}` : text)))

  const conv = (c: number) => (unit === 'C' ? Math.round(c) : Math.round((c * 9) / 5 + 32))
  const cur = data?.current
  const cond = cur ? wmo(cur.weather_code) : null

  /* hourly slice from the observation hour out to +range hours (works for both
     hourly Open-Meteo data and 3-hourly wttr.in fallback data) */
  const series = useMemo(() => {
    if (!data?.hourly?.time?.length || !data.hourly.temperature_2m?.length) return []
    const times = data.hourly.time
    const temps = data.hourly.temperature_2m
    let idx = 0
    const nowHour = cur?.time?.slice(0, 13)
    if (nowHour) {
      const found = times.findIndex((t) => t.slice(0, 13) === nowHour)
      if (found >= 0) idx = found
    } else {
      idx = Math.max(0, times.findIndex((t) => new Date(t).getTime() >= Date.now() - 3_600_000))
    }
    const startMs = new Date(times[idx]).getTime()
    const endMs = startMs + range * 3_600_000
    const out: Array<{ t: string; temp: number }> = []
    for (let i = idx; i < times.length; i++) {
      const tm = new Date(times[i]).getTime()
      if (Number.isFinite(startMs) && tm > endMs) break
      out.push({ t: times[i]?.slice(11, 16) ?? '', temp: Math.round(temps[i] * 10) / 10 })
      if (out.length >= 60) break // safety bound
    }
    return out
  }, [data, range, cur?.time])

  const seriesMin = series.length ? Math.min(...series.map((p) => p.temp)) : 0
  const seriesMax = series.length ? Math.max(...series.map((p) => p.temp)) : 0

  return (
    <WifiGate app="Weather">
      <AppShell>
        <Toolbar>
          <CloudSun className="mx-1 h-4 w-4 flex-none text-sky-300" />
          <MapPin className="h-3.5 w-3.5 flex-none text-slate-500" />
          <div className="min-w-0 flex-1 truncate text-xs text-slate-300">
            {place.name}
            {place.admin ? `, ${place.admin}` : ''}
            {place.country ? ` · ${place.country}` : ''}
          </div>
          {/* real-time freshness chip */}
          {!err && data && (
            <span className="mr-1 flex flex-none items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[9.5px] font-semibold text-sky-300" title={`Observation fetched ${agoLabel(data.fetchedAt, agoTick)}`}>
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-sky-400" />
              </span>
              LIVE · {agoLabel(data.fetchedAt, agoTick)}
            </span>
          )}
          <TBtn onClick={() => void load(true)} title="Refresh now (live fetch)">
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </TBtn>
          <TBtn active={unit === 'C'} onClick={() => setUnit('C')} title="Celsius">
            °C
          </TBtn>
          <TBtn active={unit === 'F'} onClick={() => setUnit('F')} title="Fahrenheit">
            °F
          </TBtn>
        </Toolbar>

        <div className="relative flex-none border-b border-white/10 bg-[#121724] px-3 py-2">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void doSearch()
                  if (e.key === 'Escape') setSuggestions(null)
                }}
                placeholder="Search any city, district or area…"
                className="h-9 w-full rounded-full border border-white/10 bg-[#0e1320] pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-300/60 focus:ring-2 focus:ring-sky-300/20 focus:outline-none"
              />
            </div>
            <TBtn onClick={() => void doSearch()} title="Search location">
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            </TBtn>
          </div>
          {suggestions && (
            <div className="absolute inset-x-3 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-[#161b28] shadow-2xl os-scroll">
              {suggestions.length === 0 ? (
                <div className="px-4 py-3 text-xs text-slate-500">No places matched “{q}”.</div>
              ) : (
                suggestions.map((s, i) => (
                  <button
                    key={`${s.lat}-${s.lon}-${i}`}
                    type="button"
                    onClick={() => {
                      setPlace(s)
                      setSuggestions(null)
                      setQ('')
                    }}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs text-slate-200 hover:bg-white/[0.06]"
                  >
                    <MapPin className="h-3.5 w-3.5 flex-none text-sky-300" />
                    <span className="truncate">
                      {s.name}
                      {s.admin ? `, ${s.admin}` : ''} {s.country ? `· ${s.country}` : ''}
                    </span>
                  </button>
                ))
              )}
              {suggErr && <div className="px-4 py-2 text-[11px] text-rose-300">{suggErr}</div>}
            </div>
          )}
        </div>

        <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-4">
          {loading && !data ? (
            <div className="flex flex-col gap-3">
              <div className="h-40 animate-pulse rounded-xl border border-white/10 bg-white/[0.03]" />
              <div className="h-36 animate-pulse rounded-xl border border-white/10 bg-white/[0.03]" />
            </div>
          ) : err && !data ? (
            <div className="flex flex-col items-center gap-3">
              <EmptyState icon="🌦️" title="Weather unavailable" sub={err} />
              <TBtn
                onClick={() => {
                  setErr('')
                  setLoading(true)
                  void load(true)
                }}
              >
                Retry
              </TBtn>
            </div>
          ) : (
            <div className="mx-auto flex max-w-2xl flex-col gap-4">
              {/* simulated-data banner (offline model fallback) */}
              {data?.simulated && (
                <div className="flex items-center gap-2.5 rounded-xl border border-amber-300/25 bg-amber-400/10 px-3.5 py-2.5">
                  <span className="text-base leading-none">🛰️</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11.5px] font-semibold text-amber-200">Showing simulated data</div>
                    <div className="text-[10.5px] text-amber-200/70">Live weather service unreachable — REDSEC offline seasonal model in use.</div>
                  </div>
                </div>
              )}
              {/* current — real-time temperature */}
              <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#161b28] to-[#131a2b] p-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      Now · {place.name}
                      {cur?.time && <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] tabular-nums text-slate-500">{cur.time.slice(11, 16)} local</span>}
                    </div>
                    <div className="mt-1 flex items-start">
                      <span className="text-6xl font-bold tracking-tight text-slate-100 tabular-nums">{cur ? conv(cur.temperature_2m) : '--'}</span>
                      <span className="mt-2 text-xl text-slate-400">°{unit}</span>
                    </div>
                    <div className="mt-1 text-sm text-sky-200">{cond?.desc}</div>
                  </div>
                  <div className="text-7xl" aria-hidden>
                    {cond?.emoji}
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2">
                  <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                    <Thermometer className="h-4 w-4 flex-none text-amber-300" />
                    <div>
                      <div className="text-[10px] text-slate-500">Feels like</div>
                      <div className="text-xs font-medium text-slate-200">{cur ? `${conv(cur.apparent_temperature)}°${unit}` : '--'}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                    <Droplets className="h-4 w-4 flex-none text-sky-300" />
                    <div>
                      <div className="text-[10px] text-slate-500">Humidity</div>
                      <div className="text-xs font-medium text-slate-200">{cur ? `${Math.round(cur.relative_humidity_2m)}%` : '--'}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                    <Wind className="h-4 w-4 flex-none text-sky-300" />
                    <div>
                      <div className="text-[10px] text-slate-500">Wind</div>
                      <div className="text-xs font-medium text-slate-200">{cur ? `${Math.round(cur.wind_speed_10m)} km/h` : '--'}</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* real-time temperature graph with time axis */}
              <div className="rounded-2xl border border-white/10 bg-[#161b28] p-4">
                <div className="mb-1 flex items-center justify-between">
                  <div className="text-xs font-medium text-slate-300">Temperature · next {range} hours</div>
                  <div className="flex items-center gap-1" role="tablist" aria-label="Graph range">
                    {([24, 48] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        role="tab"
                        aria-selected={range === r}
                        onClick={() => setRange(r)}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold transition-colors ${
                          range === r ? 'bg-sky-500/20 text-sky-200' : 'text-slate-500 hover:bg-white/5 hover:text-slate-300'
                        }`}
                      >
                        {r}h
                      </button>
                    ))}
                  </div>
                </div>
                {series.length > 1 ? (
                  <>
                    <div className="h-44">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: -14 }}>
                          <defs>
                            <linearGradient id="wTemp" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.42} />
                              <stop offset="100%" stopColor="#38bdf8" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke="#ffffff10" vertical={false} />
                          <XAxis
                            dataKey="t"
                            tick={{ fill: '#64748b', fontSize: 9 }}
                            axisLine={false}
                            tickLine={false}
                            interval={Math.max(0, Math.ceil(series.length / 7) - 1)}
                            tickMargin={6}
                          />
                          <YAxis
                            domain={[Math.floor(seriesMin - 2), Math.ceil(seriesMax + 2)]}
                            tick={{ fill: '#475569', fontSize: 9 }}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(v: number) => `${Math.round(v)}°`}
                            width={44}
                          />
                          <Tooltip
                            contentStyle={tipStyle}
                            labelStyle={{ color: '#94a3b8' }}
                            formatter={(v) => [`${Number(v).toFixed(1)}°${unit}`, 'Temperature']}
                          />
                          <ReferenceLine x={series[0]?.t} stroke="#38bdf866" strokeDasharray="3 3" label={{ value: 'now', fill: '#7dd3fc', fontSize: 9, position: 'insideTopLeft' }} />
                          <Area type="monotone" dataKey="temp" stroke="#38bdf8" strokeWidth={2.2} fill="url(#wTemp)" isAnimationActive={false} dot={false} activeDot={{ r: 3.5, fill: '#38bdf8' }} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                      <span className="text-sky-300">min {conv(seriesMin)}°</span>
                      <span className="text-slate-500">hover the graph for any hour</span>
                      <span className="text-sky-300">max {conv(seriesMax)}°</span>
                    </div>
                  </>
                ) : (
                  <div className="py-6 text-center text-xs text-slate-500">Hourly data unavailable.</div>
                )}
              </div>

              {/* 7-day strip */}
              {data?.daily?.time && (
                <div className="rounded-2xl border border-white/10 bg-[#161b28] p-4">
                  <div className="mb-3 text-xs font-medium text-slate-300">7-day forecast</div>
                  <div className="os-scroll flex gap-2 overflow-x-auto pb-1">
                    {data.daily.time.slice(0, 7).map((d, i) => {
                      const c = wmo(data.daily?.weather_code?.[i] ?? -1)
                      return (
                        <div
                          key={d}
                          className="flex min-w-[86px] flex-1 flex-col items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2 py-3"
                        >
                          <div className="text-[11px] font-medium text-slate-300">{i === 0 ? 'Today' : dayLabel(d)}</div>
                          <div className="text-2xl" aria-hidden>
                            {c.emoji}
                          </div>
                          <div className="text-[11px] text-slate-200">
                            {data.daily?.temperature_2m_max?.[i] !== undefined ? conv(data.daily.temperature_2m_max[i]) : '--'}°
                            <span className="ml-1 text-slate-500">
                              {data.daily?.temperature_2m_min?.[i] !== undefined ? conv(data.daily.temperature_2m_min[i]) : '--'}°
                            </span>
                          </div>
                          <div className="max-w-[84px] truncate text-[9px] text-slate-500" title={c.desc}>
                            {c.desc}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="pb-1 text-center text-[10px] text-slate-600">
                Data by Open-Meteo · auto-refreshes every 3 min · REDSEC Weather
              </div>
            </div>
          )}
        </div>
      </AppShell>
    </WifiGate>
  )
}
