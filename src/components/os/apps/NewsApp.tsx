// REDSEC v7.0 — News (Google News RSS via /api/news, full in-app article reader)
// Opening a story NEVER redirects to the publisher's website any more — the
// /api/news/article engine pulls the complete article into the OS: hero image,
// headline, meta and every paragraph, rendered in a distraction-free reader.
// If a publisher blocks extraction, the REDSEC AI desk writes the full briefing
// from live web sources instead. Reading stays inside the app, always.
'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AArrowDown, AArrowUp, ExternalLink, Loader2, Newspaper, RefreshCw, Search, ShieldAlert, X } from 'lucide-react'
import { AppShell, EmptyState, TBtn, Toolbar, WifiGate, useVoiceTyping } from './_shared'

interface NewsItem {
  title: string
  link: string
  pubDate: string
  source: string
}

interface ArticleData {
  ok: boolean
  url: string
  title: string
  source: string
  pubDate: string
  hero: string
  description: string
  paragraphs: string[]
  wordCount: number
  method: 'extract' | 'ai'
  error?: string
  sources?: Array<{ name: string; url: string }>
}

const CATS = [
  { id: 'latest', label: 'Latest' },
  { id: 'nation', label: 'Nation' },
  { id: 'world', label: 'Global' },
  { id: 'tech', label: 'Tech' },
  { id: 'sports', label: 'Sports' },
  { id: 'business', label: 'Business' },
] as const

