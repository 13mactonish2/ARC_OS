// REDSEC 6.0 — YouTube (Task 79: SHORTS + auto-suggestions + fresh refresh):
// real watch page: channel avatar + subscribers, Like/Dislike, Share/Save,
// Description & Comments rail drawers, HD grid results, verified badges —
// PLUS the Shorts reel (vertical player, swipe/arrow navigation, ad-free
// nocookie embeds) and an auto-built suggestion queue for every video.
'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BadgeCheck,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Ellipsis,
  Eye,
  Info,
  Loader2,
  Maximize,
  MessageSquare,
  Minimize,
  MonitorPlay,
  Play,
  RefreshCw,
  Search,
  Share2,
  SkipForward,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react'
import { WifiGate, useVoiceTyping } from './_shared'
import { useOS } from '@/lib/os/store'

interface YtItem {
  id: string
  title: string
  channel?: string
  verified?: boolean
  duration?: string
  views?: string
  published?: string
  live?: boolean
  shorts?: boolean
}

interface Cmt {
  user: string
  text: string
  age: string
  likes: number
  hue: number
  mine?: boolean
}

/* ---------------- deterministic pseudo-data helpers ---------------- */

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* "3.81K subscribers" style — stable per channel name */
function synthSubs(channel: string): string {
  const h = hashStr(`subs:${channel}`)
  const n = 900 + (h % 5_400_000)
  return fmtCount(n)
}

function fmtCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(2).replace(/\.?0+$/, '')}K`
  return String(n)
}

/* like counts — stable per video id */
function synthLikes(id: string): number {
  return 40 + (hashStr(`likes:${id}`) % 800_000)
}

/* "18 hours ago" → "18h ago" (desktop YouTube style) */
function fmtAge(pub?: string): string {
  if (!pub) return ''
  return pub
    .replace(/(\d+)\s+seconds? ago/, '$1s ago')
    .replace(/(\d+)\s+minutes? ago/, '$1min ago')
    .replace(/(\d+)\s+hours? ago/, '$1h ago')
    .replace(/(\d+)\s+days? ago/, '$1d ago')
    .replace(/(\d+)\s+weeks? ago/, '$1w ago')
    .replace(/(\d+)\s+months? ago/, '$1mo ago')
    .replace(/(\d+)\s+years? ago/, '$1y ago')
}

function stripViews(views?: string): string {
  if (!views) return ''
  const s = views.replace(/\s*views?$/i, '').trim()
  const n = Number(s.replace(/,/g, ''))
  if (Number.isFinite(n) && n > 0) return fmtCount(n)
  return s /* already compact, e.g. "219K" */
}

const COMMENT_USERS = [
  'RideOrDie_47', 'PixelNomad', 'Soham Edits', '4K hunter', 'NightSurfer', 'Abantika.',
  'LoopMachine', 'GridRunner', 'Mira.films', 'CouchCritic', 'Ayan Vlogs', 'TechieDude',
  'FramePerFect', 'Rehan_09', 'Studio Ninetysix', 'BlueByte',
]
const COMMENT_TEXTS = [
  'The quality on this is unreal, watched it twice already.',
  'Who else is here in 2026? This never gets old 🔥',
  'That transition at the middle gave me chills, insane work.',
  'Came for the thumbnail, stayed for the whole thing.',
  'This is exactly what I needed today, thank you!',
  'Bro really dropped a masterpiece and thought we would not notice.',
  '4K on my screen looks absolutely crisp. Respect.',
  'The algorithm finally did something right today.',
  'Still the best channel on this platform, no debate.',
  'Sound design deserves its own award honestly.',
  'Watching this on REDSEC at fullscreen hits different.',
  'Bookmarked for the weekend binge. Great upload!',
]

function genComments(id: string): Cmt[] {
  const rnd = mulberry32(hashStr(`cmts:${id}`))
  const count = 4 + Math.floor(rnd() * 3)
  const used = new Set<number>()
  const out: Cmt[] = []
  for (let i = 0; i < count; i++) {
    let ui = Math.floor(rnd() * COMMENT_USERS.length)
    while (used.has(ui)) ui = (ui + 1) % COMMENT_USERS.length
    used.add(ui)
    out.push({
      user: COMMENT_USERS[ui],
      text: COMMENT_TEXTS[Math.floor(rnd() * COMMENT_TEXTS.length)],
      age: `${1 + Math.floor(rnd() * 27)}${['h', 'd', 'd', 'w', 'mo'][Math.floor(rnd() * 5)]} ago`,
      likes: Math.floor(rnd() * 4200),
      hue: Math.floor(rnd() * 360),
    })
  }
  return out
}

/** extracts a video id from youtu.be / watch?v= / shorts/ / embed/ links or a bare id */
function parseYtId(raw: string): string | null {
  const t = raw.trim()
  if (/^[\w-]{11}$/.test(t)) return t
  const m = t.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/i)
  return m ? m[1] : null
}

/* OSStore type lags its real notify action — narrow through unknown */
function osNotify(title: string, kind: 'error' | 'info' = 'error'): void {
  ;(useOS.getState() as unknown as { notify: (n: { title: string; kind?: string }) => void }).notify({ title, kind })
}

/* ---------- avatar: gradient circle with channel initial ---------- */
function ChannelAvatar({ name, size = 36 }: { name: string; size?: number }) {
  const hue = hashStr(name || 'yt') % 360
  return (
    <span
      aria-hidden
      className="flex flex-none items-center justify-center rounded-full font-bold text-white select-none"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `linear-gradient(135deg, hsl(${hue} 65% 45%), hsl(${(hue + 48) % 360} 70% 32%))`,
      }}
    >
      {(name || 'Y').trim().charAt(0).toUpperCase()}
    </span>
  )
}

/* ---------- pill action button (watch page) ---------- */
function Pill({
  children,
  onClick,
  active,
  label,
  className = '',
}: {
  children: React.ReactNode
  onClick?: () => void
  active?: boolean
  label?: string
  className?: string
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-9 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors ${
        active ? 'bg-white text-[#0f0f0f] hover:bg-white/90' : 'bg-white/[0.08] text-slate-100 hover:bg-white/[0.16]'
      } ${className}`}
    >
      {children}
    </button>
  )
}

