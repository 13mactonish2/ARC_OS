/* REDSEC OS — gamesFeed: the Gaming Hub's ALWAYS-ON data layer (v7.4).
 * One client-side singleton that owns every game catalog the hub needs and
 * makes the "server down" era impossible:
 *
 *   • WARM AT BOOT — the moment the OS reaches the desktop (after boot,
 *     restart, login, or shutdown→power-on) every catalog is prefetched in
 *     parallel: the Pizza Edition catalog (the user-designated portal,
 *     pizzaedition.io), the live AAA web feed and the service health board.
 *     Opening Gaming Hub paints INSTANTLY from this in-memory data — zero
 *     delay, zero spinners.
 *   • ALWAYS REFRESH — the module watches the OS phase machine: every
 *     transition into 'desktop' (fresh start, restart cycle, lock/unlock)
 *     forces a background re-warm, so start / restart / shutdown always begin
 *     a fresh data transfer. A silent 5-minute timer + a window-'online' hook
 *     keep the feed current during long sessions.
 *   • EVENT BUS — subscribers get the snapshot on every refresh and a
 *     `redsec:games-feed` window event is dispatched, so open windows (like
 *     Gaming Hub) hot-swap their data without remounting games.
 *   • NEVER DOWN — the backing APIs are all built to answer ok:true from disk
 *     mirrors / built-in seeds even when every upstream origin is offline.
 */
import { useOS } from './store'

/* ---------------- row shapes (mirror the API responses) ---------------- */
export interface PizzaGameRow {
  id: string
  slug: string
  title: string
  category: string
  cat2: string
  tags: string[]
  desc: string
  controls: string
  thumb: string
  play: string
  page: string
}
export interface WebGameRow {
  id: string; title: string; thumb: string; url: string
  width: number; height: number; category: string; description: string
}
export interface GamesHealth {
  ok: boolean; alwaysOn: boolean; online: boolean; checkedAt: number
  services: {
    pizza: { up: boolean; games?: number; origin?: string; code?: number; note: string }
    webgames: { up: boolean; note: string }
  }
}

export interface FeedState {
  pizza: PizzaGameRow[] | null
  pizzaTotalAll: number
  web: WebGameRow[] | null
  webTotalAll: number
  health: GamesHealth | null
  at: number
}

let state: FeedState = { pizza: null, pizzaTotalAll: 0, web: null, webTotalAll: 0, health: null, at: 0 }
const listeners = new Set<(s: FeedState) => void>()
let warming = false
let initialized = false
let lastRefresh = 0

function emit() {
  state = { ...state, at: Date.now() }
  for (const l of listeners) {
    try { l(state) } catch { /* a bad subscriber never breaks the feed */ }
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('redsec:games-feed'))
}

async function jget<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { cache: 'no-store' })
    if (!r.ok) return null
    return (await r.json()) as T
  } catch { return null }
}

/* ---------------- warm: one parallel sweep of every catalog ---------------- */
export async function warmGamesFeed(opts?: { force?: boolean }): Promise<void> {
  if (warming) return
  const allFresh = state.pizza && state.web
  if (!opts?.force && allFresh && Date.now() - lastRefresh < 60_000) return
  warming = true
  try {
    const [pz, wg, health] = await Promise.all([
      jget<{ ok?: boolean; games?: PizzaGameRow[]; totalAll?: number }>('/api/games/pizza?limit=400'),
      jget<{ ok?: boolean; games?: WebGameRow[]; totalAll?: number }>('/api/webgames?limit=300'),
      jget<GamesHealth>('/api/games/health'),
    ])
    if (pz?.ok && Array.isArray(pz.games)) {
      state.pizza = pz.games
      state.pizzaTotalAll = pz.totalAll || pz.games.length
    }
    if (wg?.ok && Array.isArray(wg.games)) {
      state.web = wg.games
      state.webTotalAll = wg.totalAll || wg.games.length
    }
    if (health?.ok) state.health = health
    lastRefresh = Date.now()
    emit()
  } finally {
    warming = false
  }
}

export function getGamesFeed(): Readonly<FeedState> { return state }

/** subscribe to feed updates — the callback fires immediately with the
 * current snapshot, then after every refresh. Returns an unsubscribe fn. */
export function subscribeGamesFeed(cb: (s: FeedState) => void): () => void {
  listeners.add(cb)
  cb(state)
  return () => { listeners.delete(cb) }
}

/* ---------------- init: phase watcher + timers (call once from OSRoot) ---- */
export function initGamesFeed(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  /* first paint of the session (covers refresh landing straight on desktop) */
  void warmGamesFeed()

  /* ALWAYS REFRESH ON POWER EVENTS — watch the OS phase machine. Every
   * transition INTO 'desktop' (boot finished, restart handed back, login,
   * lock-screen unlock, shutdown→power-on) forces a fresh data transfer, so
   * start / restart / shutdown cycles always begin with hot catalogs and the
   * hub never shows a delay. */
  useOS.subscribe((s, prev) => {
    if (s.phase === prev.phase) return
    if (s.phase === 'desktop') void warmGamesFeed({ force: true })
  })

  /* silent 5-minute refresh while on the desktop */
  window.setInterval(() => {
    if (useOS.getState().phase === 'desktop') void warmGamesFeed()
  }, 5 * 60_000)

  /* network came back → force re-warm immediately */
  window.addEventListener('online', () => void warmGamesFeed({ force: true }))
}
