// REDSEC v5.0 — File Manager (FileExplorer)
// Sidebar roots · breadcrumb · grid/list · photo gallery with swipe · video player ·
// uploads (Velikan real-time scan) · downloads (Velikan 5.0 AV gate) ·
// OS locked files with password gate · desktop items · context menus · search
'use client'

import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { avInspect, quarantineAdd, scanText, verdictOf } from '@/lib/os/av'
import { ensurePlayableVideo, sniffContainer, VIDEO_EXT_LABEL, qualityTier, MAX_QUALITY, type PlayableResult } from '@/lib/os/vcodec'
import {
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Film,
  FolderInput,
  FolderPlus,
  Image as ImageIcon,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  Lock,
  Maximize,
  PackageOpen,
  PenLine,
  Play,
  Plus,
  RotateCw,
  Search,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useOS, openCtx } from '@/lib/os/store'
import { fs, fsLoad, fmtSize, ROOTS } from '@/lib/os/fs'
import { dispatchBreach } from '@/lib/os/security/blacksea'
import {
  OFFICE_APP_NAME,
  officeAppOf,
  officeEmoji,
  officeKindLabel,
  officeUnsupportedMsg,
  PDF_FILE_RE,
  SHEET_FILE_RE,
  SLIDES_FILE_RE,
  WORD_FILE_RE,
  WORD_TEXT_RE,
  sniffOfficeApp,
  type OfficeApp,
} from '@/lib/os/officeFiles'
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import { exportFsZip } from '@/lib/os/exportZip'
import { listZipEntries, extractZipArchive, type ZipEntry } from '@/lib/os/extractZip'
import { isMidiName, useMidiPlayer } from '@/lib/os/midi'
import type { FSNode, MenuItem } from '@/lib/os/types'
import { AppShell, Toolbar, TBtn, EmptyState } from './_shared'

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

type NodeMeta = {
  kind?: string
  locked?: boolean
  text?: string
  appLink?: string
  stock?: boolean
  root?: boolean
  downloadedFrom?: string
}
const metaOf = (n: FSNode): NodeMeta => (n.meta || {}) as NodeMeta

/** user-created nodes (fs uid prefixes 'f_' folders / 'b_' blobs) */
const isUserNode = (n: FSNode): boolean => n.id.startsWith('f_') || n.id.startsWith('b_')

const sortNodes = (a: FSNode, b: FSNode): number =>
  a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.kind === 'folder' ? -1 : 1

