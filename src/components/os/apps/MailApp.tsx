// REDSEC 5.0 — Mail app: full encrypted mailbox UI (folders, read/star/trash,
// compose with attachments picked from the OS File Manager). Sign-in lives in
// its own SEPARATED stage (MailSignIn.tsx) and every link in a message body is
// clickable: web links open in the OS Browser, direct file links start an OS
// download, email addresses start a reply. Client for /api/mail/* + /api/upload.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Fingerprint,
  Inbox,
  Loader2,
  LogOut,
  Mail,
  MailOpen,
  Paperclip,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn, EmptyState, Loading, fmtBytes } from './_shared'
import { useOS } from '@/lib/os/store'
import { logSecEvent, makeQr, mailAppUrl } from '@/lib/os/comm'
import {
  MailSignIn,
  providerMeta,
  loadSession,
  saveSession,
  clearSession,
  fmtKeyFp,
  type MailSession,
} from './MailSignIn'
import { isDirectFileUrl, useDownloads } from '@/lib/os/downloads'
import { OSFilePicker, nodeToFile } from './OSFilePicker'
import { fsLoad, fs } from '@/lib/os/fs'
import type { FSNode } from '@/lib/os/types'

/* ---------------- API payload types ---------------- */

type FolderId = 'inbox' | 'sent' | 'archive' | 'drafts' | 'trash'

interface MailAttachment {
  id: string
  name: string
  mime: string
  size: number
}

interface MailMessage {
  id: string
  folder: string
  fromAddr: string
  fromName: string
  toAddr: string
  subject: string
  body: string
  secure: boolean
  starred: boolean
  read: boolean
  attachments: MailAttachment[]
  date: string
}

interface MailAccount {
  id: string
  provider: string
  address: string
  displayName: string
}

interface UploadedFile {
  id: string
  name: string
  mime: string
  size: number
  url: string
}

type ApiErrorRes = { ok: false; message?: string; error?: string }
type MessagesRes =
  | { ok: true; account: MailAccount; folder: FolderId; messages: MailMessage[] }
  | ApiErrorRes
type SendRes = { ok: true; delivered: 'inbox' | 'relay'; message: string } | ApiErrorRes
type PatchRes = { ok: true } | ApiErrorRes
type DeleteRes = { ok: true; trashed?: boolean; purged?: boolean } | ApiErrorRes
type UploadRes = { ok: true; file: UploadedFile } | ApiErrorRes

/* ---------------- constants + helpers ---------------- */

const MAX_UPLOAD_BYTES = 26 * 1024 * 1024

function fmtDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
  const opts: Intl.DateTimeFormatOptions =
    d.getFullYear() === now.getFullYear()
      ? { month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', year: 'numeric' }
  return d.toLocaleDateString([], opts)
}

function fmtFullDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

function snippetOf(body: string): string {
  return body.replace(/\s+/g, ' ').trim().slice(0, 96)
}

function initialOf(name: string, addr: string): string {
  const src = name.trim() || addr.trim()
  return src ? src.charAt(0).toUpperCase() : '?'
}

const AVATAR_TONES = [
  'bg-amber-500/15 text-amber-300',
  'bg-sky-500/15 text-sky-300',
  'bg-rose-500/15 text-rose-300',
  'bg-teal-500/15 text-teal-300',
]

function avatarTone(addr: string): string {
  let h = 0
  for (let i = 0; i < addr.length; i++) h = (h * 31 + addr.charCodeAt(i)) % 997
  return AVATAR_TONES[h % AVATAR_TONES.length]
}

/* ---------------- folders ---------------- */

const FOLDERS: { id: FolderId; label: string; Icon: typeof Inbox }[] = [
  { id: 'inbox', label: 'Inbox', Icon: Inbox },
  { id: 'sent', label: 'Sent', Icon: Send },
  { id: 'archive', label: 'Archive', Icon: Archive },
  { id: 'drafts', label: 'Drafts', Icon: FileText },
  { id: 'trash', label: 'Trash', Icon: Trash2 },
]

function folderLabel(id: FolderId): string {
  return FOLDERS.find((f) => f.id === id)?.label ?? 'Mail'
}

const EMPTY_SUBS: Record<FolderId, string> = {
  inbox: 'New mail lands here — 3 welcome messages arrive on first sign-in.',
  sent: 'Messages you send are confirmed here, including relay deliveries.',
  archive: 'Archived conversations stay searchable forever.',
  drafts: 'Unfinished messages will be kept here.',
  trash: 'Deleted messages rest here until purged.',
}

