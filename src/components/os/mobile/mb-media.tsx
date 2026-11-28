// REDSEC 5.0 — Task 16/18, mobile media & fun apps for the RedSec Mobile VM.
// Camera (saves into the SAME virtual FS photos root as the PC Camera app),
// Gallery, Music, 2048 (shares the PC best-score key), Gaming (cloud play).
'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera as CameraIcon, RefreshCw, SwitchCamera, Play, Pause, Music2, Trash2,
  Gamepad2, ExternalLink, Trophy, Volume2, VolumeX, Images,
} from 'lucide-react'
import { fs, fsIsImage } from '@/lib/os/fs'
import type { FSNode } from '@/lib/os/types'
import { MbBar, MbEmpty, useMb, timeAgo } from './mb-shared'

/* ================================================================== */
/* Camera — getUserMedia viewfinder + shutter (fs 'photos' root)       */
/* ================================================================== */

function stampName(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

export function MbCamera() {
  const { hubEvent, openApp } = useMb()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [facing, setFacing] = useState<'user' | 'environment'>('environment')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [shots, setShots] = useState(0)
  const [flash, setFlash] = useState(false)

  const start = useCallback(async (f: 'user' | 'environment') => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: f, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      streamRef.current = s
      if (videoRef.current) videoRef.current.srcObject = s
      setErr('')
    } catch {
      setErr('Camera unavailable — grant camera permission or use the PC Camera app.')
    }
  }, [])

  useEffect(() => {
    void start(facing)
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [facing, start])

  const countPhotos = useCallback(() => {
    try {
      setShots(fs.children('photos').filter((n) => n.kind === 'file').length)
    } catch { setShots(0) }
  }, [])

  useEffect(() => {
    const t0 = setTimeout(countPhotos, 0)
    const t = setInterval(countPhotos, 3000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [countPhotos])

  const capture = async () => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    setBusy(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = v.videoWidth
      canvas.height = v.videoHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('no ctx')
      if (facing === 'user') {
        ctx.translate(canvas.width, 0)
        ctx.scale(-1, 1)
      }
      ctx.drawImage(v, 0, 0)
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
      if (!blob) throw new Error('capture failed')
      const name = `RedSec ${stampName()}.png`
      await fs.addFile('photos', name, { blob, mime: 'image/png', meta: { kind: 'photo' } })
      setFlash(true)
      setTimeout(() => setFlash(false), 180)
      countPhotos()
      hubEvent({ title: 'Photo captured', body: `${name} — saved to Photos`, kind: 'system' })
    } catch {
      setErr('Capture failed — try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex h-full flex-col bg-black">
      <MbBar title="Camera" subtitle={`${shots} photo(s) in Photos`} />
      <div className="relative min-h-0 flex-1">
        <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }} />
        {flash && <div className="absolute inset-0 bg-white" />}
        {err && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center">
            <CameraIcon className="h-8 w-8 text-white/40" />
            <div className="text-[11px] leading-relaxed text-white/60">{err}</div>
          </div>
        )}
      </div>
      <div className="flex flex-none items-center justify-around border-t border-white/10 bg-black/85 px-4 py-3">
        <button type="button" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label="Flip camera" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white">
          <SwitchCamera className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => void capture()}
          disabled={busy}
          aria-label="Shutter"
          className="flex h-14 w-14 items-center justify-center rounded-full border-4 border-white/85 bg-white/20 active:scale-95 disabled:opacity-50"
        >
          <span className="h-9 w-9 rounded-full bg-white" />
        </button>
        <button type="button" onClick={() => openApp('gallery')} aria-label="Open gallery" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white">
          <Images className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

/* ================================================================== */
/* Gallery — the SAME fs photos root the PC uses                       */
/* ================================================================== */

export function MbGallery() {
  const [items, setItems] = useState<FSNode[]>([])
  const [open, setOpen] = useState<{ name: string; url: string } | null>(null)

  const refresh = useCallback(() => {
    try {
      const list = fs.children('photos').filter((n) => n.kind === 'file')
      list.sort((a, b) => b.modifiedAt - a.modifiedAt)
      setItems(list)
    } catch {
      setItems([])
    }
  }, [])

  useEffect(() => {
    const t0 = setTimeout(refresh, 0)
    const t = setInterval(refresh, 3500)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [refresh])

  const openItem = async (n: FSNode) => {
    try {
      const url = await fs.blobUrl(n.id)
      setOpen({ name: n.name, url })
    } catch { /* noop */ }
  }

  if (open) {
    return (
      <div className="flex h-full flex-col">
        <MbBar title={open.name} onBack={() => setOpen(null)} />
        <div className="flex flex-1 items-center justify-center bg-black p-2">
          { }
          <img src={open.url} alt={open.name} className="max-h-full max-w-full object-contain" />
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Gallery" subtitle={`${items.length} · same store as PC`} />
      <div className="flex-1 overflow-y-auto p-2">
        {items.length === 0 ? (
          <MbEmpty text="No photos yet. Take one with the Camera or capture on the PC — they share the same Photos folder." />
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {items.map((n) => (
              <button key={n.id} type="button" onClick={() => void openItem(n)} className="relative aspect-square overflow-hidden rounded-lg" style={{ background: 'var(--mb-card)' }}>
                <Thumb node={n} />
                <span className="absolute bottom-0.5 left-1 text-[7.5px] text-white/80">{timeAgo(n.modifiedAt)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Thumb({ node }: { node: FSNode }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let dead = false
    if (fsIsImage(node)) {
      void fs.blobUrl(node.id).then((u) => { if (!dead) setUrl(u) }).catch(() => {})
    }
    return () => { dead = true }
  }, [node])
  if (url) return <img src={url} alt={node.name} className="h-full w-full object-cover" />
  return (
    <div className="flex h-full w-full items-center justify-center">
      <span className="truncate px-1 text-[8px]" style={{ color: 'var(--mb-dim)' }}>{node.name}</span>
    </div>
  )
}

/* ================================================================== */
/* Music — URL playlist player (redsec5.mobile.music.v1)               */
/* ================================================================== */

const MUSIC_KEY = 'redsec5.mobile.music.v1'
interface Track { id: string; name: string; url: string }

function loadTracks(): Track[] {
  try {
    const arr = JSON.parse(localStorage.getItem(MUSIC_KEY) || '[]') as Track[]
    return Array.isArray(arr) ? arr.slice(0, 40) : []
  } catch {
    return []
  }
}

export function MbMusic() {
  const [tracks, setTracks] = useState<Track[]>([])
  const [cur, setCur] = useState<Track | null>(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [url, setUrl] = useState('')
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setTracks(loadTracks()), 0)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    if (playing) void a.play().catch(() => setPlaying(false))
    else a.pause()
  }, [playing, cur])

  const add = () => {
    const u = url.trim()
    if (!/^https?:\/\//i.test(u)) return
    const name = decodeURIComponent(u.split('/').filter(Boolean).pop() || 'track').slice(0, 48)
    const t: Track = { id: `mt_${Date.now()}`, name, url: u }
    const next = [t, ...tracks]
    setTracks(next)
    try { localStorage.setItem(MUSIC_KEY, JSON.stringify(next)) } catch { /* noop */ }
    setUrl('')
  }

  const remove = (id: string) => {
    const next = tracks.filter((t) => t.id !== id)
    setTracks(next)
    try { localStorage.setItem(MUSIC_KEY, JSON.stringify(next)) } catch { /* noop */ }
    if (cur?.id === id) { setCur(null); setPlaying(false) }
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Music" subtitle={`${tracks.length} track(s)`} />
      {cur && (
        <div className="flex flex-none items-center gap-3 px-4 py-4" style={{ background: 'var(--mb-card)' }}>
          <div className="flex h-14 w-14 flex-none items-center justify-center rounded-xl" style={{ background: 'color-mix(in srgb, var(--mb-accent) 24%, transparent)' }}>
            <Music2 className="h-6 w-6" style={{ color: 'var(--mb-accent)', opacity: playing ? 1 : 0.5 }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-semibold" style={{ color: 'var(--mb-text)' }}>{cur.name}</div>
            <div className="truncate text-[9px]" style={{ color: 'var(--mb-dim)' }}>{playing ? 'playing' : 'paused'}</div>
          </div>
          <button type="button" onClick={() => setMuted(!muted)} aria-label="Mute" className="rounded-full p-1.5" style={{ color: 'var(--mb-dim)' }}>
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setPlaying(!playing)}
            aria-label={playing ? 'Pause' : 'Play'}
            className="flex h-11 w-11 items-center justify-center rounded-full text-white"
            style={{ background: 'var(--mb-accent)' }}
          >
            {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="flex gap-2">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder="Paste an audio URL (.mp3 / MyInstants)…"
            inputMode="url"
            className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-[11.5px] outline-none"
            style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)' }}
          />
          <button type="button" onClick={add} className="rounded-xl px-3.5 text-[11px] font-bold text-white" style={{ background: 'var(--mb-accent)' }}>Add</button>
        </div>
        <div className="mt-3 space-y-1.5">
          {tracks.length === 0 ? (
            <MbEmpty text="Add audio URLs to build a playlist. MyInstants sounds from Chat can be played here too." />
          ) : (
            tracks.map((t) => (
              <div key={t.id} className="flex items-center gap-2 rounded-xl px-3 py-2.5" style={{ background: 'var(--mb-card)' }}>
                <button type="button" onClick={() => { setCur(t); setPlaying(true) }} className="min-w-0 flex-1 text-left">
                  <div className="truncate text-[11.5px]" style={{ color: 'var(--mb-text)' }}>{t.name}</div>
                  <div className="truncate text-[8.5px]" style={{ color: 'var(--mb-dim)' }}>{t.url}</div>
                </button>
                <button type="button" onClick={() => remove(t.id)} aria-label="Remove track" className="rounded-full p-1.5" style={{ color: 'var(--mb-dim)' }}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
      {cur && (
        <audio
          ref={audioRef}
          src={cur.url}
          muted={muted}
          onEnded={() => setPlaying(false)}
          className="hidden"
        />
      )}
    </div>
  )
}

/* ================================================================== */
/* 2048 — touch-swipe, shares the PC best score (redsec5.game2048.best)*/
/* ================================================================== */

const BEST_KEY = 'redsec5.game2048.best'
type Grid = number[][]
const emptyGrid = (): Grid => Array.from({ length: 4 }, () => [0, 0, 0, 0])

function spawn(g: Grid): Grid {
  const free: Array<[number, number]> = []
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!g[r][c]) free.push([r, c])
  if (!free.length) return g
  const [r, c] = free[Math.floor(Math.random() * free.length)]
  const n = g.map((row) => [...row])
  n[r][c] = Math.random() < 0.9 ? 2 : 4
  return n
}

function slideRow(row: number[]): { row: number[]; gained: number } {
  const vals = row.filter(Boolean)
  const out: number[] = []
  let gained = 0
  for (let i = 0; i < vals.length; i++) {
    if (i + 1 < vals.length && vals[i] === vals[i + 1]) {
      out.push(vals[i] * 2)
      gained += vals[i] * 2
      i++
    } else out.push(vals[i])
  }
  while (out.length < 4) out.push(0)
  return { row: out, gained }
}

const rotate = (g: Grid): Grid => g[0].map((_, c) => g.map((row) => row[c]).reverse())
const rotateN = (g: Grid, n: number): Grid => {
  let out = g
  for (let i = 0; i < n; i++) out = rotate(out)
  return out
}

function move(g: Grid, dir: 'l' | 'r' | 'u' | 'd'): { grid: Grid; gained: number; moved: boolean } {
  let work = g.map((r) => [...r])
  const turns = dir === 'l' ? 0 : dir === 'u' ? 1 : dir === 'r' ? 2 : 3
  work = rotateN(work, turns)
  let gained = 0
  work = work.map((row) => {
    const s = slideRow(row)
    gained += s.gained
    return s.row
  })
  work = rotateN(work, (4 - turns) % 4)
  const moved = JSON.stringify(work) !== JSON.stringify(g)
  return { grid: work, gained, moved }
}

const TILE_COLORS: Record<number, string> = {
  2: '#eee4da', 4: '#ede0c8', 8: '#f2b179', 16: '#f59563', 32: '#f67c5f', 64: '#f65e3b',
  128: '#edcf72', 256: '#edcc61', 512: '#edc850', 1024: '#edc53f', 2048: '#edc22e',
}

export function Mb2048() {
  const [grid, setGrid] = useState<Grid>(() => spawn(spawn(emptyGrid())))
  const [score, setScore] = useState(0)
  const [best, setBest] = useState(() => {
    try {
      return Number(localStorage.getItem(BEST_KEY) || 0) || 0
    } catch {
      return 0
    }
  })
  const touch = useRef<{ x: number; y: number } | null>(null)

  const doMove = useCallback((dir: 'l' | 'r' | 'u' | 'd') => {
    setGrid((g) => {
      const { grid: next, gained, moved } = move(g, dir)
      if (!moved) return g
      const withNew = spawn(next)
      if (gained) {
        setScore((s) => {
          const ns = s + gained
          setBest((b) => {
            if (ns > b) {
              try { localStorage.setItem(BEST_KEY, String(ns)) } catch { /* noop */ }
              return ns
            }
            return b
          })
          return ns
        })
      }
      return withNew
    })
  }, [])

  const restart = () => {
    setGrid(spawn(spawn(emptyGrid())))
    setScore(0)
  }

  const won = grid.some((r) => r.includes(2048))

  return (
    <div className="flex h-full flex-col"
      onPointerDown={(e) => { touch.current = { x: e.clientX, y: e.clientY } }}
      onPointerUp={(e) => {
        const t = touch.current
        touch.current = null
        if (!t) return
        const dx = e.clientX - t.x
        const dy = e.clientY - t.y
        if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return
        if (Math.abs(dx) > Math.abs(dy)) doMove(dx > 0 ? 'r' : 'l')
        else doMove(dy > 0 ? 'd' : 'u')
      }}
    >
      <MbBar title="2048" subtitle={`best ${best} · shared with PC`} right={
        <button type="button" onClick={restart} className="rounded-full px-3 py-1 text-[10px] font-bold text-white" style={{ background: 'var(--mb-accent)' }}>New</button>
      } />
      <div className="flex items-center justify-center gap-2 py-2">
        <div className="rounded-lg px-3.5 py-1 text-center" style={{ background: 'var(--mb-card)' }}>
          <div className="text-[8px] uppercase" style={{ color: 'var(--mb-dim)' }}>score</div>
          <div className="text-[14px] font-bold tabular-nums" style={{ color: 'var(--mb-text)' }}>{score}</div>
        </div>
        <div className="rounded-lg px-3.5 py-1 text-center" style={{ background: 'var(--mb-card)' }}>
          <div className="flex items-center gap-1 text-[8px] uppercase" style={{ color: 'var(--mb-dim)' }}><Trophy className="h-2.5 w-2.5" /> best</div>
          <div className="text-[14px] font-bold tabular-nums" style={{ color: 'var(--mb-text)' }}>{best}</div>
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center px-4 pb-6">
        <div className="relative w-full max-w-[300px] rounded-xl p-2" style={{ background: '#bbada0', touchAction: 'none' }}>
          <div className="grid grid-cols-4 gap-2">
            {grid.flatMap((row, r) =>
              row.map((v, c) => (
                <div
                  key={`${r}-${c}`}
                  className="flex aspect-square items-center justify-center rounded-lg text-[17px] font-bold"
                  style={{
                    background: v ? TILE_COLORS[v] || '#3c3a32' : 'rgba(238,228,218,0.35)',
                    color: v <= 4 ? '#776e65' : '#f9f6f2',
                  }}
                >
                  {v || ''}
                </div>
              )),
            )}
          </div>
          {won && (
            <div className="absolute inset-0 flex flex-col items-center justify-center rounded-xl bg-black/55">
              <div className="text-[20px] font-black text-white">2048! 🎉</div>
              <button type="button" onClick={restart} className="mt-2 rounded-xl bg-white px-4 py-1.5 text-[11px] font-bold text-black">Keep going — new game</button>
            </div>
          )}
        </div>
      </div>
      <div className="pb-3 text-center text-[9.5px]" style={{ color: 'var(--mb-dim)' }}>swipe anywhere to move</div>
    </div>
  )
}

/* ================================================================== */
/* Gaming — cloud-play cards + hall of fame (mobile light edition)     */
/* ================================================================== */

const CLOUD_GAMES = [
  { name: 'Eaglercraft (Minecraft)', url: 'https://eaglercraft.com', tag: 'sandbox' },
  { name: 'Play-CS (Counter-Strike)', url: 'https://play-cs.com', tag: 'fps' },
  { name: 'CloudMoon streaming', url: 'https://cloudmoon.app', tag: 'cloud AAA' },
  { name: '2048', url: '#2048', tag: 'built-in' },
]

export function MbGaming() {
  const { openApp } = useMb()

  const launch = (url: string) => {
    if (url === '#2048') return openApp('game2048')
    window.open(url, '_blank', 'noopener')
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Gaming" subtitle="cloud play · no downloads" />
      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="rounded-2xl p-3.5" style={{ background: 'var(--mb-card)' }}>
          <div className="flex items-center gap-2">
            <Gamepad2 className="h-4 w-4" style={{ color: 'var(--mb-accent)' }} />
            <div className="text-[12px] font-bold" style={{ color: 'var(--mb-text)' }}>Play now</div>
          </div>
          <div className="mt-2.5 space-y-1.5">
            {CLOUD_GAMES.map((g) => (
              <button key={g.name} type="button" onClick={() => launch(g.url)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left" style={{ background: 'var(--mb-bg2)' }}>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11.5px] font-semibold" style={{ color: 'var(--mb-text)' }}>{g.name}</div>
                  <div className="text-[8.5px] uppercase tracking-wider" style={{ color: 'var(--mb-dim)' }}>{g.tag}</div>
                </div>
                <ExternalLink className="h-3.5 w-3.5 flex-none" style={{ color: 'var(--mb-accent)' }} />
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 rounded-2xl p-3.5" style={{ background: 'var(--mb-card)' }}>
          <div className="text-[12px] font-bold" style={{ color: 'var(--mb-text)' }}>Full Gaming Hub</div>
          <p className="mt-1 text-[10px] leading-relaxed" style={{ color: 'var(--mb-dim)' }}>
            19 emulator cores (NES · SNES · GB · GBA · PS1 · Sega · Atari · Arcade…), BIOS Studio and the PC Hall of Fame live in the PC Gaming Hub. This pocket edition streams the cloud picks and the built-in 2048.
          </p>
        </div>
      </div>
    </div>
  )
}
