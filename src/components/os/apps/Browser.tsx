// REDSEC v5.0.2 — Web Browser (tabs, google igu search, same-origin proxy,
// downloads: any direct file link is captured by the OS Download Manager and
// lands in the File Manager ▸ Downloads with live progress.
// Task 21: Records (history) button, Secret Tab launcher, bottom-right
// Customize button — chrome color + image wallpapers + live 4K video wallpapers.
// All app shortcuts were removed from the start page and toolbar by request.)
'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Ghost,
  Globe,
  History,
  Home as HomeIcon,
  Image as ImageIcon,
  Loader2,
  Palette,
  Paintbrush,
  Plus,
  RotateCw,
  Save,
  Search as SearchIcon,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import { AppShell, TBtn, Toolbar, WifiGate, useVoiceTyping } from './_shared'
import { useOS } from '@/lib/os/store'
import { isDirectFileUrl, useDownloads, fmtSpeed } from '@/lib/os/downloads'
import { pickColor, pickWallpaperMedia, useSkinUrl } from '@/lib/os/skin'

interface HistEntry {
  mode: Tab['mode']
  url: string
  query: string
  engine?: Engine
}

type Engine = 'google' | 'ddg' | 'bing'
const ENGINE_LABEL: Record<Engine, string> = { google: 'G', ddg: 'D', bing: 'B' }
const ENGINE_NEXT: Record<Engine, Engine> = { google: 'ddg', ddg: 'bing', bing: 'google' }

interface Tab {
  id: string
  title: string
  url: string // logical site url ('' for home)
  query: string // search query (search mode)
  mode: 'home' | 'search' | 'site'
  input: string // address bar text
  hist: HistEntry[]
  hi: number
  reload: number // cache-bust counter
  loading: boolean
  engine: Engine
  dlId?: string // set when this tab captured a file download
}

/* the OSStore type lags its real actions — narrow through unknown (types fixed upstream in integration) */
type OsActions = { openApp: (appId: string, args?: Record<string, unknown>, title?: string) => void }
function osActions(): OsActions {
  return useOS.getState() as unknown as OsActions
}

const MAX_TABS = 8
const FIRST_TAB_ID = 'tb1'

const DOT_COLORS = ['#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#f97316']

function hashColor(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return DOT_COLORS[Math.abs(h) % DOT_COLORS.length]
}

function isUrlLike(s: string): boolean {
  const t = s.trim()
  if (!t || /\s/.test(t)) return false
  if (/^https?:\/\//i.test(t)) return true
  if (/^localhost(:\d+)?(\/|$)/i.test(t)) return true
  return /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/i.test(t)
}

function normalizeUrl(s: string): string {
  const t = s.trim()
  return /^https?:\/\//i.test(t) ? t : `https://${t}`
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** domains that render fine directly inside an iframe (everything else goes via /api/proxy) */
function isDirectFrameable(url: string): boolean {
  try {
    const u = new URL(url)
    const h = u.hostname
    if (h.endsWith('wikipedia.org')) return true
    if (h.endsWith('google.com') && u.pathname.startsWith('/search') && u.searchParams.get('igu') === '1') return true
    if (h.endsWith('google.com') && u.pathname.startsWith('/maps') && u.searchParams.get('output') === 'embed') return true
    return false
  } catch {
    return false
  }
}

function frameSrcFor(t: Tab): string {
  if (t.mode === 'search') {
    const rf = t.reload ? `&__rf=${t.reload}` : ''
    if (t.engine === 'ddg') {
      return `/api/proxy?url=${encodeURIComponent(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(t.query)}`)}${t.reload ? `&__rf=${t.reload}` : ''}`
    }
    if (t.engine === 'bing') {
      return `https://www.bing.com/search?q=${encodeURIComponent(t.query)}&form=QBLH${rf}`
    }
    return `https://www.google.com/search?igu=1&q=${encodeURIComponent(t.query)}${rf}`
  }
  if (t.mode === 'site') {
    const base = isDirectFrameable(t.url) ? t.url : `/api/proxy?url=${encodeURIComponent(t.url)}`
    return t.reload ? `${base}${base.includes('?') ? '&' : '?'}__rf=${t.reload}` : base
  }
  return ''
}

function entryTitle(e: HistEntry): string {
  if (e.mode === 'site') return hostOf(e.url)
  if (e.mode === 'search') return e.query.length > 22 ? `${e.query.slice(0, 22)}…` : e.query
  return 'New Tab'
}

function newTab(id: string, initialQuery = ''): Tab {
  const t: Tab = {
    id,
    title: 'New Tab',
    url: '',
    query: '',
    mode: 'home',
    input: '',
    hist: [],
    hi: -1,
    reload: 0,
    loading: false,
    engine: 'google',
  }
  if (initialQuery) {
    const entry: HistEntry = { mode: 'search', url: '', query: initialQuery, engine: 'google' }
    return { ...t, mode: 'search', query: initialQuery, input: initialQuery, title: entryTitle(entry), hist: [entry], hi: 0, loading: true }
  }
  return t
}

