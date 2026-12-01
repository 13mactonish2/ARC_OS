// REDSEC v5.0 — Task 26d + Task 31: OpenCode — the OS professional IDE
//
// Task 31 upgrade — the engine and the workflow of a real desktop IDE:
//   • VSCode  — the editor IS the VSCode engine (Monaco): syntax highlighting,
//     IntelliSense-style suggestions, folding, minimap, sticky scroll,
//     bracket colorization, compiler squiggles via editor.setModelMarkers.
//   • JetBrains — editor file tabs (one session per language), a Project tool
//     window (open editors + examples + workspace files), a bottom tool
//     window (PROBLEMS / OUTPUT / COMPILER / RESULT), Ctrl+Enter run,
//     Ctrl+S save, status bar with live Ln/Col cursor position.
//   • KDevelop — clickable compiler diagnostics that jump to the exact line,
//     build output panel, file templates for every language.
//   • One compiler built into the OS — the toolbar/status-bar "Built-in
//     compiler" panel probes the REAL gcc / g++ / python / bun / bash / perl /
//     java binaries on this machine (same binaries the run chain uses), and
//     every run reports the exact compiler that produced it (engineVersion).
//
// Still: 60+ language picker (live Piston catalog, 47+ offline), real compile
// & run (/api/code/run → OS built-in toolchains → Wandbox → Piston), built-in
// AI chat, stdin piping, save into the OS File Manager + browser download.
// Task 30: standalone C / C++ compiler apps remain retired — first-class C
// and C++ (authored examples, REDSEC toolchain chips) live HERE.
'use client'

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown, ChevronUp, Copy, Download, Eye, FileCode2, FolderTree, ListChecks, Loader2,
  PanelBottom, Play, Save, Send, Sparkles, SquareTerminal, Trash2, Wrench, X,
} from 'lucide-react'
import type { editor } from 'monaco-editor'
import { AppShell, TBtn, Toolbar, WifiGate, useVoiceTyping } from './_shared'
import CodeEditor from './opencode/CodeEditor'
import PreviewOverlay from '../opencode/PreviewOverlay'
import { buildPreview } from '../opencode/engines'
import { fs, fsChildren, fsGet, fsReadText } from '@/lib/os/fs'
import { useOS } from '@/lib/os/store'

/* ---------------- types ---------------- */

interface RuntimeEntry {
  language: string
  version: string
  aliases: string[]
}
interface RuntimesResp {
  ok: boolean
  count: number
  source: string
  runtimes: RuntimeEntry[]
}
interface ExecOut {
  stdout: string
  stderr: string
  code: number | null
  signal: string | null
  output?: string
}
interface RunResp {
  ok: boolean
  compile?: ExecOut | null
  run?: ExecOut
  time?: number
  engine?: string
  engineVersion?: string
  error?: string
}
interface AiMsg {
  role: 'user' | 'assistant'
  content: string
}
/** one clickable compiler diagnostic (JetBrains-style Problems entry) */
interface Problem {
  sev: 'error' | 'warning' | 'note'
  line: number
  col: number
  msg: string
  raw: string
}
interface ToolchainEntry {
  id: string
  name: string
  version: string
  languages: string[]
  kind: 'compiler' | 'runtime'
}
interface ToolchainResp {
  ok: boolean
  host: { platform: string; release: string; arch: string; cpus: number; memGB: number; node: string }
  compilers: ToolchainEntry[]
  probedAt: number
}
type OutTab = 'problems' | 'output' | 'compiler' | 'result'

/* ---------------- starter templates ---------------- */

const TEMPLATES: Record<string, string> = {
  python: 'print("Hello from OpenCode - REDSEC OS")\n',
  javascript: 'console.log("Hello from OpenCode - REDSEC OS");\n',
  typescript: 'const msg: string = "Hello from OpenCode - REDSEC OS";\nconsole.log(msg);\n',
  c: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello from REDSEC C!\\n");\n\n    int nums[] = { 5, 9, 1, 7, 3 };\n    int n = sizeof(nums) / sizeof(nums[0]);\n    int sum = 0;\n    for (int i = 0; i < n; i++) sum += nums[i];\n    printf("sum of array = %d\\n", sum);\n\n    return 0;\n}\n',
  'c++': '#include <iostream>\n#include <vector>\n#include <numeric>\n\nint main() {\n    std::cout << "Hello from REDSEC C++!" << std::endl;\n\n    std::vector<int> nums{ 5, 9, 1, 7, 3 };\n    int sum = std::accumulate(nums.begin(), nums.end(), 0);\n    std::cout << "sum of vector = " << sum << "\\n";\n\n    return 0;\n}\n',
  'c#': 'using System;\n\nclass Program {\n    static void Main() {\n        Console.WriteLine("Hello from OpenCode - REDSEC OS");\n    }\n}\n',
  java: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from OpenCode - REDSEC OS");\n    }\n}\n',
  go: 'package main\n\nimport "fmt"\n\nfunc main() {\n    fmt.Println("Hello from OpenCode - REDSEC OS")\n}\n',
  rust: 'fn main() {\n    println!("Hello from OpenCode - REDSEC OS");\n}\n',
  ruby: 'puts "Hello from OpenCode - REDSEC OS"\n',
  php: '<?php\necho "Hello from OpenCode - REDSEC OS\\n";\n',
  bash: 'echo "Hello from OpenCode - REDSEC OS"\n',
  lua: 'print("Hello from OpenCode - REDSEC OS")\n',
  dart: 'void main() {\n  print(\'Hello from OpenCode - REDSEC OS\');\n}\n',
  kotlin: 'fun main() {\n    println("Hello from OpenCode - REDSEC OS")\n}\n',
  swift: 'print("Hello from OpenCode - REDSEC OS")\n',
  r: 'cat("Hello from OpenCode - REDSEC OS\\n")\n',
  sqlite3: "SELECT 'Hello from OpenCode - REDSEC OS' AS greeting;\n",
  html: `<!DOCTYPE html>
<html>
<head>
  <style>
    html,body{margin:0;height:100%;overflow:hidden;background:#0b0f19;font-family:system-ui,sans-serif}
    canvas{display:block;width:100%;height:100%}
    .hint{position:fixed;top:12px;left:50%;transform:translateX(-50%);color:#94a3b8;font-size:13px;letter-spacing:.08em}
  </style>
</head>
<body>
  <canvas id="stage"></canvas>
  <div class="hint">click anywhere — balls + sound (then try Run ▸ Turn into…)</div>
  <script>
    const cv = document.getElementById('stage'), ctx = cv.getContext('2d');
    let W, H; function fit(){ W = cv.width = innerWidth; H = cv.height = innerHeight; } fit(); onresize = fit;
    let balls = [], AC = null;
    function beep(f){
      try {
        AC = AC || new (window.AudioContext || window.webkitAudioContext)();
        const o = AC.createOscillator(), g = AC.createGain();
        o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.18, AC.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + 0.4);
        o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + 0.42);
      } catch (e) {}
    }
    onpointerdown = function (e) {
      const a = Math.random() * 6.28;
      balls.push({ x: e.clientX, y: e.clientY, vx: Math.cos(a) * 3.2, vy: Math.sin(a) * 3.2, r: 8 + Math.random() * 16, c: 'hsl(' + (Math.random() * 360 | 0) + ',85%,60%)' });
      beep(220 + Math.random() * 660);
      if (balls.length > 60) balls.shift();
    };
    (function tick(){
      ctx.fillStyle = 'rgba(11,15,25,.25)'; ctx.fillRect(0, 0, W, H);
      for (const b of balls) {
        b.vy += 0.12; b.x += b.vx; b.y += b.vy;
        if (b.y > H - b.r) { b.y = H - b.r; b.vy *= -0.82; if (Math.abs(b.vy) > 1.4) beep(160 + b.r * 12); }
        if (b.x < b.r || b.x > W - b.r) b.vx *= -1;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fillStyle = b.c; ctx.fill();
      }
      requestAnimationFrame(tick);
    })();
  <\/script>
</body>
</html>`,
}
const TEMPLATE_VALUES = new Set(Object.values(TEMPLATES).map((t) => t.trim()))