function timeAgo(pubDate: string): string {
  const t = Date.parse(pubDate)
  if (Number.isNaN(t)) return ''
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.round(hrs / 60 / 24)
  return days < 7 ? `${days}d ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function NewsCard({ item, featured, onOpen }: { item: NewsItem; featured?: boolean; onOpen: (i: NewsItem) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className={`group flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 text-left transition-all hover:border-orange-400/40 hover:bg-white/[0.06] ${
        featured ? 'sm:col-span-2' : ''
      }`}
    >
      <div>
        <div className={`font-medium leading-snug text-slate-100 group-hover:text-white ${featured ? 'text-[15px]' : 'text-[13px]'}`}>
          {item.title}
        </div>
        {!featured && <div className="mt-2 line-clamp-2 text-[11px] leading-4 text-slate-500">{item.source}</div>}
      </div>
      <div className="mt-3 flex items-center gap-2 text-[11px]">
        <span className="rounded-full bg-orange-400/10 px-2 py-0.5 font-medium text-orange-300">{item.source}</span>
        <span className="text-slate-500">{timeAgo(item.pubDate)}</span>
      </div>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* the full-detail reader — the article lives inside the app            */
/* ------------------------------------------------------------------ */

function ArticleReader({ item, onClose }: { item: NewsItem; onClose: () => void }) {
  const [art, setArt] = useState<ArticleData | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [fontPx, setFontPx] = useState(15)
  const [heroErr, setHeroErr] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    setArt(null)
    setHeroErr(false)
    try {
      const p = new URLSearchParams({
        url: item.link,
        title: item.title,
        source: item.source,
        date: item.pubDate,
      })
      const res = await fetch(`/api/news/article?${p.toString()}`)
      const j = (await res.json()) as ArticleData
      if (j.ok && j.paragraphs?.length) {
        setArt(j)
      } else {
        setErr(j.error === 'bad_url' ? 'This story link could not be resolved.' : 'The full article could not be brought in — the publisher blocked it and the AI desk had no material either.')
      }
    } catch {
      setErr('The article engine is unreachable right now. Check the connection and retry.')
    } finally {
      setLoading(false)
    }
  }, [item])

  useEffect(() => {
    void load()
  }, [load])

  const shownTitle = art?.title || item.title
  const shownSource = art?.source || item.source
  const shownDate = art?.pubDate || item.pubDate

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#0e1320]" role="dialog" aria-label={`Reading: ${item.title}`}>
      <Toolbar>
        <TBtn title="Back to the feed" onClick={onClose}>
          <X className="h-4 w-4" />
        </TBtn>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-slate-200">{shownTitle}</div>
          <div className="truncate text-[10px] text-slate-500">
            {shownSource} · {timeAgo(shownDate)} · full article, inside REDSEC
          </div>
        </div>
        {art && (
          <>
            <TBtn title="Smaller text" onClick={() => setFontPx((f) => Math.max(12, f - 1))}>
              <AArrowDown className="h-4 w-4" />
            </TBtn>
            <TBtn title="Bigger text" onClick={() => setFontPx((f) => Math.min(22, f + 1))}>
              <AArrowUp className="h-4 w-4" />
            </TBtn>
          </>
        )}
        <TBtn title="Open the original page in a new tab" onClick={() => window.open(art?.url || item.link, '_blank')}>
          <ExternalLink className="h-4 w-4" />
        </TBtn>
      </Toolbar>

      <div className="os-scroll min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div className="mx-auto max-w-2xl px-5 py-6">
            <div className="h-56 w-full animate-pulse rounded-xl bg-white/[0.05]" />
            <div className="mt-5 h-6 w-4/5 animate-pulse rounded bg-white/[0.07]" />
            <div className="mt-2 h-3 w-1/3 animate-pulse rounded bg-white/[0.05]" />
            <div className="mt-6 space-y-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-3.5 w-full animate-pulse rounded bg-white/[0.05]" style={{ width: `${90 - (i % 4) * 8}%` }} />
              ))}
            </div>
            <div className="mt-6 flex items-center justify-center gap-2 text-[11px] text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-300" />
              Bringing the full article into REDSEC…
            </div>
          </div>
        ) : err ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <ShieldAlert className="h-8 w-8 text-rose-300/70" />
            <div className="max-w-sm text-xs leading-relaxed text-slate-400">{err}</div>
            <div className="flex items-center gap-2">
              <TBtn onClick={() => void load()}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </TBtn>
              <TBtn onClick={() => window.open(item.link, '_blank')}>
                <ExternalLink className="h-3.5 w-3.5" /> Open original
              </TBtn>
            </div>
          </div>
        ) : art ? (
          <article className="mx-auto max-w-2xl px-5 py-6">
            {/* hero */}
            {art.hero && !heroErr && (
              <img
                src={art.hero}
                alt={art.title || 'article hero image'}
                onError={() => setHeroErr(true)}
                className="max-h-72 w-full rounded-xl border border-white/10 object-cover"
              />
            )}

            {/* headline block */}
            <h1 className="mt-5 text-[21px] font-bold leading-snug text-white">{shownTitle}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="rounded-full bg-orange-400/10 px-2.5 py-1 font-semibold text-orange-300">{shownSource}</span>
              {shownDate && !Number.isNaN(Date.parse(shownDate)) && (
                <span className="text-slate-500">{new Date(shownDate).toLocaleString(undefined, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</span>
              )}
              {art.wordCount > 0 && <span className="text-slate-500">· {art.wordCount.toLocaleString()} words</span>}
              <span
                className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                  art.method === 'ai' ? 'bg-violet-500/15 text-violet-300' : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {art.method === 'ai' ? 'AI full briefing · live web' : 'full text · extracted'}
              </span>
            </div>

            {art.description && (
              <p className="mt-4 border-l-2 border-orange-400/50 pl-3 text-[13px] italic leading-relaxed text-slate-300">{art.description}</p>
            )}

            {/* the body */}
            <div className="mt-5 space-y-4">
              {art.paragraphs.map((p, i) => (
                <p key={i} className="leading-relaxed text-slate-200" style={{ fontSize: fontPx, lineHeight: 1.75 }}>
                  {p}
                </p>
              ))}
            </div>

            {/* AI source list */}
            {art.method === 'ai' && art.sources && art.sources.length > 0 && (
              <div className="mt-7 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="text-[10px] font-bold uppercase tracking-wider text-violet-300">Sources the briefing was built from</div>
                <ul className="mt-2 space-y-1.5">
                  {art.sources.map((s) => (
                    <li key={s.url} className="flex items-center gap-2 text-[11px]">
                      <ExternalLink className="h-3 w-3 flex-none text-slate-500" />
                      <button type="button" onClick={() => window.open(s.url, '_blank')} className="min-w-0 flex-1 truncate text-left text-slate-400 hover:text-orange-300" title={s.url}>
                        {s.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-8 flex items-center justify-between border-t border-white/10 pt-4 pb-2">
              <span className="text-[10px] text-slate-600">Read inside REDSEC — no redirect, no leaving the OS</span>
              <TBtn onClick={onClose}>
                <X className="h-3.5 w-3.5" /> Done
              </TBtn>
            </div>
          </article>
        ) : null}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */

export default function NewsApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const [cat, setCat] = useState('latest')
  const [items, setItems] = useState<NewsItem[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<NewsItem | null>(null)

  const load = useCallback(async (catId: string) => {
    setCat(catId)
    setLoading(true)
    setErr('')
    try {
      const res = await fetch(`/api/news?cat=${encodeURIComponent(catId)}`)
      const j = (await res.json()) as { items?: NewsItem[]; error?: string }
      setItems(j.items ?? [])
      if (!j.items?.length) setErr(j.error || 'No stories returned for this category.')
    } catch {
      setErr('News feed failed. Check the connection and retry.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const initial = typeof args?.search === 'string' && args.search.trim() ? `search:${args.search.trim()}` : 'latest'
    void load(initial)
  }, [load, args])

  useVoiceTyping((text) => setQ((prev) => (prev ? `${prev} ${text}` : text)))

  const doSearch = () => {
    const query = q.trim()
    if (query) void load(`search:${query}`)
  }

  const activeLabel = useMemo(
    () => (cat.startsWith('search:') ? `Search: ${cat.slice(7)}` : (CATS.find((c) => c.id === cat)?.label ?? 'Latest')),
    [cat],
  )

  return (
    <WifiGate app="News">
      <AppShell>
        <div className="relative flex min-h-0 flex-1 flex-col">
        <Toolbar>
          <Newspaper className="mx-1 h-4 w-4 flex-none text-orange-300" />
          <div className="relative mx-1 min-w-0 flex-1">
            <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && doSearch()}
              placeholder="Search news…"
              className="h-9 w-full rounded-full border border-white/10 bg-[#0e1320] pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-orange-400/60 focus:ring-2 focus:ring-orange-400/20 focus:outline-none"
            />
          </div>
          <TBtn title="Search" onClick={doSearch}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          </TBtn>
        </Toolbar>

        {/* category tabs */}
        <div className="os-scroll flex flex-none items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-[#121724] px-2.5 py-1.5">
          {CATS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => void load(c.id)}
              className={`h-7 flex-none rounded-full px-3.5 text-[11px] font-medium transition-colors ${
                cat === c.id ? 'bg-orange-400/90 text-white' : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
          {cat.startsWith('search:') && (
            <span className="flex h-7 items-center gap-1.5 rounded-full bg-orange-400/15 px-3 text-[11px] text-orange-200">
              “{activeLabel.slice(8)}”
              <button type="button" aria-label="Clear search" onClick={() => void load('latest')}>
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>

        {/* content */}
        <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className={`animate-pulse rounded-xl border border-white/10 bg-white/[0.03] p-4 ${i === 0 ? 'sm:col-span-2' : ''}`}>
                  <div className="h-4 w-full rounded bg-white/[0.07]" />
                  <div className="mt-2 h-4 w-2/3 rounded bg-white/[0.07]" />
                  <div className="mt-4 h-3 w-1/3 rounded bg-white/[0.05]" />
                </div>
              ))}
            </div>
          ) : err ? (
            <div className="flex flex-col items-center gap-3">
              <EmptyState icon="📰" title="Couldn't load the feed" sub={err} />
              <TBtn onClick={() => void load(cat)}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </TBtn>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {items.map((item, i) => (
                <NewsCard key={`${item.link}-${i}`} item={item} featured={i === 0} onOpen={setOpen} />
              ))}
            </div>
          )}
        </div>

        {/* full-detail reader — the article itself, rendered in-app */}
        {open && <ArticleReader item={open} onClose={() => setOpen(null)} />}
        </div>
      </AppShell>
    </WifiGate>
  )
}
