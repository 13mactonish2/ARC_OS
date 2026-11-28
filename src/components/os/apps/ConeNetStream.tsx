// REDSEC 6.0 BlueStringRay — Task 57 : Cone Player network streams.
// "Copy-paste a link to play any music" — this module adds VLC's classic
// "Open Network Stream" flow to Cone Player:
//   • ConeLinkDialog  — paste one or many links, live analysis (direct file /
//     YouTube / unknown), clipboard auto-paste, recent-links history
//   • YtStage         — real YouTube playback engine (iframe widget API) with
//     an imperative handle so the VLC-style controls drive it
//   • analyzeLinks()  — pure link classification used by both
'use client'

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { ClipboardPaste, Globe, Link2, Loader2, Music2, Play, Plus, Trash2, X, Youtube } from 'lucide-react'

/* ------------------------------------------------------------------ */
/* link classification                                                 */
/* ------------------------------------------------------------------ */

export type LinkPlan = 'direct' | 'youtube' | 'probe' | 'invalid'

export interface AnalyzedLink {
  raw: string
  url: string // normalized (scheme prepended, trimmed)
  plan: LinkPlan
  kind: 'audio' | 'video' | 'yt' | 'unknown'
  host: string
  title: string // best-guess from the URL path
  ytId?: string
  note: string
}

const AUDIO_EXT = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|wma|aiff?|weba|mid)(\?|#|$)/i
const VIDEO_EXT = /\.(mp4|webm|mov|mkv|avi|m4v|ogv|3gp|ts|m3u8|mpd)(\?|#|$)/i

/** extracts a video id from youtu.be / watch?v= / shorts/ / embed/ / live/ links or a bare id */
export function parseYtId(raw: string): string | null {
  const t = raw.trim()
  if (/^[\w-]{11}$/.test(t)) return t
  const m = t.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/i)
  return m ? m[1] : null
}

function normalize(raw: string): string {
  let t = raw.trim().replace(/^<|>$/g, '').replace(/^["']|["']$/g, '')
  if (!t) return ''
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = `https://${t}`
  return t
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function titleFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '')
    if (seg) {
      return seg.replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[+_-]+/g, ' ').trim() || seg
    }
    return u.hostname.replace(/^www\./, '')
  } catch {
    return 'network stream'
  }
}

/** split a pasted blob into candidate links (newlines, spaces, <> wrapped…) */
export function splitLinks(input: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (p: string) => {
    const norm = normalize(p)
    if (!norm || !/^https?:\/\//i.test(norm)) return
    const key = norm.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(norm)
  }
  for (const m of input.match(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) || []) push(m)
  /* a bare YouTube id is accepted only as a standalone token that looks like
     a real id (needs a digit / uppercase / - _ — rules out plain words) */
  for (const line of input.split(/\s+/)) {
    const t = line.trim()
    if (/^(?=.*[\dA-Z_-])[\w-]{11}$/.test(t)) push(t)
  }
  return out
}

export function analyzeLink(url: string): AnalyzedLink {
  const stripped = url.replace(/^https?:\/\//i, '')
  const yt = parseYtId(url) || parseYtId(stripped)
  if (yt && (/youtu\.?be/i.test(url) || !/\./.test(stripped))) {
    return {
      raw: url,
      url,
      plan: 'youtube',
      kind: 'yt',
      host: 'YouTube',
      title: 'YouTube music',
      ytId: yt,
      note: 'YouTube engine — full music playback',
    }
  }
  if (!/^https?:\/\//i.test(url)) {
    return { raw: url, url, plan: 'invalid', kind: 'unknown', host: hostOf(url), title: url, note: 'not a valid link' }
  }
  const clean = url.split('#')[0]
  if (AUDIO_EXT.test(clean)) {
    return { raw: url, url, plan: 'direct', kind: 'audio', host: hostOf(url), title: titleFromUrl(url), note: 'direct audio — native decode' }
  }
  if (VIDEO_EXT.test(clean)) {
    return { raw: url, url, plan: 'direct', kind: 'video', host: hostOf(url), title: titleFromUrl(url), note: 'direct video — native decode' }
  }
  return {
    raw: url,
    url,
    plan: 'probe',
    kind: 'unknown',
    host: hostOf(url),
    title: titleFromUrl(url),
    note: 'probing the host for a media stream…',
  }
}

export function analyzeInput(input: string): AnalyzedLink[] {
  return splitLinks(input).map(analyzeLink)
}

/* ------------------------------------------------------------------ */
/* link history (localStorage)                                         */
/* ------------------------------------------------------------------ */

export interface LinkRecord {
  url: string
  title: string
  ts: number
}

const LS_KEY = 'redsec5.cone.netlinks.v1'

export function loadLinkHistory(): LinkRecord[] {
  try {
    const raw = localStorage.getItem(LS_KEY)
    const arr = raw ? (JSON.parse(raw) as LinkRecord[]) : []
    return Array.isArray(arr) ? arr.slice(0, 8) : []
  } catch {
    return []
  }
}

export function rememberLinks(links: AnalyzedLink[]): LinkRecord[] {
  const prev = loadLinkHistory()
  const merged = [...prev]
  for (const l of links) {
    if (l.plan === 'invalid') continue
    const i = merged.findIndex((m) => m.url.toLowerCase() === l.url.toLowerCase())
    const rec: LinkRecord = { url: l.url, title: l.title, ts: Date.now() }
    if (i >= 0) merged.splice(i, 1)
    merged.unshift(rec)
  }
  const next = merged.slice(0, 8)
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(next))
  } catch {}
  return next
}

