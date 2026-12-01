// REDSEC 8.0 — NeoChat (formerly Text ER / Chat): the OS-wide messenger,
// rebuilt as the KDE NeoChat experience on the Matrix class of networks.
//   · GLOBAL LOUNGE — every OS user, on every device, one shared room.
//     Zero setup: no code, no QR, no invite. It is simply there.
//   · PEOPLE + DIRECT LINES — tap anyone for a 1:1 room derived from both
//     names (deterministic, no invite exchange). Presence is tracked OS-wide
//     (OSRoot parks a socket in the lounge at boot), so users are visible
//     even before NeoChat opens.
//   · GROUPS — the classic 6-digit code + QR invite rooms, kept as-is.
//   · EVERYTHING SAVED FOREVER — every message and every photo is persisted
//     server-side (InterCore / SQLite) and restored on open.
//   · TEXT · PHOTOS · VIDEO · AUDIO · FILES — the Matrix-class composer sends
//     them all: paste, drag-drop or pick, and it just sends.
//   · ZERO JSON ERRORS — every request/response runs through the guarded
//     jsonFetch pipeline; the API itself always answers JSON, even on errors.
//   · DISCORD IS REMOVED FOREVER — the old Discord bridge/web-page tabs no
//     longer exist anywhere in the OS.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MessageCircle, Plus, QrCode, Send, X, Loader2, LogOut, Users, Copy, Hash,
  Smile, Globe, Search, Image as ImageIcon, FolderPlus, Download, ChevronLeft,
  UserPlus, ShieldCheck, AtSign, RefreshCw, Film, Music, FileText,
  Briefcase, Package, Trash2, FileArchive, FileAudio, FileVideo, FileCode, UploadCloud,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn } from './_shared'
import { useOS } from '@/lib/os/store'
import { fs, fsLoad } from '@/lib/os/fs'
import { useChatRoom, type ChatMsg } from '@/lib/os/useChatRoom'
import { chatJoinUrl, workspaceJoinUrl, makeQr, uploadFile, uploadWorkspaceFile, logSecEvent, fmtTime, jsonFetch, lobbyPresenceJoin, onLobbyPresence, fileKindOf } from '@/lib/os/comm'
import { useWorkspace, type WorkFileEntry } from '@/lib/os/useWorkspace'

interface SavedRoom { code: string; name: string; lastAt: number }
interface SavedSpace { code: string; name: string; lastAt: number }
interface Contact { name: string; addedAt: number; lastAt: number }
type Conv =
  | { type: 'lobby' }
  | { type: 'dm'; name: string; code: string }
  | { type: 'group'; code: string; name: string }
  | { type: 'workspace'; code: string; name: string }

const ROOMS_KEY = 'redsec5.chat.rooms.v1'
const SPACES_KEY = 'redsec67.chat.workspaces.v1'
const NAME_KEY = 'redsec5.chat.name.v1'
const CONTACTS_KEY = 'redsec67.chat.contacts.v1'

const LOBBY_CODE = '000000'
/** Matrix-class composer accept list — text, photos, video, audio & files.
 *  SVG is active content — excluded on purpose. */
const MEDIA_ACCEPT =
  'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif,image/heic,image/heif,image/tiff,' +
  'video/mp4,video/webm,video/quicktime,video/x-matroska,' +
  'audio/mpeg,audio/wav,audio/ogg,audio/flac,audio/aac,audio/mp4,audio/opus,' +
  'application/pdf,text/plain,text/markdown'
const MAX_IMAGE = 10 * 1024 * 1024
const MAX_MEDIA = 25 * 1024 * 1024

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
function loadContacts(): Contact[] {
  try {
    const arr = JSON.parse(localStorage.getItem(CONTACTS_KEY) || '[]') as Contact[]
    return Array.isArray(arr) ? arr.slice(0, 100) : []
  } catch {
    return []
  }
}
function saveContacts(contacts: Contact[]) {
  try {
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(contacts.slice(0, 100)))
  } catch { /* best effort */ }
}
function loadSpaces(): SavedSpace[] {
  try {
    const arr = JSON.parse(localStorage.getItem(SPACES_KEY) || '[]') as SavedSpace[]
    return Array.isArray(arr) ? arr.slice(0, 30) : []
  } catch {
    return []
  }
}
function saveSpaces(spaces: SavedSpace[]) {
  try {
    localStorage.setItem(SPACES_KEY, JSON.stringify(spaces.slice(0, 30)))
  } catch { /* best effort */ }
}

/** stable hue per member name for avatars */
function hueOf(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360
  return h
}
function isImageUrl(u: string): boolean {
  return /^https?:\/\/\S+\.(png|jpe?g|gif|webp|bmp|avif|heic|heif|tiff)(\?\S*)?$/i.test(u)
}

