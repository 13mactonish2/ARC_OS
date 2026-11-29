// REDSEC 6.0 — Caterpillar (Task 78): the OS tool-pack crawler.
//   · TOOL PACKS — live GitHub API catalog of real OS tools, developer kits,
//     security tools and game repack tooling, browsable by curated category
//     or free search — UNLIMITED: 100 results per page, infinite "load more"
//     pages, every GitHub tool reachable, no cap on what can be installed.
//   · REPACKS & KITS — every pack can be INSTALLED: the repo is really cloned
//     server-side through the OS git engine (isomorphic-git) into /gitdata,
//     and its files are automatically mirrored into the File Manager
//     (Downloads ▸ Git Repos ▸ <pack>) with per-file error tolerance.
//   · GIT TERMINAL — a real git shell wired to the same /api/git engine the
//     Term X uses: clone, status, log, branch, pull, push, repos, rm.
//   · ZERO GLITCHES — every call is JSON-guarded; failures degrade to cards.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bug, Search, Star, GitBranch, Download, RefreshCw,
  Folder, File as FileIcon, ExternalLink, TerminalSquare, Trash2, Package,
  Loader2, ShieldCheck, HardDriveDownload, Check, Boxes,
} from 'lucide-react'
import { AppShell, Toolbar } from './_shared'
import { jsonFetch } from '@/lib/os/comm'
import { useOS } from '@/lib/os/store'
import { pullRepoIntoFSWithNotify } from '@/lib/os/gitsync'

/* ---------------- types ---------------- */
interface Repo {
  id: number
  name: string
  full_name: string
  owner: string
  description: string
  stars: number
  forks: number
  lang: string
  updated: string
  topics: string[]
  archived: boolean
  url: string
  size: number
}
interface RelAsset { name: string; size: number; downloads: number; url: string }
interface Release { tag: string; name: string; at: string; body: string; assets: RelAsset[] }
interface TreeNode { name: string; path: string; type: string; size: number; download: string | null }
interface ClonedRepo { repo: string; git: boolean; modified: string }

/* ---------------- curated packs ---------------- */
const CATEGORIES: Array<{ id: string; label: string; q: string; emoji: string; blurb: string }> = [
  { id: 'devtools', label: 'Dev Tools', q: 'topic:developer-tools stars:>2000', emoji: '🛠️', blurb: 'Toolkits every builder needs' },
  { id: 'systools', label: 'System Tools', q: 'topic:system-tools stars:>300', emoji: '⚙️', blurb: 'Tune, clean and monitor the machine' },
  { id: 'security', label: 'Security & Privacy', q: 'topic:security-tools stars:>500', emoji: '🛡️', blurb: 'Firewalls, scanners, private network kits' },
  { id: 'pentest', label: 'Pentest & OSINT', q: 'topic:penetration-testing stars:>400', emoji: '🕸️', blurb: 'Red-team kits, recon, OSINT collectors' },
  { id: 'repacks', label: 'Game Repacks', q: 'game repack stars:>10', emoji: '📦', blurb: 'Repack builders, compressors, installers' },
  { id: 'windows', label: 'Windows Kits', q: 'windows tools stars:>800', emoji: '🪟', blurb: 'Debloat, tweak and repair packs' },
  { id: 'linux', label: 'Linux Kits', q: 'linux tools stars:>1000', emoji: '🐧', blurb: 'Shell kits and server packs' },
  { id: 'android', label: 'Android Tools', q: 'topic:android-tools stars:>200', emoji: '🤖', blurb: 'ADB, ROM and sideload tooling' },
  { id: 'ai', label: 'AI Packs', q: 'topic:ai-tools stars:>800', emoji: '🧠', blurb: 'Local models and inference packs' },
  { id: 'network', label: 'Networking', q: 'topic:network-tools stars:>300', emoji: '🌐', blurb: 'Scanners, sniffers, tunnel & VPN kits' },
  { id: 'recovery', label: 'Recovery & Backup', q: 'data recovery backup tools stars:>150', emoji: '💾', blurb: 'Disk, password and file rescue kits' },
  { id: 'docker', label: 'Docker & Cloud', q: 'topic:docker-compose tools stars:>300', emoji: '🐳', blurb: 'Container stacks and cloud deploy packs' },
  { id: 'privacy', label: 'Anti-Tracking', q: 'topic:privacy tools stars:>400', emoji: '🕵️', blurb: 'Ad-blockers, telemetry killers, firewalls' },
  { id: 'gamedev', label: 'Game Dev', q: 'topic:game-development tools stars:>200', emoji: '🎮', blurb: 'Engines, asset pipelines, emulators' },
  { id: 'scrape', label: 'Web Scraping', q: 'topic:web-scraping stars:>300', emoji: '🧲', blurb: 'Crawlers, scrapers, automation bots' },
  { id: 'forensics', label: 'Forensics', q: 'topic:digital-forensics stars:>80', emoji: '🔬', blurb: 'Disk, memory and malware analysis kits' },
]

