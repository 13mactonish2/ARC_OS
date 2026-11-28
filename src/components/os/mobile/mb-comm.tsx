// REDSEC 5.0 — Task 16/18, mobile communication apps for the RedSec Mobile VM.
// Hub (RedSec Hub) + Chat — mobile-native UIs wired to the exact same stores &
// APIs the PC apps use (redsec5.chat.*, /api/chat) so nothing is duplicated.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Inbox as InboxIcon, Send, Plus, Hash, RefreshCw, Play, Square, Users, Image as ImageIcon, Loader2,
} from 'lucide-react'
import { useChatRoom, type ChatMsg } from '@/lib/os/useChatRoom'
import { localCode, uploadFile, fmtTime } from '@/lib/os/comm'
import {
  phoneLoadEvents, phoneLoadSync, phoneLoadPrefs, phoneSavePrefs, type PhoneEvent,
} from '@/lib/os/mobilelink'
import { MbBar, MbEmpty, useMb, timeAgo, hslOf } from './mb-shared'

/* ================================================================== */
/* RedSec Hub — the unified inbox (phone events + PC sync + chat)  */
/* ================================================================== */

export function MbHub() {
  const { accent, owner, pcLinked } = useMb()
  const [events, setEvents] = useState<PhoneEvent[]>([])
  const [sync, setSync] = useState(phoneLoadSync())
  const [filter, setFilter] = useState<'all' | 'chat' | 'system'>('all')
  const [prefs, setPrefs] = useState(phoneLoadPrefs())

  const refresh = useCallback(() => {
    setEvents(phoneLoadEvents())
    setSync(phoneLoadSync())
    setPrefs(phoneLoadPrefs())
  }, [])

  useEffect(() => {
    const t0 = setTimeout(refresh, 0)
    const t = setInterval(refresh, 4000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [refresh])

  // merge PC-synced notifications into the feed (marked "from PC")
  const rows = useMemo(() => {
    const list: Array<{ id: string; icon: string; title: string; body: string; at: number; kind: PhoneEvent['kind']; fromPc?: boolean }> = []
    for (const ev of events) {
      list.push({ id: ev.id, icon: '', title: ev.title, body: ev.body || '', at: ev.at, kind: ev.kind })
    }
    if (sync) {
      for (const n of sync.notifs || []) {
        const kind: PhoneEvent['kind'] = n.app === 'chat' ? 'chat' : 'system'
        list.push({ id: `pc_${n.id}`, icon: '', title: n.title, body: n.body || '', at: n.at, kind, fromPc: true })
      }
      for (const r of (sync.chat?.rooms || []).slice(0, 6)) {
        list.push({
          id: `pc_chat_${r.code}_${r.lastAt}`, icon: '', title: r.name || `Room ${r.code}`,
          body: `Chat room ${r.code} — mirrored from ${owner || 'PC'}`, at: r.lastAt || sync.at, kind: 'chat', fromPc: true,
        })
      }
    }
    return list.sort((a, b) => b.at - a.at).slice(0, 80)
  }, [events, sync, owner])

  const unread = rows.filter((r) => r.at > (prefs.hubReadAt || 0)).length
  const shown = filter === 'all' ? rows : rows.filter((r) => r.kind === filter)

  const markRead = () => {
    const p = { ...prefs, hubReadAt: Date.now() }
    phoneSavePrefs(p)
    setPrefs(p)
  }

  const kindColor: Record<PhoneEvent['kind'], string> = {
    chat: '#8b5cf6', mail: '#f59e0b', call: '#0ea5e9', system: accent, // mail/call kept for legacy events
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar
        title="RedSec Hub"
        subtitle={`${unread} unread · ${pcLinked ? `linked with ${owner || 'PC'}` : 'not linked'}`}
        right={
          <button
            type="button"
            onClick={markRead}
            className="rounded-full px-2.5 py-1 text-[10px] font-semibold active:scale-95"
            style={{ color: 'var(--mb-accent)' }}
          >
            Mark read
          </button>
        }
      />
      <div className="flex flex-none gap-1.5 overflow-x-auto px-3 py-2">
        {(['all', 'chat', 'system'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className="rounded-full px-3 py-1 text-[10px] font-semibold capitalize transition-all"
            style={{
              background: filter === f ? 'var(--mb-accent)' : 'var(--mb-card)',
              color: filter === f ? '#fff' : 'var(--mb-dim)',
            }}
          >
            {f}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {shown.length === 0 ? (
          <MbEmpty
            icon={<InboxIcon className="h-8 w-8" style={{ color: 'var(--mb-dim)' }} />}
            text="Your Hub is empty. Open Chat — or enter this device with the QR or 6-digit code in Mobile Link on the PC and the Hub fills up automatically."
          />
        ) : (
          shown.map((r) => (
            <div
              key={r.id}
              className="mb-1.5 flex items-start gap-2.5 rounded-xl px-3 py-2.5"
              style={{
                background: 'var(--mb-card)',
                borderLeft: `3px solid ${kindColor[r.kind]}`,
              }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[12px] font-semibold" style={{ color: 'var(--mb-text)' }}>{r.title}</span>
                  {r.fromPc && (
                    <span className="flex-none rounded-full bg-white/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide" style={{ color: 'var(--mb-dim)' }}>
                      PC
                    </span>
                  )}
                  {r.at > (prefs.hubReadAt || 0) && (
                    <span className="ml-auto h-1.5 w-1.5 flex-none rounded-full" style={{ background: 'var(--mb-accent)' }} />
                  )}
                </div>
                {r.body && (
                  <div className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug" style={{ color: 'var(--mb-dim)' }}>{r.body}</div>
                )}
                <div className="mt-1 text-[9px] uppercase tracking-wider" style={{ color: 'var(--mb-dim)', opacity: 0.7 }}>
                  {r.kind} · {timeAgo(r.at)}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

/* ================================================================== */
/* Chat — same rooms, same server, mobile bubbles                      */
/* ================================================================== */

interface SavedRoom { code: string; name: string; lastAt: number }
const ROOMS_KEY = 'redsec5.chat.rooms.v1'
const NAME_KEY = 'redsec5.chat.name.v1'

function loadRooms(): SavedRoom[] {
  try {
    const arr = JSON.parse(localStorage.getItem(ROOMS_KEY) || '[]') as SavedRoom[]
    return Array.isArray(arr) ? arr.slice(0, 30) : []
  } catch {
    return []
  }
}
function saveRooms(rooms: SavedRoom[]) {
  try {
    localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms.slice(0, 30)))
  } catch { /* best effort */ }
}

const IMAGE_URL_RE = /^https?:\/\/\S+\.(png|jpe?g|gif|webp|bmp|avif)(\?\S*)?$/i

export function MbChat() {
  const { accent, hubEvent } = useMb()
  const [myName, setMyName] = useState('Me')
  const [rooms, setRooms] = useState<SavedRoom[]>([])
  const [active, setActive] = useState<SavedRoom | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [creating, setCreating] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    try { setMyName(localStorage.getItem(NAME_KEY) || 'Me') } catch { /* noop */ }
    setRooms(loadRooms())
  }, [])

  const persistRooms = useCallback((next: SavedRoom[]) => {
    setRooms(next)
    saveRooms(next)
  }, [])

  const createRoom = async () => {
    setErr('')
    setCreating(true)
    try {
      localStorage.setItem(NAME_KEY, myName)
      const r = await fetch('/api/chat/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `${myName}'s room`, ownerName: myName }),
      })
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.message || 'Could not create room')
      const room: SavedRoom = { code: j.room.code, name: j.room.name, lastAt: Date.now() }
      persistRooms([room, ...loadRooms().filter((x) => x.code !== room.code)])
      setActive(room)
      hubEvent({ title: room.name, body: `Room ${room.code} created`, kind: 'chat' })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not create room')
    } finally {
      setCreating(false)
    }
  }

  const joinRoom = () => {
    const code = joinCode.replace(/\D/g, '').slice(0, 6)
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit room code.')
    const room: SavedRoom = { code, name: `Room ${code}`, lastAt: Date.now() }
    persistRooms([room, ...loadRooms().filter((x) => x.code !== code)])
    setActive(room)
    setJoinCode('')
    setErr('')
  }

  if (active) {
    return <MbChatRoom room={active} myName={myName} onBack={() => { setActive(null); setRooms(loadRooms()) }} onName={(n) => { setMyName(n); try { localStorage.setItem(NAME_KEY, n) } catch { /* noop */ } }} />
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Text ER" subtitle={`${rooms.length} saved room(s) · same keys as PC`} />
      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="mb-3 rounded-2xl p-3" style={{ background: 'var(--mb-card)' }}>
          <div className="text-[11px] font-semibold" style={{ color: 'var(--mb-text)' }}>New secure room</div>
          <button
            type="button"
            onClick={createRoom}
            disabled={creating}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-[12px] font-bold text-white active:scale-[0.98] disabled:opacity-60"
            style={{ background: accent }}
          >
            {creating ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Create room
          </button>
          <div className="mt-2 flex gap-2">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit code"
              inputMode="numeric"
              className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-[12px] outline-none"
              style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)' }}
            />
            <button
              type="button"
              onClick={joinRoom}
              className="flex items-center gap-1 rounded-xl px-3 text-[11px] font-bold active:scale-95"
              style={{ background: 'color-mix(in srgb, var(--mb-accent) 18%, transparent)', color: 'var(--mb-accent)' }}
            >
              <Hash className="h-3.5 w-3.5" /> Join
            </button>
          </div>
          {err && <div className="mt-2 text-[10px]" style={{ color: '#f87171' }}>{err}</div>}
        </div>

        {rooms.length === 0 ? (
          <MbEmpty text="No rooms yet. Create one here or open one on your PC — the list is shared through the same store." />
        ) : (
          rooms.map((r) => (
            <button
              key={r.code}
              type="button"
              onClick={() => setActive(r)}
              className="mb-1.5 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left active:scale-[0.99]"
              style={{ background: 'var(--mb-card)' }}
            >
              <div className="flex h-9 w-9 flex-none items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: `hsl(${hslOf(r.name || r.code)} 55% 42%)` }}>
                {(r.name || r.code).slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-semibold" style={{ color: 'var(--mb-text)' }}>{r.name || `Room ${r.code}`}</div>
                <div className="text-[10px]" style={{ color: 'var(--mb-dim)' }}>code {r.code} · {timeAgo(r.lastAt)}</div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  )
}

function MbChatRoom({ room, myName, onBack, onName }: { room: SavedRoom; myName: string; onBack: () => void; onName: (n: string) => void }) {
  const { accent, hubEvent } = useMb()
  const { messages, status, peers, typing, send } = useChatRoom(room.code, myName)
  const [text, setText] = useState('')
  const [nameEdit, setNameEdit] = useState(myName)
  const [editingName, setEditingName] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages.length])

  const sendText = async () => {
    const t = text.trim()
    if (!t) return
    setText('')
    // Task 67 — chat sends text + PHOTOS only: a photo LINK still renders as
    // a photo, but sound links stay plain text (the server refuses sound kinds).
    const kind: ChatMsg['kind'] = IMAGE_URL_RE.test(t) ? 'image' : 'text'
    await send({ kind, text: t })
    hubEvent({ title: room.name || `Room ${room.code}`, body: t.slice(0, 60), kind: 'chat' })
  }

  /* Task 67 — photo-only uploads from the phone (no videos / sounds) */
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoErr, setPhotoErr] = useState('')
  const sendPhoto = async (list: FileList | null) => {
    if (!list || !list.length) return
    setPhotoErr('')
    setPhotoBusy(true)
    for (const file of Array.from(list).slice(0, 6)) {
      try {
        if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
          throw new Error('Photos only — videos and sounds are not allowed.')
        }
        if (file.size > 10 * 1024 * 1024) throw new Error('Photo is too large — 10 MB max.')
        const f = await uploadFile(file, file.name || `photo-${Date.now()}.png`, 'chat')
        await send({ kind: 'image', text: f.name, fileId: f.id })
        hubEvent({ title: room.name || `Room ${room.code}`, body: `📷 ${f.name}`, kind: 'chat' })
      } catch (e) {
        setPhotoErr(e instanceof Error ? e.message : 'Photo failed to send')
      }
    }
    setPhotoBusy(false)
    if (photoInputRef.current) photoInputRef.current.value = ''
  }

  const playSound = (url: string) => {
    try {
      if (playing === url) { audioRef.current?.pause(); setPlaying(null); return }
      audioRef.current?.pause()
      const a = new Audio(url)
      audioRef.current = a
      a.onended = () => setPlaying(null)
      void a.play()
      setPlaying(url)
    } catch { /* autoplay best effort */ }
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar
        title={room.name || `Room ${room.code}`}
        subtitle={`${peers.length + 1} online · room ${room.code}`}
        onBack={onBack}
        right={
          editingName ? (
            <button
              type="button"
              onClick={() => { const n = nameEdit.trim().slice(0, 24) || 'Me'; onName(n); setEditingName(false) }}
              className="rounded-full px-2.5 py-1 text-[10px] font-bold"
              style={{ color: 'var(--mb-accent)' }}
            >
              Save
            </button>
          ) : (
            <button type="button" onClick={() => { setNameEdit(myName); setEditingName(true) }} className="rounded-full px-2.5 py-1 text-[10px] font-semibold" style={{ color: 'var(--mb-dim)' }}>
              {myName}
            </button>
          )
        }
      />
      {editingName && (
        <input
          autoFocus
          value={nameEdit}
          onChange={(e) => setNameEdit(e.target.value)}
          placeholder="Your display name"
          className="mx-3 mt-2 rounded-xl border px-3 py-2 text-[12px] outline-none"
          style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)' }}
        />
      )}
      <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {status === 'loading' && <div className="text-center text-[10px]" style={{ color: 'var(--mb-dim)' }}>Loading history…</div>}
        {messages.map((m) => {
          const mine = m.senderName === myName
          const hue = hslOf(m.senderName)
          if (mine) {
            return (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[78%] rounded-2xl rounded-br-md px-3 py-2 text-[12px] leading-snug text-white" style={{ background: accent, opacity: m.pending ? 0.6 : 1 }}>
                  <MsgBody m={m} playing={playing} onPlay={playSound} />
                  <div className="mt-0.5 text-right text-[8.5px] text-white/70">{fmtTime(m.createdAt)}</div>
                </div>
              </div>
            )
          }
          return (
            <div key={m.id} className="flex items-end gap-1.5">
              <div className="flex h-6 w-6 flex-none items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ background: `hsl(${hue} 55% 40%)` }}>
                {m.senderName.slice(0, 1).toUpperCase()}
              </div>
              <div className="max-w-[78%] rounded-2xl rounded-bl-md px-3 py-2" style={{ background: 'var(--mb-card)' }}>
                <div className="text-[9px] font-bold uppercase tracking-wide" style={{ color: `hsl(${hue} 70% 62%)` }}>{m.senderName}</div>
                <div className="text-[12px] leading-snug" style={{ color: 'var(--mb-text)' }}>
                  <MsgBody m={m} playing={playing} onPlay={playSound} />
                </div>
                <div className="mt-0.5 text-right text-[8.5px]" style={{ color: 'var(--mb-dim)' }}>{fmtTime(m.createdAt)}</div>
              </div>
            </div>
          )
        })}
        {typing && <div className="text-[10px] italic" style={{ color: 'var(--mb-dim)' }}>{typing} is typing…</div>}
      </div>
      {photoErr && (
        <div className="mx-3 mb-1 rounded-lg bg-rose-950/60 px-2.5 py-1 text-[10px] text-rose-300">{photoErr}</div>
      )}
      <div className="flex flex-none items-center gap-2 border-t px-2.5 py-2" style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 10%, transparent)' }}>
        <input
          ref={photoInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif,image/heic,image/heif,image/tiff"
          className="hidden"
          onChange={(e) => void sendPhoto(e.target.files)}
          aria-hidden="true"
          tabIndex={-1}
        />
        <button
          type="button"
          onClick={() => photoInputRef.current?.click()}
          aria-label="Send a photo"
          title="Send a photo (photos only)"
          className="flex h-9 w-9 flex-none items-center justify-center rounded-full active:scale-95"
          style={{ background: 'color-mix(in srgb, var(--mb-text) 12%, transparent)', color: 'var(--mb-text)' }}
        >
          {photoBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void sendText()}
          placeholder="Message or paste a photo link…"
          className="min-w-0 flex-1 rounded-full border px-3.5 py-2 text-[12px] outline-none"
          style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)' }}
        />
        <button
          type="button"
          onClick={() => void sendText()}
          aria-label="Send"
          className="flex h-9 w-9 flex-none items-center justify-center rounded-full text-white active:scale-95"
          style={{ background: accent }}
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

function MsgBody({ m, playing, onPlay }: { m: ChatMsg; playing: string | null; onPlay: (u: string) => void }) {
  if (m.kind === 'image' && (m.text || m.fileId)) {
    const src = m.fileId ? `/api/files/${m.fileId}` : m.text
    return <img src={src} alt="shared photo" className="max-h-40 rounded-lg object-cover" loading="lazy" />
  }
  if (m.kind === 'sound' && m.text) {
    const on = playing === m.text
    return (
      <button type="button" onClick={() => onPlay(m.text)} className="flex items-center gap-2 rounded-full bg-black/25 px-3 py-1.5 text-[11px] font-semibold text-white">
        {on ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
        <span className="flex items-end gap-0.5">
          <i className="inline-block h-2 w-0.5 bg-white/80" /><i className="inline-block h-3 w-0.5 bg-white/80" /><i className="inline-block h-1.5 w-0.5 bg-white/80" />
        </span>
        sound
      </button>
    )
  }
  return <span className="whitespace-pre-wrap break-words">{m.text}</span>
}
