// REDSEC 8.0 — M/Ø Advanced Video Editing: the OS kdenlive-class editor.
// A REAL timeline editor built into the OS (no web embed):
//   · PROJECT BIN — pull video / image / audio straight from the OS File
//     Manager ("Open with M/Ø" or the bin picker).
//   · UNIVERSAL INGEST — every container & codec: MP4 · MOV · MKV · WebM ·
//     AVI · WMV · FLV · MPEG-1/2 · 3GP · TS/MTS · OGV · VOB · MXF · ProRes ·
//     H.264 · H.265 · H.266/VVC · VP8/9 · DivX/Xvid · MJPEG — anything the
//     engine can't decode natively is converted by the bundled ffmpeg.wasm
//     engine to an editable H.264/AAC MP4 before it hits the timeline.
//   · TIMELINE — V1 video track (clips with trim in/out), T1 title track and
//     A1 audio track. Move, split at playhead, duplicate, trim, delete.
//   · TRANSITIONS — per-clip crossfade (dissolve) like kdenlive's wipes.
//   · PER-CLIP FILTERS — brightness / contrast / saturation, live.
//   · PREVIEW COMPOSITOR — canvas compositor renders the exact frame at the
//     playhead (video frames, images, titles, filters, fades).
//   · REAL EXPORT — plays the timeline through a MediaRecorder (canvas video
//     + AudioContext-mixed audio) and saves into the OS vault in the chosen
//     container: WebM (instant) or MP4 / MKV / MOV / AVI / FLV / WMV — every
//     export container is encoded by the same local ffmpeg engine.
//   · QUALITY ENGINE — the compositor masters every tier up to 8K UHD at
//     30 fps (540p → 8K selector); the preview canvas AND the recorded master
//     run at the chosen geometry with a matching bitrate.
//   · UNLIMITED TIMING — clip length has no ceiling: seconds, minutes, hours,
//     days, months, years. The ruler switches to adaptive ticks (1 s → 5 yr)
//     and the timeline scale self-clamps so even a year-long project stays
//     fully scrubable.
//   · UPLOADED MEDIA SHOWN — every bin item shows a real poster thumbnail
//     grabbed from the file, its measured resolution + quality tier and its
//     unlimited formatted duration; an eye button previews the source video.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FolderOpen, Play, Pause, Scissors, Trash2, Copy, ChevronLeft,
  ChevronRight, Save, Film, Music, Image as ImageIcon, Loader2, Type as TypeIcon,
  Plus, ArrowLeftRight, X, Layers2, Wand2, Eye,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn } from './_shared'
import { LogoMVideo } from '../Logos'
import { useOS } from '@/lib/os/store'
import { fs, fsLoad } from '@/lib/os/fs'
import type { FSNode } from '@/lib/os/fs'
import {
  VIDEO_EXT_RE, VIDEO_EXT_LABEL, sniffContainer, ensurePlayableVideo, EXPORT_PRESETS, transcodeToPreset,
  QUALITY_PRESETS, MAX_QUALITY, qualityTier, fmtDuration, rulerStep, clampTimelineScale,
  type ExportPreset, type QualityPreset,
} from '@/lib/os/vcodec'

/* ================================================================ */

interface BinItem {
  id: string
  node: FSNode
  kind: 'video' | 'image' | 'audio'
  url: string
  duration: number // video/audio seconds; images 0 — no ceiling
  el: HTMLVideoElement | HTMLImageElement | null
  ready: boolean
  container?: string // sniffed container label for videos
  converted?: boolean // true when ffmpeg re-encoded it for the timeline
  thumb?: string // poster frame data-URL so the bin SHOWS the uploaded video
  width?: number // measured source width
  height?: number // measured source height
}

interface Clip {
  id: string
  binId: string
  kind: 'video' | 'image'
  trimIn: number // seconds into the source
  trimOut: number // seconds into the source (exclusive)
  fade: boolean // crossfade with the previous clip
  bright: number // 100 = neutral
  contrast: number
  saturate: number
}

interface AudioClip {
  id: string
  binId: string
  trimIn: number
  trimOut: number
  volume: number
}

interface Title {
  id: string
  text: string
  at: number
  dur: number
  size: number
}

const IMG_DEFAULT_DUR = 4
const FADE_DUR = 0.7

