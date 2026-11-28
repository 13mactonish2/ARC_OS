// REDSEC 5.0 — 2048 (classic tile game, fully offline)
'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { RotateCcw, ImageDown, Trophy } from 'lucide-react'
import { AppShell, Toolbar, TBtn, saveImageToPhotos } from './_shared'
import { useOS } from '@/lib/os/store'
import { osSound } from '@/lib/os/sound'
import type { AppProps } from '@/lib/os/types'

/* ---------------- game model ---------------- */

type Dir = 'up' | 'down' | 'left' | 'right'
interface Tile {
  id: number
  val: number
  new?: boolean // spawned this move (appear animation)
  merged?: boolean // created by a merge this move (pop animation)
}
type Grid = (Tile | null)[][] // 4×4

const BEST_KEY = 'redsec5.game2048.best'
let tileSeq = 0

function emptyGrid(): Grid {
  return Array.from({ length: 4 }, () => Array<Tile | null>(4).fill(null))
}

function nextTile(val: number): Tile {
  tileSeq++
  return { id: tileSeq, val, new: true }
}

/** spawn a 2 (90%) or 4 (10%) on a random empty cell — caller only does this after VALID moves */
function spawnTile(grid: Grid): Grid {
  const empties: Array<[number, number]> = []
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!grid[r][c]) empties.push([r, c])
  if (!empties.length) return grid
  const [r, c] = empties[Math.floor(Math.random() * empties.length)]
  const g = grid.map((row) => row.slice())
  g[r][c] = nextTile(Math.random() < 0.9 ? 2 : 4)
  return g
}

/** cell (r,c) for line i, position j in movement order (j = 0 is closest to the wall) */
function coordOf(dir: Dir, i: number, j: number): [number, number] {
  switch (dir) {
    case 'left': return [i, j]
    case 'right': return [i, 3 - j]
    case 'up': return [j, i]
    case 'down': return [3 - j, i]
  }
}

interface StepResult {
  grid: Grid
  gained: number
  merges: number
  moved: boolean
  reached2048: boolean
}

/** slide + merge — each existing tile merges at most once per move (classic 2048 rules) */
function stepGame(grid: Grid, dir: Dir): StepResult {
  const out = emptyGrid()
  let gained = 0
  let merges = 0
  let moved = false
  let reached2048 = false

  for (let i = 0; i < 4; i++) {
    // tiles of line i, ordered from the wall outwards
    const line: Tile[] = []
    for (let j = 0; j < 4; j++) {
      const [r, c] = coordOf(dir, i, j)
      const t = grid[r][c]
      if (t) line.push(t)
    }
    const before = line.map((t) => t.val).join(',')

    const packed: Tile[] = []
    for (let k = 0; k < line.length; k++) {
      const t = line[k]
      const nx = line[k + 1]
      if (nx && nx.val === t.val) {
        // t sits closer to the wall → it absorbs nx; nx dies here (it already had its move)
        const v = t.val * 2
        tileSeq++
        packed.push({ id: tileSeq, val: v, merged: true })
        gained += v
        merges++
        if (v === 2048) reached2048 = true
        k++ // skip the absorbed tile — one merge per tile per move
      } else {
        packed.push(t)
      }
    }
    if (packed.map((t) => t.val).join(',') !== before) moved = true

    for (let s = 0; s < packed.length; s++) {
      const [r, c] = coordOf(dir, i, s)
      out[r][c] = packed[s]
    }
  }
  return { grid: out, gained, merges, moved, reached2048 }
}

function canMove(grid: Grid): boolean {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const t = grid[r][c]
      if (!t) return true
      if (c < 3 && grid[r][c + 1] && grid[r][c + 1]!.val === t.val) return true
      if (r < 3 && grid[r + 1][c] && grid[r + 1][c]!.val === t.val) return true
    }
  }
  return false
}

/* ---------------- visuals ---------------- */

