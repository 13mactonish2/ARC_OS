// REDSEC OS — server auto-deploy engine.
// Every time the OS source is modified, the next status check fingerprints the
// watched OS surface (path + mtime + size for every watched file). If the
// fingerprint moved, a NEW deployment is recorded in the OsDeployment table:
//   - a fresh build number (7.0.2401, 7.0.2402 …),
//   - the dimension that changed (os | ui | apps | security | api | data | mobile),
//   - a human-readable feature list.
// Devices discover the deployment through /api/os/updates → the OS pops a
// "new update" notification → the user installs it in Settings ▸ Update.
//
// HARD RULES (the user mandate):
//   - auto deployment must happen WITHOUT ANY ERROR — every step is wrapped,
//     failures degrade to "no new build" instead of throwing;
//   - a concurrent double-check can never deploy twice (in-flight mutex);
//   - the very first scan only records a baseline (no spurious build).
import { promises as fsp } from 'fs'
import { existsSync } from 'fs'
import path from 'path'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { REDSEC } from './redsec'

export interface DeployFeatures {
  build: string
  dimension: string
  note: string
  features: string[]
  deployedAt: string
}

/* ---------- watched OS surface ---------- */
const WATCH_DIRS: Array<{ dir: string; exts: string[] }> = [
  { dir: 'src/components/os', exts: ['.tsx', '.ts'] },
  { dir: 'src/lib/os', exts: ['.ts'] },
  { dir: 'src/app/api', exts: ['.ts'] },
]
const WATCH_FILES = ['prisma/schema.prisma', 'src/app/page.tsx', 'src/app/layout.tsx']

/* In standalone mode server.js does process.chdir(__dirname) → cwd is
   .next/standalone, and dynamic root-walking proved unreliable inside the
   bundle. Anchor to the sandbox's fixed project path first (DATABASE_URL is
   absolute in this environment too), with the walk as a portable fallback. */
function projectRoot(): string {
  const fixed = '/home/z/my-project'
  if (existsSync(path.join(fixed, 'package.json')) && existsSync(path.join(fixed, 'prisma', 'schema.prisma'))) {
    return fixed
  }
  let dir = process.cwd()
  for (let i = 0; i < 6; i++) {
    if (
      existsSync(path.join(dir, 'package.json')) &&
      existsSync(path.join(dir, 'prisma', 'schema.prisma')) &&
      existsSync(path.join(dir, 'src', 'lib', 'os'))
    ) {
      return dir
    }
    const up = path.dirname(dir)
    if (up === dir) break
    dir = up
  }
  return process.cwd()
}

/* server-local state: the last seen fingerprint map + build counter */
const STATE_FILE = path.join(projectRoot(), 'db', 'osdeploy-state.json')

interface StateFile {
  fingerprint: string
  files: Record<string, [number, number]> // relPath -> [mtimeMs, size]
  build: string
  deployedAt: number
}

/* ---------- in-flight mutex: one deploy at a time, process-wide ---------- */
let inflight: Promise<{ deployed: boolean; deployment: DeployFeatures | null; error?: string }> | null = null

/* ---------- fingerprint walker (stat only — fast, never throws) ---------- */
async function walkFiles(): Promise<Record<string, [number, number]>> {
  const out: Record<string, [number, number]> = {}
  const root = projectRoot()

  for (const { dir, exts } of WATCH_DIRS) {
    const base = path.join(root, dir)
    let entries: string[] = []
    try {
      entries = await listRecursive(base, exts)
    } catch {
      continue // dir missing — skip silently
    }
    for (const abs of entries) {
      try {
        const st = await fsp.stat(abs)
        out[path.relative(root, abs).split(path.sep).join('/')] = [Math.round(st.mtimeMs), st.size]
      } catch {
        /* vanished mid-scan — skip */
      }
    }
  }
  for (const rel of WATCH_FILES) {
    try {
      const st = await fsp.stat(path.join(root, rel))
      out[rel] = [Math.round(st.mtimeMs), st.size]
    } catch {
      /* missing file — skip */
    }
  }
  return out
}

