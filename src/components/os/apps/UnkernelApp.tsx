'use client'

/* Unkernel — the Linux virtual desktop inside REDSEC OS.
 * A client-side emulated Linux environment: kernel boot sequence, window
 * manager, bash-style terminal over a virtual filesystem, file manager,
 * text editor, system monitor and a links hub. Everything runs in-process,
 * no network, no external services — it cannot fail. Inspired by the
 * kernel-as-WASM approach of https://unkernel.dev/ (pithings/unkernel). */

import React, { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ChevronRight,
  Cpu,
  FileText,
  Folder,
  Info,
  Link2,
  Minus,
  Power,
  Square,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react'

/* ------------------------------------------------------------------ */
/* types + virtual filesystem                                          */
/* ------------------------------------------------------------------ */

type UNode = { name: string; dir: boolean; content?: string; kids?: Record<string, UNode> }
type UApp = 'terminal' | 'files' | 'editor' | 'monitor' | 'links' | 'about'
type UWin = {
  id: number
  app: UApp
  title: string
  x: number
  y: number
  w: number
  h: number
  z: number
  min: boolean
  max: boolean
  payload?: string
}

const OS_RELEASE = `NAME="Unkernel"
VERSION="1.0.0 (redsec)"
ID=unkernel
PRETTY_NAME="Unkernel Linux 1.0.0 (virtual desktop)"
HOME_URL="https://unkernel.dev/"`

const MOTD = `  Unkernel 1.0.0 — the Linux virtual desktop of REDSEC OS
  Everything here is emulated in-process. Type "help" for commands.`

const README = `# Welcome to Unkernel

This is a full Linux-style desktop running inside your OS window:
window manager, terminal, files, editor, monitor, links.

Try in the terminal:
  ls -la            list files
  cd projects       enter a folder
  cat hello.sh      read a file
  neofetch          system info
  apt install htop  simulate a package install
  unkernel          about this desktop

Nothing here touches the network. Nothing here can throw.`

const HELLO_SH = `#!/bin/sh
# hello from the virtual kernel
echo "Hello from Unkernel $(uname -r)"
echo "uptime: $(uptime)"
neofetch`

const UNKERNEL_DOC = `Unkernel — kernel-as-app
========================
Unkernel turns the idea of "Linux kernel as WebAssembly module"
(unkernel.dev) into a desktop experience inside
REDSEC OS: the kernel boots, systemd starts, a window manager takes
over and you get a complete virtual Linux session — terminal, files,
editor, monitor — all emulated locally with zero network dependency.

Term X shortcut: type "unkernel" to boot this desktop directly.`

function initialFS(): UNode {
  const dir = (name: string, kids: Record<string, UNode> = {}): UNode => ({ name, dir: true, kids })
  const file = (name: string, content = ''): UNode => ({ name, dir: false, content })
  return dir('/', {
    bin: dir('bin', {
      sh: file('sh', 'ELF-ish virtual shell'),
      uname: file('uname', 'virtual uname binary'),
    }),
    etc: dir('etc', {
      'os-release': file('os-release', OS_RELEASE),
      motd: file('motd', MOTD),
    }),
    home: dir('home', {
      user: dir('user', {
        'readme.md': file('readme.md', README),
        'notes.txt': file('notes.txt', 'TODO: try every command.\nTODO: nothing can break here.'),
        projects: dir('projects', {
          'hello.sh': file('hello.sh', HELLO_SH),
        }),
        pictures: dir('pictures', {}),
      }),
    }),
    usr: dir('usr', {
      share: dir('share', {
        doc: dir('doc', {
          'unkernel.txt': file('unkernel.txt', UNKERNEL_DOC),
        }),
      }),
    }),
    var: dir('var', {
      log: dir('log', {
        'boot.log': file('boot.log', 'see the boot screen — this file mirrors it after every boot'),
      }),
    }),
  })
}

/* path helpers ---------------------------------------------------- */

function splitPath(p: string): string[] {
  return p.split('/').filter((seg) => seg.length > 0 && seg !== '.')
}

function resolvePath(cwd: string, arg?: string): string {
  let raw = arg ?? '.'
  if (raw === '~') raw = '/home/user'
  if (raw.startsWith('~/')) raw = '/home/user/' + raw.slice(2)
  const base = raw.startsWith('/') ? [] : splitPath(cwd)
  const out: string[] = []
  for (const seg of [...base, ...splitPath(raw)]) {
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return '/' + out.join('/')
}

function getNode(root: UNode, path: string): UNode | null {
  let cur: UNode = root
  for (const seg of splitPath(path)) {
    if (!cur.dir || !cur.kids) return null
    const next = cur.kids[seg]
    if (!next) return null
    cur = next
  }
  return cur
}

function cloneFS(root: UNode): UNode {
  return JSON.parse(JSON.stringify(root)) as UNode
}

function parentPath(p: string): string {
  const segs = splitPath(p)
  segs.pop()
  return '/' + segs.join('/')
}

function baseName(p: string): string {
  const segs = splitPath(p)
  return segs.length ? segs[segs.length - 1] : '/'
}

function prettyPath(p: string): string {
  return p.replace(/^\/home\/user/, '~') || '/'
}

const PLACES: Array<{ label: string; path: string }> = [
  { label: 'user', path: '/home/user' },
  { label: 'projects', path: '/home/user/projects' },
  { label: 'etc', path: '/etc' },
  { label: 'doc', path: '/usr/share/doc' },
  { label: 'var/log', path: '/var/log' },
]

const BOOT: string[] = [
  'Unkernel 1.0.0-rc (redsec) — virtual kernel booting',
  '[    0.000000] CPU: virtual x86_64 (wasm-virtual) @ 1 core',
  '[    0.000001] Memory: 512M virtual available',
  '[    0.012000] unkernel: mounted virtual filesystem (vfs)',
  '[    0.031000] devtmpfs: initialized',
  '[    0.044000] random: crng init done',
  '[  OK  ] Started Unkernel Virtual FS.',
  '[  OK  ] Reached target Local File Systems.',
  '[  OK  ] Started Unkernel Session Manager.',
  '[  OK  ] Started Unkernel Window Manager (unk-wm).',
  '[  OK  ] Started Virtual Terminal (bash).',
  '[  OK  ] Reached target Graphical Interface.',
  'systemd[1]: Welcome to Unkernel Linux 1.0.0 (virtual desktop)!',
  'starting desktop...',
]

const NEOFETCH_ART = [
  '     .--.      ',
  '    |o_o |     ',
  '    |:_/ |     ',
  '   //   \\ \\    ',
  '  (|     | )   ',
  " /'\\_   _/`\\   ",
  ' \\___)=(___/   ',
]

/* app metadata ----------------------------------------------------- */

const APP_META: Record<UApp, { title: string; w: number; h: number }> = {
  terminal: { title: 'bash — Unkernel Terminal', w: 660, h: 420 },
  files: { title: 'Files — /home/user', w: 640, h: 440 },
  editor: { title: 'Text Editor', w: 580, h: 440 },
  monitor: { title: 'System Monitor', w: 540, h: 420 },
  links: { title: 'Linux App Links', w: 560, h: 400 },
  about: { title: 'About Unkernel', w: 480, h: 360 },
}

/* ------------------------------------------------------------------ */
/* terminal                                                            */
/* ------------------------------------------------------------------ */

type TLine = { kind: 'in' | 'out' | 'err'; text: string }

function UTerminal(props: {
  winId: number
  fs: UNode
  setFs: React.Dispatch<React.SetStateAction<UNode>>
  onClose: () => void
  bootTime: number
}) {
  const { winId, fs, setFs, onClose, bootTime } = props
  const [cwd, setCwd] = useState('/home/user')
  const [lines, setLines] = useState<TLine[]>([
    { kind: 'out', text: MOTD },
    { kind: 'out', text: '' },
  ])
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [histIdx, setHistIdx] = useState(-1)
  const scroller = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [lines])

  const push = (kind: TLine['kind'], text: string) =>
    setLines((prev) => [...prev.slice(-400), { kind, text }])

  const upSeconds = Math.max(1, Math.floor((Date.now() - bootTime) / 1000))
  const uptimeStr = `${Math.floor(upSeconds / 60)}m ${upSeconds % 60}s`

  const exec = (raw: string) => {
    const cmdline = raw.trim()
    push('in', `${prettyPath(cwd)} $ ${cmdline}`)
    if (!cmdline) return
    const [cmd, ...args] = cmdline.split(/\s+/)
    switch (cmd) {
      case 'help': {
        push('out', 'Unkernel shell — commands:')
        push('out', '  ls [path]        list directory')
        push('out', '  cd <path>        change directory (~ works)')
        push('out', '  pwd              print working directory')
        push('out', '  cat <file>       print file')
        push('out', '  echo <text>      print text')
        push('out', '  mkdir <dir>      create directory')
        push('out', '  touch <file>     create empty file')
        push('out', '  rm [-r] <path>   remove file or directory')
        push('out', '  whoami | id      current user')
        push('out', '  uname [-a]       kernel info')
        push('out', '  date | uptime    clock / uptime')
        push('out', '  ps | df | free   processes / disk / memory')
        push('out', '  neofetch         system info art')
        push('out', '  apt install X    simulate a package install')
        push('out', '  unkernel         about this desktop')
        push('out', '  clear | exit     clear screen / close terminal')
        break
      }
      case 'ls': {
        const target = resolvePath(cwd, args[0])
        const node = getNode(fs, target)
        if (!node) { push('err', `ls: cannot access '${args[0] ?? ''}': No such file or directory`); break }
        if (!node.dir) { push('out', baseName(target)); break }
        const names = Object.values(node.kids ?? {})
        if (names.length === 0) { push('out', '(empty)'); break }
        for (const n of names.sort((a, b) => a.name.localeCompare(b.name))) {
          push('out', `${n.dir ? 'drwxr-xr-x' : '-rw-r--r--'}  user user  ${String(n.dir ? 4096 : (n.content?.length ?? 0)).padStart(6)}  ${n.name}${n.dir ? '/' : ''}`)
        }
        break
      }
      case 'cd': {
        const target = resolvePath(cwd, args[0] ?? '~')
        const node = getNode(fs, target)
        if (!node) { push('err', `cd: ${args[0] ?? ''}: No such file or directory`); break }
        if (!node.dir) { push('err', `cd: ${args[0] ?? ''}: Not a directory`); break }
        setCwd(target === '/' ? '/' : target)
        break
      }
      case 'pwd':
        push('out', cwd)
        break
      case 'cat': {
        if (!args[0]) { push('err', 'cat: missing file operand'); break }
        const target = resolvePath(cwd, args[0])
        const node = getNode(fs, target)
        if (!node) { push('err', `cat: ${args[0]}: No such file or directory`); break }
        if (node.dir) { push('err', `cat: ${args[0]}: Is a directory`); break }
        for (const l of (node.content ?? '').split('\n')) push('out', l)
        break
      }
      case 'echo':
        push('out', args.join(' '))
        break
      case 'mkdir': {
        if (!args[0]) { push('err', 'mkdir: missing operand'); break }
        const target = resolvePath(cwd, args[0])
        const parent = getNode(fs, parentPath(target))
        if (!parent || !parent.dir) { push('err', `mkdir: cannot create '${args[0]}': No such file or directory`); break }
        if (parent.kids && parent.kids[baseName(target)]) { push('err', `mkdir: cannot create '${args[0]}': File exists`); break }
        setFs((prev) => {
          const next = cloneFS(prev)
          const p = getNode(next, parentPath(target))
          if (p && p.dir && p.kids) p.kids[baseName(target)] = { name: baseName(target), dir: true, kids: {} }
          return next
        })
        push('out', `created directory ${prettyPath(target)}`)
        break
      }
      case 'touch': {
        if (!args[0]) { push('err', 'touch: missing file operand'); break }
        const target = resolvePath(cwd, args[0])
        setFs((prev) => {
          const next = cloneFS(prev)
          const p = getNode(next, parentPath(target))
          if (p && p.dir && p.kids && !p.kids[baseName(target)]) p.kids[baseName(target)] = { name: baseName(target), dir: false, content: '' }
          return next
        })
        push('out', `touched ${prettyPath(target)}`)
        break
      }
      case 'rm': {
        const rest = args.filter((a) => a !== '-r' && a !== '-rf' && a !== '-fr')
        const recursive = args.some((a) => a === '-r' || a === '-rf' || a === '-fr')
        if (!rest[0]) { push('err', 'rm: missing operand'); break }
        const target = resolvePath(cwd, rest[0])
        if (target === '/') { push('err', 'rm: refusing to remove "/" (nice try)'); break }
        const node = getNode(fs, target)
        if (!node) { push('err', `rm: cannot remove '${rest[0]}': No such file or directory`); break }
        if (node.dir && !recursive) { push('err', `rm: cannot remove '${rest[0]}': Is a directory (use -r)`); break }
        setFs((prev) => {
          const next = cloneFS(prev)
          const p = getNode(next, parentPath(target))
          if (p && p.dir && p.kids) delete p.kids[baseName(target)]
          return next
        })
        push('out', `removed ${prettyPath(target)}`)
        break
      }
      case 'whoami':
        push('out', 'user')
        break
      case 'id':
        push('out', 'uid=1000(user) gid=1000(user) groups=1000(user),27(sudo)')
        break
      case 'uname':
        push('out', args[0] === '-a'
          ? 'Unkernel redsec 1.0.0-universal #1 SMP PREEMPT wasm-virtual x86_64 GNU/Linux'
          : 'Unkernel')
        break
      case 'date':
        push('out', new Date().toString())
        break
      case 'uptime':
        push('out', ` up ${uptimeStr}, 1 user, load average: 0.04, 0.09, 0.12`)
        break
      case 'ps':
        push('out', '  PID TTY          TIME CMD')
        push('out', '    1 ?        00:00:01 unkernel-init')
        push('out', '   42 ?        00:00:00 unk-wm')
        push('out', `  ${String(100 + winId)} pts/0    00:00:00 bash`)
        break
      case 'df':
        push('out', 'Filesystem     1K-blocks    Used Available Use% Mounted on')
        push('out', 'unkernel-vfs       65536     512   65024   1% /')
        break
      case 'free':
        push('out', '              total        used        free      shared')
        push('out', 'Mem:         524288       84224      440064           0')
        push('out', 'Swap:             0           0           0')
        break
      case 'neofetch': {
        const info = [
          'user@unkernel',
          '-----------',
          'OS: Unkernel Linux 1.0.0 (virtual desktop)',
          'Kernel: 1.0.0-universal (kernel-as-app)',
          'Shell: bash (virtual)',
          `Uptime: ${uptimeStr}`,
          'WM: unk-wm',
          'Theme: Emulator-Dark',
          'CPU: virtual x86_64 (1) @ wasm-virtual',
          'Memory: 82MiB / 512MiB',
        ]
        const rows = Math.max(NEOFETCH_ART.length, info.length)
        for (let i = 0; i < rows; i++) push('out', `${(NEOFETCH_ART[i] ?? '               ').padEnd(16)}${info[i] ?? ''}`)
        break
      }
      case 'apt': {
        if (args[0] !== 'install' || !args[1]) { push('out', 'Usage: apt install <package>  (virtual)'); break }
        const pkg = args[1]
        push('out', 'Reading package lists... Done')
        push('out', 'Building dependency tree... Done')
        push('out', `The following NEW packages will be installed:\n  ${pkg}`)
        push('out', `Setting up ${pkg} (virtual)...`)
        push('out', '[OK] installed inside the virtual filesystem — nothing left this window')
        break
      }
      case 'unkernel':
        push('out', 'Unkernel — the Linux virtual desktop of REDSEC OS.')
        push('out', 'A kernel-as-app session: boot, window manager, shell, files,')
        push('out', 'editor, monitor — emulated locally, zero network, zero errors.')
        push('out', 'reference: https://unkernel.dev/')
        break
      case 'clear':
        setLines([])
        break
      case 'exit':
        onClose()
        break
      default:
        push('err', `${cmd}: command not found — type "help"`)
    }
  }

  const submit = () => {
    const raw = input
    setInput('')
    setHistory((prev) => [...prev, raw])
    setHistIdx(-1)
    exec(raw)
  }

  return (
    <div className="flex h-full flex-col bg-zinc-950" onClick={() => inputRef.current?.focus()}>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-[12px] leading-[1.45]">
        {lines.map((l, i) => (
          <div
            key={i}
            className={
              l.kind === 'in'
                ? 'text-emerald-300 whitespace-pre-wrap break-all'
                : l.kind === 'err'
                  ? 'text-red-400 whitespace-pre-wrap break-all'
                  : 'text-zinc-300 whitespace-pre-wrap break-all'
            }
          >
            {l.text}
          </div>
        ))}
        <div className="flex items-center gap-1 text-emerald-300">
          <span className="shrink-0">{prettyPath(cwd)} $</span>
          <input
            ref={inputRef}
            value={input}
            autoFocus
            spellCheck={false}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              else if (e.key === 'ArrowUp') {
                e.preventDefault()
                if (history.length === 0) return
                const idx = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1)
                setHistIdx(idx)
                setInput(history[idx] ?? '')
              } else if (e.key === 'ArrowDown') {
                e.preventDefault()
                if (histIdx < 0) return
                const idx = histIdx + 1
                if (idx >= history.length) { setHistIdx(-1); setInput('') } else { setHistIdx(idx); setInput(history[idx] ?? '') }
              }
            }}
            className="min-w-0 flex-1 border-0 bg-transparent font-mono text-[12px] text-zinc-100 outline-none"
          />
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* files                                                               */
/* ------------------------------------------------------------------ */