/* ---------- grid result card (search / home — like the YouTube results grid) ---------- */
const GridCard = memo(function GridCard({ item, onPlay }: { item: YtItem; onPlay: (i: YtItem) => void }) {
  const isNew = /hour|minute/.test(item.published || '')
  return (
    <button
      type="button"
      title={item.title}
      onClick={() => onPlay(item)}
      className="group flex w-full flex-col text-left"
    >
      <span className="relative aspect-video w-full flex-none overflow-hidden rounded-xl bg-black/70">
        <img
          src={`https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        {isNew && (
          <span className="absolute top-1.5 left-1.5 rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-semibold text-white">
            New
          </span>
        )}
        {item.duration && (
          <span
            className={`absolute right-1.5 bottom-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold text-white ${
              item.live ? 'bg-red-600' : 'bg-black/85'
            }`}
          >
            {item.live ? '● LIVE' : item.duration}
          </span>
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100">
          <Play className="h-7 w-7 fill-white text-white" />
        </span>
      </span>
      <span className="mt-2 line-clamp-2 block text-[13.5px] leading-5 font-medium text-slate-100">{item.title}</span>
      <span className="mt-1 flex items-center gap-1 truncate text-[11.5px] text-slate-400">
        {item.channel || 'YouTube'}
        {item.verified && <BadgeCheck className="h-3 w-3 flex-none text-slate-300" />}
      </span>
      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
        {item.views && (
          <>
            <Eye className="h-3 w-3" /> {stripViews(item.views)}
          </>
        )}
        {fmtAge(item.published) && <span>· {fmtAge(item.published)}</span>}
      </span>
    </button>
  )
})

/* ---------- compact up-next card (side rail) ---------- */
const RailCard = memo(function RailCard({
  item,
  active,
  onPlay,
}: {
  item: YtItem
  active: boolean
  onPlay: (i: YtItem) => void
}) {
  return (
    <button
      type="button"
      title={item.title}
      onClick={() => onPlay(item)}
      className={`group flex w-full items-start gap-2.5 rounded-xl p-1.5 text-left transition-colors ${
        active ? 'bg-red-500/[0.12] ring-1 ring-red-500/30' : 'hover:bg-white/[0.06]'
      }`}
    >
      <span className="relative aspect-video w-[104px] flex-none overflow-hidden rounded-lg bg-black/70">
        <img src={`https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" />
        {item.duration && (
          <span className="absolute right-1 bottom-1 rounded bg-black/85 px-1 text-[10px] font-semibold text-white">
            {item.live ? '● LIVE' : item.duration}
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1 py-0.5">
        <span className="line-clamp-2 block text-[12px] leading-4 font-medium text-slate-100">{item.title}</span>
        <span className="mt-1 flex items-center gap-1 truncate text-[10.5px] text-slate-400">
          {item.channel || 'YouTube'}
          {item.verified && <BadgeCheck className="h-2.5 w-2.5 flex-none text-slate-300" />}
        </span>
        <span className="block truncate text-[10px] text-slate-500">
          {[stripViews(item.views), fmtAge(item.published)].filter(Boolean).join(' · ')}
        </span>
      </span>
    </button>
  )
})

const SUGGESTIONS = ['Trending music', '4K video sample', 'Live news', 'Gaming', 'Movies', 'Lo-fi beats'] as const

type Drawer = 'none' | 'desc' | 'comments'

const LS = {
  subs: 'redsec5.yt.subs',
  likes: 'redsec5.yt.likes',
  saved: 'redsec5.yt.saved',
  cmts: 'redsec5.yt.cmts',
}

function loadMap<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Record<string, T>) : {}
  } catch {
    return {}
  }
}

