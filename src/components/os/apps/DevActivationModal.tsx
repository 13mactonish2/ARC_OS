// REDSEC 6.0 BlueStringRay — Task 55: Developer Options pairing ceremony.
// Toggle Developer Options in Settings → a QR code is generated on the PC →
// scan it with REDSEC Mobile → the phone asks
//   "Are you sure to turn on developer option?"  [Yes, I'm] [No, I'm not]
//   · "Yes, I'm"    → the phone generates a SIX-DIGIT code → type it on the
//                     PC → verified → Developer Options unlock the OS
//                     (screen lock, OS files, text editing, Owner Console).
//   · "No, I'm not" → the request is REJECTED — nothing unlocks; the QR can
//                     be regenerated to try again.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import {
  BadgeCheck,
  Ban,
  Check,
  Code2,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react'
import { useOS } from '@/lib/os/store'
import { saveDevHandshake } from '@/lib/os/owner'

type Phase = 'qr' | 'confirm' | 'code' | 'done' | 'rejected'

function sixDigits(): string {
  let s = ''
  for (let i = 0; i < 6; i++) s += Math.floor(Math.random() * 10)
  return s
}

/* deterministic signature over the 6-digit challenge — the same value the QR
   payload carries, replayed to /api/owner/devgrant when the Owner Console
   needs the scoped developer fleet token */
function devSig(code: string): string {
  return `dev${code}`.length.toString(36) + 'x' + code.split('').reduce((a, c) => (a * 33 + c.charCodeAt(0)) % 65521, 11).toString(16)
}