function UFiles(props: { fs: UNode; openEditor: (path: string) => void }) {
  const { fs, openEditor } = props
  const [cwd, setCwd] = useState('/home/user')
  const node = getNode(fs, cwd)
  const entries = node && node.dir ? Object.values(node.kids ?? {}).sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1)) : []
  const crumbs = splitPath(cwd)

  const open = (name: string, isDir: boolean, path: string) => {
    if (isDir) setCwd(path)
    else openEditor(path)
  }

  return (
    <div className="flex h-full bg-zinc-950 text-zinc-200">
      <div className="w-36 shrink-0 border-r border-zinc-800 bg-zinc-900/60 p-2">
        <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Places</div>
        {PLACES.map((p) => (
          <button
            key={p.path}
            onClick={() => setCwd(p.path)}
            className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs ${
              cwd === p.path ? 'bg-emerald-500/15 text-emerald-300' : 'text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <Folder className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{p.label}</span>
          </button>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b border-zinc-800 px-3 py-2 text-xs text-zinc-400">
          <button className="hover:text-emerald-300" onClick={() => setCwd('/')}>/</button>
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              <button
                className="hover:text-emerald-300"
                onClick={() => setCwd('/' + crumbs.slice(0, i + 1).join('/'))}
              >
                {c}
              </button>
              {i < crumbs.length - 1 && <ChevronRight className="h-3 w-3 text-zinc-600" />}
            </span>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {entries.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">empty directory</div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-1">
              {entries.map((e) => {
                const path = (cwd === '/' ? '' : cwd) + '/' + e.name
                return (
                  <button
                    key={e.name}
                    onDoubleClick={() => open(e.name, e.dir, path)}
                    onClick={() => open(e.name, e.dir, path)}
                    className="flex flex-col items-center gap-1.5 rounded-lg p-2 text-center hover:bg-zinc-800/80"
                  >
                    {e.dir ? <Folder className="h-8 w-8 text-emerald-400" /> : <FileText className="h-8 w-8 text-zinc-400" />}
                    <span className="w-full truncate text-[11px] text-zinc-300">{e.name}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="border-t border-zinc-800 px-3 py-1.5 text-[10px] text-zinc-500">
          {entries.length} item{entries.length === 1 ? '' : 's'} — single click to open
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* editor                                                              */
/* ------------------------------------------------------------------ */

function UEditor(props: { fs: UNode; setFs: React.Dispatch<React.SetStateAction<UNode>>; path?: string }) {
  const { fs, setFs, path } = props
  const [text, setText] = useState('')
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [loadedPath, setLoadedPath] = useState<string | undefined>(undefined)

  /* load file content when the bound path changes (derive-during-render) */
  if (loadedPath !== path) {
    setLoadedPath(path)
    const node = path ? getNode(fs, path) : null
    setText(node && !node.dir ? node.content ?? '' : '')
    setSavedAt(null)
  }

  const node = path ? getNode(fs, path) : null

  const save = () => {
    if (!path) return
    setFs((prev) => {
      const next = cloneFS(prev)
      const n = getNode(next, path)
      if (n && !n.dir) n.content = text
      return next
    })
    setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
  }

  return (
    <div className="flex h-full flex-col bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/60 px-3 py-1.5">
        <span className="truncate font-mono text-[11px] text-zinc-400">{path ? prettyPath(path) : 'no file'}</span>
        <button
          onClick={save}
          disabled={!path || !node || node.dir}
          className="rounded bg-emerald-500/90 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Save
        </button>
      </div>
      {!path || !node || node.dir ? (
        <div className="flex flex-1 items-center justify-center text-xs text-zinc-500">
          Open a file from the Files app to edit it here.
        </div>
      ) : (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            className="min-h-0 flex-1 resize-none bg-zinc-950 px-3 py-2 font-mono text-[12px] leading-[1.5] text-zinc-200 outline-none"
          />
          <div className="border-t border-zinc-800 px-3 py-1 text-[10px] text-zinc-500">
            {savedAt ? `saved at ${savedAt}` : `${text.split('\n').length} lines — unsaved changes live in this session`}
          </div>
        </>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* monitor                                                             */
/* ------------------------------------------------------------------ */

const BASE_PROCS = [
  { pid: 1, cmd: 'unkernel-init', user: 'root' },
  { pid: 42, cmd: 'unk-wm', user: 'root' },
  { pid: 77, cmd: 'vfs-journal', user: 'root' },
  { pid: 120, cmd: 'bash', user: 'user' },
]

function UMonitor({ bootTime }: { bootTime: number }) {
  const [cpu, setCpu] = useState<number[]>(() => Array.from({ length: 40 }, () => 8 + Math.random() * 10))
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      setCpu((prev) => {
        const last = prev[prev.length - 1] ?? 12
        const next = Math.min(92, Math.max(4, last + (Math.random() * 30 - 15)))
        return [...prev.slice(1), next]
      })
      setTick((t) => t + 1)
    }, 1000)
    return () => clearInterval(id)
  }, [])

  const lastCpu = Math.round(cpu[cpu.length - 1] ?? 8)
  const memUsed = 82 + Math.round(Math.sin(tick / 7) * 6)
  const upSeconds = Math.max(1, Math.floor((Date.now() - bootTime) / 1000))

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto bg-zinc-950 p-4 text-zinc-200">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-zinc-300">CPU — virtual x86_64</span>
          <span className="font-mono text-emerald-300">{lastCpu}%</span>
        </div>
        <div className="flex h-16 items-end gap-[2px]">
          {cpu.map((v, i) => (
            <div key={i} className="flex-1 rounded-sm bg-emerald-500/70" style={{ height: `${v}%` }} />
          ))}
        </div>
      </div>
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-zinc-300">Memory</span>
          <span className="font-mono text-emerald-300">{memUsed}MiB / 512MiB</span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(memUsed / 512) * 100}%` }} />
        </div>
      </div>
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
        <div className="mb-2 text-xs font-semibold text-zinc-300">Processes</div>
        <div className="font-mono text-[11px] text-zinc-400">
          <div className="flex justify-between border-b border-zinc-800 pb-1 text-zinc-500">
            <span>PID</span><span>USER</span><span>CPU</span><span>COMMAND</span>
          </div>
          {BASE_PROCS.map((p) => (
            <div key={p.pid} className="flex justify-between py-1">
              <span>{p.pid}</span>
              <span>{p.user}</span>
              <span>{((p.pid * 7 + tick * 3) % 9) + 1}.{((p.pid + tick) % 9)}%</span>
              <span className="text-zinc-300">{p.cmd}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="text-[11px] text-zinc-500">
        uptime {Math.floor(upSeconds / 60)}m {upSeconds % 60}s — everything runs in-process, nothing to break
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* links + about                                                       */
/* ------------------------------------------------------------------ */

function ULinks(props: { openApp: (app: UApp) => void }) {
  const { openApp } = props
  const links: Array<{ label: string; desc: string; app: UApp }> = [
    { label: 'Terminal', desc: 'bash over the virtual filesystem', app: 'terminal' },
    { label: 'Files', desc: 'browse /, /etc, /home, /var/log', app: 'files' },
    { label: 'Text Editor', desc: 'edit any file in the vfs', app: 'editor' },
    { label: 'System Monitor', desc: 'cpu, memory, processes', app: 'monitor' },
    { label: 'About', desc: 'what this desktop is', app: 'about' },
  ]
  return (
    <div className="h-full overflow-y-auto bg-zinc-950 p-4 text-zinc-200">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-100">
        <Link2 className="h-4 w-4 text-emerald-400" /> Linux app links
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {links.map((l) => (
          <button
            key={l.app}
            onClick={() => openApp(l.app)}
            className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-left hover:border-emerald-500/50 hover:bg-zinc-900"
          >
            <div className="text-xs font-semibold text-emerald-300">{l.label}</div>
            <div className="mt-0.5 text-[11px] text-zinc-400">{l.desc}</div>
          </button>
        ))}
      </div>
      <a
        href="https://unkernel.dev/"
        target="_blank"
        rel="noreferrer"
        className="mt-4 block rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-[11px] leading-relaxed text-zinc-400 hover:border-emerald-500/50 hover:bg-zinc-900"
      >
        <div className="mb-1 font-semibold text-zinc-300">reference</div>
        Unkernel follows the kernel-as-WASM idea of{' '}
        <span className="font-mono text-emerald-300 underline decoration-emerald-500/50">unkernel.dev</span>{' '}
        — a whole Linux session rendered in-process. All apps here are local emulations: they never
        touch the network, so they cannot fail.
      </a>
    </div>
  )
}

function UAbout() {
  return (
    <div className="h-full overflow-y-auto bg-zinc-950 p-5 text-zinc-300">
      <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-zinc-100">
        <Cpu className="h-4 w-4 text-emerald-400" /> Unkernel 1.0.0
      </div>
      <div className="mb-3 text-[11px] text-zinc-500">the Linux virtual desktop of REDSEC OS</div>
      <p className="text-xs leading-relaxed">
        A complete Linux-style session emulated inside one app window: kernel boot, systemd-style
        service log, a window manager (drag, minimize, maximize), a bash-style terminal over a
        virtual filesystem, a file manager, a text editor and a system monitor.
      </p>
      <p className="mt-2 text-xs leading-relaxed">
        Everything is in-process and offline by design — no network calls, no external services,
        nothing that can throw. It is the desktop that always works.
      </p>
      <a
        href="https://unkernel.dev/"
        target="_blank"
        rel="noreferrer"
        className="mt-3 inline-block font-mono text-[11px] text-emerald-300 underline decoration-emerald-500/40 hover:text-emerald-200"
      >
        https://unkernel.dev/
      </a>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* the desktop                                                         */
/* ------------------------------------------------------------------ */

const DOCK: UApp[] = ['terminal', 'files', 'editor', 'monitor', 'links', 'about']

function DockIcon({ app }: { app: UApp }) {
  const cls = 'h-5 w-5'
  switch (app) {
    case 'terminal': return <TerminalIcon className={cls} />
    case 'files': return <Folder className={cls} />
    case 'editor': return <FileText className={cls} />
    case 'monitor': return <Activity className={cls} />
    case 'links': return <Link2 className={cls} />
    case 'about': return <Info className={cls} />
  }
}

export default function UnkernelApp(props: { winId: string; args?: Record<string, unknown> }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [fs, setFs] = useState<UNode>(() => initialFS())
  const [phase, setPhase] = useState<'booting' | 'up'>('booting')
  const [bootLog, setBootLog] = useState<string[]>([])
  const [bootTime, setBootTime] = useState<number>(() => Date.now())
  const [wins, setWins] = useState<UWin[]>([])
  const [topZ, setTopZ] = useState(10)
  const [clock, setClock] = useState(() => new Date())
  const [activityOpen, setActivityOpen] = useState(false)
  const dragRef = useRef<{ id: number; dx: number; dy: number } | null>(null)

  /* boot sequence -------------------------------------------------- */
  useEffect(() => {
    if (phase !== 'booting') return
    let i = 0
    const id = setInterval(() => {
      i += 1
      if (i >= BOOT.length) {
        clearInterval(id)
        setTimeout(() => setPhase('up'), 350)
        setBootLog(BOOT)
      } else {
        setBootLog(BOOT.slice(0, i))
      }
    }, 115)
    return () => clearInterval(id)
  }, [phase])

  /* clock ---------------------------------------------------------- */
  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  const focusWin = (id: number) => {
    setTopZ((z) => z + 1)
    setWins((prev) => prev.map((w) => (w.id === id ? { ...w, z: topZ + 1, min: false } : w)))
  }

  const openApp = (app: UApp, payload?: string) => {
    setActivityOpen(false)
    const existing = wins.find((w) => w.app === app && w.payload === payload)
    if (existing) { focusWin(existing.id); return }
    setTopZ((z) => z + 1)
    const meta = APP_META[app]
    const n = wins.length
    const id = Date.now() + n
    const maxX = Math.max(24, (containerRef.current?.clientWidth ?? 900) - meta.w - 16)
    const maxY = Math.max(24, (containerRef.current?.clientHeight ?? 560) - meta.h - 60)
    setWins((prev) => [
      ...prev,
      {
        id,
        app,
        title: payload && app === 'editor' ? `Text Editor — ${prettyPath(payload)}` : meta.title,
        x: Math.min(maxX, 32 + (n % 6) * 26),
        y: Math.min(maxY, 36 + (n % 6) * 24),
        w: meta.w,
        h: meta.h,
        z: topZ + 1,
        min: false,
        max: false,
        payload,
      },
    ])
  }

  const closeWin = (id: number) => setWins((prev) => prev.filter((w) => w.id !== id))
  const toggleMin = (id: number) => setWins((prev) => prev.map((w) => (w.id === id ? { ...w, min: !w.min } : w)))
  const toggleMax = (id: number) => setWins((prev) => prev.map((w) => (w.id === id ? { ...w, max: !w.max } : w)))

  const openEditor = (path: string) => openApp('editor', path)

  const onTitlePointerDown = (e: React.PointerEvent, w: UWin) => {
    if (w.max) return
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    dragRef.current = { id: w.id, dx: e.clientX - rect.left - w.x, dy: e.clientY - rect.top - w.y }
    focusWin(w.id)
    const move = (ev: PointerEvent) => {
      const d = dragRef.current
      if (!d || !containerRef.current) return
      const r = containerRef.current.getBoundingClientRect()
      const nx = Math.min(Math.max(0, ev.clientX - r.left - d.dx), r.width - 120)
      const ny = Math.min(Math.max(28, ev.clientY - r.top - d.dy), r.height - 60)
      setWins((prev) => prev.map((v) => (v.id === d.id ? { ...v, x: nx, y: ny } : v)))
    }
    const up = () => {
      dragRef.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const reboot = () => {
    setPhase('booting')
    setBootLog([])
    setWins([])
    setBootTime(Date.now())
    setTopZ(10)
    setActivityOpen(false)
  }

  const focused = [...wins].filter((w) => !w.min).sort((a, b) => b.z - a.z)[0]

  /* keyboard: Ctrl+Alt+T opens a terminal, like a real Linux session */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && e.altKey && (e.key === 't' || e.key === 'T')) {
      e.preventDefault()
      openApp('terminal')
    }
  }

  if (phase === 'booting') {
    return (
      <div className="flex h-full flex-col bg-zinc-950 p-4 font-mono text-[12px] leading-[1.5] text-emerald-300">
        {bootLog.map((l, i) => (
          <div key={i} className="whitespace-pre-wrap">{l}</div>
        ))}
        <div className="mt-2 text-emerald-500/70">_</div>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="relative flex h-full flex-col overflow-hidden bg-zinc-950 text-zinc-200 outline-none"
      style={{
        backgroundImage:
          'linear-gradient(rgba(255,255,255,0.028) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.028) 1px, transparent 1px)',
        backgroundSize: '32px 32px',
      }}
    >
      {/* menubar */}
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900/90 px-2 text-[11px]">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActivityOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded px-2 py-0.5 font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            <Cpu className="h-3.5 w-3.5 text-emerald-400" /> Unkernel
          </button>
          <span className="hidden text-zinc-500 sm:inline">
            {focused ? focused.title : 'Desktop — Ctrl+Alt+T for a terminal'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-zinc-400">
          <span className="hidden font-mono sm:inline">
            {clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
          <button
            onClick={reboot}
            title="Reboot the virtual kernel"
            className="rounded p-1 hover:bg-zinc-800 hover:text-emerald-300"
          >
            <Power className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* activities overlay */}
      {activityOpen && (
        <div className="absolute inset-x-0 top-7 z-[9999] border-b border-zinc-800 bg-zinc-900/95 p-3 shadow-xl">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {DOCK.map((a) => (
              <button
                key={a}
                onClick={() => openApp(a)}
                className="flex flex-col items-center gap-1.5 rounded-lg p-2.5 hover:bg-zinc-800"
              >
                <span className="text-emerald-300"><DockIcon app={a} /></span>
                <span className="text-[10px] text-zinc-300">{a}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* desktop surface */}
      <div className="relative min-h-0 flex-1">
        {/* desktop icons */}
        <div className="absolute left-3 top-3 flex flex-col gap-1">
          {(['terminal', 'files', 'links'] as UApp[]).map((a) => (
            <button
              key={a}
              onDoubleClick={() => openApp(a)}
              onClick={() => openApp(a)}
              className="flex w-24 flex-col items-center gap-1 rounded-lg p-2 text-zinc-300 hover:bg-white/5"
            >
              <span className="text-emerald-300"><DockIcon app={a} /></span>
              <span className="text-[10px]">{a}</span>
            </button>
          ))}
        </div>

        {/* windows */}
        {wins.filter((w) => !w.min).map((w) => (
          <div
            key={w.id}
            onMouseDown={() => focusWin(w.id)}
            className={`absolute flex flex-col overflow-hidden rounded-xl border shadow-2xl ${
              focused?.id === w.id ? 'border-emerald-500/40' : 'border-zinc-700/60'
            } bg-zinc-900`}
            style={
              w.max
                ? { left: 0, top: 0, width: '100%', height: 'calc(100% - 8px)', zIndex: w.z }
                : { left: w.x, top: w.y, width: w.w, height: w.h, zIndex: w.z }
            }
          >
            <div
              onPointerDown={(e) => onTitlePointerDown(e, w)}
              className={`flex h-7 shrink-0 cursor-move items-center justify-between px-2 ${
                focused?.id === w.id ? 'bg-zinc-800' : 'bg-zinc-800/60'
              }`}
            >
              <span className="truncate text-[11px] font-medium text-zinc-300">{w.title}</span>
              <div className="flex items-center gap-1">
                <button
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => toggleMin(w.id)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                  title="Minimize"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <button
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => toggleMax(w.id)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                  title="Maximize"
                >
                  <Square className="h-3 w-3" />
                </button>
                <button
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => closeWin(w.id)}
                  className="rounded p-1 text-zinc-400 hover:bg-red-500/80 hover:text-white"
                  title="Close"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              {w.app === 'terminal' && (
                <UTerminal winId={w.id} fs={fs} setFs={setFs} onClose={() => closeWin(w.id)} bootTime={bootTime} />
              )}
              {w.app === 'files' && <UFiles fs={fs} openEditor={openEditor} />}
              {w.app === 'editor' && <UEditor fs={fs} setFs={setFs} path={w.payload} />}
              {w.app === 'monitor' && <UMonitor bootTime={bootTime} />}
              {w.app === 'links' && <ULinks openApp={(a) => openApp(a)} />}
              {w.app === 'about' && <UAbout />}
            </div>
          </div>
        ))}
      </div>

      {/* dock */}
      <div className="flex h-12 shrink-0 items-center justify-center gap-1.5 border-t border-zinc-800 bg-zinc-900/90">
        {DOCK.map((a) => {
          const running = wins.some((w) => w.app === a)
          return (
            <button
              key={a}
              onClick={() => openApp(a)}
              title={a}
              className={`relative flex h-9 w-9 items-center justify-center rounded-lg ${
                running ? 'bg-emerald-500/15 text-emerald-300' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
            >
              <DockIcon app={a} />
              {running && <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-emerald-400" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