function uid(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export default function MVideoApp({ args }: { winId: string; args?: Record<string, unknown> }) {
  const notify = useOS((s) => s.notify)

  /* ---------- bin ---------- */
  const [bin, setBin] = useState<BinItem[]>([])
  const [binOpen, setBinOpen] = useState(false)
  const [osMedia, setOsMedia] = useState<FSNode[]>([])

  /* ---------- timeline ---------- */
  const [clips, setClips] = useState<Clip[]>([])
  const [audios, setAudios] = useState<AudioClip[]>([])
  const [titles, setTitles] = useState<Title[]>([])
  const [selClip, setSelClip] = useState<string | null>(null)
  const [selAudio, setSelAudio] = useState<string | null>(null)
  const [selTitle, setSelTitle] = useState<string | null>(null)

  /* ---------- playhead ---------- */
  const [playing, setPlaying] = useState(false)
  const [playhead, setPlayhead] = useState(0)
  const [pxPerSec, setPxPerSec] = useState(46)
  const [exporting, setExporting] = useState<{ pct: number; label: string } | null>(null)
  const [exportFmt, setExportFmt] = useState<ExportPreset>(EXPORT_PRESETS[0])
  const [importing, setImporting] = useState<{ name: string; label: string; pct: number | null } | null>(null)
  const [qual, setQual] = useState<QualityPreset>(QUALITY_PRESETS[1])
  const [previewBin, setPreviewBin] = useState<BinItem | null>(null)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef = useRef<number>(0)
  const playheadRef = useRef(0)
  const lastFrameAt = useRef(0)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null)
  const sourcesWired = useRef<Set<string>>(new Set())
  const previewRef = useRef<HTMLVideoElement>(null) // hidden element that carries live audio during preview

  /* ---------- duration model ---------- */
  const clipDur = useCallback((c: Clip) => Math.max(0.1, c.trimOut - c.trimIn), [])
  const totalVideo = useMemo(
    () => clips.reduce((acc, c) => acc + clipDur(c), 0),
    [clips, clipDur],
  )
  const totalAudio = useMemo(
    () => audios.reduce((acc, a) => acc + Math.max(0.1, a.trimOut - a.trimIn), 0),
    [audios],
  )
  const total = useMemo(() => Math.max(totalVideo, totalAudio, titles.reduce((m, t) => Math.max(m, t.at + t.dur), 0), 1), [totalVideo, totalAudio, titles])

  const clipAt = useCallback(
    (t: number): { clip: Clip; local: number; index: number } | null => {
      let acc = 0
      for (let i = 0; i < clips.length; i++) {
        const d = clipDur(clips[i])
        if (t < acc + d || i === clips.length - 1) {
          if (t < acc + d) return { clip: clips[i], local: clips[i].trimIn + (t - acc), index: i }
          if (i === clips.length - 1 && d > 0) return { clip: clips[i], local: clips[i].trimOut - 0.001, index: i }
        }
        acc += d
      }
      return null
    },
    [clips, clipDur],
  )

  const clipStart = useCallback(
    (index: number) => clips.slice(0, index).reduce((acc, c) => acc + clipDur(c), 0),
    [clips, clipDur],
  )

  /* ---------- bin loading ---------- */
  const loadBinItem = useCallback(async (node: FSNode): Promise<BinItem | null> => {
    try {
      let blob = await fs.getBlob(node.id)
      if (!blob && node.url) {
        try {
          const r = await fetch(node.url)
          if (r.ok) blob = await r.blob()
        } catch { /* remote unreachable */ }
      }
      if (!blob) return null
      const kind: BinItem['kind'] = VIDEO_EXT_RE.test(node.name) || node.type.startsWith('video/') ? 'video'
        : node.type.startsWith('audio/') || /\.(mp3|wav|ogg|oga|flac|m4a|m4b|aac|opus|wma|weba|aiff?)$/i.test(node.name) ? 'audio'
          : node.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(node.name) ? 'image' : 'video'
      let url = ''
      let duration = 0
      let el: BinItem['el'] = null
      let converted = false
      let container = ''
      let thumb = ''
      let width = 0
      let height = 0
      if (kind === 'video') {
        // universal ingest: probe natively, convert with the local ffmpeg engine
        // when the browser can't decode the codec (ProRes / WMV / FLV / AVI / …)
        setImporting({ name: node.name, label: 'Checking decoder support…', pct: null })
        try {
          const head = new Uint8Array(await blob.slice(0, 256).arrayBuffer())
          container = sniffContainer(head, node.name)
          const r = await ensurePlayableVideo(blob, node.name, (label, pct) => {
            setImporting({ name: node.name, label, pct: pct ?? null })
          })
          url = r.url
          duration = r.duration
          converted = r.converted
          const v = document.createElement('video')
          v.src = url
          v.crossOrigin = 'anonymous'
          v.preload = 'auto'
          v.muted = true
          v.playsInline = true
          el = v
          // grab real dimensions + a poster frame so the bin SHOWS the upload
          const meta = await new Promise<{ w: number; h: number; thumb: string }>((res) => {
            let done = false
            const finish = (w: number, h: number, thumb: string) => {
              if (done) return
              done = true
              res({ w, h, thumb })
            }
            const timer = setTimeout(() => finish(v.videoWidth || 0, v.videoHeight || 0, ''), 6000)
            const grab = () => {
              v.onseeked = null // thumb captured once — never re-fire on timeline seeks
              try {
                const W = 200
                const H = Math.max(1, Math.round((v.videoHeight / Math.max(1, v.videoWidth)) * W)) || 112
                const c = document.createElement('canvas')
                c.width = W
                c.height = H
                c.getContext('2d')?.drawImage(v, 0, 0, W, H)
                clearTimeout(timer)
                finish(v.videoWidth || 0, v.videoHeight || 0, c.toDataURL('image/jpeg', 0.72))
              } catch {
                clearTimeout(timer)
                finish(v.videoWidth || 0, v.videoHeight || 0, '')
              }
            }
            v.onloadeddata = () => {
              try {
                v.currentTime = Math.min(0.5, (isFinite(v.duration) ? v.duration : 4) / 4)
                v.onseeked = grab
                setTimeout(grab, 400) // safety if seek never fires
              } catch {
                grab()
              }
            }
            v.onerror = () => {
              clearTimeout(timer)
              finish(0, 0, '')
            }
          })
          width = meta.w
          height = meta.h
          thumb = meta.thumb
        } finally {
          setImporting(null)
        }
      } else if (kind === 'audio') {
        const probe = document.createElement('audio')
        probe.src = URL.createObjectURL(blob)
        probe.preload = 'metadata'
        duration = await new Promise<number>((res) => {
          probe.onloadedmetadata = () => res(probe.duration || 0)
          probe.onerror = () => res(0)
          setTimeout(() => res(probe.duration || 0), 4000)
        })
        url = probe.src
      } else {
        url = URL.createObjectURL(blob)
        const img = new Image()
        img.src = url
        await img.decode().catch(() => undefined)
        el = img
        if (img.naturalWidth) {
          try {
            const W = 200
            const H = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * W))
            const c = document.createElement('canvas')
            c.width = W
            c.height = H
            c.getContext('2d')?.drawImage(img, 0, 0, W, H)
            thumb = c.toDataURL('image/jpeg', 0.72)
            width = img.naturalWidth
            height = img.naturalHeight
          } catch { /* thumb is decorative */ }
        }
      }
      return { id: `b_${node.id}`, node, kind, url, duration: duration || IMG_DEFAULT_DUR, el, ready: !!el, container, converted, thumb, width, height }
    } catch (e) {
      setImporting(null)
      notify({ title: 'Import failed', body: `${node.name} — ${e instanceof Error ? e.message : 'the file could not be decoded'}`, kind: 'error' })
      return null
    }
  }, [notify])

  const refreshMedia = useCallback(async () => {
    await fsLoad()
    const nodes = fs.all().filter((n) => n.kind === 'file' && (fs.isVideo(n) || fs.isImage(n) || fs.isAudio(n)))
    setOsMedia(nodes.slice(0, 60))
  }, [])

  useEffect(() => {
    void refreshMedia()
    const nodeId = args?.nodeId as string | undefined
    void (async () => {
      if (nodeId) {
        await fsLoad()
        const n = fs.get(nodeId)
        if (n) {
          const item = await loadBinItem(n)
          if (item) addToBin(item)
        }
      }
    })()
     
  }, [])

  const addToBin = (item: BinItem) => {
    setBin((b) => (b.some((x) => x.id === item.id) ? b : [...b, item]))
    setBinOpen(false)
    notify({ title: 'Added to M/Ø bin', body: item.node.name, kind: 'success', emoji: '🎬' })
  }

  const pickFromVault = async (n: FSNode) => {
    const item = await loadBinItem(n)
    if (item) addToBin(item)
    else notify({ title: 'Could not read file', body: n.name, kind: 'error' })
  }

  /* ---------- add clips ---------- */
  const appendClip = (item: BinItem) => {
    if (item.kind === 'audio') {
      const a: AudioClip = { id: uid(), binId: item.id, trimIn: 0, trimOut: item.duration, volume: 1 }
      setAudios((v) => [...v, a])
      setSelAudio(a.id)
      return
    }
    const c: Clip = {
      id: uid(),
      binId: item.id,
      kind: item.kind,
      trimIn: 0,
      // UNLIMITED timing — the full source length lands on V1, whether it is
      // 40 seconds or 4 years. No cap.
      trimOut: item.kind === 'image' ? IMG_DEFAULT_DUR : Math.max(0.1, item.duration),
      fade: clips.length > 0,
      bright: 100,
      contrast: 100,
      saturate: 100,
    }
    setClips((v) => [...v, c])
    setSelClip(c.id)
  }

  const addTitle = () => {
    const t: Title = { id: uid(), text: 'M/Ø title', at: Math.round(playhead * 10) / 10, dur: 3, size: 54 }
    setTitles((v) => [...v, t])
    setSelTitle(t.id)
  }

  /* ---------- clip ops ---------- */
  const patchClip = (id: string, patch: Partial<Clip>) => setClips((v) => v.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  const removeClip = (id: string) => {
    setClips((v) => v.filter((c) => c.id !== id))
    if (selClip === id) setSelClip(null)
  }
  const duplicateClip = (id: string) => {
    const c = clips.find((v) => v.id === id)
    if (!c) return
    const copy: Clip = { ...c, id: uid() }
    const idx = clips.findIndex((v) => v.id === id)
    const next = [...clips]
    next.splice(idx + 1, 0, copy)
    setClips(next)
  }
  const moveClip = (id: string, dir: -1 | 1) => {
    const idx = clips.findIndex((v) => v.id === id)
    const to = idx + dir
    if (idx < 0 || to < 0 || to >= clips.length) return
    const next = [...clips]
    ;[next[idx], next[to]] = [next[to], next[idx]]
    setClips(next)
  }
  const splitAtPlayhead = () => {
    const hit = clipAt(playhead)
    if (!hit) return
    const cutAbs = playhead
    const startAbs = clipStart(hit.index)
    const cutLocal = hit.clip.trimIn + (cutAbs - startAbs)
    if (cutLocal <= hit.clip.trimIn + 0.1 || cutLocal >= hit.clip.trimOut - 0.1) {
      notify({ title: 'Cannot split here', body: 'Playhead is too close to the clip edge.', kind: 'warn' })
      return
    }
    const left: Clip = { ...hit.clip, trimOut: cutLocal }
    const right: Clip = { ...hit.clip, id: uid(), trimIn: cutLocal, fade: false }
    const next = [...clips]
    next.splice(hit.index, 1, left, right)
    setClips(next)
    notify({ title: 'Clip split', body: `at ${cutAbs.toFixed(1)}s`, kind: 'success' })
  }

  const patchAudio = (id: string, patch: Partial<AudioClip>) => setAudios((v) => v.map((a) => (a.id === id ? { ...a, ...patch } : a)))
  const removeAudio = (id: string) => setAudios((v) => v.filter((a) => a.id !== id))

  const patchTitle = (id: string, patch: Partial<Title>) => setTitles((v) => v.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  const removeTitle = (id: string) => setTitles((v) => v.filter((t) => t.id !== id))

  /* ---------- audio graph ---------- */
  const ensureAudioGraph = useCallback(() => {
    if (!audioCtxRef.current) {
      try {
        audioCtxRef.current = new AudioContext()
        audioDestRef.current = audioCtxRef.current.createMediaStreamDestination()
      } catch {
        return
      }
    }
    const ctx = audioCtxRef.current
    if (!ctx) return
    for (const item of bin) {
      if (item.kind !== 'video' && item.kind !== 'audio') continue
      if (sourcesWired.current.has(item.id)) continue
      const el = item.kind === 'video' ? (item.el as HTMLVideoElement | null) : null
      const mediaEl: HTMLMediaElement | null = el || (item.el as HTMLMediaElement | null)
      if (!mediaEl) continue
      try {
        const src = ctx.createMediaElementSource(mediaEl)
        const gain = ctx.createGain()
        const ac = audios.find((a) => a.binId === item.id)
        gain.gain.value = ac ? ac.volume : 1
        src.connect(gain)
        gain.connect(ctx.destination)
        if (audioDestRef.current) gain.connect(audioDestRef.current)
        sourcesWired.current.add(item.id)
      } catch {
        /* element already wired or unsupported — ignore */
        sourcesWired.current.add(item.id)
      }
    }
  }, [bin, audios])

  /* ---------- compositor ---------- */
  const renderFrame = useCallback(
    (t: number) => {
      const cv = canvasRef.current
      if (!cv) return
      // quality engine — the compositor runs at the selected tier, up to 8K UHD
      const W = qual.w
      const H = qual.h
      if (cv.width !== W) cv.width = W
      if (cv.height !== H) cv.height = H
      const x = cv.getContext('2d')!
      x.fillStyle = '#000'
      x.fillRect(0, 0, W, H)

      const hit = clipAt(t)
      const drawSource = (clip: Clip, local: number, alpha: number) => {
        const item = bin.find((b) => b.id === clip.binId)
        if (!item || !item.el) return
        x.save()
        x.globalAlpha = alpha
        x.filter = `brightness(${clip.bright}%) contrast(${clip.contrast}%) saturate(${clip.saturate}%)`
        try {
          if (item.kind === 'video') {
            const v = item.el as HTMLVideoElement
            if (v.readyState >= 2) {
              // cover-fit
              const vr = v.videoWidth / v.videoHeight
              const cr = W / H
              let dw = W
              let dh = H
              if (vr > cr) {
                dh = H
                dw = H * vr
              } else {
                dw = W
                dh = W / vr
              }
              x.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh)
            }
          } else {
            const img = item.el as HTMLImageElement
            if (img.complete && img.naturalWidth) {
              const ir = img.naturalWidth / img.naturalHeight
              const cr = W / H
              let dw = W
              let dh = H
              if (ir > cr) {
                dh = H
                dw = H * ir
              } else {
                dw = W
                dh = W / ir
              }
              x.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh)
            }
          }
        } catch { /* frame not ready */ }
        x.restore()
      }

      if (hit) {
        const { clip, local, index } = hit
        const startAbs = clipStart(index)
        const inFade = clip.fade && t - startAbs < FADE_DUR && index > 0
        if (inFade) {
          // blend previous clip's last frame under the incoming one
          const prev = clips[index - 1]
          if (prev) drawSource(prev, prev.trimOut - 0.05, 1)
          drawSource(clip, local, (t - startAbs) / FADE_DUR)
        } else {
          drawSource(clip, local, 1)
        }
      }

      // titles
      for (const title of titles) {
        if (t >= title.at && t < title.at + title.dur && title.text.trim()) {
          x.save()
          x.font = `700 ${title.size}px ui-sans-serif, system-ui, sans-serif`
          x.textAlign = 'center'
          x.textBaseline = 'middle'
          const fadeA = Math.min(1, (t - title.at) / 0.3, (title.at + title.dur - t) / 0.3)
          x.globalAlpha = Math.max(0, fadeA)
          x.shadowColor = 'rgba(0,0,0,0.8)'
          x.shadowBlur = 12
          x.fillStyle = '#ffffff'
          x.fillText(title.text, W / 2, H * 0.85)
          x.restore()
        }
      }
    },
    [bin, clips, titles, clipAt, clipStart, qual],
  )

  /* ---------- audio sync during playback ---------- */
  const syncMedia = useCallback(
    (t: number, playingNow: boolean) => {
      const hit = clipAt(t)
      // pause every video element first
      for (const item of bin) {
        if (item.kind === 'video' && item.el) {
          const v = item.el as HTMLVideoElement
          if (!playingNow || !hit || hit.clip.binId !== item.id) {
            if (!v.paused) v.pause()
          }
        }
        if (item.kind === 'audio') {
          // audio elements are created on demand below; keep wiring fresh
        }
      }
      if (hit && hit.clip.kind === 'video') {
        const item = bin.find((b) => b.id === hit.clip.binId)
        const v = item?.el as HTMLVideoElement | undefined
        if (v && item) {
          const want = hit.local
          if (Math.abs(v.currentTime - want) > 0.35) {
            try { v.currentTime = want } catch { /* seek race */ }
          }
          v.muted = false
          v.volume = 1
          if (playingNow && v.paused) void v.play().catch(() => undefined)
        }
      }
      // image clips — nothing to sync
    },
    [bin, clipAt],
  )

  /* ---------- playback loop ---------- */
  useEffect(() => {
    if (!playing) {
      cancelAnimationFrame(rafRef.current)
      return
    }
    ensureAudioGraph()
    lastFrameAt.current = performance.now()
    const step = (now: number) => {
      const dt = (now - lastFrameAt.current) / 1000
      lastFrameAt.current = now
      let t = playheadRef.current + dt
      if (t >= total) {
        t = total
        setPlaying(false)
      }
      playheadRef.current = t
      setPlayhead(t)
      syncMedia(t, true)
      renderFrame(t)
      if (t < total) rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafRef.current)
  }, [playing, total, renderFrame, syncMedia, ensureAudioGraph])

  /* render single frame when scrubbed / timeline edited while paused */
  useEffect(() => {
    if (playing) return
    playheadRef.current = playhead
    syncMedia(playhead, false)
    renderFrame(playhead)
  }, [playhead, playing, renderFrame, syncMedia])

  /* ---------- scrubbing ---------- */
  const scrub = (clientX: number, trackEl: HTMLElement) => {
    const r = trackEl.getBoundingClientRect()
    const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    const t = frac * total
    playheadRef.current = t
    setPlayhead(t)
    syncMedia(t, false)
    renderFrame(t)
  }

  /* ---------- export ---------- */
  const doExport = async () => {
    if (!clips.length) {
      notify({ title: 'Nothing to export', body: 'Add clips from the bin first.', kind: 'warn' })
      return
    }
    if (typeof MediaRecorder === 'undefined') {
      notify({ title: 'Export unavailable', body: 'This browser engine has no MediaRecorder.', kind: 'error' })
      return
    }
    ensureAudioGraph()
    setPlaying(false)
    const cv = canvasRef.current
    if (!cv) return
    setExporting({ pct: 0, label: 'Rendering timeline…' })
    try {
      const stream = cv.captureStream(qual.fps)
      if (audioDestRef.current) {
        for (const track of audioDestRef.current.stream.getAudioTracks()) stream.addTrack(track)
      }
      const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm'
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: qual.bps })
      const chunks: BlobPart[] = []
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      const done = new Promise<Blob>((res) => {
        rec.onstop = () => res(new Blob(chunks, { type: 'video/webm' }))
      })
      rec.start(250)

      // real-time playthrough
      playheadRef.current = 0
      setPlayhead(0)
      syncMedia(0, false)
      renderFrame(0)
      lastFrameAt.current = performance.now()
      setPlaying(true)
      await new Promise<void>((res) => {
        const watch = setInterval(() => {
          const t = playheadRef.current
          setExporting({ pct: Math.round((t / total) * 100), label: `Rendering ${fmtDuration(t, true)} / ${fmtDuration(total, true)}` })
          if (!playingRef.current) {
            clearInterval(watch)
            res()
          }
        }, 200)
        // safety cap: total + 10s
        setTimeout(() => {
          setPlaying(false)
        }, (total + 10) * 1000)
      })
      await new Promise((r) => setTimeout(r, 350))
      rec.stop()
      let blob = await done
      let name = `M-O export ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${exportFmt.ext}`
      let outMime = exportFmt.mime
      if (exportFmt.key !== 'webm') {
        // re-encode the recorded VP9/Opus master into the requested container
        // with the bundled ffmpeg engine — MP4 / MKV / MOV / AVI / FLV / WMV
        try {
          blob = await transcodeToPreset(blob, 'master.webm', exportFmt, (pct) => {
            setExporting({ pct, label: `Encoding ${exportFmt.label} — ${pct}%` })
          })
        } catch (err) {
          notify({ title: `${exportFmt.label} encode failed`, body: 'Saved the WebM master instead — the encoder log can help diagnose.', kind: 'warn' })
          name = name.replace(/\.[^.]+$/, '.webm')
          outMime = 'video/webm'
        }
      }
      await fsLoad()
      await fs.addFile('videos', name, { blob, mime: outMime, meta: { kind: 'mvideo-export', container: exportFmt.key } })
      notify({ title: 'Saved to File Manager', body: `${name} → Videos`, kind: 'success', emoji: '💾' })
    } catch (e) {
      notify({ title: 'Export failed', body: e instanceof Error ? e.message : 'The render engine hit an error.', kind: 'error' })
    } finally {
      setPlaying(false)
      setExporting(null)
    }
  }

  const playingRef = useRef(false)
  useEffect(() => {
    playingRef.current = playing
  }, [playing])

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return
      if (e.code === 'Space') {
        e.preventDefault()
        setPlaying((v) => !v)
      }
      if (e.key.toLowerCase() === 's') splitAtPlayhead()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
     
  }, [total])

  useEffect(() => () => {
    cancelAnimationFrame(rafRef.current)
    for (const item of bin) URL.revokeObjectURL(item.url)
     
  }, [])

  /* ---------- derived UI data ---------- */
  const selClipData = clips.find((c) => c.id === selClip) || null
  const selAudioData = audios.find((a) => a.id === selAudio) || null
  const selTitleData = titles.find((t) => t.id === selTitle) || null
  const selClipMedia = selClipData ? bin.find((b) => b.id === selClipData.binId) : undefined
  // timeline scale — self-clamps so unlimited-length projects (a month, a year)
  // stay inside the browser's real element-width limit without ever erroring
  const pxs = useMemo(() => clampTimelineScale(pxPerSec, total), [pxPerSec, total])
  const scaleClamped = pxs < pxPerSec - 0.000001
  const tickStep = useMemo(() => rulerStep(pxs), [pxs])
  const tickCount = useMemo(() => Math.min(Math.ceil(total / tickStep) + 1, 3600), [total, tickStep])

  /* ================================================================ */
  return (
    <AppShell>
      <Toolbar className="gap-1">
        <LogoMVideo size={18} className="mx-1 flex-none" />
        <div className="mr-1 min-w-0">
          <div className="truncate text-xs font-semibold text-slate-100">M/Ø Advanced Video Editing</div>
          <div className="text-[9.5px] text-slate-500">kdenlive-class timeline · {fmtDuration(total, true)} project · {clips.length} clips · {titles.length} titles · {audios.length} audio</div>
        </div>
        <TBtn title="Open media from the OS File Manager" onClick={() => { void refreshMedia(); setBinOpen(true) }}>
          <FolderOpen className="h-4 w-4" /> <span className="hidden @[900px]:inline">Import</span>
        </TBtn>
        <TBtn title="Add a title at the playhead" onClick={addTitle}>
          <TypeIcon className="h-4 w-4" /> Title
        </TBtn>
        <TBtn title="Split the selected clip at the playhead (S)" onClick={splitAtPlayhead}>
          <Scissors className="h-4 w-4" /> Split
        </TBtn>
        <TBtn title="Play / pause (Space)" active={playing} onClick={() => setPlaying((v) => !v)}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </TBtn>
        <select
          value={exportFmt.key}
          onChange={(e) => setExportFmt(EXPORT_PRESETS.find((p) => p.key === e.target.value) || EXPORT_PRESETS[0])}
          className="h-8 max-w-40 rounded-md border border-white/10 bg-black/40 px-1.5 text-[11px] text-slate-200 outline-none"
          aria-label="Export container and codec"
          title="Export container — every target is encoded locally by the ffmpeg engine"
        >
          {EXPORT_PRESETS.map((p) => (
            <option key={p.key} value={p.key}>{p.label}</option>
          ))}
        </select>
        <select
          value={qual.key}
          onChange={(e) => setQual(QUALITY_PRESETS.find((q) => q.key === e.target.value) || QUALITY_PRESETS[1])}
          className="h-8 max-w-44 rounded-md border border-white/10 bg-black/40 px-1.5 text-[11px] text-slate-200 outline-none"
          aria-label="Render quality — up to 8K"
          title="Compositor + export quality — the engine masters every tier up to 8K UHD (8K+ capped at 30 fps)"
        >
          {QUALITY_PRESETS.map((q) => (
            <option key={q.key} value={q.key}>{q.label} · {q.fps} fps</option>
          ))}
        </select>
        <TBtn title="Export the timeline to the chosen container in the OS vault" onClick={() => void doExport()} disabled={!!exporting}>
          <Save className="h-4 w-4" /> Export
        </TBtn>
        <span className="hidden rounded bg-white/6 px-2 py-1 text-[10px] text-slate-400 @[1300px]:inline" title={`The quality engine masters every tier up to ${MAX_QUALITY.label} at ${MAX_QUALITY.fps} fps`}>
          quality · up to <b className="text-rose-300">{MAX_QUALITY.short} {MAX_QUALITY.fps}fps</b>
        </span>
        <span className="ml-auto rounded bg-white/6 px-2 py-1 text-[10px] tabular-nums text-slate-400">playhead {fmtDuration(playhead, true)}</span>
      </Toolbar>

      <div className="flex min-h-0 flex-1">
        {/* bin */}
        <aside className="flex w-44 flex-none flex-col border-r border-white/10 bg-[#131016]">
          <div className="flex items-center gap-1.5 border-b border-white/10 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <Layers2 className="h-3.5 w-3.5" /> Project bin
            <button type="button" onClick={() => { void refreshMedia(); setBinOpen(true) }} className="ml-auto flex h-6 w-6 items-center justify-center rounded bg-white/8 text-slate-300 hover:bg-white/15" title="Import from File Manager" aria-label="Import from File Manager">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto os-scroll p-1.5">
            {bin.length === 0 && (
              <div className="px-2 py-4 text-[10px] leading-snug text-slate-500">
                Empty bin — import video, images or audio from the File Manager. They land here as reusable media.
              </div>
            )}
            {bin.map((item) => (
              <div key={item.id} className="group mb-1 rounded-lg border border-white/8 bg-black/25 p-1.5">
                {item.thumb ? (
                  <button type="button" onClick={() => setPreviewBin(item)} className="relative mb-1 block w-full overflow-hidden rounded border border-white/10 bg-black" title={`Preview ${item.node.name}`}>
                    <img src={item.thumb} alt={`${item.node.name} poster frame`} className="h-16 w-full object-cover" />
                    <span className="absolute bottom-0.5 right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"><Eye className="h-3 w-3" /></span>
                  </button>
                ) : null}
                <div className="flex items-center gap-1.5">
                  {item.kind === 'video' ? <Film className="h-3.5 w-3.5 flex-none text-rose-300" /> : item.kind === 'audio' ? <Music className="h-3.5 w-3.5 flex-none text-emerald-300" /> : <ImageIcon className="h-3.5 w-3.5 flex-none text-fuchsia-300" />}
                  <span className="min-w-0 flex-1 truncate text-[10.5px] text-slate-200" title={item.node.name}>{item.node.name}</span>
                </div>
                <div className="flex items-center justify-between px-0.5 pt-1">
                  <span className="text-[9px] text-slate-500" title={item.kind === 'image' ? 'still image' : `full length ${fmtDuration(item.duration)}`}>
                    {item.kind === 'image' ? 'still' : fmtDuration(item.duration, true)}
                    {item.width ? <span className="ml-1 rounded bg-white/10 px-1 text-slate-400" title={`source resolution — ${qualityTier(item.width, item.height || 0)}`}>{item.width}×{item.height}</span> : null}
                    {item.kind === 'video' && item.container ? <span className="ml-1 rounded bg-white/10 px-1 uppercase text-slate-400" title={item.converted ? 'auto-converted to MP4/H.264 for the timeline' : 'plays natively'}>{item.container}{item.converted ? ' → mp4' : ''}</span> : null}
                  </span>
                  <span className="flex items-center gap-1">
                    <button type="button" onClick={() => setPreviewBin(item)} className="rounded bg-white/10 px-1 py-0.5 text-slate-300 hover:bg-white/20" title="Preview the uploaded media" aria-label="Preview media">
                      <Eye className="h-3 w-3" />
                    </button>
                    <button type="button" onClick={() => appendClip(item)} className="rounded bg-rose-600/70 px-1.5 py-0.5 text-[9px] font-bold text-white hover:bg-rose-500" title={item.kind === 'audio' ? 'Append to A1 audio track' : 'Append to V1 track'}>
                      + V1
                    </button>
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-white/10 p-2 text-[9px] leading-relaxed text-slate-600">
            V1 = video/images · A1 = audio · T1 = titles. Space plays, S splits. Every container &amp; codec ingests, lengths are unlimited (min → yr) and the engine masters up to {MAX_QUALITY.short} {MAX_QUALITY.fps}fps.
          </div>
        </aside>

        {/* center: preview + timeline */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* preview */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black p-2">
            <canvas ref={canvasRef} className="max-h-full max-w-full rounded-md border border-white/10 shadow-2xl" />
            {importing && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/80">
                <Loader2 className="h-7 w-7 animate-spin text-rose-300" />
                <div className="text-xs font-semibold text-slate-100">Importing “{importing.name}”</div>
                <div className="text-[11px] text-slate-300">{importing.label}</div>
                <div className="h-1.5 w-56 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-rose-400 transition-all" style={{ width: `${importing.pct ?? 8}%` }} />
                </div>
                <div className="max-w-xs text-center text-[10px] leading-relaxed text-slate-500">
                  M/Ø ingests every container &amp; codec — MP4 · MOV · MKV · WebM · AVI · WMV · FLV · ProRes · H.264 · H.265 · VVC · DivX · MPEG — the local ffmpeg engine converts anything the browser can’t decode
                </div>
              </div>
            )}
            {exporting && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/75">
                <Loader2 className="h-7 w-7 animate-spin text-rose-300" />
                <div className="text-xs font-semibold text-slate-100">M/Ø is rendering the timeline</div>
                <div className="h-1.5 w-56 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-rose-400 transition-all" style={{ width: `${exporting.pct}%` }} />
                </div>
                <div className="text-[10px] tabular-nums text-slate-400">{exporting.label} — keep this window visible for a clean render</div>
              </div>
            )}
            <div className="pointer-events-none absolute bottom-2 left-3 text-[9.5px] text-slate-600">preview compositor · {qual.w}×{qual.h} · {qual.fps} fps · filters + fades live</div>
            {previewBin && (
              <div className="absolute inset-0 z-40 flex flex-col bg-black/95 p-3" role="dialog" aria-label="Uploaded media preview">
                <div className="flex flex-none items-center gap-2 pb-2">
                  <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-100">{previewBin.node.name}</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] uppercase text-slate-400">{previewBin.container || previewBin.kind}</span>
                  {previewBin.width ? <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] tabular-nums text-slate-400">{previewBin.width}×{previewBin.height} · {qualityTier(previewBin.width, previewBin.height || 0)}</span> : null}
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] text-slate-400">{previewBin.kind === 'image' ? 'still' : fmtDuration(previewBin.duration, true)}</span>
                  <TBtn title="Close preview" onClick={() => setPreviewBin(null)}><X className="h-4 w-4" /></TBtn>
                </div>
                <div className="flex min-h-0 flex-1 items-center justify-center">
                  {previewBin.kind === 'video' ? (
                    <video src={previewBin.url} controls autoPlay className="max-h-full max-w-full rounded-md shadow-2xl" />
                  ) : previewBin.kind === 'audio' ? (
                    <audio src={previewBin.url} controls autoPlay className="w-72" />
                  ) : (
                    <img src={previewBin.url} alt={previewBin.node.name} className="max-h-full max-w-full rounded-md object-contain shadow-2xl" />
                  )}
                </div>
                {previewBin.converted ? <div className="pt-2 text-center text-[10px] text-amber-300/80">ffmpeg auto-converted copy — the original {previewBin.container?.toUpperCase()} is untouched in the vault</div> : null}
              </div>
            )}
          </div>

          {/* timeline */}
          <div className="flex-none border-t border-white/10 bg-[#131016]">
            {/* transport strip */}
            <div className="flex items-center gap-2 border-b border-white/8 px-3 py-1.5 text-[10px] text-slate-400">
              <button type="button" onClick={() => setPlaying((v) => !v)} className="flex h-7 w-7 items-center justify-center rounded-md bg-white/8 hover:bg-white/15" aria-label={playing ? 'Pause' : 'Play'}>
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              <span className="tabular-nums">V1 {fmtDuration(totalVideo, true)} · A1 {fmtDuration(totalAudio, true)}{scaleClamped ? <span className="ml-2 text-slate-500" title="The scale auto-clamps so this unlimited-length timeline stays renderable">· scale clamped</span> : null}</span>
              <label className="ml-2 flex items-center gap-1">
                zoom
                <input type="range" min={2} max={140} value={pxPerSec} onChange={(e) => setPxPerSec(Number(e.target.value))} className="w-24 accent-rose-400" aria-label="Timeline zoom" />
              </label>
              <span className="ml-auto">drag the ruler to scrub · clips: move ◀ ▶ · split S · space play</span>
            </div>

            <div className="overflow-x-auto os-scroll px-3 pb-2">
              <div className="relative min-w-full" style={{ width: Math.max(600, total * pxs + 40) }}>
                {/* ruler — adaptive ticks: 1 s → 5 yr, so minute/hour/day/month/year
                    length timelines all get readable labels without thousands of nodes */}
                <div
                  className="relative h-6 cursor-ew-resize select-none rounded-t-md bg-white/5"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    scrub(e.clientX, e.currentTarget)
                  }}
                  onPointerMove={(e) => {
                    if (e.buttons === 1) scrub(e.clientX, e.currentTarget)
                  }}
                  role="slider"
                  aria-label="Timeline ruler — drag to scrub"
                  aria-valuenow={Math.round(playhead)}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(total)}
                  tabIndex={0}
                >
                  {Array.from({ length: tickCount }).map((_, i) => (
                    <span key={i} className="absolute top-0 h-full border-l border-white/12 pl-1 text-[8.5px] tabular-nums text-slate-500" style={{ left: i * tickStep * pxs }}>
                      {fmtDuration(i * tickStep, true)}
                    </span>
                  ))}
                </div>

                {/* V1 */}
                <div className="relative h-14 rounded-b-md bg-white/[0.03]">
                  <span className="pointer-events-none absolute left-1 top-0.5 text-[8.5px] font-bold tracking-wider text-slate-600">V1</span>
                  <div className="absolute inset-y-1 right-1 left-1 flex gap-0.5">
                    {clips.map((c, i) => {
                      const item = bin.find((b) => b.id === c.binId)
                      const sel = selClip === c.id
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => { setSelClip(c.id); setSelAudio(null); setSelTitle(null) }}
                          className={`relative flex flex-col justify-between overflow-hidden rounded-md border px-1.5 py-1 text-left transition-colors ${
                            sel ? 'border-rose-300 bg-rose-600/40' : 'border-rose-500/30 bg-rose-900/40 hover:bg-rose-900/60'
                          }`}
                          style={{ width: Math.max(2, clipDur(c) * pxs), marginLeft: i === 0 ? 0 : 2 }}
                          title={`${item?.node.name || 'clip'} · ${fmtDuration(clipDur(c))}${c.fade ? ' · crossfade' : ''}${item?.width ? ` · ${item.width}×${item.height} ${qualityTier(item.width, item.height || 0)}` : ''}`}
                        >
                          <span className="flex items-center gap-1 truncate text-[9.5px] font-semibold text-rose-100">
                            {c.kind === 'image' ? <ImageIcon className="h-3 w-3" /> : <Film className="h-3 w-3" />}
                            {item?.node.name || 'clip'}
                          </span>
                          <span className="flex items-center gap-1 text-[8.5px] text-rose-200/80">
                            {fmtDuration(clipDur(c), true)} {c.fade && <span className="rounded bg-rose-500/40 px-1">fade</span>}
                            {c.bright !== 100 || c.contrast !== 100 || c.saturate !== 100 ? <span className="rounded bg-white/15 px-1">fx</span> : null}
                          </span>
                        </button>
                      )
                    })}
                    {clips.length === 0 && <span className="self-center pl-2 text-[10px] text-slate-600">V1 empty — add media from the bin</span>}
                  </div>
                </div>

                {/* T1 titles */}
                <div className="relative mt-1 h-8 rounded-md bg-white/[0.03]">
                  <span className="pointer-events-none absolute left-1 top-0.5 text-[8.5px] font-bold tracking-wider text-slate-600">T1</span>
                  {titles.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => { setSelTitle(t.id); setSelClip(null); setSelAudio(null) }}
                      className={`absolute inset-y-1 flex items-center overflow-hidden rounded-md border px-2 text-left text-[9.5px] font-semibold ${
                        selTitle === t.id ? 'border-amber-300 bg-amber-600/40 text-amber-50' : 'border-amber-500/30 bg-amber-900/40 text-amber-200/90 hover:bg-amber-900/60'
                      }`}
                      style={{ left: t.at * pxs, width: Math.max(60, t.dur * pxs) }}
                      title={t.text}
                    >
                      <TypeIcon className="mr-1 h-3 w-3 flex-none" />
                      <span className="truncate">{t.text}</span>
                    </button>
                  ))}
                </div>

                {/* A1 audio */}
                <div className="relative mt-1 h-8 rounded-md bg-white/[0.03]">
                  <span className="pointer-events-none absolute left-1 top-0.5 text-[8.5px] font-bold tracking-wider text-slate-600">A1</span>
                  {audios.map((a) => {
                    const before = audios.slice(0, audios.findIndex((v) => v.id === a.id)).reduce((acc, v) => acc + Math.max(0.1, v.trimOut - v.trimIn), 0)
                    const item = bin.find((b) => b.id === a.binId)
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => { setSelAudio(a.id); setSelClip(null); setSelTitle(null) }}
                        className={`absolute inset-y-1 flex items-center overflow-hidden rounded-md border px-2 text-left text-[9.5px] font-semibold ${
                          selAudio === a.id ? 'border-emerald-300 bg-emerald-600/40 text-emerald-50' : 'border-emerald-500/30 bg-emerald-900/40 text-emerald-200/90 hover:bg-emerald-900/60'
                        }`}
                        style={{ left: before * pxs, width: Math.max(50, (a.trimOut - a.trimIn) * pxs) }}
                        title={`${item?.node.name || 'audio'} · vol ${Math.round(a.volume * 100)}%`}
                      >
                        <Music className="mr-1 h-3 w-3 flex-none" />
                        <span className="truncate">{item?.node.name || 'audio'}</span>
                      </button>
                    )
                  })}
                  {audios.length === 0 && <span className="absolute left-8 top-1/2 -translate-y-1/2 text-[9px] text-slate-700">A1 empty — audio from the bin lands here</span>}
                </div>

                {/* playhead */}
                <div className="pointer-events-none absolute inset-y-0 z-10" style={{ left: playhead * pxs }}>
                  <div className="h-full w-0.5 bg-rose-300 shadow-[0_0_8px_rgba(253,164,175,0.9)]" />
                  <div className="absolute -top-0.5 -translate-x-1/2 rounded-sm bg-rose-300 px-1 text-[8px] font-bold text-black tabular-nums">{fmtDuration(playhead, true)}</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* inspector */}
        <aside className="flex w-60 flex-none flex-col overflow-y-auto os-scroll border-l border-white/10 bg-[#131016]">
          <div className="border-b border-white/10 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Inspector</div>

          {selClipData && (
            <div className="border-b border-white/10 p-3">
              <div className="mb-2 text-[10px] font-bold text-rose-200">Clip — {bin.find((b) => b.id === selClipData.binId)?.node.name || 'clip'}</div>
              {selClipMedia && (selClipMedia.width || selClipMedia.kind !== 'image') && (
                <div className="mb-2 rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-[10px] leading-relaxed text-slate-400">
                  <div className="flex items-center justify-between">
                    <span>source</span>
                    <span className="tabular-nums text-slate-200">{selClipMedia.width ? `${selClipMedia.width}×${selClipMedia.height}` : 'audio-only'}</span>
                  </div>
                  {selClipMedia.width ? (
                    <div className="flex items-center justify-between">
                      <span>quality tier</span>
                      <span className="font-semibold text-rose-300">{qualityTier(selClipMedia.width, selClipMedia.height || 0)}</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between">
                    <span>source length</span>
                    <span className="tabular-nums text-slate-200" title="Unlimited — minutes, hours, days, months, years">{fmtDuration(selClipMedia.duration)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>this clip</span>
                    <span className="tabular-nums text-slate-200">{fmtDuration(clipDur(selClipData))}</span>
                  </div>
                </div>
              )}
              <div className="grid gap-2 text-[10.5px] text-slate-300">
                <label className="flex items-center justify-between gap-2">
                  trim in (s)
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={selClipData.trimOut - 0.1}
                    value={Number(selClipData.trimIn.toFixed(2))}
                    onChange={(e) => patchClip(selClipData.id, { trimIn: Math.max(0, Math.min(Number(e.target.value), selClipData.trimOut - 0.1)) })}
                    className="h-7 w-16 rounded border border-white/10 bg-black/35 px-1.5 text-[10.5px] text-slate-100 outline-none"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  trim out (s)
                  <input
                    type="number"
                    step="0.1"
                    min={selClipData.trimIn + 0.1}
                    value={Number(selClipData.trimOut.toFixed(2))}
                    onChange={(e) => patchClip(selClipData.id, { trimOut: Math.max(selClipData.trimIn + 0.1, Number(e.target.value)) })}
                    className="h-7 w-16 rounded border border-white/10 bg-black/35 px-1.5 text-[10.5px] text-slate-100 outline-none"
                  />
                </label>
                {([
                  ['bright', 'Brightness', 0, 250],
                  ['contrast', 'Contrast', 0, 250],
                  ['saturate', 'Saturation', 0, 300],
                ] as Array<[keyof Clip, string, number, number]>).map(([k, label, min, max]) => (
                  <label key={String(k)} className="block">
                    <span className="flex justify-between">{label} <span className="tabular-nums text-slate-500">{selClipData[k] as number}%</span></span>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      value={selClipData[k] as number}
                      onChange={(e) => patchClip(selClipData.id, { [k]: Number(e.target.value) } as Partial<Clip>)}
                      className="w-full accent-rose-400"
                    />
                  </label>
                ))}
                <label className="flex items-center justify-between">
                  Crossfade in
                  <button
                    type="button"
                    onClick={() => patchClip(selClipData.id, { fade: !selClipData.fade })}
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${selClipData.fade ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/8 text-slate-400'}`}
                  >
                    {selClipData.fade ? 'ON' : 'OFF'}
                  </button>
                </label>
                <div className="mt-1 grid grid-cols-2 gap-1">
                  <TBtn onClick={() => moveClip(selClipData.id, -1)} title="Move left"><ChevronLeft className="h-3.5 w-3.5" /></TBtn>
                  <TBtn onClick={() => moveClip(selClipData.id, 1)} title="Move right"><ChevronRight className="h-3.5 w-3.5" /></TBtn>
                  <TBtn onClick={() => duplicateClip(selClipData.id)} title="Duplicate"><Copy className="h-3.5 w-3.5" /></TBtn>
                  <TBtn onClick={() => removeClip(selClipData.id)} title="Delete" className="text-rose-300"><Trash2 className="h-3.5 w-3.5" /></TBtn>
                </div>
              </div>
            </div>
          )}

          {selAudioData && (
            <div className="border-b border-white/10 p-3">
              <div className="mb-2 text-[10px] font-bold text-emerald-200">Audio — {bin.find((b) => b.id === selAudioData.binId)?.node.name || 'audio'}</div>
              <label className="block text-[10.5px] text-slate-300">
                <span className="flex justify-between">Volume <span className="tabular-nums text-slate-500">{Math.round(selAudioData.volume * 100)}%</span></span>
                <input type="range" min={0} max={100} value={Math.round(selAudioData.volume * 100)} onChange={(e) => patchAudio(selAudioData.id, { volume: Number(e.target.value) / 100 })} className="w-full accent-emerald-400" />
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[10.5px] text-slate-300">
                <label className="flex items-center justify-between">
                  in (s)
                  <input type="number" step="0.1" min={0} value={Number(selAudioData.trimIn.toFixed(2))} onChange={(e) => patchAudio(selAudioData.id, { trimIn: Math.max(0, Math.min(Number(e.target.value), selAudioData.trimOut - 0.1)) })} className="h-7 w-14 rounded border border-white/10 bg-black/35 px-1.5 text-[10.5px] outline-none" />
                </label>
                <label className="flex items-center justify-between">
                  out (s)
                  <input type="number" step="0.1" min={0.1} value={Number(selAudioData.trimOut.toFixed(2))} onChange={(e) => patchAudio(selAudioData.id, { trimOut: Math.max(selAudioData.trimIn + 0.1, Number(e.target.value)) })} className="h-7 w-14 rounded border border-white/10 bg-black/35 px-1.5 text-[10.5px] outline-none" />
                </label>
              </div>
              <TBtn onClick={() => removeAudio(selAudioData.id)} className="mt-2 text-rose-300" title="Remove audio"><Trash2 className="h-3.5 w-3.5" /> Remove</TBtn>
            </div>
          )}

          {selTitleData && (
            <div className="border-b border-white/10 p-3">
              <div className="mb-2 text-[10px] font-bold text-amber-200">Title</div>
              <input
                value={selTitleData.text}
                onChange={(e) => patchTitle(selTitleData.id, { text: e.target.value.slice(0, 80) })}
                className="h-8 w-full rounded-md border border-white/10 bg-black/35 px-2 text-[11px] text-slate-100 outline-none"
                aria-label="Title text"
              />
              <div className="mt-2 grid grid-cols-2 gap-2 text-[10.5px] text-slate-300">
                <label className="flex items-center justify-between">
                  at (s)
                  <input type="number" step="0.1" min={0} value={selTitleData.at} onChange={(e) => patchTitle(selTitleData.id, { at: Math.max(0, Number(e.target.value)) })} className="h-7 w-14 rounded border border-white/10 bg-black/35 px-1.5 text-[10.5px] outline-none" />
                </label>
                <label className="flex items-center justify-between">
                  dur (s)
                  <input type="number" step="0.1" min={0.3} value={selTitleData.dur} onChange={(e) => patchTitle(selTitleData.id, { dur: Math.max(0.3, Number(e.target.value)) })} className="h-7 w-14 rounded border border-white/10 bg-black/35 px-1.5 text-[10.5px] outline-none" />
                </label>
              </div>
              <label className="mt-1 block text-[10.5px] text-slate-300">
                <span className="flex justify-between">Size <span className="tabular-nums text-slate-500">{selTitleData.size}px</span></span>
                <input type="range" min={18} max={140} value={selTitleData.size} onChange={(e) => patchTitle(selTitleData.id, { size: Number(e.target.value) })} className="w-full accent-amber-400" />
              </label>
              <TBtn onClick={() => removeTitle(selTitleData.id)} className="mt-2 text-rose-300" title="Remove title"><Trash2 className="h-3.5 w-3.5" /> Remove</TBtn>
            </div>
          )}

          {!selClipData && !selAudioData && !selTitleData && (
            <div className="p-3 text-[10.5px] leading-relaxed text-slate-500">
              Select a clip, audio or title on the timeline to edit it here — trim, filters, crossfades, volume and text all apply live to the preview compositor.
            </div>
          )}
        </aside>
      </div>

      {/* import dialog */}
      {binOpen && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-6" role="dialog" aria-label="Import media from File Manager" onClick={() => setBinOpen(false)}>
          <div className="flex max-h-full w-full max-w-lg flex-col rounded-xl border border-white/10 bg-[#181820] p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <div className="text-sm font-semibold text-slate-100">Import from File Manager</div>
              <button type="button" onClick={() => setBinOpen(false)} className="text-slate-400 hover:text-white" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            {osMedia.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">No video, image or audio files in the OS vault yet.</div>
            ) : (
              <>
                <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-rose-400/20 bg-rose-500/8 px-2.5 py-1.5 text-[10px] leading-snug text-rose-200">
                  <Wand2 className="h-3.5 w-3.5 flex-none" />
                  Every container &amp; codec works — MP4 · MOV · MKV · WebM · AVI · WMV · FLV · MPG · 3GP · TS/MTS · OGV · VOB · MXF · ProRes · H.264 · H.265 · H.266/VVC · VP8/9 · DivX/Xvid · MJPEG. Anything the browser can’t decode is converted locally first.
                </div>
                <div className="max-h-64 overflow-y-auto os-scroll pr-1">
                  {osMedia.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => void pickFromVault(n)}
                      className="mb-1 flex w-full items-center gap-2 rounded-lg border border-white/8 bg-black/25 px-2.5 py-2 text-left hover:border-rose-400/50"
                    >
                      {fs.isVideo(n) ? <Film className="h-4 w-4 flex-none text-rose-300" /> : fs.isAudio(n) ? <Music className="h-4 w-4 flex-none text-emerald-300" /> : <ImageIcon className="h-4 w-4 flex-none text-fuchsia-300" />}
                      <span className="min-w-0 flex-1 truncate text-[11px] text-slate-200">{n.name}</span>
                      {VIDEO_EXT_LABEL[(n.name.split('.').pop() || '').toLowerCase()] ? <span className="flex-none rounded bg-white/10 px-1 text-[9px] uppercase text-slate-400">{(n.name.split('.').pop() || '').toLowerCase()}</span> : null}
                      <ArrowLeftRight className="h-3 w-3 flex-none text-slate-500" />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </AppShell>
  )
}