const fmtDate = (ts: number): string => {
  try {
    return new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
  } catch {
    return '—'
  }
}
const fmtTime = (ts: number): string => {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

const appFromLink = (link: unknown): string | null => {
  if (typeof link !== 'string') return null
  const m = link.match(/app=([a-z0-9:_-]+)/i)
  return m ? m[1] : null
}

const ROOT_ICON: Record<string, string> = {
  desktop: '🖥️',
  documents: '📄',
  downloads: '📥',
  archive: '🗄️',
  photos: '🖼️',
  videos: '🎬',
  screenshots: '📸',
  music: '🎵',
  docker: '🐳',
  os: '🛡️',
  bin: '🗑️',
  etc: '⚙️',
  usr: '📦',
  var: '📊',
  tmp: '⏳',
  opt: '🧩',
}

/* ---------------- This PC — host computer storage (File System Access API) ----------------
   Windows 10/11, Linux and Mac internal storage behind an explicit browser permission.
   READ-ONLY: the OS never writes back to the host. Handles persist in IndexedDB so the
   connection survives reboots (a new browser session re-asks permission once). */
interface HostDirHandle {
  kind: 'directory'
  name: string
  entries: () => AsyncIterableIterator<[string, HostHandle]>
  queryPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
}
interface HostFileHandle {
  kind: 'file'
  name: string
  getFile: () => Promise<File>
}
type HostHandle = HostDirHandle | HostFileHandle
type HostItem = { name: string; kind: 'file' | 'directory'; handle: HostHandle; size?: number; type?: string }
const HOST_FS_KEY = 'os-host-fs-handle'
const HOST_ENTRY_CAP = 400
const hostIcon = (it: HostItem): string =>
  it.kind === 'directory'
    ? '📁'
    : (it.type || '').startsWith('image/')
      ? '🖼️'
      : (it.type || '').startsWith('video/')
        ? '🎬'
        : (it.type || '').startsWith('audio/')
          ? '🎵'
          : /\.pdf$/i.test(it.name)
            ? '📕'
            : /\.(zip|rar|7z|tar|gz)$/i.test(it.name)
              ? '🗜️'
              : /\.(txt|md|json|js|mjs|ts|tsx|css|html?|xml|csv|log|py|java|c|cpp|h|sh|ya?ml|ini|cfg|sql|toml|asm|nasm|s|ld)$/i.test(it.name)
                ? '📄'
                : '📦'
const isHostImage = (it: HostItem): boolean => (it.type || '').startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(it.name)
const isHostPlayable = (it: HostItem): boolean =>
  (it.type || '').startsWith('video/') ||
  (it.type || '').startsWith('audio/') ||
  /\.(mp4|webm|mov|mkv|avi|m4v|mp3|wav|ogg|m4a|flac)$/i.test(it.name)
const isHostPdf = (it: HostItem): boolean => (it.type || '').includes('pdf') || /\.pdf$/i.test(it.name)
const HOST_TEXT_RE = /\.(txt|md|json|js|mjs|ts|tsx|css|html?|xml|csv|log|py|java|c|cpp|h|sh|ya?ml|ini|cfg|sql|toml|asm|nasm|s|ld)$/i
const hostDirPicker = (): ((opts?: { mode?: string }) => Promise<HostDirHandle>) | null =>
  typeof window !== 'undefined'
    ? ((window as unknown as { showDirectoryPicker?: (o?: { mode?: string }) => Promise<HostDirHandle> }).showDirectoryPicker ?? null)
    : null

const APP_EMOJI: Record<string, string> = {
  filemanager: '📂', browser: '🌐', youtube: '▶️', dictionary: '📚', news: '📰', gaming: '🎮',
  photoeditor: '🖼️', paint: '🎨', appstore: '🛍️', sheet: '📈', word: '📄', presentation: '📊',
  notes: '📝', settings: '⚙️', kalkulator: '🧮', ai: '✨', onecompiler: '💻', camera: '📷',
  map: '🗺️', songs: '🎵', terminal: '⌨️', weather: '⛅', mirror: '📺',
  gpu: '🚀', pdfviewer: '📕', provide: '🎙️', svr: '📸', bin: '🗑️',
}

/** generic download: remote url → fetch into Downloads; blob → <a download> */
async function downloadNode(node: FSNode): Promise<void> {
  const notify = useOS.getState().notify
  try {
    if (node.url) {
      notify({ title: 'Downloading…', body: node.name, kind: 'info', emoji: '⬇️' })
      const res = await fetch(node.url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      /* Velikan 6.0 — text-ish remote payloads are scanned before landing */
      let gateText: string | null = null
      if (fs.isText(node) || /text\/|json|javascript/.test(blob.type)) gateText = await blob.text()
      if (await avDownloadGate(node, gateText)) return
      await fsLoad()
      await fs.addFile('downloads', node.name, { blob, mime: node.mime || blob.type })
      notify({ title: 'Saved to Downloads', body: node.name, kind: 'success', emoji: '📥' })
    } else {
      const blob = await fs.getBlob(node.id)
      if (!blob) {
        notify({ title: 'Nothing to download', body: node.name, kind: 'warn' })
        return
      }
      /* Velikan 5.0 — text-ish files are scanned before they leave the OS
         (photos / videos / pdf and other binaries bypass the scan for performance) */
      if (fs.isText(node) && (await avDownloadGate(node, await fs.readText(node)))) return
      const u = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = u
      a.download = node.name
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(u), 5000)
      notify({ title: 'Download started', body: node.name, kind: 'success', emoji: '⬇️' })
    }
  } catch {
    notify({ title: 'Download failed', body: node.name, kind: 'error' })
  }
}

/* ---------------- Velikan 5.0 — download AV gate ---------------- */

/** files already warned once as suspicious (milder one-time warning per file) */
const suspiciousWarned = new Set<string>()

type GateAction = 'delete' | 'anyway' | 'cancel'

/** confirmation dialog for downloads that failed the Velikan scan (red = malicious) */
function AvGateDialog({ node, names, bad, onDone }: { node: FSNode; names: string; bad: boolean; onDone: (a: GateAction) => void }) {
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => onDone('cancel')}>
      <div
        className={`w-full max-w-sm rounded-2xl border p-5 shadow-2xl shadow-black/60 ${bad ? 'border-red-500/50 bg-[#2a0d14]' : 'border-amber-500/50 bg-[#241a0c]'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-center gap-2">
          <span className="text-lg">{bad ? '🦠' : '⚠️'}</span>
          <span className="text-sm font-semibold text-slate-100">{bad ? 'Download blocked' : 'Suspicious download'}</span>
        </div>
        <p className={`mb-3 text-xs leading-relaxed ${bad ? 'text-red-200' : 'text-amber-200'}`}>
          {bad
            ? `Velikan 5.0 blocked this download — ${names}. Download anyway?`
            : `Velikan 5.0 flagged this file as suspicious — ${names}. Download anyway?`}
        </p>
        {!bad && <p className="mb-4 text-[11px] text-slate-500">{"You'll only be warned once for this file."}</p>}
        <div className="flex gap-2">
          {bad && (
            <button
              type="button"
              onClick={() => onDone('delete')}
              className="h-9 flex-1 rounded-lg bg-red-600 text-xs font-semibold text-white hover:bg-red-500"
            >
              🗑️ Delete file
            </button>
          )}
          <button
            type="button"
            onClick={() => onDone('anyway')}
            className={`h-9 flex-1 rounded-lg text-xs font-semibold ${bad ? 'border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10' : 'bg-amber-600 text-white hover:bg-amber-500'}`}
          >
            Download anyway
          </button>
          <button
            type="button"
            onClick={() => onDone('cancel')}
            className="h-9 flex-1 rounded-lg border border-white/15 bg-white/5 text-xs text-slate-300 hover:bg-white/10"
          >
            Cancel
          </button>
        </div>
        <div className="mt-3 truncate text-center font-mono text-[10px] text-slate-500">{node.name}</div>
      </div>
    </div>
  )
}

/** render the gate dialog imperatively so every download path goes through the same check */
function avGateDialog(node: FSNode, names: string, bad: boolean): Promise<GateAction> {
  return new Promise((resolve) => {
    const host = document.createElement('div')
    host.dataset.redsecGate = '1'
    document.body.appendChild(host)
    const root = createRoot(host)
    const done = (a: GateAction) => {
      resolve(a)
      setTimeout(() => {
        root.unmount()
        host.remove()
      }, 0)
    }
    root.render(<AvGateDialog node={node} names={names} bad={bad} onDone={done} />)
  })
}

/** Velikan 5.0 download gate — scans text-ish payloads before download.
 *  Returns true when the download was stopped (deleted or cancelled). */
async function avDownloadGate(node: FSNode, text: string | null): Promise<boolean> {
  try {
    if (text == null || !text || text.length > 4_000_000) return false // binaries bypass the scan
    const threats = scanText(text)
    const verdict = verdictOf(threats)
    if (verdict === 'clean') return false
    const names = Array.from(new Set(threats.map((t) => t.name))).join(', ')
    if (verdict === 'malicious') {
      const act = await avGateDialog(node, names, true)
      if (act === 'delete') {
        try {
          await fsLoad()
          await fs.trash(node.id)
          useOS.getState().notify({ title: `${node.name} deleted`, body: `Velikan 5.0 · ${names}`, kind: 'warn', emoji: '🛡️', app: 'shield' })
        } catch {
          useOS.getState().notify({ title: 'Could not delete file', body: node.name, kind: 'error' })
        }
      }
      return act !== 'anyway'
    }
    // suspicious — milder warning, shown once per file, then allowed silently
    if (suspiciousWarned.has(node.id)) return false
    suspiciousWarned.add(node.id)
    return (await avGateDialog(node, names, false)) === 'cancel'
  } catch {
    return false // never break a download because the gate itself failed
  }
}

/** object-URL hook: prefers remote url, else resolves stored blob url */
function useSrc(node: FSNode | null | undefined): string {
  const [src, setSrc] = useState('')
  const id = node?.id
  const remote = node?.url
  useEffect(() => {
    let dead = false
    if (remote) {
      Promise.resolve().then(() => {
        if (!dead) setSrc(remote)
      })
      return () => {
        dead = true
      }
    }
    if (id) {
      fs.blobUrl(id)
        .then((u) => {
          if (!dead) setSrc(u || '')
        })
        .catch(() => {})
    } else {
      Promise.resolve().then(() => {
        if (!dead) setSrc('')
      })
    }
    return () => {
      dead = true
    }
  }, [id, remote])
  return src
}

/* ------------------------------------------------------------------ */
/* small presentational components                                     */
/* ------------------------------------------------------------------ */

function Thumb({ node, className = '' }: { node: FSNode; className?: string }) {
  const src = useSrc(node)
  const [err, setErr] = useState(false)
  if (!src || err) {
    return (
      <div className={`flex items-center justify-center bg-gradient-to-br from-slate-700/40 to-slate-900/60 ${className}`}>
        <ImageIcon className="h-6 w-6 text-slate-500" />
      </div>
    )
  }
  return <img src={src} alt={node.name} draggable={false} loading="lazy" onError={() => setErr(true)} className={className} />
}

function TypeEmoji({ node }: { node: FSNode }) {
  const m = metaOf(node)
  if (m.locked) return '🛡️'
  if (node.kind === 'folder') return '📁'
  if (fs.isVideo(node)) return '🎬'
  if (fs.isAudio(node)) return '🎵'
  if (fs.isImage(node)) return '🖼️'
  if (fs.isPdf(node)) return '📕'
  if (m.appLink) return '🌐'
  if (/\.(json|js|ts|css|py|java|sql)$/i.test(node.name)) return '📜'
  if (fs.isText(node)) return '📄'
  return '📦'
}

function RenameInput({
  node,
  onCommit,
  onCancel,
}: {
  node: FSNode
  onCommit: (v: string) => void
  onCancel: () => void
}) {
  return (
    <input
      autoFocus
      defaultValue={node.name}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onCommit((e.target as HTMLInputElement).value)
        if (e.key === 'Escape') onCancel()
      }}
      onBlur={(e) => onCommit(e.target.value)}
      className="w-full rounded bg-black/60 px-1.5 py-0.5 text-xs text-white outline-none ring-1 ring-sky-400/70"
    />
  )
}

function Tile({
  node,
  onOpen,
  chip,
  renaming,
  onCommitRename,
  onCancelRename,
  onCtx,
}: {
  node: FSNode
  onOpen: () => void
  chip?: string
  renaming?: boolean
  onCommitRename?: (v: string) => void
  onCancelRename?: () => void
  onCtx?: (e: React.MouseEvent) => void
}) {
  const isImg = node.kind === 'file' && fs.isImage(node) && !metaOf(node).locked
  const m = metaOf(node)
  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onCtx?.(e)
      }}
      className={`group relative flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${
        m.locked ? 'border-amber-400/15 bg-amber-400/[0.04]' : 'border-white/8 bg-white/[0.03]'
      } hover:border-sky-400/40 hover:bg-white/[0.06]`}
    >
      <button
        type="button"
        onClick={onOpen}
        title={`${node.name}\n${fmtSize(node.size || 0)} · modified ${fmtDate(node.modifiedAt)} ${fmtTime(node.modifiedAt)}`}
        className="flex w-full flex-col items-center gap-1.5 focus:outline-none"
      >
        <div className="flex h-16 w-full items-center justify-center overflow-hidden rounded-lg bg-black/25">
          {isImg ? (
            <Thumb node={node} className="h-16 w-full object-cover" />
          ) : (
            <span className="text-3xl drop-shadow" role="img" aria-label={node.name}>
              {m.locked ? <Lock className="h-7 w-7 text-amber-300/80" /> : null}
              {!m.locked && <TypeEmoji node={node} />}
            </span>
          )}
        </div>
        {renaming && onCommitRename && onCancelRename ? (
          <RenameInput node={node} onCommit={onCommitRename} onCancel={onCancelRename} />
        ) : (
          <div className="line-clamp-1 w-full text-center text-[11.5px] font-medium text-slate-200">{node.name}</div>
        )}
        <div className="w-full text-center text-[10px] text-slate-500">{fmtSize(node.size || 0)}</div>
      </button>
      {chip && (
        <span className="absolute right-1.5 top-1.5 rounded-full bg-sky-500/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-950">
          {chip}
        </span>
      )}
    </div>
  )
}

function Row({
  node,
  onOpen,
  renaming,
  onCommitRename,
  onCancelRename,
  onCtx,
  extra,
}: {
  node: FSNode
  onOpen: () => void
  renaming?: boolean
  onCommitRename?: (v: string) => void
  onCancelRename?: () => void
  onCtx?: (e: React.MouseEvent) => void
  extra?: React.ReactNode
}) {
  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onCtx?.(e)
      }}
      className="group flex items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-1.5 transition-colors hover:border-white/10 hover:bg-white/[0.05]"
    >
      <button
        type="button"
        onClick={onOpen}
        title={`${node.name} — modified ${fmtDate(node.modifiedAt)} ${fmtTime(node.modifiedAt)}`}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus:outline-none"
      >
        <span className="w-5 flex-none text-center text-base">
          {metaOf(node).locked ? <Lock className="inline h-4 w-4 text-amber-300/80" /> : <TypeEmoji node={node} />}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-slate-200">
          {renaming && onCommitRename && onCancelRename ? (
            <RenameInput node={node} onCommit={onCommitRename} onCancel={onCancelRename} />
          ) : (
            node.name
          )}
        </span>
        <span className="hidden flex-none text-[11px] text-slate-500 sm:block">{fmtDate(node.modifiedAt)}</span>
        <span className="w-14 flex-none text-right text-[11px] text-slate-500">{fmtSize(node.size || 0)}</span>
      </button>
      {extra}
    </div>
  )
}

function SectionTitle({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <div className="mb-2 mt-1 flex items-center gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{children}</h3>
      {typeof count === 'number' && <span className="rounded-full bg-white/8 px-1.5 py-0.5 text-[10px] text-slate-400">{count}</span>}
      <div className="h-px flex-1 bg-white/8" />
    </div>
  )
}

/** full in-app photo gallery: arrows + swipe + counter + download + ZOOM
 *  NEW — zoom in / zoom out buttons (plus wheel + reset-fit) that really work:
 *  at 1× drag swipes between photos, when zoomed drag PANS the picture. */
function PhotoGallery({
  nodes,
  index,
  onIndex,
  onClose,
}: {
  nodes: FSNode[]
  index: number
  onIndex: (i: number) => void
  onClose: () => void
}) {
  const node = nodes[index]
  const startX = useRef<number | null>(null)
  const startY = useRef<number | null>(null)
  const [dx, setDx] = useState(0)
  const [dy, setDy] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [rot, setRot] = useState(0)
  const [lastIndex, setLastIndex] = useState(index)

  /* reset zoom when the photo changes (render-phase adjustment pattern) */
  if (lastIndex !== index) {
    setLastIndex(index)
    setZoom(1)
    setRot(0)
    setDx(0)
    setDy(0)
  }

  const zoomBy = (factor: number) => setZoom((z) => Math.max(0.2, Math.min(8, z * factor)))
  const resetView = () => {
    setZoom(1)
    setRot(0)
    setDx(0)
    setDy(0)
  }

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight' && nodes.length && zoom === 1) onIndex((index + 1) % nodes.length)
      if (e.key === 'ArrowLeft' && nodes.length && zoom === 1) onIndex((index - 1 + nodes.length) % nodes.length)
      if (e.key === '+' || e.key === '=') zoomBy(1.25)
      if (e.key === '-') zoomBy(0.8)
      if (e.key === '0') resetView()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
     
  }, [index, nodes.length, onClose, onIndex, zoom])

  if (!node) return null
  const zoomed = zoom !== 1 || rot !== 0 || dx !== 0 || dy !== 0

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-black/95 backdrop-blur-sm">
      {/* top bar */}
      <div className="flex flex-none items-center gap-3 border-b border-white/10 px-3 py-2">
        <div className="min-w-0 flex-1 truncate text-sm font-medium text-slate-100">{node.name}</div>
        <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs tabular-nums text-slate-200">
          {index + 1} / {nodes.length}
        </span>
        {/* zoom controls */}
        <div className="flex items-center gap-1 rounded-full bg-white/8 px-1.5 py-1">
          <button
            type="button"
            title="Zoom out ( − )"
            aria-label="Zoom out"
            onClick={() => zoomBy(0.8)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-200 transition-colors hover:bg-white/15"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="w-12 text-center text-[10.5px] tabular-nums text-slate-300" title="Zoom level">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            title="Zoom in ( + )"
            aria-label="Zoom in"
            onClick={() => zoomBy(1.25)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-200 transition-colors hover:bg-white/15"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Rotate 90°"
            aria-label="Rotate photo"
            onClick={() => setRot((r) => (r + 90) % 360)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-200 transition-colors hover:bg-white/15"
          >
            <RotateCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Fit to screen ( 0 )"
            aria-label="Fit photo to screen"
            onClick={resetView}
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-200 transition-colors hover:bg-white/15"
          >
            <Maximize className="h-4 w-4" />
          </button>
        </div>
        {zoomed && (
          <button
            type="button"
            title="Reset view"
            aria-label="Reset zoom"
            onClick={resetView}
            className="flex h-7 items-center gap-1 rounded-full bg-fuchsia-500/25 px-2 text-[10px] font-bold text-fuchsia-200 hover:bg-fuchsia-500/40"
          >
            <X className="h-3 w-3" /> reset
          </button>
        )}
        <TBtn title="Download" onClick={() => void downloadNode(node)}>
          <Download className="h-4 w-4" /> <span className="hidden sm:inline">Download</span>
        </TBtn>
        <TBtn title="Close (Esc)" onClick={onClose}>
          <X className="h-4 w-4" />
        </TBtn>
      </div>

      {/* stage with swipe (1×) / pan (zoomed) + wheel zoom */}
      <div
        className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden"
        onWheel={(e) => {
          e.preventDefault()
          zoomBy(e.deltaY < 0 ? 1.12 : 0.89)
        }}
        onPointerDown={(e) => {
          startX.current = e.clientX
          startY.current = e.clientY
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (startX.current !== null) {
            setDx(e.clientX - startX.current)
            setDy(e.clientY - startY.current)
          }
        }}
        onPointerUp={(e) => {
          if (startX.current !== null) {
            const d = e.clientX - startX.current
            if (zoom === 1 && rot === 0 && nodes.length) {
              if (d < -60) onIndex((index + 1) % nodes.length)
              else if (d > 60) onIndex((index - 1 + nodes.length) % nodes.length)
            }
          }
          startX.current = null
          startY.current = null
          setDx(0)
          setDy(0)
        }}
        onPointerCancel={() => {
          startX.current = null
          startY.current = null
          setDx(0)
          setDy(0)
        }}
      >
        <div
          className="flex max-h-full max-w-full items-center justify-center p-4 transition-transform duration-150"
          style={{
            transform: `translate(${(zoom === 1 ? dx * 0.35 : dx) + 0}px, ${zoom === 1 ? dy * 0.35 : dy}px) scale(${zoom}) rotate(${rot}deg)`,
            cursor: zoom > 1 ? 'grab' : 'default',
          }}
        >
          <Thumb node={node} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl shadow-black" />
        </div>

        {nodes.length > 1 && zoom === 1 && (
          <>
            <button
              type="button"
              aria-label="Previous photo"
              onClick={() => onIndex((index - 1 + nodes.length) % nodes.length)}
              className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition-colors hover:bg-white/25"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              aria-label="Next photo"
              onClick={() => onIndex((index + 1) % nodes.length)}
              className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition-colors hover:bg-white/25"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>
      <div className="pb-2 text-center text-[10px] text-slate-500">
        {zoom === 1
          ? nodes.length > 1
            ? 'Swipe or drag to browse · ← → keys · +/− or wheel to zoom'
            : 'Wheel or +/− to zoom · 0 or the fit button to reset'
          : 'Drag to pan the zoomed photo · double-click the zoom buttons to jump fast · 0 resets'}
      </div>
    </div>
  )
}

/** Task 35 — universal audio pane: native playback for every browser-playable
    format (FLAC · ALAC · MP3 · AAC · OGG · OPUS · WAV…), a real WebAudio
    synthesizer for MIDI, and a graceful fallback card if a decoder is missing. */
function AudioPane({ node, src }: { node: FSNode; src: string }) {
  const midi = fs.isMidi(node) || isMidiName(node.name)
  const [audioErr, setAudioErr] = useState(false)
  if (midi && src) return <MidiPane src={src} name={node.name} />
  if (audioErr || !src) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="text-5xl">🎵</div>
        <div className="text-sm font-medium text-slate-200">{node.name}</div>
        <div className="max-w-xs text-xs leading-relaxed text-slate-400">
          {src
            ? 'This browser engine cannot decode this audio format directly — the file itself is safe and intact.'
            : 'Loading audio from storage…'}
        </div>
        <TBtn onClick={() => void downloadNode(node)}>
          <Download className="h-4 w-4" /> Download
        </TBtn>
      </div>
    )
  }
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4">
      <div className="flex h-24 w-24 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500/25 to-amber-500/15 text-5xl shadow-inner">🎵</div>
      <div className="w-full text-center">
        <div className="line-clamp-1 text-sm font-semibold text-slate-100">{node.name}</div>
        <div className="text-[10.5px] uppercase tracking-wider text-slate-500">
          {(node.name.match(/\.(flac|alac|mp3|aac|ogg|oga|opus|midi?|kar|m4a|wav|aiff?|wma|weba)$/i)?.[1] || 'audio').toUpperCase()} · {fmtSize(node.size || 0)} · lossless-safe playback
        </div>
      </div>
      <audio src={src} controls autoPlay onError={() => setAudioErr(true)} className="w-full" />
    </div>
  )
}

/** Task 35 — MIDI player: real SMF parser + WebAudio synth (no assets needed) */
function MidiPane({ src, name }: { src: string; name: string }) {
  const { song, error, playing, pos, toggle, stop, seek, duration } = useMidiPlayer(src)
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4">
      <div className={`flex h-24 w-24 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/25 to-fuchsia-500/15 text-5xl ${playing ? 'animate-pulse' : ''}`}>🎹</div>
      <div className="w-full text-center">
        <div className="line-clamp-1 text-sm font-semibold text-slate-100">{name}</div>
        <div className="text-[10.5px] uppercase tracking-wider text-slate-500">MIDI · {song ? `${song.noteCount} notes · ${song.trackCount} tracks` : 'parsing…'} · REDSEC synth</div>
      </div>
      {error ? (
        <div className="text-xs text-rose-300">{error}</div>
      ) : song ? (
        <>
          <div className="w-full">
            <input
              type="range"
              min={0}
              max={Math.max(1, duration)}
              step={0.1}
              value={Math.min(pos, duration)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="MIDI seek"
              className="w-full accent-violet-400"
            />
            <div className="flex justify-between text-[10px] tabular-nums text-slate-500">
              <span>{fmt(pos)}</span>
              <span>{fmt(duration)}</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? 'Pause MIDI' : 'Play MIDI'}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform hover:scale-105 ${playing ? 'bg-violet-400 text-black' : 'bg-violet-600 text-white'}`}
            >
              {playing ? '⏸' : '▶'}
            </button>
            <button type="button" onClick={stop} aria-label="Stop MIDI" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-slate-200 hover:bg-white/20">
              ⏹
            </button>
          </div>
          {/* live note bars */}
          <div className="flex h-8 items-end gap-[3px]" aria-hidden>
            {Array.from({ length: 24 }, (_, i) => (
              <span
                key={i}
                className={`w-1 rounded-sm ${playing ? 'bg-violet-300/80' : 'bg-slate-600/60'}`}
                style={{ height: playing ? `${4 + ((Math.floor(pos * 9) + i * 5) % 7) * 3.5}px` : '4px' }}
              />
            ))}
          </div>
        </>
      ) : (
        <Loader2 className="h-5 w-5 animate-spin text-violet-300" />
      )}
    </div>
  )
}

