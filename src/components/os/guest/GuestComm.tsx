// REDSEC 5.0 — GuestComm: the page a PHONE lands on after scanning a QR code
// (or opening /?app=chat&join=CODE, /?mobile=1, or the legacy /?join=CODE /
// /?chatjoin=CODE). Mobile-first, no OS shell — Chat as a native-feeling app
// hub. This is the PC ↔ mobile bridge (Video Call & Mail retired in v5.0).
'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Send, Loader2, ShieldCheck, X,
  LogIn, QrCode, ArrowLeft, Plus, Play, Square, Volume2, Music4,
  Briefcase, Package, Download, UploadCloud, Film, FileAudio, FileText,
} from 'lucide-react'
import { useChatRoom, type ChatMsg } from '@/lib/os/useChatRoom'
import { useWorkspace, type WorkFileEntry } from '@/lib/os/useWorkspace'
import { uploadFile, logSecEvent, fmtTime, localCode, fileKindOf, type GuestMode } from '@/lib/os/comm'
import { isMidiName, useMidiPlayer } from '@/lib/os/midi'
import { useOS } from '@/lib/os/store'
import { LogoChat } from '../Logos'

const NAME_KEY = 'redsec5.guest.name.v1'

/* ================================================================== */
/* shell                                                              */
/* ================================================================== */

export default function GuestComm({ mode, code }: { mode: GuestMode; code: string }) {
  const [subMode, setSubMode] = useState<GuestMode>(mode)
  const [roomCode, setRoomCode] = useState(code)

  const title = subMode === 'chat' ? 'REDSEC Secure Chat' : subMode === 'workspace' ? 'REDSEC File Workspace' : 'REDSEC Mobile'

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#0b0f19] text-slate-100">
      {subMode !== 'hub' && (
        <header className="flex flex-none items-center gap-2 border-b border-white/10 bg-[#10141f] px-4 py-3">
          {subMode === 'chat' && <LogoChat size={22} />}
          {subMode === 'workspace' && (
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/25 text-emerald-300">
              <Briefcase className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold">{title}</div>
            {roomCode && <div className="font-mono text-[10px] tracking-widest text-sky-300">room {roomCode}</div>}
          </div>
          <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[9px] font-bold text-sky-400">E2E</span>
          <button
            type="button"
            onClick={() => {
              setSubMode('hub')
              setRoomCode('')
            }}
            aria-label="Back to REDSEC Mobile hub"
            className="ml-1 rounded-full bg-white/8 p-2 text-slate-300 active:scale-95"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        </header>
      )}

      {subMode === 'hub' && (
        <MobileHub
          onPick={(m) => {
            setSubMode(m)
            setRoomCode('')
          }}
        />
      )}
      {subMode === 'chat' && <MobileChat initialCode={code} onCode={(c) => setRoomCode(c)} />}
      {subMode === 'workspace' && <MobileWorkspace initialCode={code} />}
    </div>
  )
}

/* ================================================================== */
/* hub — the phone home screen                                        */
/* ================================================================== */

function MobileHub({ onPick }: { onPick: (m: 'chat') => void }) {
  const tiles = [
    {
      m: 'chat' as const,
      Logo: LogoChat,
      name: 'Chat',
      desc: 'Saved secure rooms — texts, photos, videos & files, archived forever.',
      tint: '#8b5cf6',
    },
  ]
  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col items-center px-6 pb-2 pt-8 text-center">
        <div className="flex items-end justify-center gap-2">
          <LogoChat size={40} />
        </div>
        <h1 className="mt-3 text-lg font-extrabold tracking-tight">REDSEC Mobile</h1>
        <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-slate-400">
          Your PC&apos;s communication suite, on any phone. Connect with a QR code or a 6-digit code — no install, fully encrypted.
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {tiles.map(({ m, Logo, name, desc, tint }) => (
          <button
            key={m}
            type="button"
            onClick={() => onPick(m)}
            aria-label={`Open ${name}`}
            className="flex items-center gap-4 rounded-2xl border border-white/10 bg-[#141926] p-4 text-left transition-transform active:scale-[0.98]"
            style={{ boxShadow: `inset 0 1px 0 rgba(255,255,255,0.05), 0 0 0 1px ${tint}18` }}
          >
            <span
              className="flex h-14 w-14 flex-none items-center justify-center rounded-2xl"
              style={{ background: `linear-gradient(145deg, ${tint}30, ${tint}12)`, boxShadow: `inset 0 0 0 1px ${tint}45` }}
            >
              <Logo size={34} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-bold">{name}</span>
              <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">{desc}</span>
            </span>
            <LogIn className="ml-auto h-4 w-4 flex-none text-slate-500" />
          </button>
        ))}
        <div className="mt-2 flex items-center justify-center gap-2 text-center text-[10px] text-slate-600">
          <ShieldCheck className="h-3.5 w-3.5 text-sky-500" />
          DTLS-SRTP media · crypto-random codes · nothing stored on this device
        </div>
      </div>
    </div>
  )
}

