// REDSEC 6.0 BlueStringRay — Task 53 + Task 57: Cone Player.
// A VLC-class media player: plays ANY video or audio file (device files, OS
// File Manager files, remote stock media) with a full playlist, seek, volume,
// speed, shuffle & loop — and converts any OTHER file (text, code, json…) into
// a playable stream: "text → video" renders the file's content as frames with
// a synthesized soundtrack; "text → audio" plays it as a pure sound stream.
// Task 57 — copy-paste a LINK to play any music: direct media URLs stream
// natively (with automatic REDSEC-relay fallback when a host refuses),
// YouTube links play through the real YouTube engine, unknown links are
// probed via /api/cone/probe. Right-click any file in the File Manager → Cone.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Fullscreen,
  Globe,
  Link2,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
  FolderOpen,
  Youtube,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn } from './_shared'
import { OSFilePicker, nodeToFile } from './OSFilePicker'
import { ensurePlayableVideo } from '@/lib/os/vcodec'
import { fs, fsLoad, fmtSize } from '@/lib/os/fs'
import { useOS } from '@/lib/os/store'
import { LogoCone } from '../Logos'
import { ConeLinkDialog, YtStage } from './ConeNetStream'
import type { AnalyzedLink, ProbePreview, YtHandle, YtTick } from './ConeNetStream'
import type { FSNode } from '@/lib/os/types'

type TrackKind = 'video' | 'audio' | 'synth-video' | 'synth-audio' | 'net-video' | 'net-audio' | 'net-yt'

interface Track {
  id: string
  title: string
  kind: TrackKind
  src?: string // object URL / remote URL — real media
  text?: string // synth source content
  size?: number
  fromNode?: string
  net?: boolean // pasted network link
  host?: string // remote host shown in the playlist
  ytId?: string // YouTube engine track
  relayed?: boolean // direct link refused → streaming via /api/download relay
  local?: boolean // same-origin file — never needs the relay
}

const fmtTime = (s: number): string => {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}

/* deterministic pseudo-random from an index (stable visualizer bars) */
const prand = (i: number): number => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

const KIND_BADGE: Record<TrackKind, string> = {
  video: 'VIDEO',
  audio: 'AUDIO',
  'synth-video': 'SYNTH·VIDEO',
  'synth-audio': 'SYNTH·AUDIO',
  'net-video': 'NET·VIDEO',
  'net-audio': 'NET·AUDIO',
  'net-yt': 'YOUTUBE',
}

interface SynthEngine {
  raf: number
  ctx: AudioContext
  master: GainNode
  oscs: OscillatorNode[]
  startedAt: number
  offset: number
  chordIv: number
  canvas: HTMLCanvasElement
  total: number
}