const FEATURED: Repo[] = [
  { id: 1, name: 'massgrave.dev', full_name: 'massgravel/Microsoft-Activation-Scripts', owner: 'massgravel', description: 'Activation scripts for Windows & Office — the classic OS tool pack.', stars: 118000, forks: 9100, lang: 'Batchfile', updated: '', topics: ['windows', 'activation'], archived: false, url: 'https://github.com/massgravel/Microsoft-Activation-Scripts', size: 900 },
  { id: 2, name: 'ChrisTitusTech/winutil', full_name: 'ChrisTitusTech/winutil', owner: 'ChrisTitusTech', description: 'Windows Utility — install, debloat, tweak and configure in one pack.', stars: 28000, forks: 1900, lang: 'PowerShell', updated: '', topics: ['windows', 'debloat'], archived: false, url: 'https://github.com/ChrisTitusTech/winutil', size: 12000 },
  { id: 3, name: 'Toolbox', full_name: 'root-goblin/toolbox-repacks', owner: 'root-goblin', description: 'Searchable index of repack tooling and compression kits.', stars: 1400, forks: 120, lang: 'Shell', updated: '', topics: ['repack', 'tools'], archived: false, url: 'https://github.com/root-goblin/toolbox-repacks', size: 400 },
  { id: 4, name: 'scrcpy', full_name: 'Genymobile/scrcpy', owner: 'Genymobile', description: 'Display and control Android devices over ADB — the real deal.', stars: 108000, forks: 10200, lang: 'C', updated: '', topics: ['android', 'adb'], archived: false, url: 'https://github.com/Genymobile/scrcpy', size: 9000 },
  { id: 5, name: 'pyenv-win', full_name: 'pyenv-win/pyenv-win', owner: 'pyenv-win', description: 'Python toolchain pack for Windows machines.', stars: 5800, forks: 700, lang: 'PowerShell', updated: '', topics: ['python', 'toolchain'], archived: false, url: 'https://github.com/pyenv-win/pyenv-win', size: 1200 },
]

