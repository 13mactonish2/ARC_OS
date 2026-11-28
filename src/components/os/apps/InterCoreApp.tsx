// REDSEC v5.0 — InterCore: the secure archive/vault app.
// Stores & archives everything flowing through Video Call, Chat and Mail
// (images, videos, audio, files, emails) in original quality, with
// one-click download / bulk export / preview / delete.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  Boxes,
  Download,
  Eye,
  Film,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Mail,
  Music,
  RefreshCw,
  Search,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn, EmptyState, Loading, fmtBytes } from './_shared'
import { logSecEvent, fmtDateTime } from '@/lib/os/comm'
import { useOS } from '@/lib/os/store'

/* ---------------- types (API contract: GET /api/archive) ---------------- */

type ArchiveKind = 'image' | 'video' | 'audio' | 'file' | 'email'
type ArchiveSource = 'chat' | 'call' | 'mail'
type KindFilter = 'all' | ArchiveKind

interface ArchiveMeta {
  quality?: string
  content?: string // raw email text for fileId === null (archived emails)
  from?: string
  to?: string
  roomCode?: string
  [key: string]: unknown
}

interface ArchiveItem {
  id: string
  kind: ArchiveKind
  name: string
  mime: string
  size: number
  source: ArchiveSource
  fileId: string | null
  refId: string | null
  meta: ArchiveMeta
  createdAt: string
}

interface ArchiveCounts {
  all: number
  image: number
  video: number
  audio: number
  file: number
  email: number
  bytes: number
}

interface ArchiveResponse {
  ok: boolean
  counts: ArchiveCounts
  items: ArchiveItem[]
}

/* ---------------- constants ---------------- */

const KIND_CHIPS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' },
  { id: 'file', label: 'Files' },
  { id: 'email', label: 'Emails' },
]

const SOURCE_CHIPS: { id: ArchiveSource; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'call', label: 'Call' },
  { id: 'mail', label: 'Mail' },
]

const SOURCE_BADGE: Record<string, string> = {
  chat: 'border-violet-400/30 bg-violet-500/20 text-violet-300',
  call: 'border-sky-400/30 bg-sky-500/20 text-sky-300',
  mail: 'border-amber-400/30 bg-amber-500/20 text-amber-300',
}

const SOURCE_DOT: Record<string, string> = {
  chat: 'bg-violet-400',
  call: 'bg-sky-400',
  mail: 'bg-amber-400',
}

