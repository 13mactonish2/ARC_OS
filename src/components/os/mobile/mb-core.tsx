// REDSEC 5.0 — Task 16/18, mobile core apps for the RedSec Mobile VM.
// Browser · Notes · Calculator · Clock · Calendar · Weather · Files · Settings.
// Notes, Calendar and Files read/write the SAME virtual FS + localStorage keys
// as the PC apps; Settings manages accent, theme and phone identity.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight, Plus, Trash2, FileText, CloudSun, FolderOpen, File as FileIcon,
  Link2, Loader2, Smartphone, Palette, Sun, Moon, Info, Unlink, Check, ChevronLeft, ChevronRight,
} from 'lucide-react'
import { fs, fmtSize, fsIsImage } from '@/lib/os/fs'
import type { FSNode } from '@/lib/os/types'
import { phoneLoadPrefs, phoneSavePrefs, phoneLoadSync, MB_ACCENTS, type PhonePrefs } from '@/lib/os/mobilelink'
import { MbBar, MbEmpty, useMb, timeAgo } from './mb-shared'

/* ================================================================== */
/* Browser — URL bar + REDSEC proxy, bookmarks row                     */
/* ================================================================== */

const DIRECT_OK = [
  'youtube.com', 'www.youtube.com', 'wikipedia.org', 'en.wikipedia.org',
  'myinstants.com', 'www.myinstants.com', 'eaglercraft.com',
]

function frameUrl(raw: string): string {
  let u = raw.trim()
  if (!u) return ''
  if (!/^https?:\/\//i.test(u)) {
    u = /\s|^[^./]+\.[a-z]{2,}$/i.test(u) ? `https://duckduckgo.com/?q=${encodeURIComponent(u)}` : `https://${u}`
  }
  try {
    const host = new URL(u).hostname
    return DIRECT_OK.some((d) => host === d || host.endsWith(`.${d}`)) ? u : `/api/proxy?url=${encodeURIComponent(u)}`
  } catch {
    return u
  }
}

const M_BOOKMARKS = ['https://www.wikipedia.org', 'https://www.myinstants.com', 'https://eaglercraft.com', 'https://duckduckgo.com']

