// REDSEC v7.0 — Mirror TV (NetMirror smart-failover + YallaShots Live TV frames
//                + user-uploaded entertainment options saved FOREVER)
// NetMirror rotates domains constantly (net27.cc → net79.cc …). We probe a
// candidate list on open, remember the winner, and watchdog the iframe so a
// dead mirror can never leave a blank screen again.
//
// Entertainment options: the user can UPLOAD ANY entertainment link (movie
// site, series page, live TV, sports stream, music radio, anime, cartoon,
// direct mp4/m3u8 video…). Every link is stored on the InterCore server DB,
// so it is SAVED FOREVER (a factory reset only wipes localStorage + the
// virtual FS — the DB is never touched) and DISTRIBUTED to every device:
// upload on the desktop, instantly available on the phone.
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ExternalLink, Home, Loader2, MonitorPlay, Music2, Plus, RotateCw, ShieldCheck, Trash2,
} from 'lucide-react'
import { AppShell, TBtn, Toolbar, WifiGate } from './_shared'
import AppErrorBoundary from '../AppErrorBoundary'
import { useOS } from '@/lib/os/store'

interface MirrorFrame {
  id: string
  name: string
  /** ordered candidates — first reachable one wins */
  mirrors: string[]
  emoji: string
  desc: string
}

const FRAMES: MirrorFrame[] = [
  {
    id: 'netmirror',
    name: 'NetMirror',
    mirrors: ['https://net79.cc/', 'https://net27.cc/', 'https://netmirror.cc/'],
    emoji: '🎬',
    desc: 'Movies & series streaming — auto-switching mirrors',
  },
  {
    id: 'yallashots',
    name: 'YallaShots Live TV',
    mirrors: ['https://www.yallashots.top/'],
    emoji: '⚽',
    desc: 'Live sports TV channels',
  },
]

/* ---------- entertainment option categories ---------- */
type CategoryId =
  | 'all' | 'movies' | 'series' | 'live' | 'sports'
  | 'music' | 'anime' | 'cartoon' | 'video' | 'other'

const CATEGORIES: { id: CategoryId; label: string; emoji: string }[] = [
  { id: 'all', label: 'All', emoji: '✨' },
  { id: 'movies', label: 'Movies', emoji: '🎬' },
  { id: 'series', label: 'Series', emoji: '📺' },
  { id: 'live', label: 'Live TV', emoji: '📡' },
  { id: 'sports', label: 'Sports', emoji: '⚽' },
  { id: 'music', label: 'Music', emoji: '🎵' },
  { id: 'anime', label: 'Anime', emoji: '🌸' },
  { id: 'cartoon', label: 'Cartoon', emoji: '🧸' },
  { id: 'video', label: 'Videos', emoji: '📼' },
  { id: 'other', label: 'Other', emoji: '🌐' },
]

const catMeta = (id: string) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1]

/* ---------- server-backed entertainment link row ---------- */
export interface MirrorLinkRow {
  id: string
  name: string
  url: string
  category: string
  kind: string // site | video | audio
  desc: string
  createdAt: string
}

const LINKS_CACHE = 'redsec5.mirror.links'
/** offline save queue — a link added while the server is unreachable is kept
 *  here FOREVER and auto-syncs the next time Mirror TV opens (never lost) */
const PENDING_KEY = 'redsec5.mirror.pending'

interface PendingMirrorLink extends MirrorLinkRow {
  pending: true
}

function cacheLinks(links: MirrorLinkRow[]) {
  try {
    localStorage.setItem(LINKS_CACHE, JSON.stringify(links))
  } catch {
    /* private mode — fine */
  }
}
function readCache(): MirrorLinkRow[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LINKS_CACHE) || '[]')
    return Array.isArray(raw) ? (raw as MirrorLinkRow[]) : []
  } catch {
    return []
  }
}

function readPending(): PendingMirrorLink[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter(
      (x): x is PendingMirrorLink =>
        !!x && typeof x === 'object' && typeof (x as PendingMirrorLink).name === 'string' && typeof (x as PendingMirrorLink).url === 'string',
    )
  } catch {
    return []
  }
}