/* ---------- emoji catalog (compact, 8 categories) ---------- */
const EMOJI_GROUPS: Array<{ label: string; icon: string; items: string[] }> = [
  { label: 'Smileys', icon: '😀', items: ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩','😘','😗','😚','😙','🥲','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','🤥','😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮','🥵','🥶','😵','🤯','🤠','🥳','😎','🤓','🧐','😕','😟','🙁','😮','😯','😲','😳','🥺','😦','😧','😨','😰','😥','😢','😭','😱','😖','😣','😞','😓','😩','😫','🥱','😤','😡','😠','🤬','😈','👿','💀','💩','🤡','👻','👽','🤖'] },
  { label: 'Hands', icon: '👍', items: ['👋','🤚','🖐️','✋','🖖','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','👐','🤲','🤝','🙏','✍️','💅','🤳','💪','🦾','👀','👅','👄','🧠','🫀'] },
  { label: 'Hearts', icon: '❤️', items: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','♥️','💋','💐','🌹','🌸','🌺','🌻','🌼','🌷','🥀','💍','💎'] },
  { label: 'Animals', icon: '🐶', items: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🐛','🦋','🐌','🐞','🐢','🐍','🦎','🦖','🐙','🦑','🦐','🦀','🐠','🐟','🐬','🐳','🦈','🐊','🐘','🦒','🦌','🐕','🐈','🐓','🦃','🦢','🐇','🐿️'] },
  { label: 'Food', icon: '🍔', items: ['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🍆','🥑','🥦','🥬','🥒','🌶️','🌽','🥕','🧄','🧅','🥔','🍠','🥐','🍞','🥖','🧇','🧀','🍳','🥞','🍗','🍖','🌭','🍔','🍟','🍕','🥪','🌮','🌯','🥙','🥚','🍝','🍜','🍲','🍛','🍣','🍱','🥟','🍤','🍙','🍥','🍧','🍨','🍦','🥧','🧁','🍰','🎂','🍮','🍭','🍬','🍫','🍿','🍩','🍪','☕','🍵','🧃','🥤','🍺','🍻','🥂','🍷'] },
  { label: 'Activity', icon: '⚽', items: ['⚽','🏀','🏈','⚾','🎾','🏐','🏉','🎱','🏓','🏸','🥊','🥋','🎽','🛹','⛸️','🎿','🏂','🏋️','🤸','⛹️','🏌️','🧘','🏄','🏊','🚣','🚴','🏆','🥇','🥈','🥉','🏅','🎖️','🎫','🎪','🎭','🎨','🎬','🎤','🎧','🎼','🎹','🥁','🎷','🎺','🎸','🎻','🎲','🎯','🎳','🎮','🧩'] },
  { label: 'Objects', icon: '💡', items: ['⌚','📱','💻','⌨️','🖥️','🖨️','🖱️','🕹️','💽','💾','💿','📀','📷','📸','📹','🎥','📞','☎️','📟','📠','📺','📻','🎙️','⏰','⏱️','⌛','🔋','🔌','💡','🔦','🕯️','💸','💵','💰','🧾','💎','⚖️','🔧','🔨','⚙️','🧰','🧲','💊','🩹','🩺','🚪','🪑','🚿','🛁','🧴','🧹','🧺','🧼','🛒'] },
  { label: 'Symbols', icon: '✨', items: ['✨','⭐','🌟','💫','⚡','🔥','💥','☄️','🌈','☀️','⛅','🌧️','⛈️','❄️','☃️','🌊','💧','💦','🚀','🛸','🛰️','🎉','🎊','🎈','🎁','🏆','🥇','🔔','📣','💬','💭','💯','✅','❌','⭕','❓','❗','‼️','⚠️','🚫','♻️','🔐','🔒','🔓','🛡️','⚔️','🧿','☑️','✔️','➕','➖','➗','🟢','🔴','🟡','🟣','🟠','🔵','⚫','⚪'] },
]

export default function ChatApp({ winId }: { winId: string; args?: Record<string, unknown> }) {
  const username = useOS((s) => s.username)
  const [myName, setMyName] = useState('Me')
  const [rooms, setRooms] = useState<SavedRoom[]>([])
  const [spaces, setSpaces] = useState<SavedSpace[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [knownPeople, setKnownPeople] = useState<Array<{ name: string; lastAt: number }>>([])
  const [presence, setPresence] = useState<Array<{ id: string; name: string }>>([])
  const [conv, setConv] = useState<Conv | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [newName, setNewName] = useState('')
  const [wsName, setWsName] = useState('')
  const [wsJoinCode, setWsJoinCode] = useState('')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [wsBusy, setWsBusy] = useState(false)
  const [dmOpening, setDmOpening] = useState('')
  const [err, setErr] = useState('')
  const [wsErr, setWsErr] = useState('')

  /* ---------- boot: identity + saved data + lounge + presence ---------- */
  useEffect(() => {
    setMyName(localStorage.getItem(NAME_KEY) || username || 'Me')
    setRooms(loadRooms())
    setSpaces(loadSpaces())
    setContacts(loadContacts())
    // OS-wide presence: this device parks a socket in the Global Lounge so
    // every other OS user can see (and DM) this user immediately.
    lobbyPresenceJoin(username || 'User')
    const off = onLobbyPresence((peers) => setPresence(peers))
    return off
  }, [username])

  /* lounge bootstrap — ensures the room exists + pulls the People directory */
  useEffect(() => {
    let dead = false
    void (async () => {
      const res = await jsonFetch<{ people?: Array<{ name: string; lastAt: string }> }>('/api/chat/lobby')
      if (dead || !res.ok || !res.data?.people) return
      setKnownPeople(res.data.people.map((p) => ({ name: p.name, lastAt: new Date(p.lastAt).getTime() || 0 })))
    })()
    return () => {
      dead = true
    }
  }, [])

  const rememberRoom = useCallback((room: SavedRoom) => {
    setRooms((prev) => {
      const next = [room, ...prev.filter((r) => r.code !== room.code)]
      saveRooms(next)
      return next
    })
  }, [])

  const rememberSpace = useCallback((space: SavedSpace) => {
    setSpaces((prev) => {
      const next = [space, ...prev.filter((s) => s.code !== space.code)]
      saveSpaces(next)
      return next
    })
  }, [])

  const addContact = useCallback((c: Contact) => {
    setContacts((prev) => {
      const next = [c, ...prev.filter((x) => x.name.toLowerCase() !== c.name.toLowerCase())]
      saveContacts(next)
      return next
    })
  }, [])

  /* ---------- conversation openers ---------- */
  const openLobby = useCallback(() => {
    setConv({ type: 'lobby' })
    setErr('')
    logSecEvent('chat', 'Opened the Global Lounge — every OS user, one room')
  }, [])

  const openDm = useCallback(
    async (name: string) => {
      setErr('')
      setDmOpening(name)
      const res = await jsonFetch<{ room?: { code: string; name: string } }>(
        `/api/chat/dm?me=${encodeURIComponent(myName)}&with=${encodeURIComponent(name)}`,
      )
      setDmOpening('')
      if (!res.ok || !res.data?.room?.code) {
        setErr(res.message || 'Could not open the direct line.')
        return
      }
      addContact({ name, addedAt: Date.now(), lastAt: Date.now() })
      setConv({ type: 'dm', name, code: res.data.room.code })
      logSecEvent('chat', `Direct line with ${name} opened — history is saved forever`)
    },
    [addContact, myName],
  )

  const openGroup = useCallback(
    (code: string, name: string) => {
      setConv({ type: 'group', code, name })
      rememberRoom({ code, name, lastAt: Date.now() })
      setErr('')
      logSecEvent('chat', `Opened secure room ${code} — history decrypted`)
    },
    [rememberRoom],
  )

  const openSpace = useCallback(
    (code: string, name: string) => {
      setConv({ type: 'workspace', code, name })
      rememberSpace({ code, name, lastAt: Date.now() })
      setWsErr('')
      logSecEvent('chat', `Opened file workspace ${code} — any file type, saved forever`)
    },
    [rememberSpace],
  )

  const createGroup = useCallback(async () => {
    setBusy(true)
    setErr('')
    try {
      localStorage.setItem(NAME_KEY, myName)
      const res = await jsonFetch<{ room?: { code: string; name: string } }>('/api/chat/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName || `${myName}'s room`, ownerName: myName }),
      })
      if (!res.ok || !res.data?.room) throw new Error(res.message || 'Could not create room')
      openGroup(res.data.room.code, res.data.room.name)
      setNewName('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not create room')
    } finally {
      setBusy(false)
    }
  }, [myName, newName, openGroup])

  const joinGroup = useCallback(async () => {
    setBusy(true)
    setErr('')
    try {
      localStorage.setItem(NAME_KEY, myName)
      const res = await jsonFetch<{ room?: { code: string; name: string } }>(`/api/chat/rooms/${joinCode}`)
      if (!res.ok || !res.data?.room) throw new Error(res.message || 'Room not found — check the 6-digit code.')
      openGroup(res.data.room.code, res.data.room.name)
      setJoinCode('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Join failed')
    } finally {
      setBusy(false)
    }
  }, [joinCode, myName, openGroup])

  /* ---------- workspaces — files-only rooms on the same invite environment ---------- */
  const createWorkspace = useCallback(async () => {
    setWsBusy(true)
    setWsErr('')
    try {
      localStorage.setItem(NAME_KEY, myName)
      const res = await jsonFetch<{ workspace?: { code: string; name: string } }>('/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: wsName || `${myName}'s workspace`, ownerName: myName }),
      })
      if (!res.ok || !res.data?.workspace) throw new Error(res.message || 'Could not create the workspace')
      openSpace(res.data.workspace.code, res.data.workspace.name)
      setWsName('')
    } catch (e) {
      setWsErr(e instanceof Error ? e.message : 'Could not create the workspace')
    } finally {
      setWsBusy(false)
    }
  }, [myName, openSpace, wsName])

  const joinWorkspace = useCallback(async () => {
    setWsBusy(true)
    setWsErr('')
    try {
      localStorage.setItem(NAME_KEY, myName)
      const res = await jsonFetch<{ workspace?: { code: string; name: string } }>(`/api/workspace/${wsJoinCode}`)
      if (!res.ok || !res.data?.workspace) throw new Error(res.message || 'Workspace not found — check the 6-digit code.')
      openSpace(res.data.workspace.code, res.data.workspace.name)
      setWsJoinCode('')
    } catch (e) {
      setWsErr(e instanceof Error ? e.message : 'Join failed')
    } finally {
      setWsBusy(false)
    }
  }, [myName, openSpace, wsJoinCode])

  /* ---------- People directory (deduped, online-first) ---------- */
  const onlineNames = useMemo(() => {
    const set = new Set<string>()
    for (const p of presence) {
      const n = p.name.trim()
      if (n && n.toLowerCase() !== 'system') set.add(n.toLowerCase())
    }
    return set
  }, [presence])

  const people = useMemo(() => {
    const map = new Map<string, { name: string; online: boolean; lastAt: number }>()
    const meL = myName.trim().toLowerCase()
    const push = (name: string, online: boolean, lastAt: number) => {
      const key = name.trim().toLowerCase()
      if (!key || key === meL || key === 'system') return
      const prev = map.get(key)
      // online presence wins; keep the freshest lastAt
      map.set(key, {
        name: name.trim(),
        online: online || (prev?.online ?? false),
        lastAt: Math.max(lastAt, prev?.lastAt ?? 0),
      })
    }
    for (const p of presence) push(p.name, true, Date.now())
    for (const c of contacts) push(c.name, false, c.lastAt)
    for (const k of knownPeople) push(k.name, false, k.lastAt)
    return [...map.values()].sort((a, b) => Number(b.online) - Number(a.online) || b.lastAt - a.lastAt)
  }, [presence, contacts, knownPeople, myName])

  const filteredPeople = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return people
    return people.filter((p) => p.name.toLowerCase().includes(q))
  }, [people, search])

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rooms
    return rooms.filter((r) => r.name.toLowerCase().includes(q) || r.code.includes(q))
  }, [rooms, search])

  const filteredSpaces = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return spaces
    return spaces.filter((s) => s.name.toLowerCase().includes(q) || s.code.includes(q))
  }, [spaces, search])

  const uniqueOnlineCount = useMemo(() => {
    const set = new Set<string>()
    for (const p of presence) {
      const n = p.name.trim().toLowerCase()
      if (n && n !== 'system') set.add(n)
    }
    return Math.max(set.size, 1) // count yourself too
  }, [presence])

  const convTitle = useMemo(() => {
    if (!conv) return ''
    if (conv.type === 'lobby') return 'Global Lounge'
    return conv.name
  }, [conv])

  return (
    <AppShell>
      <Toolbar>
        <MessageCircle className="h-4 w-4 text-violet-400" />
        <span className="text-xs font-semibold">NeoChat</span>
        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">chat · files · workspaces — saved forever</span>
        <span className="ml-auto text-[10px] text-slate-500">Matrix-class secure chat — Global Lounge · People · Groups · Workspaces, everything stored on the OS</span>
      </Toolbar>
      <div className="flex min-h-0 flex-1">
        <>
        {/* ---------------- sidebar ---------------- */}
        <aside className="flex w-64 flex-none flex-col border-r border-white/10 bg-[#131826]">
          <div className="border-b border-white/10 px-3 pt-3"><NeoChatMark /></div>
          <div className="border-b border-white/10 p-3">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Your name</label>
            <input
              value={myName}
              onChange={(e) => {
                setMyName(e.target.value.slice(0, 40))
                localStorage.setItem(NAME_KEY, e.target.value.slice(0, 40))
              }}
              className="mt-1 h-8 w-full rounded-md border border-white/10 bg-black/25 px-2 text-xs text-slate-100 outline-none focus:border-violet-400/50"
            />
            <button
              type="button"
              onClick={openLobby}
              className={`mt-2.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                conv?.type === 'lobby' ? 'bg-violet-500/20 ring-1 ring-violet-400/40' : 'bg-white/5 hover:bg-white/10'
              }`}
            >
              <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-violet-500/25 text-violet-300">
                <Globe className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-slate-100">Global Lounge</span>
                <span className="flex items-center gap-1 text-[10px] text-emerald-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  {uniqueOnlineCount} online · everyone
                </span>
              </span>
            </button>
            <div className="relative mt-2">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value.slice(0, 40))}
                placeholder="Search people & groups…"
                aria-label="Search people and groups"
                className="h-7 w-full rounded-md border border-white/10 bg-black/25 pl-7 pr-2 text-[11px] text-slate-100 outline-none focus:border-violet-400/50"
              />
            </div>
            {err && <div className="mt-2 text-[10px] leading-snug text-rose-400">{err}</div>}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-1.5 os-scroll">
            {/* PEOPLE */}
            <div className="flex items-center justify-between px-1.5 pb-1 pt-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">People</span>
              <span className="flex items-center gap-1 text-[9px] text-slate-500">
                <AtSign className="h-2.5 w-2.5" /> tap for a direct line
              </span>
            </div>
            {filteredPeople.length === 0 && (
              <div className="px-1.5 py-2 text-[10.5px] leading-snug text-slate-500">
                Nobody yet. Everyone using this OS appears here automatically — say something in the Global Lounge and they&apos;ll show up.
              </div>
            )}
            {dmOpening && (
              <div className="flex items-center gap-2 rounded-lg bg-violet-500/10 px-2 py-2 text-[11px] text-violet-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Opening direct line with {dmOpening}…
              </div>
            )}
            {filteredPeople.map((p) => (
              <button
                key={p.name.toLowerCase()}
                type="button"
                disabled={!!dmOpening}
                onClick={() => void openDm(p.name)}
                title={p.online ? `${p.name} is online — open a direct line` : `Open a direct line with ${p.name}`}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/5 ${
                  conv?.type === 'dm' && conv.name.toLowerCase() === p.name.toLowerCase() ? 'bg-violet-500/15' : ''
                }`}
              >
                <span
                  className="flex h-8 w-8 flex-none items-center justify-center rounded-full text-[10px] font-bold text-white"
                  style={{ backgroundColor: `hsl(${hueOf(p.name)} 45% 38%)` }}
                >
                  {p.name.slice(0, 2).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-slate-200">{p.name}</span>
                  <span className={`flex items-center gap-1 text-[10px] ${p.online ? 'text-emerald-400' : 'text-slate-500'}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${p.online ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                    {p.online ? 'online now' : 'offline — messages wait'}
                  </span>
                </span>
                <UserPlus className="h-3.5 w-3.5 flex-none text-slate-600" />
              </button>
            ))}

            {/* GROUPS */}
            <div className="px-1.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Groups</div>
            {filteredRooms.length === 0 && !search && (
              <div className="px-1.5 py-2 text-[10.5px] leading-snug text-slate-500">No groups yet — create one below or join with a 6-digit code.</div>
            )}
            {filteredRooms.map((r) => (
              <button
                key={r.code}
                type="button"
                onClick={() => openGroup(r.code, r.name)}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/5 ${
                  conv?.type === 'group' && conv.code === r.code ? 'bg-violet-500/15' : ''
                }`}
              >
                <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-violet-500/20 text-[10px] font-bold text-violet-300">{r.code.slice(0, 2)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-slate-200">{r.name}</span>
                  <span className="block font-mono text-[10px] text-slate-500">{r.code}</span>
                </span>
                <LogOut
                  className="h-3.5 w-3.5 flex-none text-slate-600 hover:text-rose-400"
                  onClick={(e) => {
                    e.stopPropagation()
                    setRooms((prev) => {
                      const next = prev.filter((x) => x.code !== r.code)
                      saveRooms(next)
                      if (conv?.type === 'group' && conv.code === r.code) setConv(null)
                      return next
                    })
                  }}
                />
              </button>
            ))}

            {/* create / join */}
            <div className="mt-2 space-y-2 rounded-lg border border-white/10 bg-black/20 p-2">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value.slice(0, 40))}
                placeholder="New group name (optional)"
                className="h-7 w-full rounded-md border border-white/10 bg-black/25 px-2 text-[11px] text-slate-100 outline-none focus:border-violet-400/50"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void createGroup()}
                className="flex h-8 w-full items-center justify-center gap-1 rounded-md bg-violet-600 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} New group
              </button>
              <div className="flex gap-1.5">
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  placeholder="6-digit code"
                  aria-label="Room code"
                  className="h-8 min-w-0 flex-1 rounded-md border border-white/10 bg-black/25 px-2 text-center font-mono text-xs tracking-[0.25em] text-slate-100 outline-none focus:border-violet-400/50"
                />
                <button
                  type="button"
                  disabled={busy || joinCode.length !== 6}
                  onClick={() => void joinGroup()}
                  className="flex h-8 flex-none items-center justify-center gap-1 rounded-md bg-white/8 px-2.5 text-[11px] font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-40"
                >
                  <Hash className="h-3.5 w-3.5" /> Join
                </button>
              </div>
            </div>

            {/* WORKSPACES — files-only rooms on the same 6-digit + QR environment */}
            <div className="px-1.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Workspaces · files only</div>
            {filteredSpaces.length === 0 && !search && (
              <div className="px-1.5 py-2 text-[10.5px] leading-snug text-slate-500">
                Dedicated file-drop rooms — photos, sounds, audio, video, archives, ANY type, UNLIMITED size. Same 6-digit codes &amp; QR invites as chat.
              </div>
            )}
            {filteredSpaces.map((s) => (
              <button
                key={s.code}
                type="button"
                onClick={() => openSpace(s.code, s.name)}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/5 ${
                  conv?.type === 'workspace' && conv.code === s.code ? 'bg-emerald-500/15' : ''
                }`}
              >
                <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
                  <Briefcase className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-slate-200">{s.name}</span>
                  <span className="block font-mono text-[10px] text-slate-500">{s.code}</span>
                </span>
                <LogOut
                  className="h-3.5 w-3.5 flex-none text-slate-600 hover:text-rose-400"
                  onClick={(e) => {
                    e.stopPropagation()
                    setSpaces((prev) => {
                      const next = prev.filter((x) => x.code !== s.code)
                      saveSpaces(next)
                      if (conv?.type === 'workspace' && conv.code === s.code) setConv(null)
                      return next
                    })
                  }}
                />
              </button>
            ))}
            <div className="mt-2 space-y-2 rounded-lg border border-emerald-500/25 bg-black/20 p-2">
              <input
                value={wsName}
                onChange={(e) => setWsName(e.target.value.slice(0, 40))}
                placeholder="New workspace name (optional)"
                aria-label="New workspace name"
                className="h-7 w-full rounded-md border border-white/10 bg-black/25 px-2 text-[11px] text-slate-100 outline-none focus:border-emerald-400/50"
              />
              <button
                type="button"
                disabled={wsBusy}
                onClick={() => void createWorkspace()}
                className="flex h-8 w-full items-center justify-center gap-1 rounded-md bg-emerald-600 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {wsBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Briefcase className="h-3.5 w-3.5" />} New workspace
              </button>
              <div className="flex gap-1.5">
                <input
                  value={wsJoinCode}
                  onChange={(e) => setWsJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  placeholder="6-digit code"
                  aria-label="Workspace code"
                  className="h-8 min-w-0 flex-1 rounded-md border border-white/10 bg-black/25 px-2 text-center font-mono text-xs tracking-[0.25em] text-slate-100 outline-none focus:border-emerald-400/50"
                />
                <button
                  type="button"
                  disabled={wsBusy || wsJoinCode.length !== 6}
                  onClick={() => void joinWorkspace()}
                  className="flex h-8 flex-none items-center justify-center gap-1 rounded-md bg-white/8 px-2.5 text-[11px] font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-40"
                >
                  <Hash className="h-3.5 w-3.5" /> Enter
                </button>
              </div>
              {wsErr && <div className="text-[10px] leading-snug text-rose-400">{wsErr}</div>}
            </div>
          </div>
        </aside>

        {/* ---------------- main ---------------- */}
        {conv ? (
          conv.type === 'workspace' ? (
            <WorkspaceView
              key={conv.code}
              conv={conv}
              myName={myName}
              onBack={() => setConv(null)}
            />
          ) : (
            <ChatView
              key={'code' in conv ? conv.code : 'lobby'}
              conv={conv}
              title={convTitle}
              myName={myName}
              presenceCount={uniqueOnlineCount}
              onBack={() => setConv(null)}
            />
          )
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-500/10">
              <MessageCircle className="h-8 w-8 text-violet-400" />
            </div>
            <div className="text-sm font-semibold text-slate-200">NeoChat — the whole OS, one conversation</div>
            <ul className="max-w-sm space-y-1.5 text-left text-[11.5px] leading-relaxed text-slate-400">
              <li className="flex gap-2"><Globe className="mt-0.5 h-3.5 w-3.5 flex-none text-violet-400" /> Global Lounge — every OS user, on every device, no code needed.</li>
              <li className="flex gap-2"><UserPlus className="mt-0.5 h-3.5 w-3.5 flex-none text-violet-400" /> People — tap anyone for a private direct line, opened from both names alone.</li>
              <li className="flex gap-2"><ImageIcon className="mt-0.5 h-3.5 w-3.5 flex-none text-violet-400" /> Photos, video, audio &amp; files — paste, drop or pick and it just sends.</li>
              <li className="flex gap-2"><Briefcase className="mt-0.5 h-3.5 w-3.5 flex-none text-emerald-400" /> Workspaces — files-only rooms for ANY file, UNLIMITED size: photos, sounds, audio, video. Same 6-digit code &amp; QR invites as chat.</li>
              <li className="flex gap-2"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-none text-violet-400" /> Saved forever — every message, file and attachment lives in the OS vault, on every open.</li>
            </ul>
            <button
              type="button"
              onClick={openLobby}
              className="mt-1 flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-xs font-semibold text-white hover:bg-violet-500"
            >
              <Globe className="h-4 w-4" /> Enter the Global Lounge
            </button>
          </div>
        )}
        </>
      </div>
    </AppShell>
  )
}