function fmtBytes2(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

function fmtEta(s?: number): string {
  if (s === undefined || !Number.isFinite(s)) return ''
  if (s < 60) return `${Math.max(1, Math.round(s))}s left`
  if (s < 3600) return `${Math.round(s / 60)} min left`
  return `${Math.round(s / 3600)} h left`
}

/* ---------------- start page (no shortcuts — clean search-only by request) ---------------- */

function StartPage({ onSearch, tinted }: { onSearch: (q: string) => void; tinted: boolean }) {
  const [q, setQ] = useState('')
  const submit = () => {
    if (q.trim()) onSearch(q)
  }
  return (
    <div className={`os-scroll absolute inset-0 z-10 flex flex-col items-center overflow-y-auto px-6 py-10 ${tinted ? '' : 'bg-[#0e1320]'}`}>
      <div className="mt-14 mb-1 text-[34px] font-bold tracking-tight text-slate-100 drop-shadow-lg">
        RED<span className="text-rose-400">SEC</span>
      </div>
      <div className="mb-8 text-xs uppercase tracking-[0.3em] text-slate-400 drop-shadow">Start Page</div>
      <div className="flex w-full max-w-xl items-center gap-2">
        <div className="relative flex-1">
          <SearchIcon className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="Search Google or type a URL"
            className="h-12 w-full rounded-full border border-white/15 bg-black/45 pr-4 pl-10 text-sm text-slate-100 shadow-lg backdrop-blur placeholder:text-slate-400 focus:border-sky-500/60 focus:ring-2 focus:ring-sky-500/25 focus:outline-none"
          />
        </div>
        <button
          onClick={submit}
          className="h-12 rounded-full bg-sky-600 px-6 text-sm font-medium text-white shadow-lg transition-colors hover:bg-sky-500"
        >
          Search
        </button>
      </div>
      <div className="mt-auto pt-10 text-[11px] text-slate-400 drop-shadow">
        Sites are loaded through the built-in REDSEC proxy — links keep working inside the OS.
      </div>
    </div>
  )
}

/* ---------------- download card (replaces the page while a file downloads) ---------------- */

function DownloadCard({ dlId, onOpenPanel, onContinue }: { dlId: string; onOpenPanel: () => void; onContinue: () => void }) {
  const item = useDownloads((s) => s.items.find((x) => x.id === dlId))
  const openApp = useOS((s) => s.openApp)
  if (!item) return null
  const pct = item.total > 0 ? Math.min(100, Math.round((item.received / item.total) * 100)) : null
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0e1320] p-6">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#141928] p-5 text-center shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/15 ring-1 ring-sky-400/30">
          {item.status === 'done' ? (
            <CheckCircle2 className="h-7 w-7 text-sky-400" />
          ) : (
            <Download className={`h-7 w-7 text-sky-300 ${item.status === 'active' ? 'animate-bounce' : ''}`} />
          )}
        </div>
        <div className="mt-3 truncate text-sm font-semibold text-slate-100">{item.name}</div>
        <div className="truncate text-[11px] text-slate-500">{item.url}</div>

        <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
          {pct !== null ? (
            <div
              className={`h-full rounded-full transition-all ${item.status === 'done' ? 'bg-sky-400' : 'bg-gradient-to-r from-sky-500 to-lime-400'}`}
              style={{ width: `${item.status === 'done' ? 100 : pct}%` }}
            />
          ) : (
            <div className="h-full w-1/3 animate-pulse rounded-full bg-sky-500/70" />
          )}
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
          <span>
            {item.status === 'done'
              ? `${fmtBytes2(item.received)} · saved`
              : `${fmtBytes2(item.received)}${item.total ? ` / ${fmtBytes2(item.total)}` : ''} · ${fmtSpeed(item.speed)}`}
          </span>
          <span>
            {item.status === 'done'
              ? 'File Manager ▸ Downloads'
              : item.status === 'error'
                ? 'failed'
                : fmtEta(item.etaSec)}
          </span>
        </div>
        {item.status === 'error' && <div className="mt-2 text-[11px] text-rose-300">{item.error}</div>}

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => openApp('filemanager', { folder: 'downloads' })}
            className="flex h-8 items-center gap-1.5 rounded-md bg-sky-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-sky-500"
          >
            <FolderOpen className="h-3.5 w-3.5" /> Open File Manager
          </button>
          <button
            type="button"
            onClick={onOpenPanel}
            className="flex h-8 items-center gap-1.5 rounded-md bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" /> All downloads
          </button>
          {item.status === 'done' && (
            <button
              type="button"
              onClick={onContinue}
              className="flex h-8 items-center gap-1.5 rounded-md bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10"
            >
              <Globe className="h-3.5 w-3.5" /> Continue browsing
            </button>
          )}
        </div>
        <div className="mt-3 text-[10px] text-slate-500">Downloads land in the OS File Manager automatically — where they were downloaded, with live progress.</div>
      </div>
    </div>
  )
}

/* ---------------- downloads panel ---------------- */