/* ---------------- body renderer: every link works ---------------- */

/** web link | www link | email address — split keeps matches at odd indices */
const LINK_SPLIT_RE = /(https?:\/\/[^\s<>"'\)\]]+|www\.[^\s<>"'\)\]]+|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi
const EMAIL_TEST = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function MailBody({ body, onComposeTo }: { body: string; onComposeTo: (addr: string) => void }) {
  const openApp = useOS((s) => s.openApp)
  const notify = useOS((s) => s.notify)
  const parts = useMemo(() => body.split(LINK_SPLIT_RE), [body])

  const click = (raw: string) => {
    const t = raw.trim()
    if (EMAIL_TEST.test(t)) {
      onComposeTo(t)
      return
    }
    const url = /^https?:\/\//i.test(t) ? t : `https://${t}`
    /* direct file link → straight into the OS Download Manager */
    if (isDirectFileUrl(url)) {
      notify({ title: '\u2b07\ufe0f That link is a file', body: 'Downloading to File Manager \u25b8 Downloads', kind: 'info' })
      void useDownloads.getState().start({ url, origin: 'mail' })
      return
    }
    openApp('browser', { url })
  }

  return (
    <div className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-200">
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <button
            key={i}
            type="button"
            onClick={() => click(p)}
            title={EMAIL_TEST.test(p.trim()) ? `Compose a message to ${p}` : 'Open in the OS Browser'}
            className="mx-0.5 inline break-all font-medium text-amber-300 underline decoration-amber-400/40 underline-offset-2 transition-colors hover:text-amber-200 hover:decoration-amber-300"
          >
            {EMAIL_TEST.test(p.trim()) ? (
              <Mail className="mr-0.5 inline h-3 w-3 align-baseline" />
            ) : isDirectFileUrl(/^https?:/i.test(p) ? p : `https://${p}`) ? (
              <Download className="mr-0.5 inline h-3 w-3 align-baseline" />
            ) : (
              <ExternalLink className="mr-0.5 inline h-3 w-3 align-baseline" />
            )}
            {p}
          </button>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        ),
      )}
    </div>
  )
}


/* ---------------- compose modal ---------------- */

