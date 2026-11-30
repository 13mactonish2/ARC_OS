// REDSEC 5.0 — Code Studio (HTML/CSS/JS live editor with preview + publish as app)
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Code2,
  Columns2,
  Download,
  Eye,
  FileCode2,
  FilePlus2,
  FolderOpen,
  PanelLeft,
  PanelRight,
  Play,
  Rocket,
  Save,
  Sparkles,
  TriangleAlert,
  X,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { AppShell, EmptyState, TBtn, Toolbar, fmtBytes, useClock } from './_shared'
import { fs } from '@/lib/os/fs'
import { useOS } from '@/lib/os/store'
import type { AppProps, FSNode } from '@/lib/os/types'

/* ---------------- editor docs & templates (module-level, pure) ---------------- */

type TabId = 'html' | 'css' | 'js'
type Doc = Record<TabId, string>

const TABS: { id: TabId; label: string }[] = [
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'js', label: 'JS' },
]

const LANDING: Doc = {
  html: `<main class="hero">
  <span class="badge">● REDSEC 6.0 — BlueStringRay</span>
  <h1>Hello from <em>Code Studio</em><br />on REDSEC 6.0</h1>
  <p>
    A tiny live-coding playground baked into your REDSEC-styled desktop.
    Edit the HTML, CSS and JS tabs — the preview keeps up.
  </p>
  <button id="cta">Clicked 0 times</button>
  <footer class="foot">built with Code Studio · runs fully offline</footer>
</main>`,
  css: `* { box-sizing: border-box; margin: 0; }
body {
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: radial-gradient(1200px 600px at 70% -10%, #2a0f14 0%, #0b0f19 55%, #070a12 100%);
  color: #e2e8f0;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
}
.hero { text-align: center; padding: 48px 24px; max-width: 640px; }
.badge {
  display: inline-block;
  font-size: 12px;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: #f87171;
  border: 1px solid rgba(248,113,113,.35);
  background: rgba(248,113,113,.08);
  padding: 6px 14px;
  border-radius: 999px;
  margin-bottom: 22px;
}
h1 { font-size: 42px; line-height: 1.15; font-weight: 800; letter-spacing: -.02em; }
h1 em { font-style: normal; color: #ef4444; }
p { margin: 18px auto 26px; color: #94a3b8; line-height: 1.6; max-width: 46ch; }
button {
  cursor: pointer;
  border: 0;
  border-radius: 12px;
  padding: 13px 26px;
  font-size: 15px;
  font-weight: 600;
  color: #fff;
  background: linear-gradient(135deg, #ef4444, #b91c1c);
  box-shadow: 0 10px 30px -10px rgba(239,68,68,.55);
  transition: transform .15s ease, box-shadow .15s ease;
}
button:hover { transform: translateY(-2px); box-shadow: 0 16px 34px -10px rgba(239,68,68,.7); }
.foot { margin-top: 30px; font-size: 12px; color: #475569; }`,
  js: `const btn = document.getElementById('cta');
let clicks = 0;
btn.addEventListener('click', function () {
  clicks += 1;
  btn.textContent = 'Clicked ' + clicks + (clicks === 1 ? ' time' : ' times');
  if (clicks === 5) btn.textContent = '5 clicks — Velikan approved ✓';
});
console.log('Code Studio preview booted on REDSEC 6.0');`,
}

const BLANK: Doc = {
  html: `<h1>Untitled page</h1>
<p>Start building something great.</p>`,
  css: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #0b0f19;
  color: #e2e8f0;
  font-family: system-ui, sans-serif;
}`,
  js: `// your script runs after the HTML above`,
}

const CANVAS: Doc = {
  html: `<canvas id="stage"></canvas>
<div class="hint">move your mouse — particles follow</div>`,
  css: `html, body { margin: 0; height: 100%; overflow: hidden; background: #07090f; }
canvas { display: block; width: 100%; height: 100%; }
.hint {
  position: fixed;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  font: 12px system-ui, sans-serif;
  letter-spacing: .08em;
  color: #64748b;
  background: rgba(11,15,25,.7);
  border: 1px solid rgba(148,163,184,.15);
  padding: 6px 14px;
  border-radius: 999px;
}`,
  js: `const cv = document.getElementById('stage');
const ctx = cv.getContext('2d');
let w, h;
function fit() { w = cv.width = innerWidth; h = cv.height = innerHeight; }
fit();
addEventListener('resize', fit);

const P = [];
const COLORS = ['#ef4444', '#f97316', '#fbbf24', '#f87171'];
for (let i = 0; i < 90; i++) {
  P.push({
    x: Math.random() * innerWidth,
    y: Math.random() * innerHeight,
    vx: (Math.random() - 0.5) * 2.2,
    vy: (Math.random() - 0.5) * 2.2,
    r: 1 + Math.random() * 2.4,
    c: COLORS[i % COLORS.length]
  });
}
const m = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener('pointermove', function (e) { m.x = e.clientX; m.y = e.clientY; });

function tick() {
  ctx.fillStyle = 'rgba(7,9,15,.28)';
  ctx.fillRect(0, 0, w, h);
  for (const p of P) {
    const dx = m.x - p.x, dy = m.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 160) { p.vx += (dx / d) * 0.06; p.vy += (dy / d) * 0.06; }
    p.vx *= 0.985; p.vy *= 0.985;
    p.x += p.vx; p.y += p.vy;
    if (p.x < 0 || p.x > w) p.vx *= -1;
    if (p.y < 0 || p.y > h) p.vy *= -1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, 7);
    ctx.fillStyle = p.c;
    ctx.fill();
  }
  requestAnimationFrame(tick);
}
tick();`,
}