function writePending(rows: PendingMirrorLink[]): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(rows))
  } catch {
    /* private mode — in-memory only */
  }
}

/** guess the player kind from the url — same rule as the server */
function guessKind(url: string): 'video' | 'audio' | 'site' {
  const u = url.toLowerCase().split('?')[0]
  if (/\.(mp3|m4a|aac|ogg|opus|wav)$/.test(u)) return 'audio'
  if (/\.(mp4|webm|mkv|mov|m3u8|mpd|ts)$/.test(u)) return 'video'
  return 'site'
}

const KIND_BADGE: Record<string, { label: string; cls: string }> = {
  site: { label: 'PAGE', cls: 'bg-sky-500/15 text-sky-300' },
  video: { label: 'VIDEO', cls: 'bg-emerald-500/15 text-emerald-300' },
  audio: { label: 'AUDIO', cls: 'bg-amber-500/15 text-amber-300' },
}

const WATCHDOG_MS = 15_000
const PROBE_MS = 7_000
const MEM_KEY = 'redsec5.mirror.pick'

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** no-cors fetch: resolves when the network path works, rejects on DNS/dead host */
async function probeReachable(url: string): Promise<boolean> {
  try {
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(PROBE_MS) })
    return true
  } catch {
    return false
  }
}

function rememberPick(frameId: string, url: string) {
  try {
    const raw = JSON.parse(localStorage.getItem(MEM_KEY) || '{}')
    raw[frameId] = url
    localStorage.setItem(MEM_KEY, JSON.stringify(raw))
  } catch {
    /* private mode — fine */
  }
}
function recallPick(frameId: string): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(MEM_KEY) || '{}')
    return typeof raw[frameId] === 'string' ? (raw[frameId] as string) : null
  } catch {
    return null
  }
}

type Status = 'idle' | 'probing' | 'live' | 'stalled' | 'all-down'

/* ---------- direct video player (mp4 / webm / m3u8 via hls.js) ---------- */
function VideoPlayer({ url }: { url: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [fatal, setFatal] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let dead = false
    let hls: { destroy: () => void } | null = null
    const video = videoRef.current
    if (!video) return
    setFatal(false)
    setLoading(true)

    const isHls = /\.m3u8($|\?)/i.test(url) || /format=m3u8/i.test(url)
    const nativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== ''

    const onPlaying = () => { if (!dead) setLoading(false) }
    const onMediaError = () => { if (!dead) { setLoading(false); setFatal(true) } }

    void (async () => {
      if (isHls && !nativeHls) {
        try {
          const { default: Hls } = await import('hls.js')
          if (dead) return
          if (Hls.isSupported()) {
            const inst = new Hls({ enableWorker: true })
            hls = inst
            inst.loadSource(url)
            inst.attachMedia(video)
            inst.on(Hls.Events.ERROR, (_e, data) => {
              if (data.fatal) { setLoading(false); setFatal(true) }
            })
            return
          }
        } catch {
          /* fall through to native */
        }
      }
      video.src = url
    })()

    video.addEventListener('playing', onPlaying)
    video.addEventListener('error', onMediaError)
    video.load()
    return () => {
      dead = true
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('error', onMediaError)
      video.removeAttribute('src')
      hls?.destroy()
    }
  }, [url])

  return (
    <div className="relative min-h-0 flex-1 bg-black">
      <video
        ref={videoRef}
        className="h-full w-full border-0 bg-black object-contain"
        controls
        autoPlay
        playsInline
      />
      {loading && !fatal && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#10141f]/80 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-red-300" />
          <div className="text-xs text-slate-300">Buffering stream…</div>
        </div>
      )}
      {fatal && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#10141f] px-6 text-center">
          <Activity className="h-8 w-8 text-red-300" />
          <div className="text-sm font-semibold text-slate-100">Stream can’t play in the frame</div>
          <div className="max-w-sm text-[11px] leading-relaxed text-slate-400">
            This video may block embedded players or need a different codec. Open it in a browser tab —
            the link stays saved forever either way.
          </div>
          <button
            type="button"
            onClick={() => window.open(url, '_blank')}
            className="flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg shadow-red-500/20 transition hover:bg-red-400"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in tab
          </button>
        </div>
      )}
    </div>
  )
}