function DownloadsPanel({ onClose }: { onClose: () => void }) {
  const items = useDownloads((s) => s.items)
  const openApp = useOS((s) => s.openApp)
  const [url, setUrl] = useState('')

  const start = (raw: string) => {
    const t = raw.trim()
    if (!t) return
    const u = /^https?:\/\//i.test(t) ? t : `https://${t}`
    /* Task 36 — ANY link converts into a REAL, workable file (page → .html,
       media/zip/pdf keep their real types) via /api/linkfile */
    useDownloads.getState().start({ url: u, origin: 'browser', convert: true })
    setUrl('')
  }

  const activeCount = items.filter((i) => i.status === 'active').length

  return (
    <div className="absolute right-2 top-2 z-40 flex max-h-[calc(100%-1rem)] w-[320px] flex-col overflow-hidden rounded-xl border border-white/12 bg-[#141928]/[0.98] shadow-2xl backdrop-blur">
      <div className="flex flex-none items-center gap-2 border-b border-white/10 px-3 py-2.5">
        <Download className="h-4 w-4 text-sky-400" />
        <div className="min-w-0 flex-1 text-xs font-semibold text-slate-100">
          Downloads {activeCount > 0 && <span className="ml-1 rounded-full bg-sky-500/20 px-1.5 text-[10px] text-sky-300">{activeCount} active</span>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close downloads" className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-slate-100">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Task 36 — paste-a-link converter: any link becomes a real file */}
      <div className="flex flex-none items-center gap-1.5 border-b border-white/10 px-3 py-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && start(url)}
          placeholder="Convert any link into a real file…"
          aria-label="Convert a link into a real file"
          className="h-8 min-w-0 flex-1 rounded-md border border-white/10 bg-white/[0.05] px-2.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => start(url)}
          disabled={!url.trim()}
          className="flex h-8 flex-none items-center gap-1 rounded-md bg-sky-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-40"
        >
          <Zap className="h-3 w-3" /> Convert
        </button>
      </div>

      <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-2">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-3 py-8 text-center">
            <Download className="h-7 w-7 text-slate-600" />
            <div className="text-xs text-slate-400">No downloads yet</div>
            <div className="text-[10.5px] leading-relaxed text-slate-500">
              Paste any link above — a page becomes a workable .html file, a media/zip/pdf link keeps its real type. Everything lands in the OS File Manager, ready to open.
            </div>
          </div>
        ) : (
          items.map((it) => {
            const pct = it.total > 0 ? Math.min(100, Math.round((it.received / it.total) * 100)) : null
            return (
              <div key={it.id} className="mb-1.5 rounded-lg border border-white/8 bg-white/[0.03] p-2">
                <div className="flex items-center gap-1.5">
                  {it.status === 'active' ? (
                    <Loader2 className="h-3.5 w-3.5 flex-none animate-spin text-sky-400" />
                  ) : it.status === 'done' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 flex-none text-sky-400" />
                  ) : it.status === 'error' ? (
                    <span className="flex h-3.5 w-3.5 flex-none items-center justify-center text-[10px] text-rose-400">!</span>
                  ) : (
                    <X className="h-3.5 w-3.5 flex-none text-slate-500" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-slate-200" title={it.name}>
                    {it.name}
                    {it.convert && <span className="ml-1 rounded bg-sky-500/15 px-1 py-px text-[8.5px] font-bold text-sky-300">real file</span>}
                  </span>
                  <span className="flex-none text-[10px] text-slate-500">
                    {it.status === 'done' ? fmtBytes2(it.received) : it.status === 'active' ? fmtSpeed(it.speed) : ''}
                  </span>
                  {it.status === 'active' && (
                    <button type="button" onClick={() => useDownloads.getState().cancel(it.id)} title="Cancel" aria-label={`Cancel ${it.name}`} className="flex h-5 w-5 flex-none items-center justify-center rounded text-slate-500 hover:bg-rose-500/15 hover:text-rose-300">
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  {(it.status === 'error' || it.status === 'cancelled') && (
                    <button type="button" onClick={() => useDownloads.getState().retry(it.id)} title="Retry" aria-label={`Retry ${it.name}`} className="flex h-5 flex-none items-center rounded px-1 text-[10px] font-medium text-sky-300 hover:bg-sky-500/15">
                      Retry
                    </button>
                  )}
                  {(it.status === 'done' || it.status === 'error' || it.status === 'cancelled') && (
                    <button type="button" onClick={() => useDownloads.getState().remove(it.id)} title="Remove from list" aria-label={`Remove ${it.name}`} className="flex h-5 w-5 flex-none items-center justify-center rounded text-slate-500 hover:bg-white/10">
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
                {it.status === 'active' && (
                  <>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                      {pct !== null ? (
                        <div className="h-full rounded-full bg-gradient-to-r from-sky-500 to-lime-400 transition-all" style={{ width: `${pct}%` }} />
                      ) : (
                        <div className="h-full w-1/3 animate-pulse rounded-full bg-sky-500/70" />
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                      <span>
                        {fmtBytes2(it.received)}
                        {it.total ? ` / ${fmtBytes2(it.total)}` : ''} · {pct !== null ? `${pct}%` : 'unknown size'}
                      </span>
                      <span>{fmtEta(it.etaSec)}</span>
                    </div>
                  </>
                )}
                {it.status === 'done' && it.fileId && (
                  <button
                    type="button"
                    onClick={() => openApp('filemanager', { folder: 'downloads' })}
                    className="mt-1 flex items-center gap-1 text-[10px] font-medium text-sky-300 hover:underline"
                  >
                    <FolderOpen className="h-3 w-3" /> Show in File Manager ▸ Downloads
                  </button>
                )}
                {it.status === 'error' && it.error && <div className="mt-1 truncate text-[10px] text-rose-300/80" title={it.error}>{it.error}</div>}
              </div>
            )
          })
        )}
      </div>

      <div className="flex flex-none items-center justify-between border-t border-white/10 px-3 py-1.5">
        <span className="text-[9.5px] text-slate-500">Files save to File Manager ▸ Downloads automatically</span>
        <button type="button" onClick={() => useDownloads.getState().clearFinished()} className="text-[10px] font-medium text-slate-400 hover:text-sky-300">
          Clear finished
        </button>
      </div>
    </div>
  )
}

/* ---------------- Records panel (browser history — Secret Tabs never land here) ---------------- */

function RecordsPanel({ onClose }: { onClose: () => void }) {
  const history = useOS((s) => s.browserHistory)
  const clearBrowserHistory = useOS((s) => s.clearBrowserHistory)
  const notify = useOS((s) => s.notify)
  const [, force] = useState(0)
  const fmtT = (at: number) => {
    const d = new Date(at)
    return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
  }
  return (
    <div className="absolute right-2 top-2 z-40 flex max-h-[calc(100%-1rem)] w-[340px] flex-col overflow-hidden rounded-xl border border-white/12 bg-[#141928]/[0.98] shadow-2xl backdrop-blur">
      <div className="flex flex-none items-center gap-2 border-b border-white/10 px-3 py-2.5">
        <History className="h-4 w-4 text-sky-400" />
        <div className="min-w-0 flex-1 text-xs font-semibold text-slate-100">
          Records {history.length > 0 && <span className="ml-1 rounded-full bg-white/10 px-1.5 text-[10px] text-slate-400">{history.length}</span>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close records" className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-slate-100">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-2">
        {history.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-3 py-8 text-center">
            <History className="h-7 w-7 text-slate-600" />
            <div className="text-xs text-slate-400">No records yet</div>
            <div className="text-[10.5px] leading-relaxed text-slate-500">
              Sites and searches from this browser will appear here. Secret Tab windows never leave a trace.
            </div>
          </div>
        ) : (
          history.map((h, i) => (
            <button
              key={`${h.at}:${i}`}
              type="button"
              onClick={() => {
                if (h.mode === 'site') osActions().openApp('browser', { url: h.url })
                else osActions().openApp('browser', { search: h.query })
                force((n) => n + 1)
              }}
              className="mb-1 flex w-full items-center gap-2 rounded-lg border border-white/8 bg-white/[0.03] p-2 text-left transition-colors hover:bg-white/[0.07]"
            >
              <span className="flex h-6 w-6 flex-none items-center justify-center rounded-md bg-white/[0.06]">
                {h.mode === 'search' ? <SearchIcon className="h-3 w-3 text-slate-400" /> : <Globe className="h-3 w-3 text-slate-400" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11.5px] font-medium text-slate-200">{h.mode === 'site' ? h.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : h.query}</span>
                <span className="block text-[9.5px] text-slate-500">{h.mode === 'site' ? 'site visit' : 'search'} · {fmtT(h.at)}</span>
              </span>
            </button>
          ))
        )}
      </div>
      <div className="flex flex-none items-center justify-between border-t border-white/10 px-3 py-1.5">
        <span className="text-[9.5px] text-slate-500">Stored on this device only</span>
        <button
          type="button"
          onClick={() => {
            clearBrowserHistory()
            notify({ title: 'Records cleared', body: 'Browser history is empty now', kind: 'success' })
          }}
          className="flex items-center gap-1 text-[10px] font-medium text-slate-400 hover:text-rose-300"
        >
          <Trash2 className="h-3 w-3" /> Clear all records
        </button>
      </div>
    </div>
  )
}

/* ---------------- Customize panel — color, wallpaper image, live 4K video wallpaper ---------------- */

function CustomizePanel({ onClose }: { onClose: () => void }) {
  const browserBgColor = useOS((s) => s.browserBgColor)
  const browserWallpaperId = useOS((s) => s.browserWallpaperId)
  const browserWallpaperVideo = useOS((s) => s.browserWallpaperVideo)
  const set = useOS((s) => s.set)
  const notify = useOS((s) => s.notify)
  const wallUrl = useSkinUrl(browserWallpaperId || null)

  const applyWall = (w: { nodeId: string; name: string; isVideo: boolean }) => {
    set({ browserWallpaperId: w.nodeId, browserWallpaperVideo: w.isVideo })
    notify({ title: w.isVideo ? 'Live video wallpaper applied' : 'Wallpaper applied', body: w.name, kind: 'success', emoji: w.isVideo ? '🎬' : '🖼️' })
  }

  return (
    <div className="absolute right-3 bottom-14 z-40 flex w-[320px] flex-col overflow-hidden rounded-xl border border-white/12 bg-[#141928]/[0.98] shadow-2xl backdrop-blur">
      <div className="flex flex-none items-center gap-2 border-b border-white/10 px-3 py-2.5">
        <Paintbrush className="h-4 w-4 text-sky-400" />
        <div className="flex-1 text-xs font-semibold text-slate-100">Customize browser</div>
        <button type="button" onClick={onClose} aria-label="Close customize" className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-slate-100">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-3 p-3">
        {/* color */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
            <Palette className="h-3.5 w-3.5 text-slate-400" /> Chrome color
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => pickColor((hex) => set({ browserBgColor: hex }), browserBgColor || '#161b28')}
              className="flex h-8 flex-1 items-center gap-2 rounded-md border border-white/10 bg-white/[0.04] px-2.5 text-[11px] text-slate-200 hover:bg-white/[0.08]"
            >
              <span className="h-4 w-4 rounded border border-white/20" style={{ background: browserBgColor || '#161b28' }} />
              {browserBgColor || 'Default'}
            </button>
            {browserBgColor && (
              <button type="button" onClick={() => set({ browserBgColor: '' })} className="flex h-8 items-center rounded-md border border-white/10 px-2 text-[10px] text-slate-400 hover:text-white" title="Reset color">
                Reset
              </button>
            )}
          </div>
        </div>

        {/* image wallpaper */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
            <ImageIcon className="h-3.5 w-3.5 text-slate-400" /> Wallpaper image
          </div>
          <button
            type="button"
            onClick={() => pickWallpaperMedia(applyWall, (m) => notify({ title: 'Could not apply', body: m, kind: 'error' }), { imageOnly: true })}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] text-[11px] text-slate-200 hover:bg-white/[0.08]"
          >
            <ImageIcon className="h-3.5 w-3.5" /> Choose image…
          </button>
        </div>

        {/* video wallpaper */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
            <Film className="h-3.5 w-3.5 text-slate-400" /> Live video wallpaper
            <span className="rounded bg-sky-500/15 px-1 text-[9px] font-bold text-sky-300">4K</span>
          </div>
          <button
            type="button"
            onClick={() => pickWallpaperMedia(applyWall, (m) => notify({ title: 'Could not apply', body: m, kind: 'error' }), { videoOnly: true })}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] text-[11px] text-slate-200 hover:bg-white/[0.08]"
          >
            <Film className="h-3.5 w-3.5" /> Choose video…
          </button>
          <div className="mt-1 text-[9.5px] leading-relaxed text-slate-500">Any resolution — 4K/8K supported. Plays muted on a loop behind the start page.</div>
        </div>

        {/* current wallpaper preview */}
        {browserWallpaperId && (
          <div className="rounded-lg border border-white/10 p-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[10px] font-medium text-slate-400">Current wallpaper</span>
              <button
                type="button"
                onClick={() => {
                  set({ browserWallpaperId: '', browserWallpaperVideo: false })
                  notify({ title: 'Wallpaper removed', kind: 'success' })
                }}
                className="text-[10px] font-medium text-slate-400 hover:text-rose-300"
              >
                Remove
              </button>
            </div>
            <div className="relative aspect-video overflow-hidden rounded-md bg-black/50">
              {wallUrl && browserWallpaperVideo ? (
                <video
                  src={wallUrl}
                  autoPlay
                  loop
                  playsInline
                  data-os-wall="1"
                  ref={(el) => {
                    if (el) el.muted = true
                  }}
                  className="h-full w-full object-cover"
                />
              ) : wallUrl ? (
                <img src={wallUrl} alt="Browser wallpaper" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-[10px] text-slate-500">loading…</div>
              )}
              {browserWallpaperVideo && (
                <span className="absolute left-1 top-1 rounded bg-black/70 px-1 py-0.5 text-[8px] font-bold uppercase tracking-wider text-sky-300">live</span>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-none items-center gap-1.5 border-t border-white/10 px-3 py-1.5">
        <span className="text-[9.5px] text-slate-500">Saved to this profile — survives reboots</span>
      </div>
    </div>
  )
}

/* ---------------- browser ---------------- */

export default function Browser({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const firstTabId = FIRST_TAB_ID
  const initialSearch = typeof args?.search === 'string' ? args.search : ''
  const initialUrl = typeof args?.url === 'string' ? args.url : ''
  const forceDownload = args?.download === true
  const [tabs, setTabs] = useState<Tab[]>(() => [newTab(firstTabId, initialSearch)])
  const [activeId, setActiveId] = useState<string>(firstTabId)
  const [panelOpen, setPanelOpen] = useState(false)
  const [recordsOpen, setRecordsOpen] = useState(false)
  const [custOpen, setCustOpen] = useState(false)
  const browserBgColor = useOS((s) => s.browserBgColor)
  const browserWallpaperId = useOS((s) => s.browserWallpaperId)
  const browserWallpaperVideo = useOS((s) => s.browserWallpaperVideo)
  const pushBrowserHistory = useOS((s) => s.pushBrowserHistory)
  const wallUrl = useSkinUrl(browserWallpaperId || null)
  const chromeStyle = browserBgColor ? { background: browserBgColor } : undefined
  const dlItems = useDownloads((s) => s.items)
  const activeDlCount = dlItems.filter((i) => i.status === 'active').length

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0]

  const patchTab = (id: string, patch: Partial<Tab>) =>
    setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)))

  /* capture a direct file link → OS Download Manager (lands in File Manager) */
  const captureDownload = (url: string) => {
    const id = useDownloads.getState().start({ url, origin: 'browser' })
    setTabs((ts) =>
      ts.map((t) => (t.id === activeId ? { ...t, dlId: id, loading: false, mode: 'site', url, input: url, title: 'Downloading…' } : t)),
    )
  }

  /* Task 36 — convert the current page / a pasted link into a REAL file */
  const convertToRealFile = (raw: string) => {
    const t = raw.trim()
    if (!t || !isUrlLike(t)) {
      useOS.getState().notify({ title: 'Enter a link first', body: 'Type or open a web address, then press Save page as file.', kind: 'warn', emoji: '🔗' })
      return
    }
    const url = normalizeUrl(t)
    const id = useDownloads.getState().start({ url, origin: 'browser', convert: true })
    setTabs((ts) => ts.map((x) => (x.id === activeId ? { ...x, dlId: id, loading: false, title: 'Converting…' } : x)))
  }

  /* navigation core */
  const navigateTo = (rawInput: string, forceSearch = false) => {
    const raw = rawInput.trim()
    if (!raw) return
    if (!forceSearch && isUrlLike(raw)) {
      const url = normalizeUrl(raw)
      if (forceDownload || isDirectFileUrl(url)) {
        captureDownload(url)
        return
      }
    }
    const entry: HistEntry =
      !forceSearch && isUrlLike(raw)
        ? { mode: 'site', url: normalizeUrl(raw), query: '' }
        : { mode: 'search', url: '', query: raw }
    /* Records — every normal visit lands in the persisted history (Secret Tab has its own app and never calls this) */
    pushBrowserHistory({ url: entry.url, query: entry.query, mode: entry.mode === 'site' ? 'site' : 'search', at: Date.now() })
    setTabs((ts) =>
      ts.map((t) => {
        if (t.id !== activeId) return t
        const hist = [...t.hist.slice(0, t.hi + 1), entry]
        return {
          ...t,
          mode: entry.mode,
          url: entry.url,
          query: entry.query,
          input: entry.mode === 'search' ? entry.query : entry.url,
          title: entryTitle(entry),
          hist,
          hi: hist.length - 1,
          loading: true,
        }
      })
    )
  }


  /* deep link support: openApp('browser', { url }) / { url, download: true } */
  const bootedRef = useRef(false)
  useEffect(() => {
    if (bootedRef.current) return
    bootedRef.current = true
    if (initialUrl && isUrlLike(initialUrl)) {
      const url = normalizeUrl(initialUrl)
      const t = window.setTimeout(() => {
        if (forceDownload || isDirectFileUrl(url)) captureDownload(url)
        else navigateTo(url)
      }, 0)
      return () => window.clearTimeout(t)
    }
  }, [])

  const goHome = () =>
    setTabs((ts) =>
      ts.map((t) => {
        if (t.id !== activeId) return t
        const hist = [...t.hist.slice(0, t.hi + 1), { mode: 'home' as const, url: '', query: '' }]
        return { ...t, mode: 'home', url: '', query: '', input: '', title: 'New Tab', hist, hi: hist.length - 1, loading: false }
      })
    )

  const jumpHist = (delta: number) => {
    const t = active
    const next = t.hi + delta
    if (next < 0 || next >= t.hist.length) return
    const e = t.hist[next]
    patchTab(t.id, {
      hi: next,
      mode: e.mode,
      url: e.url,
      query: e.query,
      input: e.mode === 'search' ? e.query : e.url,
      title: entryTitle(e),
      loading: e.mode !== 'home',
      reload: t.reload + 1,
    })
  }

  const refresh = () => patchTab(active.id, { reload: active.reload + 1, loading: active.mode !== 'home' })

  /* cycle search engine; re-run current search with the new engine */
  const cycleEngine = () => {
    const next = ENGINE_NEXT[active.engine || 'google'] || 'ddg'
    setTabs((ts) =>
      ts.map((t) =>
        t.id === activeId
          ? {
              ...t,
              engine: next,
              ...(t.mode === 'search'
                ? {
                    hist: t.hist.map((h, i) => (i === t.hi ? { ...h, engine: next } : h)),
                    reload: t.reload + 1,
                    loading: true,
                  }
                : {}),
            }
          : t
      )
    )
  }

  const addTab = () => {
    if (tabs.length >= MAX_TABS) return
    const id = `tb${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    setTabs((ts) => [...ts, newTab(id)])
    setActiveId(id)
  }

  const closeTab = (id: string) => {
    if (tabs.length === 1) {
      const fresh = newTab(firstTabId)
      setTabs([fresh])
      setActiveId(firstTabId)
      return
    }
    const idx = tabs.findIndex((t) => t.id === id)
    const rest = tabs.filter((t) => t.id !== id)
    setTabs(rest)
    if (id === activeId) {
      const fallback = rest[Math.min(idx, rest.length - 1)]
      if (fallback) setActiveId(fallback.id)
    }
  }

  /* voice typing → address bar */
  const voiceTarget = useRef<HTMLInputElement | null>(null)
  const onVoice = useMemo(
    () => (text: string) => {
      setTabs((ts) =>
        ts.map((t) => (t.id === activeId ? { ...t, input: t.input ? `${t.input} ${text}` : text } : t))
      )
      voiceTarget.current?.focus()
    },
    [activeId]
  )
  useVoiceTyping(onVoice)

  const viaProxy = active.mode === 'site' && !isDirectFrameable(active.url)
  const proxyBadge = viaProxy ? 'via proxy' : 'direct'

  return (
    <WifiGate app="FasterNet">
      <AppShell>
        {/* tab strip */}
        <div style={chromeStyle} className="flex flex-none items-center gap-1 border-b border-white/10 bg-[#121724] px-2 pt-1.5 pb-1">
          <div className="os-scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {tabs.map((t) => {
              const isActive = t.id === activeId
              return (
                <div
                  key={t.id}
                  onClick={() => setActiveId(t.id)}
                  role="tab"
                  aria-selected={isActive}
                  className={`group flex h-9 min-w-[110px] max-w-[190px] cursor-pointer items-center gap-2 rounded-t-lg border-t border-x px-2.5 text-xs transition-colors ${
                    isActive
                      ? 'border-white/10 bg-[#161b28] text-slate-100'
                      : 'border-transparent bg-white/[0.03] text-slate-400 hover:bg-white/[0.07]'
                  }`}
                >
                  <span
                    className="h-2 w-2 flex-none rounded-full"
                    style={{ backgroundColor: hashColor(t.mode === 'site' ? hostOf(t.url) : t.title || t.id) }}
                  />
                  <span className="min-w-0 flex-1 truncate">{t.mode === 'home' ? 'New Tab' : t.title}</span>
                  <button
                    type="button"
                    aria-label="Close tab"
                    onClick={(e) => {
                      e.stopPropagation()
                      closeTab(t.id)
                    }}
                    className="flex h-5 w-5 flex-none items-center justify-center rounded text-slate-500 hover:bg-white/10 hover:text-slate-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )
            })}
            <button
              type="button"
              title={tabs.length >= MAX_TABS ? 'Maximum 8 tabs' : 'New tab'}
              disabled={tabs.length >= MAX_TABS}
              onClick={addTab}
              className="flex h-8 w-8 flex-none items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* toolbar */}
        <Toolbar style={chromeStyle}>
          <TBtn title="Back" disabled={active.hi <= 0} onClick={() => jumpHist(-1)}>
            <ArrowLeft className="h-4 w-4" />
          </TBtn>
          <TBtn title="Forward" disabled={active.hi >= active.hist.length - 1} onClick={() => jumpHist(1)}>
            <ArrowRight className="h-4 w-4" />
          </TBtn>
          <TBtn title="Refresh" onClick={refresh}>
            <RotateCw className={`h-4 w-4 ${active.loading ? 'animate-spin' : ''}`} />
          </TBtn>
          <TBtn title="Home" onClick={goHome}>
            <HomeIcon className="h-4 w-4" />
          </TBtn>
          <div className="relative mx-1 min-w-0 flex-1">
            <Globe className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              ref={voiceTarget}
              value={active.input}
              onChange={(e) => patchTab(active.id, { input: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') navigateTo(active.input)
              }}
              placeholder="Search Google or enter address"
              spellCheck={false}
              className="h-9 w-full rounded-full border border-white/10 bg-[#0e1320] pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500/60 focus:ring-2 focus:ring-sky-500/25 focus:outline-none"
            />
          </div>
          <TBtn title="Search engine — click to switch (Google → DuckDuckGo → Bing)" onClick={() => cycleEngine()}>
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-500/20 text-[10px] font-bold text-sky-300">
              {ENGINE_LABEL[active.engine]}
            </span>
          </TBtn>
          <TBtn title="Search" onClick={() => navigateTo(active.input, true)}>
            <SearchIcon className="h-4 w-4" />
          </TBtn>
          <TBtn title="Go" onClick={() => navigateTo(active.input)}>
            <Zap className="h-4 w-4" />
          </TBtn>
          <TBtn title="Save page as file — converts this page / link into a real workable file in the File Manager" onClick={() => convertToRealFile(active.mode === 'site' ? active.url : active.input)}>
            <Save className="h-4 w-4" />
          </TBtn>
          <TBtn
            title="Downloads — files save to File Manager ▸ Downloads automatically"
            onClick={() => setPanelOpen((v) => !v)}
          >
            <span className="relative flex items-center">
              <Download className="h-4 w-4" />
              {activeDlCount > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-sky-500 px-0.5 text-[8.5px] font-bold text-white">
                  {activeDlCount}
                </span>
              )}
            </span>
            {activeDlCount > 0 && <span className="hidden text-[10px] font-medium text-sky-300 sm:inline">Downloading…</span>}
          </TBtn>
          <TBtn title="Records — browsing history (Secret Tabs never appear here)" onClick={() => setRecordsOpen((v) => !v)}>
            <span className="relative flex items-center">
              <History className="h-4 w-4" />
            </span>
          </TBtn>
          <TBtn title="Secret Tab — open a zero-history window on a black screen" onClick={() => osActions().openApp('secret')}>
            <Ghost className="h-4 w-4" />
          </TBtn>
          <span
            title={proxyBadge}
            className="ml-1 hidden items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] text-slate-400 sm:flex"
          >
            {viaProxy ? <ShieldCheck className="h-3 w-3 text-sky-400" /> : <Zap className="h-3 w-3 text-amber-300" />}
            {proxyBadge}
          </span>
        </Toolbar>

        {/* bookmarks quick row removed — app shortcuts retired in Task 21 */}

        {/* content */}
        <div className="relative min-h-0 flex-1 overflow-hidden bg-[#0e1320]">
          {/* browser wallpaper layer — image or live 4K video (Task 21) */}
          {wallUrl && browserWallpaperVideo && (
            <video
              key={wallUrl}
              src={wallUrl}
              autoPlay
              loop
              playsInline
              data-os-wall="1"
              ref={(el) => {
                if (el) el.muted = true /* React muted prop quirk — force property */
              }}
              className="os-uninvert pointer-events-none absolute inset-0 z-0 h-full w-full object-cover"
            />
          )}
          {wallUrl && !browserWallpaperVideo && (
            <div
              className="os-uninvert pointer-events-none absolute inset-0 z-0 bg-cover bg-center"
              style={{ backgroundImage: `url(${wallUrl})` }}
            />
          )}
          {wallUrl && <div className="pointer-events-none absolute inset-0 z-0 bg-black/25" />}
          {active.loading && (
            <div className="absolute top-0 right-0 left-0 z-30 h-0.5 overflow-hidden bg-sky-400/20">
              <div className="h-full w-1/3 animate-pulse bg-sky-400" />
            </div>
          )}

          {active.mode === 'home' && (
            <StartPage
              onSearch={(q) => navigateTo(q, true)}
              tinted={!!wallUrl || !!browserBgColor}
            />
          )}

          {tabs.map((t) =>
            t.mode === 'home' || t.dlId ? null : (
              <iframe
                key={`${t.id}:${t.reload}`}
                src={frameSrcFor(t)}
                title={t.mode === 'search' ? `Search: ${t.query}` : t.url}
                className={`absolute inset-0 h-full w-full border-0 bg-white ${t.id === activeId ? 'visible z-10' : 'invisible z-0'}`}
                allow="fullscreen; autoplay; clipboard-write; camera; microphone"
                referrerPolicy="no-referrer-when-downgrade"
                onLoad={() => patchTab(t.id, { loading: false })}
              />
            )
          )}

          {active.dlId && (
            <DownloadCard
              dlId={active.dlId}
              onOpenPanel={() => setPanelOpen(true)}
              onContinue={() => patchTab(active.id, { dlId: undefined, mode: 'home', url: '', input: '', title: 'New Tab', loading: false })}
            />
          )}

          {active.loading && active.mode !== 'home' && !active.dlId && (
            <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-[#161b28]/95 px-4 py-2 text-xs text-slate-300 shadow-lg">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
              Loading {active.mode === 'search' ? `“${active.query}”` : hostOf(active.url)}…
            </div>
          )}

          {panelOpen && <DownloadsPanel onClose={() => setPanelOpen(false)} />}
          {recordsOpen && <RecordsPanel onClose={() => setRecordsOpen(false)} />}
          {custOpen && <CustomizePanel onClose={() => setCustOpen(false)} />}

          {/* Customize — bottom-right corner button (Task 21) */}
          <button
            type="button"
            title="Customize — color, wallpaper image, live 4K video wallpaper"
            aria-label="Customize browser"
            onClick={() => setCustOpen((v) => !v)}
            className="absolute right-3 bottom-3 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-[#161b28]/90 text-sky-300 shadow-2xl backdrop-blur transition-all hover:scale-105 hover:border-sky-400/50 hover:text-sky-200 active:scale-95"
          >
            <Paintbrush className="h-5 w-5" />
          </button>
        </div>
      </AppShell>
    </WifiGate>
  )
}