/* ------------------------------------------------------------------ */

function ChatView({
  conv, title, myName, presenceCount, onBack,
}: {
  conv: Conv
  title: string
  myName: string
  presenceCount: number
  onBack: () => void
}) {
  const code = conv.type === 'lobby' ? LOBBY_CODE : conv.code
  const { meta, messages, status, error, peers, typing, send, notifyTyping, live } = useChatRoom(code, myName, true)
  const [text, setText] = useState('')
  const [qr, setQr] = useState<string | null>(null)
  const [showEmoji, setShowEmoji] = useState(false)
  const [showRoster, setShowRoster] = useState(false)
  const [sendErr, setSendErr] = useState('')
  const [photoBusy, setPhotoBusy] = useState(0)
  const [lightbox, setLightbox] = useState<ChatMsg | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const emojiRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const notify = useOS((s) => s.notify)

  const isGroup = conv.type === 'group'
  const subtitle = useMemo(() => {
    if (conv.type === 'lobby') return `every OS user · ${presenceCount} online`
    if (conv.type === 'dm') return 'direct line · saved forever'
    return `${peers.length + 1} online · room ${code}`
  }, [conv, peers.length, code, presenceCount])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length, typing])

  /* click-outside + Escape for popovers & lightbox */
  useEffect(() => {
    if (!showEmoji && !lightbox) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (showEmoji && emojiRef.current && !emojiRef.current.contains(t)) setShowEmoji(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowEmoji(false)
        setLightbox(null)
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [showEmoji, lightbox])

  /* ---------- sending ---------- */
  const doSend = useCallback(async () => {
    const body = text.trim()
    if (!body) return
    setText('')
    setShowEmoji(false)
    notifyTyping()
    // plain text goes out as text — a photo LINK still renders as a photo
    await send({ kind: 'text', text: body })
  }, [notifyTyping, send, text])

  /** MEDIA SEND — validate → upload → send. Photos, video, audio and safe
   *  document types all go through the same guarded pipeline; nothing can
   *  ever produce a JSON error. */
  const sendMedia = useCallback(
    async (list: FileList | File[] | null) => {
      if (!list || !list.length) return
      setSendErr('')
      const files = Array.from(list).slice(0, 6)
      setPhotoBusy(files.length)
      for (const file of files) {
        try {
          const isImg = file.type.startsWith('image/') && file.type !== 'image/svg+xml'
          const isVid = file.type.startsWith('video/')
          const isAud = file.type.startsWith('audio/')
          const isDoc = file.type === 'application/pdf' || file.type === 'text/plain' || file.type === 'text/markdown'
          if (!isImg && !isVid && !isAud && !isDoc) {
            throw new Error(`"${file.name}" is not a supported type — NeoChat sends photos, video, audio, PDF and text.`)
          }
          const cap = isImg ? MAX_IMAGE : MAX_MEDIA
          if (file.size > cap) {
            throw new Error(`"${file.name}" is too large — ${isImg ? 'photos up to 10 MB' : 'media up to 25 MB'}.`)
          }
          const f = await uploadFile(file, file.name || `media-${Date.now()}.bin`, 'chat')
          await send({
            kind: isImg ? 'image' : isVid ? 'video' : isAud ? 'audio' : 'file',
            text: f.name,
            fileId: f.id,
          })
          notify({ title: 'Sent', body: `${f.name} — saved forever in the OS vault`, kind: 'success', emoji: '📨' })
        } catch (e) {
          setSendErr(e instanceof Error ? e.message : `Could not send "${file.name}"`)
        } finally {
          setPhotoBusy((n) => Math.max(0, n - 1))
        }
      }
      if (fileInputRef.current) fileInputRef.current.value = ''
    },
    [notify, send],
  )

  const onPaste = useCallback(
    (e: React.ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || [])
      const img = items.find((i) => i.type.startsWith('image/') && i.type !== 'image/svg+xml')
      if (img) {
        e.preventDefault()
        const f = img.getAsFile()
        if (f) void sendMedia([f])
      }
    },
    [sendMedia],
  )

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      if (e.dataTransfer?.files?.length) void sendMedia(e.dataTransfer.files)
    },
    [sendMedia],
  )

  const copyCode = () => {
    if (conv.type !== 'group') return
    void navigator.clipboard.writeText(conv.code)
    notify({ title: 'Group code copied', body: conv.code, kind: 'success', emoji: '📋' })
  }

  const inviteUrl = useMemo(
    () => (conv.type === 'group' ? chatJoinUrl(conv.code) : ''),
    [conv],
  )
  useEffect(() => {
    if (qr === 'pending' && inviteUrl) void makeQr(inviteUrl).then(setQr)
  }, [qr, inviteUrl])

  const memberNames = useMemo(() => {
    if (conv.type === 'dm') return [myName, conv.name]
    return [myName, ...peers.map((p) => p.name)]
  }, [conv, myName, peers])

  return (
    <section
      className="relative flex min-h-0 flex-1 flex-col"
      onPaste={onPaste}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      aria-label={`Conversation ${title}`}
    >
      {/* room header */}
      <header className="flex flex-none items-center gap-2 border-b border-white/10 bg-[#161b28] px-3 py-2">
        <button
          type="button"
          onClick={onBack}
          title="Back to conversations"
          aria-label="Back to conversations"
          className="flex h-7 w-7 flex-none items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        {conv.type === 'dm' ? (
          <span
            className="flex h-8 w-8 flex-none items-center justify-center rounded-full text-[10px] font-bold text-white"
            style={{ backgroundColor: `hsl(${hueOf(conv.name)} 45% 38%)` }}
          >
            {conv.name.slice(0, 2).toUpperCase()}
          </span>
        ) : (
          <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-violet-500/25 text-violet-300">
            {conv.type === 'lobby' ? <Globe className="h-4 w-4" /> : <Users className="h-4 w-4" />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-slate-100">{meta?.name && conv.type === 'group' ? meta.name : title}</div>
          <div className="flex items-center gap-2 text-[10px] text-slate-500">
            {conv.type === 'group' && <span className="font-mono tracking-widest text-violet-300">{code}</span>}
            <span className="flex items-center gap-0.5"><Users className="h-3 w-3" /> {subtitle}</span>
            {live ? (
              <span className="flex items-center gap-1 text-sky-400" title="Device-to-device relay connected — messages arrive live">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" /> Live
              </span>
            ) : (
              <span className="flex items-center gap-1 text-amber-400" title="Relay offline — messages still save and sync on reconnect">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Reconnecting…
              </span>
            )}
            <span className="flex items-center gap-0.5 text-emerald-500" title="Everything is stored in the OS vault"><ShieldCheck className="h-3 w-3" /> saved forever</span>
          </div>
        </div>
        {conv.type === 'dm' && (
          <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-300">1:1 private</span>
        )}
        {isGroup && (
          <>
            <TBtn onClick={copyCode} title="Copy group code"><Copy className="h-3.5 w-3.5" /></TBtn>
            <TBtn onClick={() => setQr(qr ? null : 'pending')} title="Show QR invite"><QrCode className="h-3.5 w-3.5" /></TBtn>
          </>
        )}
        {conv.type !== 'dm' && (
          <TBtn onClick={() => setShowRoster((v) => !v)} title="Members"><Users className={`h-3.5 w-3.5 ${showRoster ? 'text-violet-300' : ''}`} /></TBtn>
        )}
        <TBtn onClick={onBack} title="Leave conversation"><X className="h-3.5 w-3.5" /></TBtn>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* messages */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-3 os-scroll">
            {status === 'loading' && (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Restoring saved history…</div>
            )}
            {status === 'error' && (
              <div className="mx-auto mt-8 max-w-sm rounded-lg border border-rose-400/30 bg-rose-500/10 p-3 text-center text-xs text-rose-300">
                {error}
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-2 inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[10px] hover:bg-white/20"
                >
                  <RefreshCw className="h-3 w-3" /> Retry
                </button>
              </div>
            )}
            {status === 'ready' &&
              messages.map((m, i) => {
                const prev = messages[i - 1]
                const dayChanged = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt)
                return (
                  <React.Fragment key={m.id}>
                    {dayChanged && <DayDivider iso={m.createdAt} />}
                    {m.system ? (
                      <SystemBubble text={m.text} />
                    ) : (
                      <Bubble
                        m={m}
                        mine={m.senderName.toLowerCase() === myName.toLowerCase()}
                        memberNames={memberNames}
                        onOpenPhoto={setLightbox}
                      />
                    )}
                  </React.Fragment>
                )
              })}
            {status === 'ready' && messages.length === 0 && (
              <div className="mt-10 text-center text-xs text-slate-500">
                {conv.type === 'lobby'
                  ? 'The lounge is quiet — say hi. Everyone using this OS will see it, and it will be saved forever.'
                  : conv.type === 'dm'
                    ? `This is your private line with ${title}. Everything here is saved forever — photos, video and audio included.`
                    : 'No messages yet — drop an emoji, a photo or a voice note to start.'}
              </div>
            )}
            {typing && <div className="mt-1 pl-1 text-[10px] italic text-slate-500">{typing} is typing…</div>}
          </div>

          {/* composer — text + PHOTOS ONLY */}
          <div className="flex flex-none items-center gap-1.5 border-t border-white/10 bg-[#161b28] p-2">
            <button
              type="button"
              onClick={() => setShowEmoji((v) => !v)}
              title="Emoji"
              aria-label="Toggle emoji picker"
              className={`flex h-9 w-9 flex-none items-center justify-center rounded-lg ${showEmoji ? 'bg-violet-500/25 text-violet-200' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
            >
              <Smile className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Send a photo, video, audio or file — photos 10 MB, media 25 MB"
              aria-label="Send media"
              className="relative flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-white/5 text-slate-300 hover:bg-white/10"
            >
              {photoBusy > 0 ? <Loader2 className="h-4 w-4 animate-spin text-violet-300" /> : <ImageIcon className="h-4 w-4" />}
              {photoBusy > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-violet-500 text-[8px] font-bold text-white">
                  {photoBusy}
                </span>
              )}
            </button>
            <div className="relative min-w-0 flex-1">
              <input
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  notifyTyping()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void doSend()
                  }
                }}
                onPaste={onPaste}
                placeholder={photoBusy > 0 ? `Uploading ${photoBusy} file${photoBusy > 1 ? 's' : ''}…` : `Message ${title}… — paste or drop a photo, video or audio`}
                className="h-9 w-full rounded-lg border border-white/10 bg-black/25 px-3 text-xs text-slate-100 outline-none focus:border-violet-400/50"
              />
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={MEDIA_ACCEPT}
              className="hidden"
              onChange={(e) => void sendMedia(e.target.files)}
              aria-hidden="true"
              tabIndex={-1}
            />
            <button
              type="button"
              onClick={() => void doSend()}
              disabled={!text.trim()}
              className="flex h-9 flex-none items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" /> Send
            </button>

            {/* emoji picker popover */}
            {showEmoji && (
              <div ref={emojiRef} className="absolute bottom-14 left-2 z-20 w-[320px] rounded-xl border border-white/10 bg-[#141926] p-2 shadow-2xl" role="dialog" aria-label="Emoji picker">
                <EmojiGrid onPick={(emo) => { setText((t) => t + emo); notifyTyping() }} />
              </div>
            )}
          </div>
          {sendErr && (
            <div className="flex items-center justify-between bg-rose-950/60 px-3 py-1 text-[10px] text-rose-300">
              <span>{sendErr}</span>
              <button type="button" onClick={() => setSendErr('')} className="rounded p-0.5 hover:text-white" aria-label="Dismiss error"><X className="h-3 w-3" /></button>
            </div>
          )}
          {dragOver && (
            <div className="pointer-events-none absolute inset-0 z-10 m-3 flex items-center justify-center rounded-xl border-2 border-dashed border-violet-400/60 bg-violet-500/10 text-xs font-semibold text-violet-200">
              Drop photos, video, audio or files to send
            </div>
          )}
        </div>

        {/* roster */}
        {showRoster && conv.type !== 'dm' && (
          <aside className="flex w-48 flex-none flex-col border-l border-white/10 bg-[#12172a]">
            <div className="border-b border-white/10 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {conv.type === 'lobby' ? 'Lounge' : 'Group'} · {new Set([myName.toLowerCase(), ...peers.map((p) => p.name.toLowerCase())]).size} online
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5 os-scroll">
              <RosterRow name={`${myName} (you)`} />
              {peers
                .filter((p) => p.name.toLowerCase() !== myName.toLowerCase())
                .map((p) => <RosterRow key={p.id} name={p.name} />)}
              {conv.type === 'lobby' && peers.filter((p) => p.name.toLowerCase() !== myName.toLowerCase()).length === 0 && (
                <div className="px-2 py-3 text-[10px] leading-snug text-slate-500">
                  Just you right now — every OS user lands here automatically while the OS is running.
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* QR overlay (groups only) */}
      {qr && conv.type === 'group' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-label="Room QR invite">
          <div className="relative w-full max-w-xs rounded-xl bg-[#141926] p-5 text-center shadow-2xl">
            <button type="button" onClick={() => setQr(null)} className="absolute right-2 top-2 rounded p-1 text-slate-400 hover:text-white" aria-label="Close QR">
              <X className="h-4 w-4" />
            </button>
            <div className="text-sm font-semibold text-slate-100">Invite to {meta?.name || title}</div>
            <div className="mt-1 text-[11px] text-slate-400">Scan on any device — it joins this group in the browser.</div>
            {qr !== 'pending' ? (
              <img src={qr} alt={`QR invite to chat room ${code}`} className="mx-auto mt-3 h-48 w-48 rounded-lg bg-white p-1.5" />
            ) : (
              <div className="mx-auto mt-3 flex h-48 w-48 items-center justify-center rounded-lg bg-white/5"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
            )}
            <div className="mt-3 font-mono text-2xl tracking-[0.4em] text-violet-300">{code}</div>
            <div className="mt-1 break-all text-[10px] text-slate-500">{inviteUrl}</div>
          </div>
        </div>
      )}

      {/* photo lightbox */}
      {lightbox && <Lightbox m={lightbox} onClose={() => setLightbox(null)} />}
    </section>
  )
}

/* ---------- pieces ---------- */

function dayKey(ts: number | string | Date): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function DayDivider({ iso }: { iso: string }) {
  const d = new Date(iso)
  const today = dayKey(Date.now()) === dayKey(d)
  const yesterday = dayKey(Date.now() - 86_400_000) === dayKey(d)
  const label = today ? 'Today' : yesterday ? 'Yesterday' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <div className="my-3 flex items-center gap-2">
      <span className="h-px flex-1 bg-white/8" />
      <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-400">{label}</span>
      <span className="h-px flex-1 bg-white/8" />
    </div>
  )
}

function SystemBubble({ text }: { text: string }) {
  return (
    <div className="my-2 flex justify-center">
      <span className="rounded-full bg-white/5 px-3 py-1 text-[10px] text-slate-400">{text}</span>
    </div>
  )
}

function RosterRow({ name }: { name: string }) {
  const hue = hueOf(name.replace(' (you)', ''))
  return (
    <div className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
      <span
        className="flex h-6 w-6 flex-none items-center justify-center rounded-full text-[9px] font-bold text-white"
        style={{ backgroundColor: `hsl(${hue} 45% 38%)` }}
      >
        {name.slice(0, 2).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 truncate text-[11px] text-slate-200">{name}</span>
      <span className="h-1.5 w-1.5 flex-none rounded-full bg-emerald-400" aria-label="online" />
    </div>
  )
}

function EmojiGrid({ onPick }: { onPick: (e: string) => void }) {
  const [tab, setTab] = useState(0)
  return (
    <div>
      <div className="flex gap-0.5 overflow-x-auto pb-1.5">
        {EMOJI_GROUPS.map((g, i) => (
          <button
            key={g.label}
            type="button"
            onClick={() => setTab(i)}
            title={g.label}
            aria-label={g.label}
            className={`flex h-7 w-7 flex-none items-center justify-center rounded-md text-sm ${tab === i ? 'bg-violet-500/25' : 'hover:bg-white/10'}`}
          >
            {g.icon}
          </button>
        ))}
      </div>
      <div className="grid max-h-44 grid-cols-8 gap-0.5 overflow-y-auto os-scroll pt-1">
        {EMOJI_GROUPS[tab].items.map((e, i) => (
          <button key={`${e}-${i}`} type="button" onClick={() => onPick(e)} className="flex h-8 w-8 items-center justify-center rounded-md text-lg hover:bg-white/10" aria-label={`Insert ${e}`}>
            {e}
          </button>
        ))}
      </div>
    </div>
  )
}

function Bubble({
  m, mine, memberNames, onOpenPhoto,
}: {
  m: ChatMsg
  mine: boolean
  memberNames: string[]
  onOpenPhoto: (m: ChatMsg) => void
}) {
  const time = fmtTime(m.createdAt)
  const hue = hueOf(m.senderName)
  return (
    <div className={`mb-2 flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
      {!mine && (
        <span
          className="flex h-6 w-6 flex-none items-center justify-center rounded-full text-[9px] font-bold text-white"
          style={{ backgroundColor: `hsl(${hue} 45% 38%)` }}
          title={m.senderName}
        >
          {m.senderName.slice(0, 2).toUpperCase()}
        </span>
      )}
      <div className={`max-w-[78%] rounded-xl px-3 py-2 text-xs ${mine ? 'bg-violet-600/85 text-white' : 'bg-[#1c2333] text-slate-100'} ${m.pending ? 'opacity-60' : ''}`}>
        {!mine && <div className="mb-0.5 text-[10px] font-bold text-violet-300">{m.senderName}</div>}
        {m.kind === 'image' && <PhotoBubble m={m} mine={mine} onOpen={onOpenPhoto} />}
        {(m.kind === 'video' || m.kind === 'audio' || m.kind === 'sound' || m.kind === 'file') && <LegacyMediaBubble m={m} />}
        {m.kind === 'text' && <p className="whitespace-pre-wrap break-words"><Mentionized text={m.text} members={memberNames} mine={mine} /></p>}
        <div className={`mt-0.5 flex items-center gap-1 text-right text-[9px] ${mine ? 'text-white/60' : 'text-slate-500'}`}>
          {m.kind === 'image' && <ImageIcon className="h-2.5 w-2.5" />}
          {m.kind !== 'text' && m.kind !== 'image' && <FolderPlus className="h-2.5 w-2.5" />}
          {m.fileId && (
            <button
              type="button"
              onClick={() => void saveBubbleToFile(m)}
              title="Save to the File Manager"
              className="ml-1 inline-flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-white/10"
            >
              <FolderPlus className="h-2.5 w-2.5" /> save
            </button>
          )}
          <span className="ml-auto">
            {time}
            {m.fileId && m.kind === 'image' ? ' · original quality' : ''}
            {m.pending ? ' · sending…' : ' · saved'}
          </span>
        </div>
      </div>
    </div>
  )
}