const KIND_TILE: Record<Exclude<ArchiveKind, 'image'>, { icon: LucideIcon; cls: string }> = {
  video: { icon: Film, cls: 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/25' },
  audio: { icon: Music, cls: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/25' },
  file: { icon: FileText, cls: 'bg-slate-500/15 text-slate-300 ring-1 ring-slate-400/25' },
  email: { icon: Mail, cls: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/25' },
}

function sourceBadgeCls(source: string): string {
  return SOURCE_BADGE[source] ?? 'border-white/15 bg-white/10 text-slate-300'
}

/* ---------------- download helpers (original quality) ---------------- */

/** Download one archive item: real bytes via /api/files/{id}?download=1, or a
 * message/rfc822 Blob built from meta.content for archived emails. */
function downloadItem(it: ArchiveItem): void {
  if (it.fileId) {
    const a = document.createElement('a')
    a.href = `/api/files/${it.fileId}?download=1`
    a.download = it.name
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    return
  }
  const content = typeof it.meta?.content === 'string' ? it.meta.content : ''
  const blob = new Blob([content], { type: it.kind === 'email' ? 'message/rfc822' : it.mime || 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = it.kind === 'email' && !it.name.toLowerCase().endsWith('.eml') ? `${it.name}.eml` : it.name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/* ---------------- small UI pieces ---------------- */

function StatChip({ icon, tone, value, label }: { icon: React.ReactNode; tone: string; value: string | number; label: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1" title={`${label}: ${value}`}>
      <span className={tone}>{icon}</span>
      <span className="text-xs font-semibold text-slate-100">{value}</span>
      <span className="text-[10px] uppercase tracking-wide text-slate-500">{label}</span>
    </div>
  )
}

/** centered icon tile for non-image kinds */
function KindTile({ kind, mime }: { kind: ArchiveKind; mime: string }) {
  const tile = kind !== 'image' ? KIND_TILE[kind] : null
  if (!tile) return null
  const Icon = tile.icon
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3">
      <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${tile.cls}`}>
        <Icon className="h-6 w-6" />
      </div>
      {kind === 'file' && (
        <span className="max-w-full truncate rounded bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-slate-400" title={mime}>
          {mime}
        </span>
      )}
    </div>
  )
}

function ArchiveCard({
  it,
  deleting,
  onDownload,
  onDelete,
}: {
  it: ArchiveItem
  deleting: boolean
  onDownload: (it: ArchiveItem) => void
  onDelete: (it: ArchiveItem) => void
}) {
  const canPreview = it.fileId !== null && it.kind !== 'email'
  const isOriginal = it.meta?.quality === 'original'
  return (
    <div className="group flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#171d2c] transition-all hover:border-cyan-400/40">
      {/* media / tile zone */}
      <div className="relative aspect-square w-full overflow-hidden bg-[#0d1120]">
        {it.kind === 'image' && it.fileId ? (
          <>
            <img
              src={`/api/files/${it.fileId}`}
              alt={it.name}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-2 pt-6">
              <div className="truncate text-[11px] font-medium text-white" title={it.name}>
                {it.name}
              </div>
            </div>
          </>
        ) : (
          <KindTile kind={it.kind} mime={it.mime} />
        )}
        <span
          className={`absolute left-1.5 top-1.5 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide backdrop-blur-sm ${sourceBadgeCls(it.source)}`}
        >
          {it.source}
        </span>
        {isOriginal && (
          <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-sky-300 backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            Original quality
          </span>
        )}
      </div>

      {/* info + actions */}
      <div className="flex flex-1 flex-col gap-1.5 p-2">
        {it.kind !== 'image' && (
          <div className="truncate text-[11px] font-medium text-slate-200" title={it.name}>
            {it.name}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
          <span className="flex-none">{fmtBytes(it.size)}</span>
          <span className="truncate">{fmtDateTime(it.createdAt)}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Download — original quality"
            onClick={() => onDownload(it)}
            className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-white/5 text-[10px] font-medium text-slate-200 transition-colors hover:bg-cyan-500/20 hover:text-cyan-200"
          >
            <Download className="h-3.5 w-3.5" /> Save
          </button>
          {canPreview && (
            <button
              type="button"
              title="Preview in new tab"
              onClick={() => {
                const fid = it.fileId
                if (fid) window.open(`/api/files/${fid}`, '_blank', 'noopener,noreferrer')
              }}
              className="flex h-7 w-7 flex-none items-center justify-center rounded-md bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            title="Delete from vault"
            disabled={deleting}
            onClick={() => onDelete(it)}
            className="flex h-7 w-7 flex-none items-center justify-center rounded-md bg-white/5 text-slate-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-40"
          >
            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- the app ---------------- */

export default function InterCoreApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const kindArg = args?.kind
  const initialKind: KindFilter =
    typeof kindArg === 'string' && KIND_CHIPS.some((c) => c.id === kindArg) ? (kindArg as KindFilter) : 'all'

  const [items, setItems] = useState<ArchiveItem[]>([])
  const [counts, setCounts] = useState<ArchiveCounts>({ all: 0, image: 0, video: 0, audio: 0, file: 0, email: 0, bytes: 0 })
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [refreshing, setRefreshing] = useState(false)
  const [kindF, setKindF] = useState<KindFilter>(initialKind)
  const [srcF, setSrcF] = useState<ArchiveSource[]>([])
  const [q, setQ] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [bulk, setBulk] = useState<{ running: boolean; done: number; total: number }>({ running: false, done: 0, total: 0 })

  const fetchItems = useCallback(
    async (opts?: { silent?: boolean }): Promise<void> => {
      const silent = opts?.silent === true
      if (!silent) setPhase('loading')
      try {
        const params = new URLSearchParams()
        if (kindF !== 'all') params.set('kind', kindF)
        const qs = params.toString()
        const r = await fetch(`/api/archive${qs ? `?${qs}` : ''}`, { cache: 'no-store' })
        const j = (await r.json()) as ArchiveResponse
        if (!r.ok || !j.ok) throw new Error(`vault responded ${r.status}`)
        setItems(Array.isArray(j.items) ? j.items : [])
        setCounts(j.counts)
        setPhase('ready')
      } catch {
        // silent (auto-refresh) failures keep the last good snapshot and keep retrying
        if (!silent) setPhase('error')
      }
    },
    [kindF],
  )

  // latest fetcher for the interval — avoids stale closures / dep churn
  const fetchRef = useRef(fetchItems)
  useEffect(() => {
    fetchRef.current = fetchItems
  }, [fetchItems])

  // initial fetch (and refetch on kind change) + auto-refresh every 15s
  useEffect(() => {
    void fetchRef.current()
    const t = window.setInterval(() => {
      void fetchRef.current({ silent: true })
    }, 15000)
    return () => window.clearInterval(t)
  }, [fetchItems])

  // client-side filters: source chips (multi-select) + name search
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return items.filter(
      (it) => (srcF.length === 0 || srcF.includes(it.source)) && (needle === '' || it.name.toLowerCase().includes(needle)),
    )
  }, [items, srcF, q])

  const toggleSource = (s: ArchiveSource) => setSrcF((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))

  const handleDownload = (it: ArchiveItem) => {
    downloadItem(it)
    logSecEvent('intercore', `Downloaded "${it.name}" (${fmtBytes(it.size)}, original quality)`, 'allow')
    useOS.getState().notify({ title: 'Download started', body: `${it.name} · original quality`, kind: 'success', emoji: '📥' })
  }

  const handleDelete = async (it: ArchiveItem) => {
    if (deletingId) return
    if (!window.confirm(`Delete "${it.name}" from InterCore? This cannot be undone.`)) return
    setDeletingId(it.id)
    try {
      const r = await fetch(`/api/archive/${it.id}`, { method: 'DELETE' })
      if (!r.ok) throw new Error(`delete failed ${r.status}`)
      logSecEvent('intercore', `Deleted "${it.name}" from the vault`, 'warn')
      useOS.getState().notify({ title: 'Deleted from archive', body: it.name, kind: 'success', emoji: '🗑️' })
      await fetchItems({ silent: true })
    } catch {
      useOS.getState().notify({ title: 'Delete failed', body: 'Could not delete this item — try again.', kind: 'error', emoji: '⚠️' })
    } finally {
      setDeletingId(null)
    }
  }

  const downloadAll = async () => {
    if (bulk.running || visible.length === 0) return
    const targets = [...visible]
    setBulk({ running: true, done: 0, total: targets.length })
    logSecEvent('intercore', `Bulk export started — ${targets.length} item(s)`, 'allow')
    for (let i = 0; i < targets.length; i++) {
      downloadItem(targets[i])
      setBulk((b) => ({ ...b, done: i + 1 }))
      await new Promise<void>((res) => {
        window.setTimeout(res, 400)
      })
    }
    setBulk({ running: false, done: 0, total: 0 })
    logSecEvent('intercore', `Bulk export finished — ${targets.length} item(s) saved in original quality`, 'allow')
    useOS
      .getState()
      .notify({ title: 'Archive exported', body: `${targets.length} item(s) downloaded in original quality`, kind: 'success', emoji: '📦' })
  }

  const manualRefresh = () => {
    setRefreshing(true)
    void fetchItems({ silent: true }).finally(() => setRefreshing(false))
  }

  const trueEmpty = counts.all === 0 && kindF === 'all' && srcF.length === 0 && q.trim() === ''

  return (
    <AppShell>
      {/* ── toolbar ── */}
      <Toolbar>
        <div className="flex h-8 min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-cyan-500/15 ring-1 ring-cyan-400/30">
            <Archive className="h-4 w-4 text-cyan-300" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[13px] font-semibold text-slate-100">InterCore — Secure Archive</div>
            <div className="truncate text-[10px] text-slate-500">Everything from Video Call · Chat · Mail, stored in original quality</div>
          </div>
        </div>
        <div className="ml-auto flex flex-none items-center gap-1.5">
          <TBtn
            onClick={() => {
              void downloadAll()
            }}
            disabled={bulk.running || visible.length === 0}
            title="Download every filtered item (original quality)"
          >
            {bulk.running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Exporting {bulk.done}/{bulk.total}…
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" /> Download all
              </>
            )}
          </TBtn>
          <TBtn onClick={manualRefresh} disabled={refreshing} title="Refresh — auto-refreshes every 15s">
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </TBtn>
        </div>
      </Toolbar>

      {/* ── storage stats ── */}
      <div className="flex flex-none flex-wrap items-center gap-1.5 border-b border-white/10 bg-[#131826] px-2.5 py-1.5">
        <StatChip icon={<Boxes className="h-3.5 w-3.5" />} tone="text-cyan-300" value={counts.all} label="items" />
        <StatChip icon={<ImageIcon className="h-3.5 w-3.5" />} tone="text-cyan-300" value={counts.image} label="images" />
        <StatChip icon={<Film className="h-3.5 w-3.5" />} tone="text-teal-300" value={counts.video} label="videos" />
        <StatChip icon={<Music className="h-3.5 w-3.5" />} tone="text-sky-300" value={counts.audio} label="audio" />
        <StatChip icon={<FileText className="h-3.5 w-3.5" />} tone="text-slate-300" value={counts.file} label="files" />
        <StatChip icon={<Mail className="h-3.5 w-3.5" />} tone="text-amber-300" value={counts.email} label="emails" />
        <StatChip icon={<HardDrive className="h-3.5 w-3.5" />} tone="text-sky-300" value={fmtBytes(counts.bytes)} label="on disk" />
      </div>

      {/* ── filters ── */}
      <div className="flex flex-none flex-col gap-1.5 border-b border-white/10 px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {KIND_CHIPS.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKindF(k.id)}
              aria-pressed={kindF === k.id}
              className={`flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium transition-all ${
                kindF === k.id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/20 hover:text-white'
              }`}
            >
              {k.label}
            </button>
          ))}
          <div className="relative ml-auto w-full sm:w-52">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search archive…"
              aria-label="Search archive by name"
              className="h-7 w-full rounded-full border border-white/10 bg-white/5 pl-7 pr-2 text-[11px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-400/50"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Source</span>
          {SOURCE_CHIPS.map((s) => {
            const active = srcF.includes(s.id)
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => toggleSource(s.id)}
                aria-pressed={active}
                className={`flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-all ${
                  active
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/20 hover:text-white'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${SOURCE_DOT[s.id] ?? 'bg-slate-400'}`} />
                {s.label}
              </button>
            )
          })}
          {(srcF.length > 0 || q.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setSrcF([])
                setQ('')
              }}
              className="ml-1 text-[10px] font-medium text-slate-500 underline-offset-2 transition-colors hover:text-cyan-300 hover:underline"
            >
              clear filters
            </button>
          )}
        </div>
      </div>

      {/* ── vault grid ── */}
      <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-2.5">
        {phase === 'loading' ? (
          <Loading label="Opening the vault…" />
        ) : phase === 'error' ? (
          <EmptyState icon="⚠️" title="Vault unreachable" sub="InterCore could not reach the archive service. Press Refresh to retry." />
        ) : visible.length === 0 ? (
          trueEmpty ? (
            <EmptyState
              icon={<Archive className="h-10 w-10 text-cyan-400/60" />}
              title="Nothing archived yet"
              sub="Share files in Chat, snapshot a Video Call or receive mail attachments — InterCore keeps them all here."
            />
          ) : (
            <EmptyState icon="🔍" title="No matches in the vault" sub="Adjust the kind or source filters, or clear the search." />
          )
        ) : (
          <div className="grid grid-cols-2 content-start gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {visible.map((it) => (
              <ArchiveCard key={it.id} it={it} deleting={deletingId === it.id} onDownload={handleDownload} onDelete={(x) => void handleDelete(x)} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  )
}