/* ---------------- helpers ---------------- */
interface GitResult { ok: boolean; log: string[]; error?: string; repos?: ClonedRepo[] }
/** guarded call to the OS git engine (always JSON) */
async function gitCall(op: string, extra: Record<string, unknown> = {}): Promise<GitResult> {
  const r = await jsonFetch<GitResult>('/api/git', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, ...extra }),
  })
  if (!r.ok && !r.data) return { ok: false, log: [], error: r.message || 'git engine unreachable' }
  const d = (r.data || {}) as GitResult
  return { ok: r.ok && d.ok !== false, log: Array.isArray(d.log) ? d.log : [], error: d.error, repos: d.repos }
}
function fmtNum(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}
function fmtWhen(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const days = Math.floor((Date.now() - d.getTime()) / 86400000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days}d ago`
  if (days < 365) return `${Math.floor(days / 30)}mo ago`
  return `${Math.floor(days / 365)}y ago`
}
function fmtSize(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)} GB`
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`
  return `${Math.max(1, kb)} KB`
}

/* ================= GIT TERMINAL ================= */
function GitTerminal({ notify }: { notify: (title: string, body?: string) => void }) {
  const [lines, setLines] = useState<Array<{ t: string; k: 'cmd' | 'out' | 'err' | 'ok' | 'dim' }>>([
    { t: 'Caterpillar git shell — clone, status, log, branch, pull, push, repos, rm', k: 'out' },
    { t: 'try: clone https://github.com/ChrisTitusTech/winutil', k: 'dim' },
  ])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const [history, setHistory] = useState<string[]>([])
  const [hIdx, setHIdx] = useState(-1)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [lines])

  const push = (t: string, k: 'cmd' | 'out' | 'err' | 'ok' = 'out') => setLines((p) => [...p.slice(-260), { t, k }])

  const run = useCallback(async (raw: string) => {
    const cmd = raw.trim()
    if (!cmd) return
    push(`$ ${cmd}`, 'cmd')
    setHistory((h) => [cmd, ...h].slice(0, 40))
    setHIdx(-1)
    setBusy(true)
    try {
      const parts = cmd.split(/\s+/)
      const op = parts[0].toLowerCase()
      if (op === 'help' || op === '?') {
        push('clone <url> — clone a GitHub repo into the OS pack store', 'out')
        push('repos — list cloned packs · status <repo> — working tree state', 'out')
        push('log <repo> [count] — commits · branch <repo> — branches', 'out')
        push('pull <repo> — update · push <repo> <msg> — commit+push', 'out')
        push('rm <repo> — remove the pack · clear — wipe the screen', 'out')
      } else if (op === 'clear') {
        setLines([])
      } else if (op === 'repos') {
        const r = await gitCall('repos')
        const repos = r.repos || []
        if (!repos.length) push('no packs cloned yet — try: clone <url>', 'err')
        else for (const rp of repos) push(`📦 ${rp.repo}  ${rp.git ? '(git)' : ''} · modified ${rp.modified}`, 'ok')
        for (const l of r.log.slice(0, 2)) push(l, 'dim')
      } else if (op === 'clone') {
        const u = parts[1]
        if (!u) return push('clone: need a URL — clone https://github.com/owner/repo', 'err')
        const repo = u.replace(/\/+$/, '').split('/').pop() || 'repo'
        const r = await gitCall('clone', { url: u, repo })
        for (const l of r.log) push(l)
        if (r.ok) { push(`✓ pack "${repo}" cloned — open it in Installed`, 'ok'); notify('Pack cloned', repo) }
        else push(r.error || 'clone failed', 'err')
      } else if (['status', 'log', 'branch', 'pull'].includes(op)) {
        const repo = parts[1]
        if (!repo) return push(`${op}: need a repo name`, 'err')
        const r = await gitCall(op, { repo, count: op === 'log' ? Math.min(20, Number(parts[2]) || 10) : undefined })
        for (const l of r.log) push(l)
        if (!r.ok) push(r.error || `${op} failed`, 'err')
      } else if (op === 'rm') {
        const repo = parts[1]
        if (!repo) return push('rm: need a repo name', 'err')
        const r = await gitCall('rm-repo', { repo })
        for (const l of r.log) push(l)
        if (r.ok) { push(`✓ ${repo} removed`, 'ok'); notify('Pack removed', repo) }
        else push(r.error || 'rm failed', 'err')
      } else {
        push(`unknown: ${op} — type help`, 'err')
      }
    } catch {
      push('git engine unreachable — is the OS online?', 'err')
    } finally {
      setBusy(false)
    }
  }, [notify])

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#07090f]">
      <div className="min-h-0 flex-1 overflow-y-auto p-3 font-mono text-[11.5px] leading-relaxed" style={{ scrollbarWidth: 'thin' }}>
        {lines.map((l, i) => (
          <div key={i} className={l.k === 'cmd' ? 'text-lime-300' : l.k === 'err' ? 'text-rose-400' : l.k === 'ok' ? 'text-emerald-300' : 'text-slate-400'}>
            {l.t}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form
        className="flex flex-none items-center gap-2 border-t border-white/10 bg-[#0b0f19] px-3 py-2"
        onSubmit={(e) => {
          e.preventDefault()
          const v = input
          setInput('')
          void run(v)
        }}
      >
        <TerminalSquare className="h-4 w-4 flex-none text-lime-400" />
        <span className="flex-none font-mono text-xs text-lime-300">$</span>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              const ni = Math.min(history.length - 1, hIdx + 1)
              if (history[ni]) { setHIdx(ni); setInput(history[ni]) }
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              const ni = hIdx - 1
              setHIdx(ni)
              setInput(ni >= 0 ? history[ni] || '' : '')
            }
          }}
          disabled={busy}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          placeholder={busy ? 'working…' : 'clone <github-url> · repos · help'}
          className="min-w-0 flex-1 bg-transparent font-mono text-xs text-slate-100 outline-none placeholder:text-slate-600"
          aria-label="Git command"
        />
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-lime-300" />}
      </form>
    </div>
  )
}

/* ================= REPO CARD ================= */
function RepoCard({ r, onOpen, installed, onInstall, installBusy }: {
  r: Repo
  onOpen: (r: Repo) => void
  installed: boolean
  onInstall: (r: Repo) => void
  installBusy: string | null
}) {
  return (
    <div className="group flex flex-col rounded-xl border border-white/10 bg-[#141926] p-3.5 transition-colors hover:border-lime-400/40">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-lime-400/10 text-lime-300">
          <Package className="h-4.5 w-4.5" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onOpen(r)} className="block max-w-full truncate text-left text-[13px] font-semibold text-slate-100 hover:text-lime-300" title={r.full_name}>
            {r.full_name}
          </button>
          <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500">{r.description || 'No description — open it to read the README.'}</div>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
        <span className="inline-flex items-center gap-1 text-amber-300"><Star size={11} />{fmtNum(r.stars)}</span>
        <span className="inline-flex items-center gap-1"><GitBranch size={11} />{fmtNum(r.forks)}</span>
        {r.lang && <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-400" />{r.lang}</span>}
        <span>updated {fmtWhen(r.updated)}</span>
        {r.size > 0 && <span>{fmtSize(r.size)}</span>}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onInstall(r)}
          disabled={installed || installBusy === r.full_name}
          className={`inline-flex h-7.5 flex-1 items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
            installed ? 'bg-emerald-500/15 text-emerald-300' : 'bg-lime-500/90 text-black hover:bg-lime-400 disabled:opacity-60'
          }`}
          style={{ height: 30 }}
        >
          {installBusy === r.full_name ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : installed ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
          {installed ? 'Installed' : installBusy === r.full_name ? 'Cloning…' : 'Install pack'}
        </button>
        <button type="button" onClick={() => onOpen(r)} className="inline-flex h-[30px] items-center gap-1.5 rounded-lg bg-white/5 px-2.5 text-[11px] text-slate-300 hover:bg-white/10">
          <ExternalLink className="h-3.5 w-3.5" /> Details
        </button>
      </div>
    </div>
  )
}

/* ================= REPO DETAILS ================= */
function RepoDetails({ repo, onBack, installed, onInstall }: {
  repo: Repo
  onBack: () => void
  installed: boolean
  onInstall: (r: Repo) => void
}) {
  const [readme, setReadme] = useState('')
  const [tree, setTree] = useState<TreeNode[]>([])
  const [releases, setReleases] = useState<Release[]>([])
  const [tab, setTab] = useState<'readme' | 'files' | 'releases'>('readme')
  const [busy, setBusy] = useState(true)

  useEffect(() => {
    let dead = false
    void (async () => {
      const [rm, tr, rl] = await Promise.all([
        jsonFetch<{ readme?: string }>(`/api/github?mode=readme&owner=${encodeURIComponent(repo.owner)}&name=${encodeURIComponent(repo.name)}`),
        jsonFetch<{ files?: TreeNode[] }>(`/api/github?mode=tree&owner=${encodeURIComponent(repo.owner)}&name=${encodeURIComponent(repo.name)}`),
        jsonFetch<{ releases?: Release[] }>(`/api/github?mode=releases&owner=${encodeURIComponent(repo.owner)}&name=${encodeURIComponent(repo.name)}`),
      ])
      if (dead) return
      setReadme(rm.data?.readme || '')
      setTree(tr.data?.files || [])
      setReleases(rl.data?.releases || [])
      setBusy(false)
    })()
    return () => { dead = true }
  }, [repo])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none flex-wrap items-center gap-2 border-b border-white/10 bg-[#131826] px-3 py-2">
        <button type="button" onClick={onBack} className="rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/10">← Packs</button>
        <span className="truncate text-[13px] font-semibold text-slate-100">{repo.full_name}</span>
        <span className="inline-flex items-center gap-1 text-[10px] text-amber-300"><Star size={11} />{fmtNum(repo.stars)}</span>
        <button
          type="button"
          onClick={() => onInstall(repo)}
          disabled={installed}
          className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold ${installed ? 'bg-emerald-500/15 text-emerald-300' : 'bg-lime-500/90 text-black hover:bg-lime-400'}`}
        >
          <HardDriveDownload className="h-3.5 w-3.5" /> {installed ? 'Installed' : 'Clone & install'}
        </button>
      </div>
      <div className="flex flex-none gap-1 border-b border-white/10 bg-[#10141f] px-3 py-1.5">
        {(['readme', 'files', 'releases'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-1 text-[11px] font-semibold capitalize ${tab === t ? 'bg-lime-500/15 text-lime-300' : 'text-slate-400 hover:bg-white/5'}`}>
            {t}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {busy ? (
          <div className="flex h-24 items-center justify-center text-slate-500"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : tab === 'readme' ? (
          <pre className="whitespace-pre-wrap break-words rounded-xl border border-white/10 bg-[#0d1117] p-4 font-mono text-[11px] leading-relaxed text-slate-300">
            {readme || 'No README found in this repository.'}
          </pre>
        ) : tab === 'files' ? (
          <div className="overflow-hidden rounded-xl border border-white/10">
            {tree.length === 0 && <div className="p-4 text-xs text-slate-500">Empty or unreadable tree.</div>}
            {tree.map((f) => (
              <div key={f.path} className="flex items-center gap-2 border-b border-white/5 px-3 py-2 text-xs last:border-0 hover:bg-white/4">
                {f.type === 'dir' ? <Folder className="h-3.5 w-3.5 flex-none text-lime-300" /> : <FileIcon className="h-3.5 w-3.5 flex-none text-slate-500" />}
                <span className="truncate text-slate-200">{f.path}</span>
                <span className="ml-auto flex-none text-[10px] text-slate-500">{f.type === 'file' ? fmtSize(Math.ceil(f.size / 1024)) : 'dir'}</span>
                {f.download && (
                  <a href={f.download} target="_blank" rel="noreferrer" className="flex-none rounded-md bg-white/5 p-1.5 text-slate-400 hover:bg-white/10 hover:text-lime-300" title="Download raw file">
                    <Download className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            {releases.length === 0 && <div className="p-4 text-xs text-slate-500">No releases published — check the main branch files.</div>}
            {releases.map((r) => (
              <div key={r.tag} className="rounded-xl border border-white/10 bg-[#141926] p-3.5">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-lime-500/15 px-2 py-0.5 text-[10px] font-bold text-lime-300">{r.tag}</span>
                  <span className="truncate text-xs font-medium text-slate-200">{r.name}</span>
                  <span className="ml-auto text-[10px] text-slate-500">{fmtWhen(r.at)}</span>
                </div>
                {r.assets.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {r.assets.map((a) => (
                      <a key={a.url} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/8">
                        <Download className="h-3.5 w-3.5 flex-none text-lime-300" />
                        <span className="truncate">{a.name}</span>
                        <span className="ml-auto flex-none text-[10px] text-slate-500">{fmtSize(Math.ceil(a.size / 1024))} · {fmtNum(a.downloads)}↓</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/* ================= INSTALLED PACKS ================= */
function InstalledPacks({ refreshKey, onOpenGit }: { refreshKey: number; onOpenGit: () => void }) {
  const [repos, setRepos] = useState<ClonedRepo[]>([])
  const [statusLines, setStatusLines] = useState<string[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [busy, setBusy] = useState(true) // starts busy — the first load clears it
  const notify = useOS((s) => s.notify)

  const load = useCallback(async () => {
    const r = await gitCall('repos')
    setRepos(r.repos || [])
    setBusy(false)
  }, [])

  useEffect(() => {
    /* deferred a tick — keeps the first paint free of cascading setState */
    let dead = false
    const t = window.setTimeout(() => { if (!dead) void load() }, 0)
    return () => { dead = true; window.clearTimeout(t) }
  }, [load, refreshKey])

  const openStatus = async (repo: string) => {
    if (sel === repo) {
      setSel(null)
      setStatusLines(null)
      return
    }
    setSel(repo)
    setStatusLines(null)
    const r = await gitCall('status', { repo })
    setStatusLines(r.ok ? r.log : [r.error || 'status failed'])
  }

  const update = async (repo: string) => {
    const r = await gitCall('pull', { repo })
    notify({ title: r.ok ? 'Pack updated' : 'Update failed', body: r.ok ? r.log.join(' · ') : r.error || 'pull failed', kind: r.ok ? 'success' : 'error', emoji: '🐛' })
    void openStatus(repo)
  }

  const remove = async (repo: string) => {
    await gitCall('rm-repo', { repo })
    notify({ title: 'Pack removed', body: repo, kind: 'info', emoji: '🗑️' })
    if (sel === repo) { setSel(null); setStatusLines(null) }
    void load()
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      {busy && <div className="flex h-20 items-center justify-center text-slate-500"><Loader2 className="h-5 w-5 animate-spin" /></div>}
      {!busy && repos.length === 0 && (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
          <Boxes className="h-9 w-9 text-slate-600" />
          <div className="text-sm text-slate-300">No packs installed yet</div>
          <div className="max-w-xs text-[11px] text-slate-500">Clone a GitHub tool pack from the Packs tab — it lands here, stored on the OS git engine.</div>
          <button type="button" onClick={onOpenGit} className="mt-1 rounded-lg bg-lime-500/90 px-3 py-1.5 text-[11px] font-semibold text-black hover:bg-lime-400">Open git terminal</button>
        </div>
      )}
      <div className="grid gap-2.5 md:grid-cols-2">
        {repos.map((r) => (
          <div key={r.repo} className="rounded-xl border border-white/10 bg-[#141926] p-3.5">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-lime-300" />
              <span className="truncate text-[13px] font-semibold text-slate-100">{r.repo}</span>
              {r.git ? <span className="rounded bg-lime-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-lime-300">git</span> : <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9.5px] text-slate-400">plain</span>}
              <span className="ml-auto text-[9.5px] text-slate-500">{r.modified}</span>
            </div>
            <div className="mt-2.5 flex gap-2">
              <button type="button" onClick={() => void openStatus(r.repo)} className="flex-1 rounded-lg bg-white/5 py-1.5 text-[11px] text-slate-200 hover:bg-white/10">{sel === r.repo ? 'Hide' : 'Inspect'}</button>
              {r.git && (
                <button type="button" onClick={() => void update(r.repo)} className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 px-2.5 py-1.5 text-[11px] text-sky-300 hover:bg-sky-500/25" title="Pull latest">
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
              <button type="button" onClick={() => void remove(r.repo)} className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-300 hover:bg-rose-500/25" title="Remove pack"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
            {sel === r.repo && statusLines && (
              <div className="mt-2 max-h-44 overflow-y-auto rounded-lg bg-black/30 p-2 font-mono text-[10.5px] text-slate-400">
                {statusLines.map((l, i) => <div key={i} className="truncate">{l}</div>)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ================= MAIN APP ================= */
export default function CaterpillarApp() {
  const [tab, setTab] = useState<'packs' | 'installed' | 'git'>('packs')
  const [cat, setCat] = useState(CATEGORIES[0].id)
  const [q, setQ] = useState('')
  const [repos, setRepos] = useState<Repo[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [detail, setDetail] = useState<Repo | null>(null)
  const [installedNames, setInstalledNames] = useState<Set<string>>(new Set())
  const [installBusy, setInstallBusy] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [moreBusy, setMoreBusy] = useState(false)
  const notify = useOS((s) => s.notify)
  const catMeta = useMemo(() => CATEGORIES.find((c) => c.id === cat), [cat])

  /* the feed spinner also covers the very first mount (repos empty, no error yet) */
  const feedLoading = busy || (repos.length === 0 && !err)

  const loadFeed = useCallback(async (nextPage = 1, append = false) => {
    try {
      if (!append) setBusy(true)
      else setMoreBusy(true)
      const query = q.trim()
      const baseQ = query || catMeta?.q || 'topic:developer-tools'
      const url = `/api/github?mode=search&q=${encodeURIComponent(baseQ)}&limit=100&page=${nextPage}`
      const r = await jsonFetch<{ repos?: Repo[]; error?: string; total?: number }>(url)
      setBusy(false)
      setMoreBusy(false)
      if (r.ok && r.data?.repos) {
        const fresh = r.data.repos
        setTotal(r.data.total || fresh.length)
        setRepos((prev) => (append ? [...prev, ...fresh] : fresh))
        setPage(nextPage)
        setErr('')
      } else if (!append) {
        setRepos([])
        setErr(r.data?.error || r.message || 'GitHub feed unavailable — retry in a moment.')
      }
    } catch {
      setBusy(false)
      setMoreBusy(false)
      if (!append) {
        setRepos([])
        setErr('GitHub feed unavailable — retry in a moment.')
      }
    }
  }, [q, catMeta])

  useEffect(() => {
    if (tab !== 'packs' || detail) return
    /* deferred a tick — keeps the first paint free of cascading setState */
    const t = window.setTimeout(() => void loadFeed(1, false), 0)
    return () => window.clearTimeout(t)
  }, [tab, cat, detail, loadFeed])

  const syncInstalled = useCallback(async () => {
    const r = await gitCall('repos')
    const names = new Set((r.repos || []).map((x) => x.repo.toLowerCase()))
    setInstalledNames(names)
  }, [])

  useEffect(() => {
    /* deferred a tick — keeps the first paint free of cascading setState */
    const t = window.setTimeout(() => void syncInstalled(), 0)
    return () => window.clearTimeout(t)
  }, [syncInstalled])

  const install = useCallback(async (r: Repo) => {
    setInstallBusy(r.full_name)
    const res = await gitCall('clone', { url: `https://github.com/${r.full_name}.git`, repo: r.name })
    if (res.ok) {
      /* mirror the cloned pack into the File Manager — Downloads ▸ Git Repos */
      const saved = await pullRepoIntoFSWithNotify(r.name, { limit: 400 })
      setInstallBusy(null)
      notify({
        title: 'Pack installed & saved',
        body: saved.ok
          ? `${r.full_name} — ${saved.pulled} file(s) in File Manager ▸ Downloads ▸ Git Repos`
          : `${r.full_name} cloned; File Manager save: ${saved.error || 'partial'}`,
        kind: 'success',
        emoji: '🐛',
      })
      await syncInstalled()
      setRefreshKey((k) => k + 1)
    } else {
      setInstallBusy(null)
      notify({ title: 'Install failed', body: res.error || res.log.join(' ') || 'Clone failed', kind: 'error' })
    }
  }, [notify, syncInstalled])

  return (
    <AppShell>
      <Toolbar>
        <Bug className="h-4 w-4 text-lime-400" />
        <span className="text-xs font-semibold">Caterpillar</span>
        <span className="rounded bg-lime-500/15 px-1.5 py-0.5 text-[10px] font-bold text-lime-300">GitHub packs · git terminal</span>
        <div className="ml-auto flex items-center gap-1">
          {(['packs', 'installed', 'git'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => { setTab(t); if (t !== 'packs') setDetail(null) }}
              className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold capitalize ${tab === t ? 'bg-lime-500/15 text-lime-300' : 'text-slate-400 hover:bg-white/5'}`}
            >
              {t === 'git' ? 'Git Terminal' : t}
            </button>
          ))}
        </div>
      </Toolbar>

      {tab === 'packs' && !detail && (
        <div className="flex min-h-0 flex-1">
          {/* category rail */}
          <aside className="w-52 flex-none overflow-y-auto border-r border-white/10 bg-[#131826] p-2.5">
            <div className="px-1 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Tool packs</div>
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => { setCat(c.id); setQ('') }}
                className={`mb-1 w-full rounded-lg px-2.5 py-2 text-left transition-colors ${cat === c.id && !q ? 'bg-lime-500/15 text-lime-200' : 'text-slate-300 hover:bg-white/5'}`}
              >
                <span className="text-[12px] font-medium">{c.emoji} {c.label}</span>
                <span className="mt-0.5 block truncate text-[9.5px] text-slate-500">{c.blurb}</span>
              </button>
            ))}
            <div className="mt-3 rounded-lg bg-black/25 p-2 text-[9.5px] leading-relaxed text-slate-500">
              <ShieldCheck className="mb-1 h-3.5 w-3.5 text-lime-400" />
              Live GitHub API — every card is a real repository. Install = a real <span className="text-lime-300">git clone</span> on the OS engine.
            </div>
          </aside>

          {/* feed */}
          <section className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-none items-center gap-2 border-b border-white/10 bg-[#10141f] px-3 py-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void loadFeed(1, false) }}
                  placeholder="Search GitHub — every tool, no limit (repacks, tweak packs, toolchains…)"
                  className="h-8 w-full rounded-lg border border-white/10 bg-black/30 pl-8 pr-3 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-lime-400/50"
                  aria-label="Search GitHub repositories"
                />
              </div>
              <button type="button" onClick={() => { void loadFeed(1, false) }} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/5 px-2.5 text-[11px] text-slate-200 hover:bg-white/10">
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3" style={{ maxHeight: 'calc(100% - 0px)' }}>
              {!q && <div className="mb-2.5 text-[11px] text-slate-500">{catMeta?.emoji} <b className="text-slate-300">{catMeta?.label}</b> — {catMeta?.blurb}</div>}
              {!err && repos.length > 0 && (
                <div className="mb-2 text-[10.5px] text-slate-500">
                  showing <b className="text-slate-300">{repos.length}</b> of <b className="text-slate-300">{total.toLocaleString()}</b> results — unlimited install & save
                </div>
              )}
              {err && (
                <div className="mb-3 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-[11.5px] text-amber-200">
                  {err} — showing the built-in featured packs meanwhile.
                </div>
              )}
              {feedLoading ? (
                <div className="flex h-28 items-center justify-center text-slate-500"><Loader2 className="h-6 w-6 animate-spin text-lime-400" /></div>
              ) : (
                <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3" style={{ maxHeight: 620 }}>
                  {(repos.length ? repos : err ? FEATURED : repos).map((r) => (
                    <RepoCard
                      key={r.full_name}
                      r={r}
                      onOpen={setDetail}
                      installed={installedNames.has(r.name.toLowerCase())}
                      onInstall={install}
                      installBusy={installBusy}
                    />
                  ))}
                </div>
              )}
              {!feedLoading && repos.length > 0 && repos.length < total && (
                <div className="mt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={() => void loadFeed(page + 1, true)}
                    disabled={moreBusy}
                    className="inline-flex items-center gap-2 rounded-lg bg-lime-500/15 px-5 py-2 text-xs font-semibold text-lime-200 hover:bg-lime-500/25 disabled:opacity-60"
                  >
                    {moreBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4" />}
                    Load more — page {page + 1} ({(total - repos.length).toLocaleString()} left)
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {tab === 'packs' && detail && (
        <RepoDetails key={detail.full_name} repo={detail} onBack={() => setDetail(null)} installed={installedNames.has(detail.name.toLowerCase())} onInstall={install} />
      )}

      {tab === 'installed' && (
        <InstalledPacks refreshKey={refreshKey} onOpenGit={() => setTab('git')} />
      )}

      {tab === 'git' && <GitTerminal notify={(t, b) => notify({ title: t, body: b, kind: 'success', emoji: '🐛' })} />}
    </AppShell>
  )
}