/** REDSEC 8.0 — universal video pane. ANY container & codec plays: the file is
 *  probed natively first (H.264, VP8/9, AV1, HW-HEVC play as-is) and when the
 *  engine can't decode it (ProRes, WMV, FLV, AVI, MPEG-2, VVC…) the bundled
 *  ffmpeg.wasm engine converts it to H.264/AAC MP4 with live progress —
 *  "supported without any error" is enforced here, in one chokepoint. */
function UniversalVideoPane({ node, src }: { node: FSNode; src: string }) {
  const notify = useOS((s) => s.notify)
  const [stage, setStage] = useState<{ label: string; pct: number | null } | null>(null)
  const [result, setResult] = useState<PlayableResult | null>(null)
  const [err, setErr] = useState('')
  const [container, setContainer] = useState('')

  useEffect(() => {
    let dead = false
    void (async () => {
      try {
        let blob: Blob | undefined
        try {
          blob = await fs.getBlob(node.id)
        } catch {}
        if (!blob && src) {
          // url-backed stock files — fetch the bytes so the codec gate can run
          try {
            const r = await fetch(src)
            if (r.ok) blob = await r.blob()
          } catch {}
        }
        if (!blob) {
          // nothing readable — hand the URL straight to the player
          if (src) {
            setResult({ url: src, blob: new Blob(), converted: false, container: (node.name.split('.').pop() || '').toLowerCase(), duration: 0, width: 0, height: 0 })
          } else setErr('File data unavailable')
          return
        }
        const head = new Uint8Array(await blob.slice(0, 256).arrayBuffer())
        if (!dead) setContainer(sniffContainer(head, node.name))
        const r = await ensurePlayableVideo(blob, node.name, (label, pct) => {
          if (!dead) setStage({ label, pct: pct ?? null })
        })
        if (!dead) {
          setResult(r)
          setStage(null)
        }
      } catch (e) {
        if (!dead) {
          setErr(e instanceof Error ? e.message : 'This video could not be decoded')
          setStage(null)
        }
      }
    })()
    return () => {
      dead = true
    }
  }, [node.id, node.name, src])

  const saveConverted = () => {
    if (!result?.converted) return
    void (async () => {
      try {
        const name = `${node.name.replace(/\.[^.]+$/, '')} (converted).mp4`
        await fs.addFile(node.parent || 'videos', name, { blob: result.blob, mime: 'video/mp4', meta: { kind: 'video', convertedFrom: node.name } })
        notify({ title: 'MP4 copy saved to vault', body: name, kind: 'success', emoji: '💾' })
      } catch {
        notify({ title: 'Save failed', body: 'Could not write the converted copy.', kind: 'error' })
      }
    })()
  }

  const ext = (node.name.split('.').pop() || '').toLowerCase()
  const containerLabel = (VIDEO_EXT_LABEL[container] || container || 'video').toUpperCase()

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2">
      {result && (
        <video
          key={result.url}
          src={result.url}
          controls
          autoPlay
          className="max-h-full max-w-full rounded-lg shadow-2xl"
        />
      )}
      {result && (
        <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5 px-2">
          <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-200">🎬 {containerLabel} · .{ext}</span>
          {result.converted ? (
            <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
              ffmpeg auto-convert → MP4 · H.264/AAC{result.codecHint ? ` · from ${result.codecHint}` : ''}
            </span>
          ) : (
            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">native decode — plays as-is</span>
          )}
          {result.width > 0 && <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] tabular-nums text-slate-300">{result.width}×{result.height}{qualityTier(result.width, result.height) ? ` · ${qualityTier(result.width, result.height)}` : ''}</span>}
          <span className="rounded-full border border-violet-400/25 bg-violet-500/10 px-2 py-0.5 text-[10px] text-violet-200" title={`The codec layer supports every tier up to ${MAX_QUALITY.label} at ${MAX_QUALITY.fps} fps — MP4 · MOV · MKV · WebM · AVI · WMV · FLV · ProRes · H.264 · H.265 · VVC · VP9`}>
            engine up to {MAX_QUALITY.short} {MAX_QUALITY.fps}fps
          </span>
          {result.converted && (
            <button type="button" onClick={saveConverted} className="rounded-full bg-emerald-600/80 px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-500">
              Save MP4 copy to vault
            </button>
          )}
        </div>
      )}
      {stage && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-white/10 bg-[#141824]/95 px-6 py-5 shadow-2xl">
          <Loader2 className="h-6 w-6 animate-spin text-rose-300" />
          <div className="text-xs font-semibold text-slate-100">{stage.label}</div>
          <div className="h-1.5 w-56 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-rose-400 transition-all" style={{ width: `${stage.pct ?? 8}%` }} />
          </div>
          <div className="text-[10px] text-slate-500">File Manager plays every format — conversion runs locally, nothing leaves the OS</div>
        </div>
      )}
      {!result && !stage && err && (
        <div className="flex flex-col items-center gap-2 px-6 text-center">
          <Film className="h-8 w-8 text-slate-500" />
          <div className="text-sm text-slate-200">Playback problem</div>
          <div className="max-w-sm text-xs text-slate-500">{err}</div>
        </div>
      )}
    </div>
  )
}

/** generic single-file preview: image / video / audio / pdf / fallback */
function FilePreview({ node, onClose }: { node: FSNode; onClose: () => void }) {
  const src = useSrc(node)
  const [zoom, setZoom] = useState(1)
  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-black/95 backdrop-blur-sm">
      <div className="flex flex-none items-center gap-3 border-b border-white/10 px-3 py-2">
        <div className="min-w-0 flex-1 truncate text-sm font-medium text-slate-100">{node.name}</div>
        {fs.isImage(node) && src && (
          <div className="flex items-center gap-1 rounded-full bg-white/8 px-1.5 py-1">
            <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.2, z * 0.8))} className="flex h-7 w-7 items-center justify-center rounded-full text-slate-200 hover:bg-white/15">
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="w-12 text-center text-[10.5px] tabular-nums text-slate-300">{Math.round(zoom * 100)}%</span>
            <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(8, z * 1.25))} className="flex h-7 w-7 items-center justify-center rounded-full text-slate-200 hover:bg-white/15">
              <ZoomIn className="h-4 w-4" />
            </button>
            <button type="button" title="Fit to screen" aria-label="Fit image" onClick={() => setZoom(1)} className="flex h-7 w-7 items-center justify-center rounded-full text-slate-200 hover:bg-white/15">
              <Maximize className="h-4 w-4" />
            </button>
          </div>
        )}
        <TBtn title="Download" onClick={() => void downloadNode(node)}>
          <Download className="h-4 w-4" /> <span className="hidden sm:inline">Download</span>
        </TBtn>
        <TBtn title="Close (Esc)" onClick={onClose}>
          <X className="h-4 w-4" />
        </TBtn>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-3">
        {fs.isVideo(node) && src ? (
          <UniversalVideoPane key={node.id} node={node} src={src} />
        ) : fs.isAudio(node) ? (
          <AudioPane node={node} src={src} />
        ) : fs.isPdf(node) && src ? (
          <iframe src={src} title={node.name} className="h-full w-full rounded-lg border border-white/10 bg-white" />
        ) : fs.isImage(node) && src ? (
          <img
            src={src}
            alt={node.name}
            className="rounded-lg object-contain shadow-2xl transition-transform"
            style={{ transform: `scale(${zoom})`, maxHeight: zoom === 1 ? '100%' : undefined, maxWidth: zoom === 1 ? '100%' : undefined }}
          />
        ) : /\.(html?)$/i.test(node.name) && src ? (
          /* Task 36 — web pages & exported games run right in the preview:
             Code Studio game exports and browser-converted pages are workable files */
          <div className="flex h-full w-full flex-col gap-1.5">
            <div className="flex flex-none items-center justify-between rounded-lg border border-sky-400/20 bg-sky-500/8 px-3 py-1.5">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                <Play className="h-3 w-3" /> Live web app {/game/i.test(node.name) || metaOf(node).kind === 'game' ? '· game running' : '· page running'}
              </span>
              <span className="text-[10px] text-slate-500">runs fully offline · self-contained file</span>
            </div>
            <iframe
              src={src}
              title={node.name}
              sandbox="allow-scripts allow-forms allow-modals allow-popups"
              className="min-h-0 w-full flex-1 rounded-lg border border-white/10 bg-white"
            />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="text-5xl">📦</div>
            <div className="text-sm text-slate-300">No preview available for this file</div>
            <div className="text-xs text-slate-500">{fmtSize(node.size || 0)} · {node.mime || 'unknown type'}</div>
            <TBtn onClick={() => void downloadNode(node)}>
              <Download className="h-4 w-4" /> Download
            </TBtn>
          </div>
        )}
      </div>
    </div>
  )
}

/** text/code viewer (also used for unlocked OS files). danger=true → Download triggers OS destruction.
 *  Task 55 — while Developer Options is ON, OS files (danger) become editable:
 *  an Edit button flips the <pre> into a textarea and Save seals the new text
 *  into the system file via fs.writeText. */
function TextCodeView({ node, danger, onClose }: { node: FSNode; danger?: boolean; onClose: () => void }) {
  const devMode = useOS((s) => s.devMode)
  const notify = useOS((s) => s.notify)
  const openApp = useOS((s) => s.openApp)
  const editable = !!danger && devMode
  /* Task 73 — an office binary (xlsx/docx/pptx/pdf…) must never render as
   * raw text: show a friendly "opens with <App>" card instead of garbage. */
  const officeTarget = !danger ? officeAppOf(node.name, node.mime) : null
  const [officeSniff, setOfficeSniff] = useState<OfficeApp | null>(null)
  useEffect(() => {
    if (officeTarget) return
    let dead = false
    void (async () => {
      try {
        const b = await fs.getBlob(node.id)
        if (!b || dead) return
        const ab = await b.slice(0, Math.min(b.size, 8_000_000)).arrayBuffer()
        const s = await sniffOfficeApp(ab)
        if (!dead && s) setOfficeSniff(s)
      } catch { /* ignore */ }
    })()
    return () => { dead = true }
  }, [node.id, officeTarget])
  const rerouteApp = officeTarget || officeSniff
  const [text, setText] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let dead = false
    fs.readText(node)
      .then((t) => {
        if (!dead) setText(t)
      })
      .catch(() => {
        if (!dead) setText('')
      })
    return () => {
      dead = true
    }
  }, [node])

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const save = async () => {
    if (saving) return
    setSaving(true)
    try {
      await fs.writeText(node, draft)
      setText(draft)
      setEditing(false)
      notify({ title: 'OS file saved', body: `${node.name} — the customized text is now part of the system image`, kind: 'success', emoji: '🧑‍💻' })
    } catch (e) {
      notify({ title: 'Save failed', body: e instanceof Error ? e.message : 'unknown error', kind: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#0b0e17]/97 backdrop-blur-sm">
      <div className="flex flex-none items-center gap-2 border-b border-white/10 px-3 py-2">
        <span className="text-base">🛡️</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-slate-100">{node.name}</div>
          <div className="text-[10px] uppercase tracking-wider text-amber-300/80">
            OS protected file
            {editable ? ' · unlocked by developer options — editable' : ''}
          </div>
        </div>
        {editable &&
          (editing ? (
            <>
              <TBtn title="Cancel editing" onClick={() => setEditing(false)}>
                <X className="h-4 w-4" /> <span className="hidden sm:inline">Cancel</span>
              </TBtn>
              <TBtn title="Save changes" onClick={() => void save()}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{' '}
                <span className="hidden sm:inline">Save</span>
              </TBtn>
            </>
          ) : (
            <TBtn
              title="Edit this system file (Developer options)"
              onClick={() => {
                setDraft(text ?? '')
                setEditing(true)
              }}
            >
              <PenLine className="h-4 w-4" /> <span className="hidden sm:inline">Edit</span>
            </TBtn>
          ))}
        {danger ? (
          <TBtn title="Download" onClick={() => window.dispatchEvent(new CustomEvent('os-destroy'))}>
            <Download className="h-4 w-4" /> <span className="hidden sm:inline">Download</span>
          </TBtn>
        ) : (
          <TBtn title="Download" onClick={() => void downloadNode(node)}>
            <Download className="h-4 w-4" /> <span className="hidden sm:inline">Download</span>
          </TBtn>
        )}
        <TBtn title="Close (Esc)" onClick={onClose}>
          <X className="h-4 w-4" />
        </TBtn>
      </div>
      <div className="os-scroll min-h-0 flex-1 overflow-auto p-4">
        {rerouteApp ? (
          /* Task 73 — friendly reroute card instead of binary garbage */
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <div className="text-5xl">{officeEmoji(rerouteApp)}</div>
            <div className="text-sm font-medium text-slate-200">
              {officeKindLabel(node.name)} detected
            </div>
            <div className="max-w-sm text-xs text-slate-500">
              {node.name} isn’t a text file — it opens with {OFFICE_APP_NAME[rerouteApp]}.
              {officeUnsupportedMsg(node.name)}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose()
                  openApp(rerouteApp, { nodeId: node.id }, node.name)
                }}
                className="flex items-center gap-2 rounded-md bg-sky-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-sky-600"
              >
                <Play className="h-3.5 w-3.5" /> Open with {OFFICE_APP_NAME[rerouteApp]}
              </button>
              <TBtn onClick={() => void downloadNode(node)}>
                <Download className="h-4 w-4" /> Download
              </TBtn>
            </div>
          </div>
        ) : text === null ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : editing ? (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            spellCheck={false}
            aria-label={`Edit ${node.name}`}
            className="h-full min-h-[320px] w-full resize-none rounded-lg border border-sky-400/30 bg-[#0e1626] p-3 font-mono text-[12px] leading-relaxed text-sky-100 outline-none focus:border-sky-400/60"
          />
        ) : (
          <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-sky-100/90">{text || '(empty file)'}</pre>
        )}
      </div>
    </div>
  )
}