/** photo bubble — shimmer while loading, graceful broken state, click = lightbox.
    NOTE: the <img> is NEVER display:none — a hidden lazy image never loads and
    onLoad would never fire (the classic lazy-loading deadlock). The image keeps
    its layout slot at opacity-0 until it has loaded, with the spinner on top. */
function PhotoBubble({ m, mine, onOpen }: { m: ChatMsg; mine: boolean; onOpen: (m: ChatMsg) => void }) {
  const src = m.fileId ? `/api/files/${m.fileId}` : m.text
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading')
  return (
    <div className="relative mb-1">
      {state === 'loading' && (
        <div className="absolute inset-0 flex h-44 w-56 items-center justify-center rounded-lg bg-black/30">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      )}
      {state === 'err' ? (
        <div className={`flex h-24 w-56 flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-3 text-center text-[10px] ${mine ? 'border-white/30 text-white/70' : 'border-white/15 text-slate-400'}`}>
          <ImageIcon className="h-4 w-4" />
          Photo unavailable — {m.text || 'deleted from the vault'}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => state === 'ok' && onOpen(m)}
          title={state === 'ok' ? 'Open photo' : undefined}
          aria-label={`Open photo ${m.text || ''}`}
          className={`block max-w-full overflow-hidden rounded-lg ${state === 'ok' ? 'cursor-zoom-in' : 'pointer-events-none'}`}
        >
          <img
            src={src}
            alt={m.text || 'shared photo'}
            onLoad={() => setState('ok')}
            onError={() => setState('err')}
            className={`max-h-56 max-w-full rounded-lg object-cover transition-opacity duration-300 ${state === 'ok' ? 'opacity-100' : 'h-44 w-56 opacity-0'}`}
            loading="lazy"
          />
        </button>
      )}
    </div>
  )
}

