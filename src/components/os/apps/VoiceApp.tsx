// REDSEC 5.0 — AI Voice (Nova): speak anything → ASR → LLM → spoken reply
// Mic button activates listening; replies are synthesized to real speech via
// backend /api/ai/* (z-ai ASR + LLM + TTS). Falls back to typed input when
// no microphone is available. Can control the OS: "open terminal", time, date…
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Check,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Square,
  Volume2,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn } from './_shared'
import { useOS, APP_META, findAppByName } from '@/lib/os/store'

/* ---------- persistence ---------- */
const HIST_KEY = 'redsec5.voice.history'
const PREF_KEY = 'redsec5.voice.prefs'

type Msg = { id: string; role: 'user' | 'assistant'; text: string; at: number }
type Prefs = { autoListen: boolean; voice: string; speed: number }

const VOICES = [
  { id: 'tongtong', label: 'Tongtong · warm' },
  { id: 'chuichui', label: 'Chuichui · lively' },
  { id: 'xiaochen', label: 'Xiaochen · calm pro' },
  { id: 'jam', label: 'Jam · british' },
  { id: 'kazi', label: 'Kazi · clear' },
  { id: 'douji', label: 'Douji · natural' },
  { id: 'luodo', label: 'Luodo · expressive' },
]

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? ({ ...fallback, ...(JSON.parse(raw) as T) } as T) : fallback
  } catch {
    return fallback
  }
}
function saveJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* private mode */
  }
}

/* ---------- audio helpers ---------- */
const REC_MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', '']

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const m of REC_MIMES) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m
    } catch {
      /* keep probing */
    }
  }
  return ''
}

/** decode any recorded blob → mono 16 kHz PCM WAV (ASR-safe format) */
async function blobToWav16k(blob: Blob): Promise<Blob> {
  const AC: typeof AudioContext =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const tmp = new AC()
  const decoded = await tmp.decodeAudioData(await blob.arrayBuffer())
  await tmp.close()
  const rate = 16000
  const len = Math.max(1, Math.ceil(decoded.duration * rate))
  const off = new OfflineAudioContext(1, len, rate)
  const src = off.createBufferSource()
  src.buffer = decoded
  src.connect(off.destination)
  src.start()
  const rendered = await off.startRendering()
  const pcm = rendered.getChannelData(0)
  const n = pcm.length
  const out = new ArrayBuffer(44 + n * 2)
  const v = new DataView(out)
  const ws = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  ws(0, 'RIFF')
  v.setUint32(4, 36 + n * 2, true)
  ws(8, 'WAVE')
  ws(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  ws(36, 'data')
  v.setUint32(40, n * 2, true)
  let o = 44
  for (let i = 0; i < n; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, pcm[i]))
    v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Blob([out], { type: 'audio/wav' })
}

