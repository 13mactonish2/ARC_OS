// REDSEC v6.0 — Provide App (voice command hub + on-screen keyboard control)
// Task 58 — the app is also the AI activation hub: BlueStringRay-N1 lives in
// the Terminal (AI command) and its QR + 6-digit Suite license is activated
// right here — for every app the AI controls. The terminal AI itself stays
// free & unchanged.
'use client'

import React, { useEffect, useRef, useState } from 'react'
import { useOS } from '@/lib/os/store'
import { voiceEngine } from '@/lib/os/speech'
import { AppShell } from './_shared'
import { AiActivationModal } from './AiActivationModal'
import { AI_SUITE_PACKS, aiLicenseStatus, fmtPackTerm, fmtExpiry, useSuite } from '@/lib/os/suite'
import { BadgeCheck, Mic, MicOff, Keyboard, Search, Send, Sparkles, Info, Volume2, Command, TerminalSquare } from 'lucide-react'

type Cmd = { cmd: string; desc: string; group: string }

const COMMANDS: Cmd[] = [
  { cmd: 'open <app>', desc: 'Launch any app — "open camera", "open settings"', group: 'Windows & apps' },
  { cmd: 'close', desc: 'Close the focused window — Esc or Alt+F4 works too', group: 'Windows & apps' },
  { cmd: 'close all', desc: 'Close every open window at once', group: 'Windows & apps' },
  { cmd: 'maximize', desc: 'Maximize the focused window', group: 'Windows & apps' },
  { cmd: 'minimize', desc: 'Minimize the focused window', group: 'Windows & apps' },
  { cmd: 'next desktop / previous desktop', desc: 'Switch virtual desktops — same as Win+Ctrl+←/→', group: 'Windows & apps' },
  { cmd: 'new desktop', desc: 'Create another virtual desktop (Win+Ctrl+D)', group: 'Windows & apps' },
  { cmd: 'switch to desktop 2', desc: 'Jump straight to a numbered desktop', group: 'Windows & apps' },
  { cmd: 'task view', desc: 'Open the Task View overview (Win+Tab)', group: 'Windows & apps' },
  { cmd: 'move window to desktop 2', desc: 'Send the focused window to another desktop', group: 'Windows & apps' },
  { cmd: 'uninstall <app>', desc: 'Uninstall an installed app — "uninstall snake"', group: 'Windows & apps' },
  { cmd: 'what time', desc: 'Speaks the current OS clock time', group: 'Time & date' },
  { cmd: 'what date / today', desc: 'Speaks today\u2019s full date', group: 'Time & date' },
  { cmd: 'wifi on / wifi off', desc: 'Toggle WiFi — web apps react instantly', group: 'System toggles' },
  { cmd: 'bluetooth on / off', desc: 'Toggle Bluetooth', group: 'System toggles' },
  { cmd: 'airplane mode on / off', desc: 'Kill or restore all radios', group: 'System toggles' },
  { cmd: 'night light on / off', desc: 'Toggle the warm-screen filter', group: 'System toggles' },
  { cmd: 'sharing on / off', desc: 'Toggle file sharing / hotspot', group: 'System toggles' },
  { cmd: 'volume up / down', desc: 'Adjust volume by 10% — "volume up 20"', group: 'Levels' },
  { cmd: 'volume mixer', desc: 'Opens the per-app volume mixer panel', group: 'Levels' },
  { cmd: 'mute <app> / unmute <app>', desc: 'Mute or restore an app\u2019s audio — "mute youtube"', group: 'Levels' },
  { cmd: 'solo <app> / solo off', desc: 'Hear only one app — everything else is muted — "solo youtube"', group: 'Levels' },
  { cmd: 'brightness up / down', desc: 'Adjust screen brightness by 10%', group: 'Levels' },
  { cmd: 'shut down', desc: 'Powers the OS off', group: 'Power' },
  { cmd: 'restart / reboot', desc: 'Restarts the OS', group: 'Power' },
  { cmd: 'sleep', desc: 'Puts the OS to sleep', group: 'Power' },
  { cmd: 'lock', desc: 'Locks the OS — L or Win+L works too, unlock with your password', group: 'Power' },
  { cmd: 'screenshot', desc: 'Takes a screenshot — same as pressing P, pops a live thumbnail', group: 'Power' },
  { cmd: 'full screen / exit full screen', desc: 'True full screen — fills the whole display at its native resolution (F11)', group: 'Power' },
  { cmd: 'do not disturb on / off', desc: 'Silences toasts & sounds — alerts land quietly in the notification center', group: 'Power' },
  { cmd: 'run dialog', desc: 'Opens the Run box (Win+R) — type an app name or URL', group: 'Shell' },
  { cmd: 'clipboard', desc: 'Opens clipboard history (Win+V) — click any item to copy it back', group: 'Shell' },
  { cmd: 'emoji panel', desc: 'Opens the emoji picker (Win+.) — inserts into the focused field', group: 'Shell' },
  { cmd: 'widget panel', desc: 'Toggle the taskbar widget panel', group: 'Shell' },
  { cmd: 'search <query>', desc: 'Opens the browser and searches — "search falcon os"', group: 'Shell' },
  { cmd: 'type <text>', desc: 'Types text into the focused app\u2019s editor or search box', group: 'Shell' },
  { cmd: 'go to photos', desc: 'Opens File Manager at photos (also videos, documents, downloads, screenshots, music)', group: 'Files' },
  { cmd: 'good / nice / great', desc: 'OS reacts with 😊 in the notification panel', group: 'Reactions' },
  { cmd: 'excellent / wow / love', desc: 'OS reacts with 😘❤️ in the notification panel', group: 'Reactions' },
  { cmd: 'sad / angry / unhappy', desc: 'OS reacts with 😢 in the notification panel', group: 'Reactions' },
  { cmd: 'wtf / scary / fear', desc: 'OS reacts with 💀 in the notification panel', group: 'Reactions' },
]