function templateFor(lang: string): string | null {
  return TEMPLATES[lang.toLowerCase().trim()] ?? null
}

/* ---------------- Task 30 — C / C++ first-class support ----------------
 * The standalone C Compiler / C++ Compiler apps are retired — OpenCode is
 * the one IDE for every language. These authored examples (and the local
 * REDSEC toolchain chips) are ported from the retired apps so nothing is lost.
 * -------------------------------------------------------------------- */

const EXAMPLES: Record<string, Array<{ name: string; code: string }>> = {
  c: [
    { name: 'Hello + array sum', code: TEMPLATES.c },
    {
      name: 'Recursion — factorial',
      code: `#include <stdio.h>\n\nlong fact(int n) {\n    return n <= 1 ? 1 : n * fact(n - 1);\n}\n\nint main(void) {\n    for (int i = 1; i <= 10; i++)\n        printf("%2d! = %ld\\n", i, fact(i));\n    return 0;\n}\n`,
    },
    {
      name: 'Pointers — swap two ints',
      code: `#include <stdio.h>\n\nvoid swap(int *a, int *b) {\n    int t = *a;\n    *a = *b;\n    *b = t;\n}\n\nint main(void) {\n    int x = 42, y = 99;\n    printf("before: x=%d y=%d\\n", x, y);\n    swap(&x, &y);\n    printf("after:  x=%d y=%d\\n", x, y);\n    printf("swap runs at %p\\n", (void *)&swap);\n    return 0;\n}\n`,
    },
    {
      name: 'Structs — student records',
      code: `#include <stdio.h>\n#include <string.h>\n\ntypedef struct {\n    char name[32];\n    int marks;\n} Student;\n\nint main(void) {\n    Student cls[3];\n    strcpy(cls[0].name, "Aarav"); cls[0].marks = 91;\n    strcpy(cls[1].name, "Riya");  cls[1].marks = 87;\n    strcpy(cls[2].name, "Kabir"); cls[2].marks = 95;\n\n    int best = 0;\n    for (int i = 0; i < 3; i++) {\n        printf("%-6s -> %d\\n", cls[i].name, cls[i].marks);\n        if (cls[i].marks > cls[best].marks) best = i;\n    }\n    printf("topper: %s\\n", cls[best].name);\n    return 0;\n}\n`,
    },
  ],
  'c++': [
    { name: 'Hello + vector sum', code: TEMPLATES['c++'] },
    {
      name: 'Class — Bank account',
      code: `#include <iostream>\n#include <string>\n\nclass Account {\n    std::string owner;\n    double balance = 0.0;\npublic:\n    explicit Account(std::string o) : owner(std::move(o)) {}\n    void deposit(double amt) { balance += amt; }\n    bool withdraw(double amt) {\n        if (amt > balance) return false;\n        balance -= amt;\n        return true;\n    }\n    void show() const {\n        std::cout << owner << ": Rs. " << balance << '\\n';\n    }\n};\n\nint main() {\n    Account a("RedSec");\n    a.deposit(500);\n    a.deposit(250);\n    if (!a.withdraw(1000)) std::cout << "withdraw failed (insufficient)\\n";\n    a.withdraw(300);\n    a.show();\n    return 0;\n}\n`,
    },
    {
      name: 'STL — sort & unique',
      code: `#include <iostream>\n#include <vector>\n#include <algorithm>\n\nint main() {\n    std::vector<int> v{ 8, 3, 8, 1, 9, 3, 5 };\n    std::sort(v.begin(), v.end());\n    v.erase(std::unique(v.begin(), v.end()), v.end());\n\n    for (int x : v) std::cout << x << ' ';\n    std::cout << "\\nmin=" << *std::min_element(v.begin(), v.end())\n              << " max=" << *std::max_element(v.begin(), v.end()) << '\\n';\n    return 0;\n}\n`,
    },
    {
      name: 'Templates — generic max',
      code: `#include <iostream>\n#include <string>\n\ntemplate <typename T>\nconst T &mymax(const T &a, const T &b) {\n    return a > b ? a : b;\n}\n\nint main() {\n    std::cout << mymax(7, 12) << '\\n';\n    std::cout << mymax(3.14, 2.72) << '\\n';\n    std::cout << mymax(std::string("redsec"), std::string("os")) << '\\n';\n    return 0;\n}\n`,
    },
  ],
}

/** the REDSEC toolchain string shown for C / C++ (compiled on this server) */
const TOOLCHAIN: Record<string, string> = {
  c: 'REDSEC C17 · rscc -O1',
  'c++': 'REDSEC C++20 · rs++ -O1',
}

function examplesFor(lang: string): Array<{ name: string; code: string }> {
  return EXAMPLES[lang.toLowerCase().trim()] ?? []
}
function toolchainFor(lang: string): string | null {
  return TOOLCHAIN[lang.toLowerCase().trim()] ?? null
}

/* ---------------- main.<ext> naming ---------------- */

const EXT: Record<string, string> = {
  python: 'py', javascript: 'js', typescript: 'ts', c: 'c', 'c++': 'cpp', 'c#': 'cs',
  java: 'java', go: 'go', rust: 'rs', ruby: 'rb', php: 'php', swift: 'swift',
  kotlin: 'kt', scala: 'scala', haskell: 'hs', lua: 'lua', perl: 'pl', r: 'r',
  dart: 'dart', elixir: 'ex', erlang: 'erl', clojure: 'clj', 'f#': 'fs', groovy: 'groovy',
  julia: 'jl', nim: 'nim', ocaml: 'ml', pascal: 'pas', prolog: 'pl', smalltalk: 'st',
  sqlite3: 'sql', sqlite: 'sql', bash: 'sh', basic: 'bas', cobol: 'cob', fortran: 'f90',
  lisp: 'lisp', scheme: 'scm', asm: 'asm', d: 'd', crystal: 'cr', zig: 'zig',
  vlang: 'v', raku: 'raku', tcl: 'tcl', verilog: 'v', coffeescript: 'coffee',
  awk: 'awk', brainfk: 'bf', powershell: 'ps1', batch: 'bat', 'objective-c': 'm',
  ada: 'ada', octave: 'm', lolcode: 'lol', html: 'html',
}

function extFor(lang: string): string {
  return EXT[lang.toLowerCase().trim()] || 'txt'
}

/* ---------------- Task 31 — clickable diagnostics parser ----------------
 * Turns raw compiler / runtime stderr (gcc, clang, python, node…) into a
 * structured problem list — the KDevelop / JetBrains "Problems" workflow.
 * ---------------------------------------------------------------------- */

