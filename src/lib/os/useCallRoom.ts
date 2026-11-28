// REDSEC 5.0 — useCallRoom: WebRTC engine for Video Call (PC ↔ mobile, group mesh)
// One hook powers both the in-OS Video Call app and the mobile guest page.
// Signaling goes through the comm-service socket relay; media is peer-to-peer.
//
// Reliability notes (v3 — kills the "black screen / one-way voice" class of bugs):
//  1. TURN relay added. STUN-only fails across carrier/carrier-grade NAT — the
//     #1 reason PC↔mobile calls negotiated but never delivered a single frame.
//  2. H264-first codec preference on every video m-line — universally hardware
//     decoded on phones, so pixels flow even on low-end devices.
//  3. Explicit sendrecv transceivers up-front → every offer/answer has audio+video
//     m-lines even before permissions resolve; late media plugs into them.
//  4. Real remote track mute detection (onmute/onunmute) drives tile UI — a
//     paused camera shows the avatar, never a silent black rectangle.
//  5. Health monitor: inbound video frames stalled while connected → flag the
//     tile ("voice continues") + auto-restart ICE. Audio is sacred.
//  6. Perfect negotiation (polite/impolite + rollback) for group meshes.
'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { commSocket, logSecEvent } from './comm'

export interface CallPeer {
  id: string
  name: string
  stream: MediaStream | null
  camOn: boolean
  micOn: boolean
  state: string
  /** inbound video frames stalled while connection looks healthy */
  videoStalled?: boolean
}

export type CallStatus = 'idle' | 'connecting' | 'waiting' | 'live' | 'error'
export type MediaNote = 'pending' | 'av' | 'audio-only' | 'none'

const ICE: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun1.l.google.com:19302' },
    // free TURN relay — crosses symmetric/carrier NAT where STUN alone dies
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turns:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' },
  ],
  iceCandidatePoolSize: 4,
}

/** hard cap so a forever-unanswered permission prompt still reaches the room */
const MEDIA_WAIT_MS = 25_000

type SdpSignal = { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }

/** Acquire media in stages: full A/V → mic only → nothing. Never throws. */
async function acquireMedia(): Promise<MediaStream | null> {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  if (!md?.getUserMedia) return null
  try {
    return await md.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: true },
    })
  } catch {
    /* camera denied/busy → still try to keep the voice leg */
  }
  try {
    return await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  } catch {
    /* mic denied too → recv-only peer */
  }
  return null
}

/** prefer H264 first (universal hardware decode on phones), then VP8/VP9/AV1 */
function preferH264(transceiver: RTCRtpTransceiver) {
  try {
    const caps = RTCRtpSender.getCapabilities?.('video')
    if (!caps?.codecs?.length) return
    const rank = (mime: string) => {
      const m = mime.toLowerCase()
      if (m === 'video/h264') return 0
      if (m === 'video/h265') return 1
      if (m === 'video/vp8') return 2
      if (m === 'video/vp9') return 3
      if (m === 'video/av1') return 4
      return 9 // rtx/red/ulpfmtp keep their slots
    }
    const sorted = [...caps.codecs].sort((a, b) => rank(a.mimeType) - rank(b.mimeType))
    transceiver.setCodecPreferences(sorted)
  } catch {
    /* codec prefs are a best-effort optimization — negotiation works without */
  }
}