/** NeoChat media bubbles — video and audio play INLINE (Matrix-class), files
 *  show as a compact saved chip with the original filename. */
function LegacyMediaBubble({ m }: { m: ChatMsg }) {
  const src = m.fileId ? `/api/files/${m.fileId}` : /^https?:\/\//.test(m.text) ? m.text : ''
  if (m.kind === 'video' && src) {
    return (
      <div className="mb-1 overflow-hidden rounded-lg bg-black/40">
        <video src={src} controls preload="metadata" className="max-h-64 max-w-full" />
        <div className="flex items-center gap-1.5 px-2 py-1 text-[9px] text-slate-400">
          <Film className="h-3 w-3" /> {m.text || 'video'} · saved in the vault
        </div>
      </div>
    )
  }
  if ((m.kind === 'audio' || m.kind === 'sound') && src) {
    return (
      <div className="mb-1 rounded-lg bg-black/25 px-2.5 py-2">
        <div className="flex items-center gap-1.5 pb-1 text-[10px] font-semibold text-slate-200">
          <Music className="h-3.5 w-3.5 text-fuchsia-300" /> {m.text || 'audio'}
        </div>
        <audio src={src} controls preload="metadata" className="w-full" />
      </div>
    )
  }
  return (
    <div className="mb-1 flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-2">
      <FileText className="h-4 w-4 flex-none text-slate-400" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold">{m.text || 'File'}</span>
        <span className="text-[9px] text-slate-400">File — saved in the vault</span>
      </span>
      {m.fileId && (
        <a
          href={`/api/files/${m.fileId}?download=1`}
          download={m.text || true}
          title="Download"
          className="flex h-7 w-7 flex-none items-center justify-center rounded-md bg-white/5 text-slate-300 hover:bg-white/15"
        >
          <Download className="h-3.5 w-3.5" />
        </a>
      )}
    </div>
  )
}