const QUICK = ['open camera', 'what time', 'wifi off', 'close all', 'volume up', 'night light on', 'go to photos', 'maximize']

export default function ProvideApp(_props: { winId: string; args?: Record<string, unknown> }) {
  const voiceEnabled = useOS((s) => s.voiceEnabled)
  const keyboardOpen = useOS((s) => s.keyboardOpen)
  const set = useOS((s) => s.set)
  const openApp = useOS((s) => s.openApp)
  const activations = useSuite((s) => s.activations)
  const [q, setQ] = useState('')
  const [testIn, setTestIn] = useState('')
  const [log, setLog] = useState<Array<{ q: string; a: string }>>([])
  const [supported] = useState<boolean>(() => typeof window !== 'undefined' && voiceEngine.supported())
  const [aiPack, setAiPack] = useState<(typeof AI_SUITE_PACKS)[number] | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log])

  function runTest() {
    const text = testIn.trim()
    if (!text) return
    try {
      const resp = useOS.getState().executeVoiceCommand(text)
      setLog((l) => [...l.slice(-7), { q: text, a: resp || '(no response)' }])
      setTestIn('')
    } catch {
      useOS.getState().notify({ title: 'Voice engine error', kind: 'error' })
    }
  }

  const filtered = COMMANDS.filter((c) => {
    const s = q.trim().toLowerCase()
    if (!s) return true
    return c.cmd.toLowerCase().includes(s) || c.desc.toLowerCase().includes(s) || c.group.toLowerCase().includes(s)
  })
  const groups = Array.from(new Set(filtered.map((c) => c.group)))

  return (
    <AppShell>
      <div className="flex flex-none items-center gap-3 border-b border-white/10 bg-[#161b28] px-4 py-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15">
          <Mic className="h-5 w-5 text-sky-400" />
        </div>
        <div>
          <div className="text-sm font-semibold text-slate-100">Provide App — Voice Hub</div>
          <div className="text-[10px] text-slate-500">One mic for the whole OS & every app</div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto os-scroll p-4">
        <div className="mx-auto max-w-3xl space-y-4">
          {/* mic */}
          <div className="rounded-xl border border-white/10 bg-[#161b28] p-5">
            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => set({ voiceEnabled: !voiceEnabled })}
                aria-pressed={voiceEnabled}
                aria-label="Toggle OS voice"
                className={`relative flex h-24 w-24 flex-none items-center justify-center rounded-full transition-all ${
                  voiceEnabled ? 'bg-sky-500 text-[#03211d] shadow-[0_0_36px_rgba(56,189,248,.45)]' : 'bg-white/8 text-slate-400 hover:bg-white/12'
                }`}
              >
                {voiceEnabled && <span className="absolute inset-0 animate-ping rounded-full bg-sky-500/40" />}
                {voiceEnabled ? <Mic className="relative h-10 w-10" /> : <MicOff className="relative h-10 w-10" />}
              </button>
              <div className="min-w-0 text-center sm:text-left">
                <div className={`text-base font-semibold ${voiceEnabled ? 'text-sky-400' : 'text-slate-200'}`}>
                  {voiceEnabled ? 'Voice is ON — listening' : 'Voice is OFF'}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Activates voice for the OS & all apps — say <span className="text-slate-200">&ldquo;open camera&rdquo;</span>, <span className="text-slate-200">&ldquo;what time&rdquo;</span>… Shortcut: press{' '}
                  <kbd className="rounded border border-white/15 bg-black/40 px-1.5 py-0.5 font-mono text-[10px]">M</kbd> anywhere to toggle (global, not bound by this app).
                </p>
                {!supported && (
                  <div className="mt-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
                    Microphone / speech recognition is not supported in this browser — voice typing will not hear you. Test commands still work.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* test console */}
          <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-200">
              <Sparkles className="h-4 w-4 text-sky-400" /> Test console
            </div>
            <div className="flex gap-2">
              <input
                value={testIn}
                onChange={(e) => setTestIn(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runTest()}
                placeholder='Type a command like "open terminal" and press Enter'
                aria-label="Voice command test input"
                className="h-11 flex-1 rounded-lg border border-white/10 bg-black/30 px-4 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-sky-400/50"
              />
              <button type="button" onClick={runTest} className="flex h-11 items-center gap-1.5 rounded-lg bg-sky-600 px-4 text-sm font-medium text-white hover:bg-sky-500">
                <Send className="h-4 w-4" /> Run
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {QUICK.map((qc) => (
                <button
                  key={qc}
                  type="button"
                  onClick={() => {
                    const resp = useOS.getState().executeVoiceCommand(qc)
                    setLog((l) => [...l.slice(-7), { q: qc, a: resp || '(no response)' }])
                  }}
                  className="h-8 rounded-full bg-white/5 px-3 text-[11px] text-slate-300 hover:bg-white/12"
                >
                  {qc}
                </button>
              ))}
            </div>
            {log.length > 0 && (
              <div ref={logRef} className="mt-3 max-h-40 space-y-1.5 overflow-y-auto os-scroll rounded-lg bg-black/30 p-3">
                {log.map((l, i) => (
                  <div key={i} className="text-xs">
                    <span className="font-mono text-slate-500">you ›</span> <span className="text-slate-200">{l.q}</span>
                    <div>
                      <span className="font-mono text-sky-500">falcon ›</span> <span className="text-sky-300">{l.a}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* command reference */}
          <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
                <Volume2 className="h-4 w-4 text-sky-400" /> Command reference
              </div>
              <div className="ml-auto flex h-9 items-center gap-2 rounded-lg bg-black/30 px-3">
                <Search className="h-3.5 w-3.5 text-slate-500" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search commands"
                  aria-label="Search voice commands"
                  className="w-44 bg-transparent text-xs text-slate-100 outline-none placeholder:text-slate-600"
                />
              </div>
            </div>
            <div className="max-h-80 space-y-4 overflow-y-auto os-scroll pr-1">
              {groups.map((g) => (
                <div key={g}>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">{g}</div>
                  <div className="space-y-1">
                    {filtered
                      .filter((c) => c.group === g)
                      .map((c) => (
                        <div key={c.cmd} className="flex min-h-10 items-center gap-3 rounded-lg bg-black/20 px-3 py-1.5">
                          <code className="flex-none rounded bg-sky-500/10 px-2 py-1 font-mono text-[11px] text-sky-300">{c.cmd}</code>
                          <span className="text-xs text-slate-400">{c.desc}</span>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
              {!filtered.length && <div className="py-6 text-center text-xs text-slate-500">No commands match &ldquo;{q}&rdquo;.</div>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* emoji reactions */}
            <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-200">
                <Info className="h-4 w-4 text-sky-400" /> Emoji reactions
              </div>
              <p className="mb-3 text-xs text-slate-400">Voice replies appear in the notification panel:</p>
              <div className="space-y-1.5 text-xs">
                {[
                  ['good · nice · great · ok', '😊'],
                  ['excellent · wow · love', '😘❤️'],
                  ['sad · angry · unhappy', '😢'],
                  ['wtf · scary · fear', '💀'],
                ].map(([k, v]) => (
                  <div key={k} className="flex min-h-9 items-center justify-between rounded-lg bg-black/20 px-3">
                    <span className="text-slate-400">{k}</span>
                    <span className="text-lg">{v}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* keyboard */}
            <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-200">
                <Keyboard className="h-4 w-4 text-sky-400" /> On-screen keyboard
              </div>
              <button
                type="button"
                onClick={() => set({ keyboardOpen: !keyboardOpen })}
                className={`flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors ${
                  keyboardOpen ? 'bg-sky-600 text-white' : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
                aria-pressed={keyboardOpen}
              >
                <Keyboard className="h-4 w-4" /> Toggle on-screen keyboard ({keyboardOpen ? 'ON' : 'OFF'})
              </button>
              <p className="mt-3 text-xs leading-relaxed text-slate-400">
                Draggable floating keyboard — every key types into the focused app like a real keyboard. Shortcut:{' '}
                <kbd className="rounded border border-white/15 bg-black/40 px-1.5 py-0.5 font-mono text-[10px]">K</kbd>.
              </p>
            </div>
          </div>

          {/* ---- Task 58 — AI activation hub: BlueStringRay-N1 license (QR + 6-digit) ---- */}
          <AiActivationSection
            onActivate={setAiPack}
            activations={activations}
            onOpenTerminal={() => openApp('terminal', { command: 'AI' })}
          />

          {/* keyboard shortcuts reference */}
          <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
                <Command className="h-4 w-4 text-sky-400" /> Keyboard shortcuts
              </div>
              <span className="text-[11px] text-slate-500">single keys pause while you type — they never swallow text</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['L', 'Lock the screen instantly'],
                ['1', 'Start button — open / close the Start menu'],
                ['Esc', 'Close button — focused window ✕ (panels close first)'],
                ['P', 'Screenshot'],
                ['V', 'Screen recording'],
                ['K', 'On-screen keyboard'],
                ['M', 'Voice command'],
                ['Alt+F4', 'Close the focused window'],
                ['Win+L', 'Lock — classic combo'],
                ['Win+Tab', 'Task View'],
                ['Win+R', 'Run dialog'],
                ['Win+V', 'Clipboard history'],
              ].map(([kk, dd]) => (
                <div key={kk} className="flex min-h-9 items-center gap-3 rounded-lg bg-black/20 px-3">
                  <kbd className="flex-none rounded border border-white/15 bg-black/40 px-2 py-1 font-mono text-[11px] text-sky-300">{kk}</kbd>
                  <span className="text-xs text-slate-400">{dd}</span>
                </div>
              ))}
            </div>
          </div>

          {/* app voice notes */}
          <div className="rounded-xl border border-white/10 bg-[#161b28] p-4">
            <div className="mb-3 text-sm font-medium text-slate-200">App voice notes</div>
            <ul className="space-y-2 text-xs leading-relaxed text-slate-400">
              <li>• <span className="text-slate-200">File Manager</span> — &ldquo;go to photos / videos / documents / downloads / screenshots&rdquo; jumps straight to the section.</li>
              <li>• <span className="text-slate-200">Web Browser</span> — &ldquo;search X&rdquo; searches, &ldquo;type X&rdquo; fills the focused field.</li>
              <li>• <span className="text-slate-200">Editors (Notes, Word, Sheet, Terminal)</span> — &ldquo;type X&rdquo; inserts at the caret while the window is focused.</li>
              <li>• The Provide App itself does not bind the <kbd className="rounded border border-white/15 bg-black/40 px-1 py-0.5 font-mono text-[10px]">M</kbd> key — the M shortcut belongs to the OS and works everywhere, for the OS and all apps.</li>
            </ul>
          </div>
        </div>
      </div>
      {aiPack && <AiActivationModal pack={aiPack} onClose={() => setAiPack(null)} />}
    </AppShell>
  )
}

/* ------------------------------------------------------------------ */
/* Task 58 — AI activation hub. The terminal AI (BlueStringRay-N1) is  */
/* the ONE AI of the OS — it controls every app from the Terminal.     */
/* Its Suite license (QR scan → 6-digit code) is activated HERE, and   */
/* the terminal AI itself stays free & unchanged.                      */
/* ------------------------------------------------------------------ */
function AiActivationSection({
  onActivate,
  activations,
  onOpenTerminal,
}: {
  onActivate: (pack: (typeof AI_SUITE_PACKS)[number]) => void
  activations: Array<{ packId: string; expiresAt: number }>
  onOpenTerminal: () => void
}) {
  const ai = aiLicenseStatus()
  const now = Date.now()
  return (
    <div className="relative overflow-hidden rounded-xl border border-cyan-400/25 bg-gradient-to-br from-[#08131f] via-[#0b1626] to-[#0d2334] p-4">
      <Sparkles className="absolute right-4 top-4 h-6 w-6 text-cyan-400/25" />
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.25em] text-cyan-300/90">
          <Sparkles className="h-3.5 w-3.5" /> AI activation hub · BlackSea-N1
        </div>
        {ai.active ? (
          <span className="flex items-center gap-1 rounded-full bg-cyan-500/15 px-3 py-1 text-[11px] font-semibold text-cyan-300">
            <BadgeCheck className="h-3.5 w-3.5" /> {ai.planName} — {ai.daysLeft}d left · smooth mode ON
          </span>
        ) : (
          <span className="rounded-full bg-white/6 px-3 py-1 text-[11px] text-slate-300">AI license: not activated</span>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">
        The AI of REDSEC lives in the <span className="font-semibold text-slate-200">Terminal</span> — type{' '}
        <code className="rounded bg-white/8 px-1 font-mono text-[11px] text-cyan-200">AI</code> and the neural core boots, chats and{' '}
        <span className="text-cyan-300">controls every app in the OS</span> (opens apps, toggles radios, optimizes performance, repairs issues).
        Activating a Suite term below licenses that AI for every app it runs — <span className="font-semibold text-cyan-300">all terms free</span>:
        scan the QR with REDSEC Mobile, the phone shows a six-digit code, type it back on the PC.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {AI_SUITE_PACKS.map((p) => {
          const mine = activations.filter((a) => a.packId === p.id && a.expiresAt > now)
          const till = mine.length ? Math.max(...mine.map((a) => a.expiresAt)) : null
          return (
            <div key={p.id} className={`relative flex flex-col rounded-lg border bg-[#0e1626] p-3 ${p.best ? 'border-amber-400/50' : p.popular ? 'border-cyan-400/40' : 'border-white/10'}`}>
              {p.best && <span className="absolute -top-2 left-3 rounded-full bg-amber-500 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#1c1002]">Best</span>}
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 flex-none items-center justify-center rounded-lg text-white" style={{ background: p.accent }}>
                  <Sparkles size={15} />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-100">{p.name}</div>
                  <div className="text-[10px] text-slate-500">{fmtPackTerm(p.months)} free</div>
                </div>
              </div>
              {till ? (
                <button
                  type="button"
                  onClick={() => onActivate(p)}
                  className="mt-2.5 h-8 w-full rounded-md bg-cyan-500/15 text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/25"
                >
                  Active till {fmtExpiry(till)} · extend
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onActivate(p)}
                  className="mt-2.5 h-8 w-full rounded-md text-[10px] font-bold text-[#04121c] transition-transform hover:scale-[1.02]"
                  style={{ background: p.accent }}
                >
                  Activate — QR handshake
                </button>
              )}
            </div>
          )
        })}
      </div>
      <button
        type="button"
        onClick={onOpenTerminal}
        className="mt-3 flex h-9 items-center justify-center gap-2 rounded-lg bg-white/5 px-4 text-[11px] font-medium text-slate-200 hover:bg-white/10"
      >
        <TerminalSquare className="h-3.5 w-3.5 text-cyan-300" /> Open the Terminal & boot the AI — it stays free either way
      </button>
    </div>
  )
}
