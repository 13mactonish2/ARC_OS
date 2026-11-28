// REDSEC 6.0 BlueStringRay — Task 53: AI Suite activation ceremony.
// Pick an AI Suite pack (1 / 2 / 6 / 12 months free) → a QR code is generated
// on the PC → scan it with REDSEC Mobile → the phone shows a SIX-DIGIT code →
// type that code back on the PC → verified → the AI is licensed and flagged
// "smooth mode" (integrity-guarded inference, zero corruption).
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import {
  BadgeCheck,
  Check,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react'
import { useSuite, fmtPackTerm, fmtExpiry, type SuitePack } from '@/lib/os/suite'
import { useOS } from '@/lib/os/store'

type Phase = 'qr' | 'code' | 'done'

function sixDigits(): string {
  let s = ''
  for (let i = 0; i < 6; i++) s += Math.floor(Math.random() * 10)
  return s
}

export function AiActivationModal({
  pack,
  onClose,
}: {
  pack: SuitePack
  onClose: () => void
}) {
  const notify = useOS((s) => s.notify)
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
  const payload = useMemo(
    () => `REDSEC-AI-SUITE|v6|${pack.id}|${pack.months}m|code:${code}|sig:${(pack.id + code).length.toString(36)}x${code.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 65521, 7).toString(16)}`,
    [pack, code]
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

  /* phone scan progress — after ~2s the phone "reads" the QR */
  useEffect(() => {
    if (phase !== 'qr') return
    setScanT(0)
    const t = setInterval(() => {
      setScanT((p) => {
        const nx = p + 4
        if (nx >= 100) {
          clearInterval(t)
          setTimeout(() => setPhase('code'), 450)
          return 100
        }
        return nx
      })
    }, 80)
    return () => clearInterval(t)
  }, [phase, nonce])

  const verify = useCallback(
    (vals: string[]) => {
      const joined = vals.join('')
      if (joined.length < 6) return
      if (joined === code) {
        if (verifiedRef.current) return
        verifiedRef.current = true
        setErr('')
        setOk(true)
        useSuite.getState().activate(pack.id)
        useOS.getState().notify({
          title: `${pack.name} activated — AI runs smooth`,
          body: `6-digit handshake verified · ${fmtPackTerm(pack.months)} free · integrity-guard ON (zero corruption)`,
          kind: 'success',
          emoji: '🧠',
        })
        setTimeout(() => setPhase('done'), 650)
      } else {
        setErr('Wrong code — check the 6 digits on REDSEC Mobile')
        setDigits(Array(6).fill(''))
        cellRefs.current[0]?.focus()
      }
    },
    [code, pack]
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
    setPhase('qr')
    setNonce((n) => n + 1)
  }

  return (
    <div
      className="absolute inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
      onClick={phase === 'done' ? onClose : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={`Activate ${pack.name}`}
    >
      <div
        className="relative flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-cyan-400/25 bg-[#0b1220] shadow-[0_0_60px_rgba(34,211,238,0.12)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex flex-none items-center gap-2.5 border-b border-white/10 bg-gradient-to-r from-cyan-500/10 via-sky-500/5 to-transparent px-5 py-3.5">
          <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
            <Sparkles className="h-4.5 w-4.5" size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-slate-50">Activate {pack.name}</div>
            <div className="text-[10.5px] text-cyan-300/70">
              {fmtPackTerm(pack.months)} free · BlueStringRay-N1 neural license
            </div>
          </div>
          <span className="hidden rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-cyan-300 sm:block">
            QR + 6-digit handshake
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close activation"
            className="flex h-7 w-7 flex-none items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {phase === 'done' ? (
          /* ---------- SUCCESS ---------- */
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-cyan-500/15 text-cyan-300">
              <BadgeCheck size={38} />
            </span>
            <div className="text-lg font-bold text-slate-50">AI Suite activated</div>
            <div className="max-w-md text-xs leading-relaxed text-slate-400">
              Handshake verified with REDSEC Mobile · <span className="text-cyan-300">{pack.name}</span> · valid till{' '}
              <span className="text-slate-200">{fmtExpiry(Date.now() + pack.ms)}</span>
              <br />
              Integrity-guard is ON — the AI now runs smoothly with <span className="text-cyan-300">zero corruption</span>.
            </div>
            <div className="mt-1 flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-300">
              <ShieldCheck className="h-3.5 w-3.5" /> SMOOTH MODE · NO ERRORS · NO CORRUPTION
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 h-10 rounded-xl bg-cyan-500 px-8 text-xs font-bold text-[#04121c] transition-transform hover:scale-[1.03]"
            >
              Start using the AI
            </button>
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
                      <canvas ref={canvasRef} width={176} height={176} aria-label="Activation QR code" />
                      <ScanLine className="pointer-events-none absolute inset-2 h-[calc(100%-16px)] w-[calc(100%-16px)] animate-pulse text-sky-600/50" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2 text-[11.5px] leading-relaxed text-slate-400">
                      <p>
                        1. Open <span className="font-semibold text-slate-200">REDSEC Mobile</span> →{' '}
                        <span className="text-cyan-300">AI Suite</span> scanner.
                      </p>
                      <p>2. Point the phone camera at this QR code.</p>
                      <p>
                        3. The phone generates a <span className="font-semibold text-slate-200">six-digit number</span> —
                        type it on the PC to finish the handshake.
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
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Step 2 — type the 6-digit code
                    </div>
                    <button type="button" onClick={reset} className="text-[10.5px] text-cyan-400 hover:underline">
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
                              ? 'border-cyan-400/70 text-cyan-300'
                              : 'border-white/15 text-slate-100 focus:border-cyan-400/70'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="mt-2 min-h-[18px] text-[11px]" role="alert">
                    {err ? (
                      <span className="text-rose-400">{err}</span>
                    ) : ok ? (
                      <span className="flex items-center gap-1 text-cyan-300">
                        <Check className="h-3.5 w-3.5" /> Verified — activating…
                      </span>
                    ) : (
                      <span className="text-slate-500">Enter the six digits shown on the phone.</span>
                    )}
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => verify(digits)}
                      className="h-9 rounded-lg bg-cyan-500 px-5 text-[11px] font-bold text-[#04121c] hover:bg-cyan-400"
                    >
                      Verify &amp; activate
                    </button>
                    <span className="text-[10.5px] text-slate-600">Wrong codes never activate a pack.</span>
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
                {/* camera view */}
                <div className="relative mx-3 mt-2 aspect-square overflow-hidden rounded-xl border border-white/10 bg-[#0a1220]">
                  {/* fake viewfinder grid */}
                  <div className="absolute inset-0 opacity-20 [background-image:linear-gradient(rgba(56,189,248,.4)_1px,transparent_1px),linear-gradient(90deg,rgba(56,189,248,.4)_1px,transparent_1px)] [background-size:22px_22px]" />
                  {/* sweeping scan beam */}
                  <div
                    className="absolute inset-x-0 h-8 bg-gradient-to-b from-transparent via-cyan-400/35 to-transparent"
                    style={{ top: `${scanT}%`, transition: 'top 90ms linear' }}
                  />
                  {/* QR glyph inside viewfinder */}
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="grid grid-cols-5 gap-[3px] opacity-70">
                      {Array.from({ length: 25 }).map((_, i) => (
                        <span key={i} className={`h-1.5 w-1.5 rounded-[1px] ${(i * 7 + nonce) % 3 ? 'bg-slate-300' : 'bg-transparent'}`} />
                      ))}
                    </div>
                  </div>
                  {scanT >= 100 && <div className="absolute inset-0 rounded-xl border-2 border-cyan-400/80" />}
                </div>
                {/* result panel */}
                <div className="px-3 py-3">
                  {scanT < 100 ? (
                    <div className="text-center text-[10px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <ScanLine className="h-3 w-3 animate-pulse text-cyan-400" /> scanning…
                      </span>
                    </div>
                  ) : (
                    <div className="text-center">
                      <div className="text-[9px] font-semibold uppercase tracking-wider text-cyan-400/80">QR decoded — your code</div>
                      <div className="mt-1 rounded-lg border border-cyan-400/40 bg-cyan-400/10 py-1.5 font-mono text-xl font-bold tracking-[0.35em] text-cyan-200" data-ai-code={code}>
                        {code}
                      </div>
                      <div className="mt-1 text-[8.5px] text-slate-500">type this on the PC to activate {pack.name}</div>
                    </div>
                  )}
                </div>
                {/* home bar */}
                <div className="mx-auto mb-2 h-1 w-16 rounded-full bg-slate-700/70" />
              </div>
              <div className="mt-2 max-w-[190px] text-center text-[9.5px] leading-relaxed text-slate-600">
                Simulated REDSEC Mobile — in production the code appears in the phone&apos;s AI Suite app after the camera scan.
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