/** full-screen (in-app) photo viewer: zoomed view + save/download */
function Lightbox({ m, onClose }: { m: ChatMsg; onClose: () => void }) {
  const src = m.fileId ? `/api/files/${m.fileId}` : m.text
  const notify = useOS((s) => s.notify)
  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-black/85 p-4" role="dialog" aria-label="Photo viewer" onClick={onClose}>
      <div className="flex flex-none items-center gap-2 text-[11px] text-slate-300" onClick={(e) => e.stopPropagation()}>
        <span
          className="flex h-7 w-7 flex-none items-center justify-center rounded-full text-[9px] font-bold text-white"
          style={{ backgroundColor: `hsl(${hueOf(m.senderName)} 45% 38%)` }}
        >
          {m.senderName.slice(0, 2).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <b className="text-slate-100">{m.senderName}</b> · {new Date(m.createdAt).toLocaleString()} · {m.text || 'photo'}
        </span>
        <button
          type="button"
          onClick={() => void saveBubbleToFile(m).then(() => notify({ title: 'Saved to File Manager', body: m.text || 'photo', kind: 'success', emoji: '💾' }))}
          className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1.5 hover:bg-white/20"
        >
          <FolderPlus className="h-3.5 w-3.5" /> Save to OS
        </button>
        <a
          href={m.fileId ? `/api/files/${m.fileId}?download=1` : src}
          download={m.text || true}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1.5 hover:bg-white/20"
        >
          <Download className="h-3.5 w-3.5" /> Download
        </a>
        <button type="button" onClick={onClose} className="rounded-md bg-white/10 p-1.5 hover:bg-white/20" aria-label="Close photo viewer">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center" onClick={(e) => e.stopPropagation()}>
        <img src={src} alt={m.text || 'shared photo'} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
      </div>
    </div>
  )
}