/* ---------- OS intents (handled locally, no LLM round-trip) ---------- */
function tryLocalIntent(text: string): { reply: string; acted?: boolean } | null {
  const t = text.toLowerCase().trim()
  const st = useOS.getState()

  // open / launch <app>
  const openM = t.match(/^(?:please\s+)?(?:open|launch|start|run)\s+(?:the\s+)?(.+?)(?:\s+app)?[.!]?$/)
  if (openM) {
    const app = findAppByName(openM[1], st.installedApps)
    if (app && APP_META[app]) {
      st.openApp(app)
      return { reply: `Opening ${APP_META[app].name}.`, acted: true }
    }
    if (/mirror tv|netmirror/.test(openM[1])) {
      st.openApp('mirror')
      return { reply: 'Opening Mirror TV.', acted: true }
    }
  }

  if (/\b(what('| i)?s the )?time\b/.test(t) && t.length < 40 && !/timer|stopwatch|time zone|times/.test(t)) {
    const now = new Date()
    return { reply: `It's ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` }
  }
  if (/\b(what('| i)?s the |which )?date\b|\btoday'?s date\b|\bwhat day is it\b/.test(t) && t.length < 50) {
    return { reply: `Today is ${new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.` }
  }
  if (/who are you|your name/.test(t)) {
    return { reply: `I'm Nova, the AI voice assistant of ${st.username || 'this'} REDSEC 6.0 BlueStringRay system. Say "open" plus an app name, or ask me anything.` }
  }
  return null
}

/* ---------- component ---------- */
type Phase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'

export default function VoiceApp({ winId }: { winId: string; args?: Record<string, unknown> }) {
  const [history, setHistory] = useState<Msg[]>(() => loadJSON<Msg[]>(HIST_KEY, []))
  const [prefs, setPrefs] = useState<Prefs>(() =>
    loadJSON<Prefs>(PREF_KEY, { autoListen: true, voice: 'tongtong', speed: 1 }),
  )
  const [phase, setPhase] = useState<Phase>('idle')
  const [notice, setNotice] = useState<string>('')
  const [typed, setTyped] = useState('')
  const [levels, setLevels] = useState<number[]>([0.2, 0.2, 0.2, 0.2, 0.2])

  const recRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const rafRef = useRef<number>(0)
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const busyRef = useRef(false)
  const audioCache = useRef<Map<string, string>>(new Map())
  const listRef = useRef<HTMLDivElement | null>(null)
  const phaseRef = useRef<Phase>('idle')

  phaseRef.current = phase
  const busy = phase !== 'idle'

  useEffect(() => {
    saveJSON(HIST_KEY, history.slice(-40))
  }, [history])
  useEffect(() => {
    saveJSON(PREF_KEY, prefs)
  }, [prefs])
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [history, phase])
  useEffect(
    () => () => {
      // cleanup on unmount
      stopStreams()
      if (audioRef.current) audioRef.current.pause()
      if (autoTimer.current) clearTimeout(autoTimer.current)
      cancelAnimationFrame(rafRef.current)
    },
    [],
  )

  function stopStreams() {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    analyserRef.current = null
  }

  /* ---- audio visualizer while listening ---- */
  function startMeter() {
    const stream = streamRef.current
    if (!stream) return
    try {
      const AC: typeof AudioContext =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new AC()
      const src = ctx.createMediaStreamSource(stream)
      const an = ctx.createAnalyser()
      an.fftSize = 256
      src.connect(an)
      analyserRef.current = an
      const data = new Uint8Array(an.frequencyBinCount)
      const tick = () => {
        if (!analyserRef.current) {
          ctx.close().catch(() => {})
          return
        }
        analyserRef.current.getByteFrequencyData(data)
        const step = Math.floor(data.length / 5)
        setLevels([0, 1, 2, 3, 4].map((i) => Math.max(0.12, Math.min(1, data[i * step] / 160))))
        rafRef.current = requestAnimationFrame(tick)
      }
      tick()
    } catch {
      /* visualizer is cosmetic */
    }
  }
  function stopMeter() {
    analyserRef.current = null
    cancelAnimationFrame(rafRef.current)
    setLevels([0.2, 0.2, 0.2, 0.2, 0.2])
  }

  /* ---- speaking ---- */
  const speak = useCallback(
    async (id: string, text: string) => {
      setPhase('speaking')
      try {
        let url = audioCache.current.get(id)
        if (!url) {
          const res = await fetch('/api/ai/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, voice: prefs.voice, speed: prefs.speed }),
          })
          if (!res.ok) throw new Error(`TTS ${res.status}`)
          url = URL.createObjectURL(await res.blob())
          audioCache.current.set(id, url)
        }
        await new Promise<void>((resolve, reject) => {
          const el = audioRef.current || new Audio()
          audioRef.current = el
          el.src = url as string
          el.onended = () => resolve()
          el.onerror = () => reject(new Error('audio playback failed'))
          el.play().catch(reject)
        })
      } catch (e) {
        setNotice(e instanceof Error ? e.message : 'voice playback failed')
      }
      if (phaseRef.current === 'speaking') setPhase('idle')
      // hands-free loop
      if (prefs.autoListen && !busyRef.current && phaseRef.current === 'idle') {
        autoTimer.current = setTimeout(() => {
          if (phaseRef.current === 'idle' && !busyRef.current) void startListening()
        }, 700)
      }
    },
    [prefs.autoListen, prefs.voice, prefs.speed],
  )

  /* ---- the pipeline: text → intents/LLM → reply → speech ---- */
  const processText = useCallback(
    async (raw: string) => {
      const text = raw.trim()
      if (!text) return
      busyRef.current = true
      const userMsg: Msg = { id: `u${Date.now()}`, role: 'user', text, at: Date.now() }
      setHistory((h) => [...h.slice(-39), userMsg])

      // 1) local OS intents first
      const local = tryLocalIntent(text)
      let reply = local?.reply || ''
      if (!local) {
        setPhase('thinking')
        try {
          const st = useOS.getState()
          const appNames = Object.values(APP_META)
            .map((m) => m.name)
            .slice(0, 40)
            .join(', ')
          const system =
            `The user is "${st.username || 'guest'}" on REDSEC v6.0 BlueStringRay (build ${'6.0.2400'}), a fully proprietary web desktop OS. ` +
            `Installed apps that can be opened by voice: ${appNames}. Current time: ${new Date().toString()}. ` +
            `Voice replies are spoken aloud — keep answers under 4 short spoken sentences.`
          const convo = [...history.slice(-12).map((m) => ({ role: m.role, content: m.text })), { role: 'user' as const, content: text }]
          const res = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: convo, system }),
          })
          const data = (await res.json()) as { reply?: string; error?: string }
          if (!res.ok || !data.reply) throw new Error(data.error || `server ${res.status}`)
          reply = data.reply
        } catch (e) {
          reply = `Sorry — I couldn't reach the AI service. ${e instanceof Error ? e.message : ''}`
          setNotice(reply)
        }
      }

      const aiMsg: Msg = { id: `a${Date.now()}`, role: 'assistant', text: reply, at: Date.now() }
      setHistory((h) => [...h.slice(-39), aiMsg])
      busyRef.current = false
      await speak(aiMsg.id, reply)
    },
    [history, speak],
  )

  /* ---- listening: MediaRecorder → WAV → ASR ---- */
  const startListening = useCallback(async () => {
    if (busyRef.current || phaseRef.current === 'listening') return
    setNotice('')
    if (audioRef.current) audioRef.current.pause()
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice('Microphone is not supported in this browser — type your question below instead.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mime = pickMime()
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
      chunksRef.current = []
      rec.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data)
      rec.onstop = async () => {
        stopStreams()
        stopMeter()
        const raw = new Blob(chunksRef.current, { type: mime || 'audio/webm' })
        chunksRef.current = []
        if (raw.size < 1200) {
          // ~ <0.1s of audio — nothing captured
          setPhase('idle')
          setNotice("Didn't catch that — hold the mic a bit longer.")
          return
        }
        setPhase('transcribing')
        try {
          const wav = await blobToWav16k(raw)
          const b64 = await new Promise<string>((resolve, reject) => {
            const fr = new FileReader()
            fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '')
            fr.onerror = () => reject(new Error('could not read recording'))
            fr.readAsDataURL(wav)
          })
          const res = await fetch('/api/ai/asr', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audio: b64 }),
          })
          const data = (await res.json()) as { text?: string; error?: string }
          if (!res.ok) throw new Error(data.error || `ASR ${res.status}`)
          const said = (data.text || '').trim()
          if (!said) {
            setPhase('idle')
            setNotice("Didn't catch any speech — try again a bit closer to the mic.")
            return
          }
          await processText(said)
        } catch (e) {
          setPhase('idle')
          setNotice(e instanceof Error ? e.message : 'transcription failed')
        }
      }
      recRef.current = rec
      rec.start(250)
      setPhase('listening')
      startMeter()
      // safety auto-stop at 25 s
      autoTimer.current = setTimeout(() => {
        if (phaseRef.current === 'listening' && recRef.current?.state === 'recording') recRef.current.stop()
      }, 25_000)
    } catch (e) {
      stopStreams()
      const msg = e instanceof Error ? e.message : 'microphone error'
      setNotice(
        /denied|not allowed|permission/i.test(msg)
          ? 'Microphone permission was blocked. Allow mic access in the browser, or type below — Nova still answers out loud.'
          : msg,
      )
    }
  }, [processText])

  function stopListening() {
    if (autoTimer.current) clearTimeout(autoTimer.current)
    if (recRef.current?.state === 'recording') recRef.current.stop()
    else setPhase('idle')
  }

  function micTap() {
    if (phase === 'listening') stopListening()
    else if (phase === 'speaking') {
      audioRef.current?.pause()
      setPhase('idle')
    } else if (!busy) void startListening()
  }

  function stopSpeakingOnly() {
    audioRef.current?.pause()
    if (phase === 'speaking') setPhase('idle')
  }

  const micLabel =
    phase === 'listening'
      ? 'Listening — tap to send'
      : phase === 'transcribing'
        ? 'Transcribing…'
        : phase === 'thinking'
          ? 'Thinking…'
          : phase === 'speaking'
            ? 'Tap to interrupt'
            : 'Tap the mic and speak'

  return (
    <AppShell>
      <Toolbar>
        <AudioLines className="mx-1 h-4 w-4 flex-none text-red-300" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs text-slate-200">AI Voice — Nova</div>
          <div className="truncate text-[10px] text-slate-500">{micLabel}</div>
        </div>
        <button
          type="button"
          onClick={() => setPrefs((p) => ({ ...p, autoListen: !p.autoListen }))}
          className={`hidden h-7 items-center gap-1.5 rounded-full border px-2.5 text-[10px] font-medium transition sm:inline-flex ${
            prefs.autoListen
              ? 'border-sky-400/40 bg-sky-500/10 text-sky-300'
              : 'border-white/10 bg-white/[0.05] text-slate-400 hover:text-slate-200'
          }`}
          title="Keep listening after each reply (hands-free conversation)"
        >
          {prefs.autoListen ? <Check className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
          hands-free
        </button>
        <select
          aria-label="Assistant voice"
          value={prefs.voice}
          onChange={(e) => {
            setPrefs((p) => ({ ...p, voice: e.target.value }))
            audioCache.current.clear()
          }}
          className="h-7 max-w-[8.5rem] rounded-md border border-white/10 bg-white/[0.06] px-1.5 text-[11px] text-slate-200 outline-none hover:border-red-400/40 focus-visible:border-red-400/60"
        >
          {VOICES.map((v) => (
            <option key={v.id} value={v.id} className="bg-[#141824] text-slate-200">
              {v.label}
            </option>
          ))}
        </select>
        <TBtn
          title="Clear conversation"
          onClick={() => {
            setHistory([])
            audioCache.current.forEach((u) => URL.revokeObjectURL(u))
            audioCache.current.clear()
            setNotice('')
          }}
        >
          <RotateCcw className="h-4 w-4" />
        </TBtn>
      </Toolbar>

      <div className="flex min-h-0 flex-1 flex-col bg-[#0b0e16]">
        {/* transcript */}
        <div ref={listRef} className="os-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {history.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-red-500/25 to-red-500/5 ring-1 ring-red-400/30">
                <AudioLines className="h-7 w-7 text-red-300" />
              </div>
              <div className="text-sm font-semibold text-slate-200">Hey, I&apos;m Nova 🎙️</div>
              <div className="max-w-xs text-[11px] leading-relaxed text-slate-500">
                Tap the mic and say anything — I answer out loud. Try <span className="text-red-300">&ldquo;open terminal&rdquo;</span>,{' '}
                <span className="text-red-300">&ldquo;what time is it&rdquo;</span> or any question.
              </div>
            </div>
          )}
          {history.map((m) => (
            <div key={m.id} className={`flex items-end gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'assistant' && (
                <div className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-rose-600 shadow-md shadow-red-500/20">
                  <AudioLines className="h-3.5 w-3.5 text-white" />
                </div>
              )}
              <div
                className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed sm:max-w-[70%] ${
                  m.role === 'user'
                    ? 'rounded-br-md bg-red-500/90 text-white shadow-lg shadow-red-500/10'
                    : 'rounded-bl-md border border-white/10 bg-white/[0.06] text-slate-100'
                }`}
              >
                {m.text}
                {m.role === 'assistant' && (
                  <button
                    type="button"
                    title="Play again"
                    onClick={() => void speak(m.id, m.text)}
                    className="ml-2 inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-red-300"
                  >
                    <Volume2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
          {(phase === 'thinking' || phase === 'transcribing') && (
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-rose-600">
                <AudioLines className="h-3.5 w-3.5 animate-pulse text-white" />
              </div>
              <span className="animate-pulse">{phase === 'thinking' ? 'Nova is thinking…' : 'Transcribing your voice…'}</span>
            </div>
          )}
        </div>

        {/* notice */}
        {notice && (
          <div className="mx-4 mb-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200 sm:mx-6">
            {notice}
          </div>
        )}

        {/* voice visualizer + mic */}
        <div className="border-t border-white/[0.06] bg-[#0d1119]/95 px-4 py-4 sm:px-6">
          <div className="flex items-center justify-center gap-2" aria-hidden>
            {levels.map((lv, i) => (
              <span
                key={i}
                className="w-1 rounded-full bg-gradient-to-t from-red-500 to-rose-300 transition-all duration-100"
                style={{ height: `${(phase === 'listening' ? 6 + lv * 30 : 6) + i * 0}px`, opacity: phase === 'listening' ? 0.5 + lv * 0.5 : 0.25 }}
              />
            ))}
          </div>
          <div className="mt-2 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={micTap}
              aria-pressed={phase === 'listening'}
              aria-label={phase === 'listening' ? 'Stop and send' : 'Start speaking'}
              className={`relative flex h-16 w-16 items-center justify-center rounded-full text-white transition-all active:scale-95 ${
                phase === 'listening'
                  ? 'bg-gradient-to-br from-rose-500 to-red-600 shadow-[0_0_0_10px_rgba(244,63,94,0.15),0_0_28px_rgba(244,63,94,0.55)]'
                  : phase === 'speaking'
                    ? 'bg-gradient-to-br from-slate-600 to-slate-700 shadow-lg'
                    : busy
                      ? 'bg-gradient-to-br from-red-500/50 to-rose-600/50'
                      : 'bg-gradient-to-br from-red-500 to-rose-600 shadow-xl shadow-red-500/25 hover:shadow-red-500/40'
              }`}
            >
              {phase === 'listening' && <span className="absolute inset-0 animate-ping rounded-full bg-red-500/30" aria-hidden />}
              {phase === 'speaking' ? (
                <Square className="h-6 w-6 fill-white" />
              ) : (
                <Mic className={`h-7 w-7 ${phase === 'transcribing' || phase === 'thinking' ? 'opacity-60' : ''}`} />
              )}
            </button>
          </div>
          <div className="mt-1.5 text-center text-[10px] text-slate-500">{micLabel}</div>

          {/* typed fallback */}
          <form
            className="mt-3 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const t = typed.trim()
              if (!t || busy) return
              setTyped('')
              void processText(t)
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={busy ? 'Nova is busy…' : 'Or type a question — the reply is still spoken…'}
              disabled={busy}
              className="h-9 min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-[12px] text-slate-200 placeholder:text-slate-600 outline-none focus:border-red-400/50 disabled:opacity-50"
              aria-label="Type a message to Nova"
            />
            <button
              type="submit"
              disabled={busy || !typed.trim()}
              className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-red-500 text-white shadow-lg shadow-red-500/20 transition hover:bg-red-400 disabled:opacity-40"
              aria-label="Send"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </AppShell>
  )
}