/* ---------- direct audio player (mp3 radio / music streams) ---------- */
function AudioPlayer({ url, name }: { url: string; name: string }) {
  const [fatal, setFatal] = useState(false)
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 bg-gradient-to-b from-[#10141f] to-[#1a1030] p-8 text-center">
      <div className="flex h-24 w-24 items-center justify-center rounded-full bg-red-500/15">
        <Music2 className="h-10 w-10 text-red-300" />
      </div>
      <div>
        <div className="text-base font-semibold text-slate-100">{name}</div>
        <div className="mt-0.5 text-[11px] text-slate-500">{hostOf(url)}</div>
      </div>
      {fatal ? (
        <div className="max-w-sm text-[11px] leading-relaxed text-slate-400">
          This audio stream refuses embedded players. Open it in a browser tab instead — the link stays
          saved forever either way.
        </div>
      ) : (
        <audio
          controls
          autoPlay
          className="w-full max-w-md"
          onError={() => setFatal(true)}
        >
          <source src={url} />
        </audio>
      )}
      {fatal && (
        <button
          type="button"
          onClick={() => window.open(url, '_blank')}
          className="flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg shadow-red-500/20 transition hover:bg-red-400"
        >
          <ExternalLink className="h-3.5 w-3.5" /> Open in tab
        </button>
      )}
    </div>
  )
}

/* ==================================================================== */

/* crash shield — a broken row or a render error can never take the OS down */
export default function MirrorApp(props: { winId: string; args?: Record<string, unknown> }) {
  return (
    <AppErrorBoundary appName="Mirror TV">
      <MirrorAppInner {...props} />
    </AppErrorBoundary>
  )
}