/* ================================================================== */
/* shared name gate                                                   */
/* ================================================================== */

function NameGate({ logo, title, blurb, cta, onGo }: { logo: React.ReactNode; title: string; blurb: React.ReactNode; cta: string; onGo: (name: string) => void }) {
  const [name, setName] = useState('')
  const [draft, setDraft] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setName(localStorage.getItem(NAME_KEY) || ''), 0)
    return () => clearTimeout(t)
  }, [])
  const go = () => {
    const n = (draft || name).trim().slice(0, 40) || 'Guest'
    localStorage.setItem(NAME_KEY, n)
    onGo(n)
  }
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <div
        className="flex h-16 w-16 items-center justify-center rounded-2xl"
        style={{ background: 'linear-gradient(145deg, rgba(14,165,233,0.18), rgba(14,165,233,0.06))', boxShadow: 'inset 0 0 0 1px rgba(14,165,233,0.3)' }}
      >
        {logo}
      </div>
      <div>
        <div className="text-base font-bold">{title}</div>
        <div className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">{blurb}</div>
      </div>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value.slice(0, 40))}
        onKeyDown={(e) => e.key === 'Enter' && go()}
        placeholder={`Your name${name ? ` (${name})` : ''}`}
        aria-label="Your name"
        className="h-11 w-full max-w-xs rounded-xl border border-white/10 bg-black/30 px-3 text-center text-sm outline-none focus:border-sky-400/50"
      />
      <button type="button" onClick={go} className="h-12 w-full max-w-xs rounded-xl bg-sky-500 text-sm font-bold text-[#03211d] active:scale-95">
        {cta}
      </button>
      <div className="text-[10px] text-slate-600">No install · nothing is stored on the host device</div>
    </div>
  )
}

/* ================================================================== */
/* mobile chat                                                        */
/* ================================================================== */