/** OS password gate modal */
function OsPassModal({
  lockedFor,
  attempts,
  error,
  onSubmit,
  onCancel,
}: {
  lockedFor: number
  attempts: number
  error: string
  onSubmit: (pw: string) => void
  onCancel: () => void
}) {
  const [pw, setPw] = useState('')
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onCancel}>
      <div
        className="w-full max-w-xs rounded-2xl border border-white/12 bg-[#161b28] p-5 shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-center gap-2">
          <Lock className="h-4 w-4 text-amber-300" />
          <span className="text-sm font-semibold text-slate-100">Restricted OS file</span>
        </div>
        <p className="mb-4 text-xs leading-relaxed text-slate-400">
          This file is protected by REDSEC security. Enter the OS password to continue.
        </p>
        {lockedFor > 0 ? (
          <div className="mb-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 text-center">
            <div className="text-3xl mb-1">🔒</div>
            <div className="text-sm font-semibold text-rose-200">OS locked — try again in {lockedFor}s</div>
            <div className="mt-1 text-[11px] text-rose-300/70">Too many failed attempts ({attempts}/5)</div>
          </div>
        ) : (
          <>
            <input
              autoFocus
              type="password"
              value={pw}
              placeholder="OS password"
              onChange={(e) => setPw(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && onSubmit(pw)}
              className="mb-3 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-sky-400/60 focus:outline-none"
            />
            {error && <div className="mb-2 text-xs text-rose-300">✕ {error} — attempt {Math.min(attempts, 5)} of 5</div>}
            <div className="flex gap-2">
              <TBtn className="flex-1" onClick={onCancel}>
                Cancel
              </TBtn>
              <button
                type="button"
                onClick={() => onSubmit(pw)}
                className="h-8 flex-1 rounded-md bg-sky-600 text-xs font-medium text-white transition-colors hover:bg-sky-500"
              >
                Unlock
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* ZIP archive — preview contents + extract into the OS (Task 29)      */
/* ------------------------------------------------------------------ */

/** .zip files extract natively (JSZip); other formats show a graceful note */
const isZipNode = (n: FSNode): boolean => n.kind === 'file' && /\.zip$/i.test(n.name)
const isOtherArchiveNode = (n: FSNode): boolean => n.kind === 'file' && /\.(rar|7z|tar|gz|tgz|bz2|xz)$/i.test(n.name)

function ZipArchiveView({
  node,
  onClose,
  onOpenFolder,
}: {
  node: FSNode
  onClose: () => void
  onOpenFolder: (rootId: string) => void
}) {
  const notify = useOS.getState().notify
  const [entries, setEntries] = useState<ZipEntry[] | null>(null)
  const [err, setErr] = useState('')
  const [extracting, setExtracting] = useState<{ done: number; total: number; name: string } | null>(null)

  useEffect(() => {
    let dead = false
    listZipEntries(node)
      .then((list) => {
        if (!dead) setEntries(list)
      })
      .catch((e) => {
        if (!dead) setErr(e instanceof Error ? e.message : 'could not read the archive')
      })
    return () => {
      dead = true
    }
  }, [node])

  const files = entries ? entries.filter((e) => !e.dir) : []
  const folders = entries ? entries.filter((e) => e.dir).length : 0
  const totalBytes = files.reduce((s, e) => s + (e.size || 0), 0)

  const doExtract = async () => {
    if (extracting) return
    setExtracting({ done: 0, total: files.length, name: '' })
    const dest = node.parent && node.parent !== 'bin' ? node.parent : 'downloads'
    try {
      const r = await extractZipArchive(node, dest, (done, total, name) => setExtracting({ done, total, name }))
      notify({
        title: 'Archive extracted',
        body: `${r.files} files${r.folders ? ` · ${r.folders} folders` : ''}${r.skipped ? ` · ${r.skipped} skipped` : ''} — ready to use`,
        kind: 'success',
        emoji: '📦',
      })
      onOpenFolder(r.rootId)
    } catch (e) {
      notify({ title: 'Extract failed', body: e instanceof Error ? e.message : 'unknown error', kind: 'error' })
      setExtracting(null)
    }
  }

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex max-h-[86%] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#161b28] shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <PackageOpen className="h-4 w-4 text-amber-300" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-slate-100">{node.name}</div>
            <div className="text-[10px] text-slate-500">
              {entries
                ? `${files.length} file${files.length === 1 ? '' : 's'}${folders ? ` · ${folders} folder${folders === 1 ? '' : 's'}` : ''} · ${fmtSize(totalBytes)} inside`
                : 'reading archive…'}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close archive view" className="rounded p-1 text-slate-500 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {err && <div className="px-2 py-6 text-center text-xs text-rose-300">⚠ {err}</div>}
          {!err && !entries && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> listing contents…
            </div>
          )}
          {entries && (
            <div className="space-y-0.5">
              {entries.slice(0, 400).map((e, i) => (
                <div key={`${e.path}-${i}`} className="flex items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-white/5">
                  <span className="flex-none">{e.dir ? '📁' : '📄'}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-300">{e.path}</span>
                  {!e.dir && e.size > 0 && <span className="flex-none font-mono text-[9px] text-slate-600">{fmtSize(e.size)}</span>}
                </div>
              ))}
              {entries.length > 400 && <div className="px-2 py-1 text-[10px] text-slate-600">…and {entries.length - 400} more entries</div>}
            </div>
          )}
        </div>

        <div className="border-t border-white/10 px-4 py-3">
          {extracting ? (
            <div>
              <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
                <span className="truncate font-mono">extracting {extracting.name || '…'}</span>
                <span className="font-mono">
                  {extracting.done}/{extracting.total}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-black/40">
                <div
                  className="h-full rounded-full bg-amber-400 transition-all"
                  style={{ width: `${extracting.total ? Math.round((extracting.done / extracting.total) * 100) : 4}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <TBtn className="flex-1" onClick={onClose}>
                Close
              </TBtn>
              <button
                type="button"
                onClick={() => void doExtract()}
                disabled={!entries || Boolean(err)}
                className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md bg-amber-500 text-xs font-semibold text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
              >
                <FolderInput className="h-3.5 w-3.5" /> Extract all into the OS
              </button>
            </div>
          )}
          {entries && !extracting && (
            <p className="mt-2 text-center text-[10px] text-slate-600">
              Extracted files land in a new folder next to this archive — open, edit, or set them as wallpaper right away.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* main app                                                            */
/* ------------------------------------------------------------------ */

type Overlay =
  | { kind: 'gallery'; nodes: FSNode[]; index: number }
  | { kind: 'file'; node: FSNode }
  | { kind: 'text'; node: FSNode; danger?: boolean }
  | { kind: 'ospass'; node: FSNode }
  | { kind: 'ziparch'; node: FSNode }
  | null

/* ------------------------------------------------------------------ */
/* Archive vault — the InterCore insider parts, now inside File Manager */
/* ------------------------------------------------------------------ */

type ArcKind = 'image' | 'video' | 'audio' | 'file' | 'email'
type ArcSource = 'chat' | 'call' | 'mail'

interface ArcItem {
  id: string
  kind: ArcKind
  name: string
  mime: string
  size: number
  source: ArcSource
  fileId: string | null
  refId: string | null
  meta: { content?: string; [k: string]: unknown }
  createdAt: string
}

interface ArcCounts {
  all: number
  image: number
  video: number
  audio: number
  file: number
  email: number
  bytes: number
}

const ARC_KINDS: Array<{ id: ArcKind | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' },
  { id: 'file', label: 'Files' },
  { id: 'email', label: 'Emails' },
]

const ARC_SRC_CLS: Record<string, string> = {
  chat: 'border-violet-400/30 bg-violet-500/20 text-violet-300',
  call: 'border-sky-400/30 bg-sky-500/20 text-sky-300',
  mail: 'border-amber-400/30 bg-amber-500/20 text-amber-300',
}

const ARC_SRC_DOT: Record<string, string> = { chat: 'bg-violet-400', call: 'bg-sky-400', mail: 'bg-amber-400' }

const ARC_KIND_EMOJI: Record<ArcKind, string> = { image: '🖼️', video: '🎞️', audio: '🎵', file: '📄', email: '✉️' }

/** one archived item — Save lands the original bytes into Downloads of this FS */
function ArcCard({ it, onSave, onDelete, deleting }: { it: ArcItem; onSave: (it: ArcItem) => void; onDelete: (it: ArcItem) => void; deleting: boolean }) {
  return (
    <div className="group flex flex-col overflow-hidden rounded-xl border border-white/8 bg-white/[0.03] transition-all hover:border-sky-400/40 hover:bg-white/[0.06]">
      <div className="relative aspect-square w-full overflow-hidden bg-[#0d1120]" onContextMenu={(e) => openCtx(e.clientX, e.clientY, [
        { label: 'Save to Downloads', icon: '💾', onClick: () => onSave(it) },
        ...(it.fileId ? [{ label: 'Preview in new tab', icon: '🔍', onClick: () => window.open(`/api/files/${it.fileId}`, '_blank', 'noopener,noreferrer') }] : []),
        { separator: true as const },
        { label: 'Delete from Archive', icon: '🗑️', danger: true, onClick: () => onDelete(it) },
      ])}>
        {it.kind === 'image' && it.fileId ? (
          <img src={`/api/files/${it.fileId}`} alt={it.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3">
            <span className="text-3xl">{ARC_KIND_EMOJI[it.kind] || '📄'}</span>
            {it.kind === 'file' && <span className="max-w-full truncate rounded bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-slate-400">{it.mime}</span>}
          </div>
        )}
        <span className={`absolute left-1.5 top-1.5 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide backdrop-blur-sm ${ARC_SRC_CLS[it.source] ?? 'border-white/15 bg-white/10 text-slate-300'}`}>
          {it.source}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-2">
        <div className="truncate text-[11px] font-medium text-slate-200" title={it.name}>{it.name}</div>
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
          <span className="flex-none">{fmtSize(it.size)}</span>
          <span className="truncate">{fmtDate(new Date(it.createdAt).getTime())}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Save into the OS File Manager ▸ Downloads (original quality)"
            onClick={() => onSave(it)}
            className="flex h-6.5 flex-1 items-center justify-center gap-1 rounded-md bg-white/5 text-[10px] font-medium text-slate-200 transition-colors hover:bg-sky-500/20 hover:text-sky-200"
          >
            <Download className="h-3 w-3" /> Save to Files
          </button>
          {it.fileId && (
            <button
              type="button"
              title="Preview in a new tab"
              onClick={() => window.open(`/api/files/${it.fileId}`, '_blank', 'noopener,noreferrer')}
              className="flex h-6.5 w-7 flex-none items-center justify-center rounded-md bg-white/5 text-[10px] text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              🔍
            </button>
          )}
          <button
            type="button"
            title="Delete from the archive"
            disabled={deleting}
            onClick={() => onDelete(it)}
            className="flex h-6.5 w-7 flex-none items-center justify-center rounded-md bg-white/5 text-slate-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-40"
          >
            {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />}
          </button>
        </div>
      </div>
    </div>
  )
}

/** the Archive view (ex-InterCore): everything from Chat · Call · Mail in original quality */
function ArchiveSection() {
  const notify = useOS((s) => s.notify)
  const [items, setItems] = useState<ArcItem[]>([])
  const [counts, setCounts] = useState<ArcCounts>({ all: 0, image: 0, video: 0, audio: 0, file: 0, email: 0, bytes: 0 })
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [kindF, setKindF] = useState<ArcKind | 'all'>('all')
  const [srcF, setSrcF] = useState<ArcSource[]>([])
  const [q, setQ] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const fetchItems = async (silent = false) => {
    if (!silent) setPhase('loading')
    try {
      const params = new URLSearchParams()
      if (kindF !== 'all') params.set('kind', kindF)
      const qs = params.toString()
      const r = await fetch(`/api/archive${qs ? `?${qs}` : ''}`, { cache: 'no-store' })
      const j = (await r.json()) as { ok: boolean; counts: ArcCounts; items: ArcItem[] }
      if (!r.ok || !j.ok) throw new Error('vault unreachable')
      setItems(Array.isArray(j.items) ? j.items : [])
      setCounts(j.counts)
      setPhase('ready')
    } catch {
      if (!silent) setPhase('error')
    }
  }

  useEffect(() => {
    void fetchItems()
    const t = window.setInterval(() => void fetchItems(true), 15000)
    return () => window.clearInterval(t)
  }, [kindF])

  const visible = items.filter(
    (it) => (srcF.length === 0 || srcF.includes(it.source)) && (q.trim() === '' || it.name.toLowerCase().includes(q.trim().toLowerCase())),
  )

  const saveItem = async (it: ArcItem) => {
    try {
      let blob: Blob
      let name = it.name
      if (it.fileId) {
        const r = await fetch(`/api/files/${it.fileId}`)
        if (!r.ok) throw new Error()
        blob = await r.blob()
      } else {
        const content = typeof it.meta?.content === 'string' ? it.meta.content : ''
        blob = new Blob([content], { type: it.kind === 'email' ? 'message/rfc822' : it.mime || 'application/octet-stream' })
        if (it.kind === 'email' && !name.toLowerCase().endsWith('.eml')) name = `${name}.eml`
      }
      await fsLoad()
      await fs.addFile('downloads', name, { blob, mime: blob.type, size: it.size, meta: { fromArchive: true, source: it.source, savedAt: Date.now() } })
      notify({ title: '🗄️ Saved to Downloads', body: `${name} — original quality, in File Manager`, kind: 'success' })
    } catch {
      notify({ title: 'Could not save this item', body: it.name, kind: 'error' })
    }
  }

  const deleteItem = async (it: ArcItem) => {
    if (deletingId) return
    if (!window.confirm(`Delete "${it.name}" from the Archive? This cannot be undone.`)) return
    setDeletingId(it.id)
    try {
      const r = await fetch(`/api/archive/${it.id}`, { method: 'DELETE' })
      if (!r.ok) throw new Error()
      notify({ title: 'Deleted from Archive', body: it.name, kind: 'success' })
      await fetchItems(true)
    } catch {
      notify({ title: 'Delete failed', body: 'Try again in a moment.', kind: 'error' })
    } finally {
      setDeletingId(null)
    }
  }

  const trueEmpty = counts.all === 0 && kindF === 'all' && srcF.length === 0 && q.trim() === ''

  return (
    <div className="space-y-3">
      {/* stats */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-cyan-400/15 bg-cyan-500/[0.05] px-3 py-2">
        <span className="mr-1 text-[11px] font-semibold text-cyan-200">Archive vault</span>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">{counts.all} items</span>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">{counts.image} images</span>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">{counts.video} videos</span>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">{counts.audio} audio</span>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">{counts.file} files</span>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">{counts.email} emails</span>
        <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">{fmtSize(counts.bytes)} on disk</span>
        <span className="ml-auto hidden text-[10px] text-slate-500 sm:block">everything from Chat · Call · Mail, original quality</span>
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-1.5">
        {ARC_KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            onClick={() => setKindF(k.id)}
            aria-pressed={kindF === k.id}
            className={`flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium transition-all ${
              kindF === k.id ? 'border-sky-400/60 bg-sky-500/20 text-sky-200' : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/20 hover:text-white'
            }`}
          >
            {k.label}
          </button>
        ))}
        <span className="mx-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Source</span>
        {(['chat', 'call', 'mail'] as ArcSource[]).map((s) => {
          const active = srcF.includes(s)
          return (
            <button
              key={s}
              type="button"
              onClick={() => setSrcF((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))}
              aria-pressed={active}
              className={`flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-all ${
                active ? 'border-sky-400/60 bg-sky-500/20 text-sky-200' : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/20 hover:text-white'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${ARC_SRC_DOT[s] ?? 'bg-slate-400'}`} />
              {s}
            </button>
          )
        })}
        <div className="relative ml-auto w-full sm:w-52">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search the vault…"
            aria-label="Search the archive vault"
            className="h-7 w-full rounded-full border border-white/10 bg-white/5 pl-7 pr-2 text-[11px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-sky-400/50"
          />
        </div>
      </div>

      {/* grid */}
      {phase === 'loading' ? (
        <div className="flex h-28 items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening the vault…
        </div>
      ) : phase === 'error' ? (
        <EmptyState icon="⚠️" title="Vault unreachable" sub="The archive service did not respond — it will retry automatically." />
      ) : visible.length === 0 ? (
        trueEmpty ? (
          <EmptyState icon="🗄️" title="Nothing archived yet" sub="Share files in Chat, snapshot a Video Call or receive mail attachments — they all land here in original quality." />
        ) : (
          <EmptyState icon="🔍" title="No matches in the vault" sub="Adjust the kind or source filters, or clear the search." />
        )
      ) : (
        <div className="grid grid-cols-2 content-start gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {visible.map((it) => (
            <ArcCard key={it.id} it={it} onSave={(x) => void saveItem(x)} onDelete={(x) => void deleteItem(x)} deleting={deletingId === it.id} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function FileExplorer({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const notify = useOS((s) => s.notify)
  const openApp = useOS((s) => s.openApp)
  const desktopItems = useOS((s) => s.desktopItems)
  const osLock = useOS((s) => s.osLock)
  const focused = useOS((s) => s.focusedWin) === winId

  const initialFolder = typeof args?.folder === 'string' && ROOTS.some((r) => r.id === args?.folder) ? (args?.folder as string) : 'documents'
  const [curId, setCurId] = useState<string>(initialFolder)
  const [version, setVersion] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [q, setQ] = useState('')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [pwError, setPwError] = useState('')
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [unlocked, setUnlocked] = useState(false)
  /* Task 55 — Developer Options unlock every protected OS file for this session */
  const devMode = useOS((s) => s.devMode)
  const effUnlocked = unlocked || devMode

  /* This PC — host storage state (read-only File System Access) */
  const [hostPerm, setHostPerm] = useState<'none' | 'prompt' | 'granted' | 'denied' | 'unsupported'>('none')
  const [hostHandle, setHostHandle] = useState<HostDirHandle | null>(null)
  const [hostPath, setHostPath] = useState<HostDirHandle[]>([])
  const [hostItems, setHostItems] = useState<HostItem[]>([])
  const [hostLoading, setHostLoading] = useState(false)
  const [hostNote, setHostNote] = useState('')
  const [hostPreview, setHostPreview] = useState<null | {
    name: string
    mime: string
    size: number
    url?: string
    text?: string
    isImage: boolean
    item?: HostItem
  }>(null)
  const hostPreviewUrl = useRef<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const resolvedRef = useRef(false)
  const renameCancelled = useRef(false)

  const refresh = () => setVersion((v) => v + 1)

  /* ZIP export — whole FS or a single folder subtree */
  const [zipping, setZipping] = useState(false)
  const zipTree = async (rootId?: string) => {
    if (zipping) return
    setZipping(true)
    const target = rootId ? fs.get(rootId)?.name || 'folder' : 'all files'
    notify({ title: 'Packing ZIP…', body: `Collecting ${target} — this can take a moment`, kind: 'info', emoji: '🗜️' })
    try {
      const r = await exportFsZip({
        rootId,
        zipName: rootId ? `${fs.get(rootId)?.name || 'folder'}.zip` : undefined,
        onProgress: (p) => {
          if (p.done % 25 === 0) notify({ title: 'Packing ZIP…', body: `${p.done}/${p.total} — ${p.name}`, kind: 'info', emoji: '🗜️' })
        },
      })
      if (!r) throw new Error('nothing to export')
      notify({
        title: 'ZIP download started',
        body: `${r.files} file${r.files === 1 ? '' : 's'} · ${fmtSize(r.size)}${r.skipped ? ` · ${r.skipped} remote saved as .URL.txt` : ''}`,
        kind: 'success',
        emoji: '⬇️',
      })
    } catch {
      notify({ title: 'ZIP export failed', body: 'Nothing to pack or export error', kind: 'error' })
    } finally {
      setZipping(false)
    }
  }

  /* initial FS load + args.nodeId resolution */
  useEffect(() => {
    let dead = false
    fsLoad()
      .then(() => {
        if (dead) return
        if (!resolvedRef.current) {
          resolvedRef.current = true
          const nid = typeof args?.nodeId === 'string' ? args.nodeId : null
          if (nid) {
            const n = fs.get(nid)
            if (n) setCurId(n.kind === 'folder' ? n.id : n.parent || 'documents')
          }
        }
        setLoaded(true)
        setVersion((v) => v + 1)
      })
      .catch(() => {
        if (!dead) setLoaded(true)
      })
    return () => {
      dead = true
    }
  }, [args])

  /* ---------------- This PC: permission + host browsing ---------------- */
  const readHostDir = async (dir: HostDirHandle, trail: HostDirHandle[]) => {
    setHostLoading(true)
    setHostNote('')
    try {
      const list: HostItem[] = []
      let capped = false
      const iter = dir.entries()
      for (;;) {
        const r = await iter.next()
        if (r.done) break
        const [name, handle] = r.value
        if (name.startsWith('.')) continue
        const item: HostItem = { name, kind: handle.kind, handle }
        if (handle.kind === 'file') {
          try {
            const f = await (handle as HostFileHandle).getFile()
            item.size = f.size
            item.type = f.type
          } catch {
            /* unreadable entry — still listed */
          }
        }
        list.push(item)
        if (list.length >= HOST_ENTRY_CAP) {
          capped = true
          break
        }
      }
      list.sort((a, b) =>
        a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.kind === 'directory' ? -1 : 1,
      )
      setHostItems(list)
      setHostPath(trail)
      setHostNote(capped ? `Showing the first ${HOST_ENTRY_CAP} items — use the search box to narrow down.` : '')
    } catch (err) {
      setHostItems([])
      setHostNote(err instanceof Error && /permission/i.test(err.message) ? 'Permission denied for this folder.' : 'This folder could not be read.')
    } finally {
      setHostLoading(false)
    }
  }

  const loadHostRoot = async (h: HostDirHandle) => {
    setHostHandle(h)
    setHostPerm('granted')
    await readHostDir(h, [h])
  }

  /* resolve the persisted handle when This PC is opened */
  useEffect(() => {
    if (curId !== 'thispc') return
    let dead = false
    void (async () => {
      if (!hostDirPicker()) {
        if (!dead) setHostPerm('unsupported')
        return
      }
      try {
        const saved = (await idbGet(HOST_FS_KEY)) as HostDirHandle | undefined
        if (dead) return
        if (!saved) {
          setHostPerm('none')
          return
        }
        const st = saved.queryPermission ? await saved.queryPermission({ mode: 'read' }) : 'granted'
        if (dead) return
        if (st === 'granted') await loadHostRoot(saved)
        else setHostPerm(st === 'denied' ? 'denied' : 'prompt')
        setHostHandle(saved)
      } catch {
        if (!dead) setHostPerm('none')
      }
    })()
    return () => {
      dead = true
    }
  }, [curId])

  const grantHostAccess = async () => {
    const pick = hostDirPicker()
    if (!pick) return
    try {
      const h = await pick({ mode: 'read' })
      await idbSet(HOST_FS_KEY, h)
      await loadHostRoot(h)
      notify({ title: 'Storage connected', body: `${h.name} is now visible in This PC`, kind: 'success', emoji: '💾' })
    } catch {
      /* user cancelled the picker — stay on the explainer */
    }
  }

  const regrantHostAccess = async () => {
    if (!hostHandle) return
    try {
      const st = hostHandle.requestPermission ? await hostHandle.requestPermission({ mode: 'read' }) : 'granted'
      if (st === 'granted') await loadHostRoot(hostHandle)
      else setHostPerm('denied')
    } catch {
      setHostPerm('denied')
    }
  }

  const forgetHostAccess = async () => {
    await idbDel(HOST_FS_KEY).catch(() => undefined)
    setHostHandle(null)
    setHostPath([])
    setHostItems([])
    setHostPerm('none')
    setHostNote('')
  }

  const openHostDir = (it: HostItem) => {
    const dir = it.handle as HostDirHandle
    if (!hostPath.length) return
    void readHostDir(dir, [...hostPath, dir])
  }

  const hostUp = () => {
    if (hostPath.length <= 1) return
    const trail = hostPath.slice(0, -1)
    void readHostDir(trail[trail.length - 1], trail)
  }

  const closeHostPreview = () => {
    if (hostPreviewUrl.current) {
      URL.revokeObjectURL(hostPreviewUrl.current)
      hostPreviewUrl.current = null
    }
    setHostPreview(null)
  }

  const importHostFile = async (it: HostItem, asWallpaper: boolean) => {
    try {
      const f = await (it.handle as HostFileHandle).getFile()
      await fsLoad()
      const root = f.type.startsWith('image/') ? 'photos' : f.type.startsWith('video/') ? 'videos' : 'downloads'
      const node = await fs.addFile(root, f.name, { blob: f, mime: f.type || undefined })
      if (asWallpaper) {
        useOS.getState().set({ wallpaper: `custom:${node.id}` })
        notify({ title: 'Wallpaper set', body: `${f.name} imported from This PC`, kind: 'success', emoji: '🖼️' })
      } else {
        notify({ title: 'Imported to OS', body: `${f.name} → ${root === 'photos' ? 'Photos' : root === 'videos' ? 'Videos' : 'Downloads'}`, kind: 'success', emoji: '📥' })
      }
    } catch {
      notify({ title: 'Import failed', body: it.name, kind: 'error' })
    }
  }

  const openHostFile = async (it: HostItem) => {
    try {
      const f = await (it.handle as HostFileHandle).getFile()
      const img = isHostImage(it)
      const playable = isHostPlayable(it)
      const pdf = isHostPdf(it)
      if (img || playable || pdf) {
        if (hostPreviewUrl.current) URL.revokeObjectURL(hostPreviewUrl.current)
        const url = URL.createObjectURL(f)
        hostPreviewUrl.current = url
        setHostPreview({ name: it.name, mime: f.type || 'application/octet-stream', size: f.size, url, isImage: img, item: it })
        return
      }
      if (HOST_TEXT_RE.test(it.name) && f.size <= 262_144) {
        const text = await f.text()
        setHostPreview({ name: it.name, mime: 'text/plain', size: f.size, text, isImage: false, item: it })
        return
      }
      setHostPreview({ name: it.name, mime: f.type || 'application/octet-stream', size: f.size, isImage: false, item: it })
    } catch {
      notify({ title: 'Could not open file', body: it.name, kind: 'error' })
    }
  }

  const hostItemCtx = (e: React.MouseEvent, it: HostItem) => {
    e.preventDefault()
    openCtx(e.clientX, e.clientY, [
      it.kind === 'directory'
        ? { label: 'Open', icon: '📂', onClick: () => openHostDir(it) }
        : { label: 'Open', icon: '📂', onClick: () => void openHostFile(it) },
      ...(it.kind === 'file'
        ? [{ label: 'Import to OS', icon: '📥', onClick: () => void importHostFile(it, false) }]
        : []),
      ...(it.kind === 'file' && isHostImage(it)
        ? [{ label: 'Set as wallpaper', icon: '🖼️', onClick: () => void importHostFile(it, true) }]
        : []),
    ])
  }

  /* refresh when focused + gentle poll while focused (FS is not reactive) */
  useEffect(() => {
    if (!focused) return
    fsLoad()
      .then(() => setVersion((v) => v + 1))
      .catch(() => {})
    const t = setInterval(() => setVersion((v) => v + 1), 4000)
    return () => clearInterval(t)
  }, [focused])

  /* 1s ticker for the OS-lock countdown; auto-clears expired lock */
  useEffect(() => {
    const t = setInterval(() => {
      setNowTick(Date.now())
      const lock = useOS.getState().osLock
      if (lock.lockedUntil && lock.lockedUntil <= Date.now()) {
        useOS.getState().setOsLock({ attempts: 0, lockedUntil: 0 })
        setPwError('')
      }
    }, 1000)
    return () => clearInterval(t)
  }, [])

  /* ---------------- derived data ---------------- */
  const cur = fs.get(curId)
  const kids = loaded ? fs.children(curId) : []
  const qf = q.trim().toLowerCase()
  const filterQ = (list: FSNode[]): FSNode[] => (qf ? list.filter((n) => n.name.toLowerCase().includes(qf)) : list)
  const folders = filterQ(kids.filter((n) => n.kind === 'folder')).sort(sortNodes)
  const files = filterQ(kids.filter((n) => n.kind === 'file')).sort(sortNodes)
  const images = files.filter((n) => fs.isImage(n))
  const videos = files.filter((n) => fs.isVideo(n))
  const others = files.filter((n) => !fs.isImage(n) && !fs.isVideo(n))
  const path = loaded ? fs.path(curId) : []
  const parent = cur?.parent ? fs.get(cur.parent) : null
  const lockedFor = osLock.lockedUntil > nowTick ? Math.ceil((osLock.lockedUntil - nowTick) / 1000) : 0

  /* ---------------- actions ---------------- */

  const doRename = async (id: string, val: string) => {
    if (renameCancelled.current) {
      renameCancelled.current = false
      setRenamingId(null)
      return
    }
    const v = val.trim()
    const n = fs.get(id)
    /* Black Sea extreme anti-tamper — renaming a protected OS file without
       Developer Options is a breach: the device is banned forever. */
    if (n && v && v !== n.name && (n.meta as { locked?: boolean } | null)?.locked && !devMode) {
      setRenamingId(null)
      if (useOS.getState().securityExtreme) {
        dispatchBreach('os_file_tamper', `rename attempt on protected system file "${n.name}" → "${v}" (Developer Options OFF)`)
        return
      }
      notify({ title: 'Blocked by Black Sea', body: `${n.name} is a protected OS file — turn on Developer Options to modify it.`, kind: 'error', emoji: '🛡️' })
      return
    }
    if (n && v && v !== n.name) {
      try {
        await fs.rename(id, v)
        notify({ title: 'Renamed', body: `${n.name} → ${v}`, kind: 'success' })
      } catch {
        notify({ title: 'Rename failed', kind: 'error' })
      }
    }
    setRenamingId(null)
    refresh()
  }

  const cancelRename = () => {
    renameCancelled.current = true
    setRenamingId(null)
  }

  const doTrash = async (id: string) => {
    try {
      const n = fs.get(id)
      /* Black Sea extreme anti-tamper — deleting a protected OS file without
         Developer Options is a breach: the device is banned forever. */
      if (n && (n.meta as { locked?: boolean } | null)?.locked && !devMode) {
        if (useOS.getState().securityExtreme) {
          dispatchBreach('os_file_tamper', `delete attempt on protected system file "${n?.name || id}" (Developer Options OFF)`)
          return
        }
        notify({ title: 'Blocked by Black Sea', body: `${n.name} is a protected OS file — turn on Developer Options to delete it.`, kind: 'error', emoji: '🛡️' })
        return
      }
      await fsLoad()
      await fs.trash(id)
      // keep the Desktop clean if this was a desktop folder shortcut
      const desk = useOS.getState().desktopItems.find((d) => d.id === `desk_f_${id}`)
      if (desk) useOS.getState().removeDesktopItem(desk.id)
      notify({ title: 'Moved to Bin', body: n?.name, kind: 'success', emoji: '🗑️' })
      refresh()
    } catch {
      notify({ title: 'Could not delete item', kind: 'error' })
    }
  }

  const createFolder = async () => {
    try {
      await fsLoad()
      /* the Docker is an aggregate view — new folders land in Documents */
      const n = await fs.createFolder(curId === 'docker' ? 'documents' : curId, 'New folder')
      setRenamingId(n.id)
      refresh()
    } catch {
      notify({ title: 'Could not create folder', kind: 'error' })
    }
  }

  const createTextFile = async () => {
    try {
      await fsLoad()
      await fs.addFile(curId === 'docker' ? 'documents' : curId, 'New Text.txt', { mime: 'text/plain', size: 0, meta: { kind: 'text', text: '' } })
      notify({ title: 'Text file created', kind: 'success', emoji: '📄' })
      refresh()
    } catch {
      notify({ title: 'Could not create file', kind: 'error' })
    }
  }

  const handleUpload = async (list: FileList | null) => {
    if (!list || !list.length) return
    const arr = Array.from(list)
    setUploading({ done: 0, total: arr.length })
    let ok = 0
    let blocked = 0
    let warned = 0
    try {
      await fsLoad()
      /* Task 35 — the Docker is a live aggregate; uploads land in their home root */
      const dest = curId === 'docker' ? 'downloads' : curId
      for (let i = 0; i < arr.length; i++) {
        const f = arr[i]
        try {
          /* Velikan real-time gate — text-ish uploads are scanned before landing */
          if (f.size < 2_000_000 && /\.(html?|css|js|mjs|json|txt|md|xml|svg|py|java|sql|ts|tsx|asm|nasm|s|ld)$/i.test(f.name)) {
            const text = await f.text()
            const { verdict, threats } = avInspect(f.name, text)
            if (verdict === 'malicious') {
              blocked++
              quarantineAdd({ name: f.name, source: 'fs', sig: threats[0]?.sig || 'unknown', sigName: threats[0]?.name || 'unknown', severity: threats[0]?.severity || 'critical' })
              useOS.getState().notify({ title: `🦠 Shield blocked ${f.name}`, body: `${threats[0]?.name || 'malware'} (${threats[0]?.severity}) — quarantined, not saved.`, kind: 'error', app: 'shield' })
              setUploading({ done: i + 1, total: arr.length })
              continue
            }
            if (verdict === 'suspicious') warned++
            await fs.addFile(dest, f.name, { blob: f, mime: f.type || undefined })
            ok++
          } else {
            await fs.addFile(dest, f.name, { blob: f, mime: f.type || undefined })
            ok++
          }
        } catch {
          /* skip single failed file */
        }
        setUploading({ done: i + 1, total: arr.length })
      }
      if (ok > 0) notify({ title: `Uploaded ${ok} file${ok === 1 ? '' : 's'}`, body: `${blocked ? `${blocked} blocked by Velikan · ` : ''}${warned ? `${warned} flagged as suspicious · ` : ''}Saved to ${curId === 'docker' ? 'Downloads (Docker home)' : cur?.name || 'folder'}`, kind: blocked ? 'warn' : 'success', emoji: blocked ? '🛡️' : '📥' })
      else if (blocked > 0) notify({ title: `All uploads blocked`, body: `${blocked} malicious file${blocked === 1 ? '' : 's'} stopped by Velikan.`, kind: 'error', emoji: '🦠' })
      refresh()
    } catch {
      notify({ title: 'Upload failed', kind: 'error' })
    } finally {
      setUploading(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const openImagesGallery = (list: FSNode[], node: FSNode) => {
    const idx = list.findIndex((x) => x.id === node.id)
    setOverlay({ kind: 'gallery', nodes: list, index: Math.max(0, idx) })
  }

  const setOsWallpaper = async (n: FSNode) => {
    try {
      let id = n.id
      const blob = await fs.getBlob(n.id)
      if (!blob) {
        /* remote/stock image — import a local copy so the wallpaper resolves and survives reboots */
        if (!n.url) throw new Error('no image source')
        notify({ title: 'Fetching image…', body: n.name, kind: 'info', emoji: '🖼️' })
        const res = await fetch(n.url)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.blob()
        await fsLoad()
        const node = await fs.addFile('photos', n.name, { blob: data, mime: n.mime || data.type, meta: { kind: 'wallpaper' } })
        id = node.id
      }
      useOS.getState().set({ wallpaper: `custom:${id}` })
      notify({ title: 'Wallpaper set', body: n.name, kind: 'success', emoji: '🖼️' })
    } catch {
      notify({ title: 'Could not set wallpaper', body: n.name, kind: 'error' })
    }
  }

  const extractHere = async (n: FSNode) => {
    /* extract into the current folder when it's a real user folder, else next to the archive */
    const special = ['bin', 'os', 'archive', 'thispc']
    const dest = !special.includes(curId) && fs.get(curId)?.kind === 'folder' ? curId : n.parent || 'downloads'
    notify({ title: 'Extracting…', body: n.name, kind: 'info', emoji: '📦' })
    try {
      const r = await extractZipArchive(n, dest)
      notify({
        title: 'Archive extracted',
        body: `${r.files} files${r.folders ? ` · ${r.folders} folders` : ''}${r.skipped ? ` · ${r.skipped} skipped` : ''} — ready to use`,
        kind: 'success',
        emoji: '📦',
      })
      setCurId(r.rootId)
      setQ('')
      refresh()
    } catch (e) {
      notify({ title: 'Extract failed', body: e instanceof Error ? e.message : 'unknown error', kind: 'error' })
    }
  }

  const openNode = (n: FSNode) => {
    const m = metaOf(n)
    if (n.kind === 'folder') {
      setCurId(n.id)
      setQ('')
      return
    }
    if (m.locked) {
      if (effUnlocked) {
        setOverlay({ kind: 'text', node: n, danger: true })
      } else {
        setPwError('')
        setOverlay({ kind: 'ospass', node: n })
      }
      return
    }
    const link = appFromLink(m.appLink)
    if (link) {
      openApp(link)
      return
    }
    if (isZipNode(n)) {
      setOverlay({ kind: 'ziparch', node: n })
      return
    }
    if (fs.isImage(n)) {
      const inView = files.filter((x) => fs.isImage(x))
      openImagesGallery(inView.length ? inView : [n], n)
      return
    }
    if (fs.isVideo(n) || fs.isAudio(n) || /\.(html?)$/i.test(n.name)) {
      /* Task 36 — .html opens the live pane: exported games & converted pages RUN */
      setOverlay({ kind: 'file', node: n })
      return
    }
    /* Task 73 — office files (.xlsx .xls .ods .csv .tsv .docx .pptx .pdf) open
     * straight in their Open Suite app — Word / Sheet / Presentation / PDF
     * Viewer — never a blank text pane or a broken preview. */
    const office = officeAppOf(n.name, n.mime)
    if (office) {
      openApp(office, { nodeId: n.id }, n.name)
      return
    }
    setOverlay({ kind: 'text', node: n })
  }

  const tryOsPassword = (node: FSNode, pw: string) => {
    if (pw === 'REfalcon.html') {
      useOS.getState().setOsLock({ attempts: 0, lockedUntil: 0 })
      setUnlocked(true)
      setPwError('')
      setOverlay({ kind: 'text', node, danger: true })
      notify({ title: 'Access granted', body: node.name, kind: 'success', emoji: '🔓' })
    } else {
      const st = useOS.getState()
      const attempts = st.osLock.attempts + 1
      if (attempts >= 5) {
        st.setOsLock({ attempts, lockedUntil: Date.now() + 60_000 })
        notify({ title: 'OS locked', body: 'Too many failed attempts — locked for 1 minute', kind: 'warn', emoji: '🔒' })
        /* Black Sea extreme — 5 wrong OS passwords on protected system files is
           a BRACE-breaching attempt: the device is banned forever, in realtime,
           in every browser. */
        if (st.securityExtreme) {
          dispatchBreach('os_password_breach', `${attempts} wrong OS passwords on protected system file "${node.name}"`)
        }
      } else {
        st.setOsLock({ attempts, lockedUntil: 0 })
      }
      setPwError('Wrong password')
    }
  }

  /* Task 39 — right-click "Open with" → the document suite + PDF Viewer
   * Task 53 — Cone Player: media files play natively; EVERY other file
   * converts into a playable synth video/audio stream. */
  /* Task 73 — full cross-open matrix: every office type lists its OWN app
   * first, plus the suite apps that can honestly handle it, so any
   * .csv/.xlsx/.pptx/.docx/.pdf can always reach the right window. */
  const openWithItems = (n: FSNode): MenuItem[] => {
    if (n.kind !== 'file') return []
    const nm = n.name.toLowerCase()
    const items: MenuItem[] = []
    const openIn = (app: string, label: string, icon: string) =>
      items.push({ label, icon, onClick: () => openApp(app, { nodeId: n.id }, n.name) })
    if (fs.isPdf(n) || PDF_FILE_RE.test(nm)) openIn('pdfviewer', 'Open with PDF Viewer', '📕')
    if (WORD_FILE_RE.test(nm) || WORD_TEXT_RE.test(nm)) openIn('word', 'Open with Word', '📝')
    if (SLIDES_FILE_RE.test(nm)) openIn('presentation', 'Open with Presentation', '📊')
    if (SHEET_FILE_RE.test(nm)) openIn('sheet', 'Open with Sheet', '📈')
    if (/\.(csv|tsv)$/i.test(nm)) openIn('word', 'Open as text in Word', '📋')
    if (fs.isVideo(n) || fs.isAudio(n)) openIn('coneplayer', 'Open with Cone Player', '🎬')
    else {
      items.push({ label: 'Cone Player — convert to video', icon: '🔶', onClick: () => openApp('coneplayer', { nodeId: n.id, convert: 'video' }, n.name) })
      items.push({ label: 'Cone Player — convert to audio', icon: '🎵', onClick: () => openApp('coneplayer', { nodeId: n.id, convert: 'audio' }, n.name) })
    }
    /* Enna E/Dtor + M/Ø — every image/video in the OS opens in the editors */
    if (fs.isImage(n)) openIn('photoeditor', 'Open with Enna E/Dtor', '🎨')
    if (fs.isVideo(n)) openIn('mvideo', 'Open with M/Ø Video', '🎬')
    return items.length ? [{ separator: true as const }, { label: 'Open with', icon: '🧩', disabled: true }, ...items] : []
  }

  const itemCtx = (e: React.MouseEvent, n: FSNode) => {
    const m = metaOf(n)
    if (m.locked) {
      openCtx(e.clientX, e.clientY, [
        { label: 'Open', icon: '🔓', onClick: () => openNode(n) },
        devMode
          ? { label: 'Protected OS file — unlocked by Developer options', icon: '🧑‍💻', disabled: true }
          : { label: 'Protected OS file', icon: '🛡️', disabled: true },
      ])
      return
    }
    const user = isUserNode(n)
    openCtx(e.clientX, e.clientY, [
      { label: 'Open', icon: '📂', onClick: () => openNode(n) },
      ...openWithItems(n),
      ...(isZipNode(n)
        ? [
            { label: 'Extract here', icon: '📦', onClick: () => void extractHere(n) },
            { label: 'View contents', icon: '🧾', onClick: () => setOverlay({ kind: 'ziparch', node: n }) },
          ]
        : []),
      ...(isOtherArchiveNode(n) ? [{ label: 'Extract — ZIP only (repack as .zip)', icon: '📦', disabled: true }] : []),
      ...(n.kind === 'folder'
        ? [{ label: 'Download as ZIP', icon: '🗜️', onClick: () => void zipTree(n.id) }]
        : [{ label: 'Download', icon: '⬇️', onClick: () => void downloadNode(n) }]),
      ...(fs.isImage(n)
        ? [{ label: 'Set as wallpaper', icon: '🖼️', onClick: () => void setOsWallpaper(n) }]
        : []),
      ...(user
        ? [
            { separator: true as const },
            { label: 'Rename', icon: '✏️', onClick: () => setRenamingId(n.id) },
            { label: 'Delete', icon: '🗑️', danger: true, onClick: () => void doTrash(n.id) },
          ]
        : []),
    ])
  }

  const emptyCtx = (e: React.MouseEvent) => {
    e.preventDefault()
    openCtx(e.clientX, e.clientY, [
      { label: 'New folder', icon: '📁', onClick: () => void createFolder() },
      { label: 'New text file', icon: '📄', onClick: () => void createTextFile() },
      { separator: true },
      { label: 'Upload files…', icon: '📥', onClick: () => fileInputRef.current?.click() },
      ...(curId !== 'bin' ? [{ label: 'Download this folder as ZIP', icon: '🗜️', onClick: () => void zipTree(curId) }] : []),
    ])
  }

  /* ---------------- render helpers ---------------- */

  const tilesFor = (list: FSNode[], chip?: (n: FSNode) => string | undefined) =>
    list.map((n) => (
      <Tile
        key={n.id}
        node={n}
        onOpen={() => openNode(n)}
        chip={chip?.(n)}
        renaming={renamingId === n.id}
        onCommitRename={(v) => void doRename(n.id, v)}
        onCancelRename={cancelRename}
        onCtx={(e) => itemCtx(e, n)}
      />
    ))

  const rowsFor = (list: FSNode[], extra?: (n: FSNode) => React.ReactNode) =>
    list.map((n) => (
      <Row
        key={n.id}
        node={n}
        onOpen={() => openNode(n)}
        renaming={renamingId === n.id}
        onCommitRename={(v) => void doRename(n.id, v)}
        onCancelRename={cancelRename}
        onCtx={(e) => itemCtx(e, n)}
        extra={extra?.(n)}
      />
    ))

  const gridCls = 'grid grid-cols-[repeat(auto-fill,minmax(108px,1fr))] gap-2.5'

  const renderGeneric = (title?: string) => (
    <>
      {folders.length > 0 && (
        <>
          {title ? null : <SectionTitle count={folders.length}>Folders</SectionTitle>}
          <div className={gridCls}>{tilesFor(folders)}</div>
        </>
      )}
      {files.length > 0 && (
        <>
          <SectionTitle count={files.length}>{title || 'Files'}</SectionTitle>
          {view === 'grid' ? <div className={gridCls}>{tilesFor(files)}</div> : <div className="flex flex-col gap-0.5">{rowsFor(files)}</div>}
        </>
      )}
      {folders.length === 0 && files.length === 0 && (
        <EmptyState icon="📂" title={qf ? 'No results' : 'This folder is empty'} sub={qf ? `Nothing matches “${q}” here.` : 'Right-click to create folders & files, or use Upload.'} />
      )}
    </>
  )

  const renderPhotos = () => (
    <>
      {folders.length > 0 && (
        <>
          <SectionTitle count={folders.length}>Folders</SectionTitle>
          <div className={gridCls}>{tilesFor(folders)}</div>
        </>
      )}
      <SectionTitle count={images.length}>Photos</SectionTitle>
      {images.length === 0 && others.length === 0 && folders.length === 0 ? (
        <EmptyState icon="🖼️" title={qf ? 'No photos match your search' : 'No photos yet'} sub="Take a photo with the Camera app or upload images here." />
      ) : images.length === 0 ? (
        <div className="py-3 text-center text-xs text-slate-500">No images here.</div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-2.5">
          {images.map((n) => (
            <Tile key={n.id} node={n} onOpen={() => openImagesGallery(images, n)} onCtx={(e) => itemCtx(e, n)} />
          ))}
        </div>
      )}
      {others.length > 0 && (
        <>
          <SectionTitle count={others.length}>Other files</SectionTitle>
          {view === 'grid' ? <div className={gridCls}>{tilesFor(others)}</div> : <div className="flex flex-col gap-0.5">{rowsFor(others)}</div>}
        </>
      )}
    </>
  )

  const renderVideos = () => (
    <>
      {folders.length > 0 && (
        <>
          <SectionTitle count={folders.length}>Folders</SectionTitle>
          <div className={gridCls}>{tilesFor(folders)}</div>
        </>
      )}
      <SectionTitle count={videos.length}>Videos</SectionTitle>
      {videos.length === 0 ? (
        <div className="py-4 text-center text-xs text-slate-500">No videos here yet.</div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5">
          {videos.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => setOverlay({ kind: 'file', node: n })}
              onContextMenu={(e) => itemCtx(e, n)}
              title={`${n.name} — ${fmtSize(n.size || 0)}`}
              className="group overflow-hidden rounded-xl border border-white/8 bg-white/[0.03] text-left transition-all hover:border-sky-400/40 hover:bg-white/[0.06]"
            >
              <div className="relative flex aspect-video w-full items-center justify-center bg-gradient-to-br from-slate-700/60 to-black">
                <span className="pointer-events-none text-3xl drop-shadow">🎬</span>
              </div>
              <div className="p-2">
                <div className="line-clamp-1 text-[11.5px] font-medium text-slate-200">{n.name}</div>
                <div className="text-[10px] text-slate-500">{fmtSize(n.size || 0)}</div>
              </div>
            </button>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <>
          <SectionTitle count={others.length}>Other files</SectionTitle>
          {view === 'grid' ? <div className={gridCls}>{tilesFor(others)}</div> : <div className="flex flex-col gap-0.5">{rowsFor(others)}</div>}
        </>
      )}
    </>
  )

  const renderDownloads = () => (
    <>
      {folders.length > 0 && (
        <>
          <SectionTitle count={folders.length}>Folders</SectionTitle>
          <div className={gridCls}>{tilesFor(folders)}</div>
        </>
      )}
      <SectionTitle count={files.length}>Downloads</SectionTitle>
      {files.length === 0 ? (
        <EmptyState icon="📥" title={qf ? 'No results' : 'Downloads is empty'} sub="Files you download from the Web Browser, mail attachments and archive saves land here automatically — with live progress." />
      ) : view === 'grid' ? (
        <div className={gridCls}>{tilesFor(files, (n) => (metaOf(n).downloadedFrom ? 'Web' : metaOf(n).appLink ? 'App' : undefined))}</div>
      ) : (
        <div className="flex flex-col gap-0.5">{rowsFor(files)}</div>
      )}
    </>
  )

  const renderOs = () => (
    <>
      <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3.5 py-2.5">
        <Lock className="h-4 w-4 flex-none text-amber-300" />
        <div className="text-xs leading-relaxed text-amber-100/80">
          These are core REDSEC system files. They are <b>password protected</b> — tampering with them can damage the OS.
        </div>
      </div>
      {folders.length > 0 && (
        <>
          <SectionTitle count={folders.length}>Kernel & system folders</SectionTitle>
          <div className={gridCls}>{tilesFor(folders)}</div>
        </>
      )}
      {files.length === 0 && folders.length === 0 ? (
        <EmptyState icon="🛡️" title="No OS files found" />
      ) : files.length > 0 && (
        <>
          <SectionTitle count={files.length}>Core files</SectionTitle>
          {view === 'grid' ? <div className={gridCls}>{tilesFor(files)}</div> : <div className="flex flex-col gap-0.5">{rowsFor(files)}</div>}
        </>
      )}
    </>
  )

  /* Task 35 — the Docker: one container with every file, photo, video & sound in the OS */
  const renderDocker = () => {
    const all = fs.all().filter((n) => n.kind === 'file' && !n.trashed && n.parent !== 'bin')
    const inSearch = (list: FSNode[]) => (qf ? list.filter((n) => n.name.toLowerCase().includes(qf)) : list)
    const imgs = inSearch(all.filter((n) => fs.isImage(n) && !fs.isVideo(n)))
    const vids = inSearch(all.filter((n) => fs.isVideo(n)))
    const auds = inSearch(all.filter((n) => fs.isAudio(n) && !fs.isVideo(n)))
    const other = inSearch(all.filter((n) => !fs.isImage(n) && !fs.isVideo(n) && !fs.isAudio(n)))
    const totalBytes = all.reduce((a, n) => a + (n.size || 0), 0)
    return (
      <>
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/10 to-blue-500/5 px-4 py-3">
          <span className="text-2xl">🐳</span>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-100">REDSEC Docker — every file in one container</div>
            <div className="text-[10.5px] leading-relaxed text-slate-400">
              Live view of all {all.length} files · {fmtSize(totalBytes)} — photos, videos, sounds, documents, everything. Nothing is duplicated: opening or deleting an item here acts on the original.
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { l: 'Photos', n: imgs.length, e: '🖼️' },
              { l: 'Videos', n: vids.length, e: '🎬' },
              { l: 'Audio', n: auds.length, e: '🎵' },
              { l: 'Docs & other', n: other.length, e: '📄' },
            ].map((c) => (
              <span key={c.l} className="rounded-full border border-white/10 bg-black/25 px-2 py-0.5 text-[10px] text-slate-300">
                {c.e} {c.l}: {c.n}
              </span>
            ))}
          </div>
        </div>
        {all.length === 0 ? (
          <EmptyState icon="🐳" title="The Docker is empty" sub="Everything you save anywhere in the OS appears here automatically — upload something or take a photo." />
        ) : (
          <>
            {imgs.length > 0 && (
              <>
                <SectionTitle count={imgs.length}>Photos in the Docker</SectionTitle>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-2.5">
                  {imgs.map((n) => (
                    <Tile key={n.id} node={n} onOpen={() => openImagesGallery(imgs, n)} onCtx={(e) => itemCtx(e, n)} />
                  ))}
                </div>
              </>
            )}
            {auds.length > 0 && (
              <>
                <SectionTitle count={auds.length}>Audio in the Docker</SectionTitle>
                {view === 'grid' ? <div className={gridCls}>{tilesFor(auds)}</div> : <div className="flex flex-col gap-0.5">{rowsFor(auds)}</div>}
              </>
            )}
            {vids.length > 0 && (
              <>
                <SectionTitle count={vids.length}>Videos in the Docker</SectionTitle>
                {view === 'grid' ? <div className={gridCls}>{tilesFor(vids)}</div> : <div className="flex flex-col gap-0.5">{rowsFor(vids)}</div>}
              </>
            )}
            {other.length > 0 && (
              <>
                <SectionTitle count={other.length}>Documents & other files</SectionTitle>
                {view === 'grid' ? <div className={gridCls}>{tilesFor(other)}</div> : <div className="flex flex-col gap-0.5">{rowsFor(other)}</div>}
              </>
            )}
          </>
        )}
      </>
    )
  }

  const renderDesktop = () => (
    <>
      <SectionTitle count={desktopItems.length}>Apps & shortcuts on Desktop</SectionTitle>
      <div className={gridCls}>
        {desktopItems.map((d) => (
          <div
            key={d.id}
            onContextMenu={(e) => {
              e.preventDefault()
              openCtx(e.clientX, e.clientY, [
                { label: 'Open', icon: '🚀', onClick: () => d.appId && openApp(d.appId) },
                { label: 'Remove from Desktop', icon: '🗑️', danger: true, onClick: () => useOS.getState().removeDesktopItem(d.id) },
              ])
            }}
          >
            <button
              type="button"
              onClick={() => d.appId && openApp(d.appId)}
              title={d.label}
              className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-white/8 bg-white/[0.03] p-2.5 transition-all hover:border-sky-400/40 hover:bg-white/[0.06]"
            >
              <span className="text-3xl">{APP_EMOJI[(d.appId || '').split(':')[0]] || '🧩'}</span>
              <span className="line-clamp-1 w-full text-center text-[11.5px] text-slate-200">{d.label}</span>
            </button>
          </div>
        ))}
      </div>
      <SectionTitle count={folders.length}>Folders on Desktop</SectionTitle>
      {folders.length === 0 ? (
        <div className="py-3 text-center text-xs text-slate-500">No desktop folders — right-click the real desktop to create one.</div>
      ) : (
        <div className={gridCls}>{tilesFor(folders)}</div>
      )}
      {files.length > 0 && (
        <>
          <SectionTitle count={files.length}>Files on Desktop</SectionTitle>
          {view === 'grid' ? <div className={gridCls}>{tilesFor(files)}</div> : <div className="flex flex-col gap-0.5">{rowsFor(files)}</div>}
        </>
      )}
    </>
  )

  const renderBinNote = () => (
    <EmptyState icon="🗑️" title="Deleted items live here" sub="Open the Bin app to restore or permanently remove items. Deleted files from everywhere arrive in the Bin." />
  )

  /* ---------------- This PC render ---------------- */
  const hostFiltered = qf ? hostItems.filter((it) => it.name.toLowerCase().includes(qf)) : hostItems
  const hostDirs = hostFiltered.filter((it) => it.kind === 'directory')
  const hostFiles = hostFiltered.filter((it) => it.kind === 'file')

  const hostTile = (it: HostItem) => (
    <button
      key={`${it.kind}:${it.name}`}
      type="button"
      onClick={() => (it.kind === 'directory' ? openHostDir(it) : void openHostFile(it))}
      onContextMenu={(e) => hostItemCtx(e, it)}
      title={`${it.name}${it.size !== undefined ? ` — ${fmtSize(it.size)}` : ''}`}
      className="group flex flex-col items-center gap-1.5 rounded-xl border border-white/8 bg-white/[0.03] p-2.5 transition-all hover:border-sky-400/40 hover:bg-white/[0.06]"
    >
      <span className="text-3xl">{hostIcon(it)}</span>
      <span className="line-clamp-2 w-full break-all text-center text-[11px] leading-tight text-slate-200">{it.name}</span>
      <span className="text-[9.5px] text-slate-500">{it.kind === 'directory' ? 'Folder' : it.size !== undefined ? fmtSize(it.size) : 'File'}</span>
    </button>
  )

  const renderThisPc = () => {
    if (hostPerm === 'unsupported') {
      return (
        <EmptyState
          icon="💻"
          title="This browser can't open computer storage"
          sub="Browsing your Windows / Linux / Mac drives needs the File System Access API — open the OS in Chrome or Edge."
        />
      )
    }
    if (hostPerm === 'granted') {
      return (
        <>
          {hostNote && (
            <div className="mb-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3.5 py-2 text-xs text-amber-100/80">{hostNote}</div>
          )}
          {hostLoading ? (
            <div className="flex h-32 items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Reading computer storage…
            </div>
          ) : hostDirs.length === 0 && hostFiles.length === 0 ? (
            <EmptyState icon="📂" title={qf ? 'No results' : 'This folder is empty'} sub={qf ? `Nothing matches “${q}” here.` : 'Nothing to show in this location.'} />
          ) : (
            <>
              {hostDirs.length > 0 && (
                <>
                  <SectionTitle count={hostDirs.length}>Folders</SectionTitle>
                  <div className={gridCls}>{hostDirs.map(hostTile)}</div>
                </>
              )}
              {hostFiles.length > 0 && (
                <>
                  <SectionTitle count={hostFiles.length}>Files</SectionTitle>
                  <div className={gridCls}>{hostFiles.map(hostTile)}</div>
                </>
              )}
            </>
          )}
          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-2.5">
            <div className="min-w-0 text-[11px] leading-relaxed text-slate-500">
              Connected to <b className="truncate text-slate-300">{hostHandle?.name || 'computer storage'}</b> — read-only. Files stay on your computer until you import them.
            </div>
            <button
              type="button"
              onClick={() => void forgetHostAccess()}
              className="h-9 flex-none rounded-lg border border-white/10 bg-white/[0.05] px-3 text-[11px] text-slate-300 transition-colors hover:bg-white/10"
            >
              Disconnect
            </button>
          </div>
        </>
      )
    }
    return (
      <div className="mx-auto mt-8 max-w-md rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
        <div className="text-4xl">💾</div>
        <h3 className="mt-3 text-sm font-semibold text-slate-100">Browse your computer's storage</h3>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          Open the internal storage of this Windows 10/11, Linux or Mac machine — folders, photos, videos and documents, right inside the OS.
        </p>
        <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
          Permission is required: the browser will ask before any file is shown. Access is read-only — the OS never changes anything on your computer.
        </p>
        {hostPerm === 'prompt' || hostPerm === 'denied' ? (
          <button
            type="button"
            onClick={() => void regrantHostAccess()}
            className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 text-sm font-semibold text-white transition-colors hover:bg-sky-500"
          >
            🔗 Re-connect {hostHandle?.name ? `“${hostHandle.name}”` : 'storage'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void grantHostAccess()}
            className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 text-sm font-semibold text-white transition-colors hover:bg-sky-500"
          >
            💻 Grant access
          </button>
        )}
        {hostPerm === 'denied' && <p className="mt-2 text-[11px] text-rose-300/80">Permission was denied — click above and allow access to continue.</p>}
      </div>
    )
  }

  /* ---------------- main render ---------------- */

  return (
    <AppShell className="relative">
      <Toolbar>
        <TBtn
          title="Up"
          onClick={() => {
            if (curId === 'thispc') {
              hostUp()
            } else if (parent) {
              setCurId(parent.id)
              setQ('')
            }
          }}
          disabled={curId === 'thispc' ? hostPath.length <= 1 : !parent}
        >
          <ChevronUp className="h-4 w-4" />
        </TBtn>
        <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
          {curId === 'thispc' ? (
            hostPath.length === 0 ? (
              <span className="truncate text-xs text-slate-400">This PC</span>
            ) : (
              hostPath.map((h, i) => (
                <span key={`${h.name}:${i}`} className="flex min-w-0 items-center">
                  {i > 0 && <ChevronRight className="mx-0.5 h-3 w-3 flex-none text-slate-600" />}
                  <button
                    type="button"
                    onClick={() => {
                      const trail = hostPath.slice(0, i + 1)
                      void readHostDir(trail[trail.length - 1], trail)
                    }}
                    className={`truncate rounded px-1.5 py-0.5 text-xs transition-colors hover:bg-white/8 hover:text-white ${
                      i === hostPath.length - 1 ? 'font-semibold text-sky-300' : 'text-slate-300'
                    }`}
                  >
                    {i === 0 ? `💾 ${h.name}` : h.name}
                  </button>
                </span>
              ))
            )
          ) : path.length === 0 && <span className="truncate text-xs text-slate-400">{curId}</span>}
          {path.map((p, i) => (
            <span key={p.id} className="flex min-w-0 items-center">
              {i > 0 && <ChevronRight className="mx-0.5 h-3 w-3 flex-none text-slate-600" />}
              <button
                type="button"
                onClick={() => {
                  setCurId(p.id)
                  setQ('')
                }}
                className={`truncate rounded px-1.5 py-0.5 text-xs transition-colors hover:bg-white/8 hover:text-white ${
                  i === path.length - 1 ? 'font-semibold text-sky-300' : 'text-slate-300'
                }`}
              >
                {p.name}
              </button>
            </span>
          ))}
        </nav>
        <div className="relative flex-none">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQ('')}
            placeholder="Search…"
            aria-label="Search current folder"
            className="h-8 w-28 rounded-md border border-white/10 bg-black/30 pl-7 pr-2 text-xs text-white placeholder:text-slate-600 focus:w-40 focus:border-sky-400/50 focus:outline-none sm:w-36 sm:focus:w-52"
          />
        </div>
        <TBtn title="Grid view" active={view === 'grid'} onClick={() => setView('grid')}>
          <LayoutGrid className="h-4 w-4" />
        </TBtn>
        <TBtn title="List view" active={view === 'list'} onClick={() => setView('list')}>
          <ListIcon className="h-4 w-4" />
        </TBtn>
        <TBtn title="New folder" onClick={() => void createFolder()} disabled={curId === 'thispc'}>
          <FolderPlus className="h-4 w-4" />
        </TBtn>
        <TBtn
          title="Download all files as ZIP"
          onClick={() => void zipTree()}
          disabled={zipping || curId === 'thispc'}
        >
          {zipping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
          <span className="hidden sm:inline">{zipping ? 'Packing…' : 'ZIP all'}</span>
        </TBtn>
        <TBtn
          title="Upload files"
          onClick={() => fileInputRef.current?.click()}
          className="bg-sky-600/80 text-white hover:bg-sky-500"
          disabled={curId === 'thispc'}
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          <span className="hidden sm:inline">{uploading ? `Uploading ${uploading.done}/${uploading.total}` : 'Upload'}</span>
        </TBtn>
      </Toolbar>

      <div className="flex min-h-0 flex-1">
        {/* sidebar */}
        <aside className="os-scroll hidden w-40 flex-none flex-col gap-0.5 overflow-y-auto border-r border-white/10 bg-[#131826] p-2 sm:flex sm:w-44">
          <div className="px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Home</div>
          {ROOTS.filter((r) => !r.system).map((r) => {
            const count = r.id === 'bin' ? fs.children('bin', true).length : r.id === 'docker' ? (loaded ? fs.all().filter((n) => n.kind === 'file' && !n.trashed && n.parent !== 'bin').length : 0) : loaded ? fs.children(r.id).length : 0
            const active = curId === r.id || (path.length > 1 && path[0].id === r.id)
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setCurId(r.id)
                  setQ('')
                }}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                  active ? 'bg-sky-500/15 font-semibold text-sky-200' : 'text-slate-300 hover:bg-white/6 hover:text-white'
                }`}
              >
                <span className="text-sm">{ROOT_ICON[r.id] || '📁'}</span>
                <span className="flex-1 truncate">{r.name}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? 'bg-sky-500/25 text-sky-100' : 'bg-white/8 text-slate-400'}`}>
                  {count}
                </span>
              </button>
            )
          })}
          <div className="mt-2 px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Devices</div>
          <button
            type="button"
            onClick={() => {
              setCurId('thispc')
              setQ('')
            }}
            className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
              curId === 'thispc' ? 'bg-sky-500/15 font-semibold text-sky-200' : 'text-slate-300 hover:bg-white/6 hover:text-white'
            }`}
            title="Browse this computer's internal storage — permission required"
          >
            <span className="text-sm">💻</span>
            <span className="flex-1 truncate">This PC</span>
            {hostPerm === 'granted' ? <span className="rounded-full bg-sky-500/25 px-1.5 py-0.5 text-[10px] text-sky-100">✓</span> : null}
          </button>
          <div className="mt-2 px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">System · REDSEC</div>
          {ROOTS.filter((r) => r.system).map((r) => {
            const count = loaded ? fs.children(r.id).length : 0
            const active = curId === r.id || (path.length > 1 && path[0].id === r.id)
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setCurId(r.id)
                  setQ('')
                }}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                  active ? 'bg-rose-500/15 font-semibold text-rose-200' : 'text-slate-400 hover:bg-white/6 hover:text-white'
                }`}
                title={`${r.name} — REDSEC system directory`}
              >
                <span className="text-sm">{ROOT_ICON[r.id] || '📁'}</span>
                <span className="flex-1 truncate font-mono">{r.name}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? 'bg-rose-500/25 text-rose-100' : 'bg-white/8 text-slate-500'}`}>
                  {count}
                </span>
              </button>
            )
          })}
          <div className="mt-auto px-2 pt-2 text-[10px] leading-relaxed text-slate-600">
            Tip: right-click for actions. Toolbar 🗜️ packs every file into a ZIP.
          </div>
        </aside>

        {/* main area */}
        <main className="os-scroll min-h-0 flex-1 overflow-y-auto p-3" onContextMenu={(e) => (curId === 'thispc' ? e.preventDefault() : emptyCtx(e))}>
          {!loaded ? (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading files…
            </div>
          ) : curId === 'bin' ? (
            renderBinNote()
          ) : curId === 'photos' ? (
            renderPhotos()
          ) : curId === 'videos' ? (
            renderVideos()
          ) : curId === 'downloads' ? (
            renderDownloads()
          ) : curId === 'archive' ? (
            <ArchiveSection />
          ) : curId === 'docker' ? (
            renderDocker()
          ) : curId === 'os' ? (
            renderOs()
          ) : curId === 'desktop' ? (
            renderDesktop()
          ) : curId === 'thispc' ? (
            renderThisPc()
          ) : (
            renderGeneric()
          )}
        </main>
      </div>

      {/* mobile root switcher (sidebar hidden on tiny windows) */}
      <div className="os-scroll-nobar flex flex-none gap-1.5 overflow-x-auto border-t border-white/10 bg-[#131826] px-2 py-1.5 sm:hidden">
        {ROOTS.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => {
              setCurId(r.id)
              setQ('')
            }}
            className={`flex h-8 flex-none items-center gap-1.5 rounded-full px-3 text-xs ${
              curId === r.id ? (r.system ? 'bg-rose-600 text-white' : 'bg-sky-600 text-white') : r.system ? 'bg-white/5 font-mono text-slate-400' : 'bg-white/5 text-slate-300'
            }`}
          >
            <span>{ROOT_ICON[r.id]}</span> {r.name}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setCurId('thispc')
            setQ('')
          }}
          className={`flex h-8 flex-none items-center gap-1.5 rounded-full px-3 text-xs ${
            curId === 'thispc' ? 'bg-sky-600 text-white' : 'bg-white/5 text-slate-300'
          }`}
        >
          <span>💻</span> This PC
        </button>
      </div>

      {/* overlays */}
      {overlay?.kind === 'gallery' && (
        <PhotoGallery
          nodes={overlay.nodes}
          index={overlay.index}
          onIndex={(i) => setOverlay({ kind: 'gallery', nodes: overlay.nodes, index: i })}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.kind === 'file' && <FilePreview node={overlay.node} onClose={() => setOverlay(null)} />}
      {overlay?.kind === 'text' && <TextCodeView node={overlay.node} danger={overlay.danger} onClose={() => setOverlay(null)} />}
      {overlay?.kind === 'ziparch' && (
        <ZipArchiveView
          node={overlay.node}
          onClose={() => setOverlay(null)}
          onOpenFolder={(id) => {
            setOverlay(null)
            setCurId(id)
            setQ('')
            refresh()
          }}
        />
      )}
      {overlay?.kind === 'ospass' && (
        <OsPassModal
          lockedFor={lockedFor}
          attempts={osLock.attempts}
          error={pwError}
          onSubmit={(pw) => tryOsPassword(overlay.node, pw)}
          onCancel={() => setOverlay(null)}
        />
      )}
      {/* host file preview overlay (This PC) */}
      {hostPreview && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={closeHostPreview}
          role="dialog"
          aria-label={`Preview ${hostPreview.name}`}
        >
          <div
            className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#131826] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-none items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-100">{hostPreview.name}</div>
                <div className="text-[10px] text-slate-500">
                  {fmtSize(hostPreview.size)} · {hostPreview.mime || 'file'}
                </div>
              </div>
              <button
                type="button"
                onClick={closeHostPreview}
                aria-label="Close preview"
                className="flex h-9 w-9 flex-none items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="os-scroll min-h-0 flex-1 overflow-auto p-3">
              {hostPreview.url && hostPreview.isImage ? (
                <img src={hostPreview.url} alt={hostPreview.name} className="mx-auto max-h-[52vh] rounded-lg object-contain" />
              ) : hostPreview.url ? (
                <video src={hostPreview.url} controls autoPlay className="mx-auto max-h-[52vh] w-full rounded-lg bg-black" />
              ) : hostPreview.text !== undefined ? (
                <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-5 text-slate-200">{hostPreview.text}</pre>
              ) : (
                <EmptyState icon="📦" title="No preview available" sub="Use “Import to OS” from the right-click menu to copy this file into the OS." />
              )}
            </div>
            <div className="flex flex-none items-center justify-end gap-2 border-t border-white/10 px-3 py-2">
              <button
                type="button"
                onClick={() => {
                  if (hostPreview.item) void importHostFile(hostPreview.item, false)
                  closeHostPreview()
                }}
                className="h-9 rounded-lg border border-white/10 bg-white/[0.05] px-3.5 text-[11px] text-slate-200 transition-colors hover:bg-white/10"
              >
                Import to OS
              </button>
              {hostPreview.isImage && hostPreview.item && (
                <button
                  type="button"
                  onClick={() => {
                    void importHostFile(hostPreview.item as HostItem, true)
                    closeHostPreview()
                  }}
                  className="h-9 rounded-lg bg-sky-600 px-3.5 text-[11px] font-semibold text-white transition-colors hover:bg-sky-500"
                >
                  Set as wallpaper
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* show a lock hint on OS root while locked (even without modal open) */}
      {lockedFor > 0 && curId === 'os' && overlay?.kind !== 'ospass' && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-full border border-rose-400/30 bg-rose-500/15 px-4 py-1.5 text-xs font-medium text-rose-200 backdrop-blur">
          🔒 OS locked — try again in {lockedFor}s
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => void handleUpload(e.target.files)}
        aria-hidden="true"
        tabIndex={-1}
      />
    </AppShell>
  )
}