const CONSOLE: Doc = {
  html: `<div class="wrap">
  <h1>Console demo</h1>
  <p>console.log is patched to print right here — click the button.</p>
  <button id="go">Run demo code</button>
  <pre id="out" class="term"></pre>
</div>`,
  css: `body {
  margin: 0;
  min-height: 100vh;
  background: #0b0f19;
  color: #e2e8f0;
  font-family: ui-monospace, "Cascadia Code", Menlo, monospace;
}
.wrap { max-width: 640px; margin: 0 auto; padding: 40px 20px; }
h1 { font-size: 24px; color: #f87171; }
p { color: #94a3b8; font-family: system-ui, sans-serif; }
button {
  margin: 16px 0;
  cursor: pointer;
  border: 0;
  border-radius: 10px;
  padding: 11px 20px;
  font-weight: 600;
  color: #fff;
  background: linear-gradient(135deg, #ef4444, #b91c1c);
}
.term {
  min-height: 220px;
  margin-top: 8px;
  padding: 14px 16px;
  font-size: 13px;
  line-height: 1.55;
  background: #060810;
  border: 1px solid rgba(148,163,184,.14);
  border-radius: 12px;
  white-space: pre-wrap;
  color: #86efac;
}`,
  js: `const out = document.getElementById('out');
const realLog = console.log.bind(console);
console.log = function (...args) {
  const line = args.map(function (a) {
    if (typeof a === 'object') { try { return JSON.stringify(a); } catch (e) { return String(a); } }
    return String(a);
  }).join(' ');
  const div = document.createElement('div');
  div.textContent = '» ' + line;
  out.appendChild(div);
  realLog(line);
};
function primes(n) {
  const res = [];
  for (let i = 2; i <= n; i++) {
    let ok = true;
    for (let d = 2; d * d <= i; d++) if (i % d === 0) { ok = false; break; }
    if (ok) res.push(i);
  }
  return res;
}
document.getElementById('go').addEventListener('click', function () {
  console.log('REDSEC 6.0 · Code Studio console demo');
  console.log('primes:', primes(30));
  console.log({ os: 'REDSEC', version: '5.0', shield: 'active' });
  console.log('done ✓');
});
console.log('Ready — press "Run demo code".');`,
}

const TEMPLATES: { id: string; label: string; name: string; docs: Doc }[] = [
  { id: 'landing', label: 'Landing page', name: 'hello-redsec', docs: LANDING },
  { id: 'blank', label: 'Blank', name: 'untitled', docs: BLANK },
  { id: 'canvas', label: 'Canvas animation', name: 'canvas-particles', docs: CANVAS },
  { id: 'console', label: 'Console demo', name: 'console-demo', docs: CONSOLE },
]

const VIEW_MODES: { id: 'code' | 'split' | 'preview'; icon: LucideIcon; label: string }[] = [
  { id: 'code', icon: PanelLeft, label: 'Editor only' },
  { id: 'split', icon: Columns2, label: 'Split view' },
  { id: 'preview', icon: PanelRight, label: 'Full preview' },
]

/* ---------------- doc composition (error-proof, escapes </script>) ---------------- */

/* Task 36 — the OS export bridge. Injected as the FIRST script of the live
   preview so it wraps AudioContext before user code runs. It lets the OS turn
   the running web page into REAL files: photo (PNG snapshot), sound (WAV of
   everything the page plays), media (WebM clip of the biggest canvas) and
   games (packaged parent-side as a playable standalone .html). */