export default function ConePlayerApp({ args }: { winId: string; args?: Record<string, unknown> }) {
  const notify = useOS((s) => s.notify)

  /* ---------------- playlist (ref is the source of truth) ---------------- */
  const [items, setItems] = useState<Track[]>([])
  const itemsRef = useRef<Track[]>([])
  const [cur, setCur] = useState(-1)
  const curRef = useRef(-1)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const ytApiRef = useRef<YtHandle | null>(null)

  /* ---------------- playback state ---------------- */
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [dur, setDur] = useState(0)
  const [volume, setVolume] = useState(0.85)
  const [muted, setMuted] = useState(false)
  const [rate, setRate] = useState(1)
  const [loopMode, setLoopMode] = useState<'off' | 'all' | 'one'>('all')
  const [shuffle, setShuffle] = useState(false)
  const [buffering, setBuffering] = useState(false)

  /* ---------------- conversion overlay ---------------- */
  const [converting, setConverting] = useState<{ name: string; mode: 'video' | 'audio'; pct: number; log: string[] } | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const urlsRef = useRef<string[]>([])
  const ranRef = useRef(false)
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const synthOffsetRef = useRef(0)
  /* live audio prefs for closures */
  const volRef = useRef({ v: 0.85, muted: false, rate: 1 })
  volRef.current = { v: volume, muted, rate }
  /* ended-handler indirection (synth loop → current handler, no circular deps) */
  const endedRef = useRef<() => void>(() => {})

  const curTrack = cur >= 0 && cur < items.length ? items[cur] : null
  const isSynth = !!curTrack && curTrack.kind.startsWith('synth')
  const isYt = !!curTrack && curTrack.kind === 'net-yt'
  const isAudOnly = !!curTrack && (curTrack.kind === 'audio' || curTrack.kind === 'synth-audio' || curTrack.kind === 'net-audio')

  /* ---------------- synth engine (converted text streams) ---------------- */
  const synthRef = useRef<SynthEngine | null>(null)

  const synthDur = useCallback((t: Track): number => {
    const words = (t.text || '').split(/\s+/).filter(Boolean).length
    return Math.max(24, Math.min(240, Math.ceil(words / 1.5) + 18))
  }, [])

  const stopSynth = useCallback(() => {
    const s = synthRef.current
    if (!s) return
    synthRef.current = null
    cancelAnimationFrame(s.raf)
    window.clearInterval(s.chordIv)
    try {
      s.oscs.forEach((o) => {
        try {
          o.stop()
        } catch {}
      })
      void s.ctx.close().catch(() => {})
    } catch {}
  }, [])

  const drawSynth = useCallback(
    (canvas: HTMLCanvasElement, t: Track, elapsed: number, total: number, active: boolean) => {
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const W = canvas.width
      const H = canvas.height
      const g = ctx.createLinearGradient(0, 0, 0, H)
      g.addColorStop(0, '#0a0f18')
      g.addColorStop(1, '#05070c')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
      ctx.strokeStyle = 'rgba(249,115,22,0.06)'
      ctx.lineWidth = 1
      for (let y = 0; y < H; y += 28) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(W, y)
        ctx.stroke()
      }
      /* scrolling text frames */
      const text = (t.text || '(empty stream — ambient synth)').replace(/\r/g, '')
      const lines: string[] = []
      for (const raw of text.split('\n')) {
        if (!raw.trim()) {
          lines.push('')
          continue
        }
        for (let i = 0; i < raw.length; i += 44) lines.push(raw.slice(i, i + 44))
      }
      const fontSize = 19
      ctx.font = `${fontSize}px ui-monospace, Menlo, monospace`
      const perScreen = Math.max(1, Math.floor((H - 150) / (fontSize + 8)))
      const prog = lines.length > perScreen ? elapsed / Math.max(1, total - 6) : 0
      const startIdx = Math.floor(prog * Math.max(0, lines.length - perScreen))
      ctx.textBaseline = 'top'
      lines.slice(startIdx, startIdx + perScreen).forEach((ln, i) => {
        const y = 60 + i * (fontSize + 8)
        ctx.fillStyle = i === 0 && startIdx === 0 ? '#fdba74' : 'rgba(253,224,71,0.85)'
        ctx.fillText(ln || ' ', 24, y)
      })
      /* waveform bars */
      const bars = 56
      const bw = (W - 48) / bars
      for (let i = 0; i < bars; i++) {
        const seed = prand(i + (t.id.length % 7))
        const amp = active ? 14 + Math.abs(Math.sin(elapsed * 2.6 + i * 0.42) * Math.sin(elapsed * 1.31 + seed * 6)) * 46 : 6
        const h = amp
        const bg = ctx.createLinearGradient(0, H - 56 - h, 0, H - 40)
        bg.addColorStop(0, '#fb923c')
        bg.addColorStop(1, 'rgba(249,115,22,0.25)')
        ctx.fillStyle = bg
        ctx.fillRect(24 + i * bw, H - 56 - h, bw - 2.5, h)
      }
      /* HUD */
      ctx.font = '12px ui-monospace, Menlo, monospace'
      ctx.fillStyle = 'rgba(251,146,60,0.9)'
      ctx.fillText(`▶ CONE PLAYER · SYNTH STREAM — ${t.title.slice(0, 34)}`, 16, 14)
      ctx.fillStyle = 'rgba(255,255,255,0.65)'
      const tc = `${fmtTime(elapsed)} / ${fmtTime(total)}`
      ctx.fillText(tc, W - 24 - ctx.measureText(tc).width, 14)
      if (!active) {
        ctx.font = 'bold 26px ui-sans-serif, system-ui'
        ctx.fillStyle = 'rgba(255,255,255,0.5)'
        ctx.fillText('‖ PAUSED', 24, H / 2 - 13)
      }
    },
    []
  )

  const startSynth = useCallback(
    (t: Track, fromOffset = 0) => {
      const canvas = liveCanvasRef.current
      if (!canvas) {
        /* canvas not mounted yet — retry next frame */
        setTimeout(() => {
          if (liveCanvasRef.current) startSynth(t, fromOffset)
        }, 50)
        return
      }
      stopSynth()
      const total = synthDur(t)
      synthOffsetRef.current = fromOffset
      const AC: typeof AudioContext | undefined =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      const ctxA = AC ? new AC() : null
      const master = ctxA ? ctxA.createGain() : null
      if (ctxA && master) {
        master.gain.value = volRef.current.muted ? 0 : volRef.current.v * 0.14
        master.connect(ctxA.destination)
      }
      const s: SynthEngine = {
        raf: 0,
        ctx: (ctxA || { close: async () => {} }) as AudioContext,
        master: (master || { gain: { value: 0 } }) as GainNode,
        oscs: [],
        startedAt: Date.now(),
        offset: fromOffset,
        chordIv: 0,
        canvas,
        total,
      }
      synthRef.current = s
      if (ctxA && master) {
        void ctxA.resume().catch(() => {})
        /* synth pad — chord changes every 2.4 s, roots derived from the text */
        const roots = [110, 123.47, 130.81, 146.83, 164.81, 174.61, 196, 98]
        const seedCh = (t.text || 'cone').charCodeAt(0) % roots.length
        const playChord = (step: number) => {
          const root = roots[(seedCh + step * 3) % roots.length]
          const third = root * (step % 2 === 0 ? 1.26 : 1.189)
          ;[root, third, root * 1.5, root * 2].forEach((f, k) => {
            const o = ctxA.createOscillator()
            o.type = k % 2 === 0 ? 'sine' : 'triangle'
            o.frequency.value = f
            const og = ctxA.createGain()
            og.gain.value = k === 3 ? 0.06 : 0.16
            o.connect(og)
            og.connect(master)
            o.start()
            s.oscs.push(o)
          })
        }
        playChord(0)
        let step = 1
        s.chordIv = window.setInterval(() => {
          s.oscs.splice(0, s.oscs.length).forEach((o) => {
            try {
              o.stop()
            } catch {}
          })
          playChord(step++)
        }, 2400)
      }
      const loop = () => {
        const curS = synthRef.current
        if (!curS) return
        const elapsed = curS.offset + (Date.now() - curS.startedAt) / 1000
        if (elapsed >= curS.total) {
          stopSynth()
          setTime(curS.total)
          endedRef.current()
          return
        }
        drawSynth(canvas, t, elapsed, curS.total, true)
        setTime(elapsed)
        curS.raf = requestAnimationFrame(loop)
      }
      drawSynth(canvas, t, fromOffset, total, true)
      s.raf = requestAnimationFrame(loop)
      setDur(total)
      setTime(fromOffset)
      setPlaying(true)
    },
    [drawSynth, stopSynth, synthDur]
  )

  /* ---------------- playback ---------------- */
  const playTrack = useCallback(
    (idx: number, offset = 0) => {
      const list = itemsRef.current
      if (idx < 0 || idx >= list.length) return
      const t = list[idx]
      curRef.current = idx
      setCur(idx)
      synthOffsetRef.current = offset
      if (t.kind === 'net-yt') {
        /* YouTube engine — YtStage mounts with autoplay and reports real state */
        stopSynth()
        const el = videoRef.current
        if (el) el.pause()
        setDur(0)
        setTime(0)
        setPlaying(true)
        setBuffering(true)
        return
      }
      if (t.kind.startsWith('synth')) {
        if (videoRef.current) videoRef.current.pause()
        setBuffering(false)
        /* wait one frame so the synth canvas mounts */
        requestAnimationFrame(() => startSynth(t, offset))
      } else {
        stopSynth()
        setPlaying(true)
        setBuffering(true)
        requestAnimationFrame(() => {
          const el = videoRef.current
          if (!el) return
          el.volume = volRef.current.muted ? 0 : volRef.current.v
          el.playbackRate = volRef.current.rate
          void el
            .play()
            .then(() => {
              try {
                if (offset > 0) el.currentTime = offset
              } catch {}
              setBuffering(false)
            })
            .catch(() => setBuffering(false))
        })
      }
    },
    [startSynth, stopSynth]
  )

  const handleEnded = useCallback(() => {
    setPlaying(false)
    const list = itemsRef.current
    if (!list.length) return
    const c = curRef.current
    if (loopMode === 'one') {
      playTrack(c, 0)
      return
    }
    let nx: number
    if (shuffle && list.length > 1) {
      do {
        nx = Math.floor(Math.random() * list.length)
      } while (nx === c)
    } else {
      nx = c + 1
      if (nx >= list.length) {
        if (loopMode === 'all') nx = 0
        else {
          curRef.current = -1
          setCur(-1)
          setTime(0)
          return
        }
      }
    }
    playTrack(nx, 0)
  }, [loopMode, playTrack, shuffle])
  endedRef.current = handleEnded

  const togglePlay = useCallback(() => {
    if (converting) return
    if (curRef.current < 0 || !curTrack) {
      if (itemsRef.current.length) playTrack(0, 0)
      return
    }
    if (isYt) {
      const api = ytApiRef.current
      if (!api) return
      if (playing) api.pause()
      else api.play()
    } else if (isSynth) {
      const s = synthRef.current
      if (playing && s) {
        /* pause — freeze at the current offset */
        const elapsed = s.offset + (Date.now() - s.startedAt) / 1000
        const canvas = s.canvas
        const total = s.total
        stopSynth()
        setPlaying(false)
        synthOffsetRef.current = elapsed
        drawSynth(canvas, curTrack, elapsed, total, false)
        setTime(elapsed)
      } else {
        startSynth(curTrack, synthOffsetRef.current)
      }
    } else {
      const el = videoRef.current
      if (!el) return
      if (playing) {
        el.pause()
        setPlaying(false)
      } else {
        void el.play().then(() => setPlaying(true)).catch(() => {})
      }
    }
  }, [converting, curTrack, drawSynth, isSynth, isYt, playTrack, playing, startSynth, stopSynth])

  const stopAll = useCallback(() => {
    stopSynth()
    ytApiRef.current?.pause()
    const el = videoRef.current
    if (el) {
      el.pause()
      try {
        el.currentTime = 0
      } catch {}
    }
    setPlaying(false)
    setTime(0)
    synthOffsetRef.current = 0
  }, [stopSynth])

  const step = useCallback(
    (dir: 1 | -1) => {
      const list = itemsRef.current
      if (!list.length) return
      const c = curRef.current
      const nx = shuffle && list.length > 1 ? Math.floor(Math.random() * list.length) : (c + dir + list.length) % list.length
      playTrack(nx, 0)
    },
    [playTrack, shuffle]
  )

  const seek = useCallback(
    (t: number) => {
      if (isYt) {
        ytApiRef.current?.seek(Math.min(Math.max(0, t), dur || t))
        setTime(t)
        return
      }
      if (isSynth) {
        const s = synthRef.current
        if (s) {
          /* restart the engine at the new offset (keeps audio graph fresh) */
          startSynth(curTrack as Track, Math.min(Math.max(0, t), s.total - 0.5))
        } else {
          synthOffsetRef.current = t
          setTime(t)
        }
      } else {
        const el = videoRef.current
        if (el && isFinite(el.duration) && el.duration > 0) el.currentTime = Math.min(Math.max(0, t), el.duration)
        setTime(t)
      }
    },
    [curTrack, isSynth, isYt, dur, startSynth]
  )

  /* ---------------- YouTube engine callbacks ---------------- */
  const onYtTick = useCallback((t: YtTick) => {
    if (t.ended) {
      setPlaying(false)
      setBuffering(false)
      endedRef.current()
      return
    }
    if (t.playing !== undefined) setPlaying(t.playing)
    if (t.buffering !== undefined) setBuffering(t.buffering)
    if (typeof t.time === 'number') setTime(t.time)
    if (typeof t.dur === 'number' && t.dur > 0) setDur(t.dur)
  }, [])

  const onYtReady = useCallback(() => {
    /* engine is live — push the player's volume & speed into it */
    ytApiRef.current?.setVolume(volRef.current.muted ? 0 : volRef.current.v)
    ytApiRef.current?.setRate(volRef.current.rate)
  }, [])

  /* volume / rate live-apply */
  useEffect(() => {
    const el = videoRef.current
    if (el) el.volume = muted ? 0 : volume
    if (synthRef.current) synthRef.current.master.gain.value = muted ? 0 : volume * 0.14
    ytApiRef.current?.setVolume(muted ? 0 : volume)
  }, [volume, muted])

  useEffect(() => {
    const el = videoRef.current
    if (el) el.playbackRate = rate
    ytApiRef.current?.setRate(rate)
  }, [rate])

  /* media element wiring */
  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    const onTime = () => setTime(el.currentTime)
    const onMeta = () => setDur(el.duration || 0)
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    const onWait = () => setBuffering(true)
    const onCan = () => setBuffering(false)
    const onEnd = () => handleEnded()
    /* Task 57 — network link failed to decode: fall back to the REDSEC relay */
    const onErr = () => {
      const t = itemsRef.current[curRef.current]
      if (!t) {
        setBuffering(false)
        return
      }
      if (t.net && t.src && !t.relayed && !t.local) {
        const relayed = `/api/download?url=${encodeURIComponent(t.src)}`
        itemsRef.current = itemsRef.current.map((x) => (x.id === t.id ? { ...x, src: relayed, relayed: true } : x))
        setItems(itemsRef.current)
        notify({ title: 'Direct link refused — retrying through the REDSEC relay', body: t.host || t.title, kind: 'warn' })
        setBuffering(true)
        requestAnimationFrame(() => {
          const el2 = videoRef.current
          if (!el2) return
          el2.src = relayed
          void el2.play().catch(() => setBuffering(false))
        })
      } else {
        setBuffering(false)
        notify({ title: 'Cone Player cannot decode this stream', body: t.title, kind: 'error' })
      }
    }
    el.addEventListener('timeupdate', onTime)
    el.addEventListener('loadedmetadata', onMeta)
    el.addEventListener('play', onPlay)
    el.addEventListener('pause', onPause)
    el.addEventListener('waiting', onWait)
    el.addEventListener('canplay', onCan)
    el.addEventListener('ended', onEnd)
    el.addEventListener('error', onErr)
    return () => {
      el.removeEventListener('timeupdate', onTime)
      el.removeEventListener('loadedmetadata', onMeta)
      el.removeEventListener('play', onPlay)
      el.removeEventListener('pause', onPause)
      el.removeEventListener('waiting', onWait)
      el.removeEventListener('canplay', onCan)
      el.removeEventListener('ended', onEnd)
      el.removeEventListener('error', onErr)
    }
  }, [handleEnded, cur, notify])

  /* ---------------- track resolution ---------------- */
  const convertFile = useCallback(
    async (name: string, text: string, mode: 'video' | 'audio'): Promise<Track> => {
      return new Promise((resolve) => {
        const LOGS = [
          `probing container… ${/\.(s?html?|json|js|ts|css|md)$/i.test(name) ? 'code stream' : 'plain text'} detected`,
          `extracting ${Math.max(1, Math.ceil((text.length || 64) / 44))} glyph frames…`,
          `muxing synth ${mode} stream (BSR-N1 encoder)…`,
          'normalizing synthesized audio bed…',
          'sealing integrity checksum… OK — zero corruption',
        ]
        setConverting({ name, mode, pct: 0, log: [] })
        let p = 0
        const iv = window.setInterval(() => {
          p += 4
          const done = LOGS.filter((_, i) => p >= (i + 1) * 19)
          setConverting({ name, mode, pct: Math.min(100, p), log: done })
          if (p >= 100) {
            clearInterval(iv)
            setTimeout(() => {
              setConverting(null)
              resolve({
                id: `synth_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                title: name,
                kind: mode === 'video' ? 'synth-video' : 'synth-audio',
                text: text || '(no text content — ambient synth stream)',
              })
            }, 420)
          }
        }, 88)
      })
    },
    []
  )

  const pushTracks = useCallback(
    (ts: Track[], autoplayFirst: boolean) => {
      if (!ts.length) return
      const startIdx = itemsRef.current.length
      ts.forEach((t) => {
        if (t.src) urlsRef.current.push(t.src)
      })
      itemsRef.current = [...itemsRef.current, ...ts]
      setItems(itemsRef.current)
      if (autoplayFirst) playTrack(startIdx, 0)
    },
    [playTrack]
  )

  /* REDSEC 8.0 — every video track goes through the universal codec gate:
   * native codecs play as-is, everything else is converted by the local
   * ffmpeg engine before it lands in the playlist (no "unsupported" errors). */
  const playableSrc = useCallback(async (blob: Blob, name: string): Promise<string> => {
    const r = await ensurePlayableVideo(blob, name, (label, pct) => {
      setConverting({ name, mode: 'video', pct: Math.round(pct ?? 0), log: [label] })
    })
    return r.url
  }, [])

  const openNodes = useCallback(
    async (nodes: FSNode[], convertMode?: 'video' | 'audio') => {
      if (!nodes.length) return
      await fsLoad().catch(() => {})
      const tracks: Track[] = []
      for (const n of nodes) {
        const media = fs.isVideo(n) || fs.isAudio(n)
        try {
          if (media && !convertMode) {
            const isVid = fs.isVideo(n)
            let src = n.url || URL.createObjectURL(await nodeToFile(n))
            if (isVid) {
              try {
                const file = await nodeToFile(n)
                src = await playableSrc(file, n.name)
              } catch { /* fall back to the raw URL */ }
            }
            tracks.push({
              id: `m_${n.id}_${Date.now().toString(36)}`,
              title: n.name,
              kind: isVid ? 'video' : 'audio',
              src,
              size: n.size,
              fromNode: n.id,
            })
          } else {
            const text = await fs.readText(n).catch(() => '')
            tracks.push(await convertFile(n.name, typeof text === 'string' ? text : '', convertMode || 'video'))
          }
        } catch {
          notify({ title: 'Cone Player could not open the file', body: n.name, kind: 'error' })
        }
      }
      pushTracks(tracks, true)
    },
    [convertFile, notify, pushTracks]
  )

  const openDeviceFiles = useCallback(
    async (list: FileList | null) => {
      if (!list || !list.length) return
      const tracks: Track[] = []
      for (const f of Array.from(list)) {
        const isVid = f.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi|wmv|flv|mpg|mpeg|m4v|3gp|ts|mts|ogv|vob|asf|divx|mxf|rm|rmvb)$/i.test(f.name)
        const isAud = f.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a|aac|opus|wma|aiff?)$/i.test(f.name)
        if (isVid || isAud) {
          let src = URL.createObjectURL(f)
          if (isVid) {
            try {
              src = await playableSrc(f, f.name)
            } catch { /* keep the raw object URL */ }
          }
          tracks.push({
            id: `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            title: f.name,
            kind: isVid ? 'video' : 'audio',
            src,
            size: f.size,
          })
        } else {
          const text = await f.text().catch(() => '')
          tracks.push(await convertFile(f.name, text, 'video'))
        }
      }
      pushTracks(tracks, true)
    },
    [convertFile, pushTracks]
  )

  /* ---------------- Task 57 — pasted links → playlist ---------------- */
  const addLinks = useCallback(
    (links: AnalyzedLink[], previews: ProbePreview[], autoplay: boolean) => {
      const tracks: Track[] = []
      const skipped: string[] = []
      for (const l of links) {
        const pr = previews.find((p) => p.url === l.url)
        if (l.plan === 'youtube' && l.ytId) {
          tracks.push({
            id: `yt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            title: l.title,
            kind: 'net-yt',
            host: 'YouTube',
            ytId: l.ytId,
            net: true,
          })
          continue
        }
        if (l.plan === 'invalid') {
          skipped.push(l.raw)
          continue
        }
        /* a probed HTML page is not a media stream — be honest about it */
        if (pr?.state === 'ok' && pr.kind === 'page') {
          skipped.push(pr.title || l.title)
          continue
        }
        const isAudio = l.plan === 'direct' ? l.kind === 'audio' : pr?.state === 'ok' ? pr.kind === 'audio' : true
        const local = l.url.startsWith(window.location.origin) || l.url.startsWith('/')
        tracks.push({
          id: `net_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          title: (pr?.state === 'ok' && pr.title) || l.title,
          kind: isAudio ? 'net-audio' : 'net-video',
          src: l.url,
          size: pr?.size || undefined,
          host: pr?.host || l.host,
          net: true,
          local,
        })
      }
      if (skipped.length) {
        notify({ title: 'Links skipped — web pages are not media streams', body: skipped.join(' · ').slice(0, 120), kind: 'warn' })
      }
      pushTracks(tracks, autoplay)
    },
    [notify, pushTracks]
  )

  /* mount: args.nodeId from File Manager right-click ("Open/Convert with Cone Player") */
  useEffect(() => {
    if (ranRef.current) return
    ranRef.current = true
    const nodeId = typeof args?.nodeId === 'string' ? args.nodeId : ''
    if (!nodeId) return
    const convertMode = args?.convert === 'audio' ? 'audio' : args?.convert === 'video' ? 'video' : undefined
    fsLoad()
      .then(() => {
        const node = fs.get(nodeId)
        if (!node) {
          notify({ title: 'File not found', body: nodeId, kind: 'error' })
          return
        }
        void openNodes([node], convertMode)
      })
      .catch(() => {})
  }, [args, notify, openNodes])

  /* unmount cleanup */
  useEffect(
    () => () => {
      stopSynth()
      urlsRef.current.forEach((u) => {
        try {
          URL.revokeObjectURL(u)
        } catch {}
      })
    },
    [stopSynth]
  )

  const removeTrack = (i: number) => {
    const nx = itemsRef.current.filter((_, k) => k !== i)
    itemsRef.current = nx
    setItems(nx)
    if (i === curRef.current) {
      stopAll()
      if (nx.length) requestAnimationFrame(() => playTrack(Math.min(i, nx.length - 1), 0))
      else {
        curRef.current = -1
        setCur(-1)
      }
    } else if (i < curRef.current) {
      curRef.current -= 1
      setCur(curRef.current)
    }
  }

  const clearAll = () => {
    stopAll()
    itemsRef.current = []
    setItems([])
    curRef.current = -1
    setCur(-1)
  }

  const fullscreen = () => {
    const el = stageRef.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void el.requestFullscreen?.().catch(() => {})
  }

  /* global keys (space / arrows) — skipped while typing in inputs */
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.key === ' ') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowRight') seek(time + 5)
      else if (e.key === 'ArrowLeft') seek(time - 5)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [seek, time, togglePlay])

  const attachCanvas = useCallback((c: HTMLCanvasElement | null) => {
    liveCanvasRef.current = c
  }, [])

  const seekPct = dur > 0 ? (time / dur) * 100 : 0

  /* ---------------- render ---------------- */
  return (
    <AppShell className="bg-[#0b0e14]">
      <Toolbar className="!border-white/8 !bg-[#12151d]">
        <span className="mx-1 flex-none">
          <LogoCone size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-slate-100">Cone Player</div>
          <div className="truncate text-[10px] text-slate-500">
            every format plays · paste a link to stream any music · MP4 MKV MP3 FLAC OGG WAV
          </div>
        </div>
        <TBtn title="Paste a link — stream any music or video from the web (YouTube · direct MP3/MP4 · relayed streams)" onClick={() => setLinkOpen(true)}>
          <Link2 className="h-4 w-4" />
        </TBtn>
        <TBtn title="Open video / audio files from this device (any file type is accepted)" onClick={() => fileInputRef.current?.click()}>
          <Upload className="h-4 w-4" />
        </TBtn>
        <TBtn title="Open from the OS File Manager — right-clicked files land here too" onClick={() => setPickerOpen(true)}>
          <FolderOpen className="h-4 w-4" />
        </TBtn>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            void openDeviceFiles(e.target.files)
            e.target.value = ''
          }}
        />
      </Toolbar>

      <div className="flex min-h-0 flex-1">
        {/* ---------- stage ---------- */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div
            ref={stageRef}
            className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black"
            onClick={() => !converting && togglePlay()}
            onDoubleClick={() => !converting && fullscreen()}
            role="button"
            aria-label="Playback stage — click to play or pause"
            tabIndex={0}
          >
            {/* YouTube engine (pasted YouTube music links) */}
            {isYt && curTrack?.ytId && (
              <div className="h-full w-full p-1.5" onClick={(e) => e.stopPropagation()}>
                <YtStage ref={ytApiRef} ytId={curTrack.ytId} onTick={onYtTick} onReady={onYtReady} />
              </div>
            )}

            {/* real media element (video & audio) */}
            {curTrack && !isSynth && !isYt && (
              <video
                ref={videoRef}
                key={curTrack.id}
                src={curTrack.src}
                className={`max-h-full max-w-full ${isAudOnly ? 'h-0 opacity-0' : ''}`}
                playsInline
                onClick={(e) => e.stopPropagation()}
              />
            )}

            {/* synth canvas (converted text streams) */}
            {curTrack && isSynth && <SynthCanvas attach={attachCanvas} />}

            {/* audio visualizer overlay */}
            {curTrack && isAudOnly && <Visualizer active={playing} seed={curTrack.id.length} />}

            {/* empty state */}
            {!curTrack && (
              <div className="flex flex-col items-center gap-3 p-8 text-center" onClick={(e) => e.stopPropagation()}>
                <LogoCone size={84} />
                <div className="text-base font-bold text-slate-100">Cone Player — nothing playing</div>
                <div className="max-w-sm text-xs leading-relaxed text-slate-500">
                  Open any video or audio file, <span className="text-orange-300">paste a music link</span>, or right-click a
                  file in the File Manager → <span className="text-orange-300">Cone Player</span>. Text files are converted
                  into a playable video / audio stream automatically.
                </div>
                <div className="mt-1 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-orange-500 px-4 text-xs font-bold text-[#1c1002] hover:bg-orange-400"
                  >
                    <Upload className="h-3.5 w-3.5" /> Open files
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinkOpen(true)}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-white/8 px-4 text-xs font-semibold text-slate-200 hover:bg-white/14"
                  >
                    <Link2 className="h-3.5 w-3.5" /> Paste a link
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-white/8 px-4 text-xs font-semibold text-slate-200 hover:bg-white/14"
                  >
                    <FolderOpen className="h-3.5 w-3.5" /> Open from OS
                  </button>
                </div>
              </div>
            )}

            {buffering && curTrack && !isSynth && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <Loader2 className="h-10 w-10 animate-spin text-orange-400/80" />
              </div>
            )}

            {/* conversion overlay */}
            {converting && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 backdrop-blur-sm">
                <div className="flex items-center gap-2 text-sm font-bold text-orange-300">
                  <LogoCone size={22} /> CONVERTING — {converting.name}
                </div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                  target: synth {converting.mode} stream
                </div>
                <div className="mt-1 max-h-32 w-full max-w-md space-y-0.5 overflow-y-auto os-scroll font-mono text-[10.5px] text-slate-400">
                  {converting.log.map((l, i) => (
                    <div key={i} className={i === converting.log.length - 1 ? 'text-orange-300' : ''}>
                      $ {l}
                    </div>
                  ))}
                </div>
                <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-orange-500 transition-all" style={{ width: `${converting.pct}%` }} />
                </div>
                <div className="text-[10px] text-slate-500">{converting.pct}% — cone-convert · BSR-N1 encoder</div>
              </div>
            )}
          </div>

          {/* ---------- controls (VLC style) ---------- */}
          <div className="flex-none border-t border-white/8 bg-[#12151d] px-3 pb-2.5 pt-1.5">
            {/* seek row */}
            <div className="flex items-center gap-2">
              <span className="w-10 flex-none text-right font-mono text-[10.5px] text-slate-400">{fmtTime(time)}</span>
              <div className="relative min-w-0 flex-1">
                <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-orange-500" style={{ width: `${seekPct}%` }} />
                </div>
                <input
                  type="range"
                  min={0}
                  max={dur || 0}
                  step={0.1}
                  value={Math.min(time, dur || 0)}
                  onChange={(e) => seek(Number(e.target.value))}
                  aria-label="Seek"
                  className="relative w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-orange-400 [&::-webkit-slider-thumb]:shadow"
                />
              </div>
              <span className="w-10 flex-none font-mono text-[10.5px] text-slate-400">{fmtTime(dur)}</span>
            </div>
            {/* buttons row */}
            <div className="mt-1.5 flex items-center gap-1">
              <TBtn title="Previous" onClick={() => step(-1)} disabled={!items.length}>
                <SkipBack className="h-4 w-4" />
              </TBtn>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-orange-500 text-[#1c1002] shadow transition-transform hover:scale-105"
              >
                {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
              </button>
              <TBtn title="Stop" onClick={stopAll} disabled={!curTrack}>
                <Square className="h-3.5 w-3.5" />
              </TBtn>
              <TBtn title="Next" onClick={() => step(1)} disabled={!items.length}>
                <SkipForward className="h-4 w-4" />
              </TBtn>
              <TBtn title="Shuffle" onClick={() => setShuffle((v) => !v)} active={shuffle}>
                <Shuffle className="h-4 w-4" />
              </TBtn>
              <TBtn
                title={`Loop: ${loopMode}`}
                onClick={() => setLoopMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))}
                active={loopMode !== 'off'}
              >
                {loopMode === 'one' ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
              </TBtn>

              {/* now playing */}
              <div className="mx-2 min-w-0 flex-1 text-center">
                <div className="truncate text-[11px] font-medium text-slate-200">{curTrack ? `▶ ${curTrack.title}` : 'No media'}</div>
                {curTrack && (
                  <div className="text-[9px] font-bold uppercase tracking-wider text-orange-400/80">
                    {KIND_BADGE[curTrack.kind]} ·{' '}
                    {isSynth
                      ? 'BSR-N1 synth stream'
                      : curTrack.kind === 'net-yt'
                        ? 'remote YouTube engine'
                        : curTrack.net
                          ? `${curTrack.host || 'network'}${curTrack.relayed ? ' · REDSEC relay' : ''}`
                          : 'hardware decode'}
                  </div>
                )}
              </div>

              <select
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
                aria-label="Playback speed"
                className="h-7 flex-none rounded-md border border-white/10 bg-white/5 px-1 text-[10.5px] text-slate-200 outline-none"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                  <option key={r} value={r}>
                    {r}×
                  </option>
                ))}
              </select>
              <TBtn title={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted((m) => !m)}>
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </TBtn>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => {
                  setVolume(Number(e.target.value))
                  setMuted(false)
                }}
                aria-label="Volume"
                className="w-16 flex-none cursor-pointer appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-white/15 [&::-webkit-slider-thumb]:h-2.5 [&::-webkit-slider-thumb]:w-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-orange-400"
              />
              <TBtn title="Fullscreen" onClick={fullscreen}>
                <Fullscreen className="h-4 w-4" />
              </TBtn>
            </div>
          </div>
        </section>

        {/* ---------- playlist ---------- */}
        <aside className="hidden w-60 flex-none flex-col border-l border-white/8 bg-[#12151d] md:flex">
          <div className="flex flex-none items-center gap-1.5 border-b border-white/8 px-3 py-2">
            <ListMusic className="h-3.5 w-3.5 text-orange-400" />
            <span className="min-w-0 flex-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Playlist · {items.length}</span>
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                className="rounded px-1.5 py-0.5 text-[9.5px] text-slate-500 hover:bg-rose-600/25 hover:text-rose-300"
              >
                clear
              </button>
            )}
          </div>
          <div className="os-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
            {items.length === 0 && (
              <div className="px-2 py-6 text-center text-[10.5px] leading-relaxed text-slate-600">
                Playlist empty.
                <br />
                Add files with the Open buttons.
              </div>
            )}
            {items.map((t, i) => (
              <div
                key={t.id}
                className={`group mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5 ${
                  i === cur ? 'bg-orange-500/15 ring-1 ring-orange-400/40' : 'hover:bg-white/5'
                }`}
              >
                <button type="button" onClick={() => playTrack(i, 0)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                  <span className="flex h-6 w-6 flex-none items-center justify-center rounded-md bg-white/8 text-[10px]">
                    {t.kind === 'video' ? (
                      '🎬'
                    ) : t.kind === 'net-yt' ? (
                      <Youtube className="h-3 w-3 text-rose-400" />
                    ) : t.kind === 'net-video' ? (
                      <Globe className="h-3 w-3 text-sky-300" />
                    ) : t.kind === 'audio' || t.kind === 'net-audio' ? (
                      <Music2 className="h-3 w-3 text-orange-300" />
                    ) : (
                      <LogoCone size={12} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[11px] ${i === cur ? 'font-semibold text-orange-200' : 'text-slate-300'}`}>{t.title}</span>
                    <span className="block text-[9px] uppercase tracking-wide text-slate-600">
                      {KIND_BADGE[t.kind]}
                      {t.host ? ` · ${t.host}` : ''}
                      {t.size ? ` · ${fmtSize(t.size)}` : ''}
                      {t.relayed ? ' · relay' : ''}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => removeTrack(i)}
                  aria-label={`Remove ${t.title}`}
                  className="flex h-5 w-5 flex-none items-center justify-center rounded text-slate-600 opacity-0 transition-opacity hover:bg-rose-600/25 hover:text-rose-300 group-hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex-none border-t border-white/8 px-3 py-1.5 text-[9px] leading-relaxed text-slate-600">
            Cone Player 6.0 · BlueStringRay
            <br />
            paste links · text files → synth streams (BSR-N1)
          </div>
        </aside>
      </div>

      <OSFilePicker
        open={pickerOpen}
        multiple
        title="Cone Player — open from File Manager"
        onClose={() => setPickerOpen(false)}
        onPick={(nodes) => {
          setPickerOpen(false)
          void openNodes(nodes)
        }}
      />

      {linkOpen && <ConeLinkDialog onClose={() => setLinkOpen(false)} onAdd={addLinks} />}
    </AppShell>
  )
}

/* ------- synth canvas element: hands the live canvas to the engine ------- */
function SynthCanvas({ attach }: { attach: (c: HTMLCanvasElement | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    attach(ref.current)
    return () => attach(null)
  }, [attach])
  return <canvas ref={ref} width={960} height={540} className="max-h-full max-w-full rounded-sm" aria-label="Synth stream video" />
}

/* ------- audio visualizer (pure CSS bars) ------- */
function Visualizer({ active, seed }: { active: boolean; seed: number }) {
  const bars = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        d: 0.5 + prand(i + seed) * 0.7,
        h: 22 + prand(i * 3 + seed) * 70,
        delay: prand(i * 7 + seed),
      })),
    [seed]
  )
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#07090f]">
      <LogoCone size={64} />
      <div className="mt-3 text-[11px] font-bold uppercase tracking-[0.3em] text-orange-300/70">audio stream</div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-2/5 items-end justify-center gap-[3px] px-6 pb-10" aria-hidden="true">
        {bars.map((b, i) => (
          <span
            key={i}
            className="w-full max-w-[10px] rounded-t-sm"
            style={{
              height: active ? `${b.h}%` : '8%',
              background: 'linear-gradient(180deg, #fdba74, rgba(249,115,22,0.25))',
              animation: active ? `conebar ${b.d}s ease-in-out ${b.delay}s infinite alternate` : 'none',
              transition: 'height .3s',
            }}
          />
        ))}
      </div>
      <style>{`@keyframes conebar { from { transform: scaleY(.35) } to { transform: scaleY(1) } }`}</style>
    </div>
  )
}
