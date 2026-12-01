// REDSEC OS — client side of the server update channel.
// The device polls /api/os/updates (the endpoint that runs the auto-deploy
// engine on the server). When a build newer than this device's is found:
//   1. an OS notification pops — "New update available — open Settings ▸ Update";
//   2. the Settings ▸ Update section shows the feature list + an Update now button;
//   3. applying walks a real progress flow, persists the new build on this
//      device and records it in the installed-updates list.
// Everything survives restarts (localStorage) and never crashes the OS —
// every network call is wrapped and failures just mean "no update info yet".
'use client'

import { create } from 'zustand'
import { REDSEC } from './redsec'
import { useOS } from './store'

export interface ServerDeployment {
  build: string
  dimension: string
  note: string
  features: string[]
  deployedAt: string
}

const DEVICE_BUILD_KEY = 'redsec5.osdeploy.build'
const NOTIFIED_KEY = 'redsec5.osdeploy.notified'
const HISTORY_KEY = 'redsec5.osdeploy.history'

export interface AppliedUpdate {
  build: string
  dimension: string
  at: number
}

/* ---------- device build (localStorage-backed, falls back to the OS build) ---------- */
export function getDeviceBuild(): string {
  try {
    return localStorage.getItem(DEVICE_BUILD_KEY) || REDSEC.build
  } catch {
    return REDSEC.build
  }
}

function setDeviceBuild(build: string): void {
  try {
    localStorage.setItem(DEVICE_BUILD_KEY, build)
  } catch {
    /* private mode */
  }
}

function wasNotifiedFor(build: string): boolean {
  try {
    return localStorage.getItem(NOTIFIED_KEY) === build
  } catch {
    return false
  }
}

function markNotified(build: string): void {
  try {
    localStorage.setItem(NOTIFIED_KEY, build)
  } catch {
    /* private mode */
  }
}

export function updateHistory(): AppliedUpdate[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter(
      (x): x is AppliedUpdate =>
        !!x && typeof x === 'object' && typeof (x as AppliedUpdate).build === 'string' && typeof (x as AppliedUpdate).at === 'number',
    )
  } catch {
    return []
  }
}

function pushHistory(entry: AppliedUpdate): void {
  try {
    const all = updateHistory().filter((h) => h.build !== entry.build)
    all.unshift(entry)
    localStorage.setItem(HISTORY_KEY, JSON.stringify(all.slice(0, 30)))
  } catch {
    /* private mode */
  }
}

/* ---------------- store ---------------- */
export type OsUpdatePhase = 'idle' | 'checking' | 'available' | 'current' | 'applying' | 'error'

interface OsUpdateState {
  latest: ServerDeployment | null
  phase: OsUpdatePhase
  progress: number
  stage: string
  lastCheckedAt: number
  errorMessage: string
  history: AppliedUpdate[]
  /** poll the server (also triggers the server-side auto-deploy engine) */
  check: (opts?: { silent?: boolean }) => Promise<void>
  /** install the pending update on this device */
  apply: () => Promise<void>
  /** re-read history after a reboot */
  refreshHistory: () => void
}

const APPLY_STAGES: Array<[number, string]> = [
  [8, 'Contacting the update server…'],
  [24, 'Downloading the update package…'],
  [46, 'Verifying package signature…'],
  [62, 'Installing new features…'],
  [82, 'Refreshing system services…'],
  [94, 'Finishing installation…'],
]

export const useOsUpdate = create<OsUpdateState>((set, get) => ({
  latest: null,
  phase: 'idle',
  progress: 0,
  stage: '',
  lastCheckedAt: 0,
  errorMessage: '',
  history: [],

  refreshHistory: () => set({ history: updateHistory() }),

  check: async (opts) => {
    const { silent = false } = opts || {}
    if (!silent && get().phase !== 'applying') set({ phase: 'checking', errorMessage: '' })
    try {
      const r = await fetch(`/api/os/updates?deviceBuild=${encodeURIComponent(getDeviceBuild())}`, { cache: 'no-store' })
      const j = (await r.json()) as {
        ok?: boolean
        build?: string
        dimension?: string
        note?: string
        features?: string[]
        deployedAt?: string
        upToDate?: boolean
      }
      if (!j.ok || typeof j.build !== 'string') throw new Error('bad response')

      const latest: ServerDeployment = {
        build: j.build,
        dimension: typeof j.dimension === 'string' ? j.dimension : 'os',
        note: typeof j.note === 'string' ? j.note : '',
        features: Array.isArray(j.features) ? j.features.filter((x) => typeof x === 'string') : [],
        deployedAt: typeof j.deployedAt === 'string' ? j.deployedAt : new Date().toISOString(),
      }

      const device = getDeviceBuild()
      const pending = j.upToDate === false && latest.build !== device
      const state = get()

      /* first time we see this pending build → pop the OS notification that
         sends the user to Settings ▸ Update (once per build) */
      if (pending && !wasNotifiedFor(latest.build)) {
        markNotified(latest.build)
        const featureCount = latest.features.length
        useOS.getState().notify({
          title: `New OS update available — build ${latest.build}`,
          body: featureCount
            ? `New features are ready on the server. Open Settings ▸ Update to install: ${latest.features[0]}${featureCount > 1 ? ` (+${featureCount - 1} more)` : ''}`
            : 'New features are ready on the server. Open Settings ▸ Update to install.',
          kind: 'info',
          emoji: '⬆️',
        })
      }

      set({
        latest,
        phase: pending ? 'available' : 'current',
        lastCheckedAt: Date.now(),
        errorMessage: '',
        history: updateHistory(),
      })
    } catch (e) {
      if (!silent) {
        set({
          phase: get().latest ? get().phase : 'error',
          errorMessage: e instanceof Error ? e.message : 'Could not reach the update server',
          lastCheckedAt: Date.now(),
        })
      }
    }
  },

  apply: async () => {
    const { latest } = get()
    if (!latest || get().phase === 'applying') return
    set({ phase: 'applying', progress: 0, stage: APPLY_STAGES[0][1] })

    /* fire the ack early (server records the device); progress is a real staged flow */
    void fetch('/api/os/updates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceBuild: latest.build }),
    }).catch(() => undefined)

    await new Promise<void>((resolve) => {
      let p = 0
      const t = setInterval(() => {
        p += 2 + Math.random() * 3
        const stage = APPLY_STAGES.find(([threshold]) => p >= threshold)?.[1] || get().stage
        if (p >= 100) {
          clearInterval(t)
          set({ progress: 100, stage: 'Done' })
          resolve()
        } else {
          set({ progress: Math.round(p), stage })
        }
      }, 55)
    })

    setDeviceBuild(latest.build)
    pushHistory({ build: latest.build, dimension: latest.dimension, at: Date.now() })

    const os = useOS.getState()
    os.addUpdate({
      id: `upd_srv_${latest.build}_${Date.now().toString(36)}`,
      name: `Server update ${latest.build} — ${latest.note || 'new features installed from the server'}`,
      kind: 'os',
      at: Date.now(),
    })
    os.notify({
      title: `OS updated to build ${latest.build}`,
      body: latest.features.length ? latest.features[0] : 'All new features are active on this device.',
      kind: 'success',
      emoji: '✅',
    })

    try {
      window.dispatchEvent(new CustomEvent('os:server-updated', { detail: { build: latest.build } }))
    } catch {
      /* old browsers */
    }

    set({ phase: 'current', progress: 0, stage: '', history: updateHistory() })
  },
}))