const TILE_STYLE: Record<number, { bg: string; fg: string; size?: string }> = {
  2: { bg: '#eee4da', fg: '#776e65' },
  4: { bg: '#ede0c8', fg: '#776e65' },
  8: { bg: '#f2b179', fg: '#f9f6f2' },
  16: { bg: '#f59563', fg: '#f9f6f2' },
  32: { bg: '#f67c5f', fg: '#f9f6f2' },
  64: { bg: '#f65e3b', fg: '#f9f6f2' },
  128: { bg: '#edcf72', fg: '#f9f6f2', size: 'text-2xl' },
  256: { bg: '#edcc61', fg: '#f9f6f2', size: 'text-2xl' },
  512: { bg: '#edc850', fg: '#f9f6f2', size: 'text-2xl' },
  1024: { bg: '#edc53f', fg: '#f9f6f2', size: 'text-xl' },
  2048: { bg: '#edc22e', fg: '#f9f6f2', size: 'text-xl' },
}
function tileStyle(v: number): { bg: string; fg: string; size: string } {
  const s = TILE_STYLE[v]
  if (s) return { bg: s.bg, fg: s.fg, size: s.size || 'text-3xl' }
  return { bg: '#3c3a32', fg: '#f9f6f2', size: 'text-xl' } // super tiles (4096+)
}

/** absolute position for a tile at row/col inside the padded board layer (gap 8px) */
function posStyle(r: number, c: number): CSSProperties {
  const cell = 'calc((100% - 24px) / 4)'
  return {
    width: cell,
    height: cell,
    left: `calc(${c} * ((100% - 24px) / 4 + 8px))`,
    top: `calc(${r} * ((100% - 24px) / 4 + 8px))`,
  }
}

interface GameState {
  grid: Grid
  score: number
  won: boolean // 2048 reached (overlay shown once)
  keepGoing: boolean // dismissed the win overlay
  over: boolean
}

function freshGame(): GameState {
  const grid = spawnTile(spawnTile(emptyGrid())) // two starting tiles
  return { grid, score: 0, won: false, keepGoing: false, over: false }
}

function loadBest(): number {
  if (typeof window === 'undefined') return 0
  try {
    return Number(localStorage.getItem(BEST_KEY) || 0) || 0
  } catch {
    return 0
  }
}

/* ---------------- component ---------------- */