const OS_EXPORT_BRIDGE = `
(function () {
  if (window.__osBridge) return
  window.__osBridge = true
  var post = function (m) { try { parent.postMessage(m, '*') } catch (e) {} }
  var b64toBlob = function (b64, mime) {
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n)
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i)
    return new Blob([u], { type: mime })
  }

  /* ---------- sound: tap every AudioContext graph ---------- */
  var chunks = [], capturing = false, sampleRate = 48000, tapped = new WeakSet(), tappedCtxs = []
  function tap(ctx) {
    if (!ctx || !ctx.createScriptProcessor || tapped.has(ctx)) return
    try {
      tapped.add(ctx)
      tappedCtxs.push(ctx)
      sampleRate = ctx.sampleRate || 48000
      try { if (ctx.state === 'suspended') ctx.resume() } catch (e) {}
      var sp = ctx.createScriptProcessor(4096, 2, 2)
      sp.onaudioprocess = function (ev) {
        if (!capturing) return
        var l = ev.inputBuffer.getChannelData(0)
        var r = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : l
        var mono = new Float32Array(l.length)
        for (var i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2
        if (chunks.length < 6000) chunks.push(mono) /* ~8 min cap */
      }
      /* silent keep-alive: the processor is only pulled while it reaches the destination */
      var sink = ctx.createGain(); sink.gain.value = 0
      sp.connect(sink); sink.connect(ctx.destination)
      /* every node that routes into the speakers also feeds the tap */
      var conn = AudioNode.prototype.connect
      AudioNode.prototype.connect = function (target) {
        var ret = conn.apply(this, arguments)
        try { if (target === ctx.destination && this !== sink && this !== sp) conn.call(this, sp) } catch (e) {}
        return ret
      }
    } catch (e) {}
  }
  var RealAC = window.AudioContext || window.webkitAudioContext
  if (RealAC) {
    var Wrapped = function () { var c = new (Function.prototype.bind.apply(RealAC, [null].concat(Array.prototype.slice.call(arguments))))(); try { tap(c) } catch (e) {} return c }
    Wrapped.prototype = RealAC.prototype
    window.AudioContext = Wrapped
    if (window.webkitAudioContext) window.webkitAudioContext = Wrapped
  }
  function encodeWAV(list, rate) {
    var total = 0; list.forEach(function (c) { total += c.length })
    var buf = new ArrayBuffer(44 + total * 2), v = new DataView(buf)
    var w = function (o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
    w(0, 'RIFF'); v.setUint32(4, 36 + total * 2, true); w(8, 'WAVE'); w(12, 'fmt ')
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
    w(36, 'data'); v.setUint32(40, total * 2, true)
    var off = 44
    list.forEach(function (c) { for (var i = 0; i < c.length; i++, off += 2) { var s = Math.max(-1, Math.min(1, c[i])); v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true) } })
    return new Blob([buf], { type: 'audio/wav' })
  }

  /* ---------- photo: biggest canvas, else a DOM snapshot ---------- */
  function biggestCanvas() {
    var best = null, area = 0
    document.querySelectorAll('canvas').forEach(function (c) {
      var a = (c.width || 0) * (c.height || 0)
      if (a > area && c.width > 8 && c.height > 8) { area = a; best = c }
    })
    return best
  }
  function domSnapshot(cb) {
    try {
      var clone = document.documentElement.cloneNode(true)
      clone.querySelectorAll('script,noscript,iframe').forEach(function (n) { n.remove() })
      var src = document.documentElement
      var walk = function (a, b) {
        try {
          var cs = getComputedStyle(b)
          var css = ''
          for (var i = 0; i < cs.length; i++) { var p = cs[i]; if (p !== 'width' && p !== 'height') css += p + ':' + cs.getPropertyValue(p) + ';' }
          a.setAttribute('style', css)
        } catch (e) {}
        var ac = a.children, bc = b.children
        for (var k = 0; k < ac.length && k < bc.length; k++) walk(ac[k], bc[k])
      }
      walk(clone, src)
      var xhtml = new XMLSerializer().serializeToString(clone)
      var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + Math.max(document.body.scrollWidth, 320) + '" height="' + Math.max(document.body.scrollHeight, 240) + '"><foreignObject width="100%" height="100%">' + xhtml.replace(/^\\s*<[?]xml[^>]*\\?>/, '') + '</foreignObject></svg>'
      var img = new Image()
      img.onload = function () {
        var c = document.createElement('canvas')
        c.width = img.width || 800; c.height = img.height || 600
        var g = c.getContext('2d')
        g.fillStyle = getComputedStyle(document.body).backgroundColor || '#ffffff'
        g.fillRect(0, 0, c.width, c.height)
        g.drawImage(img, 0, 0)
        try { cb(null, c.toDataURL('image/png')) } catch (e) { cb(e) }
      }
      img.onerror = function () { cb(new Error('snapshot failed')) }
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    } catch (e) { cb(e) }
  }

  /* ---------- media: record the biggest canvas as WebM ---------- */
  var recorder = null, recChunks = []
  function startMedia() {
    var c = biggestCanvas()
    if (!c || !c.captureStream) { post({ __osFileErr: { op: 'media', msg: 'No canvas found — a game or animation with a <canvas> is needed for a video clip' } }); return false }
    try {
      var stream = c.captureStream(30)
      var mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].filter(function (m) { return window.MediaRecorder && MediaRecorder.isTypeSupported(m) })[0]
      if (!mime) { post({ __osFileErr: { op: 'media', msg: 'MediaRecorder is not available in this browser' } }); return false }
      recChunks = []
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) recChunks.push(e.data) }
      recorder.onstop = function () {
        var blob = new Blob(recChunks, { type: 'video/webm' })
        blobToB64(blob, function (b64) { post({ __osFile: { kind: 'media', mime: 'video/webm', ext: 'webm', b64: b64 } }) })
      }
      recorder.start(250)
      return true
    } catch (e) { post({ __osFileErr: { op: 'media', msg: String(e && e.message || e) } }); return false }
  }
  function stopMedia() { try { recorder && recorder.state !== 'inactive' && recorder.stop() } catch (e) {} }

  function blobToB64(blob, cb) {
    var fr = new FileReader()
    fr.onload = function () { cb(String(fr.result).split(',')[1] || '') }
    fr.onerror = function () { cb('') }
    fr.readAsDataURL(blob)
  }

  /* ---------- command pump ---------- */
  window.addEventListener('message', function (ev) {
    var d = ev && ev.data
    if (!d || !d.__osExport) return
    try {
      if (d.__osExport === 'photo') {
        var c = biggestCanvas()
        if (c) {
          try { var png = c.toDataURL('image/png'); post({ __osFile: { kind: 'photo', mime: 'image/png', ext: 'png', b64: png.split(',')[1] } }); return } catch (e) {}
        }
        domSnapshot(function (err, dataUrl) {
          if (err || !dataUrl) post({ __osFileErr: { op: 'photo', msg: 'Could not snapshot the page — it may use cross-origin assets' } })
          else post({ __osFile: { kind: 'photo', mime: 'image/png', ext: 'png', b64: dataUrl.split(',')[1] } })
        })
      } else if (d.__osExport === 'sound-start') {
        chunks = []; capturing = true
        /* autoplay policy: a suspended context never fires onaudioprocess */
        tappedCtxs.forEach(function (c) { try { if (c.state === 'suspended') c.resume() } catch (e) {} })
        post({ __osNote: { msg: 'Recording everything this page plays — click stop when done' } })
      } else if (d.__osExport === 'sound-stop') {
        capturing = false
        if (!chunks.length) { post({ __osFileErr: { op: 'sound', msg: 'No audio captured — the page did not play any sound (click something in the page first)' } }); return }
        var blob = encodeWAV(chunks, sampleRate)
        chunks = []
        blobToB64(blob, function (b64) { post({ __osFile: { kind: 'sound', mime: 'audio/wav', ext: 'wav', b64: b64 } }) })
      } else if (d.__osExport === 'media-start') {
        startMedia()
      } else if (d.__osExport === 'media-stop') {
        stopMedia()
      }
    } catch (e) { post({ __osFileErr: { op: String(d.__osExport || ''), msg: String(e && e.message || e) } }) }
  })
})()
`