/* ------------------------------------------------------------------ */
/* ConeLinkDialog — the "Open Network Stream" dialog                   */
/* ------------------------------------------------------------------ */

export interface ProbePreview {
  url: string
  state: 'probing' | 'ok' | 'fail'
  kind?: 'audio' | 'video' | 'page' | 'other'
  title?: string
  size?: number | null
  host?: string
  message?: string
}

export function ConeLinkDialog({
  onClose,
  onAdd,
}: {
  onClose: () => void
  onAdd: (links: AnalyzedLink[], previews: ProbePreview[], autoplay: boolean) => void
}) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [probes, setProbes] = useState<Record<string, ProbePreview>>({})
  const [history, setHistory] = useState<LinkRecord[]>(() => loadLinkHistory())
  const [clipNote, setClipNote] = useState('')
  const taRef = useRef<HTMLTextAreaElement>(null)

  const analyzed = analyzeInput(input)

  /* auto-paste from clipboard on mount (the OS mounts this dialog fresh each time) */
  useEffect(() => {
    let cancelled = false
    navigator.clipboard
      ?.readText?.()
      .then((txt) => {
        if (cancelled) return
        const links = splitLinks(txt || '')
        if (links.length) {
          setInput(links.join('\n'))
          setClipNote('link pasted from clipboard')
        }
      })
      .catch(() => {})
    const t = window.setTimeout(() => taRef.current?.focus(), 60)
    return () => {
      cancelled = true
      window.clearTimeout(t)
    }
  }, [])

  /* probe unknown links live (audio/video/page detection) */
  useEffect(() => {
    const unknown = analyzed.filter((l) => l.plan === 'probe' && !probes[l.url])
    if (!unknown.length) return
    let cancelled = false
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 4000)
    Promise.all(
      unknown.map(async (l) => {
        try {
          const res = await fetch(`/api/cone/probe?url=${encodeURIComponent(l.url)}`, { signal: ctrl.signal })
          const j = (await res.json()) as { ok: boolean; kind?: string; title?: string; size?: number | null; host?: string; message?: string }
          return [l.url, j] as const
        } catch {
          return [l.url, { ok: false, message: 'probe timed out' }] as const
        }
      })
    ).then((pairs) => {
      if (cancelled) return
      setProbes((prev) => {
        const next = { ...prev }
        for (const [url, j] of pairs) {
          next[url] = j.ok
            ? { url, state: 'ok', kind: (j.kind as ProbePreview['kind']) || 'other', title: j.title, size: j.size, host: j.host }
            : { url, state: 'fail', message: j.message || 'host did not answer the probe' }
        }
        return next
      })
      clearTimeout(timer)
    })
    return () => {
      cancelled = true
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [input, open])

  const submit = (autoplay: boolean) => {
    if (!analyzed.length || busy) return
    setBusy(true)
    // resolve YouTube titles best-effort via the OS oEmbed proxy before queueing
    const ytIds = analyzed.filter((l) => l.plan === 'youtube' && l.ytId).map((l) => l.ytId as string)
    const titles: Record<string, string> = {}
    const enrich = Promise.all(
      ytIds.map(async (id) => {
        try {
          const res = await fetch(`/api/ytsearch?id=${encodeURIComponent(id)}`)
          const j = (await res.json()) as { items?: Array<{ id: string; title?: string; channel?: string }> }
          const it = j.items?.[0]
          if (it?.title) titles[id] = it.channel ? `${it.title} — ${it.channel}` : it.title
        } catch {}
      })
    )
    const timeout = new Promise<void>((r) => setTimeout(r, 2500))
    Promise.race([enrich, timeout]).then(() => {
      const previews = analyzed.map((l) => probes[l.url]).filter(Boolean) as ProbePreview[]
      const final = analyzed.map((l) =>
        l.plan === 'youtube' && l.ytId && titles[l.ytId] ? { ...l, title: titles[l.ytId] } : l
      )
      setHistory(rememberLinks(final))
      onAdd(final, previews, autoplay)
      setBusy(false)
      setInput('')
      setProbes({})
      onClose()
    })
  }

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Cone Player — open network stream"
    >
      <div
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xl border border-white/12 bg-[#12151d] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex flex-none items-center gap-2 border-b border-white/8 px-4 py-2.5">
          <Link2 className="h-4 w-4 text-orange-400" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-100">Open network stream</div>
            <div className="text-[10px] text-slate-500">copy a music link anywhere → paste it here → play</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-white/10 hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* body */}
        <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-4">
          <div className="relative">
            <textarea
              ref={taRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  submit(true)
                }
              }}
              rows={3}
              spellCheck={false}
              placeholder={'https://… paste any music or video link\n(one link per line — several at once is fine)'}
              aria-label="Network stream links"
              className="w-full resize-none rounded-lg border border-white/12 bg-black/40 px-3 py-2.5 pr-11 font-mono text-[11.5px] leading-relaxed text-slate-100 outline-none placeholder:text-slate-600 focus:border-orange-400/60"
            />
            <button
              type="button"
              title="Paste from clipboard"
              aria-label="Paste from clipboard"
              onClick={() => {
                navigator.clipboard
                  ?.readText?.()
                  .then((t) => {
                    if (t) {
                      setInput(t.trim())
                      setClipNote('link pasted from clipboard')
                    }
                  })
                  .catch(() => setClipNote('clipboard blocked — use Ctrl+V'))
              }}
              className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-md bg-white/6 text-slate-300 hover:bg-orange-500/25 hover:text-orange-200"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
            </button>
          </div>
          {clipNote && <div className="mt-1 text-[10px] text-orange-300/80">✓ {clipNote}</div>}

          {/* live analysis */}
          {analyzed.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <div className="text-[9.5px] font-bold tracking-widest text-slate-500 uppercase">detected {analyzed.length} link{analyzed.length > 1 ? 's' : ''}</div>
              {analyzed.map((l) => {
                const pr = probes[l.url]
                const kindLabel =
                  l.plan === 'youtube'
                    ? 'YOUTUBE'
                    : pr?.state === 'ok'
                      ? pr.kind === 'audio'
                        ? 'AUDIO STREAM'
                        : pr.kind === 'video'
                          ? 'VIDEO STREAM'
                          : pr.kind === 'page'
                            ? 'PAGE (will relay)'
                            : 'MEDIA STREAM'
                      : l.plan === 'direct'
                        ? l.kind === 'audio'
                          ? 'AUDIO FILE'
                          : 'VIDEO FILE'
                        : l.plan === 'probe'
                          ? pr?.state === 'fail'
                            ? 'PROBE FAILED'
                            : 'PROBING…'
                          : 'INVALID'
                const kindCls =
                  l.plan === 'youtube'
                    ? 'text-rose-300 border-rose-400/30 bg-rose-500/10'
                    : l.plan === 'direct' || pr?.kind === 'audio' || pr?.kind === 'video'
                      ? 'text-orange-300 border-orange-400/30 bg-orange-500/10'
                      : 'text-slate-400 border-white/15 bg-white/5'
                return (
                  <div key={l.url} className="flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1.5">
                    <span className="flex h-6 w-6 flex-none items-center justify-center rounded-md bg-white/8">
                      {l.plan === 'youtube' ? (
                        <Youtube className="h-3.5 w-3.5 text-rose-400" />
                      ) : l.plan === 'invalid' ? (
                        <X className="h-3.5 w-3.5 text-rose-400" />
                      ) : l.plan === 'direct' ? (
                        l.kind === 'audio' ? <Music2 className="h-3.5 w-3.5 text-orange-300" /> : <Play className="h-3.5 w-3.5 text-orange-300" />
                      ) : pr?.state === 'probing' || (l.plan === 'probe' && !pr) ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                      ) : (
                        <Globe className="h-3.5 w-3.5 text-sky-300" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium text-slate-200">{pr?.state === 'ok' && pr.title ? pr.title : l.title}</div>
                      <div className="truncate text-[9.5px] text-slate-500">
                        {l.host || '—'}
                        {pr?.state === 'ok' && pr.size ? ` · ${(pr.size / 1024 / 1024).toFixed(1)} MB` : ''}
                        {pr?.state === 'fail' ? ` · ${pr.message}` : ''}
                        {l.plan === 'probe' && pr?.state === 'ok' ? ' · via REDSEC relay if needed' : ''}
                      </div>
                    </div>
                    <span className={`flex-none rounded border px-1.5 py-0.5 text-[8.5px] font-bold tracking-wider ${kindCls}`}>{kindLabel}</span>
                  </div>
                )
              })}
            </div>
          )}

          {/* quick demo chip — works fully offline */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[9.5px] text-slate-600">try:</span>
            <button
              type="button"
              onClick={() => setInput(`${window.location.origin}/media/cone-demo.mp3`)}
              className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[9.5px] text-slate-300 hover:border-orange-400/40 hover:text-orange-200"
            >
              OS tone (offline)
            </button>
            <button
              type="button"
              onClick={() => setInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ')}
              className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[9.5px] text-slate-300 hover:border-rose-400/40 hover:text-rose-200"
            >
              YouTube music link
            </button>
          </div>

          {/* history */}
          {history.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center justify-between">
                <div className="text-[9.5px] font-bold tracking-widest text-slate-500 uppercase">recent links</div>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(LS_KEY)
                    setHistory([])
                  }}
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] text-slate-500 hover:bg-rose-600/25 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" /> clear
                </button>
              </div>
              <div className="mt-1.5 space-y-1">
                {history.map((h) => (
                  <div key={h.url} className="group flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1.5 hover:border-orange-400/30">
                    <button
                      type="button"
                      onClick={() => setInput(h.url)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      title={h.url}
                    >
                      <Link2 className="h-3 w-3 flex-none text-slate-500" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] text-slate-300">{h.title}</span>
                        <span className="block truncate text-[9px] text-slate-600">{h.url}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = history.filter((x) => x.url !== h.url)
                        setHistory(next)
                        try {
                          localStorage.setItem(LS_KEY, JSON.stringify(next))
                        } catch {}
                      }}
                      aria-label={`Remove ${h.title} from history`}
                      className="flex h-5 w-5 flex-none items-center justify-center rounded text-slate-600 opacity-0 hover:bg-rose-600/25 hover:text-rose-300 group-hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* footer */}
        <div className="flex flex-none items-center gap-2 border-t border-white/8 px-4 py-2.5">
          <div className="min-w-0 flex-1 text-[9.5px] leading-tight text-slate-600">
            direct files · YouTube links · relayed streams — MP3 FLAC WAV OGG M4A MP4 WEBM M3U8
            <br />
            <span className="text-slate-700">Ctrl+Enter to queue & play</span>
          </div>
          <button
            type="button"
            onClick={() => submit(false)}
            disabled={!analyzed.length || busy}
            className="flex h-8 flex-none items-center gap-1.5 rounded-lg bg-white/8 px-3 text-[11px] font-semibold text-slate-200 hover:bg-white/14 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> Queue
          </button>
          <button
            type="button"
            onClick={() => submit(true)}
            disabled={!analyzed.length || busy}
            className="flex h-8 flex-none items-center gap-1.5 rounded-lg bg-orange-500 px-3.5 text-[11px] font-bold text-[#1c1002] hover:bg-orange-400 disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {busy ? 'Resolving…' : 'Play now'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* YtStage — real YouTube playback engine (iframe widget API)          */
/* ------------------------------------------------------------------ */

export interface YtTick {
  playing?: boolean
  buffering?: boolean
  time?: number
  dur?: number
  ended?: boolean
}

export interface YtHandle {
  play(): void
  pause(): void
  seek(t: number): void
  setVolume(v01: number): void
  setRate(r: number): void
}

export const YtStage = forwardRef(function YtStage(
  { ytId, onTick, onReady }: { ytId: string; onTick: (t: YtTick) => void; onReady?: () => void },
  ref: React.Ref<YtHandle>
) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const heardRef = useRef(false)
  const tickRef = useRef(onTick)
  const readyRef = useRef(onReady)
  useEffect(() => {
    tickRef.current = onTick
    readyRef.current = onReady
  })
  /* YtStage only mounts after a YouTube track is selected — always client-side */
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  const send = useCallback((func: string, args: Array<string | number | boolean> = []) => {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    try {
      win.postMessage(JSON.stringify({ event: 'command', func, args }), '*')
    } catch {
      /* player not ready */
    }
  }, [])

  /* handshake: ask the widget to broadcast state, then parse infoDelivery */
  useEffect(() => {
    heardRef.current = false
    const onMsg = (e: MessageEvent) => {
      if (typeof e.origin === 'string' && !/^https:\/\/([a-z-]+\.)?youtube(-nocookie)?\.com$/i.test(e.origin)) return
      let data: {
        event?: string
        info?: Record<string, unknown> | number
      }
      try {
        data = typeof e.data === 'string' ? (JSON.parse(e.data) as typeof data) : (e.data as typeof data)
      } catch {
        return
      }
      if (data?.event === 'infoDelivery' && data.info && typeof data.info === 'object') {
        if (!heardRef.current) {
          heardRef.current = true
          readyRef.current?.()
        }
        const info = data.info as {
          playerState?: number
          currentTime?: number
          duration?: number
        }
        const st = info.playerState
        tickRef.current({
          playing: st === 1,
          buffering: st === 3,
          time: typeof info.currentTime === 'number' ? info.currentTime : undefined,
          dur: typeof info.duration === 'number' ? info.duration : undefined,
        })
      } else if (data?.event === 'onStateChange' && typeof data.info === 'number') {
        if (!heardRef.current) {
          heardRef.current = true
          readyRef.current?.()
        }
        if (data.info === 0) tickRef.current({ ended: true, playing: false, buffering: false })
        else if (data.info === 1) tickRef.current({ playing: true, buffering: false })
        else if (data.info === 3) tickRef.current({ buffering: true })
      }
    }
    window.addEventListener('message', onMsg)
    const iv = window.setInterval(() => {
      if (heardRef.current) {
        send('getCurrentTime')
        send('getDuration')
      } else {
        // keep asking the widget to open its broadcast channel
        try {
          iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*')
        } catch {}
      }
    }, 700)
    return () => {
      window.removeEventListener('message', onMsg)
      window.clearInterval(iv)
    }
  }, [send, ytId])

  useImperativeHandle(
    ref,
    () => ({
      play: () => send('playVideo'),
      pause: () => send('pauseVideo'),
      seek: (t: number) => send('seekTo', [t, true]),
      setVolume: (v01: number) => send('setVolume', [Math.round(Math.min(1, Math.max(0, v01)) * 100)]),
      setRate: (r: number) => send('setPlaybackRate', [r]),
    }),
    [send]
  )

  const src = `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&enablejsapi=1&controls=0&rel=0&playsinline=1&iv_load_policy=3&modestbranding=1${
    origin ? `&origin=${encodeURIComponent(origin)}` : ''
  }`

  return (
    <div className="relative flex h-full w-full items-center justify-center bg-black">
      <iframe
        ref={iframeRef}
        key={ytId}
        src={src}
        title="YouTube music stream"
        className="aspect-video max-h-full w-full max-w-full border-0"
        allow="autoplay; encrypted-media; picture-in-picture"
      />
      <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[9px] font-bold tracking-wider text-rose-300">
        <Youtube className="h-3 w-3" /> YOUTUBE ENGINE
      </div>
    </div>
  )
})