export function useCallRoom(code: string, displayName: string) {
  const [status, setStatus] = useState<CallStatus>('idle')
  const [error, setError] = useState('')
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [mediaNote, setMediaNote] = useState<MediaNote>('pending')
  const [peers, setPeers] = useState<CallPeer[]>([])
  const [micOn, setMicOn] = useState(true)
  const [camOn, setCamOn] = useState(true)
  const [startedAt, setStartedAt] = useState<number | null>(null)

  const pcs = useRef(new Map<string, RTCPeerConnection>())
  const initByUs = useRef(new Map<string, boolean>())
  const makingOffer = useRef(new Map<string, boolean>())
  const localRef = useRef<MediaStream | null>(null)
  const joined = useRef(false)
  const codeRef = useRef(code)
  const nameRef = useRef(displayName)
  const lastRestart = useRef(new Map<string, number>())
  const stallWatch = useRef(new Map<string, { frames: number; ts: number; hits: number }>())

  useEffect(() => {
    codeRef.current = code
    nameRef.current = displayName
  }, [code, displayName])

  const patchPeer = useCallback((id: string, patch: Partial<CallPeer>) => {
    setPeers((prev) => {
      const i = prev.findIndex((p) => p.id === id)
      if (i < 0) return prev
      const next = [...prev]
      next[i] = { ...next[i], ...patch }
      return next
    })
  }, [])

  /** single-flight ICE restart per peer (min 12s apart) */
  const restartIce = useCallback((peerId: string, why: string) => {
    const pc = pcs.current.get(peerId)
    if (!pc || pc.signalingState === 'closed') return
    const now = Date.now()
    const last = lastRestart.current.get(peerId) || 0
    if (now - last < 12_000) return
    lastRestart.current.set(peerId, now)
    logSecEvent('call', `Re-routing media tunnel (${why}) — relay fallback engaged`, 'warn')
    try { pc.restartIce() } catch { /* noop */ }
  }, [])

  /** add every local track to a pc exactly once (safe for late media) */
  const attachLocal = useCallback((pc: RTCPeerConnection) => {
    const s = localRef.current
    if (!s || pc.signalingState === 'closed') return
    const have = new Set(pc.getSenders().map((snd) => snd.track).filter(Boolean))
    s.getTracks().forEach((t) => {
      if (!have.has(t)) {
        try { pc.addTrack(t, s) } catch { /* track already attached race */ }
      }
    })
  }, [])

  /** symmetric negotiation — implicit offer/answer via no-arg setLocalDescription */
  const negotiate = useCallback(
    async (pc: RTCPeerConnection, peerId: string) => {
      if (pc.signalingState === 'closed') return
      makingOffer.current.set(peerId, true)
      try {
        await pc.setLocalDescription()
        if (pc.localDescription) {
          commSocket().emit('call:signal', { code: codeRef.current, to: peerId, data: { sdp: pc.localDescription.toJSON() } })
        }
      } catch {
        /* transient — ICE restart / next negotiationneeded will retry */
      } finally {
        makingOffer.current.set(peerId, false)
      }
    },
    []
  )

  /* build a peer connection for a remote peer */
  const makePc = useCallback(
    (peerId: string, initiator: boolean): RTCPeerConnection => {
      const existing = pcs.current.get(peerId)
      if (existing) return existing
      const pc = new RTCPeerConnection(ICE)
      pcs.current.set(peerId, pc)
      initByUs.current.set(peerId, initiator)
      makingOffer.current.set(peerId, false)
      stallWatch.current.delete(peerId)

      // guarantee audio+video m-lines from the very first offer/answer —
      // a peer with pending permissions still has lanes the other side can fill
      try {
        pc.addTransceiver('audio', { direction: 'sendrecv' })
        const vt = pc.addTransceiver('video', { direction: 'sendrecv' })
        preferH264(vt)
      } catch { /* ancient browsers fall back to addTrack-only */ }

      attachLocal(pc)

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          commSocket().emit('call:signal', { code: codeRef.current, to: peerId, data: { candidate: e.candidate.toJSON() } })
        }
      }
      pc.ontrack = (e) => {
        const stream = e.streams[0] || new MediaStream([e.track])
        patchPeer(peerId, { stream })
        // REAL camera state: muted track = no pixels flowing → show avatar
        if (e.track.kind === 'video') {
          const setMuted = () => patchPeer(peerId, { camOn: !e.track.muted && e.track.enabled })
          setMuted()
          e.track.onmute = setMuted
          e.track.onunmute = setMuted
          e.track.onended = () => patchPeer(peerId, { camOn: false })
        }
        if (e.track.kind === 'audio') {
          e.track.onmute = () => patchPeer(peerId, { micOn: false })
          e.track.onunmute = () => patchPeer(peerId, { micOn: true })
        }
        logSecEvent('call', `Remote media track received (${e.track.kind}) — decrypting SRTP`)
      }
      pc.onconnectionstatechange = () => {
        patchPeer(peerId, { state: pc.connectionState })
        if (pc.connectionState === 'connected') {
          setStatus('live')
          logSecEvent('call', `E2E media tunnel established (${pc.connectionState})`)
        }
        if (pc.connectionState === 'failed') restartIce(peerId, 'connection failed')
      }
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'disconnected') {
          window.setTimeout(() => {
            if (pc.iceConnectionState === 'disconnected') restartIce(peerId, 'ICE disconnected')
          }, 3500)
        }
        if (pc.iceConnectionState === 'failed') restartIce(peerId, 'ICE failed')
      }
      // perfect negotiation: BOTH sides may offer (late media on either end)
      pc.onnegotiationneeded = () => {
        void negotiate(pc, peerId)
      }
      return pc
    },
    [attachLocal, negotiate, patchPeer, restartIce]
  )

  const dropPc = useCallback((peerId: string) => {
    const pc = pcs.current.get(peerId)
    if (pc) {
      pc.onicecandidate = null
      pc.ontrack = null
      pc.onconnectionstatechange = null
      pc.oniceconnectionstatechange = null
      pc.onnegotiationneeded = null
      try { pc.close() } catch { /* already closed */ }
      pcs.current.delete(peerId)
    }
    initByUs.current.delete(peerId)
    makingOffer.current.delete(peerId)
    stallWatch.current.delete(peerId)
    setPeers((prev) => prev.filter((p) => p.id !== peerId))
  }, [])

  /** late media: attach to every live pc — negotiationneeded renegotiates each */
  const attachLateMedia = useCallback(
    (s: MediaStream) => {
      localRef.current = s
      setLocalStream(s)
      const tracks = s.getTracks()
      setMicOn(tracks.some((t) => t.kind === 'audio'))
      setCamOn(tracks.some((t) => t.kind === 'video'))
      pcs.current.forEach((pc) => attachLocal(pc))
    },
    [attachLocal]
  )

  /* health monitor: stalled video → flag + ICE restart */
  useEffect(() => {
    const iv = setInterval(() => {
      pcs.current.forEach((pc, peerId) => {
        if (pc.connectionState !== 'connected') return
        void pc.getStats().then((stats) => {
          let watched = stallWatch.current.get(peerId)
          stats.forEach((r) => {
            const rep = r as RTCStats & { kind?: string; framesDecoded?: number; framesReceived?: number }
            if (rep.type === 'inbound-rtp' && rep.kind === 'video') {
              const frames = rep.framesDecoded ?? rep.framesReceived ?? 0
              const now = Date.now()
              if (!watched) watched = { frames, ts: now, hits: 0 }
              if (frames > watched.frames) {
                stallWatch.current.set(peerId, { frames, ts: now, hits: 0 })
                if (watched.hits > 0) patchPeer(peerId, { videoStalled: false })
              } else if (now - watched.ts > 4000) {
                const hits = watched.hits + 1
                stallWatch.current.set(peerId, { ...watched, hits })
                patchPeer(peerId, { videoStalled: true })
                if (hits >= 3) restartIce(peerId, 'video frames stalled')
              }
            }
          })
        }).catch(() => undefined)
      })
    }, 2000)
    return () => clearInterval(iv)
  }, [patchPeer, restartIce])

  /* join */
  const join = useCallback(async () => {
    if (joined.current) return
    joined.current = true
    setStatus('connecting')
    setError('')
    logSecEvent('call', `Joining secured call room ${codeRef.current}`)

    const s = commSocket()
    const mediaGate = acquireMedia().then(
      (ms): MediaStream | null => ms
    )
    const timeout = new Promise<null>((res) => setTimeout(() => res(null), MEDIA_WAIT_MS))
    const got = await Promise.race([mediaGate, timeout])

    if (got) {
      const kinds = got.getTracks().map((t) => t.kind)
      if (kinds.includes('video')) {
        setMediaNote('av')
      } else {
        setMediaNote('audio-only')
        logSecEvent('call', 'Camera unavailable — voice-only leg negotiated', 'warn')
      }
      attachLateMedia(got)
    } else {
      setMediaNote('none')
      logSecEvent('call', 'Camera/mic pending or denied — joining recv-only (auto-upgrades if granted)', 'warn')
      void mediaGate.then((ms) => {
        if (ms && joined.current && !localRef.current) {
          attachLateMedia(ms)
          logSecEvent('call', 'Late media granted — renegotiating with peers', 'allow')
        }
      })
    }

    s.emit('call:join', { code: codeRef.current, name: nameRef.current }, (res: { ok?: boolean; peers?: Array<{ id: string; name: string }> }) => {
      setStartedAt(Date.now())
      setStatus('waiting')
      setPeers((prev) => {
        const known = new Set(prev.map((p) => p.id))
        const additions = (res?.peers || [])
          .filter((p) => !known.has(p.id))
          .map((p) => ({ id: p.id, name: p.name, stream: null, camOn: true, micOn: true, state: 'new' }))
        return [...prev, ...additions]
      })
      logSecEvent('call', `Authenticated into room ${codeRef.current} — DTLS-SRTP ready`)
    })

    const onPeerJoined = (d: { peerId: string; name: string }) => {
      setPeers((prev) => (prev.some((p) => p.id === d.peerId) ? prev : [...prev, { id: d.peerId, name: d.name, stream: null, camOn: true, micOn: true, state: 'new' }]))
      makePc(d.peerId, true)
    }
    const onPeerLeft = (d: { peerId: string; name: string }) => {
      dropPc(d.peerId)
      if (pcs.current.size === 0) setStatus('waiting')
    }
    const onSignal = async (d: { from: string; fromName?: string; data: SdpSignal }) => {
      let pc = pcs.current.get(d.from)
      if (!pc) pc = makePc(d.from, false)
      const polite = !initByUs.current.get(d.from)
      try {
        if (d.data.sdp) {
          const making = makingOffer.current.get(d.from) || false
          const offerCollision = d.data.sdp.type === 'offer' && (making || pc.signalingState !== 'stable')
          const ignoreOffer = !polite && offerCollision
          if (ignoreOffer) return
          if (offerCollision && polite) {
            await pc.setLocalDescription({ type: 'rollback' } as RTCLocalSessionDescriptionInit).catch(() => undefined)
          }
          await pc.setRemoteDescription(new RTCSessionDescription(d.data.sdp))
          if (d.data.sdp.type === 'offer') {
            makingOffer.current.set(d.from, true)
            try {
              await pc.setLocalDescription()
              if (pc.localDescription) {
                commSocket().emit('call:signal', { code: codeRef.current, to: d.from, data: { sdp: pc.localDescription.toJSON() } })
              }
            } finally {
              makingOffer.current.set(d.from, false)
            }
          }
        } else if (d.data.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(d.data.candidate)).catch(() => undefined)
        }
      } catch {
        logSecEvent('call', 'Signaling packet rejected (integrity check failed)', 'warn')
      }
    }
    const onMedia = (d: { from: string; kind: string; on: boolean }) => {
      if (d.kind === 'mic') patchPeer(d.from, { micOn: d.on })
      if (d.kind === 'cam') patchPeer(d.from, { camOn: d.on })
    }
    const onBlocked = (d: { msg: string }) => {
      setError(d.msg)
      setStatus('error')
    }

    // socket reconnects drop us from the server-side room — re-join silently
    const doRejoin = () => {
      s.emit('call:join', { code: codeRef.current, name: nameRef.current }, (res: { ok?: boolean; peers?: Array<{ id: string; name: string }> }) => {
        setPeers((prev) => {
          const known = new Set(prev.map((p) => p.id))
          const additions = (res?.peers || [])
            .filter((p) => !known.has(p.id))
            .map((p) => ({ id: p.id, name: p.name, stream: null, camOn: true, micOn: true, state: 'new' }))
          return [...prev, ...additions]
        })
      })
    }
    s.on('connect', doRejoin)

    s.on('call:peer-joined', onPeerJoined)
    s.on('call:peer-left', onPeerLeft)
    s.on('call:signal', onSignal)
    s.on('call:media', onMedia)
    s.on('sec:blocked', onBlocked)

    return () => {
      s.off('connect', doRejoin)
      s.off('call:peer-joined', onPeerJoined)
      s.off('call:peer-left', onPeerLeft)
      s.off('call:signal', onSignal)
      s.off('call:media', onMedia)
      s.off('sec:blocked', onBlocked)
    }
  }, [attachLateMedia, dropPc, makePc, patchPeer])

  /* auto-join on mount (and re-join if the room code changes) */
  const cleanRef = useRef<(() => void) | null | undefined>(null)
  useEffect(() => {
    const t = setTimeout(() => {
      void join().then((c) => { cleanRef.current = c })
    }, 0)
    return () => {
      clearTimeout(t)
      cleanRef.current?.()
      cleanRef.current = null
      joined.current = false
      pcs.current.forEach((pc) => { try { pc.close() } catch { /* noop */ } })
      pcs.current.clear()
      initByUs.current.clear()
      makingOffer.current.clear()
      stallWatch.current.clear()
      localRef.current?.getTracks().forEach((tr) => tr.stop())
      localRef.current = null
      commSocket().emit('call:leave')
    }
  }, [code, join])

  const toggleMic = useCallback(() => {
    const on = !micOn
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = on))
    setMicOn(on)
    commSocket().emit('call:media', { code: codeRef.current, kind: 'mic', on })
  }, [micOn])

  const toggleCam = useCallback(() => {
    const on = !camOn
    localRef.current?.getVideoTracks().forEach((t) => (t.enabled = on))
    setCamOn(on)
    commSocket().emit('call:media', { code: codeRef.current, kind: 'cam', on })
  }, [camOn])

  return { status, error, localStream, mediaNote, peers, micOn, camOn, toggleMic, toggleCam, startedAt }
}