export function DevActivationModal({ onClose }: { onClose: () => void }) {
  const [nonce, setNonce] = useState(0)
  const [phase, setPhase] = useState<Phase>('qr')
  const [scanT, setScanT] = useState(0) // 0..100 phone camera scan progress
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''))
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const cellRefs = useRef<Array<HTMLInputElement | null>>([])
  const verifiedRef = useRef(false)

  const code = useMemo(() => sixDigits(), [nonce])
  const sig = useMemo(() => devSig(code), [code])
  const payload = useMemo(
    () => `REDSEC-DEVOPTS|v6|grant:developer|code:${code}|sig:${sig}`,
    [code, sig]
  )

  /* draw the QR */
  useEffect(() => {
    if (phase !== 'qr' || !canvasRef.current) return
    QRCode.toCanvas(canvasRef.current, payload, {
      width: 176,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b1220', light: '#e8f4ff' },
    }).catch(() => {})
  }, [payload, phase, nonce])

  /* phone scan progress — after ~2s the phone "reads" the QR → confirm dialog.
     scanT is reset by whoever enters the 'qr' phase (mount + reset()), the
     effect only drives the interval so no setState lands in the effect body. */
  useEffect(() => {
    if (phase !== 'qr') return
    const t = setInterval(() => {
      setScanT((p) => {
        const nx = p + 4
        if (nx >= 100) {
          clearInterval(t)
          setTimeout(() => setPhase('confirm'), 450)
          return 100
        }
        return nx
      })
    }, 80)
    return () => clearInterval(t)
  }, [phase, nonce])

  /* phone buzzes when the confirm dialog appears */
  useEffect(() => {
    if (phase !== 'confirm') return
    try {
      navigator.vibrate?.([60, 40, 60])
    } catch {
      /* no haptics — fine */
    }
  }, [phase])

  const verify = useCallback(
    (vals: string[]) => {
      const joined = vals.join('')
      if (joined.length < 6) return
      if (joined === code) {
        if (verifiedRef.current) return
        verifiedRef.current = true
        setErr('')
        setOk(true)
        useOS.getState().setDevMode(true)
        /* Task 56 — persist the verified handshake so the Velikan Owner Console
           can claim the scoped developer fleet token (r5dev-…) later */
        saveDevHandshake({ username: useOS.getState().username || 'owner', code, sig })
        useOS.getState().notify({
          title: 'Developer Options enabled',
          body: '6-digit handshake verified · screen lock, OS files, text editing & Owner Console unlocked',
          kind: 'warn',
          emoji: '🧑‍💻',
        })
        setTimeout(() => setPhase('done'), 650)
      } else {
        setErr('Wrong code — check the 6 digits on REDSEC Mobile')
        setDigits(Array(6).fill(''))
        cellRefs.current[0]?.focus()
      }
    },
    [code, sig]
  )

  const setCell = (i: number, v: string) => {
    const clean = v.replace(/\D/g, '')
    if (!clean) {
      const nx = [...digits]
      nx[i] = ''
      setDigits(nx)
      return
    }
    /* paste support: fill from this cell onward */
    const nx = [...digits]
    clean.split('').forEach((ch, k) => {
      if (i + k < 6) nx[i + k] = ch
    })
    setDigits(nx)
    setErr('')
    const filled = nx.filter(Boolean).length
    if (filled === 6) verify(nx)
    else cellRefs.current[Math.min(5, i + clean.length)]?.focus()
  }

  const reset = () => {
    verifiedRef.current = false
    setOk(false)
    setErr('')
    setDigits(Array(6).fill(''))
    setScanT(0)
    setPhase('qr')
    setNonce((n) => n + 1)
  }

  /* the phone said NO — access rejected, nothing unlocks */
  const reject = () => {
    setPhase('rejected')
    useOS.getState().notify({
      title: 'Developer option request rejected',
      body: '"No, I\'m not" on REDSEC Mobile — access rejected, nothing was unlocked',
      kind: 'error',
      emoji: '⛔',
    })
  }

  return (
    <div
      className="absolute inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
      onClick={phase === 'done' ? onClose : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="Enable developer options"
    >
      <div
        className="relative flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-sky-400/25 bg-[#0b1220] shadow-[0_0_60px_rgba(14,165,233,0.14)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex flex-none items-center gap-2.5 border-b border-white/10 bg-gradient-to-r from-sky-500/10 via-cyan-500/5 to-transparent px-5 py-3.5">
          <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
            <Code2 className="h-4.5 w-4.5" size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-slate-50">Turn on Developer Options</div>
            <div className="text-[10.5px] text-sky-300/70">
              REDSEC Mobile pairing · confirm on the phone · 6-digit handshake
            </div>
          </div>
          <span className="hidden rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-sky-300 sm:block">
            QR + mobile confirmation
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pairing"
            className="flex h-7 w-7 flex-none items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {phase === 'done' ? (
          /* ---------- SUCCESS ---------- */
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-sky-500/15 text-sky-300">
              <BadgeCheck size={38} />
            </span>
            <div className="text-lg font-bold text-slate-50">Developer Options are ON</div>
            <div className="max-w-md text-xs leading-relaxed text-slate-400">
              Handshake verified with REDSEC Mobile · granted just now. The OS is fully
              unlocked until you turn Developer Options off.
            </div>
            <div className="mt-1 grid w-full max-w-sm gap-1.5 text-left">
              {[
                ['Screen lock', 'auto-lock off · L / Win+L bypassed'],
                ['OS files', 'protected files open without the OS password'],
                ['Text editing', 'customize & edit any system file'],
                ['Owner Console', 'Velikan owner vault unlocked'],
              ].map(([t, s]) => (
                <div key={t} className="flex items-center gap-2 rounded-lg border border-sky-400/20 bg-sky-400/[0.06] px-3 py-2">
                  <Check className="h-3.5 w-3.5 flex-none text-sky-300" />
                  <span className="text-[11px] font-semibold text-slate-100">{t}</span>
                  <span className="truncate text-[10.5px] text-slate-500">— {s}</span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 h-10 rounded-xl bg-sky-500 px-8 text-xs font-bold text-[#04121c] transition-transform hover:scale-[1.03]"
            >
              Open Developer Options
            </button>
          </div>
        ) : phase === 'rejected' ? (
          /* ---------- REJECTED ---------- */
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-500/15 text-rose-300">
              <Ban size={38} />
            </span>
            <div className="text-lg font-bold text-slate-50">Access rejected</div>
            <div className="max-w-md text-xs leading-relaxed text-slate-400">
              <span className="font-semibold text-rose-300">“No, I&apos;m not”</span> was pressed on REDSEC Mobile —
              the developer grant was refused and <span className="font-semibold text-slate-200">nothing was unlocked</span>.
              Generate a new QR to try again.
            </div>
            <div className="mt-1 flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-400/10 px-3 py-1.5 text-[11px] font-semibold text-rose-300">
              <ShieldAlert className="h-3.5 w-3.5" /> DEVELOPER GRANT REFUSED · OS PROTECTIONS STAY ON
            </div>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={reset}
                className="h-10 rounded-xl bg-sky-500 px-6 text-xs font-bold text-[#04121c] transition-transform hover:scale-[1.03]"
              >
                Generate a new QR
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-xl border border-white/12 px-6 text-xs font-semibold text-slate-300 hover:bg-white/5"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:p-6">
            {/* ---------- LEFT: QR / code entry ---------- */}
            <div className="flex min-w-0 flex-1 flex-col">
              {phase === 'qr' ? (
                <>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Step 1 — scan with REDSEC Mobile
                  </div>
                  <div className="mt-3 flex items-start gap-4">
                    <div className="relative flex-none rounded-xl bg-[#e8f4ff] p-2 shadow-lg">
                      <canvas ref={canvasRef} width={176} height={176} aria-label="Developer options QR code" />
                      <ScanLine className="pointer-events-none absolute inset-2 h-[calc(100%-16px)] w-[calc(100%-16px)] animate-pulse text-sky-600/50" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2 text-[11.5px] leading-relaxed text-slate-400">
                      <p>
                        1. Open <span className="font-semibold text-slate-200">REDSEC Mobile</span> →{' '}
                        <span className="text-sky-300">Developer</span> scanner.
                      </p>
                      <p>2. Point the phone camera at this QR code.</p>
                      <p>
                        3. The phone asks <span className="font-semibold text-slate-200">“Are you sure to turn on
                        developer option?”</span> — answer there.
                      </p>
                      <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2 font-mono text-[9.5px] break-all text-slate-500">
                        {payload}
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={reset}
                      className="flex h-8 items-center gap-1.5 rounded-lg bg-white/5 px-3 text-[11px] text-slate-300 hover:bg-white/10"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Regenerate QR
                    </button>
                    <span className="text-[10.5px] text-slate-600">Each QR is single-use and expires on close.</span>
                  </div>
                </>
              ) : phase === 'confirm' ? (
                <>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Step 2 — confirm on REDSEC Mobile
                  </div>
                  <div className="mt-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-4 text-[11.5px] leading-relaxed text-slate-300">
                    The phone is waiting for your answer. Tapping{' '}
                    <span className="font-semibold text-emerald-300">“Yes, I&apos;m”</span> generates the six-digit
                    code on the phone; <span className="font-semibold text-rose-300">“No, I&apos;m not”</span> rejects
                    the grant and nothing unlocks.
                  </div>
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={reset}
                      className="flex h-8 items-center gap-1.5 rounded-lg bg-white/5 px-3 text-[11px] text-slate-300 hover:bg-white/10"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Cancel &amp; regenerate
                    </button>
                    <span className="text-[10.5px] text-slate-600">Answer on the phone →</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Step 3 — type the 6-digit code
                    </div>
                    <button type="button" onClick={reset} className="text-[10.5px] text-sky-400 hover:underline">
                      ← rescan QR
                    </button>
                  </div>
                  <div className={`mt-4 flex gap-2 ${err ? 'animate-pulse' : ''}`}>
                    {digits.map((d, i) => (
                      <input
                        key={i}
                        ref={(el) => {
                          cellRefs.current[i] = el
                        }}
                        value={d}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        aria-label={`Digit ${i + 1}`}
                        onChange={(e) => setCell(i, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Backspace' && !digits[i] && i > 0) cellRefs.current[i - 1]?.focus()
                        }}
                        className={`h-14 w-full max-w-[56px] rounded-xl border bg-[#0e1626] text-center text-2xl font-bold outline-none transition-colors ${
                          err
                            ? 'border-rose-500/60 text-rose-300'
                            : ok
                              ? 'border-sky-400/70 text-sky-300'
                              : 'border-white/15 text-slate-100 focus:border-sky-400/70'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="mt-2 min-h-[18px] text-[11px]" role="alert">
                    {err ? (
                      <span className="text-rose-400">{err}</span>
                    ) : ok ? (
                      <span className="flex items-center gap-1 text-sky-300">
                        <Check className="h-3.5 w-3.5" /> Verified — unlocking the OS…
                      </span>
                    ) : (
                      <span className="text-slate-500">Enter the six digits shown on the phone.</span>
                    )}
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => verify(digits)}
                      className="h-9 rounded-lg bg-sky-500 px-5 text-[11px] font-bold text-[#04121c] hover:bg-sky-400"
                    >
                      Verify &amp; unlock
                    </button>
                    <span className="text-[10.5px] text-slate-600">Wrong codes never unlock the OS.</span>
                  </div>
                </>
              )}
            </div>

            {/* ---------- RIGHT: phone mock ---------- */}
            <div className="flex w-full flex-none flex-col items-center sm:w-56">
              <div className="relative w-44 overflow-hidden rounded-[1.6rem] border-[3px] border-slate-700/80 bg-[#05080f] shadow-2xl">
                {/* notch */}
                <div className="mx-auto mt-1.5 h-1.5 w-14 rounded-full bg-slate-700/80" />
                <div className="flex items-center justify-between px-3 pt-1 text-[8px] text-slate-500">
                  <span>REDSEC Mobile</span>
                  <span className="flex items-center gap-0.5">
                    <Smartphone size={8} /> 5G ▮▮▮
                  </span>
                </div>

                {phase === 'qr' ? (
                  <>
                    {/* camera view */}
                    <div className="relative mx-3 mt-2 aspect-square overflow-hidden rounded-xl border border-white/10 bg-[#0a1220]">
                      <div className="absolute inset-0 opacity-20 [background-image:linear-gradient(rgba(56,189,248,.4)_1px,transparent_1px),linear-gradient(90deg,rgba(56,189,248,.4)_1px,transparent_1px)] [background-size:22px_22px]" />
                      <div
                        className="absolute inset-x-0 h-8 bg-gradient-to-b from-transparent via-sky-400/35 to-transparent"
                        style={{ top: `${scanT}%`, transition: 'top 90ms linear' }}
                      />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="grid grid-cols-5 gap-[3px] opacity-70">
                          {Array.from({ length: 25 }).map((_, i) => (
                            <span key={i} className={`h-1.5 w-1.5 rounded-[1px] ${(i * 7 + nonce) % 3 ? 'bg-slate-300' : 'bg-transparent'}`} />
                          ))}
                        </div>
                      </div>
                      {scanT >= 100 && <div className="absolute inset-0 rounded-xl border-2 border-sky-400/80" />}
                    </div>
                    <div className="px-3 py-3 text-center text-[10px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <ScanLine className="h-3 w-3 animate-pulse text-sky-400" /> scanning…
                      </span>
                    </div>
                  </>
                ) : phase === 'confirm' ? (
                  /* ---- confirmation dialog on the phone ---- */
                  <div className="mx-3 mb-3 mt-2 overflow-hidden rounded-xl border border-amber-400/30 bg-[#0d1526]">
                    <div className="flex items-center gap-1.5 border-b border-white/10 bg-amber-400/10 px-2.5 py-1.5 text-[9px] font-bold uppercase tracking-wider text-amber-300">
                      <ShieldAlert className="h-3 w-3" /> REDSEC · developer request
                    </div>
                    <div className="px-3 py-3 text-center">
                      <div className="text-[11.5px] font-semibold leading-snug text-slate-100">
                        Are you sure to turn on developer option?
                      </div>
                      <div className="mt-1 text-[8.5px] leading-relaxed text-slate-500">
                        This device wants to unlock the OS: screen lock, files, editing &amp; Owner Console.
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPhase('code')}
                          className="h-9 rounded-lg bg-emerald-500 text-[10.5px] font-bold text-[#04170d] transition-transform hover:scale-[1.04]"
                        >
                          Yes, I&apos;m
                        </button>
                        <button
                          type="button"
                          onClick={reject}
                          className="h-9 rounded-lg bg-rose-600 text-[10.5px] font-bold text-white transition-transform hover:scale-[1.04]"
                        >
                          No, I&apos;m not
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* ---- code phase: the 6 digits appear on the phone ---- */
                  <div className="mx-3 mb-3 mt-2 overflow-hidden rounded-xl border border-sky-400/30 bg-[#0d1526]">
                    <div className="flex items-center gap-1.5 border-b border-white/10 bg-sky-400/10 px-2.5 py-1.5 text-[9px] font-bold uppercase tracking-wider text-sky-300">
                      <ShieldCheck className="h-3 w-3" /> approved — your code
                    </div>
                    <div className="px-3 py-3 text-center">
                      <div className="text-[9px] text-slate-500">“Yes, I&apos;m” confirmed · developer code</div>
                      <div className="mt-1 rounded-lg border border-sky-400/40 bg-sky-400/10 py-1.5 font-mono text-xl font-bold tracking-[0.35em] text-sky-200" data-dev-code={code}>
                        {code}
                      </div>
                      <div className="mt-1 text-[8.5px] text-slate-500">type this on the PC to unlock the OS</div>
                    </div>
                  </div>
                )}
                {/* home bar */}
                <div className="mx-auto mb-2 h-1 w-16 rounded-full bg-slate-700/70" />
              </div>
              <div className="mt-2 max-w-[190px] text-center text-[9.5px] leading-relaxed text-slate-600">
                Simulated REDSEC Mobile — in production the confirm dialog and the six-digit code appear in the
                phone&apos;s Developer app after the camera scan.
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