export default function Game2048App({ winId, args }: AppProps) {
  const [game, setGame] = useState<GameState>(() => freshGame())
  const [best, setBest] = useState(() => loadBest())
  const bestRef = useRef(best)
  const gameRef = useRef(game)
  const touchRef = useRef<{ x: number; y: number } | null>(null)
  const volume = useOS((s) => s.volume)
  const volRef = useRef(volume)
  useEffect(() => {
    volRef.current = volume
  }, [volume])

  const newGame = useCallback(() => {
    const g = freshGame()
    gameRef.current = g
    setGame(g)
  }, [])

  const doMove = useCallback((dir: Dir) => {
    const cur = gameRef.current
    if (cur.over) return
    const res = stepGame(cur.grid, dir)
    if (!res.moved) return
    const withSpawn = spawnTile(res.grid)
    const next: GameState = {
      grid: withSpawn,
      score: cur.score + res.gained,
      won: cur.won || res.reached2048,
      keepGoing: cur.keepGoing,
      over: !canMove(withSpawn),
    }
    gameRef.current = next
    setGame(next)
    if (next.score > bestRef.current) {
      bestRef.current = next.score
      setBest(next.score)
      try {
        localStorage.setItem(BEST_KEY, String(next.score))
      } catch {
        /* storage unavailable */
      }
    }
    if (res.merges > 0) osSound.merge(volRef.current)
    else osSound.tick(volRef.current)
  }, [])

  /* keyboard — only while this window is focused; arrows must not scroll the page */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useOS.getState().focusedWin !== winId) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      const k = e.key.toLowerCase()
      let dir: Dir | null = null
      if (e.key === 'ArrowLeft' || k === 'a') dir = 'left'
      else if (e.key === 'ArrowRight' || k === 'd') dir = 'right'
      else if (e.key === 'ArrowUp' || k === 'w') dir = 'up'
      else if (e.key === 'ArrowDown' || k === 's') dir = 'down'
      if (!dir) return
      e.preventDefault() // stop page / desktop scroll on arrows (WASD too — game takes them)
      doMove(dir)
    }
    window.addEventListener('keydown', onKey, { passive: false })
    return () => window.removeEventListener('keydown', onKey)
  }, [doMove, winId])

  /* touch swipe */
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    const t = e.touches[0]
    touchRef.current = { x: t.clientX, y: t.clientY }
  }, [])
  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const start = touchRef.current
      touchRef.current = null
      if (!start) return
      const t = e.changedTouches[0]
      if (!t) return
      const dx = t.clientX - start.x
      const dy = t.clientY - start.y
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return
      if (Math.abs(dx) > Math.abs(dy)) doMove(dx > 0 ? 'right' : 'left')
      else doMove(dy > 0 ? 'down' : 'up')
    },
    [doMove]
  )

  /* score card → canvas → Photos */
  const saveCard = useCallback(async () => {
    const cv = document.createElement('canvas')
    cv.width = 800
    cv.height = 500
    const ctx = cv.getContext('2d')
    if (!ctx) return
    // background
    const grad = ctx.createLinearGradient(0, 0, 800, 500)
    grad.addColorStop(0, '#10141f')
    grad.addColorStop(1, '#1b2233')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 800, 500)
    ctx.strokeStyle = '#edc22e'
    ctx.lineWidth = 6
    ctx.strokeRect(14, 14, 772, 472)
    // title
    ctx.fillStyle = '#edc22e'
    ctx.font = 'bold 52px Georgia, serif'
    ctx.textAlign = 'center'
    ctx.fillText('REDSEC 2048', 400, 120)
    ctx.fillStyle = '#94a3b8'
    ctx.font = '20px system-ui, sans-serif'
    ctx.fillText('REDSEC 6.0 · BlueStringRay', 400, 152)
    // score + best
    ctx.fillStyle = '#f8fafc'
    ctx.font = 'bold 84px system-ui, sans-serif'
    ctx.fillText(String(game.score), 400, 272)
    ctx.fillStyle = '#94a3b8'
    ctx.font = '22px system-ui, sans-serif'
    ctx.fillText('SCORE', 400, 304)
    ctx.fillStyle = '#38bdf8'
    ctx.font = 'bold 30px system-ui, sans-serif'
    ctx.fillText(`Best: ${Math.max(best, game.score)}`, 400, 366)
    // date
    ctx.fillStyle = '#64748b'
    ctx.font = '18px system-ui, sans-serif'
    ctx.fillText(new Date().toLocaleString(), 400, 440)
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, 'image/png'))
    if (!blob) return
    try {
      await saveImageToPhotos(blob, `2048-${game.score}.png`, 'game')
    } catch {
      /* notification handled upstream */
    }
  }, [best, game.score])

  const tiles: Array<{ t: Tile; r: number; c: number }> = []
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    const t = game.grid[r][c]
    if (t) tiles.push({ t, r, c })
  }

  const showWin = game.won && !game.keepGoing && !game.over

  return (
    <AppShell>
      <Toolbar>
        <button
          type="button"
          onClick={newGame}
          className="flex h-8 items-center gap-1.5 rounded-md bg-sky-600/80 px-2.5 text-xs font-medium text-white transition-all hover:bg-sky-500"
          title="Start a new game"
        >
          <RotateCcw className="h-4 w-4" /> New Game
        </button>
        <div className="mx-1 h-5 w-px bg-white/10" />
        <TBtn onClick={() => void saveCard()} title="Render score card and save it to Photos">
          <ImageDown className="h-4 w-4" /> Save score card
        </TBtn>
        <div className="ml-auto flex items-center gap-1.5">
          <div className="flex h-9 min-w-20 flex-col items-center justify-center rounded-md bg-[#bbada0] px-2 leading-none">
            <span className="text-[9px] font-bold uppercase tracking-wider text-[#eee4da]">Score</span>
            <span className="text-sm font-bold text-white">{game.score}</span>
          </div>
          <div className="flex h-9 min-w-20 flex-col items-center justify-center rounded-md bg-[#bbada0] px-2 leading-none">
            <span className="flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-[#eee4da]">
              <Trophy className="h-2.5 w-2.5" /> Best
            </span>
            <span className="text-sm font-bold text-white">{Math.max(best, game.score)}</span>
          </div>
        </div>
      </Toolbar>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto bg-[#0c101c] p-4">
        <div className="relative w-full max-w-[420px] touch-none select-none" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          {/* board */}
          <div className="relative rounded-xl bg-[#bbada0] p-2 shadow-inner">
            <div className="relative aspect-square w-full">
              {/* empty cells */}
              {Array.from({ length: 16 }, (_, i) => (
                <div
                  key={i}
                  className="absolute rounded-md bg-[#cdc1b4]"
                  style={posStyle(Math.floor(i / 4), i % 4)}
                />
              ))}
              {/* tiles */}
              {tiles.map(({ t, r, c }) => {
                const st = tileStyle(t.val)
                return (
                  <div
                    key={t.id}
                    className={`absolute flex items-center justify-center rounded-md font-bold shadow transition-all duration-100 ease-in-out ${st.size} ${t.merged ? 'tile-2048-pop' : ''} ${t.new ? 'tile-2048-appear' : ''}`}
                    style={{ ...posStyle(r, c), background: st.bg, color: st.fg }}
                  >
                    {t.val}
                  </div>
                )
              })}
            </div>

            {/* win overlay */}
            {showWin && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-xl bg-[#edc22e]/90 p-6 text-center backdrop-blur-[2px]">
                <div className="text-3xl font-extrabold text-[#776e65]">You win!</div>
                <div className="text-sm font-medium text-[#776e65]">You made the 2048 tile.</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const g = { ...gameRef.current, keepGoing: true }
                      gameRef.current = g
                      setGame(g)
                    }}
                    className="rounded-lg bg-[#776e65] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6b6259]"
                  >
                    Keep going
                  </button>
                  <button type="button" onClick={newGame} className="rounded-lg bg-white/80 px-4 py-2 text-sm font-semibold text-[#776e65] hover:bg-white">
                    New game
                  </button>
                </div>
              </div>
            )}

            {/* game over overlay */}
            {game.over && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-xl bg-[#776e65]/90 p-6 text-center backdrop-blur-[2px]">
                <div className="text-3xl font-extrabold text-white">Game Over</div>
                <div className="text-sm text-white/80">No moves left — score {game.score}</div>
                <button
                  type="button"
                  onClick={newGame}
                  className="flex items-center gap-1.5 rounded-lg bg-[#edc22e] px-4 py-2 text-sm font-semibold text-[#776e65] hover:bg-[#f0cf53]"
                >
                  <RotateCcw className="h-4 w-4" /> Try again
                </button>
              </div>
            )}
          </div>

          <div className="mt-3 text-center text-[11px] text-slate-500">
            Arrow keys / WASD to move · swipe on touch · merge tiles to reach <span className="font-semibold text-[#edc22e]">2048</span>
          </div>
        </div>
      </div>

      <style jsx global>{`
        @keyframes tile-2048-appear-kf {
          0% { opacity: 0; transform: scale(0.4); }
          100% { opacity: 1; transform: scale(1); }
        }
        .tile-2048-appear {
          animation: tile-2048-appear-kf 0.16s ease-out;
        }
        @keyframes tile-2048-pop-kf {
          0% { transform: scale(1); }
          45% { transform: scale(1.18); }
          100% { transform: scale(1); }
        }
        .tile-2048-pop {
          animation: tile-2048-pop-kf 0.18s ease-in-out;
        }
      `}</style>
    </AppShell>
  )
}