export default function YouTubeApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const [q, setQ] = useState('')
  const [guide, setGuide] = useState<YtItem[]>([])
  const [guideLabel, setGuideLabel] = useState('TRENDING')
  const [note, setNote] = useState('')
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [guideLoading, setGuideLoading] = useState(true)
  const [playing, setPlaying] = useState<YtItem | null>(null)
  const [muted, setMuted] = useState(false)
  const [isFull, setIsFull] = useState(false)
  const [origin, setOrigin] = useState('')
  const [drawer, setDrawer] = useState<Drawer>('none')

  /* ============ Task 79 — Shorts + auto-suggestions ============ */
  const [view, setView] = useState<'feed' | 'shorts'>('feed')
  const [shorts, setShorts] = useState<YtItem[]>([])
  const [shortsIdx, setShortsIdx] = useState(0)
  const [shortsLoading, setShortsLoading] = useState(false)
  const [shortsTopic, setShortsTopic] = useState('trending shorts')
  const [suggestions, setSuggestions] = useState<YtItem[]>([])
  const [suggesting, setSuggesting] = useState(false)

  const SHORTS_TOPICS = ['trending shorts', 'music shorts', 'gaming shorts', 'funny shorts', 'sports shorts', 'tech shorts']

  /* persisted engagement */
  const [subs, setSubs] = useState<Record<string, 1>>({})
  const [likes, setLikes] = useState<Record<string, 'like' | 'dislike'>>({})
  const [saved, setSaved] = useState<Record<string, 1>>({})
  const [myCmts, setMyCmts] = useState<Record<string, Cmt[]>>({})
  const [cmtInput, setCmtInput] = useState('')

  const ranInit = useRef(false)
  const searchedRef = useRef(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)

  /* hydrate persisted state */
  useEffect(() => {
    setSubs(loadMap(LS.subs))
    setLikes(loadMap(LS.likes))
    setSaved(loadMap(LS.saved))
    setMyCmts(loadMap(LS.cmts))
  }, [])

  const persist = useCallback((key: string, val: unknown) => {
    try {
      localStorage.setItem(key, JSON.stringify(val))
    } catch {
      /* quota — ignore */
    }
  }, [])

  useEffect(() => setOrigin(window.location.origin), [])

  useEffect(() => {
    const h = () => setIsFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', h)
    return () => document.removeEventListener('fullscreenchange', h)
  }, [])

  /* ---------------- actions ---------------- */

  const doSearch = useCallback(async (query: string) => {
    const query2 = query.trim()
    if (!query2) return
    setQ(query2)
    setLoading(true)
    setNote('')
    setFailed(false)
    setView('feed')
    searchedRef.current = true
    try {
      const res = await fetch(`/api/ytsearch?q=${encodeURIComponent(query2)}`)
      const j = (await res.json()) as { items?: YtItem[] }
      setGuide(j.items ?? [])
      setGuideLabel(query2)
      if (!j.items?.length) setNote('No videos found — try another search.')
    } catch {
      setNote('Search failed. Check the connection and try again.')
      setFailed(true)
      osNotify('YouTube search failed')
    } finally {
      setLoading(false)
    }
  }, [])

  const playDirect = useCallback(async (id: string, fallbackTitle = 'YouTube Video') => {
    setPlaying({ id, title: fallbackTitle })
    setDrawer('none')
    try {
      const res = await fetch(`/api/ytsearch?id=${encodeURIComponent(id)}`)
      const j = (await res.json()) as { items?: YtItem[] }
      const meta = j.items?.[0]
      if (meta) setPlaying((prev) => (prev && prev.id === id ? { ...prev, ...meta, id } : prev))
    } catch {
      /* keep fallback title */
    }
  }, [])

  const onSubmit = () => {
    const raw = q.trim()
    if (!raw) return
    const id = parseYtId(raw)
    if (id) void playDirect(id)
    else void doSearch(raw)
  }

  const onPlay = useCallback((item: YtItem) => {
    setPlaying(item)
    setDrawer('none')
  }, [])

  const goHome = useCallback(() => {
    setPlaying(null)
    setDrawer('none')
    setView('feed')
  }, [])

  /* Task 79 — REFRESH: pull a fresh trending feed (never a cached copy) */
  const refreshFeed = useCallback(async () => {
    setGuideLoading(true)
    setNote('')
    try {
      const res = await fetch(`/api/ytsearch?q=trending%20music%202025&_=${Date.now()}`)
      const j = (await res.json()) as { items?: YtItem[] }
      setGuide(j.items ?? [])
      setGuideLabel('TRENDING')
      searchedRef.current = false
      if (!j.items?.length) setNote('Feed unavailable right now — try again in a moment.')
    } catch {
      setNote('Refresh failed — check the connection.')
    } finally {
      setGuideLoading(false)
    }
  }, [])

  const focusSearch = useCallback(() => {
    const el = searchInputRef.current
    if (!el) return
    el.focus()
    el.select()
  }, [])

  const playNext = useCallback(() => {
    setPlaying((prev) => {
      if (!guide.length) return prev
      const i = prev ? guide.findIndex((g) => g.id === prev.id) : -1
      return guide[(i + 1) % guide.length]
    })
  }, [guide])

  const sendPlayerCmd = useCallback((func: string) => {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    try {
      win.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*')
    } catch {
      /* player not ready */
    }
  }, [])

  const toggleMute = useCallback(() => {
    const next = !muted
    setMuted(next)
    sendPlayerCmd(next ? 'mute' : 'unMute')
  }, [muted, sendPlayerCmd])

  const toggleFullscreen = useCallback(() => {
    const el = screenRef.current
    if (!el) return
    try {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      else if (typeof el.requestFullscreen === 'function') void el.requestFullscreen().catch(() => {})
      else (el as HTMLElement & { webkitRequestFullscreen?: () => void }).webkitRequestFullscreen?.()
    } catch {
      /* fullscreen unavailable */
    }
  }, [])

  const retrySearch = useCallback(() => {
    if (q.trim()) void doSearch(q)
  }, [doSearch, q])

  /* ---------- Shorts feed loader (fresh every call — always new clips) ---------- */
  const loadShorts = useCallback(async (topic: string, keepIndex = false) => {
    setShortsLoading(true)
    try {
      const res = await fetch(`/api/ytsearch?shorts=1&q=${encodeURIComponent(topic || 'trending shorts')}&_=${Date.now()}`)
      const j = (await res.json()) as { items?: YtItem[] }
      const items = (j.items || []).filter((i) => i.id)
      setShorts(items)
      if (!keepIndex) setShortsIdx(0)
    } catch {
      setShorts([])
    } finally {
      setShortsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (view === 'shorts' && shorts.length === 0) void loadShorts(shortsTopic)
  }, [view, shorts.length, shortsTopic, loadShorts])

  const openShortsAt = useCallback((items: YtItem[], idx: number) => {
    setShorts(items)
    setShortsIdx(Math.max(0, Math.min(items.length - 1, idx)))
    setView('shorts')
    setPlaying(null)
    setDrawer('none')
  }, [])

  const shortsNext = useCallback(() => setShortsIdx((i) => Math.min(shorts.length - 1, i + 1)), [shorts.length])
  const shortsPrev = useCallback(() => setShortsIdx((i) => Math.max(0, i - 1)), [])

  /* keyboard: ↑ / ↓ flip through shorts while the reel is open */
  useEffect(() => {
    if (view !== 'shorts') return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); shortsNext() }
      else if (e.key === 'ArrowUp') { e.preventDefault(); shortsPrev() }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [view, shortsNext, shortsPrev])

  /* ---------- AUTO-SUGGESTIONS: the queue builds itself from the video title ---------- */
  const playingId = playing?.id || ''
  const playingTitle = playing?.title || ''
  useEffect(() => {
    if (!playingId) return
    let dead = false
    void (async () => {
      setSuggesting(true)
      try {
        const words = playingTitle.replace(/[\[\(【].*[\]\)】]/g, '').split(/\s+/).filter((w) => w.length > 2).slice(0, 6).join(' ')
        const topic = words.trim() || 'youtube'
        const res = await fetch(`/api/ytsearch?q=${encodeURIComponent(topic)}&_=${Date.now()}`)
        const j = (await res.json()) as { items?: YtItem[] }
        if (dead) return
        const list = (j.items || []).filter((i) => i.id !== playingId)
        setSuggestions(list)
        // the up-next queue IS the suggestion list when nothing else is queued
        setGuide((prev) => (prev.some((g) => g.id === playingId) ? prev : list))
      } catch {
        /* keep the previous queue */
      } finally {
        if (!dead) setSuggesting(false)
      }
    })()
    return () => {
      dead = true
    }
  }, [playingId, playingTitle])

  /* engagement toggles */
  const channel = playing?.channel || ''

  const toggleSub = useCallback(() => {
    if (!channel) return
    setSubs((s) => {
      const next = { ...s }
      if (next[channel]) {
        delete next[channel]
        osNotify(`Unsubscribed from ${channel}`, 'info')
      } else {
        next[channel] = 1
        osNotify(`Subscribed to ${channel}`, 'info')
      }
      persist(LS.subs, next)
      return next
    })
  }, [channel, persist])

  const react = useCallback(
    (kind: 'like' | 'dislike') => {
      if (!playing) return
      setLikes((l) => {
        const next = { ...l }
        if (next[playing.id] === kind) delete next[playing.id]
        else next[playing.id] = kind
        persist(LS.likes, next)
        return next
      })
    },
    [playing, persist]
  )

  const toggleSave = useCallback(() => {
    if (!playing) return
    setSaved((s) => {
      const next = { ...s }
      if (next[playing.id]) {
        delete next[playing.id]
        osNotify('Removed from Watch Later', 'info')
      } else {
        next[playing.id] = 1
        osNotify('Saved to Watch Later', 'info')
      }
      persist(LS.saved, next)
      return next
    })
  }, [playing, persist])

  const share = useCallback(() => {
    if (!playing) return
    const url = `https://www.youtube.com/watch?v=${playing.id}`
    void navigator.clipboard
      .writeText(url)
      .then(() => osNotify('Link copied — paste it anywhere', 'info'))
      .catch(() => osNotify('Could not copy the link', 'error'))
  }, [playing])

  const postComment = useCallback(() => {
    if (!playing) return
    const text = cmtInput.trim()
    if (!text) return
    const c: Cmt = { user: 'You', text, age: 'just now', likes: 0, hue: 160, mine: true }
    setMyCmts((m) => {
      const next = { ...m, [playing.id]: [c, ...(m[playing.id] || [])] }
      persist(LS.cmts, next)
      return next
    })
    setCmtInput('')
  }, [cmtInput, playing, persist])

  /* trending feed on first mount (never overwrites a search) */
  useEffect(() => {
    let dead = false
    void (async () => {
      try {
        const res = await fetch('/api/ytsearch?q=trending%20music%202025')
        const j = (await res.json()) as { items?: YtItem[] }
        if (dead || searchedRef.current) return
        setGuide(j.items ?? [])
        if (!j.items?.length) setNote('Trending feed unavailable — run a search above.')
      } catch {
        if (!dead && !searchedRef.current) setNote('Trending feed unavailable — run a search above.')
      } finally {
        if (!dead) setGuideLoading(false)
      }
    })()
    /* Task 79 — the Shorts shelf also fills at boot */
    void loadShorts('trending shorts')
    return () => {
      dead = true
    }
  }, [])

  /* initial search / direct link from app args */
  useEffect(() => {
    const s = args?.search
    if (typeof s === 'string' && s && !ranInit.current) {
      ranInit.current = true
      const id = parseYtId(s)
      if (id) void playDirect(id)
      else void doSearch(s)
    }
  }, [args, doSearch, playDirect])

  useVoiceTyping((text) => setQ((prev) => (prev ? `${prev} ${text}` : text)))

  /* ---------------- derived ---------------- */
  const embedSrc = playing
    ? `https://www.youtube-nocookie.com/embed/${playing.id}?autoplay=1&rel=0&enablejsapi=1&vq=hd1080${
        muted ? '&mute=1' : ''
      }${origin ? `&origin=${encodeURIComponent(origin)}` : ''}`
    : ''

  const generated = useMemo(() => (playing ? genComments(playing.id) : []), [playing])
  const allCmts = useMemo(
    () => (playing ? [...(myCmts[playing.id] || []), ...generated] : []),
    [playing, myCmts, generated]
  )
  const reaction = playing ? likes[playing.id] : undefined
  const likeCount = useMemo(() => fmtCount(synthLikes(playing?.id || '') + (reaction === 'like' ? 1 : 0)), [playing, reaction])
  const subCount = useMemo(() => (channel ? synthSubs(channel) : ''), [channel])
  const isNew = playing ? /hour|minute/.test(playing.published || '') : false

  const watchMeta = playing
    ? [playing.views || '', fmtAge(playing.published)].filter(Boolean).join(' · ')
    : ''

  return (
    <WifiGate app="YouTube">
      <div className="@container relative flex h-full w-full flex-col overflow-hidden bg-[#0f0f0f] text-slate-100">
        {/* ================= header: logo + search ================= */}
        <header className="flex h-14 flex-none items-center gap-3 border-b border-white/[0.06] px-3 sm:px-4">
          <button
            type="button"
            onClick={goHome}
            className="flex flex-none items-center gap-2.5 rounded-lg px-1 py-1 transition-opacity hover:opacity-85"
            title="Home"
            aria-label="YouTube home"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 shadow-lg shadow-red-600/25">
              <Play className="ml-0.5 h-4 w-4 fill-white text-white" />
            </span>
            <span className="hidden text-[15px] font-bold tracking-tight @[640px]:inline">YouTube</span>
          </button>

          <form
            className="flex min-w-0 flex-1 justify-center"
            onSubmit={(e) => {
              e.preventDefault()
              onSubmit()
            }}
          >
            <div className="flex h-10 w-full max-w-2xl items-center overflow-hidden rounded-full border border-white/[0.08] bg-white/[0.06] transition-colors focus-within:border-red-500/50 focus-within:bg-white/[0.09]">
              <input
                ref={searchInputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search or paste a YouTube link…"
                aria-label="Search YouTube"
                className="h-full min-w-0 flex-1 bg-transparent px-4 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                title="Search"
                aria-label="Search"
                className="flex h-full w-12 flex-none items-center justify-center border-l border-white/[0.06] text-slate-300 transition-colors hover:text-white"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              </button>
            </div>
          </form>

          <div className="flex flex-none items-center gap-1.5">
            {/* Task 79 — Shorts button: the vertical reel lives one click away */}
            <button
              type="button"
              onClick={() => openShortsAt(shorts.length ? shorts : [], shortsIdx)}
              className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
                view === 'shorts' ? 'bg-white text-[#0f0f0f]' : 'bg-white/[0.08] text-slate-100 hover:bg-white/[0.16]'
              }`}
              title="Shorts — swipe the vertical reel"
              aria-label="Open Shorts"
            >
              <Zap className={`h-4 w-4 ${view === 'shorts' ? '' : 'text-rose-400'}`} />
              <span className="hidden @[520px]:inline">Shorts</span>
            </button>
            <span className="hidden flex-none items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.05] px-2.5 py-1 text-[10px] font-semibold tracking-wide text-slate-300 @[900px]:flex">
              <MonitorPlay className="h-3.5 w-3.5 text-red-400" /> HD
            </span>
          </div>
        </header>

        {/* ================= body ================= */}
        {playing ? (
          /* ---------- watch page ---------- */
          <div className="flex min-h-0 flex-1 flex-col @[980px]:flex-row">
            <div className="os-scroll min-h-0 flex-1 overflow-y-auto">
              {/* player + floating info rail */}
              <div ref={screenRef} className="relative aspect-video max-h-[62vh] w-full flex-none bg-black @[980px]:rounded-b-none">
                <iframe
                  key={playing.id}
                  ref={iframeRef}
                  src={embedSrc}
                  title={playing.title}
                  className="absolute inset-0 h-full w-full border-0"
                  allow="fullscreen; autoplay; clipboard-write; encrypted-media; picture-in-picture"
                  allowFullScreen
                />
                {/* right-edge rail — Description / Comments (desktop YouTube style) */}
                <div className="absolute top-3 right-2 z-10 flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDrawer(drawer === 'desc' ? 'none' : 'desc')}
                    title="Description"
                    aria-label="Description"
                    className={`flex h-[52px] w-[46px] flex-col items-center justify-center gap-0.5 rounded-xl border backdrop-blur-md transition-colors ${
                      drawer === 'desc'
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-black/45 text-white hover:bg-black/70'
                    }`}
                  >
                    <Info className="h-4 w-4" />
                    <span className="text-[8.5px] leading-none font-medium">Description</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawer(drawer === 'comments' ? 'none' : 'comments')}
                    title="Comments"
                    aria-label="Comments"
                    className={`flex h-[52px] w-[46px] flex-col items-center justify-center gap-0.5 rounded-xl border backdrop-blur-md transition-colors ${
                      drawer === 'comments'
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-black/45 text-white hover:bg-black/70'
                    }`}
                  >
                    <MessageSquare className="h-4 w-4" />
                    <span className="text-[8.5px] leading-none font-medium">Comments</span>
                  </button>
                </div>
              </div>

              {/* title + meta */}
              <div className="px-3 pt-3 pb-2 sm:px-4">
                <div className="flex items-start justify-between gap-3">
                  <h1 className="min-w-0 text-[16px] leading-[22px] font-semibold text-slate-100 @[900px]:text-[18px]">
                    {playing.title}
                  </h1>
                  {watchMeta && (
                    <span className="mt-0.5 flex-none text-[11px] whitespace-nowrap text-slate-400">
                      {watchMeta}
                      {isNew && <span className="ml-1.5 rounded bg-white/10 px-1 py-0.5 text-[9px] font-semibold">New</span>}
                    </span>
                  )}
                </div>

                {/* channel row + actions */}
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ChannelAvatar name={channel} size={38} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-[13.5px] font-medium text-slate-100">
                        <span className="truncate">{channel || 'YouTube'}</span>
                        {(playing.verified || !playing.channel) && <BadgeCheck className="h-3.5 w-3.5 flex-none text-slate-300" />}
                      </div>
                      <div className="text-[11px] text-slate-500">{subCount ? `${subCount} subscribers` : 'on YouTube'}</div>
                    </div>
                    <button
                      type="button"
                      onClick={toggleSub}
                      disabled={!channel}
                      className={`ml-1 h-9 flex-none rounded-full px-4 text-xs font-semibold transition-colors disabled:opacity-40 ${
                        subs[channel]
                          ? 'bg-white/[0.08] text-slate-100 hover:bg-white/[0.14]'
                          : 'bg-white text-[#0f0f0f] hover:bg-white/90'
                      }`}
                    >
                      {subs[channel] ? 'Subscribed' : 'Subscribe'}
                    </button>
                  </div>

                  <span className="hidden flex-1 @[640px]:block" />

                  <div className="flex flex-wrap items-center gap-2">
                    {/* like / dislike segmented pill */}
                    <span className="flex h-9 flex-none items-center overflow-hidden rounded-full bg-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => react('like')}
                        title="Like"
                        aria-label="Like"
                        aria-pressed={reaction === 'like'}
                        className={`flex h-full items-center gap-1.5 px-3.5 text-xs font-medium transition-colors hover:bg-white/[0.12] ${
                          reaction === 'like' ? 'text-sky-400' : 'text-slate-100'
                        }`}
                      >
                        <ThumbsUp className="h-4 w-4" /> {likeCount}
                      </button>
                      <span className="h-5 w-px flex-none bg-white/15" />
                      <button
                        type="button"
                        onClick={() => react('dislike')}
                        title="Dislike"
                        aria-label="Dislike"
                        aria-pressed={reaction === 'dislike'}
                        className={`flex h-full items-center px-3.5 transition-colors hover:bg-white/[0.12] ${
                          reaction === 'dislike' ? 'text-red-400' : 'text-slate-100'
                        }`}
                      >
                        <ThumbsDown className="h-4 w-4" />
                      </button>
                    </span>
                    <Pill label="Share" onClick={share}>
                      <Share2 className="h-4 w-4" /> Share
                    </Pill>
                    <Pill label="Save to Watch Later" onClick={toggleSave} active={!!(playing && saved[playing.id])}>
                      <Bookmark className={`h-4 w-4 ${playing && saved[playing.id] ? 'fill-current' : ''}`} />
                      {playing && saved[playing.id] ? 'Saved' : 'Save'}
                    </Pill>
                    <Pill label="More actions" onClick={() => setDrawer('desc')}>
                      <Ellipsis className="h-4 w-4" />
                    </Pill>
                  </div>
                </div>

                {/* quick description snippet (expandable) */}
                <button
                  type="button"
                  onClick={() => setDrawer('desc')}
                  className="mt-3 block w-full rounded-xl bg-white/[0.06] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.1]"
                >
                  <span className="block text-[11.5px] font-medium text-slate-200">
                    {[playing.views || 'HD stream', playing.published || 'recent upload', 'on REDSEC YouTube'].filter(Boolean).join(' · ')}
                  </span>
                  <span className="mt-0.5 line-clamp-1 block text-[11.5px] text-slate-400">
                    Streaming inside the OS in HD — tap to open the full description…
                  </span>
                </button>

                {/* player controls */}
                <div className="mt-3 flex flex-wrap items-center gap-2 pb-3">
                  <Pill label="Home" onClick={goHome} active={false}>
                    <MonitorPlay className="h-4 w-4" /> Home
                  </Pill>
                  <Pill label="Play next video" onClick={playNext}>
                    <SkipForward className="h-4 w-4" /> Next
                  </Pill>
                  <Pill label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute} active={muted}>
                    {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />} {muted ? 'Muted' : 'Sound'}
                  </Pill>
                  <Pill label={isFull ? 'Exit full screen' : 'Full screen'} onClick={toggleFullscreen} active={isFull}>
                    {isFull ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />} Full screen
                  </Pill>
                </div>
              </div>
            </div>

            {/* ---------- up-next rail ---------- */}
            <aside className="flex min-h-0 flex-none flex-col border-t border-white/[0.06] @[980px]:h-auto @[980px]:w-[330px] @[980px]:flex-none @[980px]:border-t-0 @[980px]:border-l">
              <div className="flex flex-none items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                <h3 className="text-xs font-semibold tracking-wider text-slate-300 uppercase">
                  {suggesting ? 'Suggested for you' : 'Up next'}
                  {suggesting && <Loader2 className="ml-1.5 inline h-3 w-3 animate-spin text-slate-500" />}
                </h3>
                <span className="min-w-0 max-w-[55%] truncate text-[10px] text-slate-500">{guideLabel}</span>
              </div>
              <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                {guide.length ? (
                  <div className="flex flex-col gap-0.5">
                    {guide.map((item) => (
                      <RailCard key={item.id} item={item} active={playing.id === item.id} onPlay={onPlay} />
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
                    <Loader2 className={guideLoading ? 'h-5 w-5 animate-spin text-slate-500' : 'hidden'} />
                    <p className="text-[11px] text-slate-500">{guideLoading ? 'Loading feed…' : 'Run a search to build the queue.'}</p>
                  </div>
                )}
              </div>
            </aside>
          </div>
        ) : view === 'shorts' ? (
          /* ============ Task 79 — SHORTS REEL: vertical player, arrows/swipe/keys ============ */
          <div className="relative flex min-h-0 flex-1 flex-col items-center overflow-hidden bg-black">
            {/* top bar */}
            <div className="flex w-full flex-none items-center gap-2 px-3 py-2">
              <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-white">
                <Zap className="h-4 w-4 text-rose-500" /> Shorts
              </span>
              <span className="text-[10px] text-slate-400">{shorts.length ? `${shortsIdx + 1} / ${shorts.length}` : ''}</span>
              <div className="ml-auto flex items-center gap-1.5">
                {SHORTS_TOPICS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => { setShortsTopic(t); void loadShorts(t) }}
                    className={`h-7 rounded-full px-2.5 text-[10.5px] font-medium transition-colors ${
                      shortsTopic === t ? 'bg-white text-black' : 'bg-white/[0.1] text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {t.replace(' shorts', '')}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void loadShorts(shortsTopic)}
                  title="Fresh shorts"
                  aria-label="Refresh shorts"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.1] text-slate-100 hover:bg-white/20"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${shortsLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={goHome}
                  title="Back to home"
                  aria-label="Close shorts"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.1] text-slate-100 hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* vertical player — 9:16, swipe + arrow keys */}
            {shortsLoading && shorts.length === 0 ? (
              <div className="flex flex-1 items-center justify-center text-slate-500">
                <Loader2 className="h-7 w-7 animate-spin" />
              </div>
            ) : shorts[shortsIdx] ? (
              <div
                className="relative flex min-h-0 flex-1 items-center justify-center gap-3 pb-2"
                onTouchStart={(e) => { (e.currentTarget as HTMLElement).dataset.tsy = String(e.touches[0].clientY) }}
                onTouchEnd={(e) => {
                  const el = e.currentTarget as HTMLElement
                  const dy = e.changedTouches[0].clientY - Number(el.dataset.tsy || 0)
                  if (dy < -48) shortsNext()
                  else if (dy > 48) shortsPrev()
                }}
              >
                <div className="relative h-full max-h-[calc(100vh-96px)] overflow-hidden rounded-2xl bg-black ring-1 ring-white/10" style={{ aspectRatio: '9 / 16' }}>
                  <iframe
                    key={shorts[shortsIdx].id}
                    src={`https://www.youtube-nocookie.com/embed/${shorts[shortsIdx].id}?autoplay=1&loop=1&playlist=${shorts[shortsIdx].id}&rel=0&modestbranding=1&playsinline=1${muted ? '&mute=1' : ''}${origin ? `&origin=${encodeURIComponent(origin)}` : ''}`}
                    title={shorts[shortsIdx].title}
                    className="absolute inset-0 h-full w-full border-0"
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                    allowFullScreen
                  />
                  <div className="pointer-events-none absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-3.5 pt-8 pb-3">
                    <p className="line-clamp-2 text-[13px] font-semibold text-white">{shorts[shortsIdx].title}</p>
                    {shorts[shortsIdx].channel && (
                      <p className="mt-0.5 text-[11px] text-white/70">{shorts[shortsIdx].channel} · Shorts</p>
                    )}
                  </div>
                </div>
                {/* flip rail */}
                <div className="flex flex-col gap-2 self-center">
                  <button type="button" onClick={shortsPrev} disabled={shortsIdx === 0} title="Previous short (↑)"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.12] text-white transition-colors hover:bg-white/25 disabled:opacity-30">
                    <ChevronUp className="h-5 w-5" />
                  </button>
                  <button type="button" onClick={shortsNext} disabled={shortsIdx >= shorts.length - 1} title="Next short (↓)"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.12] text-white transition-colors hover:bg-white/25 disabled:opacity-30">
                    <ChevronDown className="h-5 w-5" />
                  </button>
                  <button type="button" onClick={toggleMute} title={muted ? 'Unmute' : 'Mute'}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.12] text-white transition-colors hover:bg-white/25">
                    {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                <Zap className="h-9 w-9 text-rose-500" />
                <p className="text-sm font-semibold text-slate-200">No shorts on this topic right now</p>
                <button type="button" onClick={() => void loadShorts('trending shorts')} className="h-9 rounded-full bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-500">
                  Try trending shorts
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-6 sm:px-4">
            <div className="sticky top-0 z-10 -mx-3 mb-3 flex gap-2 overflow-x-auto bg-[#0f0f0f]/95 px-3 py-2.5 backdrop-blur-sm sm:-mx-4 sm:px-4">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void doSearch(s)}
                  className={`h-8 flex-none rounded-lg px-3 text-xs font-medium transition-colors ${
                    guideLabel === s ? 'bg-white text-[#0f0f0f]' : 'bg-white/[0.08] text-slate-200 hover:bg-white/[0.16]'
                  }`}
                >
                  {s}
                </button>
              ))}
              {/* Task 79 — fresh trending with one tap */}
              <button
                type="button"
                onClick={() => void refreshFeed()}
                className="ml-auto flex h-8 flex-none items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] px-3 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/[0.14]"
                title="Refresh — new videos and shorts"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading || guideLoading ? 'animate-spin text-red-400' : 'text-red-400'}`} /> Refresh
              </button>
            </div>

            {/* ============ Task 79 — SHORTS SHELF ============ */}
            {shorts.length > 0 && (
              <section className="mb-4">
                <div className="mb-1.5 flex items-center gap-2">
                  <Zap className="h-4 w-4 text-rose-500" />
                  <h2 className="text-[13px] font-semibold text-slate-200">Shorts</h2>
                  <button type="button" onClick={() => openShortsAt(shorts, 0)} className="text-[11px] font-semibold text-rose-400 hover:text-rose-300">Open reel →</button>
                </div>
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {shorts.slice(0, 12).map((s, i) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => openShortsAt(shorts, i)}
                      className="group w-[118px] flex-none text-left"
                      title={s.title}
                    >
                      <span className="relative block overflow-hidden rounded-xl bg-gradient-to-b from-[#1f1f27] to-[#141419] ring-1 ring-white/8 transition-transform group-hover:scale-[1.03]" style={{ aspectRatio: '9 / 16' }}>
                        <img
                          src={`https://i.ytimg.com/vi/${s.id}/hq720.jpg`}
                          alt=""
                          loading="lazy"
                          className="absolute inset-0 h-full w-full object-cover"
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
                        />
                        <span className="absolute inset-x-0 bottom-0 line-clamp-2 bg-gradient-to-t from-black/85 to-transparent px-1.5 pt-5 pb-1.5 text-[9.5px] font-medium leading-tight text-white">
                          {s.title}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {note && !loading && !guideLoading && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2">
                <span className="min-w-0 truncate text-[11px] text-red-200/90">{note}</span>
                {failed && (
                  <button
                    type="button"
                    onClick={retrySearch}
                    className="h-8 flex-none rounded-full bg-red-600 px-3.5 text-[11px] font-medium text-white transition-colors hover:bg-red-500"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {loading || guideLoading ? (
              <div className="grid grid-cols-1 gap-x-3 gap-y-5 @[560px]:grid-cols-2 @[900px]:grid-cols-3 @[1240px]:grid-cols-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i}>
                    <span className="block aspect-video w-full animate-pulse rounded-xl bg-white/[0.06]" />
                    <span className="mt-2 block h-3.5 w-11/12 animate-pulse rounded bg-white/[0.06]" />
                    <span className="mt-1.5 block h-3 w-2/5 animate-pulse rounded bg-white/[0.04]" />
                  </div>
                ))}
              </div>
            ) : guide.length ? (
              <>
                <h2 className="mb-2 text-[13px] font-semibold text-slate-300">
                  {guideLabel === 'TRENDING' ? 'Trending now' : `Results for “${guideLabel}”`}
                  <span className="ml-2 text-[11px] font-normal text-slate-500">{guide.length} videos</span>
                </h2>
                <div className="grid grid-cols-1 gap-x-3 gap-y-5 @[560px]:grid-cols-2 @[900px]:grid-cols-3 @[1240px]:grid-cols-4">
                  {guide.map((item) => (
                    <GridCard key={item.id} item={item} onPlay={onPlay} />
                  ))}
                </div>
              </>
            ) : !shorts.length ? (
              <div className="flex flex-col items-center gap-3 py-16 text-center">
                <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-600/10 ring-1 ring-red-500/25">
                  <MonitorPlay className="h-8 w-8 text-red-400" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-100">Search YouTube</p>
                  <p className="mt-1 text-xs text-slate-400">Find anything or paste a link above.</p>
                </div>
                <button
                  type="button"
                  onClick={focusSearch}
                  className="h-9 rounded-full bg-red-600 px-4 text-xs font-medium text-white transition-colors hover:bg-red-500"
                >
                  Start searching
                </button>
              </div>
            ) : null}
          </div>
        )}

        {/* ================= right drawer: Description / Comments ================= */}
        {drawer !== 'none' && playing && (
          <>
            <button
              type="button"
              aria-label="Close panel"
              onClick={() => setDrawer('none')}
              className="absolute inset-0 z-30 bg-black/45 backdrop-blur-[2px]"
            />
            <aside
              role="dialog"
              aria-label={drawer === 'desc' ? 'Video description' : 'Comments'}
              className="absolute top-0 right-0 z-40 flex h-full w-[350px] max-w-[88%] flex-col border-l border-white/10 bg-[#141414] shadow-2xl"
            >
              <div className="flex h-13 flex-none items-center justify-between border-b border-white/[0.07] px-4 py-3.5">
                <h3 className="text-sm font-semibold text-slate-100">{drawer === 'desc' ? 'Description' : `Comments · ${allCmts.length}`}</h3>
                <button
                  type="button"
                  onClick={() => setDrawer('none')}
                  title="Close"
                  aria-label="Close panel"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {drawer === 'desc' ? (
                <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 text-[12.5px] leading-relaxed text-slate-300">
                  <p className="font-semibold text-slate-100">{playing.title}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate-400">
                    <ChannelAvatar name={channel} size={26} />
                    <span className="font-medium text-slate-200">{channel || 'YouTube'}</span>
                    {playing.verified && <BadgeCheck className="h-3 w-3 text-slate-300" />}
                    {subCount && <span>· {subCount} subscribers</span>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {[playing.views, playing.published, playing.duration ? (playing.live ? 'LIVE' : playing.duration) : 'HD'].filter(Boolean).map((t) => (
                      <span key={t} className="rounded-md bg-white/[0.07] px-2 py-1 text-[10.5px] text-slate-300">
                        {t}
                      </span>
                    ))}
                  </div>
                  <p className="mt-4 text-slate-300">
                    Streaming from YouTube inside REDSEC OS — pinned in HD for this screen. Use the controls below the player
                    for sound, fullscreen and the next video.
                  </p>
                  <p className="mt-3 text-slate-400">
                    {channel ? `${channel} publishes` : 'This channel publishes'} new videos regularly — hit Subscribe to keep
                    them in your feed. Share copies a direct link you can paste in Chat, Mail or anywhere else.
                  </p>
                  <p className="mt-3 text-[12px] text-slate-500">
                    #{(playing.title.match(/[A-Za-z0-9]{4,}/g) || ['video', 'hd', 'redsec']).slice(0, 3).map((w) => w.toLowerCase()).join(' #')}
                  </p>
                </div>
              ) : (
                <>
                  <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3">
                    {allCmts.length ? (
                      <ul className="space-y-4">
                        {allCmts.map((c, i) => (
                          <li key={`${c.user}:${i}`} className="flex gap-2.5">
                            <ChannelAvatar name={c.user} size={30} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className={`font-semibold ${c.mine ? 'text-sky-300' : 'text-slate-200'}`}>@{c.user}</span>
                                <span className="text-slate-500">{c.age}</span>
                              </div>
                              <p className="mt-0.5 text-[12px] leading-5 break-words text-slate-200">{c.text}</p>
                              <div className="mt-1 flex items-center gap-3 text-[10.5px] text-slate-500">
                                <span className="inline-flex items-center gap-1">
                                  <ThumbsUp className="h-3 w-3" /> {c.likes ? fmtCount(c.likes) : ''}
                                </span>
                                <span className="cursor-pointer hover:text-slate-300">Reply</span>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="py-8 text-center text-[11.5px] text-slate-500">No comments yet — be the first.</p>
                    )}
                  </div>
                  <div className="flex flex-none items-center gap-2 border-t border-white/[0.07] px-3 py-3">
                    <ChannelAvatar name="qa_user" size={28} />
                    <input
                      value={cmtInput}
                      onChange={(e) => setCmtInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') postComment()
                      }}
                      placeholder="Add a comment…"
                      aria-label="Add a comment"
                      className="h-9 min-w-0 flex-1 rounded-full border border-white/[0.1] bg-white/[0.05] px-3.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-red-500/50 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={postComment}
                      disabled={!cmtInput.trim()}
                      className="h-9 flex-none rounded-full bg-red-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-40"
                    >
                      Comment
                    </button>
                  </div>
                </>
              )}
            </aside>
          </>
        )}
      </div>
    </WifiGate>
  )
}