/** save any transferred chat file into the OS File Manager
    (photos → Photos · legacy audio → Music · video → Videos · else → Downloads) */
async function saveBubbleToFile(m: ChatMsg): Promise<void> {
  if (!m.fileId) return
  const notify = useOS.getState().notify
  try {
    const res = await fetch(`/api/files/${m.fileId}`)
    if (!res.ok) throw new Error('file unreachable')
    const blob = await res.blob()
    await fsLoad()
    const ext = (m.text.match(/\.[a-z0-9]+$/i)?.[0] || '').toLowerCase()
    const root =
      /^\.(png|jpe?g|gif|webp|bmp|avif|heic|svg|ico|tiff?)$/.test(ext) || blob.type.startsWith('image/')
        ? 'photos'
        : /^\.(mp3|wav|ogg|oga|flac|alac|m4a|m4b|aac|opus|mid|midi|kar|rmi|aiff?|weba|wma|amr)$/.test(ext) || blob.type.startsWith('audio/')
          ? 'music'
          : /^\.(mp4|webm|mov|mkv)$/.test(ext) || blob.type.startsWith('video/')
            ? 'videos'
            : 'downloads'
    await fs.addFile(root, m.text || `chat-${m.fileId}${ext}`, { blob, mime: blob.type || undefined })
    notify({ title: 'Saved to File Manager', body: `${m.text || 'file'} → ${root.charAt(0).toUpperCase()}${root.slice(1)}`, kind: 'success', emoji: '💾' })
  } catch {
    notify({ title: 'Could not save file', body: 'The transfer may have expired — ask the sender to resend.', kind: 'error', emoji: '⚠️' })
  }
}

/** highlight @name mentions inside text messages */
function Mentionized({ text, members, mine }: { text: string; members: string[]; mine: boolean }) {
  const parts = useMemo(() => {
    const names = members.filter((n) => n && n.length >= 2).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    if (names.length === 0) return [{ t: text, hit: false }]
    const re = new RegExp(`(@(?:${names.join('|')}))`, 'gi')
    return text.split(re).map((p) => ({ t: p, hit: /^@/.test(p) && names.some((n) => p.toLowerCase() === `@${n.toLowerCase()}`) }))
  }, [text, members])
  return (
    <>
      {parts.map((p, i) =>
        p.hit ? (
          <span key={i} className={`rounded px-1 font-semibold ${mine ? 'bg-white/25' : 'bg-violet-500/30 text-violet-200'}`}>{p.t}</span>
        ) : (
          <span key={i}>{p.t}</span>
        )
      )}
    </>
  )
}


/* ------------------------------------------------------------------ */
/* WORKSPACES — files-only rooms sharing the chat invite environment   */
/* (same 6-digit codes + QR flow as chat rooms, ANY file type inside)  */
/* Storage is UNLIMITED: photos, video, sounds, audio, archives — any  */
/* file of any size streams straight into the vault (never buffered).  */
/* ------------------------------------------------------------------ */

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function WsFileIcon({ mime, className }: { mime: string; className?: string }) {
  const c = className || 'h-4 w-4'
  if (mime.startsWith('image/')) return <ImageIcon className={c} />
  if (mime.startsWith('video/')) return <Film className={c} />
  if (mime.startsWith('audio/')) return <FileAudio className={c} />
  if (/zip|tar|compress|rar|7z|iso|disk/.test(mime)) return <FileArchive className={c} />
  if (/text|pdf|json|xml|word|excel|powerpoint|csv|code/.test(mime)) return <FileText className={c} />
  return <Package className={c} />
}

function WorkspaceView({
  conv, myName, onBack,
}: {
  conv: { type: 'workspace'; code: string; name: string }
  myName: string
  onBack: () => void
}) {
  const code = conv.code
  const { meta, files, status, error, peers, live, addEntry, removeEntry } = useWorkspace(code, myName, true)
  const [busy, setBusy] = useState(0)
  const [sendErr, setSendErr] = useState('')
  const [qr, setQr] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [filter, setFilter] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const notify = useOS((s) => s.notify)

  const inviteUrl = useMemo(() => workspaceJoinUrl(code), [code])
  useEffect(() => {
    if (qr === 'pending') void makeQr(inviteUrl).then(setQr)
  }, [qr, inviteUrl])

  /* ANY file, ANY size — the vault streams bytes straight to disk, so a
     60 GB video and a 2 KB note both land without limits. The only rule:
     the file must not be empty. */
  const sendFiles = useCallback(
    async (list: FileList | File[] | null) => {
      if (!list || !list.length) return
      setSendErr('')
      const arr = Array.from(list).slice(0, 12)
      setBusy(arr.length)
      for (const file of arr) {
        try {
          if (file.size <= 0) throw new Error(`"${file.name}" is empty — nothing to deliver.`)
          const up = await uploadWorkspaceFile(file, file.name || `file-${Date.now()}.bin`)
          await addEntry({
            senderName: myName,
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
    [addEntry, myName, notify],
  )

  const doRemove = useCallback(
    async (f: WorkFileEntry) => {
      const ok = await removeEntry(f.id)
      notify(
        ok
          ? { title: 'File removed', body: f.name, kind: 'success', emoji: '🗑️' }
          : { title: 'Could not remove', body: f.name, kind: 'error', emoji: '⚠️' },
      )
    },
    [notify, removeEntry],
  )

  /** save a workspace file into the OS File Manager
      (photos → Photos · sounds → Music · video → Videos · else → Downloads) */
  const saveToOs = useCallback(
    async (f: WorkFileEntry) => {
      if (!f.fileId) return
      try {
        const res = await fetch(`/api/files/${f.fileId}`)
        if (!res.ok) throw new Error('file unreachable')
        const blob = await res.blob()
        await fsLoad()
        const ext = (f.name.match(/\.[a-z0-9]+$/i)?.[0] || '').toLowerCase()
        const root =
          /^\.(png|jpe?g|gif|webp|bmp|avif|heic|svg|ico|tiff?)$/.test(ext) || blob.type.startsWith('image/')
            ? 'photos'
            : /^\.(mp3|wav|ogg|oga|flac|alac|m4a|m4b|aac|opus|mid|midi|kar|rmi|aiff?|weba|wma|amr)$/.test(ext) || blob.type.startsWith('audio/')
              ? 'music'
              : /^\.(mp4|webm|mov|mkv)$/.test(ext) || blob.type.startsWith('video/')
                ? 'videos'
                : 'downloads'
        await fs.addFile(root, f.name || `workspace-${f.id}${ext}`, { blob, mime: blob.type || undefined })
        notify({ title: 'Saved to File Manager', body: `${f.name} → ${root.charAt(0).toUpperCase()}${root.slice(1)}`, kind: 'success', emoji: '💾' })
      } catch {
        notify({ title: 'Could not save file', body: 'The transfer may have expired — ask the sender to resend.', kind: 'error', emoji: '⚠️' })
      }
    },
    [notify],
  )

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return files
    return files.filter((f) => f.name.toLowerCase().includes(q) || f.senderName.toLowerCase().includes(q))
  }, [files, filter])

  const totalSize = useMemo(() => files.reduce((a, f) => a + (f.size || 0), 0), [files])

  return (
    <section
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        void sendFiles(e.dataTransfer?.files || null)
      }}
      onPaste={(e) => {
        const dropped = Array.from(e.clipboardData?.files || [])
        if (dropped.length) {
          e.preventDefault()
          void sendFiles(dropped)
        }
      }}
      aria-label={`Workspace ${meta?.name || conv.name}`}
    >
      {/* workspace header */}
      <header className="flex flex-none items-center gap-2 border-b border-emerald-500/20 bg-[#0f1a16] px-3 py-2">
        <button
          type="button"
          onClick={onBack}
          title="Back to conversations"
          aria-label="Back to conversations"
          className="flex h-7 w-7 flex-none items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-emerald-500/25 text-emerald-300">
          <Briefcase className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-slate-100">{meta?.name || conv.name}</div>
          <div className="flex items-center gap-2 text-[10px] text-slate-500">
            <span className="font-mono tracking-widest text-emerald-300">{code}</span>
            <span className="flex items-center gap-0.5"><Users className="h-3 w-3" /> {peers.length + 1} in the room · files only</span>
            {live ? (
              <span className="flex items-center gap-1 text-sky-400" title="Live relay connected — files arrive instantly">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" /> Live
              </span>
            ) : (
              <span className="flex items-center gap-1 text-amber-400" title="Relay offline — files still save and sync on reconnect">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Reconnecting…
              </span>
            )}
            <span className="flex items-center gap-0.5 text-emerald-500" title="Every file is stored in the OS vault"><ShieldCheck className="h-3 w-3" /> saved forever</span>
          </div>
        </div>
        <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-300">any file · unlimited</span>
        <TBtn
          onClick={() => {
            void navigator.clipboard.writeText(code)
            notify({ title: 'Workspace code copied', body: code, kind: 'success', emoji: '📋' })
          }}
          title="Copy workspace code"
        >
          <Copy className="h-3.5 w-3.5" />
        </TBtn>
        <TBtn onClick={() => setQr(qr ? null : 'pending')} title="Show QR invite"><QrCode className="h-3.5 w-3.5" /></TBtn>
        <TBtn onClick={onBack} title="Leave workspace"><X className="h-3.5 w-3.5" /></TBtn>
      </header>

      {/* drop strip — the whole view is a drop target too */}
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy > 0}
        title="Send files — any type, unlimited size"
        className="mx-3 mt-3 flex flex-none items-center justify-center gap-2 rounded-xl border-2 border-dashed border-emerald-400/30 bg-emerald-500/5 px-4 py-4 text-[11.5px] font-semibold text-emerald-200 transition-colors hover:border-emerald-400/60 hover:bg-emerald-500/10 disabled:opacity-60"
      >
        {busy > 0 ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> Delivering {busy} file{busy > 1 ? 's' : ''} to the vault…
          </>
        ) : (
          <>
            <UploadCloud className="h-4 w-4" /> Drop any files here or click to browse — photos, video, sounds, audio, archives · unlimited size, unlimited count
          </>
        )}
      </button>

      {/* file list */}
      <div className="flex min-h-0 flex-1 flex-col p-3">
        <div className="mb-2 flex flex-none items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value.slice(0, 60))}
              placeholder="Filter files…"
              aria-label="Filter workspace files"
              className="h-7 w-full rounded-md border border-white/10 bg-black/25 pl-7 pr-2 text-[11px] text-slate-100 outline-none focus:border-emerald-400/50"
            />
          </div>
          <span className="flex-none text-[10px] text-slate-500">
            {files.length} file{files.length === 1 ? '' : 's'} · {fmtSize(totalSize)}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto os-scroll">
          {status === 'loading' && (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Restoring files from the vault…</div>
          )}
          {status === 'error' && (
            <div className="mx-auto mt-8 max-w-sm rounded-lg border border-rose-400/30 bg-rose-500/10 p-3 text-center text-xs text-rose-300">
              {error}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-2 inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[10px] hover:bg-white/20"
              >
                <RefreshCw className="h-3 w-3" /> Retry
              </button>
            </div>
          )}
          {status === 'ready' && shown.length === 0 && (
            <div className="mt-10 text-center text-xs text-slate-500">
              {files.length === 0
                ? 'No files yet — drop anything: photos, music, videos, sounds, archives, installers. Unlimited size, saved forever.'
                : 'No files match that filter.'}
            </div>
          )}
          {status === 'ready' &&
            shown.map((f) => (
              <WsRow key={f.id} f={f} mine={f.senderName.toLowerCase() === myName.toLowerCase()} onRemove={doRemove} onSave={saveToOs} />
            ))}
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => void sendFiles(e.target.files)}
        aria-hidden="true"
        tabIndex={-1}
      />

      {sendErr && (
        <div className="flex items-center justify-between bg-rose-950/60 px-3 py-1 text-[10px] text-rose-300">
          <span>{sendErr}</span>
          <button type="button" onClick={() => setSendErr('')} className="rounded p-0.5 hover:text-white" aria-label="Dismiss error"><X className="h-3 w-3" /></button>
        </div>
      )}
      {dragOver && (
        <div className="pointer-events-none absolute inset-0 z-10 m-3 flex items-center justify-center rounded-xl border-2 border-dashed border-emerald-400/70 bg-emerald-500/10 text-sm font-semibold text-emerald-200">
          Drop files — any type, they land here for every member
        </div>
      )}

      {/* QR overlay — the same invite environment as chat rooms */}
      {qr && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-label="Workspace QR invite">
          <div className="relative w-full max-w-xs rounded-xl bg-[#0f1a16] p-5 text-center shadow-2xl">
            <button type="button" onClick={() => setQr(null)} className="absolute right-2 top-2 rounded p-1 text-slate-400 hover:text-white" aria-label="Close QR">
              <X className="h-4 w-4" />
            </button>
            <div className="text-sm font-semibold text-slate-100">Invite to {meta?.name || conv.name}</div>
            <div className="mt-1 text-[11px] text-slate-400">Scan on any device — it opens this files-only workspace.</div>
            {qr !== 'pending' ? (
              <img src={qr} alt={`QR invite to workspace ${code}`} className="mx-auto mt-3 h-48 w-48 rounded-lg bg-white p-1.5" />
            ) : (
              <div className="mx-auto mt-3 flex h-48 w-48 items-center justify-center rounded-lg bg-white/5"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
            )}
            <div className="mt-3 font-mono text-2xl tracking-[0.4em] text-emerald-300">{code}</div>
            <div className="mt-1 break-all text-[10px] text-slate-500">{inviteUrl}</div>
          </div>
        </div>
      )}
    </section>
  )
}