function parseProblems(r: RunResp | null): Problem[] {
  if (!r) return []
  const text = [r.compile?.stderr ?? '', r.run?.stderr ?? ''].join('\n')
  if (!text.trim()) return []
  const found: Problem[] = []
  const seen = new Set<string>()
  const push = (p: Problem) => {
    const key = `${p.sev}:${p.line}:${p.col}:${p.msg}`
    if (!seen.has(key) && found.length < 60) {
      seen.add(key)
      found.push(p)
    }
  }

  /* gcc / clang / rustc style — main.c:12:34: error: expected ';' … */
  const gcc = /([^\s:]+\.(?:c|cc|cpp|h|hpp|py|js|ts|java|sh|pl|rs|go|kt|swift|rb|php)):(\d+):(?:(\d+):)?\s*(fatal error|error|warning|note):\s*(.+)/g
  let m: RegExpExecArray | null
  while ((m = gcc.exec(text)) !== null) {
    const sev = m[4] === 'fatal error' ? 'error' : m[4]
    push({
      sev: sev as Problem['sev'],
      line: Number(m[2]) || 1,
      col: Number(m[3]) || 1,
      msg: m[5].trim(),
      raw: m[0].trim(),
    })
  }

  /* python style — File "main.py", line 12, in <module> … */
  const py = /File\s+"([^"]+)",\s+line\s+(\d+)/g
  while ((m = py.exec(text)) !== null) {
    const start = (m.index ?? 0) + m[0].length
    const after = text.slice(start, start + 500)
    const errLine = after.split('\n').map((l) => l.trim()).find((l) => /\S/.test(l) && !l.startsWith('^')) ?? ''
    push({
      sev: 'error',
      line: Number(m[2]) || 1,
      col: 1,
      msg: errLine || 'error — see the Compiler output tab',
      raw: `${m[0]}\n${after.split('\n').slice(0, 4).join('\n')}`.trim(),
    })
  }

  /* non-zero exit with no parsed diagnostics → one generic entry */
  if (found.length === 0 && r.run && r.run.code !== null && r.run.code !== 0) {
    push({
      sev: 'error',
      line: 1,
      col: 1,
      msg: `process exited with code ${r.run.code}${r.run.signal ? ` (${r.run.signal})` : ''}`,
      raw: 'non-zero exit — details in the Output / Compiler tabs',
    })
  }
  return found
}

/* ---------------- helpers ---------------- */

function copyText(text: string): void {
  try {
    void navigator.clipboard.writeText(text)
  } catch {
    /* clipboard unavailable — ignore */
  }
}

type Segment = { type: 'text' | 'code'; text: string; lang?: string }

/** split an AI reply into prose + fenced code segments */
function parseSegments(content: string): Segment[] {
  const parts: Segment[] = []
  const re = /```([A-Za-z0-9+#]*)\n?([\s\S]*?)(?:```|$)/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(content)) !== null) {
    if (m.index > last) parts.push({ type: 'text', text: content.slice(last, m.index) })
    parts.push({ type: 'code', text: m[2].replace(/\n$/, ''), lang: m[1] || undefined })
    last = m.index + m[0].length
  }
  if (last < content.length) parts.push({ type: 'text', text: content.slice(last) })
  return parts.length ? parts : [{ type: 'text', text: content }]
}

/* ---------------- memoized pieces ---------------- */

function CodeBlock({ text, lang }: { text: string; lang?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="my-1.5 overflow-hidden rounded-lg border border-white/10 bg-[#0b0e16]">
      <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-1">
        <span className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => {
            copyText(text)
            setCopied(true)
            setTimeout(() => setCopied(false), 1400)
          }}
          className="flex h-7 items-center gap-1 rounded-md bg-white/5 px-2 text-[10px] text-slate-300 hover:bg-white/10"
          title="Copy code"
        >
          {copied ? <span className="text-[10px] font-bold text-sky-400">✓</span> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="os-scroll max-h-56 overflow-auto p-2.5 font-mono text-[11.5px] leading-5 text-sky-100/90">{text}</pre>
    </div>
  )
}