function MirrorAppInner({ winId }: { winId: string; args?: Record<string, unknown> }) {
  /* built-in frames (failover engine) */
  const [active, setActive] = useState<MirrorFrame | null>(null)
  /* user-uploaded entertainment option currently playing */
  const [user, setUser] = useState<MirrorLinkRow | null>(null)

  const [src, setSrc] = useState<string>('')
  const [status, setStatus] = useState<Status>('idle')
  const [reload, setReload] = useState(0)
  const [alive, setAlive] = useState<Record<string, boolean | undefined>>({}) // host -> reachable?
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  /* entertainment options (server-backed, saved forever) */
  const [links, setLinks] = useState<MirrorLinkRow[]>(() => readCache())
  /* rows saved offline, waiting to auto-sync with the server */
  const [pending, setPending] = useState<PendingMirrorLink[]>(() => readPending())
  const [syncing, setSyncing] = useState(true)
  const [syncNote, setSyncNote] = useState<string>('')
  const [cat, setCat] = useState<CategoryId>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [formName, setFormName] = useState('')
  const [formUrl, setFormUrl] = useState('')
  const [formCat, setFormCat] = useState<CategoryId>('movies')
  const [formNote, setFormNote] = useState('')
  const [formErr, setFormErr] = useState('')
  const [saving, setSaving] = useState(false)

  const notify = (t: { title: string; body: string; kind?: 'success' | 'error' | 'info'; emoji?: string }) =>
    useOS.getState().notify({ ...t })

  /* ---------- offline queue → auto-sync, then sync with the server (source of truth) ---------- */
  const flushPending = useCallback(async (): Promise<void> => {
    const queue = readPending()
    if (!queue.length) return
    const remaining: PendingMirrorLink[] = []
    for (const row of queue) {
      try {
        const res = await fetch('/api/mirrorlinks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: row.name, url: row.url, category: row.category, desc: row.desc }),
        })
        const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
        if (j.ok) continue // synced — drop from the queue
        if (res.status >= 400 && res.status < 500) {
          // permanent rejection (bad url etc.) — do not retry forever
          useOS.getState().notify({ title: 'One link could not be synced', body: `${row.name} — ${j.error || 'the link was rejected'}`, kind: 'error' })
          continue
        }
        remaining.push(row)
      } catch {
        remaining.push(row) // still offline — keep it saved forever, retry next open
      }
    }
    writePending(remaining)
    setPending(remaining)
  }, [])

  const refresh = useCallback(async () => {
    try {
      await flushPending()
    } catch {
      /* flush never throws */
    }
    try {
      const res = await fetch('/api/mirrorlinks', { cache: 'no-store' })
      const data = (await res.json()) as { ok: boolean; links?: MirrorLinkRow[] }
      if (data.ok && Array.isArray(data.links)) {
        setLinks(data.links)
        cacheLinks(data.links)
        setSyncNote('')
      } else {
        setSyncNote('offline — showing saved copies')
      }
    } catch {
      setSyncNote('offline — showing saved copies')
    } finally {
      setSyncing(false)
    }
  }, [flushPending])

  useEffect(() => {
    void refresh()
  }, [refresh])

  /* ---------- iframe watchdog (shared by built-in + site links) ---------- */
  const clearWatchdog = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }
  const armWatchdog = useCallback(() => {
    clearWatchdog()
    timerRef.current = setTimeout(() => {
      setStatus((s) => (s === 'live' ? 'stalled' : s))
    }, WATCHDOG_MS)
  }, [])

  const resolveMirror = useCallback(
    async (f: MirrorFrame) => {
      setStatus('probing')
      const picked = recallPick(f.id)
      const candidates = picked && f.mirrors.includes(picked)
        ? [picked, ...f.mirrors.filter((m) => m !== picked)]
        : f.mirrors
      const results = await Promise.all(candidates.map(async (m) => ({ m, ok: await probeReachable(m) })))
      setAlive((a) => {
        const next = { ...a }
        results.forEach((r) => (next[hostOf(r.m)] = r.ok))
        return next
      })
      const winner = results.find((r) => r.ok)
      if (winner) {
        rememberPick(f.id, winner.m)
        setSrc(winner.m)
        setReload((r) => r + 1)
        armWatchdog()
        setStatus('probing') // stays 'probing' until iframe onLoad
      } else {
        setSrc(candidates[0])
        setStatus('all-down')
      }
    },
    [armWatchdog],
  )

  const openFrame = (f: MirrorFrame) => {
    clearWatchdog()
    setUser(null)
    setReload(0)
    setActive(f)
    setSrc(f.mirrors[0])
    void resolveMirror(f)
  }

  const openUser = (l: MirrorLinkRow) => {
    clearWatchdog()
    setActive(null)
    setReload(0)
    setUser(l)
    if (l.kind === 'site') {
      setSrc(l.url)
      setStatus('probing')
      setReload((r) => r + 1)
      armWatchdog()
    } else {
      setSrc(l.url)
      setStatus('live')
    }
  }

  const goHome = () => {
    clearWatchdog()
    setActive(null)
    setUser(null)
    setStatus('idle')
  }

  const doReload = () => {
    setStatus('probing')
    setReload((r) => r + 1)
    armWatchdog()
  }
  const switchMirror = (url: string) => {
    if (!active) return
    rememberPick(active.id, url)
    setSrc(url)
    setStatus('probing')
    setReload((r) => r + 1)
    armWatchdog()
  }
  const onIframeLoad = () => {
    clearWatchdog()
    setStatus('live')
  }
  const openExternal = (url?: string) => window.open(url || src || active?.mirrors[0], '_blank')

  /* ---------- upload / save entertainment option ---------- */
  const detectedKind = formUrl.trim() ? guessKind(formUrl.trim()) : null

  const saveLink = async () => {
    setFormErr('')
    if (!formName.trim()) { setFormErr('Give this entertainment option a name.'); return }
    if (!formUrl.trim()) { setFormErr('Paste the link first.'); return }
    setSaving(true)
    try {
      const res = await fetch('/api/mirrorlinks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formName.trim(),
          url: formUrl.trim(),
          category: formCat,
          desc: formNote.trim(),
        }),
      })
      const data = (await res.json()) as { ok: boolean; error?: string }
      if (!data.ok) {
        setFormErr(data.error || 'Could not save the link.')
      } else {
        notify({
          title: 'Saved forever',
          body: `${formName.trim()} is now an entertainment option on every device — it survives factory reset.`,
          kind: 'success',
          emoji: '📺',
        })
        setFormOpen(false)
        setFormName(''); setFormUrl(''); setFormNote('')
        void refresh()
      }
    } catch {
      /* network failed — the link is STILL SAVED (offline queue) and auto-syncs later */
      const row: PendingMirrorLink = {
        id: `pending_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: formName.trim(),
        url: formUrl.trim(),
        category: formCat,
        kind: guessKind(formUrl.trim()),
        desc: formNote.trim(),
        createdAt: new Date().toISOString(),
        pending: true,
      }
      const next = [row, ...readPending()]
      writePending(next)
      setPending(next)
      setFormOpen(false)
      setFormName(''); setFormUrl(''); setFormNote('')
      notify({
        title: 'Saved on this device',
        body: `${row.name} will sync to the server automatically next time Mirror TV opens — nothing is ever lost.`,
        kind: 'info',
        emoji: '📺',
      })
    } finally {
      setSaving(false)
    }
  }

  const removeLink = async (l: MirrorLinkRow) => {
    /* offline-queued row — deleting it just drops it from the queue */
    if ('pending' in l && l.pending) {
      const next = readPending().filter((x) => x.id !== l.id)
      writePending(next)
      setPending(next)
      notify({ title: 'Removed', body: `${l.name} was deleted.`, kind: 'info' })
      return
    }
    setLinks((ls) => ls.filter((x) => x.id !== l.id))
    // if the current category filter just became empty, snap back to All
    if (cat !== 'all' && l.category === cat && links.filter((x) => x.category === cat).length <= 1) {
      setCat('all')
    }
    try {
      await fetch(`/api/mirrorlinks?id=${encodeURIComponent(l.id)}`, { method: 'DELETE' })
      notify({ title: 'Removed', body: `${l.name} was deleted.`, kind: 'info' })
    } catch {
      notify({ title: 'Delete failed', body: 'Could not reach the server.', kind: 'error' })
    }
    void refresh()
  }

  /* ---------- derived (server rows + offline-queued rows render as one list) ---------- */
  const allLinks = useMemo<MirrorLinkRow[]>(() => [...pending, ...links], [pending, links])
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    allLinks.forEach((l) => m.set(l.category, (m.get(l.category) || 0) + 1))
    return m
  }, [allLinks])
  const visible = useMemo(
    () => (cat === 'all' ? allLinks : allLinks.filter((l) => l.category === cat)),
    [allLinks, cat],
  )
  const playing = active !== null || user !== null

  /* ==================================================================== */
  /* PLAYER VIEW                                                          */
  /* ==================================================================== */
  if (playing) {
    const isFrame = active !== null
    const stalled = status === 'stalled' || status === 'all-down'
    const title = isFrame ? active!.name : user!.name
    const emoji = isFrame ? active!.emoji : catMeta(user!.category).emoji

    return (
      <WifiGate app="Mirror TV">
        <AppShell>
          <Toolbar>
            <TBtn title="Back to entertainment hub" onClick={goHome}>
              <Home className="h-4 w-4" />
            </TBtn>
            <span className="text-base" aria-hidden>{emoji}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-slate-200">{title}</div>
              <div className="truncate text-[10px] text-slate-500" title={src}>
                {user?.kind === 'video' && 'direct video stream'}
                {user?.kind === 'audio' && 'audio stream'}
                {!user && status === 'probing' && 'finding best mirror…'}
                {!user && status === 'live' && `live · ${hostOf(src)}`}
                {!user && status === 'stalled' && `mirror not responding · ${hostOf(src)}`}
                {!user && status === 'all-down' && 'all mirrors unreachable — try a mirror or open in tab'}
              </div>
            </div>
            {isFrame && active!.mirrors.length > 1 && (
              <select
                aria-label="Switch mirror"
                value={src}
                onChange={(e) => switchMirror(e.target.value)}
                className="h-7 max-w-[9.5rem] rounded-md border border-white/10 bg-white/[0.06] px-1.5 text-[11px] text-slate-200 outline-none hover:border-red-400/40 focus-visible:border-red-400/60"
              >
                {active!.mirrors.map((m) => {
                  const h = hostOf(m)
                  const st = alive[h]
                  return (
                    <option key={m} value={m} className="bg-[#141824] text-slate-200">
                      {st === undefined ? '· ' : st ? '● ' : '○ '}
                      {h}
                    </option>
                  )
                })}
              </select>
            )}
            {user?.kind === 'site' && (
              <TBtn title="Reload" onClick={doReload}>
                <RotateCw className={`h-4 w-4 ${status === 'probing' ? 'animate-spin' : ''}`} />
              </TBtn>
            )}
            <TBtn title="Open in browser tab" onClick={() => openExternal()}>
              <ExternalLink className="h-4 w-4" />
            </TBtn>
          </Toolbar>

          {/* direct video */}
          {user?.kind === 'video' && <VideoPlayer url={user.url} />}

          {/* direct audio */}
          {user?.kind === 'audio' && <AudioPlayer url={user.url} name={user.name} />}

          {/* iframe page (built-in frames + uploaded site links) */}
          {(isFrame || user?.kind === 'site') && (
            <div className="relative min-h-0 flex-1">
              <iframe
                key={`${src}:${reload}`}
                src={src}
                title={title}
                className="h-full w-full border-0 bg-black"
                allow="fullscreen; autoplay; clipboard-write; encrypted-media"
                onLoad={onIframeLoad}
                referrerPolicy="no-referrer"
              />
              {status !== 'live' && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#10141f] px-6 text-center">
                  {status === 'probing' ? (
                    <>
                      <Loader2 className="h-6 w-6 animate-spin text-red-300" />
                      <div className="text-xs text-slate-300">Starting {title}…</div>
                      <div className="text-[10px] text-slate-500">
                        {isFrame ? 'probing mirrors · picking the fastest one' : 'loading page…'}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15">
                        <Activity className="h-6 w-6 text-red-300" />
                      </div>
                      <div className="text-sm font-semibold text-slate-100">
                        {status === 'all-down' ? 'All mirrors unreachable' : 'Site not responding'}
                      </div>
                      <div className="max-w-sm text-[11px] leading-relaxed text-slate-400">
                        {isFrame
                          ? 'NetMirror rotates domains often (net27 → net79 → …). Try another mirror, or open it in a browser tab where it can follow redirects freely.'
                          : 'This page may block embedding or be offline right now. Try reloading, or open it in a browser tab where it can follow redirects freely.'}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                        {isFrame &&
                          active!.mirrors.length > 1 &&
                          active!.mirrors.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => switchMirror(m)}
                              className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-1.5 text-[11px] text-slate-200 transition hover:border-red-400/50 hover:text-white"
                            >
                              {hostOf(m)}
                            </button>
                          ))}
                        <button
                          type="button"
                          onClick={doReload}
                          className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-1.5 text-[11px] text-slate-200 transition hover:border-red-400/50 hover:text-white"
                        >
                          <RotateCw className="h-3.5 w-3.5" /> Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => openExternal()}
                          className="flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg shadow-red-500/20 transition hover:bg-red-400"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Open in tab
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </AppShell>
      </WifiGate>
    )
  }

  /* ==================================================================== */
  /* HUB VIEW                                                             */
  /* ==================================================================== */
  return (
    <WifiGate app="Mirror TV">
      <AppShell>
        <Toolbar>
          <MonitorPlay className="mx-1 h-4 w-4 flex-none text-red-300" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs text-slate-200">Mirror TV</div>
            <div className="truncate text-[10px] text-slate-500">
              Entertainment hub · built-in frames + your own links
            </div>
          </div>
          <span className="hidden items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300 sm:inline-flex">
            <ShieldCheck className="h-3 w-3" /> auto-failover
          </span>
          <TBtn
            title="Re-sync entertainment options"
            onClick={() => { setSyncing(true); void refresh() }}
            className="px-2"
          >
            <RotateCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          </TBtn>
          <TBtn
            title="Add an entertainment option — any link, saved forever"
            onClick={() => { setFormOpen(true); setFormErr('') }}
            className="bg-red-600/90 text-white hover:bg-red-500"
          >
            <Plus className="h-4 w-4" /> Add link
          </TBtn>
        </Toolbar>

        {/* ADD-LINK FORM (modal over the hub) */}
        {formOpen && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
            <div
              role="dialog"
              aria-label="Upload entertainment link"
              className="w-full max-w-md rounded-2xl border border-white/10 bg-[#161b28] p-5 shadow-2xl"
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-slate-100">Upload entertainment link</div>
                  <div className="text-[10px] text-slate-500">
                    any movie · series · live TV · sports · music · anime · video link
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setFormOpen(false)}
                  className="rounded-md bg-white/5 px-2 py-1 text-xs text-slate-300 hover:bg-white/10"
                >
                  ✕
                </button>
              </div>

              <label className="mb-1 block text-[11px] font-medium text-slate-400" htmlFor="mlink-name">Name</label>
              <input
                id="mlink-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Tamil Rockers HD, Anime World, 80s Radio"
                className="mb-3 w-full rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-red-400/60"
              />

              <label className="mb-1 block text-[11px] font-medium text-slate-400" htmlFor="mlink-url">Link</label>
              <input
                id="mlink-url"
                value={formUrl}
                onChange={(e) => setFormUrl(e.target.value)}
                placeholder="https://… (site, mp4, m3u8 live stream, mp3 radio…)"
                className="w-full rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-red-400/60"
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
              {detectedKind && (
                <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                  Detected player:
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${KIND_BADGE[detectedKind].cls}`}>
                    {KIND_BADGE[detectedKind].label}
                  </span>
                  {detectedKind === 'video' && <span>· plays in the built-in video player</span>}
                  {detectedKind === 'audio' && <span>· plays in the built-in audio player</span>}
                  {detectedKind === 'site' && <span>· opens inside Mirror TV</span>}
                </div>
              )}

              <label className="mb-1 mt-3 block text-[11px] font-medium text-slate-400" htmlFor="mlink-cat">Category</label>
              <select
                id="mlink-cat"
                value={formCat}
                onChange={(e) => setFormCat(e.target.value as CategoryId)}
                className="w-full rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-xs text-slate-100 outline-none focus:border-red-400/60"
              >
                {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                  <option key={c.id} value={c.id} className="bg-[#141824] text-slate-200">
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>

              <label className="mb-1 mt-3 block text-[11px] font-medium text-slate-400" htmlFor="mlink-note">Note (optional)</label>
              <input
                id="mlink-note"
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                placeholder="e.g. 1080p · dubbed · needs VPN"
                className="w-full rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-red-400/60"
              />

              {formErr && (
                <div className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
                  {formErr}
                </div>
              )}

              <div className="mt-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-1 text-[10px] text-slate-500">
                  <ShieldCheck className="h-3 w-3 text-emerald-400" />
                  saved on the server · factory-reset proof
                </div>
                <button
                  type="button"
                  onClick={() => void saveLink()}
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-red-500/20 transition hover:bg-red-500 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  {saving ? 'Saving…' : 'Save forever'}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-3xl">
            {/* ---------- built-in frames ---------- */}
            <div className="mb-2 flex items-center justify-between">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Built-in · smart failover</div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {FRAMES.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => openFrame(f)}
                  className="group flex min-h-[160px] flex-col items-start justify-between rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.04] to-white/[0.02] p-5 text-left transition-all hover:border-red-400/40 hover:from-red-400/[0.08]"
                >
                  <span className="flex w-full items-start justify-between">
                    <span className="text-4xl transition-transform group-hover:scale-110" aria-hidden>
                      {f.emoji}
                    </span>
                    {f.mirrors.length > 1 && (
                      <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[9px] font-medium text-slate-400">
                        {f.mirrors.length} mirrors
                      </span>
                    )}
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-slate-100 group-hover:text-white">{f.name}</span>
                    <span className="mt-0.5 block text-[11px] text-slate-500">{f.desc}</span>
                  </span>
                  <span className="mt-3 rounded-full bg-red-500/15 px-3 py-1 text-[10px] font-medium text-red-200">
                    Watch in frame →
                  </span>
                </button>
              ))}
            </div>

            {/* ---------- my entertainment options ---------- */}
            <div className="mb-2 mt-6 flex items-center justify-between">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                My entertainment options
                <span className="ml-2 rounded-full bg-white/[0.06] px-2 py-0.5 text-[9px] font-medium normal-case text-slate-400">
                  {allLinks.length} saved forever
                </span>
              </div>
              {syncNote && <div className="text-[10px] text-amber-400/80">{syncNote}</div>}
            </div>

            {allLinks.length === 0 ? (
              <button
                type="button"
                onClick={() => { setFormOpen(true); setFormErr('') }}
                className="flex min-h-[120px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-6 text-center transition hover:border-red-400/40 hover:bg-red-400/[0.04]"
              >
                <span className="text-3xl" aria-hidden>➕</span>
                <span className="text-sm font-medium text-slate-200">Add your first entertainment option</span>
                <span className="max-w-sm text-[11px] text-slate-500">
                  Paste any movie site, live TV channel, sports stream, music radio, anime page or direct
                  mp4/m3u8 link — it plays right here and is saved forever.
                </span>
              </button>
            ) : (
              <>
                {/* category chips */}
                <div className="os-scroll mb-3 flex gap-2 overflow-x-auto pb-1">
                  {CATEGORIES.map((c) => {
                    const n = c.id === 'all' ? links.length : counts.get(c.id) || 0
                    if (c.id !== 'all' && n === 0) return null
                    const on = cat === c.id
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCat(c.id)}
                        className={`flex-none rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                          on
                            ? 'border-red-400/60 bg-red-500/20 text-red-100'
                            : 'border-white/10 bg-white/[0.05] text-slate-300 hover:border-white/25 hover:text-white'
                        }`}
                        aria-pressed={on}
                      >
                        {c.emoji} {c.label} <span className="opacity-60">{n}</span>
                      </button>
                    )
                  })}
                </div>

                {/* link cards */}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {visible.map((l) => {
                    const badge = KIND_BADGE[l.kind] || KIND_BADGE.site
                    const meta = catMeta(l.category)
                    return (
                      <div
                        key={l.id}
                        className="group relative flex min-h-[110px] flex-col justify-between rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.04] to-white/[0.02] p-4 transition-all hover:border-red-400/40"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-2xl" aria-hidden>{meta.emoji}</span>
                          {'pending' in l && l.pending ? (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold tracking-wide text-amber-300">
                              SYNCING
                            </span>
                          ) : (
                            <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold tracking-wide ${badge.cls}`}>
                              {badge.label}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => openUser(l)}
                          className="mt-2 text-left"
                          title={l.desc || l.url}
                        >
                          <span className="block truncate text-sm font-semibold text-slate-100 group-hover:text-white">
                            {l.name}
                          </span>
                          <span className="block truncate text-[10px] text-slate-500">{hostOf(l.url)}</span>
                          {l.desc && (
                            <span className="mt-1 block truncate text-[10px] text-slate-400">{l.desc}</span>
                          )}
                        </button>
                        <div className="mt-3 flex items-center justify-between">
                          <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-[10px] font-medium text-red-200">
                            {meta.label} ▸
                          </span>
                          <button
                            type="button"
                            title={`Remove ${l.name}`}
                            aria-label={`Remove ${l.name}`}
                            onClick={() => void removeLink(l)}
                            className="rounded-md bg-white/5 p-1.5 text-slate-500 transition hover:bg-red-500/20 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {visible.length === 0 && (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6 text-center text-[11px] text-slate-500">
                    Nothing in this category yet — upload a link with the Add link button.
                  </div>
                )}
              </>
            )}

            <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-center text-[11px] leading-relaxed text-slate-400">
              💡 Entertainment options are saved on the InterCore server — they survive factory resets,
              browser wipes and OS reinstalls, and sync to every device signed in to this OS (desktop +
              mobile). Mirror TV probes every NetMirror domain (net79 · net27 · netmirror.cc) when you
              open it and remembers the one that worked. For the best playback also grab the NetMirror
              Chrome extension from the setup links.
            </div>
          </div>
        </div>
      </AppShell>
    </WifiGate>
  )
}