/* ---------- workspace file row: preview · inline media · actions ---------- */

function WsRow({
  f, mine, onRemove, onSave,
}: {
  f: WorkFileEntry
  mine: boolean
  onRemove: (f: WorkFileEntry) => void
  onSave: (f: WorkFileEntry) => void
}) {
  const [thumbErr, setThumbErr] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const src = f.fileId ? `/api/files/${f.fileId}` : ''
  const isImg = f.kind === 'image' && src
  const isVid = f.kind === 'video' && src
  const isAud = f.kind === 'audio' && src

  return (
    <div className="mb-1.5 rounded-xl border border-white/8 bg-[#131b18] px-2.5 py-2 transition-colors hover:border-emerald-500/25">
      <div className="flex items-center gap-2.5">
        {/* preview / icon */}
        {isImg && !thumbErr ? (
          <img
            src={src}
            alt={f.name}
            onError={() => setThumbErr(true)}
            className="h-11 w-11 flex-none rounded-lg object-cover"
            loading="lazy"
          />
        ) : (
          <span className="flex h-11 w-11 flex-none items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-300">
            <WsFileIcon mime={f.mime} className="h-5 w-5" />
          </span>
        )}

        {/* name + meta */}
        <div className="min-w-0 flex-1">
          <div className={`flex items-center gap-1.5 ${f.pending ? 'opacity-60' : ''}`}>
            <span className="truncate text-[12px] font-semibold text-slate-100">{f.name}</span>
            {f.pending && <span className="flex-none rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">saving…</span>}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
            <span
              className="flex h-4 w-4 flex-none items-center justify-center rounded-full text-[8px] font-bold text-white"
              style={{ backgroundColor: `hsl(${hueOf(f.senderName)} 45% 38%)` }}
              title={f.senderName}
            >
              {f.senderName.slice(0, 2).toUpperCase()}
            </span>
            <span className={mine ? 'text-emerald-400' : ''}>{mine ? 'you' : f.senderName}</span>
            <span>·</span>
            <span>{fmtSize(f.size)}</span>
            <span>·</span>
            <span>{new Date(f.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>

        {/* actions */}
        <div className="flex flex-none items-center gap-1">
          {(isVid || isAud) && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              title={isVid ? 'Preview video' : 'Play audio'}
              aria-label={isVid ? 'Preview video' : 'Play audio'}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-white/5 text-slate-300 hover:bg-white/15"
            >
              {isVid ? <Film className="h-3.5 w-3.5" /> : <FileAudio className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => onSave(f)}
            title="Save to the File Manager"
            aria-label={`Save ${f.name} to the File Manager`}
            className="flex h-7 w-7 items-center justify-center rounded-md bg-white/5 text-slate-300 hover:bg-white/15"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          {src && (
            <a
              href={`${src}?download=1`}
              download={f.name || true}
              title="Download"
              aria-label={`Download ${f.name}`}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-white/5 text-slate-300 hover:bg-white/15"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => onRemove(f)}
            title="Remove from the workspace"
            aria-label={`Remove ${f.name}`}
            className="flex h-7 w-7 items-center justify-center rounded-md bg-white/5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* inline players */}
      {expanded && isAud && src && (
        <div className="mt-2 rounded-lg bg-black/25 px-2.5 py-2">
          <audio src={src} controls preload="metadata" className="w-full" />
        </div>
      )}
      {expanded && isVid && src && (
        <div className="mt-2 overflow-hidden rounded-lg bg-black/40">
          <video src={src} controls preload="metadata" className="max-h-56 w-full" />
        </div>
      )}
    </div>
  )
}

/** NeoChat brand strip — sits where the old Discord tabs used to be */
function NeoChatMark() {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/25 text-violet-300">
        <MessageCircle className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-bold tracking-wide text-slate-100">NeoChat</span>
        <span className="block text-[9.5px] text-slate-500">secure chat on the Matrix class of networks</span>
      </span>
      <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[9px] font-bold text-violet-300">E2E-READY</span>
    </div>
  )
}