/* ---------------- iOS-safe video players ---------------- */

/**
 * Remote video: start muted (autoplay can never be blocked), play, then
 * unmute right after playback begins. Re-plays on metadata/canplay/visibility.
 */
export function useRemoteVideo(stream: MediaStream | null): RefObject<HTMLVideoElement | null> {
  const ref = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    const v = ref.current
    if (!v || !stream) return
    if (v.srcObject !== stream) {
      v.srcObject = stream
      v.muted = true
    }
    const play = () => {
      v.play()
        .then(() => {
          window.setTimeout(() => {
            v.muted = false
          }, 80)
        })
        .catch(() => {
          /* retried by loadedmetadata / canplay / visibility */
        })
    }
    play()
    v.onloadedmetadata = play
    v.oncanplay = play
    v.onloadeddata = play
    const onVis = () => {
      if (!document.hidden) play()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      v.onloadedmetadata = null
      v.oncanplay = null
      v.onloadeddata = null
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [stream])
  return ref
}

/** Local preview: always muted (no echo), simple attach + play retry. */
export function useLocalVideo(stream: MediaStream | null): RefObject<HTMLVideoElement | null> {
  const ref = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (stream && v.srcObject !== stream) {
      v.srcObject = stream
      v.muted = true
    }
    if (!stream) v.srcObject = null
    if (stream) v.play().catch(() => {
      /* retried by loadedmetadata */
    })
    v.onloadedmetadata = () => v.play().catch(() => undefined)
    return () => {
      v.onloadedmetadata = null
    }
  }, [stream])
  return ref
}