function ComposeModal({
  session,
  initialTo = '',
  onClose,
  onSent,
  onExpired,
}: {
  session: MailSession
  initialTo?: string
  onClose: () => void
  onSent: (info: { to: string; delivered: 'inbox' | 'relay'; message: string }) => void
  onExpired: () => void
}) {
  const [to, setTo] = useState(initialTo)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [atts, setAtts] = useState<UploadedFile[]>([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<'upload' | 'send' | null>(null)
  const [confirm, setConfirm] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const closedRef = useRef(false)

  /* mark unmounted so the delayed success callback never fires after close */
  useEffect(() => {
    return () => {
      closedRef.current = true
    }
  }, [])

  /* Escape closes the compose sheet — locked only while a send is in flight */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busy !== 'send') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  /** upload raw File objects as attachments (multipart → /api/upload) */
  const addFileObjects = async (files: File[]) => {
    setErr('')
    setBusy('upload')
    try {
      for (const file of files) {
        if (file.size > MAX_UPLOAD_BYTES) {
          setErr(`${file.name} is over the 26 MB attachment limit.`)
          continue
        }
        const fd = new FormData()
        fd.append('file', file)
        fd.append('source', 'mail')
        const res = await fetch('/api/upload', { method: 'POST', body: fd })
        const data = (await res.json()) as UploadRes
        if (!data.ok) {
          setErr(data.message || `Upload failed for ${file.name}.`)
          continue
        }
        if (!data.file) {
          setErr(`Upload failed for ${file.name}.`)
          continue
        }
        const uploaded = data.file
        logSecEvent('mail', `attachment uploaded ${uploaded.name} (${fmtBytes(uploaded.size)})`)
        setAtts((prev) => (prev.some((a) => a.id === uploaded.id) ? prev : [...prev, uploaded]))
      }
    } catch {
      setErr('Attachment upload failed — check your connection.')
    } finally {
      setBusy(null)
    }
  }

  /** the Attach option opens the OS FILE MANAGER — pick files already stored in the OS */
  const attachNodes = async (nodes: FSNode[]) => {
    setErr('')
    setBusy('upload')
    const files: File[] = []
    for (const n of nodes) {
      try {
        files.push(await nodeToFile(n))
      } catch {
        setErr(`Could not read “${n.name}” from the File Manager.`)
      }
    }
    setBusy(null)
    if (files.length > 0) await addFileObjects(files)
  }

  const send = async () => {
    if (busy) return
    const addr = to.trim().toLowerCase()
    if (!EMAIL_TEST.test(addr)) {
      setErr('Enter a valid recipient address.')
      return
    }
    if (!body.trim() && atts.length === 0) {
      setErr('Write a message or attach a file first.')
      return
    }
    setErr('')
    setBusy('send')
    try {
      const res = await fetch(`/api/mail/${session.accountId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: session.token,
          to: addr,
          subject: subject.trim(),
          body,
          attachments: atts.map(({ id, name, mime, size }) => ({ id, name, mime, size })),
        }),
      })
      if (res.status === 401) {
        onExpired()
        return
      }
      const data = (await res.json()) as SendRes
      if (closedRef.current) return
      if (!data.ok) {
        setErr(data.message || 'Send failed — try again.')
        setBusy(null)
        return
      }
      const delivered: 'inbox' | 'relay' = data.delivered
      logSecEvent(
        'mail',
        `outbound mail ${session.address} → ${addr} (${delivered === 'inbox' ? 'internal' : 'TLS relay'})`
      )
      setBusy(null)
      setConfirm(data.message)
      setTimeout(() => {
        if (!closedRef.current) onSent({ to: addr, delivered, message: data.message })
      }, 1500)
    } catch {
      if (!closedRef.current) {
        setErr('Network error — message not sent.')
        setBusy(null)
      }
    }
  }

  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={() => {
        if (busy !== 'send') onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New message"
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xl border border-white/12 bg-[#141927] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-none items-center gap-2 border-b border-white/10 px-4 py-3">
          <Pencil className="h-4 w-4 text-amber-400" />
          <div className="flex-1 text-sm font-semibold text-slate-100">New message</div>
          <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[9.5px] font-medium text-sky-300">
            TLS 1.3
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close compose"
            title="Close (Esc)"
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col px-4 py-3">
          <input
            type="email"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="To — recipient@example.com"
            autoComplete="off"
            aria-label="To"
            className="h-9 w-full border-b border-white/10 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400/50 focus:outline-none"
          />
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            autoComplete="off"
            aria-label="Subject"
            className="mt-2 h-9 w-full border-b border-white/10 bg-transparent text-xs font-medium text-slate-100 placeholder:text-slate-500 focus:border-amber-400/50 focus:outline-none"
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write your message — encrypted end-to-end by Security Core…"
            aria-label="Message body"
            className="os-scroll mt-2 min-h-24 flex-1 resize-none rounded-md border border-white/10 bg-white/[0.03] p-2.5 text-xs leading-relaxed text-slate-200 placeholder:text-slate-500 focus:border-amber-400/50 focus:outline-none"
          />

          {atts.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {atts.map((a) => (
                <span
                  key={a.id}
                  className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.05] px-2 py-1 text-[11px] text-slate-300"
                >
                  <Paperclip className="h-3 w-3 text-slate-500" />
                  <span className="max-w-36 truncate">{a.name}</span>
                  <span className="text-slate-500">{fmtBytes(a.size)}</span>
                  <button
                    type="button"
                    onClick={() => setAtts((prev) => prev.filter((x) => x.id !== a.id))}
                    aria-label={`Remove attachment ${a.name}`}
                    className="flex h-4 w-4 items-center justify-center rounded text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {err && (
            <p role="alert" className="mt-2 text-[11px] font-medium text-rose-400">
              {err}
            </p>
          )}
          {confirm && (
            <p role="status" className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-sky-300">
              <CheckCircle2 className="h-3.5 w-3.5 flex-none" /> {confirm}
            </p>
          )}
        </div>

        <div className="flex flex-none items-center gap-2 border-t border-white/10 px-4 py-3">
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            disabled={busy !== null}
            title="Opens the OS File Manager — pick any file stored in the OS"
            className="flex h-8 items-center gap-1.5 rounded-md bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-40"
          >
            {busy === 'upload' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Paperclip className="h-3.5 w-3.5" />
            )}
            Attach
          </button>
          <span className="min-w-0 flex-1 truncate text-[10px] text-slate-500">
            from File Manager · up to 26 MB each · archived to File Manager ▸ Archive
          </span>
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy !== null}
            className="flex h-8 flex-none items-center gap-1.5 rounded-md bg-amber-500 px-4 text-xs font-semibold text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
          >
            {busy === 'send' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Send
          </button>
        </div>
      </div>

      {/* the Attach flow opens the OS FILE MANAGER on top of the composer */}
      {pickerOpen && (
        <OSFilePicker
          open
          multiple
          title="Attach from File Manager"
          onClose={() => setPickerOpen(false)}
          onPick={(nodes) => {
            setPickerOpen(false)
            void attachNodes(nodes)
          }}
        />
      )}
    </div>
  )
}

export default function MailApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  const { notify } = useOS()

  const [booted, setBooted] = useState(false)
  const [session, setSession] = useState<MailSession | null>(null)
  const [folder, setFolder] = useState<FolderId>('inbox')
  const [messages, setMessages] = useState<MailMessage[]>([])
  const [listLoading, setListLoading] = useState(false)
  const [selected, setSelected] = useState<MailMessage | null>(null)
  const [query, setQuery] = useState('')
  const [unread, setUnread] = useState(0)
  const [banner, setBanner] = useState('')
  const [composeOpen, setComposeOpen] = useState(false)
  const [composeTo, setComposeTo] = useState('')
  const [phoneQr, setPhoneQr] = useState<string | null>(null)
  const [narrow, setNarrow] = useState(false)

  const rootRef = useRef<HTMLDivElement>(null)
  const folderRef = useRef<FolderId>('inbox')
  const bootedRef = useRef(false)

  const meta = session ? providerMeta(session.provider) : null

  const expireSession = useCallback(() => {
    clearSession()
    folderRef.current = 'inbox'
    setSession(null)
    setFolder('inbox')
    setMessages([])
    setSelected(null)
    setUnread(0)
    setBanner('')
    setComposeOpen(false)
    logSecEvent('mail', 'session token rejected by server — signed out automatically', 'warn')
    notify({ title: '🔐 Mail session expired', body: 'Sign in again to reopen your encrypted mailbox.', kind: 'warn' })
  }, [notify])

  const loadMessages = useCallback(async (s: MailSession, f: FolderId, opts?: { silent?: boolean }) => {
    if (!opts?.silent) setListLoading(true)
    try {
      const res = await fetch(
        `/api/mail/${s.accountId}/messages?folder=${f}&token=${encodeURIComponent(s.token)}`
      )
      if (res.status === 401) {
        expireSession()
        return
      }
      const data = (await res.json()) as MessagesRes
      if (!data.ok) {
        if (f === folderRef.current) setBanner(data.message || 'Could not load this folder.')
        return
      }
      if (f === folderRef.current) {
        setBanner('')
        setMessages(data.messages)
      }
      if (f === 'inbox') setUnread(data.messages.filter((m) => !m.read).length)
    } catch {
      if (f === folderRef.current) setBanner('Network error — the mail cloud is unreachable.')
    } finally {
      if (!opts?.silent) setListLoading(false)
    }
  }, [])

  const refreshUnread = useCallback(async (s: MailSession) => {
    try {
      const res = await fetch(
        `/api/mail/${s.accountId}/messages?folder=inbox&token=${encodeURIComponent(s.token)}`
      )
      if (res.status === 401) {
        expireSession()
        return
      }
      const data = (await res.json()) as MessagesRes
      if (data.ok) setUnread(data.messages.filter((m) => !m.read).length)
    } catch {
      /* best-effort badge refresh */
    }
  }, [])

  /* boot: restore persisted session, then load the inbox (runs once — ref-guard) */
  useEffect(() => {
    if (bootedRef.current) return
    bootedRef.current = true
    const restored = loadSession()
    if (restored) {
      setSession(restored)
      void loadMessages(restored, 'inbox')
      if (args?.compose === true) setComposeOpen(true)
    }
    setBooted(true)
  }, [])

  /* narrow detection: hide the reading pane until a message is picked.
     Depends on booted — the measured root only exists after session restore. */
  useEffect(() => {
    if (!booted) return
    const el = rootRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) setNarrow(entry.contentRect.width < 860)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [booted])

  const switchFolder = useCallback(
    (f: FolderId) => {
      if (!session) return
      folderRef.current = f
      setFolder(f)
      setSelected(null)
      void loadMessages(session, f)
    },
    [session, loadMessages]
  )

  const refresh = useCallback(() => {
    if (!session) return
    void loadMessages(session, folderRef.current)
    if (folderRef.current !== 'inbox') void refreshUnread(session)
  }, [session, loadMessages, refreshUnread])

  const openMessage = useCallback(
    async (m: MailMessage) => {
      setSelected(m)
      if (m.read || !session) return
      /* optimistic: mark read locally, confirm on the server */
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, read: true } : x)))
      setSelected((prev) => (prev && prev.id === m.id ? { ...prev, read: true } : prev))
      if (folderRef.current === 'inbox') setUnread((u) => Math.max(0, u - 1))
      try {
        const res = await fetch(`/api/mail/${session.accountId}/messages/${m.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: session.token, read: true }),
        })
        if (res.status === 401) expireSession()
      } catch {
        /* offline — optimistic read state is fine */
      }
    },
    [session, expireSession]
  )

  const toggleStar = useCallback(
    async (m: MailMessage) => {
      if (!session) return
      const next = !m.starred
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, starred: next } : x)))
      setSelected((prev) => (prev && prev.id === m.id ? { ...prev, starred: next } : prev))
      try {
        const res = await fetch(`/api/mail/${session.accountId}/messages/${m.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: session.token, starred: next }),
        })
        if (res.status === 401) expireSession()
      } catch {
        /* optimistic */
      }
    },
    [session, expireSession]
  )

  const deleteMessage = useCallback(
    async (m: MailMessage) => {
      if (!session) return
      try {
        const res = await fetch(
          `/api/mail/${session.accountId}/messages/${m.id}?token=${encodeURIComponent(session.token)}`,
          { method: 'DELETE' }
        )
        if (res.status === 401) {
          expireSession()
          return
        }
        const data = (await res.json()) as DeleteRes
        if (!data.ok) return
        logSecEvent(
          'mail',
          data.purged
            ? `message purged from trash: "${m.subject || '(no subject)'}"`
            : `message moved to trash: "${m.subject || '(no subject)'}"`,
          data.purged ? 'warn' : 'allow'
        )
        setSelected((prev) => (prev && prev.id === m.id ? null : prev))
        await loadMessages(session, folderRef.current)
        if (folderRef.current !== 'inbox') void refreshUnread(session)
      } catch {
        setBanner('Network error — could not delete the message.')
      }
    },
    [session, expireSession, loadMessages, refreshUnread]
  )

  const handleLogin = useCallback(
    (s: MailSession) => {
      folderRef.current = 'inbox'
      setSession(s)
      setFolder('inbox')
      setSelected(null)
      setMessages([])
      setUnread(0)
      setBanner('')
      logSecEvent('mail', `OAuth sign-in ${s.address} (${s.provider}) · key ${fmtKeyFp(s.keyId)}`)
      notify({
        title: '📧 Mailbox ready',
        body: `${s.address} — AES-256 at rest, TLS 1.3 in transit`,
        kind: 'success',
      })
      void loadMessages(s, 'inbox')
    },
    [loadMessages, notify]
  )

  const signOut = useCallback(() => {
    clearSession()
    logSecEvent('mail', 'user signed out — local session key wiped')
    folderRef.current = 'inbox'
    setSession(null)
    setFolder('inbox')
    setMessages([])
    setSelected(null)
    setQuery('')
    setUnread(0)
    setBanner('')
    setComposeOpen(false)
  }, [])

  const handleSent = useCallback(
    (info: { to: string; delivered: 'inbox' | 'relay'; message: string }) => {
      setComposeOpen(false)
      notify({ title: '📤 Message sent', body: info.message, kind: 'success' })
      if (session) void loadMessages(session, 'sent', { silent: true })
    },
    [session, loadMessages, notify]
  )

  const closeCompose = useCallback(() => {
    setComposeOpen(false)
    setComposeTo('')
  }, [])

  /** save a mail attachment into the OS File Manager (Downloads) */
  const saveAttachment = useCallback(async (a: MailAttachment): Promise<void> => {
    try {
      const res = await fetch(`/api/files/${a.id}`)
      if (!res.ok) throw new Error(`fetch ${res.status}`)
      const blob = await res.blob()
      await fsLoad()
      await fs.addFile('downloads', a.name, {
        blob,
        mime: a.mime || blob.type,
        size: a.size,
        meta: { fromMail: true, savedAt: Date.now() },
      })
      notify({ title: '💾 Saved to Downloads', body: `${a.name} — open File Manager to see it`, kind: 'success' })
    } catch {
      notify({ title: 'Could not save attachment', body: a.name, kind: 'error' })
    }
  }, [notify])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return messages
    return messages.filter((m) => {
      const inTo = folder === 'sent' && m.toAddr.toLowerCase().includes(q)
      return (
        m.subject.toLowerCase().includes(q) ||
        m.fromName.toLowerCase().includes(q) ||
        m.fromAddr.toLowerCase().includes(q) ||
        inTo
      )
    })
  }, [messages, query, folder])

  /* boot placeholder while the persisted session is being restored */
  if (!booted) {
    return (
      <AppShell className="relative">
        <Loading label="Restoring secure session…" />
      </AppShell>
    )
  }

  const activeFolderMeta = FOLDERS.find((f) => f.id === folder) ?? FOLDERS[0]

  return (
    <AppShell className="relative">
      <Toolbar>
        <Mail className="h-4 w-4 flex-none text-amber-400" />
        <span className="flex-none text-sm font-semibold text-slate-100">Mail</span>
        <span className="flex-none text-slate-600">·</span>
        <span className="min-w-0 truncate text-sm text-slate-300">{folderLabel(folder)}</span>
        {folder === 'inbox' && unread > 0 && (
          <span className="flex-none rounded-full bg-amber-500/20 px-1.5 text-[10px] font-semibold text-amber-300">
            {unread}
          </span>
        )}
        <div className="min-w-2 flex-1" />
        <TBtn onClick={() => { void makeQr(mailAppUrl()).then(setPhoneQr) }} title="Open Mail on your phone (QR)">
          <Smartphone className="h-3.5 w-3.5" /> Phone
        </TBtn>
        <TBtn onClick={refresh} title="Refresh mailbox" disabled={!session || listLoading}>
          <RefreshCw className={`h-3.5 w-3.5 ${listLoading ? 'animate-spin' : ''}`} /> Refresh
        </TBtn>
        <button
          type="button"
          onClick={() => setComposeOpen(true)}
          disabled={!session}
          className="flex h-8 flex-none items-center gap-1.5 rounded-md bg-amber-500 px-3 text-xs font-semibold text-black shadow transition-colors hover:bg-amber-400 disabled:opacity-40"
        >
          <Pencil className="h-3.5 w-3.5" /> Compose
        </button>
      </Toolbar>

      {banner && (
        <div
          role="alert"
          className="flex flex-none items-center gap-2 border-b border-rose-500/25 bg-rose-950/40 px-3 py-1.5 text-[11px] text-rose-200"
        >
          <AlertTriangle className="h-3.5 w-3.5 flex-none" />
          <span className="min-w-0 flex-1">{banner}</span>
          <button
            type="button"
            onClick={() => setBanner('')}
            aria-label="Dismiss error"
            className="flex-none rounded p-0.5 hover:bg-white/10"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {!session ? (
        <MailSignIn onDone={handleLogin} />
      ) : (
        <div ref={rootRef} className="flex min-h-0 flex-1">
          {/* ---------- left sidebar ---------- */}
          {!(narrow && selected) && (
            <aside className="flex w-48 flex-none flex-col border-r border-white/10 bg-[#0d1119]">
              <div className="m-2 rounded-lg border border-white/10 bg-white/[0.04] p-2.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-white text-neutral-900">
                    {meta && <meta.Logo className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-slate-100">{session.displayName}</div>
                    <div className="truncate text-[10px] text-slate-400">{session.address}</div>
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500">
                  <Fingerprint className="h-3 w-3 flex-none text-sky-400/80" />
                  <span className="font-mono">Key FP: {fmtKeyFp(session.keyId)}</span>
                </div>
              </div>

              <nav className="flex-1 space-y-0.5 overflow-y-auto px-2" aria-label="Mail folders">
                {FOLDERS.map((f) => {
                  const active = f.id === folder
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => switchFolder(f.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                        active
                          ? 'bg-amber-500/15 font-semibold text-amber-200'
                          : 'text-slate-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <f.Icon className={`h-3.5 w-3.5 flex-none ${active ? 'text-amber-300' : 'text-slate-500'}`} />
                      <span className="min-w-0 flex-1 text-left">{f.label}</span>
                      {f.id === 'inbox' && unread > 0 && (
                        <span className="flex-none rounded-full bg-amber-500/20 px-1.5 text-[10px] font-semibold text-amber-300">
                          {unread}
                        </span>
                      )}
                    </button>
                  )
                })}
              </nav>

              <div className="border-t border-white/10 p-2">
                <button
                  type="button"
                  onClick={signOut}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[11px] font-medium text-rose-300 transition-colors hover:bg-rose-500/10"
                >
                  <LogOut className="h-3.5 w-3.5 flex-none" /> Sign out
                </button>
              </div>
            </aside>
          )}

          {/* ---------- middle message list ---------- */}
          {!(narrow && selected) && (
            <section className="flex w-80 flex-none flex-col border-r border-white/10" aria-label="Message list">
              <div className="relative flex-none border-b border-white/10 p-2">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={folder === 'sent' ? 'Search subject or recipient' : 'Search subject or sender'}
                  aria-label="Search messages"
                  className="h-8 w-full rounded-md border border-white/10 bg-white/[0.04] pl-8 pr-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400/50 focus:outline-none"
                />
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto os-scroll">
                {listLoading ? (
                  <Loading label="Loading mail…" />
                ) : visible.length === 0 ? (
                  query ? (
                    <EmptyState
                      icon={<Search className="h-9 w-9 text-slate-600" />}
                      title="No matches"
                      sub={`Nothing in ${folderLabel(folder)} matches “${query}”.`}
                    />
                  ) : (
                    <EmptyState
                      icon={<activeFolderMeta.Icon className="h-9 w-9 text-slate-600" />}
                      title={`${folderLabel(folder)} is empty`}
                      sub={EMPTY_SUBS[folder]}
                    />
                  )
                ) : (
                  visible.map((m) => {
                    const who = folder === 'sent' ? m.toAddr : m.fromName || m.fromAddr
                    return (
                      <div
                        key={m.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void openMessage(m)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            void openMessage(m)
                          }
                        }}
                        className={`group relative cursor-pointer border-b border-white/5 px-3 py-2.5 transition-colors ${
                          selected?.id === m.id ? 'bg-amber-500/10' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {!m.read && <span className="h-1.5 w-1.5 flex-none rounded-full bg-amber-400" aria-label="Unread" />}
                          <span
                            className={`min-w-0 flex-1 truncate text-xs ${
                              m.read ? 'text-slate-300' : 'font-semibold text-slate-100'
                            }`}
                          >
                            {who}
                          </span>
                          {m.starred && <Star className="h-3 w-3 flex-none fill-amber-400 text-amber-400" />}
                          <span className="flex-none text-[10px] text-slate-500">{fmtDate(m.date)}</span>
                        </div>
                        <div
                          className={`mt-0.5 truncate text-xs ${
                            m.read ? 'text-slate-400' : 'font-medium text-slate-200'
                          }`}
                        >
                          {m.subject || '(no subject)'}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500">
                            {snippetOf(m.body)}
                          </span>
                          {m.attachments.length > 0 && (
                            <Paperclip className="h-3 w-3 flex-none text-slate-500" aria-label="Has attachments" />
                          )}
                        </div>

                        {/* hover actions: star + trash */}
                        <div className="absolute right-2 top-1/2 z-10 hidden -translate-y-1/2 items-center gap-0.5 rounded-md border border-white/10 bg-[#141927] p-0.5 shadow-lg group-hover:flex">
                          <button
                            type="button"
                            title={m.starred ? 'Remove star' : 'Star message'}
                            aria-label={m.starred ? 'Remove star' : 'Star message'}
                            onClick={(e) => {
                              e.stopPropagation()
                              void toggleStar(m)
                            }}
                            className="flex h-6 w-6 items-center justify-center rounded hover:bg-white/10"
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${m.starred ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`}
                            />
                          </button>
                          <button
                            type="button"
                            title={folder === 'trash' ? 'Delete forever' : 'Move to trash'}
                            aria-label={folder === 'trash' ? 'Delete forever' : 'Move to trash'}
                            onClick={(e) => {
                              e.stopPropagation()
                              void deleteMessage(m)
                            }}
                            className="flex h-6 w-6 items-center justify-center rounded text-rose-300 hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              {!listLoading && visible.length > 0 && (
                <div className="flex-none border-t border-white/10 px-3 py-1.5 text-[10px] text-slate-500">
                  {visible.length} message{visible.length === 1 ? '' : 's'}
                  {unread > 0 && folder === 'inbox' ? ` · ${unread} unread` : ''}
                </div>
              )}
            </section>
          )}

          {/* ---------- right reading pane ---------- */}
          {(selected || !narrow) && (
            <section className="flex min-w-0 flex-1 flex-col bg-[#0f1320]" aria-label="Reading pane">
              {selected ? (
                <>
                  <div className="flex flex-none items-start gap-3 border-b border-white/10 px-4 py-3">
                    {narrow && (
                      <button
                        type="button"
                        onClick={() => setSelected(null)}
                        aria-label="Back to message list"
                        title="Back"
                        className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-slate-100"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                    )}
                    <span
                      className={`mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-full text-sm font-semibold ${avatarTone(
                        selected.fromAddr || selected.toAddr
                      )}`}
                      aria-hidden="true"
                    >
                      {folder === 'sent'
                        ? initialOf(session.displayName, session.address)
                        : initialOf(selected.fromName, selected.fromAddr)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-base font-semibold text-slate-100">
                        {selected.subject || '(no subject)'}
                      </h2>
                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                        <span className="font-medium text-slate-300">
                          {folder === 'sent' ? session.displayName : selected.fromName || selected.fromAddr}
                        </span>
                        <span className="text-slate-500">
                          {folder === 'sent' ? ` → ${selected.toAddr}` : ` <${selected.fromAddr}>`}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        to {folder === 'sent' ? selected.toAddr : 'you'} · {fmtFullDate(selected.date)}
                      </div>
                    </div>
                    <div className="flex flex-none items-center gap-1">
                      <span
                        className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium sm:flex ${
                          selected.secure
                            ? 'border-sky-400/25 bg-sky-500/10 text-sky-300'
                            : 'border-amber-400/25 bg-amber-500/10 text-amber-300'
                        }`}
                      >
                        {selected.secure ? (
                          <>
                            <ShieldCheck className="h-3 w-3" /> Encrypted · verified
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-3 w-3" /> Unverified relay
                          </>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => void toggleStar(selected)}
                        title={selected.starred ? 'Remove star' : 'Star message'}
                        aria-label={selected.starred ? 'Remove star' : 'Star message'}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/10"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            selected.starred ? 'fill-amber-400 text-amber-400' : 'hover:text-amber-300'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteMessage(selected)}
                        title={folder === 'trash' ? 'Delete forever' : 'Move to trash'}
                        aria-label={folder === 'trash' ? 'Delete forever' : 'Move to trash'}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {selected.attachments.length > 0 && (
                    <div className="flex flex-none flex-wrap gap-1.5 border-b border-white/10 px-4 py-2">
                      {selected.attachments.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => window.open(`/api/files/${a.id}`, '_blank', 'noopener')}
                          title="Open attachment in a new tab"
                          className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.05] px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-sky-400/40 hover:text-sky-200"
                        >
                          <Paperclip className="h-3 w-3 flex-none text-slate-500" />
                          <span className="max-w-40 truncate">{a.name}</span>
                          <span className="flex-none text-slate-500">{fmtBytes(a.size)}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3">
                    <MailBody
                      body={selected.body}
                      onComposeTo={(addr) => {
                        setComposeTo(addr)
                        setComposeOpen(true)
                      }}
                    />
                  </div>
                </>
              ) : (
                <EmptyState
                  icon={<MailOpen className="h-10 w-10 text-slate-600" />}
                  title="No message selected"
                  sub="Pick a message from the list. Every delivery is verified by Security Core — attachments and archive items live in File Manager ▸ Archive."
                />
              )}
            </section>
          )}
        </div>
      )}

      {composeOpen && session && (
        <ComposeModal
          session={session}
          initialTo={composeTo}
          onClose={closeCompose}
          onSent={handleSent}
          onExpired={expireSession}
        />
      )}

      {phoneQr && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-label="Open Mail on your phone">
          <div className="relative w-full max-w-xs rounded-xl bg-[#141926] p-5 text-center shadow-2xl">
            <button type="button" onClick={() => setPhoneQr(null)} className="absolute right-2 top-2 rounded p-1 text-slate-400 hover:text-white" aria-label="Close phone QR">
              <X className="h-4 w-4" />
            </button>
            <div className="text-sm font-semibold text-slate-100">Open Mail on your phone</div>
            <div className="mt-1 text-[11px] text-slate-400">Scan — it opens the REDSEC Mobile Mail app in the phone browser, already connected to this account.</div>
            <img src={phoneQr} alt="QR code opening the REDSEC mobile Mail app" className="mx-auto mt-3 h-48 w-48 rounded-lg bg-white p-1.5" />
            <div className="mt-2 break-all text-[10px] text-slate-500">{mailAppUrl()}</div>
          </div>
        </div>
      )}
    </AppShell>
  )
}