const ChatMessage = memo(function ChatMessage({ msg }: { msg: AiMsg }) {
  const isUser = msg.role === 'user'
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[92%] rounded-2xl border px-3 py-2 text-[12px] leading-5 ${
          isUser
            ? 'border-sky-400/25 bg-sky-600/20 text-sky-50'
            : 'border-white/10 bg-white/[0.04] text-slate-200'
        }`}
      >
        {!isUser && (
          <div className="mb-1 flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-wide text-fuchsia-300/80">
            <Sparkles className="h-3 w-3" /> OpenCode AI
          </div>
        )}
        {parseSegments(msg.content).map((seg, i) =>
          seg.type === 'code' ? (
            <CodeBlock key={i} text={seg.text} lang={seg.lang} />
          ) : (
            <p key={i} className="whitespace-pre-wrap">{seg.text}</p>
          )
        )}
      </div>
    </div>
  )
})

function AiDots() {
  return (
    <div className="flex justify-start">
      <div className="flex items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
        {[0, 150, 300].map((d) => (
          <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-fuchsia-300" style={{ animationDelay: `${d}ms` }} />
        ))}
      </div>
    </div>
  )
}

/* ================= main app ================= */

export default function OpenCodeApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  void winId
  void args

  /* catalog */
  const [runtimes, setRuntimes] = useState<RuntimeEntry[] | null>(null)
  const [rtSource, setRtSource] = useState<'piston' | 'offline'>('piston')
  const [rtErr, setRtErr] = useState('')

  /* Task 31 — editor sessions: one tab per language (JetBrains-style) */
  const [sessions, setSessions] = useState<Record<string, string>>({ python: TEMPLATES.python })
  const [tabs, setTabs] = useState<string[]>(['python'])
  const [active, setActive] = useState('python')
  const [names, setNames] = useState<Record<string, string>>({})
  const [stdinBy, setStdinBy] = useState<Record<string, string>>({})
  const [stdinOpen, setStdinOpen] = useState(false)
  /* Task 36 — live web preview + "turn code into real files" overlay */
  const [previewOpen, setPreviewOpen] = useState(false)

  const code = sessions[active] ?? ''
  const stdin = stdinBy[active] ?? ''

  /* run */
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RunResp | null>(null)
  const [runErr, setRunErr] = useState('')
  const [problems, setProblems] = useState<Problem[]>([])
  const [bottomTab, setBottomTab] = useState<OutTab>('output')
  const [bottomOpen, setBottomOpen] = useState(true)
  /* Task 31 — drag-resizable bottom tool window (JetBrains behaviour) */
  const [bottomH, setBottomH] = useState(() =>
    typeof window === 'undefined' ? 236 : Math.max(132, Math.min(236, Math.round(window.innerHeight * 0.36)))
  )
  const dragRef = useRef<{ y: number; h: number } | null>(null)
  const onResizeStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    dragRef.current = { y: e.clientY, h: bottomH }
    const el = e.currentTarget
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* synthetic / restricted pointers — the move listener still works while hovering */
    }
    const move = (ev: PointerEvent) => {
      const start = dragRef.current
      if (!start) return
      setBottomH(Math.max(110, Math.min(440, start.h + (start.y - ev.clientY))))
    }
    const up = () => {
      dragRef.current = null
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }, [bottomH])

  /* Task 31 — project tool window + VSCode engine refs */
  const [projOpen, setProjOpen] = useState(false)
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
  const monacoRef = useRef<typeof import('monaco-editor') | null>(null)
  const [cursor, setCursor] = useState({ line: 1, col: 1 })

  /* Task 31 — OS built-in compiler inventory */
  const [tc, setTc] = useState<ToolchainResp | null>(null)
  const [tcOpen, setTcOpen] = useState(false)
  useEffect(() => {
    let dead = false
    fetch('/api/opencode/toolchain')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: ToolchainResp) => {
        if (!dead && j?.ok) setTc(j)
      })
      .catch(() => undefined)
    return () => {
      dead = true
    }
  }, [])

  /* workspace files (Project ▸ Workspace — code saved into Downloads) */
  const [projFiles, setProjFiles] = useState<Array<{ id: string; name: string; lang?: string }>>([])
  const refreshProj = useCallback(() => {
    try {
      const items = fsChildren('downloads', false)
        .filter((n) => n.kind === 'file' && (n.meta as { kind?: string } | null)?.kind === 'code')
        .map((n) => ({
          id: n.id,
          name: n.name,
          lang: (n.meta as { language?: string } | null)?.language,
        }))
      setProjFiles(items)
    } catch {
      setProjFiles([])
    }
  }, [])
  useEffect(() => {
    if (projOpen) refreshProj()
  }, [projOpen, refreshProj])

  /* ---- load language catalog (always 200 with >= 47 entries) ---- */
  useEffect(() => {
    let dead = false
    fetch('/api/code/runtimes')
      .then((r) => {
        if (!r.ok) throw new Error(`catalog responded ${r.status}`)
        return r.json() as Promise<RuntimesResp>
      })
      .then((j) => {
        if (dead) return
        setRuntimes(Array.isArray(j.runtimes) ? j.runtimes : [])
        setRtSource(j.source === 'offline' ? 'offline' : 'piston')
      })
      .catch(() => {
        if (dead) return
        setRtErr('Language catalog failed to load — Run may still work if the network is up.')
      })
    return () => {
      dead = true
    }
  }, [])

  const selRuntime = useMemo(() => {
    if (!runtimes) return null
    const low = lang_low(active)
    return runtimes.find((r) => r.language.toLowerCase() === low) ?? runtimes.find((r) => r.aliases.some((a) => a.toLowerCase() === low)) ?? null
  }, [runtimes, active])

  const ext = extFor(active)
  const fileName = names[active] || `main.${ext}`
  const countChip = runtimes ? `${Math.max(runtimes.length, 47)}+ languages` : '47+ languages'

  /* grouped language picker (alphabetical optgroups) */
  const groups = useMemo(() => {
    if (!runtimes) return [] as Array<[string, RuntimeEntry[]]>
    const m = new Map<string, RuntimeEntry[]>()
    for (const r of [...runtimes].sort((a, b) => a.language.localeCompare(b.language))) {
      const letter = (r.language[0] || '#').toUpperCase()
      const arr = m.get(letter)
      if (arr) arr.push(r)
      else m.set(letter, [r])
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [runtimes])

  const setCode = useCallback(
    (v: string) => {
      setSessions((prev) => ({ ...prev, [active]: v }))
    },
    [active]
  )
  const setStdin = useCallback(
    (v: string) => {
      setStdinBy((prev) => ({ ...prev, [active]: v }))
    },
    [active]
  )

  /** pick a language → open (or focus) its editor tab, seeded with its template */
  const pickLang = useCallback(
    (next: string) => {
      if (next === active) return
      setSessions((prev) => (prev[next] !== undefined ? prev : { ...prev, [next]: templateFor(next) ?? '' }))
      setTabs((prev) => (prev.includes(next) ? prev : [...prev, next]))
      setActive(next)
      setResult(null)
      setProblems([])
      setRunErr('')
    },
    [active]
  )

  const switchTab = useCallback(
    (t: string) => {
      if (t === active) return
      setActive(t)
      setResult(null)
      setProblems([])
      setRunErr('')
    },
    [active]
  )

  const closeTab = useCallback(
    (t: string) => {
      const idx = tabs.indexOf(t)
      const nextTabs = tabs.filter((x) => x !== t)
      if (nextTabs.length === 0) {
        /* never leave the IDE without an editor */
        setSessions((prev) => ({ ...prev, python: TEMPLATES.python }))
        setNames((prev) => {
          const c = { ...prev }
          delete c[t]
          return c
        })
        setTabs(['python'])
        setActive('python')
        setResult(null)
        setProblems([])
        setRunErr('')
        return
      }
      setTabs(nextTabs)
      setSessions((prev) => {
        const c = { ...prev }
        delete c[t]
        return c
      })
      setNames((prev) => {
        const c = { ...prev }
        delete c[t]
        return c
      })
      if (t === active) {
        const next = nextTabs[Math.min(idx, nextTabs.length - 1)]
        setActive(next)
        setResult(null)
        setProblems([])
        setRunErr('')
      }
    },
    [tabs, active]
  )

  /* Task 30 — authored C / C++ examples (ported from the retired compiler apps) */
  const examples = useMemo(() => examplesFor(active), [active])
  const pickExample = useCallback(
    (idx: number) => {
      const ex = examples[idx]
      if (ex) {
        setSessions((prev) => ({ ...prev, [active]: ex.code }))
        setNames((prev) => {
          const c = { ...prev }
          delete c[active]
          return c
        })
        setResult(null)
        setProblems([])
        setRunErr('')
      }
    },
    [examples, active]
  )
  const toolchain = toolchainFor(active)

  /* Task 31 — compiler squiggles in the editor (the VSCode markers API) */
  const applyMarkers = useCallback((list: Problem[]) => {
    const ed = editorRef.current
    const monaco = monacoRef.current
    if (!ed || !monaco) return
    const model = ed.getModel()
    if (!model) return
    const markers = list
      .filter((p) => p.sev !== 'note' && p.line <= model.getLineCount())
      .map((p) => ({
        startLineNumber: p.line,
        startColumn: Math.max(1, Math.min(p.col, model.getLineMaxColumn(p.line))),
        endLineNumber: p.line,
        endColumn: model.getLineMaxColumn(p.line),
        message: p.msg,
        severity: p.sev === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        source: 'compiler',
      }))
    monaco.editor.setModelMarkers(model, 'opencode', markers)
  }, [])
  useEffect(() => {
    applyMarkers(problems)
  }, [problems, active, applyMarkers])

  /** KDevelop-style: click a problem → the editor jumps to that exact line */
  const jumpToProblem = useCallback((p: Problem) => {
    const ed = editorRef.current
    if (!ed) return
    const line = Math.min(p.line, ed.getModel()?.getLineCount() ?? p.line)
    ed.revealLineInCenter(line)
    ed.setPosition({ lineNumber: line, column: Math.max(1, Math.min(p.col, ed.getModel()?.getLineMaxColumn(line) ?? 1)) })
    ed.focus()
  }, [])

  /* ---- Run ---- */
  const doRun = useCallback(async () => {
    /* Task 36 — web files written in code RUN as the real thing: the live
       preview opens with the "Turn into…" export bar (photo / sound /
       media / game). No compiler round-trip for markup. */
    if (active === 'html') {
      setPreviewOpen(true)
      return
    }
    if (running) return
    setRunning(true)
    setRunErr('')
    try {
      const res = await fetch('/api/code/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: active, version: selRuntime?.version, code, stdin }),
      })
      const j = (await res.json()) as RunResp
      if (!j.ok) throw new Error(j.error || 'Execution failed.')
      setResult(j)
      setRunErr('')
      const probs = parseProblems(j)
      setProblems(probs)
      setBottomOpen(true)
      /* output first — printed text always shows; real errors surface as PROBLEMS */
      const runStdout = j.run?.stdout?.trim()
      const runStderr = j.run?.stderr?.trim()
      const hasErrors = probs.some((p) => p.sev === 'error')
      setBottomTab(hasErrors ? 'problems' : runStdout ? 'output' : runStderr || probs.length ? 'problems' : 'output')
    } catch (e) {
      setResult(null)
      setProblems([])
      setRunErr(e instanceof Error ? e.message : 'Execution failed.')
      setBottomOpen(true)
    } finally {
      setRunning(false)
    }
  }, [running, active, selRuntime, code, stdin])

  /* ---- Save into OS File Manager (Downloads) + browser download ---- */
  const [saving, setSaving] = useState(false)
  const doSave = useCallback(async () => {
    const base = names[active]?.replace(/\.[^.]+$/, '') || 'main'
    const name = `${base}-${Date.now()}.${ext}`
    setSaving(true)
    try {
      await fs.addFile('downloads', name, {
        blob: new Blob([code], { type: 'text/plain' }),
        mime: 'text/plain',
        meta: { kind: 'code', language: active },
      })
      useOS.getState().notify({
        title: 'Saved to File Manager ▸ Downloads',
        body: `${name} · ${active}`,
        kind: 'success',
        emoji: '💾',
        app: 'opencode',
      })
      refreshProj()
    } catch {
      useOS.getState().notify({
        title: 'Save failed',
        body: 'Could not write the file into the File Manager.',
        kind: 'error',
        app: 'opencode',
      })
    } finally {
      setSaving(false)
    }
  }, [code, ext, active, names, refreshProj])

  const doBrowserDownload = useCallback(() => {
    try {
      const url = URL.createObjectURL(new Blob([code], { type: 'text/plain' }))
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    } catch {
      useOS.getState().notify({ title: 'Download failed', body: 'The browser blocked the file download.', kind: 'error', app: 'opencode' })
    }
  }, [code, fileName])

  /** open a workspace file back into the matching editor session */
  const openWorkspaceFile = useCallback(
    async (f: { id: string; name: string; lang?: string }) => {
      const node = fsGet(f.id)
      if (!node) return
      try {
        const text = await fsReadText(node)
        const lang = f.lang ?? active
        setSessions((prev) => ({ ...prev, [lang]: text }))
        setNames((prev) => ({ ...prev, [lang]: f.name }))
        setTabs((prev) => (prev.includes(lang) ? prev : [...prev, lang]))
        setActive(lang)
        setResult(null)
        setProblems([])
        setRunErr('')
      } catch {
        useOS.getState().notify({ title: 'Could not open file', body: f.name, kind: 'error', app: 'opencode' })
      }
    },
    [active]
  )

  /* ---- AI chat ---- */
  const [aiOpen, setAiOpen] = useState(false)
  const [aiMsgs, setAiMsgs] = useState<AiMsg[]>([])
  const [aiInput, setAiInput] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiErr, setAiErr] = useState('')
  const chatBodyRef = useRef<HTMLDivElement>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)

  const sendAi = useCallback(
    async (raw: string) => {
      const text = raw.trim()
      if (!text || aiBusy) return
      const msgs: AiMsg[] = [...aiMsgs, { role: 'user', content: text }]
      setAiMsgs(msgs)
      setAiInput('')
      setAiBusy(true)
      setAiErr('')
      try {
        const res = await fetch('/api/code/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: msgs.slice(-16) }),
        })
        const j = (await res.json()) as { ok?: boolean; content?: string; error?: string }
        if (!res.ok || !j.ok) throw new Error(j.error || `AI responded ${res.status}`)
        setAiMsgs((prev) => [...prev, { role: 'assistant', content: j.content || '' }])
      } catch (e) {
        setAiErr(e instanceof Error ? e.message : 'The AI could not answer — try again.')
      } finally {
        setAiBusy(false)
      }
    },
    [aiBusy, aiMsgs]
  )

  const explainMyCode = useCallback(() => {
    if (!code.trim() || aiBusy) return
    void sendAi(`Explain this ${active} code and point out any bugs:\n\n\`\`\`${extFor(active)}\n${code}\n\`\`\``)
  }, [code, active, aiBusy, sendAi])

  useVoiceTyping((text) => setAiInput((prev) => (prev ? `${prev} ${text}` : text)))

  /* keep chat scrolled to the newest message */
  useEffect(() => {
    const el = chatEndRef.current
    if (el) el.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [aiMsgs.length, aiBusy, aiOpen])

  const run = result?.run
  const hasCompile = !!result?.compile
  const errCount = problems.filter((p) => p.sev === 'error').length
  const warnCount = problems.filter((p) => p.sev === 'warning').length
  const rawDiagnostic =
    result?.compile?.stderr?.trim() || run?.stderr?.trim() || (result?.engine ? '' : '')

  return (
    <WifiGate app="OpenCode">
      <AppShell>
        {/* ============ header toolbar ============ */}
        <Toolbar className="relative gap-2">
          {/* Task 31 — JetBrains-style tool window toggles */}
          <TBtn
            active={projOpen}
            title="Project tool window (open editors · examples · workspace files)"
            onClick={() => setProjOpen((v) => !v)}
            className="h-10"
          >
            <FolderTree className="h-4 w-4" />
          </TBtn>
          <TBtn
            active={bottomOpen}
            title="Toggle the bottom tool window (Problems · Output · Compiler · Result)"
            onClick={() => setBottomOpen((v) => !v)}
            className="h-10"
          >
            <PanelBottom className="h-4 w-4" />
          </TBtn>

          <div className="mx-0.5 hidden h-9 w-9 flex-none items-center justify-center rounded-lg bg-sky-500/15 sm:flex">
            <FileCode2 className="h-5 w-5 text-sky-400" />
          </div>
          <div className="mr-1 hidden min-w-0 lg:block">
            <div className="truncate text-xs font-bold text-slate-100">OpenCode</div>
            <div className="text-[9.5px] text-slate-500">professional IDE</div>
          </div>

          {/* language picker (grouped) + live count chip */}
          <div className="relative flex-none">
            <select
              value={active}
              onChange={(e) => pickLang(e.target.value)}
              aria-label="Programming language"
              className="h-10 max-w-[170px] rounded-lg border border-white/10 bg-[#0e1320] px-2.5 text-xs font-medium text-slate-100 focus:border-sky-400/60 focus:outline-none"
            >
              {!runtimes && <option value={active}>{active}</option>}
              {groups.map(([letter, items]) => (
                <optgroup key={letter} label={letter}>
                  {items.map((r) => (
                    <option key={r.language} value={r.language}>
                      {r.language}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          {/* Task 30 — authored examples for C / C++ (from the retired compiler apps) */}
          {examples.length > 0 && (
            <div className="relative flex-none">
              <select
                value=""
                onChange={(e) => pickExample(Number(e.target.value))}
                aria-label="Load an example"
                className="h-10 max-w-[168px] appearance-none rounded-lg border border-white/10 bg-[#0e1320] pr-6 pl-2.5 text-xs font-medium text-slate-100 focus:border-sky-400/60 focus:outline-none"
              >
                <option value="" disabled>
                  Examples…
                </option>
                {examples.map((ex, i) => (
                  <option key={ex.name} value={i} className="bg-[#161b28]">
                    {ex.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-1.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            </div>
          )}
          <span
            title={rtSource === 'offline' ? 'Built-in offline catalog (54 languages) — 47+ guaranteed' : `Live Piston catalog — ${runtimes?.length ?? '47+'} languages`}
            className="hidden flex-none items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[9.5px] font-semibold text-sky-300 md:flex"
          >
            {countChip}
          </span>
          {toolchain && (
            <span
              title="C / C++ compiles on this machine's REDSEC toolchain (rscc/rs++) — no cloud needed"
              className="hidden flex-none rounded bg-amber-400/10 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-300 lg:inline"
            >
              {toolchain}
            </span>
          )}

          {/* Task 31 — OS built-in compiler panel trigger */}
          <div className="relative flex-none">
            <TBtn
              active={tcOpen}
              title="Compilers built into this OS — probed live from the real machine"
              onClick={() => setTcOpen((v) => !v)}
              className="h-10"
            >
              <Wrench className="h-4 w-4" />
              <span className="hidden xl:inline">
                {tc ? `${tc.compilers.length} built-in` : 'compiler'}
              </span>
            </TBtn>

            {tcOpen && (
              <div className="absolute top-full right-0 z-40 mt-1.5 w-80 rounded-xl border border-white/10 bg-[#121826] p-3 shadow-2xl shadow-black/60">
                <div className="flex items-center gap-2 border-b border-white/10 pb-2">
                  <Wrench className="h-3.5 w-3.5 text-sky-400" />
                  <div className="flex-1 text-[11px] font-bold text-slate-100">Built-in compiler — this OS</div>
                  <button type="button" onClick={() => setTcOpen(false)} className="rounded p-1 text-slate-500 hover:bg-white/10 hover:text-slate-200" aria-label="Close compiler panel">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {!tc ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-[11px] text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> probing the machine…
                  </div>
                ) : (
                  <>
                    <div className="os-scroll max-h-64 space-y-1.5 overflow-y-auto py-2">
                      {tc.compilers.map((c) => (
                        <div key={c.id} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2 py-1.5">
                          <span className={`h-1.5 w-1.5 flex-none rounded-full ${c.kind === 'compiler' ? 'bg-amber-400' : 'bg-sky-400'}`} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[11px] font-semibold text-slate-200">{c.name}</div>
                            <div className="truncate text-[9px] text-slate-500">{c.languages.join(', ')}</div>
                          </div>
                          <span className="flex-none rounded bg-sky-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-sky-300">{c.version}</span>
                        </div>
                      ))}
                    </div>
                    <div className="border-t border-white/10 pt-2 text-[9px] leading-4 text-slate-500">
                      <span className="font-mono text-slate-400">
                        {tc.host.platform}/{tc.host.arch} · {tc.host.cpus} cores · {tc.host.memGB} GB
                      </span>
                      <br />
                      C, C++, Python, JS/TS, Java, Bash & Perl compile <span className="text-sky-400">on this machine</span> — everything else uses cloud engines (Wandbox → Piston).
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="ml-auto flex flex-none items-center gap-1.5">
            {/* Task 36 — live web preview for HTML (Run opens it too) */}
            {active === 'html' && (
              <TBtn active={previewOpen} onClick={() => setPreviewOpen((v) => !v)} title="Live preview — runs your web file for real, with Turn into… (photo / sound / media / game)" className="h-10">
                <Eye className="h-4 w-4" />
                <span className="hidden sm:inline">Preview</span>
              </TBtn>
            )}
            {/* stdin collapsible */}
            <TBtn
              active={stdinOpen}
              title="Standard input — lines piped to your program"
              onClick={() => setStdinOpen((v) => !v)}
              className="h-10"
            >
              {stdinOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">stdin</span>
            </TBtn>
            {/* Save → OS File Manager */}
            <TBtn onClick={() => void doSave()} title="Save code into File Manager ▸ Downloads (Ctrl+S)" className="h-10" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span className="hidden sm:inline">Save</span>
            </TBtn>
            {/* AI panel toggle */}
            <TBtn
              active={aiOpen}
              title="Toggle the built-in AI coding assistant"
              onClick={() => setAiOpen((v) => !v)}
              className="h-10"
            >
              <Sparkles className="h-4 w-4" />
              <span className="hidden sm:inline">AI</span>
            </TBtn>
            {/* RUN */}
            <button
              type="button"
              onClick={() => void doRun()}
              disabled={running}
              title="Compile & run (Ctrl+Enter)"
              className="flex h-10 min-w-[92px] items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 text-sm font-bold text-white shadow-lg shadow-sky-950/50 transition-all hover:bg-sky-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
              {running ? 'Running…' : 'Run'}
            </button>
          </div>
        </Toolbar>

        {/* ============ body ============ */}
        <div className="relative flex min-h-0 flex-1">
          {/* ---- left: Project tool window (JetBrains-style) ---- */}
          {projOpen && (
            <div className="absolute inset-y-0 left-0 z-20 flex w-[72%] max-w-[250px] flex-col border-r border-white/10 bg-[#0e1320] shadow-2xl md:static md:z-auto md:w-[220px] md:flex-none md:shadow-none">
              <div className="flex flex-none items-center gap-1.5 border-b border-white/10 px-2.5 py-2">
                <FolderTree className="h-3.5 w-3.5 text-sky-400" />
                <span className="flex-1 text-[9.5px] font-bold tracking-widest text-slate-400">PROJECT</span>
                <TBtn title="Close project panel" onClick={() => setProjOpen(false)} className="h-7 px-1.5">
                  <X className="h-3.5 w-3.5" />
                </TBtn>
              </div>

              <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
                {/* open editors */}
                <div className="px-1.5 pb-1 text-[9px] font-bold tracking-widest text-slate-600">OPEN EDITORS</div>
                {tabs.map((t) => (
                  <div
                    key={t}
                    role="button"
                    tabIndex={0}
                    onClick={() => switchTab(t)}
                    onKeyDown={(e) => e.key === 'Enter' && switchTab(t)}
                    className={`group flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] ${
                      t === active ? 'bg-sky-500/15 text-sky-200' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                    }`}
                  >
                    <FileCode2 className={`h-3 w-3 flex-none ${t === active ? 'text-sky-300' : 'text-slate-600'}`} />
                    <span className="min-w-0 flex-1 truncate font-mono">{names[t] || `main.${extFor(t)}`}</span>
                    <span className="flex-none rounded bg-white/5 px-1 text-[8.5px] uppercase text-slate-500">{t}</span>
                    <button
                      type="button"
                      title={`Close main.${extFor(t)}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        closeTab(t)
                      }}
                      className="hidden flex-none rounded p-0.5 text-slate-500 hover:bg-white/10 hover:text-rose-300 group-hover:block"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}

                {/* examples for the active language */}
                {examples.length > 0 && (
                  <>
                    <div className="px-1.5 pt-3 pb-1 text-[9px] font-bold tracking-widest text-slate-600">EXAMPLES — {active.toUpperCase()}</div>
                    {examples.map((ex, i) => (
                      <button
                        key={ex.name}
                        type="button"
                        onClick={() => pickExample(i)}
                        className="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[11px] text-slate-400 hover:bg-white/5 hover:text-slate-200"
                      >
                        <ListChecks className="h-3 w-3 flex-none text-amber-400/70" />
                        <span className="min-w-0 flex-1 truncate">{ex.name}</span>
                      </button>
                    ))}
                  </>
                )}

                {/* workspace files saved into the OS */}
                <div className="px-1.5 pt-3 pb-1 text-[9px] font-bold tracking-widest text-slate-600">WORKSPACE — DOWNLOADS</div>
                {projFiles.length === 0 ? (
                  <div className="px-2 pb-2 text-[10px] leading-4 text-slate-600">
                    Save your code (Save / Ctrl+S) and it appears here — files live in File Manager ▸ Downloads.
                  </div>
                ) : (
                  projFiles.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => void openWorkspaceFile(f)}
                      className="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[11px] text-slate-400 hover:bg-white/5 hover:text-slate-200"
                      title={`Open ${f.name} in the editor`}
                    >
                      <FileCode2 className="h-3 w-3 flex-none text-slate-600" />
                      <span className="min-w-0 flex-1 truncate font-mono">{f.name}</span>
                      {f.lang && <span className="flex-none rounded bg-white/5 px-1 text-[8.5px] uppercase text-slate-500">{f.lang}</span>}
                    </button>
                  ))
                )}
              </div>

              <div className="flex-none border-t border-white/10 px-3 py-1.5 text-[9px] leading-4 text-slate-600">
                VSCode engine (Monaco) · OS built-in compiler
              </div>
            </div>
          )}

          {/* ---- center: editor + stdin + bottom tool window ---- */}
          <div className="flex min-w-0 flex-1 flex-col">
            {/* editor file tabs (JetBrains-style, one session per language) */}
            <div className="flex flex-none items-stretch gap-0.5 overflow-x-auto border-b border-white/10 bg-[#0e1320] px-1.5 pt-1 os-scroll">
              {tabs.map((t) => {
                const isActive = t === active
                return (
                  <div
                    key={t}
                    role="tab"
                    aria-selected={isActive}
                    tabIndex={0}
                    onClick={() => switchTab(t)}
                    onKeyDown={(e) => e.key === 'Enter' && switchTab(t)}
                    className={`group flex min-w-[112px] cursor-pointer items-center gap-1.5 rounded-t-lg border-t-2 px-2.5 py-1.5 text-[11px] transition-colors ${
                      isActive
                        ? 'border-sky-400 bg-[#0c101a] text-slate-100'
                        : 'border-transparent bg-transparent text-slate-500 hover:bg-white/5 hover:text-slate-300'
                    }`}
                  >
                    <FileCode2 className={`h-3.5 w-3.5 flex-none ${isActive ? (t === 'c' || t === 'c++' ? 'text-amber-400' : 'text-sky-400') : 'text-slate-600'}`} />
                    <span className="min-w-0 flex-1 truncate font-mono">{names[t] || `main.${extFor(t)}`}</span>
                    {tabs.length > 0 && (
                      <button
                        type="button"
                        title={`Close main.${extFor(t)}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          closeTab(t)
                        }}
                        className="flex-none rounded p-0.5 text-slate-600 hover:bg-white/10 hover:text-rose-300"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )
              })}
              <div className="ml-auto hidden flex-none items-center pr-2 text-[9.5px] text-slate-600 sm:flex">
                Tab = 2 spaces · Ctrl+Enter = Run · Ctrl+S = Save
              </div>
            </div>

            {/* file strip */}
            <div className="flex flex-none items-center gap-2 border-b border-white/10 bg-[#121724] px-3 py-1.5">
              <FileCode2 className="h-3.5 w-3.5 flex-none text-sky-400/80" />
              <span className="font-mono text-[11px] text-slate-200">{fileName}</span>
              <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">{active}</span>
              {rtSource === 'offline' && (
                <span className="rounded bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300" title="Live catalog unreachable — built-in list shown">
                  offline catalog
                </span>
              )}
              <TBtn className="ml-auto h-7" title={`Download ${fileName} to your device`} onClick={doBrowserDownload}>
                <Download className="h-3.5 w-3.5" />
              </TBtn>
            </div>

            {/* THE VSCode ENGINE (Monaco) — falls back to the classic editor if the CDN is down */}
            <div className="min-h-[96px] flex-1">
              <CodeEditor
                language={active}
                value={code}
                onChange={setCode}
                onRun={() => void doRun()}
                onSave={() => void doSave()}
                onCursor={(line, col) => setCursor({ line, col })}
                onEditor={(ed, monaco) => {
                  editorRef.current = ed
                  monacoRef.current = monaco
                  applyMarkers(problems)
                }}
              />
            </div>

            {/* stdin collapsible box */}
            {stdinOpen && (
              <div className="flex flex-none flex-col border-t border-white/10 bg-[#0c101a]">
                <div className="px-3 pt-1.5 text-[9.5px] font-semibold uppercase tracking-wide text-slate-600">
                  stdin — piped to your program
                </div>
                <textarea
                  value={stdin}
                  onChange={(e) => setStdin(e.target.value)}
                  rows={2}
                  placeholder="Optional input… (each line = one read)"
                  aria-label="Program stdin"
                  className="resize-none bg-transparent px-3 pb-2 pt-1 font-mono text-[12px] leading-5 text-slate-200 outline-none placeholder:text-slate-600"
                />
              </div>
            )}

            {/* ============ bottom tool window (JetBrains-style, drag to resize) ============ */}
            {bottomOpen && (
              <div className="flex flex-none flex-col border-t border-white/10 bg-[#10141f]" style={{ height: bottomH }}>
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize the bottom panel — drag up or down"
                  title="Drag to resize · double-click to reset"
                  onPointerDown={onResizeStart}
                  onDoubleClick={() => setBottomH(236)}
                  className="h-1.5 flex-none cursor-row-resize bg-transparent transition-colors hover:bg-sky-400/30"
                />
                <div className="flex flex-none items-center gap-1 border-b border-white/10 bg-[#121724] px-2 py-1">
                  {(
                    [
                      ['problems', 'PROBLEMS'],
                      ['output', 'OUTPUT'],
                      ['compiler', 'COMPILER'],
                      ['result', 'RESULT'],
                    ] as Array<[OutTab, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={bottomTab === id}
                      onClick={() => setBottomTab(id)}
                      className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[10px] font-bold tracking-wide transition-colors ${
                        bottomTab === id ? 'bg-white/10 text-slate-100' : 'text-slate-500 hover:bg-white/5 hover:text-slate-300'
                      }`}
                    >
                      {id === 'problems' && <ListChecks className="h-3 w-3" />}
                      {label}
                      {id === 'problems' && errCount > 0 && (
                        <span className="rounded-full bg-rose-500/20 px-1.5 text-[9px] font-bold text-rose-300">{errCount}</span>
                      )}
                      {id === 'problems' && errCount === 0 && warnCount > 0 && (
                        <span className="rounded-full bg-amber-500/20 px-1.5 text-[9px] font-bold text-amber-300">{warnCount}</span>
                      )}
                      {id === 'output' && !!run?.stdout?.trim() && bottomTab !== 'output' && (
                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-sky-400" />
                      )}
                    </button>
                  ))}

                  <span className="ml-2 hidden items-center gap-1.5 md:flex">
                    {result?.engine && (
                      <span
                        className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-400"
                        title={
                          result.engine === 'local'
                            ? 'Compiled & executed by the OS built-in compiler on this machine'
                            : `Executed via the ${result.engine} cloud engine`
                        }
                      >
                        {result.engine === 'local' ? 'OS built-in' : result.engine}
                        {result.engineVersion ? ` · ${result.engineVersion}` : ''}
                      </span>
                    )}
                    {result?.time !== undefined && (
                      <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9.5px] tabular-nums text-slate-500">{result.time} ms</span>
                    )}
                  </span>

                  <TBtn
                    className="ml-auto h-8"
                    title="Clear output"
                    onClick={() => {
                      setResult(null)
                      setProblems([])
                      setRunErr('')
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </TBtn>
                  <TBtn className="h-8" title="Hide the bottom panel" onClick={() => setBottomOpen(false)}>
                    <ChevronDown className="h-3.5 w-3.5" />
                  </TBtn>
                </div>

                <div className="os-scroll min-h-0 flex-1 overflow-auto p-3">
                  {/* friendly error state */}
                  {runErr ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                      <div className="max-w-sm rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3">
                        <div className="text-xs font-semibold text-rose-300">Run failed</div>
                        <div className="mt-1 text-[11px] text-rose-200/80">{runErr}</div>
                      </div>
                      <TBtn onClick={() => void doRun()} disabled={running} className="h-9">
                        <Play className="h-3.5 w-3.5" /> Retry
                      </TBtn>
                    </div>
                  ) : bottomTab === 'problems' ? (
                    /* ---- PROBLEMS: clickable compiler diagnostics ---- */
                    problems.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
                        <span className="text-xl text-sky-400">✓</span>
                        <div className="text-xs font-medium text-slate-400">No problems have been detected</div>
                        <div className="text-[10.5px] text-slate-600">Compiler and runtime diagnostics for {fileName} will appear here.</div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <div className="pb-1 text-[9.5px] text-slate-600">Click a problem to jump to its line in the editor.</div>
                        {problems.map((p, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => jumpToProblem(p)}
                            title={p.raw}
                            className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/5"
                          >
                            <span className={`mt-0.5 flex-none font-mono text-[11px] font-bold ${p.sev === 'error' ? 'text-rose-400' : p.sev === 'warning' ? 'text-amber-400' : 'text-slate-500'}`}>
                              {p.sev === 'error' ? '✗' : p.sev === 'warning' ? '⚠' : 'ℹ'}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[11.5px] leading-4 text-slate-200">{p.msg}</span>
                              {p.raw !== p.msg && p.raw.length < 220 && (
                                <span className="mt-0.5 block truncate font-mono text-[9.5px] text-slate-600">{p.raw}</span>
                              )}
                            </span>
                            <span className="mt-0.5 flex-none font-mono text-[9.5px] text-slate-500">
                              Ln {p.line}, Col {p.col}
                            </span>
                          </button>
                        ))}
                      </div>
                    )
                  ) : bottomTab === 'output' ? (
                    /* ---- OUTPUT: the printed text, always front and centre ---- */
                    !run ? (
                      <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
                        <div className="text-3xl opacity-40">⚡</div>
                        <div className="text-xs font-medium text-slate-400">No output yet</div>
                        <div className="text-[10.5px] text-slate-600">Write some code and press Run — {active} output streams here.</div>
                      </div>
                    ) : (
                      <div>
                        <pre className="whitespace-pre-wrap font-mono text-[12px] leading-5 text-slate-200">{run.stdout || '(no stdout — the program printed nothing)'}</pre>
                        {run.stderr?.trim() && (
                          <div className="mt-2 rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-1.5 text-[10.5px] text-rose-200/90">
                            ⚠ The program also reported problems — open the PROBLEMS tab for the details.
                          </div>
                        )}
                      </div>
                    )
                  ) : bottomTab === 'compiler' ? (
                    /* ---- COMPILER: the raw toolchain output (KDevelop build view) ---- */
                    <div>
                      <div className="mb-1.5 flex items-center gap-2 text-[9.5px] font-bold tracking-wider text-slate-500">
                        {result?.engineVersion ? (
                          <span className="rounded bg-amber-400/10 px-1.5 py-0.5 font-mono text-amber-300">{result.engineVersion}</span>
                        ) : null}
                        <span>RAW DIAGNOSTIC OUTPUT</span>
                      </div>
                      {rawDiagnostic ? (
                        <pre className="whitespace-pre-wrap font-mono text-[12px] leading-5 text-rose-300">{rawDiagnostic}</pre>
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
                          <span className="text-xl text-sky-400">✓</span>
                          <div className="text-xs font-medium text-slate-400">
                            {result ? 'Compiled clean — no diagnostics' : 'Run the code to see compiler output'}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* ---- RESULT: exit code + signal + timing ---- */
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">Exit code</div>
                        <div className={`mt-1 font-mono text-lg font-bold ${run?.code === 0 ? 'text-sky-400' : 'text-rose-400'}`}>
                          {run?.code ?? '—'}
                          {run?.code === 0 && <span className="ml-1.5 text-[10px] font-semibold text-sky-500/80">success</span>}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">Signal</div>
                        <div className="mt-1 font-mono text-sm text-slate-300">{run?.signal || 'none'}</div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">Round-trip</div>
                        <div className="mt-1 font-mono text-sm text-slate-300">{result?.time ?? 0} ms</div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">Language</div>
                        <div className="mt-1 font-mono text-sm text-slate-300">{active}</div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">Compiler</div>
                        <div className="mt-1 truncate font-mono text-sm text-slate-300" title={result?.engineVersion}>
                          {result?.engineVersion || result?.engine || '—'}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">Compile stage</div>
                        <div className={`mt-1 text-sm font-medium ${hasCompile ? (result?.compile?.stderr?.trim() ? 'text-rose-400' : 'text-sky-400') : 'text-slate-500'}`}>
                          {hasCompile ? (result?.compile?.stderr?.trim() ? 'errors' : 'passed') : 'not needed'}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ---- right: AI chat side panel (docks ≥ sm, overlays mobile) ---- */}
          {aiOpen && (
            <div className="absolute inset-y-0 right-0 z-20 flex w-[88%] max-w-[360px] flex-col border-l border-white/10 bg-[#121724] shadow-2xl sm:static sm:z-auto sm:w-[340px] sm:flex-none sm:shadow-none">
              <div className="flex flex-none items-center gap-2 border-b border-white/10 px-3 py-2.5">
                <Sparkles className="h-4 w-4 flex-none text-fuchsia-300" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-100">OpenCode AI</div>
                  <div className="text-[9.5px] text-slate-500">coding assistant · knows your language</div>
                </div>
                <TBtn title="Close AI panel" onClick={() => setAiOpen(false)} className="h-9">
                  <X className="h-4 w-4" />
                </TBtn>
              </div>

              <div ref={chatBodyRef} className="os-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
                {aiMsgs.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-fuchsia-500/10">
                      <Sparkles className="h-7 w-7 text-fuchsia-300" />
                    </div>
                    <div className="text-xs font-semibold text-slate-300">Your coding copilot</div>
                    <div className="text-[10.5px] leading-4 text-slate-500">
                      Ask anything about {active} — bugs, ideas, whole programs. Code comes back in copyable blocks.
                    </div>
                  </div>
                ) : (
                  aiMsgs.map((m, i) => <ChatMessage key={i} msg={m} />)
                )}
                {aiBusy && <AiDots />}
                {aiErr && (
                  <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">{aiErr}</div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="flex flex-none flex-col gap-2 border-t border-white/10 p-2.5">
                <button
                  type="button"
                  onClick={explainMyCode}
                  disabled={!code.trim() || aiBusy}
                  title="Send the current editor content to the AI"
                  className="flex h-9 flex-none items-center justify-center gap-1.5 rounded-lg border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 text-[11px] font-semibold text-fuchsia-200 transition-colors hover:bg-fuchsia-500/20 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Explain my code
                </button>
                <div className="flex items-end gap-1.5">
                  <textarea
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        void sendAi(aiInput)
                      }
                    }}
                    rows={2}
                    placeholder={`Ask about ${active}…`}
                    aria-label="Message the AI assistant"
                    className="max-h-28 min-h-[44px] flex-1 resize-none rounded-lg border border-white/10 bg-[#0e1320] px-3 py-2.5 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-fuchsia-400/50"
                  />
                  <button
                    type="button"
                    onClick={() => void sendAi(aiInput)}
                    disabled={!aiInput.trim() || aiBusy}
                    title="Send message"
                    className="flex h-11 w-11 flex-none items-center justify-center rounded-lg bg-fuchsia-600 text-white transition-all hover:bg-fuchsia-500 active:scale-95 disabled:opacity-40"
                  >
                    {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ============ status bar (JetBrains-style) ============ */}
        <div className="flex h-7 flex-none items-center gap-3 border-t border-white/10 bg-[#121724] px-3 text-[9.5px] text-slate-500">
          <SquareTerminal className="h-3 w-3 text-sky-400/70" />
          <span className="font-mono text-slate-400">{fileName}</span>
          <span className="hidden tabular-nums sm:inline">
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span className="hidden sm:inline">{active}</span>
          {result?.engineVersion && (
            <span className="hidden font-mono text-sky-400/80 lg:inline" title="The compiler that produced the last run">
              {result.engineVersion}
            </span>
          )}
          <span className="ml-auto hidden md:inline">UTF-8</span>
          <span>Spaces: 2</span>
          <span className="text-sky-400/70">{runtimes ? `${runtimes.length} languages` : '47+ languages'}</span>
          {tc && tc.compilers.length > 0 && (
            <button
              type="button"
              onClick={() => setTcOpen(true)}
              className="hidden items-center gap-1 rounded bg-sky-500/10 px-1.5 py-0.5 text-sky-300 hover:bg-sky-500/20 lg:flex"
              title="Compilers built into this OS"
            >
              <Wrench className="h-2.5 w-2.5" />
              {tc.compilers.length} built-in
            </button>
          )}
          {rtErr && <span className="hidden text-amber-300/80 lg:inline" title={rtErr}>⚠ catalog</span>}
        </div>
      </AppShell>
      {previewOpen && (
        <PreviewOverlay
          preview={{
            srcdoc: buildPreview('html5', code).srcdoc,
            name: fileName,
            needsInternet: false,
          }}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </WifiGate>
  )
}

/* lowercase helper kept tiny (used once above) */
function lang_low(s: string): string {
  return s.toLowerCase()
}