function composeDoc(d: Doc, withBridge = false): string {
  // escape any closing script tag inside user JS so the host document can't end early
  const js = d.js.replace(/<\\/script/gi, '<\\\\/script')
  const bridge = withBridge ? `<script>${OS_EXPORT_BRIDGE}<\\/script>` : ''
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${bridge}<style>${d.css}</style></head><body>${d.html}<script>${js}<\\/script></body></html>`
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'))
}

/** standalone combined page used by Save / Publish (pretty-printed, titled) */
function buildPage(title: string, d: Doc): string {
  const js = d.js.replace(/<\\/script/gi, '<\\\\/script')
  return [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    '<style>',
    d.css,
    '</style>',
    '</head>',
    '<body>',
    d.html,
    '<script>',
    js,
    '<\\/script>',
    '</body>',
    '</html>',
  ].join('\\n')
}

function safeBuild(d: Doc): { doc: string; err: string | null } {
  try {
    return { doc: composeDoc(d, true), err: null }
  } catch (e) {
    return { doc: '', err: e instanceof Error ? e.message : String(e) }
  }
}

function sanitizeName(raw: string): string {
  return (
    raw
      .replace(/\\.html?$/i, '')
      .replace(/[\\\\/:*?"<>|]+/g, '')
      .trim() || 'untitled'
  )
}

/* ---------------- the app ---------------- */

export default function CodeStudioApp({ winId, args }: AppProps) {
  /* args: preload an html string when opened with one (integration hook) — read once at mount */
  const argHtml = typeof args?.html === 'string' ? (args.html as string) : null
  const [docs, setDocs] = useState<Doc>(() => (argHtml ? { html: argHtml, css: '', js: '' } : { ...LANDING }))
  const [tab, setTab] = useState<TabId>('html')
  const [name, setName] = useState(argHtml ? 'imported' : 'hello-redsec')
  const [auto, setAuto] = useState(true)
  const [preview, setPreview] = useState<{ doc: string; err: string | null }>(() =>
    safeBuild(argHtml ? { html: argHtml, css: '', js: '' } : LANDING)
  )
  const [mode, setMode] = useState<'code' | 'split' | 'preview'>('split')
  const [pct, setPct] = useState(50)
  const [openOpen, setOpenOpen] = useState(false)
  const [docFiles, setDocFiles] = useState<FSNode[]>([])
  const [pubOpen, setPubOpen] = useState(false)
  const [pubName, setPubName] = useState('')
  const [tpl, setTpl] = useState('')
  const splitRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const clock = useClock()

  /* ---------- Task 36: turn this web code into REAL files ---------- */
  const [exportOpen, setExportOpen] = useState(false)
  const [recKind, setRecKind] = useState<'sound' | 'media' | null>(null)
  const [recSecs, setRecSecs] = useState(0)

  /* live seconds counter while recording */
  useEffect(() => {
    if (!recKind) return
    const t0 = Date.now()
    const reset = window.setTimeout(() => setRecSecs(0), 0)
    const iv = setInterval(() => setRecSecs(Math.floor((Date.now() - t0) / 1000)), 500)
    return () => {
      clearTimeout(reset)
      clearInterval(iv)
    }
  }, [recKind])

  const sendExport = useCallback((op: string) => {
    frameRef.current?.contentWindow?.postMessage({ __osExport: op }, '*')
  }, [])

  const saveExported = useCallback(
    async (kind: 'photo' | 'sound' | 'media', mime: string, ext: string, b64: string) => {
      try {
        const bin = atob(b64)
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
        const blob = new Blob([bytes], { type: mime })
        const base = sanitizeName(name)
        const root = kind === 'photo' ? 'photos' : kind === 'sound' ? 'music' : 'videos'
        const label = kind === 'photo' ? 'Photos' : kind === 'sound' ? 'Music' : 'Videos'
        const suffix = kind === 'photo' ? 'snapshot' : kind === 'sound' ? 'sound' : 'clip'
        const node = await fs.addFile(root, `${base}-${suffix}.${ext}`, { blob, mime, size: blob.size, meta: { kind, app: 'codestudio', exportedFrom: `${base}.html` } })
        useOS.getState().notify({ title: `Web code turned into a real ${kind} 📦`, body: `${node.name} → File Manager ▸ ${label}`, kind: 'success', emoji: kind === 'photo' ? '📸' : kind === 'sound' ? '🔊' : '🎬', app: 'filemanager' })
      } catch {
        useOS.getState().notify({ title: 'Export failed', body: 'Could not save the file', kind: 'error' })
      }
    },
    [name]
  )

  /* receive files back from the preview bridge */
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { __osFile?: { kind: 'photo' | 'sound' | 'media'; mime: string; ext: string; b64: string }; __osFileErr?: { op: string; msg: string }; __osNote?: { msg: string } } | null
      if (!d || typeof d !== 'object') return
      if (d.__osFile) {
        const f = d.__osFile
        setRecKind(null)
        void saveExported(f.kind, f.mime, f.ext, f.b64)
      } else if (d.__osFileErr) {
        setRecKind(null)
        useOS.getState().notify({ title: 'Export failed', body: d.__osFileErr.msg, kind: 'error' })
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [saveExported])

  const takePhoto = useCallback(() => {
    setExportOpen(false)
    sendExport('photo')
    useOS.getState().notify({ title: 'Capturing photo…', body: 'Snapshotting the running page', kind: 'info', emoji: '📸' })
  }, [sendExport])

  const toggleSound = useCallback(() => {
    if (recKind === 'sound') {
      sendExport('sound-stop')
      useOS.getState().notify({ title: 'Encoding sound…', body: `${recSecs}s of page audio → WAV`, kind: 'info', emoji: '🔊' })
    } else {
      setRecKind('sound')
      setExportOpen(false)
      sendExport('sound-start')
      useOS.getState().notify({ title: 'Recording sound — play something in the page', body: 'Click the pulsing button again to stop & save the WAV', kind: 'info', emoji: '🔊' })
    }
  }, [recKind, recSecs, sendExport])

  const toggleMedia = useCallback(() => {
    if (recKind === 'media') {
      sendExport('media-stop')
    } else {
      setRecKind('media')
      setExportOpen(false)
      sendExport('media-start')
      useOS.getState().notify({ title: 'Recording clip…', body: '8-second WebM of the canvas — auto-stops', kind: 'info', emoji: '🎬' })
      window.setTimeout(() => {
        setRecKind((k) => {
          if (k === 'media') {
            sendExport('media-stop')
            return null
          }
          return k
        })
      }, 8000)
    }
  }, [recKind, sendExport])

  const exportGame = useCallback(async () => {
    setExportOpen(false)
    try {
      const base = sanitizeName(name)
      const combined = buildPage(base, docs)
      const blob = new Blob([combined], { type: 'text/html' })
      const node = await fs.addFile('documents', `${base}-game.html`, { blob, mime: 'text/html', size: blob.size, meta: { kind: 'game', app: 'codestudio', text: combined } })
      useOS.getState().notify({ title: 'Web code turned into a playable game 🎮', body: `${node.name} → File Manager ▸ Documents — open it to play`, kind: 'success', emoji: '🎮', app: 'filemanager' })
    } catch {
      useOS.getState().notify({ title: 'Export failed', kind: 'error' })
    }
  }, [docs, name])

  /* ---------- run ---------- */
  const runNow = useCallback(() => setPreview(safeBuild(docs)), [docs])

  /* auto-run: debounced 800 ms while typing — paused while a sound/media capture is running so the recording never dies mid-take */
  useEffect(() => {
    if (!auto || recKind) return
    const t = setTimeout(() => setPreview(safeBuild(docs)), 800)
    return () => clearTimeout(t)
  }, [docs, auto, recKind])

  /* ---------- templates / new ---------- */
  const applyTemplate = useCallback((id: string) => {
    const t = TEMPLATES.find((x) => x.id === id)
    setTpl('')
    if (!t) return
    const d = { ...t.docs }
    setDocs(d)
    setName(t.name)
    setTab('html')
    setPreview(safeBuild(d))
  }, [])

  const newDoc = useCallback(() => {
    const t = TEMPLATES.find((x) => x.id === 'blank')
    const d: Doc = t ? { ...t.docs } : { html: '', css: '', js: '' }
    setDocs(d)
    setName(t ? t.name : 'untitled')
    setTab('html')
    setPreview(safeBuild(d))
    setOpenOpen(false)
  }, [])

  /* ---------- open ---------- */
  const openPanel = useCallback(() => {
    try {
      setDocFiles(fs.children('documents').filter((n) => n.kind === 'file' && /\\.html?$/i.test(n.name)))
    } catch {
      setDocFiles([])
    }
    setPubOpen(false)
    setOpenOpen(true)
  }, [])

  const openFile = useCallback(async (node: FSNode) => {
    try {
      const text = await fs.readText(node)
      const d: Doc = { html: text, css: '', js: '' } // single combined file → HTML tab, CSS/JS empty
      setDocs(d)
      setName(sanitizeName(node.name))
      setTab('html')
      setPreview(safeBuild(d))
      setOpenOpen(false)
      useOS.getState().notify({ title: 'Opened from Documents', body: node.name, kind: 'info', emoji: '📂' })
    } catch {
      useOS.getState().notify({ title: 'Could not open file', kind: 'error' })
    }
  }, [])

  /* ---------- save ---------- */
  const saveFile = useCallback(async () => {
    const base = sanitizeName(name)
    try {
      const combined = buildPage(base, docs)
      const node = await fs.addFile('documents', `${base}.html`, {
        blob: new Blob([combined], { type: 'text/html' }),
        mime: 'text/html',
        meta: { kind: 'html', app: 'codestudio', text: combined },
      })
      setName(base)
      useOS.getState().notify({ title: 'Saved to Documents', body: node.name, kind: 'success', emoji: '💾' })
    } catch {
      useOS.getState().notify({ title: 'Save failed', kind: 'error' })
    }
  }, [docs, name])

  /* ---------- publish as app ---------- */
  const publish = useCallback(() => {
    const appName = pubName.trim()
    if (!appName) {
      useOS.getState().notify({ title: 'Give your app a name first', kind: 'warn', emoji: '🚀' })
      return
    }
    try {
      const combined = buildPage(appName, docs)
      const app = {
        id: `cs_${Date.now().toString(36)}`,
        name: appName,
        kind: 'html' as const,
        html: combined,
        installedAt: Date.now(),
        status: 'installed' as const,
        category: 'Developer',
        publisher: 'Code Studio',
        version: '1.0.0',
        description: 'Built with Code Studio on REDSEC 6.0',
      }
      const os = useOS.getState()
      os.installApp(app)
      os.installDesktopApp(app) // same two-step the App Store uses → the icon lands on the desktop
      os.notify({ title: 'Published — find it on your desktop 🚀', body: appName, kind: 'success', emoji: '🚀' })
      setPubOpen(false)
    } catch {
      useOS.getState().notify({ title: 'Publish failed', kind: 'error' })
    }
  }, [docs, pubName])

  /* ---------- editor helpers ---------- */
  const onEditorKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      runNow()
      return
    }
    if (e.key !== 'Tab') return
    e.preventDefault()
    const ta = e.currentTarget
    const s = ta.selectionStart
    const en = ta.selectionEnd
    const next = ta.value.slice(0, s) + '  ' + ta.value.slice(en)
    setDocs((d) => ({ ...d, [tab]: next }))
    requestAnimationFrame(() => {
      ta.selectionStart = s + 2
      ta.selectionEnd = s + 2
    })
  }

  /* ---------- split drag ---------- */
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const move = (ev: PointerEvent) => {
      const r = splitRef.current?.getBoundingClientRect()
      if (!r || r.width === 0) return
      const p = ((ev.clientX - r.left) / r.width) * 100
      setPct(Math.min(80, Math.max(20, p)))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /* ---------- status ---------- */
  const stats = useMemo(() => {
    const lines = docs[tab].split('\\n').length
    let size = 0
    try {
      size = new TextEncoder().encode(composeDoc(docs)).length
    } catch {
      size = 0
    }
    return { lines, size }
  }, [docs, tab])

  const tabLabel = TABS.find((t) => t.id === tab)?.label || tab.toUpperCase()

  return (
    <AppShell className="relative">
      {/* ---------- toolbar ---------- */}
      <Toolbar className="flex-wrap">
        <TBtn onClick={newDoc} title="New document">
          <FilePlus2 className="h-4 w-4" /> New
        </TBtn>
        <TBtn onClick={openPanel} title="Open *.html from Documents">
          <FolderOpen className="h-4 w-4" /> Open
        </TBtn>
        <TBtn onClick={() => void saveFile()} title="Save the combined page into Documents">
          <Save className="h-4 w-4" /> Save
        </TBtn>
        <div className="mx-1 h-5 w-px bg-white/10" />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="File name"
          title="File name (used by Save and pre-fills Publish)"
          className="h-8 w-36 rounded-md border border-white/10 bg-black/30 px-2 font-mono text-xs text-slate-100 outline-none focus:border-red-500/50"
        />
        <div className="mx-1 h-5 w-px bg-white/10" />
        <TBtn onClick={runNow} title="Run (Ctrl+Enter)" className="!bg-red-600/25 !text-red-200 hover:!bg-red-600/40">
          <Play className="h-4 w-4" /> Run
        </TBtn>
        <TBtn onClick={() => setAuto((a) => !a)} active={auto} title="Auto-run while typing (800 ms debounce)">
          <Zap className="h-4 w-4" /> Auto
        </TBtn>
        <label
          className="flex h-8 items-center gap-1.5 rounded-md bg-white/5 px-2 text-xs text-slate-400 hover:bg-white/12"
          title="Fill the three editors with a starter template"
        >
          <Sparkles className="h-3.5 w-3.5 text-red-400" />
          <select
            value={tpl}
            onChange={(e) => applyTemplate(e.target.value)}
            aria-label="Templates"
            className="cursor-pointer bg-transparent pr-1 text-xs text-slate-200 outline-none [&>option]:bg-[#161b28] [&>option]:text-slate-200"
          >
            <option value="">Templates…</option>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex items-center gap-1.5">
          <span
            className="rounded-md bg-black/30 px-2 py-1 font-mono text-[10px] text-slate-400"
            title="Active tab · lines · preview document size"
          >
            {tabLabel} · {stats.lines} lines · {fmtBytes(stats.size)}
          </span>
          <div className="flex h-8 items-center gap-0.5 rounded-md bg-white/5 p-0.5">
            {VIEW_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.label}
                aria-label={m.label}
                onClick={() => setMode(m.id)}
                className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${
                  mode === m.id ? 'bg-red-600/70 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <m.icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
          <TBtn
            onClick={() => {
              setOpenOpen(false)
              setExportOpen((p) => !p)
            }}
            active={exportOpen || !!recKind}
            title="Turn this web code into real files — photo, sound, media or a playable game"
          >
            <Download className="h-4 w-4" /> Turn into…
          </TBtn>
          {recKind && (
            <button
              type="button"
              onClick={recKind === 'sound' ? toggleSound : toggleMedia}
              title={recKind === 'sound' ? 'Stop & save the WAV' : 'Stop the clip now'}
              className="flex h-8 items-center gap-1.5 rounded-md bg-rose-600/85 px-2.5 text-xs font-bold text-white transition-colors hover:bg-rose-500"
            >
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
              </span>
              {recKind === 'sound' ? 'SND' : 'CLIP'} {String(recSecs).padStart(2, '0')}s
            </button>
          )}
          <TBtn
            onClick={() => {
              setPubName(sanitizeName(name))
              setOpenOpen(false)
              setPubOpen((p) => !p)
            }}
            title="Publish this page as an installed desktop app"
            className="!bg-red-600/80 !text-white hover:!bg-red-500"
          >
            <Rocket className="h-4 w-4" /> Publish as App
          </TBtn>
        </div>
      </Toolbar>

      {/* ---------- publish bar ---------- */}
      {pubOpen && (
        <div className="flex flex-none flex-wrap items-center gap-2 border-b border-white/10 bg-[#1a1216] px-3 py-2">
          <Rocket className="h-4 w-4 text-red-400" />
          <span className="text-xs font-medium text-slate-200">Publish as App</span>
          <input
            value={pubName}
            onChange={(e) => setPubName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') publish()
            }}
            placeholder="App name"
            aria-label="App name"
            autoFocus
            className="h-7 w-44 rounded-md border border-white/10 bg-black/40 px-2 text-xs text-slate-100 outline-none focus:border-red-500/60"
          />
          <button
            type="button"
            onClick={publish}
            className="h-7 rounded-md bg-red-600 px-3 text-xs font-medium text-white transition-colors hover:bg-red-500"
          >
            Publish
          </button>
          <span className="text-[10px] text-slate-500">Installs a desktop app that runs your page offline</span>
          <button
            type="button"
            onClick={() => setPubOpen(false)}
            aria-label="Close publish bar"
            className="ml-auto rounded p-1 text-slate-500 hover:bg-white/10 hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ---------- turn-into panel (export dropdown) ---------- */}
      {exportOpen && (
        <>
          <div className="absolute inset-0 z-10" onClick={() => setExportOpen(false)} />
          <div className="absolute right-3 top-14 z-20 w-96 overflow-hidden rounded-xl border border-white/10 bg-[#161b28] shadow-2xl shadow-black/60">
            <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
              <Download className="h-4 w-4 text-red-400" />
              <span className="text-xs font-semibold text-slate-100">Turn this web code into a real file</span>
              <button type="button" onClick={() => setExportOpen(false)} aria-label="Close export panel" className="ml-auto rounded p-1 text-slate-500 hover:bg-white/10 hover:text-slate-200">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="p-1.5">
              <button
                type="button"
                onClick={takePhoto}
                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/5"
              >
                <span className="mt-0.5 text-base">📸</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-slate-200">Photo — PNG snapshot</span>
                  <span className="mt-0.5 block text-[10.5px] leading-relaxed text-slate-500">Captures the running page (canvas art, drawings, visualizations) as a real image → Photos</span>
                </span>
              </button>
              <button
                type="button"
                onClick={toggleSound}
                className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${recKind === 'sound' ? 'bg-rose-500/15' : 'hover:bg-white/5'}`}
              >
                <span className="mt-0.5 text-base">🔊</span>
                <span className="min-w-0 flex-1">
                  <span className={`flex items-center gap-1.5 text-xs font-semibold ${recKind === 'sound' ? 'text-rose-300' : 'text-slate-200'}`}>
                    {recKind === 'sound' ? `Recording… ${recSecs}s — click to stop` : 'Sound — WAV of the page audio'}
                    {recKind === 'sound' && <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-rose-400" /></span>}
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-relaxed text-slate-500">Records everything the page plays (synths, music, SFX) as a real WAV → Music</span>
                </span>
              </button>
              <button
                type="button"
                onClick={toggleMedia}
                className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${recKind === 'media' ? 'bg-rose-500/15' : 'hover:bg-white/5'}`}
              >
                <span className="mt-0.5 text-base">🎬</span>
                <span className="min-w-0 flex-1">
                  <span className={`flex items-center gap-1.5 text-xs font-semibold ${recKind === 'media' ? 'text-rose-300' : 'text-slate-200'}`}>
                    {recKind === 'media' ? `Recording… ${recSecs}s — click to stop` : 'Media — 8 s WebM clip'}
                    {recKind === 'media' && <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-rose-400" /></span>}
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-relaxed text-slate-500">Records the page canvas as a real video clip → Videos</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => void exportGame()}
                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/5"
              >
                <span className="mt-0.5 text-base">🎮</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-slate-200">Game — playable standalone file</span>
                  <span className="mt-0.5 block text-[10.5px] leading-relaxed text-slate-500">Packages HTML+CSS+JS into one .html game file that runs offline → Documents</span>
                </span>
              </button>
            </div>
            <div className="border-t border-white/10 px-3 py-1.5 text-[9.5px] text-slate-500">
              Run the page first — the preview is what turns into the file. Auto-run pauses while recording so takes are never cut short.
            </div>
          </div>
        </>
      )}

      {/* ---------- open panel (anchored dropdown) ---------- */}
      {openOpen && (
        <>
          <div className="absolute inset-0 z-10" onClick={() => setOpenOpen(false)} />
          <div className="absolute right-3 top-14 z-20 w-80 overflow-hidden rounded-xl border border-white/10 bg-[#161b28] shadow-2xl shadow-black/60">
            <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
              <FolderOpen className="h-4 w-4 text-red-400" />
              <span className="text-xs font-medium text-slate-200">Open HTML from Documents</span>
              <button
                type="button"
                onClick={() => setOpenOpen(false)}
                aria-label="Close"
                className="ml-auto rounded p-1 text-slate-500 hover:bg-white/10 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="os-scroll max-h-72 overflow-y-auto p-1.5">
              {docFiles.length === 0 ? (
                <EmptyState icon="🗂️" title="No HTML files yet" sub="Save your page with the Save button and it will show up here." />
              ) : (
                docFiles.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => void openFile(n)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/5"
                  >
                    <FileCode2 className="h-4 w-4 flex-none text-red-300/80" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-xs text-slate-200">{n.name}</div>
                      <div className="text-[10px] text-slate-500">
                        {fmtBytes(n.size)} · {new Date(n.modifiedAt).toLocaleDateString()}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* ---------- editor / preview split ---------- */}
      <div ref={splitRef} className="flex min-h-0 flex-1">
        {mode !== 'preview' && (
          <div style={{ width: mode === 'split' ? `${pct}%` : '100%' }} className="flex min-w-0 flex-col">
            <div className="flex flex-none items-end gap-0.5 border-b border-white/10 bg-[#10141f] px-2">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`-mb-px border-b-2 px-3 py-2 font-mono text-xs transition-colors ${
                    tab === t.id
                      ? 'border-red-500 bg-red-500/10 text-red-300'
                      : 'border-transparent text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              <span className="ml-auto pb-2 pr-1 text-[10px] text-slate-600">Tab indents 2 spaces · Ctrl+Enter runs</span>
            </div>
            <textarea
              value={docs[tab]}
              onChange={(e) => setDocs((d) => ({ ...d, [tab]: e.target.value }))}
              onKeyDown={onEditorKey}
              spellCheck={false}
              aria-label={`${tabLabel} editor`}
              placeholder="Write your code here…"
              className="min-h-0 flex-1 resize-none bg-[#0b0f19] p-4 font-mono text-[13px] leading-relaxed text-slate-200 caret-red-400 outline-none selection:bg-red-500/30 placeholder:text-slate-600"
            />
          </div>
        )}

        {mode === 'split' && (
          <div
            onPointerDown={startDrag}
            title="Drag to resize"
            className="w-1.5 flex-none cursor-col-resize bg-white/5 transition-colors hover:bg-red-500/40"
          />
        )}

        {mode !== 'code' && (
          <div
            style={{ width: mode === 'split' ? `${100 - pct}%` : '100%' }}
            className="flex min-w-0 flex-col border-l border-white/10 bg-[#0c101c]"
          >
            <div className="flex flex-none items-center gap-1.5 border-b border-white/10 bg-[#10141f] px-3 py-1.5 text-[10px] text-slate-500">
              <Eye className="h-3 w-3" /> Live preview
              {auto ? (
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] text-sky-300">auto</span>
              ) : (
                <span className="rounded bg-slate-500/15 px-1.5 py-0.5 text-[9px] text-slate-400">manual</span>
              )}
              {preview.err && (
                <span className="ml-1 flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-[9px] text-red-300">
                  <TriangleAlert className="h-3 w-3" /> build error
                </span>
              )}
            </div>
            <div className="relative min-h-0 flex-1">
              <iframe
                ref={frameRef}
                sandbox="allow-scripts"
                title="Code Studio live preview"
                srcDoc={preview.doc}
                className="absolute inset-0 h-full w-full border-0 bg-white"
              />
              {preview.err && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0b0f19]/95 p-8 text-center">
                  <TriangleAlert className="h-8 w-8 text-red-400" />
                  <div className="text-sm font-medium text-slate-200">Could not build the preview</div>
                  <div className="max-w-sm break-all font-mono text-xs text-red-300">{preview.err}</div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ---------- status bar ---------- */}
      <div className="flex h-6 flex-none items-center gap-3 border-t border-white/10 bg-[#121724] px-3 text-[10px] text-slate-500">
        <span className="flex items-center gap-1 font-medium text-red-400">
          <Code2 className="h-3 w-3" /> Code Studio
        </span>
        <span>REDSEC 6.0</span>
        <span className="ml-auto font-mono">
          {tabLabel} · {stats.lines} lines · {fmtBytes(stats.size)}
        </span>
        <span className="font-mono">{clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </AppShell>
  )
}