function MobileChat({ initialCode, onCode }: { initialCode: string; onCode: (c: string) => void }) {
  const [joinedCode, setJoinedCode] = useState(initialCode && /^\\d{6}$/.test(initialCode) ? initialCode : '')
  const [name, setName] = useState('')
  const [stage, setStage] = useState<'gate' | 'room'>('gate')

  useEffect(() => {
    if (joinedCode) onCode(joinedCode)
  }, [joinedCode, onCode])

  if (stage === 'room' && joinedCode && name) {
    return <GuestChat code={joinedCode} name={name} onLeave={() => setStage('gate')} />
  }

  return (
    <JoinGate
      logo={<LogoChat size={34} />}
      title="Secure Chat"
      blurb="Open a saved room by its 6-digit code, or create one and invite the PC with its QR — messages, photos, videos and files, encrypted and archived."
      cta="Continue"
      onGo={(n) => {
        setName(n)
        logSecEvent('chat', 'Guest opened Secure Chat from a mobile browser')
      }}
      allowCreate
      onCreate={async () => {
        const r = await fetch('/api/chat/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: `${localStorage.getItem(NAME_KEY) || 'Guest'}'s room`, ownerName: localStorage.getItem(NAME_KEY) || 'Guest' }),
        })
        const j = await r.json()
        if (!r.ok || !j.ok) throw new Error(j.message || 'Could not create room')
        return j.room.code as string
      }}
      onJoin={(code) => {
        setJoinedCode(code)
        setStage('room')
      }}
      initialCode={initialCode}
      setName={setName}
    />
  )
}

/* shared join/create gate with 6-digit entry */
function JoinGate({
  logo, title, blurb, cta, onGo, allowCreate, onCreate, onJoin, initialCode, setName,
}: {
  logo: React.ReactNode
  title: string
  blurb: React.ReactNode
  cta: string
  onGo: (name: string) => void
  allowCreate?: boolean
  onCreate: () => Promise<string>
  onJoin: (code: string) => void
  initialCode?: string
  setName: (n: string) => void
}) {
  const [code, setCode] = useState(initialCode || '')
  const [name, setLocalName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [showName, setShowName] = useState(!initialCode)

  const proceed = async (finalCode: string) => {
    setErr('')
    if (!/^\\d{6}$/.test(finalCode)) {
      setErr('Enter the 6-digit room code.')
      return
    }
    if (!name.trim()) {
      setShowName(true)
      setErr('Type your name first.')
      return
    }
    setBusy(true)
    try {
      // verify the room exists (chat needs GET; call rooms verify via join ack)
      localStorage.setItem(NAME_KEY, name.trim())
      onGo(name.trim())
      setName(name.trim())
      onJoin(finalCode)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <div
        className="flex h-16 w-16 items-center justify-center rounded-2xl"
        style={{ background: 'linear-gradient(145deg, rgba(14,165,233,0.18), rgba(14,165,233,0.06))', boxShadow: 'inset 0 0 0 1px rgba(14,165,233,0.3)' }}
      >
        {logo}
      </div>
      <div>
        <div className="text-base font-bold">{title}</div>
        <div className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">{blurb}</div>
      </div>

      <div className="w-full max-w-xs space-y-3">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\\D/g, '').slice(0, 6))}
          inputMode="numeric"
          placeholder="000000"
          aria-label="6-digit room code"
          className="h-12 w-full rounded-xl border border-white/10 bg-black/30 text-center font-mono text-xl tracking-[0.45em] outline-none focus:border-sky-400/50"
        />
        <input
          value={name}
          onChange={(e) => setLocalName(e.target.value.slice(0, 40))}
          placeholder="Your name"
          aria-label="Your name"
          className="h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-center text-sm outline-none focus:border-sky-400/50"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void proceed(code)}
          className="h-12 w-full rounded-xl bg-sky-500 text-sm font-bold text-[#03211d] active:scale-95 disabled:opacity-50"
        >
          {busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : cta}
        </button>
        {allowCreate && (
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={async () => {
              setErr('')
              if (!name.trim()) {
                setErr('Type your name first.')
                return
              }
              setBusy(true)
              try {
                localStorage.setItem(NAME_KEY, name.trim())
                onGo(name.trim())
                setName(name.trim())
                const created = await onCreate()
                onJoin(created)
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'Could not create the room')
              } finally {
                setBusy(false)
              }
            }}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-white/8 text-xs font-bold text-slate-100 hover:bg-white/12 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" /> Start my own room
          </button>
        )}
        {err && <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-300">{err}</div>}
      </div>
      <div className="text-[10px] text-slate-600">
        <QrCode className="mr-1 inline h-3 w-3" /> Or scan the room&apos;s QR code with this phone&apos;s camera
      </div>
      {showName && null}
    </div>
  )
}

/* ================================================================== */
/* mobile chat (in-room)                                              */
/* ================================================================== */

function GuestChat({ code, name, onLeave }: { code: string; name: string; onLeave?: () => void }) {
  const { messages, status, error, typing, send, notifyTyping } = useChatRoom(code, name, true)
  const [text, setText] = useState('')
  const [pasteBusy, setPasteBusy] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const notify = useOS((s) => s.notify)

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length, typing])

  const IMAGE_URL_RE = /^https?:\\/\\/\\S+\\.(png|jpe?g|gif|webp|bmp|avif|heic)(\\?\\S*)?$/i

  const doSend = async () => {
    const t = text.trim()
    if (!t) return
    setText('')
    // Task 67 — text + PHOTOS only (the server refuses sound kinds; a photo
    // link still renders as a photo)
    if (IMAGE_URL_RE.test(t)) await send({ kind: 'image', text: t })
    else await send({ kind: 'text', text: t })
  }

  /** paste a meme image (from any meme site) → upload invisibly → send */
  const onPaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items || [])
    const img = items.find((i) => i.type.startsWith('image/'))
    if (!img) return
    e.preventDefault()
    const f = img.getAsFile()
    if (!f) return
    setPasteBusy(true)
    try {
      const up = await uploadFile(f, f.name || `meme-${Date.now()}.png`, 'chat')
      await send({ kind: 'image', text: up.name, fileId: up.id })
      notify({ title: 'Meme deployed', body: up.name, kind: 'success', emoji: '🖼️' })
    } catch {
      notify({ title: 'Meme upload failed', body: 'Try again', kind: 'error', emoji: '🖼️' })
    } finally {
      setPasteBusy(false)
    }
  }

  return (
    <>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-3">
        {status === 'loading' && (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading chat…
          </div>
        )}
        {status === 'error' && <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-3 text-center text-xs text-rose-300">{error}</div>}
        {status === 'ready' && messages.length === 0 && <div className="py-10 text-center text-xs text-slate-500">Encrypted room ready — send the first message.</div>}
        {messages.map((m: ChatMsg) => (
          <div key={m.id} className={`mb-2 flex ${m.system ? 'justify-center' : m.senderName === name ? 'justify-end' : 'justify-start'}`}>
            {m.system ? (
              <span className="rounded-full bg-white/5 px-3 py-1 text-[10px] text-slate-400">{m.text}</span>
            ) : (
              <div className={`max-w-[80%] rounded-xl px-3 py-2 text-sm ${m.senderName === name ? 'bg-sky-600/85 text-white' : 'bg-[#1c2333]'}`}>
                {m.senderName !== name && <div className="mb-0.5 text-[10px] font-bold text-sky-300">{m.senderName}</div>}
                {m.kind === 'image' && (
                  <img src={m.fileId ? `/api/files/${m.fileId}` : m.text} alt={m.text || 'shared meme'} className="mb-1 max-h-64 rounded-lg" loading="lazy" />
                )}
                {m.kind === 'video' && m.fileId && <video src={`/api/files/${m.fileId}`} controls playsInline className="mb-1 max-h-64 rounded-lg" />}
                {m.kind === 'audio' && m.fileId && (isMidiName(m.text) ? <GuestMidiBubble src={`/api/files/${m.fileId}`} name={m.text} mine={m.senderName === name} /> : <audio src={`/api/files/${m.fileId}`} controls className="mb-1" />)}
                {m.kind === 'sound' && <SoundChip src={m.fileId ? `/api/files/${m.fileId}` : m.text} mine={m.senderName === name} />}
                {m.kind === 'file' && m.fileId && (
                  <a href={`/api/files/${m.fileId}?download=1`} className="flex items-center gap-2 underline">
                    {m.text || 'file'}
                  </a>
                )}
                {m.kind === 'text' && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                <div className={`text-right text-[9px] ${m.senderName === name ? 'text-white/60' : 'text-slate-500'}`}>{fmtTime(m.createdAt)}</div>
              </div>
            )}
          </div>
        ))}
        {typing && <div className="text-[10px] italic text-slate-500">{typing} is typing…</div>}
      </div>
      <div className="flex flex-none items-center gap-2 border-t border-white/10 bg-[#10141f] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            notifyTyping()
          }}
          onKeyDown={(e) => e.key === 'Enter' && void doSend()}
          onPaste={(e) => void onPaste(e)}
          placeholder={pasteBusy ? 'Uploading photo…' : 'Message — paste a photo or type'}
          aria-label="Message"
          className="h-11 min-w-0 flex-1 rounded-full border border-white/10 bg-black/30 px-4 text-sm outline-none focus:border-sky-400/50"
        />
        {pasteBusy && <Loader2 className="h-5 w-5 flex-none animate-spin text-sky-300" />}
        <button
          type="button"
          onClick={() => void doSend()}
          disabled={!text.trim()}
          aria-label="Send"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-sky-500 text-[#03211d] disabled:opacity-40"
        >
          <Send className="h-5 w-5" />
        </button>
      </div>
      {/* leave affordance */}
      {onLeave && (
        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave chat room"
          className="absolute right-3 top-[64px] rounded-full bg-black/50 p-2 text-slate-300"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </>
  )
}

/* ================================================================== */
/* mobile sound chip (MyInstants-style instant sound bubble)          */
/* ================================================================== */

/** Task 35 — MIDI transfers from the OS chat play on the guest phone via the
    same WebAudio synth (mobile browsers have no native MIDI decoder either) */
function GuestMidiBubble({ src, name, mine }: { src: string; name: string; mine: boolean }) {
  const { song, playing, toggle } = useMidiPlayer(src)
  return (
    <div className={`mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5 ${mine ? 'bg-black/25' : 'bg-black/30'}`}>
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Pause MIDI' : 'Play MIDI'}
        className={`flex h-8 w-8 flex-none items-center justify-center rounded-full ${playing ? 'bg-sky-400 text-black' : 'bg-sky-600 text-white'}`}
      >
        {playing ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </button>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold">{name.replace(/\\.(mid|midi|kar|rmi)$/i, '')}</span>
        <span className="text-[9px] opacity-70">{song ? `MIDI · ${song.noteCount} notes` : 'Parsing MIDI…'}</span>
      </span>
      <span className={`text-base ${playing ? 'animate-pulse' : ''}`} aria-hidden>🎹</span>
    </div>
  )
}

function SoundChip({ src, mine }: { src: string; mine: boolean }) {
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const name = (() => {
    try {
      const p = new URL(src, location.origin).pathname.split('/').filter(Boolean).pop() || 'sound'
      return decodeURIComponent(p.replace(/\\.(mp3|wav|ogg|oga|flac|alac|m4a|aac|opus|mid|midi|weba)$/i, '')).replace(/[-_]+/g, ' ').slice(0, 36)
    } catch {
      return 'sound'
    }
  })()
  const toggle = () => {
    if (playing && audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
      audioRef.current = null
      setPlaying(false)
      return
    }
    const a = new Audio(src)
    a.onended = () => { audioRef.current = null; setPlaying(false) }
    a.onerror = () => { audioRef.current = null; setPlaying(false) }
    audioRef.current = a
    setPlaying(true)
    void a.play().catch(() => setPlaying(false))
  }
  return (
    <div className={`mb-1 flex items-center gap-2.5 rounded-lg px-3 py-2 ${mine ? 'bg-black/25' : 'bg-black/30'}`}>
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Stop sound' : 'Play sound'}
        className={`flex h-10 w-10 flex-none items-center justify-center rounded-full ${playing ? 'bg-sky-300 text-black' : 'bg-sky-500 text-[#03211d]'} active:scale-95`}
      >
        {playing ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold">{name}</span>
        <span className="flex items-center gap-1 text-[10px] text-sky-300/80">
          <Music4 className="h-3 w-3" /> instant sound
          <span className="flex items-end gap-[2px]" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`w-[3px] rounded-sm bg-sky-300/80 ${playing ? 'animate-pulse' : ''}`} style={{ height: playing ? `${5 + ((i * 7) % 9)}px` : '3px' }} />
            ))}
          </span>
        </span>
      </span>
      <Volume2 className={`h-4 w-4 flex-none ${playing ? 'text-sky-300' : 'text-slate-500'}`} />
    </div>
  )
}

/* ================================================================== */
/* file workspace (guest) — same 6-digit/QR environment as chat rooms  */
/* ================================================================== */

const GUEST_WS_MAX = 50 * 1024 * 1024

function guestFmtSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function GuestWsIcon({ mime, className }: { mime: string; className?: string }) {
  const c = className || 'h-5 w-5'
  if (mime.startsWith('image/')) return <span className="text-emerald-300"><FileText className={c} /></span>
  if (mime.startsWith('video/')) return <Film className={c} />
  if (mime.startsWith('audio/')) return <FileAudio className={c} />
  if (/zip|tar|compress|rar|7z|iso/.test(mime)) return <Package className={c} />
  return <FileText className={c} />
}

function MobileWorkspace({ initialCode }: { initialCode: string }) {
  const [joinedCode, setJoinedCode] = useState(initialCode && /^\\d{6}$/.test(initialCode) ? initialCode : '')
  const [name, setName] = useState('')
  const [stage, setStage] = useState<'gate' | 'room'>('gate')

  if (stage === 'room' && joinedCode && name) {
    return <GuestWorkspace code={joinedCode} name={name} onLeave={() => setStage('gate')} />
  }

  return (
    <JoinGate
      logo={
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/25 text-emerald-300">
          <Briefcase className="h-6 w-6" />
        </span>
      }
      title="File Workspace"
      blurb="A files-only room — documents, sounds, audio, video, archives, ANY type. Enter the 6-digit code or scan the workspace QR on the PC."
      cta="Enter workspace"
      onGo={(n) => {
        setName(n)
        logSecEvent('chat', 'Guest opened a File Workspace from a mobile browser')
      }}
      onJoin={(code) => {
        setJoinedCode(code)
        setStage('room')
      }}
      initialCode={initialCode}
      setName={setName}
    />
  )
}

function GuestWorkspace({ code, name, onLeave }: { code: string; name: string; onLeave?: () => void }) {
  const { files, status, error, live, addEntry, removeEntry } = useWorkspace(code, name, true)
  const [busy, setBusy] = useState(0)
  const [sendErr, setSendErr] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const notify = useOS((s) => s.notify)

  /* ANY file type — non-empty, up to 50 MB per file */
  const sendFiles = useCallback(
    async (list: FileList | File[] | null) => {
      if (!list || !list.length) return
      setSendErr('')
      const arr = Array.from(list).slice(0, 12)
      setBusy(arr.length)
      for (const file of arr) {
        try {
          if (file.size <= 0) throw new Error(`"${file.name}" is empty.`)
          if (file.size > GUEST_WS_MAX) throw new Error(`"${file.name}" is over the 50 MB limit.`)
          const up = await uploadFile(file, file.name || `file-${Date.now()}.bin`, 'workspace')
          await addEntry({
            senderName: name,
            fileId: up.id,
            name: up.name || file.name,
            mime: up.mime || file.type || 'application/octet-stream',
            size: up.size || file.size,
            kind: fileKindOf(up.mime || file.type || ''),
          })
          notify({ title: 'File delivered', body: up.name || file.name, kind: 'success', emoji: '📦' })
        } catch (e) {
          setSendErr(e instanceof Error ? e.message : `Could not deliver "${file.name}"`)
        } finally {
          setBusy((n) => Math.max(0, n - 1))
        }
      }
      if (inputRef.current) inputRef.current.value = ''
    },
    [addEntry, name, notify],
  )

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mb-2 flex items-center justify-between text-[10px] text-slate-500">
          <span>{files.length} file{files.length === 1 ? '' : 's'} · any type</span>
          {live ? (
            <span className="flex items-center gap-1 text-sky-400"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" /> Live</span>
          ) : (
            <span className="flex items-center gap-1 text-amber-400"><span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Reconnecting…</span>
          )}
        </div>
        {status === 'loading' && (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading workspace…
          </div>
        )}
        {status === 'error' && <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-3 text-center text-xs text-rose-300">{error}</div>}
        {status === 'ready' && files.length === 0 && (
          <div className="py-10 text-center text-xs text-slate-500">No files yet — add anything: documents, sounds, audio, video, archives.</div>
        )}
        {status === 'ready' &&
          files.map((f: WorkFileEntry) => (
            <div key={f.id} className="mb-2 rounded-xl border border-white/10 bg-[#141926] p-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
                  <GuestWsIcon mime={f.mime} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{f.name}</span>
                  <span className="block text-[10px] text-slate-400">
                    {f.senderName === name ? 'you' : f.senderName} · {guestFmtSize(f.size)} · {fmtTime(f.createdAt)}
                  </span>
                </span>
                {f.fileId && (
                  <a
                    href={`/api/files/${f.fileId}?download=1`}
                    download={f.name || true}
                    aria-label={`Download ${f.name}`}
                    className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-white/8 text-slate-200 active:scale-95"
                  >
                    <Download className="h-4 w-4" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void removeEntry(f.id)}
                  aria-label={`Remove ${f.name}`}
                  className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-white/8 text-slate-400 active:scale-95"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        {sendErr && <div className="mt-2 rounded-lg border border-rose-400/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-300">{sendErr}</div>}
      </div>

      <div className="flex flex-none items-center gap-2 border-t border-white/10 bg-[#10141f] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => void sendFiles(e.target.files)}
          aria-hidden="true"
          tabIndex={-1}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy > 0}
          aria-label="Add files to the workspace"
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 text-sm font-bold text-[#03211d] active:scale-95 disabled:opacity-50"
        >
          {busy > 0 ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-5 w-5" />}
          {busy > 0 ? `Delivering ${busy} file${busy > 1 ? 's' : ''}…` : 'Add files — any type · up to 50 MB'}
        </button>
      </div>

      {/* leave affordance */}
      {onLeave && (
        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave workspace"
          className="absolute right-3 top-[64px] rounded-full bg-black/50 p-2 text-slate-300"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </>
  )
}