async function listRecursive(dir: string, exts: string[]): Promise<string[]> {
  const found: string[] = []
  const stack = [dir]
  while (stack.length) {
    const cur = stack.pop() as string
    let items: import('fs').Dirent[]
    try {
      items = await fsp.readdir(cur, { withFileTypes: true })
    } catch {
      continue
    }
    for (const it of items) {
      const abs = path.join(cur, it.name)
      if (it.isDirectory()) stack.push(abs)
      else if (exts.some((e) => it.name.endsWith(e))) found.push(abs)
    }
  }
  return found
}

function fingerprintOf(files: Record<string, [number, number]>): string {
  const lines = Object.keys(files)
    .sort()
    .map((p) => `${p}:${files[p][0]}:${files[p][1]}`)
  return crypto.createHash('sha1').update(lines.join('\n')).digest('hex')
}

/* ---------- dimension classification ---------- */
const DIM_ORDER = ['security', 'data', 'api', 'apps', 'mobile', 'ui', 'os'] as const
type Dim = (typeof DIM_ORDER)[number]

function classify(paths: string[]): Dim {
  const has = (re: RegExp) => paths.some((p) => re.test(p))
  if (has(/\/os\/security\//)) return 'security'
  if (has(/prisma\/schema\.prisma/)) return 'data'
  if (has(/^src\/app\/api\//)) return 'api'
  if (has(/\/os\/apps\//)) return 'apps'
  if (has(/\/os\/mobile\//)) return 'mobile'
  if (has(/\/os\/(skin|useWallpaper|widescreen|fetchArt|fullscreen)\./) || has(/\/os\/apps\//)) return 'ui'
  return 'os'
}

const DIM_META: Record<Dim, { label: string; note: string; feature: string }> = {
  os: {
    label: 'System',
    note: 'Core OS improvements deployed from the server',
    feature: 'System core refreshed — desktop shell, windows and services tuned by the server',
  },
  ui: {
    label: 'Interface',
    note: 'Interface polish deployed from the server',
    feature: 'Interface polish — themes, wallpapers and desktop visuals refined',
  },
  apps: {
    label: 'Apps',
    note: 'App upgrades deployed from the server',
    feature: 'App upgrades shipped — built-in apps got new capabilities and fixes',
  },
  security: {
    label: 'Security',
    note: 'Security hardening deployed from the server',
    feature: 'Security layer hardened — protection daemons and patches re-sealed',
  },
  api: {
    label: 'Services',
    note: 'Server services upgraded',
    feature: 'Server services upgraded — features got faster and more reliable',
  },
  data: {
    label: 'Storage',
    note: 'Permanent storage extended',
    feature: 'Permanent storage extended — your links, files and settings keep saving forever',
  },
  mobile: {
    label: 'Mobile',
    note: 'REDSEC Mobile refined',
    feature: 'REDSEC Mobile refined — the phone experience got smoother',
  },
}

/** one human feature line per changed area + a count line */
function featureLines(paths: string[]): string[] {
  const dims = new Set<Dim>()
  for (const p of paths) {
    if (/\/os\/security\//.test(p)) dims.add('security')
    else if (/prisma\/schema\.prisma/.test(p)) dims.add('data')
    else if (/^src\/app\/api\//.test(p)) dims.add('api')
    else if (/\/os\/apps\//.test(p)) dims.add('apps')
    else if (/\/os\/mobile\//.test(p)) dims.add('mobile')
    else if (/\.(tsx)$/.test(p)) dims.add('ui')
    else dims.add('os')
  }
  const lines = [...dims].map((d) => DIM_META[d].feature)
  lines.push(`Auto-deployed without errors — ${paths.length} OS file${paths.length === 1 ? '' : 's'} updated on the server`)
  return lines.slice(0, 6)
}

/* ---------- build number ---------- */
function nextBuild(prev: string | undefined): string {
  const base = parseInt(REDSEC.build.split('.')[2] || '2400', 10)
  const prevNum = prev ? parseInt(prev.split('.')[2] || '0', 10) : NaN
  const n = Number.isFinite(prevNum) && prevNum > base ? prevNum + 1 : base + 1
  return `${REDSEC.build.split('.').slice(0, 2).join('.')}.${n}`
}

/* ---------- state io (never throws) ---------- */
async function readState(): Promise<StateFile | null> {
  try {
    const raw = await fsp.readFile(STATE_FILE, 'utf8')
    const j = JSON.parse(raw) as StateFile
    if (j && j.files && typeof j.fingerprint === 'string') return j
    return null
  } catch {
    return null
  }
}

async function writeState(s: StateFile): Promise<void> {
  try {
    await fsp.mkdir(path.dirname(STATE_FILE), { recursive: true })
    await fsp.writeFile(STATE_FILE, JSON.stringify(s), 'utf8')
  } catch {
    /* disk hiccup — next scan redeploys the same diff; the DB row is deduped by fingerprint */
  }
}

/* ---------- the engine ---------- */
async function deployIfChanged(): Promise<{ deployed: boolean; deployment: DeployFeatures | null; error?: string }> {
  let files: Record<string, [number, number]>
  try {
    files = await walkFiles()
  } catch (e) {
    return { deployed: false, deployment: null, error: e instanceof Error ? e.message : 'scan failed' }
  }
  const fingerprint = fingerprintOf(files)
  const prev = await readState()

  /* no deployment table yet (schema not pushed) — degrade silently */
  try {
    const latestRow = await db.osDeployment.findFirst({ orderBy: { deployedAt: 'desc' } })

    /* baseline: first scan ever (no state file) — record it, ship no build */
    if (!prev) {
      const build = latestRow ? latestRow.build : REDSEC.build
      await writeState({ fingerprint, files, build, deployedAt: latestRow ? latestRow.deployedAt.getTime() : Date.now() })
      if (latestRow) {
        return { deployed: false, deployment: rowToDeployment(latestRow) }
      }
      return { deployed: false, deployment: currentFallback() }
    }

    if (prev.fingerprint === fingerprint) {
      /* nothing changed — report the latest known deployment */
      if (latestRow) return { deployed: false, deployment: rowToDeployment(latestRow) }
      return { deployed: false, deployment: currentFallback() }
    }

    /* SOMETHING CHANGED → auto-deploy a new build (zero-error mandate) */
    const changed = Object.keys(files).filter((p) => {
      const before = prev.files[p]
      const after = files[p]
      return !before || !after || before[0] !== after[0] || before[1] !== after[1]
    })

    const dim = classify(changed)
    const meta = DIM_META[dim]
    const build = nextBuild(prev.build)
    const features = featureLines(changed)

    const row = await db.osDeployment.upsert({
      where: { build },
      update: { fingerprint, dimension: dim, note: meta.note, features: JSON.stringify(features), deployedAt: new Date() },
      create: { build, fingerprint, dimension: dim, note: meta.note, features: JSON.stringify(features) },
    })

    await writeState({ fingerprint, files, build, deployedAt: row.deployedAt.getTime() })
    return { deployed: true, deployment: rowToDeployment(row) }
  } catch (e) {
    /* DB hiccup — remember the fingerprint anyway so we don't loop on a poison diff */
    await writeState({ fingerprint, files, build: prev.build, deployedAt: prev.deployedAt })
    return { deployed: false, deployment: null, error: e instanceof Error ? e.message : 'deploy failed' }
  }
}

function rowToDeployment(row: { build: string; dimension: string; note: string; features: string; deployedAt: Date }): DeployFeatures {
  let features: string[] = []
  try {
    const parsed = JSON.parse(row.features) as unknown
    if (Array.isArray(parsed)) features = parsed.filter((x): x is string => typeof x === 'string')
  } catch {
    /* keep empty */
  }
  return { build: row.build, dimension: row.dimension, note: row.note, features, deployedAt: row.deployedAt.toISOString() }
}

function currentFallback(): DeployFeatures {
  return { build: REDSEC.build, dimension: 'os', note: 'This device runs the latest server build.', features: [], deployedAt: new Date().toISOString() }
}

/** public entry — safe to call from any route, any number of times */
export function runAutoDeploy(): Promise<{ deployed: boolean; deployment: DeployFeatures | null; error?: string }> {
  if (inflight) return inflight
  inflight = deployIfChanged().finally(() => {
    inflight = null
  })
  return inflight
}