export function MbBrowser() {
  const [url, setUrl] = useState('')
  const [src, setSrc] = useState('')
  const [viaProxy, setViaProxy] = useState(false)
  const [history, setHistory] = useState<string[]>([])

  const go = (raw: string) => {
    const f = frameUrl(raw)
    if (!f) return
    setSrc(f)
    setViaProxy(f.startsWith('/api/proxy'))
    setUrl(raw.startsWith('/api/proxy') ? '' : raw)
    setHistory((h) => [raw, ...h.filter((x) => x !== raw)].slice(0, 12))
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar
        title="Browser"
        subtitle={src ? (viaProxy ? 'via REDSEC proxy' : 'direct') : 'search or type a URL'}
        right={
          src ? (
            <button type="button" onClick={() => { setSrc(''); setUrl('') }} className="rounded-full px-2.5 py-1 text-[10px] font-bold" style={{ color: 'var(--mb-accent)' }}>
              Close
            </button>
          ) : undefined
        }
      />
      {!src ? (
        <div className="flex flex-1 flex-col px-4 py-4">
          <div className="flex gap-2">
            <input
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && go(url)}
              placeholder="Search or enter address"
              inputMode="url"
              className="min-w-0 flex-1 rounded-full border px-4 py-2.5 text-[12px] outline-none"
              style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)' }}
            />
            <button type="button" onClick={() => go(url)} aria-label="Go" className="flex h-10 w-10 flex-none items-center justify-center rounded-full text-white" style={{ background: 'var(--mb-accent)' }}>
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-4 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--mb-dim)' }}>Bookmarks</div>
          <div className="mt-2 grid gap-1.5">
            {M_BOOKMARKS.map((b) => (
              <button key={b} type="button" onClick={() => go(b)} className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-left" style={{ background: 'var(--mb-card)' }}>
                <Link2 className="h-3.5 w-3.5 flex-none" style={{ color: 'var(--mb-accent)' }} />
                <span className="truncate text-[11.5px]" style={{ color: 'var(--mb-text)' }}>{b.replace(/^https?:\/\//, '')}</span>
              </button>
            ))}
          </div>
          {history.length > 0 && (
            <>
              <div className="mt-4 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--mb-dim)' }}>Recent</div>
              <div className="mt-2 grid gap-1.5">
                {history.slice(0, 6).map((h, i) => (
                  <button key={`${h}_${i}`} type="button" onClick={() => go(h)} className="truncate rounded-xl px-3 py-2 text-left text-[11px]" style={{ background: 'var(--mb-card)', color: 'var(--mb-dim)' }}>
                    {h}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <iframe src={src} className="min-h-0 flex-1 border-0 bg-white" title="Browser" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" />
      )}
    </div>
  )
}

/* ================================================================== */
/* Notes — same virtual FS 'documents' store as the PC Notes app       */
/* ================================================================== */

interface NoteRow { id: string; name: string; at: number }

export function MbNotes() {
  const { hubEvent } = useMb()
  const [notes, setNotes] = useState<NoteRow[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [dirty, setDirty] = useState(false)

  const refresh = useCallback(() => {
    try {
      const list = fs
        .children('documents')
        .filter((n) => n.kind === 'file' && (n.meta as { kind?: string } | undefined)?.kind === 'note')
        .map((n) => ({ id: n.id, name: (n.meta as { title?: string } | undefined)?.title || n.name.replace(/\.note\.html$/, ''), at: n.modifiedAt }))
      list.sort((a, b) => b.at - a.at)
      setNotes(list)
    } catch {
      setNotes([])
    }
  }, [])

  useEffect(() => {
    const t0 = setTimeout(refresh, 0)
    const t = setInterval(refresh, 3000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [refresh])

  const openNote = async (n: NoteRow) => {
    const node = fs.get(n.id)
    const t = node ? await fs.readText(node).catch(() => '') : ''
    setOpenId(n.id)
    setTitle(n.name)
    setText(t.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    setDirty(false)
  }

  const save = async () => {
    const html = `<div>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br/>')}</div>`
    if (openId) await fs.trash(openId).catch(() => {})
    const node = await fs.addFile('documents', `${title || 'Note'}.note.html`, {
      mime: 'text/html',
      meta: { kind: 'note', text: html, title: title || 'Note' },
    })
    setOpenId(node.id)
    setDirty(false)
    refresh()
    hubEvent({ title: 'Note saved', body: title || 'Note', kind: 'system' })
  }

  const del = async (id: string) => {
    await fs.trash(id).catch(() => {})
    if (openId === id) { setOpenId(null); setText(''); setTitle('') }
    refresh()
  }

  if (openId || (openId === null && title && dirty)) {
    return (
      <div className="flex h-full flex-col">
        <MbBar
          title={title || 'New note'}
          subtitle={dirty ? 'unsaved changes' : 'saved in Documents'}
          onBack={() => { setOpenId(null); setTitle(''); setText(''); setDirty(false); refresh() }}
          right={
            <button type="button" onClick={() => void save()} className="rounded-full px-3 py-1 text-[11px] font-bold text-white" style={{ background: 'var(--mb-accent)' }}>
              Save
            </button>
          }
        />
        <input
          value={title}
          onChange={(e) => { setTitle(e.target.value); setDirty(true) }}
          placeholder="Title"
          className="mx-3 mt-3 rounded-xl border px-3 py-2 text-[13px] font-semibold outline-none"
          style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)' }}
        />
        <textarea
          value={text}
          onChange={(e) => { setText(e.target.value); setDirty(true) }}
          placeholder="Start typing…"
          rows={14}
          className="mx-3 mb-3 mt-2 min-h-0 flex-1 rounded-xl border px-3 py-2.5 text-[12.5px] leading-relaxed outline-none"
          style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)', resize: 'none' }}
        />
      </div>
    )
  }

  return (
    <div className="relative flex h-full flex-col">
      <MbBar title="Notes" subtitle={`${notes.length} note(s) · shared with PC`} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {notes.length === 0 ? (
          <MbEmpty icon={<FileText className="h-8 w-8" style={{ color: 'var(--mb-dim)' }} />} text="No notes yet — tap + to write one. Notes sync with the PC Notes app through the same Documents store." />
        ) : (
          notes.map((n) => (
            <div key={n.id} className="mb-1.5 flex items-center gap-2 rounded-xl px-3 py-2.5" style={{ background: 'var(--mb-card)' }}>
              <button type="button" onClick={() => void openNote(n)} className="min-w-0 flex-1 text-left">
                <div className="truncate text-[12px] font-semibold" style={{ color: 'var(--mb-text)' }}>{n.name}</div>
                <div className="text-[9.5px]" style={{ color: 'var(--mb-dim)' }}>edited {timeAgo(n.at)} ago</div>
              </button>
              <button type="button" onClick={() => void del(n.id)} aria-label="Delete note" className="rounded-full p-1.5" style={{ color: 'var(--mb-dim)' }}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
      <button
        type="button"
        onClick={() => { setOpenId('new'); setTitle(''); setText(''); setDirty(true) }}
        className="absolute bottom-4 right-4 flex h-12 w-12 items-center justify-center rounded-full text-white shadow-lg active:scale-95"
        style={{ background: 'var(--mb-accent)' }}
        aria-label="New note"
      >
        <Plus className="h-5 w-5" />
      </button>
    </div>
  )
}

/* ================================================================== */
/* Calculator — RedSec grid                                              */
/* ================================================================== */

export function MbCalc() {
  const [expr, setExpr] = useState('')
  const [error, setError] = useState(false)

  const calcOf = (e: string): string | null => {
    try {
      const v = Function(`"use strict";return (${e.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-') || 0})`)()
      return typeof v === 'number' && isFinite(v) ? String(Math.round(v * 1e10) / 1e10) : null
    } catch {
      return null
    }
  }

  /** live preview derived during render — no effects needed */
  const preview = calcOf(expr) ?? expr
  const out = error ? 'Error' : preview

  const evaluate = () => {
    const r = calcOf(expr)
    if (r === null) {
      setError(true)
      return
    }
    setError(false)
    setExpr(r)
  }
  const keys = ['C', '( )', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '±', '0', '.', '=']

  const tap = (k: string) => {
    if (k === 'C') { setExpr(''); setError(false); return }
    if (k === '=') return evaluate()
    if (k === '±') { setExpr((e) => (e.startsWith('-') ? e.slice(1) : `-${e}`)); return }
    if (k === '( )') {
      setExpr((e) => {
        const opens = (e.match(/\(/g) || []).length
        const closes = (e.match(/\)/g) || []).length
        return opens > closes && /[\d)]$/.test(e) ? `${e})` : `${e}(`
      })
      return
    }
    setExpr((e) => e + k)
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Calculator" subtitle="RedSec keypad" />
      <div className="flex flex-none flex-col items-end justify-end px-4 pb-2 pt-5">
        <div className="w-full truncate text-right text-[13px]" style={{ color: 'var(--mb-dim)' }}>{expr || '\u00A0'}</div>
        <div className="w-full truncate text-right text-[34px] font-light leading-tight" style={{ color: 'var(--mb-text)' }}>{out}</div>
      </div>
      <div className="grid flex-1 grid-cols-4 gap-1.5 px-3 pb-3">
        {keys.map((k) => {
          const isOp = ['÷', '×', '−', '+'].includes(k)
          const isEq = k === '='
          return (
            <button
              key={k}
              type="button"
              onClick={() => tap(k)}
              className="rounded-xl text-[16px] font-medium active:scale-95"
              style={{
                background: isEq ? 'var(--mb-accent)' : isOp ? 'var(--mb-card2)' : 'var(--mb-card)',
                color: isEq ? '#fff' : 'var(--mb-text)',
              }}
            >
              {k}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ================================================================== */
/* Clock — live time + stopwatch + world clock row                     */
/* ================================================================== */

export function MbClock() {
  const [now, setNow] = useState(() => new Date())
  const [sw, setSw] = useState(0)
  const [swOn, setSwOn] = useState(false)

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (!swOn) return
    const t = setInterval(() => setSw((s) => s + 100), 100)
    return () => clearInterval(t)
  }, [swOn])

  const fmt = (ms: number) => {
    const m = Math.floor(ms / 60000)
    const s = Math.floor((ms % 60000) / 1000)
    const cs = Math.floor((ms % 1000) / 100)
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${cs}`
  }

  const zones = [
    { label: 'London', offset: 0 },
    { label: 'New York', offset: -5 },
    { label: 'Tokyo', offset: 9 },
  ]
  const utc = now.getTime() + now.getTimezoneOffset() * 60000

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Clock" subtitle={now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} />
      <div className="flex flex-col items-center py-6">
        <div className="text-[52px] font-extralight leading-none tabular-nums" style={{ color: 'var(--mb-text)' }}>
          {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
        <div className="mt-1 text-[11px]" style={{ color: 'var(--mb-dim)' }}>{now.toLocaleTimeString([], { second: '2-digit' })} seconds</div>
      </div>
      <div className="px-4">
        <div className="rounded-2xl p-3" style={{ background: 'var(--mb-card)' }}>
          <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--mb-dim)' }}>Stopwatch</div>
          <div className="mt-1 text-[26px] font-light tabular-nums" style={{ color: 'var(--mb-text)' }}>{fmt(sw)}</div>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setSwOn(!swOn)} className="flex-1 rounded-xl py-2 text-[11px] font-bold text-white" style={{ background: 'var(--mb-accent)' }}>
              {swOn ? 'Pause' : 'Start'}
            </button>
            <button type="button" onClick={() => { setSwOn(false); setSw(0) }} className="flex-1 rounded-xl py-2 text-[11px] font-bold" style={{ background: 'var(--mb-card2)', color: 'var(--mb-text)' }}>
              Reset
            </button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {zones.map((z) => (
            <div key={z.label} className="rounded-xl p-2.5 text-center" style={{ background: 'var(--mb-card)' }}>
              <div className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--mb-text)' }}>
                {new Date(utc + z.offset * 3600000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
              <div className="text-[8.5px]" style={{ color: 'var(--mb-dim)' }}>{z.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ================================================================== */
/* Calendar — same redsec5.cal.events store as the PC Calendar app     */
/* ================================================================== */

interface CalEvent { id: string; date: string; title: string; time: string; color: string }
const CAL_KEY = 'redsec5.cal.events'
const pad2 = (n: number) => String(n).padStart(2, '0')
const keyOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

export function MbCalendar() {
  const [cursor, setCursor] = useState(() => new Date())
  const [sel, setSel] = useState(() => keyOf(new Date()))
  const [events, setEvents] = useState<CalEvent[]>([])
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [time, setTime] = useState('09:00')

  const refresh = useCallback(() => {
    try {
      const arr = JSON.parse(localStorage.getItem(CAL_KEY) || '[]') as CalEvent[]
      setEvents(Array.isArray(arr) ? arr : [])
    } catch {
      setEvents([])
    }
  }, [])

  useEffect(() => {
    const t0 = setTimeout(refresh, 0)
    const t = setInterval(refresh, 5000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [refresh])

  const y = cursor.getFullYear()
  const m = cursor.getMonth()
  const first = new Date(y, m, 1).getDay()
  const days = new Date(y, m + 1, 0).getDate()
  const cells: Array<number | null> = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]

  const dayEvents = events.filter((e) => e.date === sel).sort((a, b) => a.time.localeCompare(b.time))

  const addEvent = () => {
    if (!title.trim()) return
    const next = [...events, { id: `ce_${Date.now()}`, date: sel, title: title.trim().slice(0, 60), time, color: 'rose' }]
    try { localStorage.setItem(CAL_KEY, JSON.stringify(next)) } catch { /* noop */ }
    setTitle('')
    setAdding(false)
    refresh()
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Calendar" subtitle={`${events.length} event(s) · shared with PC`} />
      <div className="flex items-center justify-between px-4 py-2">
        <button type="button" onClick={() => setCursor(new Date(y, m - 1, 1))} aria-label="Previous month" className="rounded-full p-1.5" style={{ color: 'var(--mb-dim)' }}>
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="text-[12.5px] font-semibold" style={{ color: 'var(--mb-text)' }}>
          {cursor.toLocaleDateString([], { month: 'long', year: 'numeric' })}
        </div>
        <button type="button" onClick={() => setCursor(new Date(y, m + 1, 1))} aria-label="Next month" className="rounded-full p-1.5" style={{ color: 'var(--mb-dim)' }}>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 px-3">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <div key={i} className="py-1 text-center text-[8.5px] font-bold" style={{ color: 'var(--mb-dim)' }}>{d}</div>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <div key={`x${i}`} />
          const k = `${y}-${pad2(m + 1)}-${pad2(d)}`
          const has = events.some((e) => e.date === k)
          const isToday = k === keyOf(new Date())
          const isSel = k === sel
          return (
            <button
              key={k}
              type="button"
              onClick={() => setSel(k)}
              className="relative mx-auto flex h-8 w-8 items-center justify-center rounded-full text-[11px]"
              style={{
                background: isSel ? 'var(--mb-accent)' : 'transparent',
                color: isSel ? '#fff' : isToday ? 'var(--mb-accent)' : 'var(--mb-text)',
                fontWeight: isToday || isSel ? 700 : 400,
              }}
            >
              {d}
              {has && <span className="absolute bottom-0.5 h-1 w-1 rounded-full" style={{ background: isSel ? '#fff' : 'var(--mb-accent)' }} />}
            </button>
          )
        })}
      </div>
      <div className="mt-2 flex-1 overflow-y-auto px-3">
        <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--mb-dim)' }}>{sel}</div>
        {dayEvents.map((e) => (
          <div key={e.id} className="mt-1.5 flex items-center gap-2 rounded-xl px-3 py-2" style={{ background: 'var(--mb-card)' }}>
            <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--mb-accent)' }}>{e.time}</span>
            <span className="truncate text-[11.5px]" style={{ color: 'var(--mb-text)' }}>{e.title}</span>
          </div>
        ))}
        {dayEvents.length === 0 && (
          <button type="button" onClick={() => setAdding(true)} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed py-3 text-[11px]" style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 20%, transparent)', color: 'var(--mb-dim)' }}>
            <Plus className="h-3.5 w-3.5" /> Add event at {time}
          </button>
        )}
        {adding && (
          <div className="mt-2 rounded-xl p-3" style={{ background: 'var(--mb-card)' }}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Event title" className="w-full rounded-lg border px-2.5 py-2 text-[11.5px] outline-none" style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)' }} />
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="mt-2 w-full rounded-lg border px-2.5 py-2 text-[11.5px] outline-none" style={{ borderColor: 'color-mix(in srgb, var(--mb-text) 14%, transparent)', background: 'var(--mb-bg2)', color: 'var(--mb-text)' }} />
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={addEvent} className="flex-1 rounded-lg py-1.5 text-[11px] font-bold text-white" style={{ background: 'var(--mb-accent)' }}>Save</button>
              <button type="button" onClick={() => setAdding(false)} className="flex-1 rounded-lg py-1.5 text-[11px] font-bold" style={{ background: 'var(--mb-card2)', color: 'var(--mb-text)' }}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ================================================================== */
/* WDT — World Date Time (Task 47): Clock + Calendar merged into one   */
/* mobile app with a segmented World/Date switch. Both halves keep     */
/* their own stores, shared with the PC WDT app.                       */
/* ================================================================== */

export function MbWdt() {
  const [sec, setSec] = useState<'world' | 'date'>('world')
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-none justify-center gap-1 px-3 pb-1 pt-2">
        {([['world', 'World Clock'], ['date', 'Calendar']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSec(id)}
            className="rounded-full px-4 py-1.5 text-[10.5px] font-bold transition-colors"
            style={{
              background: sec === id ? 'var(--mb-accent)' : 'var(--mb-card)',
              color: sec === id ? '#fff' : 'var(--mb-dim)',
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {sec === 'world' ? <MbClock /> : <MbCalendar />}
      </div>
    </div>
  )
}

/* ================================================================== */
/* Weather — /api/weather with city presets                            */
/* ================================================================== */

const CITIES = [
  { name: 'Mumbai', lat: 19.076, lon: 72.8777 },
  { name: 'Delhi', lat: 28.6139, lon: 77.209 },
  { name: 'London', lat: 51.5074, lon: -0.1278 },
  { name: 'New York', lat: 40.7128, lon: -74.006 },
  { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
]

interface WxNow { current?: { temperature_2m?: number; apparent_temperature?: number; weather_code?: number }; daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[]; time?: string[] } }

const WCODE: Record<number, string> = { 0: 'Clear ☀️', 1: 'Mostly clear 🌤️', 2: 'Partly cloudy ⛅', 3: 'Overcast ☁️', 45: 'Fog 🌫️', 48: 'Fog 🌫️', 51: 'Drizzle 🌦️', 61: 'Rain 🌧️', 63: 'Rain 🌧️', 65: 'Heavy rain ⛈️', 71: 'Snow ❄️', 80: 'Showers 🌦️', 95: 'Thunderstorm ⛈️' }

export function MbWeather() {
  const [city, setCity] = useState(CITIES[0])
  const [wx, setWx] = useState<WxNow | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (c: typeof city) => {
    setLoading(true)
    try {
      const r = await fetch(`/api/weather?lat=${c.lat}&lon=${c.lon}&place=${encodeURIComponent(c.name)}`)
      const j = await r.json()
      if (r.ok) setWx(j)
      else setWx(null)
    } catch {
      setWx(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load(city) }, [city, load])

  const cur = Math.round(wx?.current?.temperature_2m ?? 0)
  const code = wx?.current?.weather_code ?? 0

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Weather" subtitle="live · /api/weather" right={loading ? <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--mb-dim)' }} /> : undefined} />
      <div className="flex flex-none gap-1.5 overflow-x-auto px-3 py-2">
        {CITIES.map((c) => (
          <button
            key={c.name}
            type="button"
            onClick={() => setCity(c)}
            className="flex-none rounded-full px-3 py-1 text-[10px] font-semibold"
            style={{ background: city.name === c.name ? 'var(--mb-accent)' : 'var(--mb-card)', color: city.name === c.name ? '#fff' : 'var(--mb-dim)' }}
          >
            {c.name}
          </button>
        ))}
      </div>
      {wx ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 pb-6">
          <CloudSun className="h-10 w-10" style={{ color: 'var(--mb-accent)' }} />
          <div className="mt-2 text-[56px] font-extralight leading-none" style={{ color: 'var(--mb-text)' }}>{cur}°</div>
          <div className="mt-1 text-[13px]" style={{ color: 'var(--mb-text)' }}>{WCODE[code] || '—'}</div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mb-dim)' }}>
            feels {Math.round(wx?.current?.apparent_temperature ?? cur)}° · {city.name}
          </div>
          {wx?.daily?.time && (
            <div className="mt-5 w-full">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--mb-dim)' }}>5-day</div>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {(wx.daily.time || []).slice(0, 5).map((t, i) => (
                  <div key={t} className="rounded-xl p-2 text-center" style={{ background: 'var(--mb-card)' }}>
                    <div className="text-[8.5px]" style={{ color: 'var(--mb-dim)' }}>{new Date(`${t}T12:00:00`).toLocaleDateString([], { weekday: 'short' })}</div>
                    <div className="text-[12px] font-semibold" style={{ color: 'var(--mb-text)' }}>{Math.round(wx.daily?.temperature_2m_max?.[i] ?? 0)}°</div>
                    <div className="text-[9px]" style={{ color: 'var(--mb-dim)' }}>{Math.round(wx.daily?.temperature_2m_min?.[i] ?? 0)}°</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <MbEmpty text={loading ? 'Fetching…' : 'Weather unavailable right now.'} />
      )}
    </div>
  )
}

/* ================================================================== */
/* Files — same virtual FS (documents / photos / downloads)            */
/* ================================================================== */

export function MbFiles() {
  const [rows, setRows] = useState<FSNode[]>([])
  const [openText, setOpenText] = useState<{ name: string; text: string } | null>(null)
  const [imgUrl, setImgUrl] = useState<{ name: string; url: string } | null>(null)

  const refresh = useCallback(() => {
    try {
      const docs = fs.children('documents').filter((n) => (n.meta as { kind?: string } | undefined)?.kind !== 'note')
      const photos = fs.children('photos').filter((n) => n.kind === 'file')
      const downloads = fs.children('downloads').filter((n) => n.kind === 'file')
      setRows([...photos, ...docs, ...downloads].slice(0, 60))
    } catch {
      setRows([])
    }
  }, [])

  useEffect(() => {
    const t0 = setTimeout(refresh, 0)
    const t = setInterval(refresh, 4000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [refresh])

  const open = async (n: FSNode) => {
    if (fsIsImage(n)) {
      try {
        const url = await fs.blobUrl(n.id)
        setImgUrl({ name: n.name, url })
      } catch { /* noop */ }
      return
    }
    const node = fs.get(n.id)
    if (!node) return
    const text = await fs.readText(node).catch(() => '(binary file — open it on the PC)')
    setOpenText({ name: n.name, text: text.slice(0, 4000) })
  }

  if (imgUrl) {
    return (
      <div className="flex h-full flex-col">
        <MbBar title={imgUrl.name} onBack={() => setImgUrl(null)} />
        <div className="flex flex-1 items-center justify-center p-3">
          { }
          <img src={imgUrl.url} alt={imgUrl.name} className="max-h-full max-w-full rounded-xl object-contain" />
        </div>
      </div>
    )
  }

  if (openText) {
    return (
      <div className="flex h-full flex-col">
        <MbBar title={openText.name} onBack={() => setOpenText(null)} />
        <div className="flex-1 overflow-y-auto whitespace-pre-wrap p-3 text-[12px] leading-relaxed" style={{ color: 'var(--mb-text)' }}>{openText.text}</div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Files" subtitle={`${rows.length} item(s) · same FS as PC`} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {rows.length === 0 ? (
          <MbEmpty icon={<FolderOpen className="h-8 w-8" style={{ color: 'var(--mb-dim)' }} />} text="No files yet. Photos taken in the Camera and files saved on the PC appear here." />
        ) : (
          rows.map((n) => (
            <button key={n.id} type="button" onClick={() => void open(n)} className="mb-1.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left" style={{ background: 'var(--mb-card)' }}>
              <FileIcon className="h-4 w-4 flex-none" style={{ color: 'var(--mb-accent)' }} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11.5px]" style={{ color: 'var(--mb-text)' }}>{n.name}</div>
                <div className="text-[9px]" style={{ color: 'var(--mb-dim)' }}>{fmtSize(n.size || 0)} · {timeAgo(n.modifiedAt)} ago</div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  )
}

/* ================================================================== */
/* Settings — identity, accent, theme, wipe                            */
/* ================================================================== */

export function MbSettings() {
  const { accent, openApp } = useMb()
  const [prefs, setPrefs] = useState<PhonePrefs>(() => phoneLoadPrefs())
  const [wiped, setWiped] = useState(false)

  const save = (p: Partial<PhonePrefs>) => {
    const next = { ...prefs, ...p }
    setPrefs(next)
    phoneSavePrefs(next)
  }

  const sync = phoneLoadSync()

  if (wiped) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
        <Info className="h-8 w-8" style={{ color: 'var(--mb-accent)' }} />
        <div className="text-[13px] font-bold" style={{ color: 'var(--mb-text)' }}>Phone wiped</div>
        <div className="text-[11px]" style={{ color: 'var(--mb-dim)' }}>All phone-local settings and Hub events are cleared. Reload to start fresh.</div>
        <button type="button" onClick={() => window.location.reload()} className="rounded-xl px-5 py-2 text-[11px] font-bold text-white" style={{ background: 'var(--mb-accent)' }}>Reload</button>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <MbBar title="Settings" subtitle="RedSec Mobile · RedSec OS 5.0" />
      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {/* identity */}
        <div className="rounded-2xl p-3.5" style={{ background: 'var(--mb-card)' }}>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl" style={{ background: 'color-mix(in srgb, var(--mb-accent) 22%, transparent)' }}>
              <Smartphone className="h-6 w-6" style={{ color: 'var(--mb-accent)' }} />
            </div>
            <div>
              <div className="text-[13px] font-bold" style={{ color: 'var(--mb-text)' }}>RedSec Mobile</div>
              <div className="text-[9.5px]" style={{ color: 'var(--mb-dim)' }}>RedSec Mobile OS 5.0 · RedSec core · {prefs.boots} boots</div>
            </div>
          </div>
        </div>

        {/* appearance */}
        <div className="rounded-2xl p-3.5" style={{ background: 'var(--mb-card)' }}>
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4" style={{ color: 'var(--mb-accent)' }} />
            <div className="text-[12px] font-bold" style={{ color: 'var(--mb-text)' }}>Accent & theme</div>
          </div>
          <div className="mt-2.5 flex gap-2">
            {MB_ACCENTS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => save({ accent: c })}
                aria-label={`Accent ${c}`}
                className="flex h-7 w-7 items-center justify-center rounded-full border-2"
                style={{ background: c, borderColor: prefs.accent === c ? 'var(--mb-text)' : 'transparent' }}
              >
                {prefs.accent === c && <Check className="h-3.5 w-3.5 text-white" />}
              </button>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => save({ theme: 'dark' })} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-[11px] font-semibold" style={{ background: prefs.theme === 'dark' ? 'color-mix(in srgb, var(--mb-accent) 20%, transparent)' : 'var(--mb-bg2)', color: 'var(--mb-text)' }}>
              <Moon className="h-3.5 w-3.5" /> Dark
            </button>
            <button type="button" onClick={() => save({ theme: 'light' })} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-[11px] font-semibold" style={{ background: prefs.theme === 'light' ? 'color-mix(in srgb, var(--mb-accent) 20%, transparent)' : 'var(--mb-bg2)', color: 'var(--mb-text)' }}>
              <Sun className="h-3.5 w-3.5" /> Light
            </button>
          </div>
        </div>

        {/* synced data */}
        <div className="rounded-2xl p-3.5" style={{ background: 'var(--mb-card)' }}>
          <div className="text-[12px] font-bold" style={{ color: 'var(--mb-text)' }}>Mirrored from PC</div>
          {sync ? (
            <div className="mt-1.5 space-y-1 text-[10.5px]" style={{ color: 'var(--mb-dim)' }}>
              <div>owner: <span style={{ color: 'var(--mb-text)' }}>{sync.username}</span> · synced {timeAgo(sync.at)} ago</div>
              <div>mail: <span style={{ color: 'var(--mb-text)' }}>{sync.mail.signedIn ? sync.mail.address : 'not signed in'}</span></div>
              <div>chat rooms: <span style={{ color: 'var(--mb-text)' }}>{sync.chat.rooms.length}</span> · notes: <span style={{ color: 'var(--mb-text)' }}>{sync.counts.notes}</span> · photos: <span style={{ color: 'var(--mb-text)' }}>{sync.counts.photos}</span></div>
            </div>
          ) : (
            <div className="mt-1 text-[10.5px]" style={{ color: 'var(--mb-dim)' }}>No sync yet — enter this device with the QR or 6-digit code from Mobile Link on the PC and it lands here.</div>
          )}
          <button type="button" onClick={() => openApp('hub')} className="mt-2 w-full rounded-xl py-2 text-[11px] font-bold" style={{ background: 'var(--mb-card2)', color: 'var(--mb-text)' }}>
            Open RedSec Hub
          </button>
        </div>

        {/* danger */}
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.removeItem('redsec5.mobile.events.v1')
              localStorage.removeItem('redsec5.mobile.sync.v1')
              localStorage.removeItem('redsec5.mobile.os.v1')
              localStorage.removeItem('redsec5.mobile.token.v1')
            } catch { /* noop */ }
            setWiped(true)
          }}
          className="mb-2 flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-[11.5px] font-bold"
          style={{ background: 'color-mix(in srgb, #ef4444 14%, transparent)', color: '#f87171' }}
        >
          <Unlink className="h-4 w-4" /> Security wipe (phone data only)
        </button>
      </div>
    </div>
  )
}

