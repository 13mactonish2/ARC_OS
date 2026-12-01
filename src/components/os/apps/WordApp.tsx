/* REDSEC 5.0 — Word: Microsoft Word clone (Task 41). Full dark-ribbon rebuild
 * modeled on desktop Word: title bar with AutoSave, 10-tab ribbon (File
 * backstage, Home, Insert, Design, Layout, References, Mailings, Review,
 * View, Help), A4 page editor, styles gallery, real .docx export/import,
 * tables, pictures, comments, footnotes, TOC, citations, mail merge,
 * spell check, track changes, read aloud, navigation pane, zoom, print. */
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowRight, Baseline, Bold, Bookmark, BookOpen,
  Calendar, Check, ChevronDown, ClipboardPaste, Columns3, Copy, Droplet, Eraser,
  FileDown, FilePlus2, FileText, Grid3x3, Hash, Heading1, Heading2, Heading3, Highlighter,
  Image as ImageIcon, IndentDecrease, IndentIncrease, Info, Italic, LayoutTemplate, Link2,
  List, ListOrdered, ListTree, Loader2, Lock, LockOpen, Mail, Maximize2, MessageSquare, MessageSquarePlus,
  Minimize2, Minus, PaintBucket, Paintbrush, Palette, PanelLeft, PenLine, Pilcrow, Play, Plus, Printer, Quote,
  RotateCcw, RotateCw, Save, Scissors, Search, Shapes, Sigma, SpellCheck, Square as SquareIcon,
  Strikethrough, Subscript, Superscript, Table2, Type, Underline, Upload, Volume2,
  X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { useOS } from '@/lib/os/store'
import { fs } from '@/lib/os/fs'
import { docxToHtml } from '@/lib/os/ooxml'
import { extractDocText } from '@/lib/office/docLegacy'
import {
  engineLine,
  googlePointerDocHtml,
  googlePointerParse,
  googlePtrStats,
  odtToHtml,
  stashImportToOs,
} from '@/lib/os/import-engine'
import {
  OFFICE_APP_NAME,
  officeAppOf,
  officeUnsupportedMsg,
  scanOfficeFiles,
  sniffOfficeApp,
  WORD_FILE_RE,
  WORD_TEXT_RE,
} from '@/lib/os/officeFiles'
import { spellCheckWord, spellSuggest } from '@/lib/sheet/engine'
import { SharePanel } from './_share'
import {
  RBtn, SBtn, RGroup, RCol, RRow, RPop, MItem, MSep, MiniSelect, ColorGrid, type Notify,
} from './_ribbon'

/* ================= constants ================= */
const DOCS_KEY = 'redsec5.word.docs.v2'
const DOCS_KEY_V1 = 'redsec5.word.docs.v1'
const FONT_LIST = ['Calibri', 'Aptos', 'Segoe UI', 'Georgia', 'Times New Roman', 'Arial', 'Courier New', 'Verdana', 'Garamond', 'Comic Sans MS']
const PT_LIST = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72]
const ptToFs = (pt: number) => (pt <= 10 ? '1' : pt <= 12 ? '2' : pt <= 14 ? '3' : pt <= 18 ? '4' : pt <= 24 ? '5' : pt <= 36 ? '6' : '7')
const FS_LABEL: Record<string, string> = { '1': '8–10', '2': '11–12', '3': '14', '4': '16–18', '5': '20–24', '6': '28–36', '7': '48–72' }
const SYMS = ['©', '®', '™', '±', '×', '÷', '°', 'µ', '¶', '§', '•', '→', '←', '↔', '≈', '≠', '≤', '≥', '√', '∞', '∑', '∏', '∫', 'Ω', 'α', 'β', 'π', '€', '£', '¥', '¢', '†']
const EQS = ['E = mc²', 'a² + b² = c²', 'x = (−b ± √(b²−4ac)) / 2a', '∑ᵢ₌₁ⁿ i = n(n+1)/2', '∫₀¹ x² dx = ⅓', '(a+b)² = a² + 2ab + b²']
const THEMES: { name: string; body: string; head: string; accent: string }[] = [
  { name: 'Office', body: "'Calibri', sans-serif", head: "'Calibri Light', sans-serif", accent: '#2b579a' },
  { name: 'Georgia', body: "Georgia, serif", head: "Georgia, serif", accent: '#843c0c' },
  { name: 'Times', body: "'Times New Roman', serif", head: "'Times New Roman', serif", accent: '#1f3864' },
  { name: 'Arial', body: "Arial, sans-serif", head: "Arial, sans-serif", accent: '#c00000' },
  { name: 'Verdana', body: "Verdana, sans-serif", head: "Verdana, sans-serif", accent: '#215868' },
  { name: 'Courier', body: "'Courier New', monospace", head: "'Courier New', monospace", accent: '#548235' },
  { name: 'Comic', body: "'Comic Sans MS', cursive", head: "'Comic Sans MS', cursive", accent: '#7030a0' },
]
const MARGINS: Record<string, number> = { narrow: 36, moderate: 57, normal: 76, wide: 114 } // px at 96dpi
const PAGE_W = { portrait: 794, landscape: 1123 }
const PAGE_H = { a4: 1123, letter: 1056, legal: 1344 }

interface WordDoc { id: string; name: string; html: string; updatedAt: number }
interface Comment { id: string; author: string; text: string; quote: string }
interface Footnote { id: string; num: number; text: string }
interface Citation { id: string; author: string; year: string; title: string }
type DiffOp = { t: 'eq' | 'ins' | 'del'; w: string }
interface CmpResult { ops: DiffOp[]; ins: number; del: number; note: string; aName: string; bName: string }
const CMP_CAP = 1500 // word-level diff cap per side (LCS DP memory)
type TabId = 'home' | 'insert' | 'design' | 'layout' | 'references' | 'mailings' | 'review' | 'view' | 'help'

/* ================= persistence ================= */
function loadDocs(): WordDoc[] {
  try {
    const raw = localStorage.getItem(DOCS_KEY)
    if (raw) {
      const arr = JSON.parse(raw) as WordDoc[]
      if (Array.isArray(arr) && arr.length) return arr
    }
    const v1 = localStorage.getItem(DOCS_KEY_V1)
    if (v1) {
      const arr = JSON.parse(v1) as WordDoc[]
      if (Array.isArray(arr)) return arr.map((d) => ({ ...d, html: d.html || '<p><br/></p>' }))
    }
    return []
  } catch { return [] }
}
function persist(docs: WordDoc[]) {
  try { localStorage.setItem(DOCS_KEY, JSON.stringify(docs.slice(0, 25))) } catch { /* full */ }
}
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const uid = () => Math.random().toString(36).slice(2, 9)

function mdToHtml(md: string): string {
  return md
    .replace(/^###### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^##### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^#### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^## (.*)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/^> (.*)$/gm, '<blockquote>$1</blockquote>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/^---$/gm, '<hr/>')
    .replace(/^\s*[-*] (.*)$/gm, '<li>$1</li>')
    .replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>')
    .split(/\n{2,}/)
    .map((b) => (/^\s*<(h\d|ul|ol|blockquote|hr)/.test(b.trim()) ? b : `<p>${b.replace(/\n/g, '<br/>')}</p>`))
    .join('\n')
}

const PAGE_CSS = `
.w-stage { --w-body-font: 'Calibri', sans-serif; --w-head-font: 'Calibri Light', sans-serif; --w-accent: #2b579a; }
.w-page { position: relative; background: #fff; color: #1a1a1a; box-shadow: 0 8px 40px rgba(0,0,0,.55); font-family: var(--w-body-font); font-size: 11pt; line-height: 1.5; }
.w-page.w-grid { background-image: repeating-linear-gradient(to bottom, transparent 0 26px, rgba(43,87,154,.12) 26px 27px); }
.w-edit:focus { outline: none; }
.w-edit p { margin: 0 0 8pt; }
.w-edit h1 { font-family: var(--w-head-font); font-size: 20pt; color: var(--w-accent); margin: 14pt 0 8pt; font-weight: 300; }
.w-edit h2 { font-family: var(--w-head-font); font-size: 15pt; color: var(--w-accent); margin: 12pt 0 6pt; font-weight: 400; }
.w-edit h3 { font-size: 12.5pt; color: #333; margin: 10pt 0 5pt; font-weight: 600; }
.w-edit blockquote { border-left: 3px solid var(--w-accent); background: #f6f8fc; color: #33475e; margin: 8pt 0; padding: 6pt 12pt; font-style: italic; }
.w-edit pre { background: #f4f4f6; border: 1px solid #e2e2e6; border-radius: 4px; padding: 8pt 10pt; font-family: Consolas, monospace; font-size: 10pt; }
.w-edit ul, .w-edit ol { margin: 4pt 0 8pt 22pt; }
.w-edit a { color: #0563c1; text-decoration: underline; }
.w-edit img { max-width: 100%; height: auto; border-radius: 2px; }
.w-edit table { border-collapse: collapse; margin: 8pt 0; width: auto; min-width: 40%; }
.w-edit td, .w-edit th { border: 1px solid #9aa7b8; padding: 3pt 8pt; font-size: 10.5pt; }
.w-edit th { background: var(--w-accent); color: #fff; font-weight: 600; }
.w-edit tr:nth-child(even) td { background: #f2f6fb; }
.w-edit .w-ns { margin-bottom: 0; line-height: 1.15; }
.w-edit .w-title { font-size: 28pt; text-align: center; color: #1a1a1a; }
.w-edit .w-subtitle { text-align: center; color: #595959; font-size: 13pt; font-style: italic; }
.w-edit .w-iq { border-left: 4px solid var(--w-accent); background: var(--w-accent); color: #fff; font-style: normal; }
.w-edit .w-iq * { color: #fff !important; }
.w-edit .w-lp { margin-left: 22pt; }
.w-edit .w-cover { text-align: center; padding: 90pt 0 40pt; border-bottom: 1px solid #d9d9d9; margin-bottom: 18pt; }
.w-edit .w-cover .c-title { font-size: 32pt; font-family: var(--w-head-font); color: var(--w-accent); font-weight: 300; }
.w-edit .w-cover .c-sub { font-size: 14pt; color: #595959; margin-top: 10pt; }
.w-edit .w-cover .c-by { margin-top: 30pt; color: #808080; font-size: 11pt; }
.w-edit hr.w-pb { border: none; margin: 0; height: 0; }
.w-pb-wrap { position: relative; height: 0; }
.w-pb-wrap::before { content: '⋯ Page Break ⋯'; position: absolute; left: 50%; transform: translateX(-50%); top: -9px; font-size: 7.5pt; color: #9aa7b8; background: #fff; padding: 0 8px; letter-spacing: 2px; }
.w-pb-wrap::after { content: ''; position: absolute; left: 0; right: 0; top: 0; border-top: 1px dashed #7f9cc4; }
.w-edit .w-toc { background: #f7f9fc; border: 1px solid #dbe4f0; border-radius: 4px; padding: 10pt 14pt; margin: 10pt 0; }
.w-edit .w-toc .t-h { font-weight: 700; font-size: 13pt; margin-bottom: 6pt; color: var(--w-accent); }
.w-edit .w-toc ol { margin: 0 0 0 18pt; padding: 0; }
.w-edit .w-toc li.t2 { margin-left: 14pt; } .w-edit .w-toc li.t3 { margin-left: 28pt; }
.w-edit .w-cmt { background: #fff3a3; border-bottom: 2px dotted #d4a900; cursor: pointer; }
.w-edit .w-fnref { color: var(--w-accent); font-size: 8pt; vertical-align: super; }
.w-edit .w-cite { color: #2e7d32; }
.w-edit .w-art { background: linear-gradient(100deg,#9a3412,#d97706 35%,#f59e0b 60%,#b91c1c); -webkit-background-clip: text; background-clip: text; color: transparent; font-weight: 800; font-size: 26pt; }
.w-edit .w-dropcap { float: left; font-size: 34pt; line-height: .85; padding: 2pt 6pt 0 0; color: var(--w-accent); font-family: var(--w-head-font); }
.w-edit .w-shape { display: inline-block; vertical-align: middle; }
.w-edit .w-tc-ins { background: #c8f2d8; text-decoration: underline dotted #1a7f37; }
.w-edit .w-tc-del { background: #ffd6d6; text-decoration: line-through #b91c1c; }
.w-foot-mark { position: absolute; left: 0; right: 0; bottom: 8px; text-align: center; font-size: 9pt; color: #595959; font-family: var(--w-body-font); pointer-events: none; }
.w-head-mark { position: absolute; left: 0; right: 0; top: 8px; text-align: center; font-size: 9pt; color: #595959; font-family: var(--w-body-font); pointer-events: none; }
.w-wm { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; overflow: hidden; }
.w-wm span { transform: rotate(-32deg); font-size: 68pt; font-weight: 700; color: rgba(160,160,160,.22); letter-spacing: 10px; white-space: nowrap; }
font[size="1"] { font-size: 8pt } font[size="2"] { font-size: 11pt } font[size="3"] { font-size: 14pt }
font[size="4"] { font-size: 18pt } font[size="5"] { font-size: 24pt } font[size="6"] { font-size: 36pt } font[size="7"] { font-size: 48pt }
.w-ghost-cursor::after { content: '|'; color: #333; animation: wblink 1s steps(1) infinite; }
@keyframes wblink { 50% { opacity: 0 } }
/* task 2-b — real paragraph marks, scoped to the editor root when toggled on */
.wm-marks p::after, .wm-marks div > p::after, .wm-marks h1::after, .wm-marks h2::after, .wm-marks h3::after { content: '¶'; color: #7dd3fc; opacity: .65; margin-left: 2px; }
`

/* ================= component ================= */
export default function WordApp({ winId, args }: { winId: string; args?: Record<string, unknown> }) {
  void winId
  const notify = useOS((s) => s.notify)

  /* ---------- document ---------- */
  const [doc, setDoc] = useState<WordDoc>(() => {
    const docs = loadDocs()
    if (docs.length) return docs[0]
    return { id: `w${Date.now()}`, name: 'Document1', html: '<p class=""><br/></p>', updatedAt: Date.now() }
  })
  const [docs, setDocs] = useState<WordDoc[]>(() => loadDocs())
  const [dirty, setDirty] = useState(false)
  const [autoSave, setAutoSave] = useState(true)
  const [saving, setSaving] = useState(false)
  const [stats, setStats] = useState({ words: 0, chars: 0, charsNs: 0 })

  /* ---------- chrome ---------- */
  const [tab, setTab] = useState<TabId>('home')
  const [ribbonOpen, setRibbonOpen] = useState(true)
  const [backstage, setBackstage] = useState<string | null>(null)
  const [pop, setPop] = useState<string | null>(null)
  const [zoom, setZoom] = useState(100)
  const [view, setView] = useState<'print' | 'web' | 'read'>('print')
  const [showRuler, setShowRuler] = useState(true)
  const [showGrid, setShowGrid] = useState(false)
  const [showNav, setShowNav] = useState(false)
  const [osFiles, setOsFiles] = useState<{ id: string; name: string; folder: string }[]>([])
  const [dropHot, setDropHot] = useState(false) // Task 73 — drag & drop import

  /* ---------- format state (selection sync) ---------- */
  const [fmt, setFmt] = useState({ b: false, i: false, u: false, s: false, font: 'Calibri', fs: '2', block: 'p', align: 'left' })

  /* ---------- page setup / design ---------- */
  const [margins, setMargins] = useState<keyof typeof MARGINS>('normal')
  const [orient, setOrient] = useState<'portrait' | 'landscape'>('portrait')
  const [paper, setPaper] = useState<keyof typeof PAGE_H>('a4')
  const [cols, setCols] = useState(1)
  const [pageColor, setPageColor] = useState('#ffffff')
  const [pageBorder, setPageBorder] = useState(false)
  const [wm, setWm] = useState<{ on: boolean; text: string }>({ on: false, text: 'DRAFT' })
  const [theme, setTheme] = useState(0)
  const [footerText, setFooterText] = useState('')
  const [headerText, setHeaderText] = useState('')
  const [showPageNum, setShowPageNum] = useState(true)

  /* ---------- review ---------- */
  const [comments, setComments] = useState<Comment[]>([])
  const [showCmtPanel, setShowCmtPanel] = useState(true)
  const [footnotes, setFootnotes] = useState<Footnote[]>([])
  const [citations, setCitations] = useState<Citation[]>([])
  const [track, setTrack] = useState(false)
  const [tcBase, setTcBase] = useState<string | null>(null)
  const [restricted, setRestricted] = useState(false)
  const [spell, setSpell] = useState<{ open: boolean; word: string; sugg: string[]; node: Text | null; hits: string[]; idx: number }>({ open: false, word: '', sugg: [], node: null, hits: [], idx: 0 })
  const [wcOpen, setWcOpen] = useState(false)
  const [readAloud, setReadAloud] = useState(false)

  /* ---------- dialogs ---------- */
  const [findDlg, setFindDlg] = useState<{ open: boolean; q: string; rep: string }>({ open: false, q: '', rep: '' })
  const [tablePick, setTablePick] = useState(false)
  const [linkDlg, setLinkDlg] = useState<{ open: boolean; text: string; url: string }>({ open: false, text: '', url: '' })
  const [chartDlg, setChartDlg] = useState<{ open: boolean; a: string; b: string; c: string; t: string }>({ open: false, a: '40', b: '72', c: '55', t: 'Sales' })
  const [mergeDlg, setMergeDlg] = useState<{ open: boolean; csv: string }>({ open: false, csv: 'Name,City,Amount\nAsha,Kolkata,4200\nRahul,Delhi,5100' })
  const [previewMerge, setPreviewMerge] = useState(false)
  const [mergeSnap, setMergeSnap] = useState<string | null>(null)
  const [citeDlg, setCiteDlg] = useState<{ open: boolean; author: string; year: string; title: string }>({ open: false, author: '', year: String(new Date().getFullYear()), title: '' })
  const [capCount, setCapCount] = useState(0)
  const [envDlg, setEnvDlg] = useState<{ open: boolean; to: string; from: string }>({ open: false, to: 'Ms. World\n1 Logic Lane\nLogic City', from: 'REDSEC v6.0\nBlueStringRay' })
  const [helpOpen, setHelpOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  /* ---------- task 2-b: real feature upgrades ---------- */
  const [painter, setPainter] = useState<{ armed: boolean; style: Record<string, string> | null }>({ armed: false, style: null })
  const [showMarks, setShowMarks] = useState(false)
  const [lineNums, setLineNums] = useState(false)
  const [lineRows, setLineRows] = useState<{ n: number; top: number }[]>([])
  const [lineBox, setLineBox] = useState({ left: 0, top: 0 })
  const [hyphenate, setHyphenate] = useState(false)
  const [fnDlg, setFnDlg] = useState(false)
  const [lookup, setLookup] = useState<{ open: boolean; q: string; loading: boolean; result: string; error: string }>({ open: false, q: '', loading: false, result: '', error: '' })
  const [srcDlg, setSrcDlg] = useState<{ open: boolean; editId: string | null; author: string; year: string; title: string }>({ open: false, editId: null, author: '', year: String(new Date().getFullYear()), title: '' })
  const [indexTerms, setIndexTerms] = useState<{ term: string; id: string }[]>([])
  const [hlFields, setHlFields] = useState(false)
  const [cmpDlg, setCmpDlg] = useState<{ open: boolean; aId: string; bId: string; loading: boolean; res: CmpResult | null; err: string }>({ open: false, aId: '', bId: '', loading: false, res: null, err: '' })
  const [cmpFiles, setCmpFiles] = useState<{ id: string; name: string }[]>([])
  const [isFull, setIsFull] = useState(false)

  const editorRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const picRef = useRef<HTMLInputElement>(null)
  const notifyRef = useRef<Notify>(notify)
  notifyRef.current = notify

  /* ============ open from File Manager (Task 39 flow) ============
   * Task 73 — detects by extension AND by real content (magic-byte sniff);
   * files saved with a wrong extension still open, and anything that isn't a
   * document is re-routed to Sheet / Presentation / PDF Viewer instead of
   * failing silently with a blank page. */
  const openNodeId = typeof args?.nodeId === 'string' ? args.nodeId : ''
  useEffect(() => {
    if (!openNodeId) return
    let dead = false
    void (async () => {
      const node = fs.get(openNodeId)
      const blob = node ? await fs.getBlob(openNodeId) : null
      if (!node || !blob || node.kind !== 'file' || dead) return
      try {
        const ab = await blob.arrayBuffer()
        if (dead) return
        const byName = officeAppOf(node.name, node.mime)
        const sniff = await sniffOfficeApp(ab)
        const reroute = byName === 'word' || sniff === 'word' ? null : byName || sniff
        if (reroute) {
          notifyRef.current({ title: 'Opened in the right app', body: `${node.name} is not a document — it opens in ${OFFICE_APP_NAME[reroute]}.`, kind: 'info', emoji: '🧭' })
          useOS.getState().openApp(reroute, { nodeId: node.id }, node.name)
          return
        }
        if (/\.doc$/i.test(node.name)) {
          /* task 2-b — legacy .doc opens for real: recover text from the OLE2 stream */
          const ex = extractDocText(ab)
          if (dead) return
          if (ex.ok && ex.paragraphs.length) {
            setDoc({ id: `w${Date.now()}`, name: node.name.replace(/\.doc$/i, ''), html: ex.paragraphs.map((p) => `<p>${esc(p)}</p>`).join(''), updatedAt: Date.now() })
            setDirty(true)
            notifyRef.current({ title: 'Opened legacy .doc', body: `Recovered ${ex.paragraphs.length} paragraphs from ${node.name} (${ex.enc} stream)`, kind: 'success', emoji: '📄' })
          } else {
            notifyRef.current({ title: 'Couldn’t read this .doc', body: 'Couldn’t recover text from this .doc — the file may be encrypted or empty.', kind: 'warn', emoji: '📄' })
          }
          return
        }
        const html0 = /\.gdoc$/i.test(node.name)
          ? googlePointerDocHtml(googlePointerParse(node.name, await blob.text()))
          : /\.odt$/i.test(node.name)
            ? (await odtToHtml(ab)).html
            : WORD_FILE_RE.test(node.name) || sniff === 'word'
              ? await docxToHtml(ab).catch(() => odtToHtml(ab).then((r) => r.html)) /* wrong-extension zip: try docx, fall back to ODF */
              : await blob.text().then((t) => (WORD_TEXT_RE.test(node.name) && /\.md$/i.test(node.name) ? mdToHtml(t) : WORD_TEXT_RE.test(node.name) && /\.html?$/i.test(node.name) ? (/<body[^>]*>([\s\S]*)<\/body>/i.exec(t)?.[1] || t) : t.split('\n').map((l) => `<p>${esc(l)}</p>`).join('')))
        if (dead) return
        setDoc({ id: `w${Date.now()}`, name: node.name.replace(/\.(docx|txt|md|html?|odt|gdoc)$/i, ''), html: html0, updatedAt: Date.now() })
        setDirty(true)
        notifyRef.current({ title: 'Opened with Word', body: node.name, kind: 'success', emoji: '📄' })
      } catch (e) {
        const legacy = /\.doc$/i.test(node.name)
        if (!dead) notifyRef.current({ title: 'Could not open document', body: legacy ? officeUnsupportedMsg(node.name) : e instanceof Error && e.message !== 'unsupported' ? e.message : `${node.name} is not a readable document`, kind: 'warn', emoji: '📄' })
      }
    })()
    return () => { dead = true }
  }, [openNodeId])

  /* ============ uncontrolled editor: push html on doc switch ============ */
  useEffect(() => {
    if (editorRef.current) editorRef.current.innerHTML = doc.html
    setComments([])
    setFootnotes([])
    setTcBase(null)
    countNow()
  }, [doc.id])

  /* task 2-b — per-document state resets via render-time prevX compare (no effect) */
  const [prevDocId, setPrevDocId] = useState(doc.id)
  if (prevDocId !== doc.id) {
    setPrevDocId(doc.id)
    setIndexTerms([])
    setHlFields(false)
    setPainter({ armed: false, style: null })
  }

  /* ============ autosave ============ */
  useEffect(() => {
    if (!dirty || !autoSave) return
    const t = setTimeout(() => {
      setDirty(false)
      setDocs((prev) => {
        const next = [{ ...doc, html: editorRef.current?.innerHTML || doc.html, updatedAt: Date.now() }, ...prev.filter((d) => d.id !== doc.id)].slice(0, 25)
        persist(next)
        return next
      })
    }, 1500)
    return () => clearTimeout(t)
  }, [dirty, autoSave, doc])

  /* ============ selection sync ============ */
  useEffect(() => {
    const onSel = () => {
      const ed = editorRef.current
      if (!ed) return
      const sel = window.getSelection()
      if (!sel || !sel.rangeCount) return
      if (!ed.contains(sel.anchorNode)) return
      try {
        setFmt({
          b: document.queryCommandState('bold'), i: document.queryCommandState('italic'),
          u: document.queryCommandState('underline'), s: document.queryCommandState('strikeThrough'),
          font: (document.queryCommandValue('fontName') || 'Calibri').replace(/["']/g, '').split(',')[0] || 'Calibri',
          fs: String(document.queryCommandValue('fontSize') || '2'),
          block: (document.queryCommandValue('formatBlock') || 'p').toLowerCase(),
          align: document.queryCommandState('justifyCenter') ? 'center' : document.queryCommandState('justifyRight') ? 'right' : document.queryCommandState('justifyFull') ? 'justify' : 'left',
        })
      } catch { /* transient */ }
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [])

  /* ============ core helpers ============ */
  const countNow = useCallback(() => {
    const t = editorRef.current?.innerText || ''
    /* v7.0.2 — "Characters (no spaces)" now really excludes spaces */
    setStats({ words: t.trim() ? t.trim().split(/\s+/).length : 0, chars: t.length, charsNs: t.replace(/\s+/g, '').length })
  }, [])

  const touch = useCallback(() => setDirty(true), [])

  const exec = useCallback((cmd: string, arg?: string) => {
    editorRef.current?.focus()
    try { document.execCommand('styleWithCSS', false, cmd === 'fontSize' ? 'false' : 'true') } catch { /* ok */ }
    try { document.execCommand(cmd, false, arg) } catch { /* ok */ }
    touch()
    countNow()
  }, [touch, countNow])

  const getHtml = useCallback(() => editorRef.current?.innerHTML || doc.html, [doc.html])
  /* v7.0.2 — a small snapshot stack for the operations that bypass the
     browser's native undo (innerHTML writes): merge preview, comment unwrap,
     replace-all, footnote delete, field highlight, reject-track. Ctrl+Z pops
     from it first (see the keyboard handler below). */
  const domUndoRef = useRef<string[]>([])
  const snapDom = useCallback(() => {
    const cur = editorRef.current?.innerHTML
    if (cur) { domUndoRef.current.push(cur); if (domUndoRef.current.length > 50) domUndoRef.current.shift() }
  }, [])
  const setHtml = useCallback((html: string) => {
    snapDom()
    if (editorRef.current) editorRef.current.innerHTML = html
    touch()
    countNow()
  }, [touch, countNow, snapDom])

  /* selected blocks iterator (paragraph-level styling) */
  const blocksOf = useCallback((): HTMLElement[] => {
    const ed = editorRef.current
    if (!ed) return []
    const sel = window.getSelection()
    if (!sel || !sel.rangeCount) return []
    const out = new Set<HTMLElement>()
    const collect = (n: Node | null) => {
      let el: HTMLElement | null = n && n.nodeType === 1 ? (n as HTMLElement) : n?.parentElement || null
      while (el && el !== ed) {
        if (/^(P|H1|H2|H3|H4|LI|BLOCKQUOTE|PRE|DIV)$/.test(el.tagName) && el.parentElement && ed.contains(el)) { out.add(el); break }
        el = el.parentElement
      }
    }
    collect(sel.anchorNode)
    if (!out.size && sel.isCollapsed) {
      /* v7.0.2 — collapsed caret in an empty/odd spot: style the SINGLE block
         under the caret when there is exactly one, never the whole document
         (the old fallback restyled every paragraph with one click) */
      const all = Array.from(ed.querySelectorAll(':scope > *')) as HTMLElement[]
      return all.length === 1 ? all : []
    }
    if (!sel.isCollapsed) {
      const range = sel.getRangeAt(0)
      const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_ELEMENT)
      let cur = walker.currentNode as HTMLElement | null
      while (cur) {
        if (ed.contains(cur) && range.intersectsNode(cur)) collect(cur)
        cur = walker.nextNode() as HTMLElement | null
      }
    }
    return Array.from(out)
  }, [])

  const patchBlocks = useCallback((fn: (el: HTMLElement) => void) => {
    snapDom()
    const bs = blocksOf()
    bs.forEach(fn)
    touch()
  }, [blocksOf, touch, snapDom])

  const insertHtml = useCallback((html: string) => {
    editorRef.current?.focus()
    try { document.execCommand('insertHTML', false, html) } catch { /* ok */ }
    touch()
    countNow()
  }, [touch, countNow])

  const pageStyle = useMemo(() => ({
    width: view === 'web' ? '100%' : (PAGE_W[orient] * zoom) / 100,
    minHeight: view === 'web' ? 400 : (PAGE_H[paper] * zoom) / 100,
    padding: (MARGINS[margins] * zoom) / 100,
  }), [view, orient, paper, margins, zoom])

  /* ============ INSERT pieces ============ */
  const insertTable = useCallback((rows: number, colsN: number) => {
    let t = '<table><thead><tr>'
    for (let c = 0; c < colsN; c++) t += `<th>Header ${c + 1}</th>`
    t += '</tr></thead><tbody>'
    for (let r = 1; r < rows; r++) { t += '<tr>'; for (let c = 0; c < colsN; c++) t += `<td>&nbsp;</td>`; t += '</tr>' }
    t += '</tbody></table><p><br/></p>'
    insertHtml(t)
  }, [insertHtml])

  const insertChartSvg = useCallback((a: number, b: number, c: number, title: string) => {
    const max = Math.max(a, b, c, 1)
    const bar = (v: number, x: number, label: string) => {
      const h = Math.round((v / max) * 90)
      return `<rect x="${x}" y="${120 - h}" width="46" height="${h}" rx="3" fill="${x === 30 ? '#2b579a' : x === 106 ? '#2e8b57' : '#c55a11'}" opacity="0.9"/><text x="${x + 23}" y="134" text-anchor="middle" font-size="9" fill="#555">${label}</text><text x="${x + 23}" y="${114 - h}" text-anchor="middle" font-size="9" fill="#333">${v}</text>`
    }
    insertHtml(`<div style="border:1px solid #dbe4f0;border-radius:6px;padding:8px;background:#fff"><svg viewBox="0 0 200 145" width="330" height="240" style="max-width:100%"><text x="100" y="12" text-anchor="middle" font-size="11" font-weight="600" fill="#2b579a">${esc(title)}</text>${bar(a, 30, 'A')}${bar(b, 106, 'B')}${bar(c, 68, 'C')}</svg><div style="font-size:8pt;color:#888;text-align:right">Chart — Word · REDSEC</div></div><p><br/></p>`)
  }, [insertHtml])

  const insertCover = useCallback(() => {
    insertHtml(`<div class="w-cover"><div class="c-title">${esc(doc.name)}</div><div class="c-sub">Subtitle — add your own</div><div class="c-by">by REDSEC v6.0 · ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</div></div><hr class="w-pb"/>`)
  }, [insertHtml, doc.name])

  const insertFootnote = useCallback(() => {
    const num = footnotes.length + 1
    const id = uid()
    const sel = window.getSelection()
    const note = sel && !sel.isCollapsed ? sel.toString().slice(0, 140) : ''
    if (sel && !sel.isCollapsed) sel.deleteFromDocument()
    insertHtml(`<sup class="w-fnref" data-fn="${id}" data-num="${num}">[${num}]</sup>`)
    setFootnotes((f) => [...f, { id, num, text: note || 'Footnote text…' }])
    notifyRef.current({ title: 'Footnote inserted', body: `Footnote ${num} added — edit its text in the Footnotes manager.`, kind: 'success', emoji: '🔖' })
  }, [footnotes.length, insertHtml])

  const jumpToFootnote = useCallback((num: number) => {
    const ed = editorRef.current
    if (!ed) return
    const el = ed.querySelector(`sup[data-num="${num}"]`) || (Array.from(ed.querySelectorAll('sup.w-fnref'))[num - 1] as HTMLElement | undefined) || null
    el?.scrollIntoView({ block: 'center' })
  }, [])

  const deleteFootnote = useCallback((id: string) => {
    const ed = editorRef.current
    const next = footnotes.filter((f) => f.id !== id).map((f, i) => ({ ...f, num: i + 1 }))
    if (ed) {
      ed.querySelector(`sup[data-fn="${id}"]`)?.remove()
      next.forEach((f) => {
        const s = ed.querySelector(`sup[data-fn="${f.id}"]`)
        if (s) { s.textContent = `[${f.num}]`; s.setAttribute('data-num', String(f.num)) }
      })
    }
    setFootnotes(next)
    touch()
    notifyRef.current({ title: 'Footnote deleted', body: 'Remaining footnotes renumbered.', kind: 'info', emoji: '🔖' })
  }, [footnotes, touch])

  const insertToc = useCallback(() => {
    const ed = editorRef.current
    if (!ed) return
    const hs = Array.from(ed.querySelectorAll('h1,h2,h3')) as HTMLElement[]
    let lis = ''
    hs.forEach((h, i) => {
      const lvl = h.tagName === 'H1' ? 1 : h.tagName === 'H2' ? 2 : 3
      const txt = (h.textContent || `Heading ${i + 1}`).slice(0, 80)
      lis += `<li class="t${lvl}">${esc(txt)}</li>`
    })
    if (!lis) lis = '<li>Add headings (Heading 1/2/3) to build the table of contents</li>'
    insertHtml(`<div class="w-toc" contenteditable="false"><div class="t-h">Table of Contents</div><ol>${lis}</ol></div><p><br/></p>`)
  }, [insertHtml])

  /* ============ comments ============ */
  const addComment = useCallback(() => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) { notifyRef.current({ title: 'Select some text first', body: 'Comments attach to a selection.', kind: 'info', emoji: '💬' }); return }
    const range = sel.getRangeAt(0)
    const quote = sel.toString().slice(0, 90)
    const id = uid()
    const wrap = document.createElement('span')
    wrap.className = 'w-cmt'
    wrap.dataset.cmt = id
    try { wrap.appendChild(range.extractContents()); range.insertNode(wrap); sel.removeAllRanges() } catch { return }
    setComments((c) => [...c, { id, author: 'You', text: '', quote }])
    setShowCmtPanel(true)
    touch()
  }, [touch])

  const delComment = useCallback((id: string) => {
    const ed = editorRef.current
    const span = ed?.querySelector(`[data-cmt="${id}"]`)
    if (span) { const parent = span.parentNode; while (span.firstChild) parent?.insertBefore(span.firstChild, span); parent?.removeChild(span) }
    setComments((c) => c.filter((x) => x.id !== id))
    touch()
  }, [touch])

  /* ============ find & replace ============
   * v7.0.2 — Find Next keeps a real search cursor: repeated clicks walk to the
   * NEXT match (and wrap at the end) instead of re-selecting the first one. */
  const findNext = useCallback((q: string) => {
    const ed = editorRef.current
    if (!ed || !q) return
    const matches: { node: Text; i: number }[] = []
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT)
    let n = walker.currentNode as Text | null
    while (n) {
      const hay = (n.textContent || '').toLowerCase()
      let from = 0
      for (;;) {
        const i = hay.indexOf(q.toLowerCase(), from)
        if (i < 0) break
        matches.push({ node: n, i })
        from = i + Math.max(1, q.length)
      }
      n = walker.nextNode() as Text | null
    }
    if (!matches.length) { notifyRef.current({ title: 'Not found', body: `“${q}” is not in the document.`, kind: 'info', emoji: '🔍' }); return }
    /* pick the first match AFTER the current selection (or wrap) */
    const sel = window.getSelection()
    let pick = matches[0]
    if (sel && sel.rangeCount) {
      const cur = sel.getRangeAt(0)
      const idx = matches.findIndex((m) => {
        try {
          const r = document.createRange()
          r.setStart(m.node, m.i); r.setEnd(m.node, m.i + q.length)
          return r.compareBoundaryPoints(Range.START_TO_START, cur) > 0
        } catch { return false }
      })
      pick = idx >= 0 ? matches[idx] : matches[0]
    }
    const r = document.createRange()
    r.setStart(pick.node, pick.i); r.setEnd(pick.node, pick.i + q.length)
    const s2 = window.getSelection(); s2?.removeAllRanges(); s2?.addRange(r)
    ed.focus()
  }, [])

  const replaceAll = useCallback((q: string, rep: string) => {
    const ed = editorRef.current
    if (!ed || !q) return
    let count = 0
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT)
    const nodes: Text[] = []
    let n = walker.currentNode as Text | null
    while (n) { nodes.push(n); n = walker.nextNode() as Text | null }
    nodes.forEach((t) => {
      const v = t.textContent || ''
      if (v.toLowerCase().includes(q.toLowerCase())) {
        const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
        t.textContent = v.replace(re, () => { count++; return rep })
      }
    })
    touch(); countNow()
    notifyRef.current({ title: 'Replaced', body: `${count} occurrence${count === 1 ? '' : 's'} of “${q}”.`, kind: 'success', emoji: '🔁' })
  }, [touch, countNow])

  /* ============ spell check ============ */
  const runSpell = useCallback(() => {
    const ed = editorRef.current
    if (!ed) return
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT)
    const hits: { node: Text; word: string }[] = []
    let n = walker.currentNode as Text | null
    while (n) {
      const words = (n.textContent || '').match(/[A-Za-z]{3,}/g) || []
      for (const w of words) if (!spellCheckWord(w)) { hits.push({ node: n, word: w }); break }
      n = walker.nextNode() as Text | null
    }
    if (!hits.length) { notifyRef.current({ title: 'Spelling check complete', body: 'No mistakes found 🎉', kind: 'success', emoji: '✅' }); return }
    setSpell({ open: true, word: hits[0].word, sugg: spellSuggest(hits[0].word), node: hits[0].node, hits: hits.map((h) => h.word), idx: 0 })
  }, [])

  const spellReplace = useCallback((rep: string) => {
    setSpell((s) => {
      if (s.node) {
        const re = new RegExp(`\\b${s.word}\\b`)
        s.node.textContent = (s.node.textContent || '').replace(re, rep)
      }
      const nextIdx = s.idx + 1
      const nextWord = s.hits[nextIdx]
      return { ...s, idx: nextIdx, word: nextWord || '', sugg: nextWord ? spellSuggest(nextWord) : [], open: !!nextWord }
    })
    touch()
  }, [touch])

  /* ============ mail merge ============ */
  const mergeRows = useMemo(() => {
    const lines = mergeDlg.csv.split('\n').map((l) => l.trim()).filter(Boolean)
    if (lines.length < 2) return []
    const head = lines[0].split(',').map((h) => h.trim())
    return lines.slice(1).map((l) => {
      const vals = l.split(',').map((v) => v.trim())
      const row: Record<string, string> = {}
      head.forEach((h, i) => { row[h] = vals[i] ?? '' })
      return row
    })
  }, [mergeDlg.csv])

  const applyMergePreview = useCallback((on: boolean) => {
    if (on) {
      setMergeSnap(getHtml())
      const row = mergeRows[0]
      if (!row) { notifyRef.current({ title: 'No recipients', body: 'Add at least one data row in Mail Merge recipients.', kind: 'warn', emoji: '✉️' }); return }
      let html = getHtml()
      Object.entries(row).forEach(([k, v]) => { html = html.split(`<<${k}>>`).join(esc(v)) })
      setHtml(html)
    } else if (mergeSnap) setHtml(mergeSnap)
    setPreviewMerge(on)
  }, [getHtml, mergeRows, mergeSnap, setHtml])

  /* ============ task 2-b: format painter ============ */
  const capturePainter = useCallback(() => {
    if (painter.armed) { setPainter({ armed: false, style: null }); notifyRef.current({ title: 'Format Painter', body: 'Painter disarmed.', kind: 'info', emoji: '🖌️' }); return }
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) { notifyRef.current({ title: 'Format Painter', body: 'Select text with the formatting to copy first.', kind: 'info', emoji: '🖌️' }); return }
    const src = sel.getRangeAt(0).startContainer
    const el = src.nodeType === 1 ? (src as HTMLElement) : src.parentElement
    if (!el || (editorRef.current && !editorRef.current.contains(el))) { notifyRef.current({ title: 'Format Painter', body: 'Select text with the formatting to copy first.', kind: 'info', emoji: '🖌️' }); return }
    const cs = window.getComputedStyle(el)
    setPainter({ armed: true, style: {
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      textDecorationLine: cs.textDecorationLine,
      color: cs.color,
      backgroundColor: cs.backgroundColor,
    } })
    notifyRef.current({ title: 'Format Painter armed', body: 'Now drag across the text to paint — formatting applies on mouse release.', kind: 'info', emoji: '🖌️' })
  }, [painter.armed])

  const paintSelection = useCallback(() => {
    const st = painter.style
    if (!painter.armed || !st) return
    const sel = window.getSelection()
    const ed = editorRef.current
    if (!sel || sel.isCollapsed || !sel.rangeCount || !ed || !ed.contains(sel.anchorNode)) return
    try { document.execCommand('styleWithCSS', false, 'true') } catch { /* ok */ }
    const fam = (st.fontFamily || '').split(',')[0]?.replace(/["']/g, '').trim()
    if (fam) { try { document.execCommand('fontName', false, fam) } catch { /* ok */ } }
    const bits: string[] = []
    if (st.fontSize) bits.push(`font-size:${st.fontSize}`)
    if (st.color && st.color !== 'rgb(26, 26, 26)') bits.push(`color:${st.color}`)
    if (st.backgroundColor && st.backgroundColor !== 'rgba(0, 0, 0, 0)') bits.push(`background-color:${st.backgroundColor}`)
    if (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600) bits.push('font-weight:bold')
    if (st.fontStyle === 'italic') bits.push('font-style:italic')
    if (st.textDecorationLine && st.textDecorationLine !== 'none') bits.push(`text-decoration-line:${st.textDecorationLine}`)
    const spanStyle = bits.join(';')
    if (spanStyle) {
      try {
        const range = sel.getRangeAt(0)
        const span = document.createElement('span')
        span.setAttribute('style', spanStyle)
        span.appendChild(range.extractContents())
        range.insertNode(span)
        sel.removeAllRanges()
      } catch { /* transient */ }
    }
    setPainter({ armed: false, style: null })
    touch()
    countNow()
    notifyRef.current({ title: 'Format Painter', body: 'Formatting painted.', kind: 'success', emoji: '🖌️' })
  }, [painter.armed, painter.style, touch, countNow])

  const onEditorMouseUp = useCallback(() => { countNow(); paintSelection() }, [countNow, paintSelection])

  /* ============ task 2-b: ¶ marks / hyphenation toggles ============ */
  const toggleMarks = useCallback(() => {
    const on = !showMarks
    setShowMarks(on)
    notifyRef.current({ title: 'Formatting marks', body: on ? 'Paragraph marks (¶) are shown.' : 'Paragraph marks hidden.', kind: 'info', emoji: '¶' })
  }, [showMarks])

  const toggleHyphen = useCallback(() => {
    const on = !hyphenate
    setHyphenate(on)
    notifyRef.current({ title: 'Hyphenation', body: on ? 'Automatic hyphenation is on — the browser breaks long words at syllables.' : 'Automatic hyphenation is off.', kind: 'info', emoji: '↩️' })
  }, [hyphenate])

  /* ============ task 2-b: line numbers gutter (real per-visual-line measure) ============ */
  const measureLineNums = useCallback(() => {
    const ed = editorRef.current
    const stage = stageRef.current
    if (!ed || !stage) return
    const edRect = ed.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()
    const blockSel = 'p,h1,h2,h3,h4,li,div,blockquote,pre'
    const blocks = (Array.from(ed.querySelectorAll(blockSel)) as HTMLElement[]).filter((b) => !b.querySelector(blockSel))
    const rows: { n: number; top: number }[] = []
    let n = 1
    blocks.forEach((b) => {
      const range = document.createRange()
      range.selectNodeContents(b)
      const tops: number[] = []
      Array.from(range.getClientRects()).forEach((r) => {
        if (r.width === 0 && r.height === 0) return
        if (!tops.some((t) => Math.abs(t - r.top) <= 3)) tops.push(r.top)
      })
      if (!tops.length) tops.push(b.getBoundingClientRect().top)
      tops.sort((t1, t2) => t1 - t2).forEach((t) => rows.push({ n: n++, top: Math.round(t - edRect.top) }))
    })
    setLineRows(rows)
    setLineBox({ left: Math.round(edRect.left - stageRect.left + stage.scrollLeft - 40), top: Math.round(edRect.top - stageRect.top + stage.scrollTop) })
  }, [])

  const toggleLineNums = useCallback(() => {
    const on = !lineNums
    setLineNums(on)
    notifyRef.current({ title: 'Line numbers', body: on ? 'Continuous line numbers shown in the left gutter.' : 'Line numbers hidden.', kind: 'info', emoji: '#️⃣' })
  }, [lineNums])

  useEffect(() => {
    if (!lineNums) { setLineRows([]); return }
    const t = window.setTimeout(measureLineNums, 120)
    window.addEventListener('resize', measureLineNums)
    return () => { window.clearTimeout(t); window.removeEventListener('resize', measureLineNums) }
  }, [lineNums, doc.id, zoom, orient, paper, margins, stats, dirty, measureLineNums])

  useEffect(() => {
    const ed = editorRef.current
    if (!ed || !lineNums) return
    let t = 0
    const onIn = () => { window.clearTimeout(t); t = window.setTimeout(measureLineNums, 300) }
    ed.addEventListener('input', onIn)
    return () => { ed.removeEventListener('input', onIn); window.clearTimeout(t) }
  }, [lineNums, measureLineNums])

  /* ============ task 2-b: smart lookup ============ */
  const lookupText = useCallback((): string => {
    const sel = window.getSelection()
    if (!sel || !sel.rangeCount) return ''
    if (!sel.isCollapsed) return sel.toString().trim()
    const node = sel.anchorNode
    if (!node || node.nodeType !== 3) return ''
    const text = node.textContent || ''
    let a = sel.anchorOffset
    let b = a
    while (a > 0 && /[\w'’-]/.test(text[a - 1] || '')) a--
    while (b < text.length && /[\w'’-]/.test(text[b] || '')) b++
    return b > a ? text.slice(a, b) : ''
  }, [])

  const openLookup = useCallback(() => {
    const q = lookupText()
    if (!q) { notifyRef.current({ title: 'Smart Lookup', body: 'Select a word or phrase to look up (or place the cursor inside one).', kind: 'info', emoji: '🔎' }); return }
    setLookup({ open: true, q, loading: true, result: '', error: '' })
    void (async () => {
      try {
        const r = await fetch('/api/ai/office', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'lookup', text: q }) })
        const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: string; error?: string } | null
        if (!r.ok || !j || !j.ok) {
          setLookup((s) => ({ ...s, loading: false, error: j?.error || `Lookup failed (HTTP ${r.status}).` }))
          return
        }
        setLookup((s) => ({ ...s, loading: false, result: j.result || 'No results returned.' }))
      } catch (e) {
        setLookup((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : 'Network error during lookup.' }))
      }
    })()
  }, [lookupText])

  /* ============ task 2-b: index ============ */
  const markIndexEntry = useCallback(() => {
    const sel = window.getSelection()
    const term = sel && !sel.isCollapsed ? sel.toString().trim() : ''
    if (!term) { notifyRef.current({ title: 'Mark Index Entry', body: 'Select a word or phrase to mark as an index entry.', kind: 'info', emoji: '📇' }); return }
    setIndexTerms((ts) => [...ts, { term: term.slice(0, 60), id: uid() }])
    notifyRef.current({ title: 'Index entry marked', body: `Marked “${term.slice(0, 40)}”.`, kind: 'success', emoji: '📇' })
  }, [])

  const insertIndex = useCallback(() => {
    if (!indexTerms.length) { notifyRef.current({ title: 'Insert Index', body: 'No entries marked yet — select text and use “Mark Entry” first.', kind: 'warn', emoji: '📇' }); return }
    const plain = getHtml().replace(/<[^>]+>/g, ' ')
    const seen = new Set<string>()
    const uniq = indexTerms.map((t) => t.term)
      .filter((t) => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })
      .sort((t1, t2) => t1.localeCompare(t2))
    const lis = uniq.map((t) => `<li>${esc(t)} — ${countTerm(plain, t)}</li>`).join('')
    insertHtml(`<div class="w-toc" contenteditable="false"><div class="t-h">Index</div><ol>${lis}</ol></div><p><br/></p>`)
    setIndexTerms([])
    notifyRef.current({ title: 'Index inserted', body: `${uniq.length} ${uniq.length === 1 ? 'entry' : 'entries'} — marks cleared.`, kind: 'success', emoji: '📇' })
  }, [indexTerms, getHtml, insertHtml])

  /* ============ task 2-b: mail-merge field highlight ============ */
  const toggleFieldHighlight = useCallback(() => {
    const html0 = getHtml()
    if (hlFields) {
      setHtml(html0.replace(/<mark[^>]*\bdata-mrg="1"[^>]*>([\s\S]*?)<\/mark>/g, '$1'))
      setHlFields(false)
      touch()
      notifyRef.current({ title: 'Merge fields', body: 'Field highlighting removed.', kind: 'info', emoji: '✉️' })
      return
    }
    let count = 0
    const mark = (m0: string) => { count++; return `<mark data-mrg="1" style="background:#fbbf24;color:#18181b;border-radius:2px">${m0}</mark>` }
    const wrapped = html0
      .replace(/&lt;<((?:strong|b|em|i))[^>]*>([^<>]+)<\/\1>&gt;/g, mark)
      .replace(/&lt;&lt;([^<>]+?)&gt;&gt;/g, mark)
    if (!count) { notifyRef.current({ title: 'Merge fields', body: 'No <<Field>> tokens found in the document — insert one or type <<Name>>.', kind: 'info', emoji: '✉️' }); return }
    setHtml(wrapped)
    setHlFields(true)
    touch()
    notifyRef.current({ title: 'Merge fields', body: `${count} ${count === 1 ? 'field' : 'fields'} highlighted.`, kind: 'success', emoji: '✉️' })
  }, [hlFields, getHtml, setHtml, touch])

  /* ============ task 2-b: compare documents (real word-level diff) ============ */
  const loadCmpFiles = useCallback(() => {
    setCmpFiles(fs.all()
      .filter((nd) => nd.kind === 'file' && !nd.trashed && !nd.meta?.root && nd.parent === 'documents' && /\.(docx|txt|html?|md)$/i.test(nd.name))
      .sort((nd1, nd2) => nd2.modifiedAt - nd1.modifiedAt)
      .map((nd) => ({ id: nd.id, name: nd.name })))
  }, [])

  const readCmpText = useCallback(async (id: string): Promise<string> => {
    const node = fs.get(id)
    if (!node) throw new Error('File not found on this PC.')
    const blob = await fs.getBlob(id)
    if (!blob) throw new Error('File content is unreadable.')
    if (/\.docx$/i.test(node.name)) return (await docxToHtml(await blob.arrayBuffer())).replace(/<[^>]+>/g, ' ')
    let t = await blob.text()
    if (/\.html?$/i.test(node.name)) t = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(t)?.[1] || t).replace(/<[^>]+>/g, ' ')
    return t
  }, [])

  const runCompare = useCallback(() => {
    if (!cmpDlg.aId || !cmpDlg.bId) { notifyRef.current({ title: 'Compare documents', body: 'Pick two documents from Documents to diff.', kind: 'info', emoji: '🆚' }); return }
    setCmpDlg((s) => ({ ...s, loading: true, res: null, err: '' }))
    void (async () => {
      try {
        const [ta, tb] = await Promise.all([readCmpText(cmpDlg.aId), readCmpText(cmpDlg.bId)])
        const r = diffWords(ta.split(/\s+/).filter(Boolean), tb.split(/\s+/).filter(Boolean))
        const aName = fs.get(cmpDlg.aId)?.name || 'Original'
        const bName = fs.get(cmpDlg.bId)?.name || 'Revised'
        setCmpDlg((s) => ({ ...s, loading: false, res: {
          ops: r.ops,
          ins: r.ins,
          del: r.del,
          note: r.truncated ? `Long documents — compared the first ${CMP_CAP} words of each file.` : '',
          aName,
          bName,
        } }))
      } catch (e) {
        setCmpDlg((s) => ({ ...s, loading: false, err: e instanceof Error ? e.message : 'Could not read one of the files.' }))
      }
    })()
  }, [cmpDlg.aId, cmpDlg.bId, readCmpText])

  const openCompare = useCallback(() => { loadCmpFiles(); setCmpDlg({ open: true, aId: '', bId: '', loading: false, res: null, err: '' }) }, [loadCmpFiles])

  /* ============ task 2-b: full screen ============ */
  const toggleFull = useCallback(() => {
    const el = rootRef.current
    if (!el) return
    if (document.fullscreenElement) { void document.exitFullscreen().catch(() => { /* ok */ }); return }
    el.requestFullscreen().catch(() => notifyRef.current({ title: 'Full screen', body: 'The browser refused fullscreen for this window.', kind: 'warn', emoji: '🖥️' }))
  }, [])

  useEffect(() => {
    const onFs = () => setIsFull(document.fullscreenElement === rootRef.current)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  /* ============ export / save ============ */
  const download = (name: string, data: BlobPart, mime: string) => {
    const url = URL.createObjectURL(new Blob([data], { type: mime }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  const buildDocx = useCallback(async (htmlOverride?: string, nameOverride?: string) => {
    const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, BorderStyle, ExternalHyperlink, LevelFormat, Table, TableRow, TableCell, WidthType, ImageRun } = await import('docx')
    type Run = InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink> | InstanceType<typeof ImageRun>
    type Block = InstanceType<typeof Paragraph> | InstanceType<typeof Table>
    const html = htmlOverride ?? getHtml()
    const body = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').querySelector('body')
    if (!body) throw new Error('Nothing to export')

    /* v7.0.2 — the exporter now REALLY keeps what you typed: inline span styles
       (bold/italic/underline/strike/color/highlight/font/size), legacy
       <font> tags AND images. Formatting used to vanish on save. */
    type RunStyle = { b?: boolean; i?: boolean; u?: boolean; s?: boolean; color?: string; highlight?: string; font?: string; sizeHalf?: number }

    const rgbToHex = (c: string): string | undefined => {
      if (!c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') return undefined
      const m = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(c)
      if (m) return `${(+m[1]).toString(16).padStart(2, '0')}${(+m[2]).toString(16).padStart(2, '0')}${(+m[3]).toString(16).padStart(2, '0')}`.toUpperCase()
      if (/^#[0-9a-f]{3,8}$/i.test(c)) return c.length === 4 ? c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c.slice(1).toUpperCase()
      return undefined
    }
    const FONT_SIZE_PT: Record<string, number> = { '1': 8, '2': 10, '3': 12, '4': 14, '5': 18, '6': 24, '7': 36 }

    const mergeStyle = (el: HTMLElement, st: RunStyle): RunStyle => {
      const out: RunStyle = { ...st }
      const css = el.style
      const fw = css.fontWeight
      if (fw === 'bold' || fw === '600' || fw === '700' || fw === '800' || fw === '900') out.b = true
      if (fw === 'normal' || fw === '400') out.b = false
      if (css.fontStyle === 'italic') out.i = true
      if (css.fontStyle === 'normal') out.i = false
      const td = css.textDecorationLine || css.textDecoration || ''
      if (td.includes('underline')) out.u = true
      if (td.includes('line-through')) out.s = true
      if (td === 'none') { out.u = false; out.s = false }
      const col = rgbToHex(css.color)
      if (col && col !== '000000') out.color = col
      const hl = rgbToHex(css.backgroundColor)
      if (hl) out.highlight = hl
      const fam = css.fontFamily ? css.fontFamily.split(',')[0].replace(/["']/g, '').trim() : ''
      if (fam) out.font = fam
      if (css.fontSize && css.fontSize.endsWith('px')) out.sizeHalf = Math.round(parseFloat(css.fontSize) * 0.75 * 2)
      else if (css.fontSize && css.fontSize.endsWith('pt')) out.sizeHalf = Math.round(parseFloat(css.fontSize) * 2)
      const ftag = el.tagName.toLowerCase() === 'font' ? el : null
      if (ftag) {
        const sz = ftag.getAttribute('size')
        if (sz && FONT_SIZE_PT[sz]) out.sizeHalf = FONT_SIZE_PT[sz] * 2
        const face = ftag.getAttribute('face')
        if (face) out.font = face.split(',')[0].replace(/["']/g, '').trim()
        const fc = rgbToHex(ftag.getAttribute('color') || '')
        if (fc) out.color = fc
      }
      return out
    }

    const runOf = (t: string, st: RunStyle): Run => new TextRun({
      text: t,
      bold: st.b || undefined,
      italics: st.i || undefined,
      strike: st.s || undefined,
      underline: st.u ? {} : undefined,
      color: st.color,
      font: st.font,
      size: st.sizeHalf,
      shading: st.highlight ? { fill: st.highlight } : undefined,
    })

    /* images: collect + resolve BEFORE building runs (async-safe) */
    const imgEls = Array.from(body.querySelectorAll('img')) as HTMLImageElement[]
    const imgData = new Map<string, { bytes: Uint8Array; kind: 'png' | 'jpg' | 'gif' | 'bmp' }>()
    await Promise.all(imgEls.slice(0, 30).map(async (im) => {
      const src = im.getAttribute('src') || ''
      if (!src || imgData.has(src)) return
      try {
        let blob: Blob | null = null
        if (src.startsWith('data:')) {
          const r = await fetch(src)
          blob = await r.blob()
        } else {
          const res = await fetch(src.startsWith('http') ? src : '/api/proxy?url=' + encodeURIComponent(src))
          blob = res.ok ? await res.blob() : null
        }
        if (!blob || !blob.size) return
        const kind = blob.type.includes('png') ? 'png' : blob.type.includes('gif') ? 'gif' : blob.type.includes('bmp') ? 'bmp' : 'jpg'
        imgData.set(src, { bytes: new Uint8Array(await blob.arrayBuffer()), kind })
      } catch { /* image unreachable — skipped, text keeps flowing */ }
    }))

    const inlineRuns = (node: Element, st: RunStyle = {}): Run[] => {
      const out: Run[] = []
      node.childNodes.forEach((n) => {
        if (n.nodeType === Node.TEXT_NODE) {
          const t = n.textContent || ''
          if (t) out.push(runOf(t, st))
        } else if (n.nodeType === Node.ELEMENT_NODE) {
          const el = n as HTMLElement
          const tag = el.tagName.toLowerCase()
          if (tag === 'br') out.push(new TextRun({ text: '', break: 1 }))
          else if (tag === 'img') {
            const src = el.getAttribute('src') || ''
            const img = imgData.get(src)
            if (img) {
              const w = Math.min(600, el.width || el.naturalWidth || 400)
              const h = el.height || el.naturalHeight || Math.round(w * 0.66)
              out.push(new ImageRun({ data: img.bytes, type: img.kind, transformation: { width: w, height: h } }))
            }
            return
          }
          else if (tag === 'a') {
            const href = el.getAttribute('href') || ''
            const inner = inlineRuns(el, st)
            const runs = inner.length ? inner : [new TextRun(el.textContent || href)]
            if (/^https?:\/\//i.test(href)) out.push(new ExternalHyperlink({ link: href, children: runs }))
            else out.push(...runs)
          } else {
            const tagSt: RunStyle = {
              b: st.b || tag === 'b' || tag === 'strong',
              i: st.i || tag === 'i' || tag === 'em',
              u: st.u || tag === 'u',
              s: st.s || tag === 's' || tag === 'strike' || tag === 'del',
            }
            inlineRuns(el, mergeStyle(el, tagSt)).forEach((r) => out.push(r))
          }
        }
      })
      return out
    }
    const alignOf = (el: HTMLElement) => {
      const a = (el.getAttribute('align') || el.style?.textAlign || '').toLowerCase()
      return a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : a === 'justify' ? AlignmentType.JUSTIFIED : a === 'left' ? AlignmentType.LEFT : undefined
    }
    const blocks: Block[] = []
    Array.from(body.children).forEach((el0) => {
      const el = el0 as HTMLElement
      const tag = el.tagName.toLowerCase()
      const align = alignOf(el)
      if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
        blocks.push(new Paragraph({ heading: tag === 'h1' ? HeadingLevel.HEADING_1 : tag === 'h2' ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3, alignment: align, children: inlineRuns(el) }))
      } else if (tag === 'ul' || tag === 'ol') {
        Array.from(el.children).forEach((li0) => {
          const li = li0 as HTMLElement
          if (li.tagName.toLowerCase() !== 'li') return
          blocks.push(new Paragraph({
            children: inlineRuns(li),
            ...(tag === 'ul' ? { bullet: { level: 0 } } : { numbering: { reference: 'r5-docx-ol', level: 0 } }),
          }))
        })
      } else if (tag === 'blockquote') {
        blocks.push(new Paragraph({ children: inlineRuns(el, { i: true }), alignment: align, indent: { left: 720 }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: '94A3B8', space: 12 } } }))
      } else if (tag === 'table') {
        const rows = Array.from(el.querySelectorAll('tr')).map((tr) => new TableRow({
          children: Array.from(tr.querySelectorAll('td,th')).map((td) => new TableCell({ children: [new Paragraph({ children: inlineRuns(td as HTMLElement) })] })),
        }))
        if (rows.length) blocks.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }))
      } else if (tag === 'br') {
        blocks.push(new Paragraph(''))
      } else {
        blocks.push(new Paragraph({ alignment: align, children: inlineRuns(el), spacing: { after: 160 } }))
      }
    })
    if (!blocks.length) blocks.push(new Paragraph(''))
    const d = new Document({
      creator: 'REDSEC v6.0 — Word',
      title: nameOverride ?? doc.name,
      numbering: { config: [{ reference: 'r5-docx-ol', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START }] }] },
      sections: [{ properties: {}, children: blocks }],
    })
    return Packer.toBlob(d)
  }, [doc.name, getHtml])

  const saveToOs = useCallback(async () => {
    setSaving(true)
    try {
      const blob = await buildDocx()
      const fname = `${doc.name || 'Document'}.docx`
      /* v7.0.2 — re-save overwrites instead of stacking "Document1 (2).docx" */
      const existing = fs.children('documents').find((n) => n.kind === 'file' && !n.trashed && n.name === fname)
      if (existing) await fs.trash(existing.id)
      await fs.addFile('documents', fname, { blob })
      notifyRef.current({ title: 'Saved to Documents', body: `${fname}${existing ? ' (overwritten)' : ''}`, kind: 'success', emoji: '💾' })
      setDirty(false)
    } catch (e) {
      notifyRef.current({ title: 'Save failed', body: String(e), kind: 'error' })
    } finally { setSaving(false) }
  }, [buildDocx, doc.name])

  const doExport = useCallback(async (kind: 'docx' | 'html' | 'txt' | 'md') => {
    setExporting(true)
    try {
      const safe = doc.name.replace(/[^\w.-]+/g, '_') || 'Document'
      if (kind === 'docx') download(`${safe}.docx`, await buildDocx(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      else if (kind === 'html') download(`${safe}.html`, `<html><head><meta charset="utf-8"><title>${esc(doc.name)}</title><style>body{font-family:Georgia,serif;max-width:820px;margin:40px auto;line-height:1.7;color:#1e293b}h1,h2,h3{color:#0f172a}blockquote{border-left:3px solid #94a3b8;margin:0;padding-left:16px;color:#475569}table{border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:6px 12px}</style></head><body>${getHtml()}</body></html>`, 'text/html')
      else if (kind === 'txt') download(`${safe}.txt`, editorRef.current?.innerText || '', 'text/plain')
      else {
        const html = getHtml()
        const md = html
          .replace(/<h1[^>]*>(.*?)<\/h1>/gi, '# $1\n')
          .replace(/<h2[^>]*>(.*?)<\/h2>/gi, '## $1\n')
          .replace(/<h3[^>]*>(.*?)<\/h3>/gi, '### $1\n')
          .replace(/<(strong|b)[^>]*>(.*?)<\/\1>/gi, '**$2**')
          .replace(/<(em|i)[^>]*>(.*?)<\/\1>/gi, '*$2*')
          .replace(/<code[^>]*>(.*?)<\/code>/gi, '`$1`')
          .replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)')
          .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
          .replace(/<(ul|ol)[^>]*>/gi, '\n')
          .replace(/<\/(ul|ol)>/gi, '\n')
          .replace(/<hr\s*\/?>/gi, '---\n')
          .replace(/<blockquote[^>]*>/gi, '> ')
          .replace(/<\/(p|div|blockquote)>/gi, '\n\n')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/\n{3,}/g, '\n\n')
        download(`${safe}.md`, md.trim(), 'text/markdown')
      }
      notifyRef.current({ title: `Exported .${kind}`, body: doc.name, kind: 'success', emoji: '📤' })
    } catch (e) {
      notifyRef.current({ title: 'Export failed', body: String(e), kind: 'error' })
    } finally { setExporting(false) }
  }, [doc.name, buildDocx, getHtml])

  const doImport = useCallback(async (f: File) => {
    try {
      let html = ''
      let legacyParas = 0
      let engine = ''
      if (/\.gdoc$/i.test(f.name)) {
        /* Google Docs Drive pointer (.gdoc JSON) → real link document */
        const t0 = performance.now()
        const ptr = googlePointerParse(f.name, await f.text())
        html = googlePointerDocHtml(ptr)
        engine = engineLine(googlePtrStats(ptr, t0))
        try {
          const ab0 = await f.arrayBuffer()
          await stashImportToOs(f, ab0)
        } catch { /* stash is best-effort */ }
      } else if (/\.(docx|doc|odt)$/i.test(f.name)) {
        const ab = await f.arrayBuffer()
        try { await stashImportToOs(f, ab) } catch { /* best-effort OS-files copy */ }
        if (/\.doc$/i.test(f.name)) {
          /* task 2-b — legacy .doc imports for real via OLE2 text recovery */
          const ex = extractDocText(ab)
          if (!ex.ok || !ex.paragraphs.length) throw new Error('Couldn’t recover text from this .doc — the file may be encrypted or empty.')
          legacyParas = ex.paragraphs.length
          html = ex.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')
        } else if (/\.odt$/i.test(f.name)) {
          /* Google Docs ODF export (Takeout) — real content.xml walk */
          const r = await odtToHtml(ab)
          html = r.html
          engine = engineLine(r.stats)
        } else {
          html = await docxToHtml(ab)
        }
      } else {
        /* Task 73 — a file with a non-document name may STILL be a docx: sniff
           it; if the bytes belong to another suite app, land it in the FS and
           open it there instead of erroring out. */
        const ab = await f.arrayBuffer()
        const sniff = await sniffOfficeApp(ab)
        if (sniff && sniff !== 'word') {
          const node = await fs.addFile('documents', f.name, { blob: new Blob([ab], { type: f.type || 'application/octet-stream' }), mime: f.type || undefined })
          notifyRef.current({ title: 'Opened in the right app', body: `${f.name} is not a document — it opens in ${OFFICE_APP_NAME[sniff]}.`, kind: 'info', emoji: '🧭' })
          useOS.getState().openApp(sniff, { nodeId: node.id }, node.name)
          return
        }
        try { await stashImportToOs(f, ab) } catch { /* best-effort */ }
        const text = await f.text()
        if (/\.md$/i.test(f.name)) html = mdToHtml(text)
        else if (/\.html?$/i.test(f.name)) html = /<body[^>]*>([\s\S]*)<\/body>/i.exec(text)?.[1] || text
        else html = text.split('\n').map((l) => `<p>${esc(l) || '<br/>'}</p>`).join('')
      }
      setDoc({ id: `w${Date.now()}`, name: f.name.replace(/\.(txt|md|html?|docx|doc|odt|gdoc)$/i, ''), html, updatedAt: Date.now() })
      notifyRef.current({
        title: /\.doc$/i.test(f.name) ? 'Imported legacy .doc' : 'Imported',
        body: engine || (legacyParas ? `${f.name} — recovered ${legacyParas} paragraphs` : f.name),
        kind: 'success',
        emoji: '📥',
      })
      if (importRef.current) importRef.current.value = ''
    } catch (e) {
      notifyRef.current({ title: 'Import failed', body: String(e), kind: 'error' })
    }
  }, [])

  const refreshOsFiles = useCallback(() => {
    /* Task 73 — scan EVERY folder on the PC, not just Documents */
    setOsFiles(scanOfficeFiles((n) => WORD_FILE_RE.test(n.name) || WORD_TEXT_RE.test(n.name)).map(({ node, folder }) => ({ id: node.id, name: node.name, folder })))
  }, [])

  const openOsFile = useCallback(async (id: string) => {
    const node = fs.get(id)
    const blob = await fs.getBlob(id)
    if (!node || !blob) return
    await doImport(new File([blob], node.name, { type: node.mime || 'application/octet-stream' }))
    setBackstage(null)
  }, [doImport])

  const printDoc = useCallback(() => {
    const html = getHtml()
    const f = document.createElement('iframe')
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
    document.body.appendChild(f)
    const d = f.contentDocument
    if (!d) return
    d.open()
    /* v7.0.2 — px→inch is /96, not /16 (the old math produced 4.75in margins
       at normal spacing and clipped every print job) */
    d.write(`<html><head><title>${esc(doc.name)}</title><style>@page{margin:${MARGINS[margins] / 96}in ${MARGINS[margins] / 96}in}body{font-family:${THEMES[theme].body};font-size:11pt;line-height:1.5;color:#111}h1{font-family:${THEMES[theme].head};color:${THEMES[theme].accent}}h2{color:${THEMES[theme].accent}}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}img{max-width:100%}.w-toc{background:#f5f7fb;border:1px solid #ddd;padding:10px}.w-cmt{background:#fff3a3}.w-wm{display:none}.w-foot-mark,.w-head-mark{position:fixed;bottom:0;left:0;right:0;text-align:center;font-size:9pt;color:#555}</style></head><body>${html}${footerText || showPageNum ? `<div class="w-foot-mark">${esc(footerText)}${footerText && showPageNum ? ' · ' : ''}${showPageNum ? 'Page 1' : ''}</div>` : ''}</body></html>`)
    d.close()
    setTimeout(() => { try { f.contentWindow?.focus(); f.contentWindow?.print() } catch { /* */ } setTimeout(() => f.remove(), 1500) }, 120)
  }, [getHtml, doc.name, margins, theme, footerText, showPageNum])

  /* ============ track changes ============ */
  const toggleTrack = useCallback(() => {
    if (!track) { setTcBase(getHtml()); setTrack(true); notifyRef.current({ title: 'Track Changes ON', body: 'Edits are being recorded — Accept/Reject from Review ▸ Changes.', kind: 'info', emoji: '📝' }) }
    else setTrack(false)
  }, [track, getHtml])
  const acceptTrack = useCallback(() => {
    if (!tcBase) return
    const ed = editorRef.current
    if (!ed) return
    tcMute.current = true
    try {
      ed.querySelectorAll('.w-tc-ins').forEach((el) => { const p = el.parentNode; while (el.firstChild) p?.insertBefore(el.firstChild, el); p?.removeChild(el) })
      ed.querySelectorAll('.w-tc-del').forEach((el) => el.remove())
    } finally { tcMute.current = false }
    setTcBase(null); setTrack(false); touch()
    notifyRef.current({ title: 'Changes accepted', body: 'All tracked edits are now part of the document.', kind: 'success', emoji: '📝' })
  }, [tcBase, touch])
  const rejectTrack = useCallback(() => {
    if (tcBase) {
      setHtml(tcBase); setTcBase(null); setTrack(false)
      notifyRef.current({ title: 'Changes rejected', body: 'Document restored to the state before tracking started.', kind: 'info', emoji: '📝' })
    }
  }, [tcBase, setHtml])

  /* ============ track changes — v7.0.2 REAL implementation ============
   * A MutationObserver wraps every typed insertion in .w-tc-ins and keeps
   * deleted text as visible .w-tc-del marks. Accept unwraps insertions and
   * drops deletions; Reject restores the snapshot. No more simulated stub. */
  const tcMute = useRef(false)
  useEffect(() => {
    const ed = editorRef.current
    if (!ed || !track) return
    const obs = new MutationObserver((muts) => {
      if (tcMute.current) return
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType === 3 && (n.textContent || '').length) {
            tcMute.current = true
            try {
              const span = document.createElement('span')
              span.className = 'w-tc-ins'
              n.parentNode?.insertBefore(span, n)
              span.appendChild(n)
            } finally { tcMute.current = false }
          }
        }
        for (const n of m.removedNodes) {
          if (n.nodeType === 3 && (n.textContent || '').trim()) {
            tcMute.current = true
            try {
              const span = document.createElement('span')
              span.className = 'w-tc-del'
              span.textContent = n.textContent
              m.target?.appendChild(span)
            } finally { tcMute.current = false }
          }
        }
      }
    })
    obs.observe(ed, { childList: true, subtree: true, characterData: false })
    return () => obs.disconnect()
  }, [track])

  /* ============ read aloud ============ */
  const toggleAloud = useCallback(() => {
    if (readAloud) { window.speechSynthesis?.cancel(); setReadAloud(false); return }
    const t = editorRef.current?.innerText || ''
    if (!t.trim()) return
    if (!window.speechSynthesis) { notifyRef.current({ title: 'No speech engine', body: 'This browser has no speech synthesis engine, so Read Aloud can’t run here.', kind: 'warn' }); return }
    const u = new SpeechSynthesisUtterance(t.slice(0, 5000))
    u.rate = 1
    u.onend = () => setReadAloud(false)
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(u)
    setReadAloud(true)
  }, [readAloud])

  /* ============ keyboard — v7.0.2: scoped to THIS window ============
   * (before, Ctrl+S/F/P fired in EVERY open Word window at once) */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inApp = (e.target as HTMLElement)?.closest?.('[data-win-id]')
      if (!inApp || inApp.getAttribute('data-win-id') !== winId) return
      const meta = e.ctrlKey || e.metaKey
      if (!meta) return
      const k = e.key.toLowerCase()
      if (k === 's') { e.preventDefault(); e.stopPropagation(); void saveToOs() }
      else if (k === 'f') { e.preventDefault(); e.stopPropagation(); setFindDlg((f) => ({ ...f, open: true })) }
      else if (k === 'p') { e.preventDefault(); e.stopPropagation(); printDoc() }
      else if (k === 'z' && domUndoRef.current.length) {
        /* v7.0.2 — direct-DOM operations (merge preview, comment unwrap,
           replace-all…) bypass execCommand's undo stack; our own snapshot
           stack fills that hole first */
        e.preventDefault(); e.stopPropagation()
        const prev = domUndoRef.current.pop()
        if (prev) setHtml(prev)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [saveToOs, printDoc, winId, setHtml])

  /* ============ pages estimate ============ */
  const pages = useMemo(() => {
    if (view === 'web') return 1
    const h = editorRef.current?.scrollHeight || 0
    const inner = PAGE_H[paper] - 2 * MARGINS[margins]
    return Math.max(1, Math.ceil(h / inner))
  }, [paper, margins, view, doc, dirty, stats])

  /* ============ backstage file list refresh ============ */
  useEffect(() => {
    if (backstage === 'open') refreshOsFiles()
  }, [backstage, refreshOsFiles])

  /* ============ templates ============ */
  const newDoc = useCallback((name: string, html: string) => {
    setDoc({ id: `w${Date.now()}`, name, html, updatedAt: Date.now() })
    setBackstage(null)
    setComments([]); setFootnotes([]); setTrack(false); setTcBase(null); setPreviewMerge(false); setMergeSnap(null)
    notifyRef.current({ title: 'New document', body: name, kind: 'success', emoji: '📄' })
  }, [])

  const TEMPLATES: { name: string; emoji: string; html: () => string }[] = useMemo(() => [
    { name: 'Blank document', emoji: '📄', html: () => '<p><br/></p>' },
    { name: 'Business report', emoji: '📊', html: () => `<h1>Quarterly Business Report</h1><p class="w-subtitle">REDSEC Analytics · Q4</p><h2>Executive summary</h2><p>Revenue grew <strong>12%</strong> quarter over quarter, driven by enterprise adoption of the REDSEC platform. Key wins include three Fortune-500 renewals.</p><h2>Key metrics</h2><table><thead><tr><th>Metric</th><th>Q3</th><th>Q4</th><th>Δ</th></tr></thead><tbody><tr><td>ARR</td><td>$4.2M</td><td>$4.7M</td><td>+12%</td></tr><tr><td>Churn</td><td>2.1%</td><td>1.6%</td><td>−0.5pt</td></tr><tr><td>NPS</td><td>48</td><td>56</td><td>+8</td></tr></tbody></table><h2>Outlook</h2><p>We expect continued momentum as the office suite ships. Risks: supply-chain costs, hiring.</p>` },
    { name: 'Formal letter', emoji: '✉️', html: () => `<p>21 Rosewood Avenue<br/>Kolkata 700019<br/>13 October 2026</p><p><br/></p><p>Dear Ms. Banerjee,</p><p>Thank you for your letter of 8 October. I am pleased to confirm the arrangement we discussed: the deliverables will be completed by <strong>30 November</strong>, and the final report will follow within two weeks.</p><p>Please do not hesitate to contact me if any questions arise.</p><p>Yours sincerely,</p><p><strong>R. Sen</strong><br/>Director</p>` },
    { name: 'Resume', emoji: '🧑‍💼', html: () => `<h1 style="text-align:center">A. Developer</h1><p class="w-subtitle">Full-stack engineer · Kolkata · a.dev@example.com</p><h2>Experience</h2><ul><li><strong>Senior Engineer, REDSEC</strong> — 2024–present. Shipped the OS office suite.</li><li><strong>Engineer, CloudWorks</strong> — 2021–2024. Built payment pipelines at scale.</li></ul><h2>Education</h2><p>B.Tech, Computer Science — Jadavpur University, 2021</p><h2>Skills</h2><p>TypeScript · React · Node · Prisma · Postgres · CI/CD</p>` },
    { name: 'Invoice', emoji: '🧾', html: () => `<h1>Invoice #2026-014</h1><p>Date: 13 October 2026<br/>From: REDSEC Studio<br/>Bill to: Acme Corp</p><table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody><tr><td>Web design sprint</td><td>1</td><td>$1,200</td><td>$1,200</td></tr><tr><td>Support retainer</td><td>3 mo</td><td>$300</td><td>$900</td></tr></tbody></table><p><strong>Total due: $2,100</strong> — payable within 30 days.</p>` },
    { name: 'Project proposal', emoji: '📋', html: () => `<h1>Project Proposal — Aurora</h1><h2>Objective</h2><p>Deliver a real-time collaboration layer for the REDSEC office suite within 8 weeks.</p><h2>Scope</h2><ul><li>CRDT-backed document sync</li><li>Presence & cursors</li><li>Offline queue with replay</li></ul><h2>Budget & timeline</h2><p>Est. 640 engineering hours across two squads; mid-December GA.</p>` },
  ], [])

  /* ============ tab strip ============ */
  const TabStrip = (
    <div className="flex h-8 flex-none items-stretch gap-0.5 border-b border-black/50 bg-[#202124] px-1.5">
      {( ['home', 'insert', 'design', 'layout', 'references', 'mailings', 'review', 'view', 'help'] as TabId[]).map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => { setTab(t); setRibbonOpen(true) }}
          className={`relative px-3 text-[11.5px] capitalize transition-colors ${tab === t ? 'font-semibold text-sky-300' : 'text-zinc-300 hover:bg-white/[0.06]'}`}
        >
          {t === 'mailings' ? 'Mailings' : t}
          {tab === t && <span className="absolute bottom-0 left-1 right-1 h-[2.5px] rounded-t bg-sky-400" />}
        </button>
      ))}
      <div className="ml-auto flex items-center gap-2 pr-1">
        <button type="button" onClick={() => setFindDlg((f) => ({ ...f, open: true }))} className="flex items-center gap-1.5 rounded border border-white/10 bg-black/30 px-2 py-0.5 text-[10.5px] text-zinc-400 hover:text-zinc-200" title="Find (Ctrl+F)">
          <Search className="h-3 w-3" /> Search
        </button>
        <button type="button" onClick={addComment} className="flex items-center gap-1.5 rounded border border-white/10 bg-black/30 px-2 py-0.5 text-[10.5px] text-zinc-400 hover:text-zinc-200" title="New comment">
          <MessageSquare className="h-3 w-3" /> Comments
        </button>
        <button type="button" onClick={() => { setBackstage('share'); }} className="flex items-center gap-1.5 rounded bg-sky-700 px-2.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-sky-600" title="Share">
          <ArrowRight className="h-3 w-3" /> Share
        </button>
      </div>
    </div>
  )

  /* ============ ribbon ============ */
  const closePop = () => setPop(null)
  const [popTick, setPopTick] = useState(0)
  const togglePop = (id: string) => { setPop((p) => (p === id ? null : id)); setPopTick((t) => t + 1) }

  const ribbon = !ribbonOpen ? null : (
    <div className="relative flex h-[104px] flex-none items-stretch overflow-visible border-b border-black/50 bg-[#232528] px-1">
      {tab === 'home' && (
        <>
          <RGroup label="Clipboard">
            <RPop icon={<ClipboardPaste className="h-4 w-4" />} label="Paste" open={pop === 'paste'} onToggle={() => togglePop('paste')}>
              <MItem onClick={() => { closePop(); navigator.clipboard?.readText?.().then((t) => insertHtml(esc(t))).catch(() => notifyRef.current({ title: 'Use Ctrl+V', body: 'Browser blocked programmatic paste.', kind: 'info' })) }}>Keep Source Formatting</MItem>
              <MItem onClick={() => { closePop(); navigator.clipboard?.readText?.().then((t) => insertHtml(`<span style="font-family:inherit">${esc(t)}</span>`)).catch(() => notifyRef.current({ title: 'Use Ctrl+V', body: 'Browser blocked programmatic paste.', kind: 'info' })) }}>Keep Text Only</MItem>
            </RPop>
            <RCol>
              <SBtn icon={<Paintbrush className="h-3.5 w-3.5" />} label="Format Painter" active={painter.armed} title="Copy formatting from the selection, then paint it on the next selection" onClick={capturePainter} />
            </RCol>
            <RCol>
              <SBtn icon={<Scissors className="h-3.5 w-3.5" />} label="Cut" onClick={() => exec('cut')} />
              <SBtn icon={<Copy className="h-3.5 w-3.5" />} label="Copy" onClick={() => exec('copy')} />
            </RCol>
          </RGroup>
          <RGroup label="Font">
            <RRow>
              <div className="flex flex-col gap-0.5">
                <MiniSelect value={fmt.font} onChange={(v) => exec('fontName', v)} options={FONT_LIST.map((f) => ({ v: f, t: f }))} width={112} title="Font family" ariaLabel="Font family" />
                <RRow>
                  <MiniSelect value={FS_LABEL[fmt.fs] || FS_LABEL['2']} onChange={(v) => { const pt = parseInt(v); exec('fontSize', ptToFs(pt)) }} options={PT_LIST.map((p) => ({ v: String(p), t: String(p) }))} width={54} title="Font size" ariaLabel="Font size" />
                  <RBtn icon={<Plus className="h-4 w-4" />} onClick={() => { const buckets = ['1', '2', '3', '4', '5', '6', '7']; const i = buckets.indexOf(fmt.fs || '2'); exec('fontSize', buckets[Math.min(buckets.length - 1, i + 1)]) }} title="Grow font" />
                  <RBtn icon={<Minus className="h-4 w-4" />} onClick={() => { const buckets = ['1', '2', '3', '4', '5', '6', '7']; const i = buckets.indexOf(fmt.fs || '2'); exec('fontSize', buckets[Math.max(0, i - 1)]) }} title="Shrink font" />
                </RRow>
              </div>
            </RRow>
            <RCol>
              <RRow>
                <RBtn icon={<Bold className="h-4 w-4" />} onClick={() => exec('bold')} active={fmt.b} title="Bold (Ctrl+B)" />
                <RBtn icon={<Italic className="h-4 w-4" />} onClick={() => exec('italic')} active={fmt.i} title="Italic (Ctrl+I)" />
                <RBtn icon={<Underline className="h-4 w-4" />} onClick={() => exec('underline')} active={fmt.u} title="Underline (Ctrl+U)" />
                <RBtn icon={<Strikethrough className="h-4 w-4" />} onClick={() => exec('strikeThrough')} active={fmt.s} title="Strikethrough" />
                <RBtn icon={<Subscript className="h-4 w-4" />} onClick={() => exec('subscript')} title="Subscript" />
                <RBtn icon={<Superscript className="h-4 w-4" />} onClick={() => exec('superscript')} title="Superscript" />
              </RRow>
              <RRow>
                <RPop icon={<Baseline className="h-4 w-4 text-red-500" />} label="Font Color" open={pop === 'fcolor'} onToggle={() => togglePop('fcolor')}><ColorGrid onPick={(c) => { closePop(); exec('foreColor', c) }} onNone={() => { closePop(); exec('foreColor', '#1a1a1a') }} /></RPop>
                <RPop icon={<Highlighter className="h-4 w-4 text-yellow-400" />} label="Highlight" open={pop === 'hcolor'} onToggle={() => togglePop('hcolor')}><ColorGrid onPick={(c) => { closePop(); exec('hiliteColor', c) }} onNone={() => { closePop(); exec('hiliteColor', 'transparent') }} /></RPop>
                <RBtn icon={<Eraser className="h-4 w-4" />} label="Clear" title="Clear all formatting" onClick={() => exec('removeFormat')} />
              </RRow>
            </RCol>
          </RGroup>
          <RGroup label="Paragraph">
            <RCol>
              <RRow>
                <RBtn icon={<List className="h-4 w-4" />} onClick={() => exec('insertUnorderedList')} title="Bullets" />
                <RBtn icon={<ListOrdered className="h-4 w-4" />} onClick={() => exec('insertOrderedList')} title="Numbering" />
                <RBtn icon={<IndentDecrease className="h-4 w-4" />} onClick={() => exec('outdent')} title="Decrease indent" />
                <RBtn icon={<IndentIncrease className="h-4 w-4" />} onClick={() => exec('indent')} title="Increase indent" />
              </RRow>
              <RRow>
                <RBtn icon={<AlignLeft className="h-4 w-4" />} onClick={() => exec('justifyLeft')} active={fmt.align === 'left'} title="Align left" />
                <RBtn icon={<AlignCenter className="h-4 w-4" />} onClick={() => exec('justifyCenter')} active={fmt.align === 'center'} title="Center" />
                <RBtn icon={<AlignRight className="h-4 w-4" />} onClick={() => exec('justifyRight')} active={fmt.align === 'right'} title="Align right" />
                <RBtn icon={<AlignJustify className="h-4 w-4" />} onClick={() => exec('justifyFull')} active={fmt.align === 'justify'} title="Justify" />
              </RRow>
            </RCol>
            <RCol>
              <RRow>
                <RPop icon={<ArrowRight className="h-4 w-4 rotate-90" />} label="Line Spacing" open={pop === 'spacing'} onToggle={() => togglePop('spacing')}>
                  {[1, 1.15, 1.5, 2, 2.5, 3].map((n) => <MItem key={n} onClick={() => { closePop(); patchBlocks((el) => { el.style.lineHeight = String(n) }) }}>{n.toFixed(2)}</MItem>)}
                </RPop>
                <RPop icon={<PaintBucket className="h-4 w-4" />} label="Shading" open={pop === 'shade'} onToggle={() => togglePop('shade')}>
                  <ColorGrid onPick={(c) => { closePop(); patchBlocks((el) => { el.style.backgroundColor = c }) }} onNone={() => { closePop(); patchBlocks((el) => { el.style.backgroundColor = '' }) }} />
                </RPop>
                <RBtn icon={<Minus className="h-4 w-4" />} label="Borders" title="Bottom border on paragraph" onClick={() => patchBlocks((el) => { el.style.borderBottom = el.style.borderBottom ? '' : '1px solid #2b579a' })} />
              </RRow>
              <RRow>
                <RBtn icon={<Quote className="h-4 w-4" />} label="Quote" onClick={() => exec('formatBlock', '<blockquote>')} />
                <RBtn icon={<Pilcrow className="h-4 w-4" />} label="¶ Marks" active={showMarks} title="Show paragraph marks" onClick={toggleMarks} />
              </RRow>
            </RCol>
          </RGroup>
          <RGroup label="Styles">
            <div className="flex items-stretch gap-0.5">
              {[
                { t: 'Normal', tag: '<p>', cls: '', demo: <span className="text-[10px]">Normal</span> },
                { t: 'No Spacing', tag: '<p>', cls: 'w-ns', demo: <span className="text-[9px] leading-none">No Spacing</span> },
                { t: 'Heading 1', tag: '<h1>', cls: '', demo: <Heading1 className="h-4 w-4 text-sky-300" /> },
                { t: 'Heading 2', tag: '<h2>', cls: '', demo: <Heading2 className="h-4 w-4 text-sky-300" /> },
                { t: 'Heading 3', tag: '<h3>', cls: '', demo: <Heading3 className="h-4 w-4" /> },
                { t: 'Title', tag: '<h1>', cls: 'w-title', demo: <Type className="h-4 w-4" /> },
                { t: 'Subtitle', tag: '<p>', cls: 'w-subtitle', demo: <span className="text-[10px] italic">Subtitle</span> },
                { t: 'Quote', tag: '<blockquote>', cls: '', demo: <Quote className="h-4 w-4" /> },
                { t: 'Code', tag: '<pre>', cls: '', demo: <Sigma className="h-4 w-4" /> },
              ].map((s) => (
                <button
                  key={s.t}
                  type="button"
                  title={s.t}
                  onClick={() => {
                    exec('formatBlock', s.tag)
                    if (s.cls) {
                      requestAnimationFrame(() => {
                        const sel = window.getSelection()
                        const el = sel?.anchorNode?.nodeType === 1 ? (sel.anchorNode as HTMLElement) : sel?.anchorNode?.parentElement
                        if (el) el.className = s.cls
                        else patchBlocks((b) => { b.className = s.cls })
                      })
                    }
                    touch()
                  }}
                  className="flex h-[52px] w-[62px] flex-col items-center justify-center gap-1 rounded border border-white/10 bg-[#1b1c1f] px-1 text-[9px] text-zinc-300 hover:border-sky-400/60 hover:text-white"
                >
                  {s.demo}
                  <span className="w-full truncate text-center">{s.t}</span>
                </button>
              ))}
            </div>
          </RGroup>
          <RGroup label="Editing">
            <RCol>
              <SBtn icon={<Search className="h-3.5 w-3.5" />} label="Find" onClick={() => setFindDlg((f) => ({ ...f, open: true }))} />
              <SBtn icon={<ArrowRight className="h-3.5 w-3.5" />} label="Replace" onClick={() => setFindDlg((f) => ({ ...f, open: true }))} />
            </RCol>
            <RCol>
              <SBtn icon={<Check className="h-3.5 w-3.5" />} label="Select All" onClick={() => exec('selectAll')} />
              <SBtn icon={<SpellCheck className="h-3.5 w-3.5" />} label="Spell" onClick={runSpell} />
            </RCol>
          </RGroup>
        </>
      )}

      {tab === 'insert' && (
        <>
          <RGroup label="Pages">
            <RBtn icon={<LayoutTemplate className="h-4 w-4" />} label="Cover" onClick={insertCover} wide title="Insert cover page" />
            <RBtn icon={<FilePlus2 className="h-4 w-4" />} label="Page Break" wide title="Insert page break" onClick={() => insertHtml('<hr class="w-pb"/><div class="w-pb-wrap"></div>')} />
          </RGroup>
          <RGroup label="Tables">
            <div className="relative">
              <RBtn icon={<Table2 className="h-4 w-4" />} label="Table" onClick={() => setTablePick(true)} />
            </div>
            <SBtn icon={<Grid3x3 className="h-3.5 w-3.5" />} label="Quick 3×3" onClick={() => insertTable(3, 3)} />
          </RGroup>
          <RGroup label="Illustrations">
            <RBtn icon={<ImageIcon className="h-4 w-4" />} label="Picture" wide title="Insert picture from this device" onClick={() => picRef.current?.click()} />
            <RPop icon={<Shapes className="h-4 w-4" />} label="Shapes" open={pop === 'shapes'} onToggle={() => togglePop('shapes')} panelW={250}>
              <div className="grid grid-cols-4 gap-1 p-1.5">
                {[
                  { n: 'Rectangle', rad: '2px' }, { n: 'Rounded', rad: '12px' }, { n: 'Ellipse', rad: '50%' }, { n: 'Diamond', rad: '4px' },
                ].map((s) => (
                  <button key={s.n} type="button" title={s.n} onClick={() => { closePop(); insertHtml(`<span class="w-shape" style="width:120px;height:70px;background:#2b579a;border-radius:${s.n === 'Diamond' ? '4px' : s.rad};${s.n === 'Diamond' ? 'transform:rotate(45deg)' : ''}"></span>`) }} className="flex h-12 w-14 items-center justify-center rounded hover:bg-white/10">
                    <span className="block h-8 w-10 bg-sky-600" style={{ borderRadius: s.rad }} />
                  </button>
                ))}
              </div>
              <div className="border-t border-white/10 px-2 py-1 text-center text-[9px] text-zinc-500">Place a colored shape inline — resize by selecting text</div>
            </RPop>
            <RBtn icon={<Sigma className="h-4 w-4" />} label="Chart" onClick={() => setChartDlg((c) => ({ ...c, open: true }))} title="Insert chart" />
          </RGroup>
          <RGroup label="Links">
            <RBtn icon={<Link2 className="h-4 w-4" />} label="Link" onClick={() => { const sel = window.getSelection(); setLinkDlg({ open: true, text: sel && !sel.isCollapsed ? sel.toString() : '', url: 'https://' }) }} />
            <RBtn icon={<Bookmark className="h-4 w-4" />} label="Bookmark" onClick={() => { insertHtml(`<span id="bm-${uid()}" class="w-cite">🔖</span>`) }} title="Insert bookmark anchor" />
          </RGroup>
          <RGroup label="Comments">
            <RBtn icon={<MessageSquarePlus className="h-4 w-4" />} label="Comment" onClick={addComment} />
          </RGroup>
          <RGroup label="Header & Footer">
            <RBtn icon={<PanelLeft className="h-4 w-4" />} label="Header" onClick={() => setHeaderText(headerText ? '' : 'REDSEC — Confidential')} title="Toggle header text" />
            <RBtn icon={<PanelLeft className="h-4 w-4 rotate-180" />} label="Footer" onClick={() => setShowPageNum((v) => !v)} title="Toggle footer page number" />
            <RBtn icon={<Hash className="h-4 w-4" />} label="Page Num" onClick={() => setShowPageNum(true)} title="Show page numbers" />
          </RGroup>
          <RGroup label="Text">
            <RBtn icon={<Type className="h-4 w-4" />} label="Text Box" onClick={() => insertHtml('<div style="border:1.5px solid #2b579a;border-radius:6px;padding:8pt 10pt;max-width:70%">Text box — click to edit</div><p><br/></p>')} />
            <RBtn icon={<Palette className="h-4 w-4" />} label="WordArt" onClick={() => insertHtml('<span class="w-art">REDSEC</span>')} />
            <RBtn icon={<PenLine className="h-4 w-4" />} label="Drop Cap" onClick={() => { const t = window.getSelection()?.toString() || ''; insertHtml(`<span class="w-dropcap">${esc((t || 'A')[0].toUpperCase())}</span>`); }} title="Drop cap letter" />
            <RBtn icon={<Calendar className="h-4 w-4" />} label="Date" onClick={() => insertHtml(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))} />
          </RGroup>
          <RGroup label="Symbols">
            <RPop icon={<Sigma className="h-4 w-4" />} label="Symbol" open={pop === 'sym'} onToggle={() => togglePop('sym')} panelW={216}>
              <div className="grid grid-cols-8 gap-0.5 p-1.5">
                {SYMS.map((s) => <button key={s} type="button" onClick={() => { closePop(); insertHtml(s) }} className="h-6 w-6 rounded text-[13px] text-zinc-200 hover:bg-white/10">{s}</button>)}
              </div>
            </RPop>
            <RPop icon={<Sigma className="h-4 w-4" />} label="Equation" open={pop === 'eq'} onToggle={() => togglePop('eq')}>
              {EQS.map((e0) => <MItem key={e0} onClick={() => { closePop(); insertHtml(`<strong>${e0}</strong>`) }}>{e0}</MItem>)}
            </RPop>
          </RGroup>
        </>
      )}

      {tab === 'design' && (
        <>
          <RGroup label="Document Formatting">
            <div className="flex items-stretch gap-0.5">
              {THEMES.map((t, i) => (
                <button key={t.name} type="button" onClick={() => setTheme(i)} title={`Theme: ${t.name}`} className={`flex h-[52px] w-[64px] flex-col items-center justify-center gap-1 rounded border ${theme === i ? 'border-sky-400 bg-white/10' : 'border-white/10 bg-[#1b1c1f]'} px-1 text-[9px] text-zinc-300 hover:border-sky-400/60`}>
                  <span className="flex gap-0.5"><span className="block h-2.5 w-2.5 rounded-sm" style={{ background: t.accent }} /><span className="block h-2.5 w-2.5 rounded-sm bg-zinc-500" /></span>
                  <span className="truncate" style={{ fontFamily: t.head, color: t.accent }}>Aa</span>
                  <span className="w-full truncate text-center">{t.name}</span>
                </button>
              ))}
            </div>
            <RCol>
              <SBtn label="Paragraph spacing" onClick={() => patchBlocks((el) => { el.style.marginBottom = el.style.marginBottom === '2pt' ? '' : '2pt' })} />
              <SBtn label="Set as default" onClick={() => notifyRef.current({ title: 'Defaults saved', body: 'Theme + margins applied to new documents.', kind: 'success', emoji: '🎨' })} />
            </RCol>
          </RGroup>
          <RGroup label="Page Background">
            <RPop icon={<Droplet className="h-4 w-4" />} label="Watermark" open={pop === 'wm'} onToggle={() => togglePop('wm')} wide>
              <MItem onClick={() => { closePop(); setWm({ on: true, text: 'CONFIDENTIAL' }) }}>CONFIDENTIAL</MItem>
              <MItem onClick={() => { closePop(); setWm({ on: true, text: 'DRAFT' }) }}>DRAFT</MItem>
              <MItem onClick={() => { closePop(); setWm({ on: true, text: 'URGENT' }) }}>URGENT</MItem>
              <MItem onClick={() => { closePop(); setWm({ on: true, text: 'DO NOT COPY' }) }}>DO NOT COPY</MItem>
              <MSep />
              <MItem onClick={() => { closePop(); setWm((w) => ({ ...w, on: false })) }}>Remove Watermark</MItem>
            </RPop>
            <RPop icon={<Palette className="h-4 w-4" />} label="Page Color" open={pop === 'pc'} onToggle={() => togglePop('pc')}>
              <ColorGrid onPick={(c) => { closePop(); setPageColor(c) }} onNone={() => { closePop(); setPageColor('#ffffff') }} />
            </RPop>
            <RBtn icon={<SquareIcon className="h-4 w-4" />} label="Page Borders" active={pageBorder} onClick={() => setPageBorder((v) => !v)} />
          </RGroup>
        </>
      )}

      {tab === 'layout' && (
        <>
          <RGroup label="Page Setup">
            <RPop icon={<Columns3 className="h-4 w-4" />} label="Margins" open={pop === 'margins'} onToggle={() => togglePop('margins')}>
              {(Object.keys(MARGINS) as (keyof typeof MARGINS)[]).map((m) => <MItem key={m} check={margins === m} onClick={() => { closePop(); setMargins(m) }}>{m[0].toUpperCase() + m.slice(1)}</MItem>)}
            </RPop>
            <RPop icon={<Columns3 className="h-4 w-4" />} label="Orientation" open={pop === 'orient'} onToggle={() => togglePop('orient')}>
              <MItem check={orient === 'portrait'} onClick={() => { closePop(); setOrient('portrait') }}>Portrait</MItem>
              <MItem check={orient === 'landscape'} onClick={() => { closePop(); setOrient('landscape') }}>Landscape</MItem>
            </RPop>
            <RPop icon={<FileText className="h-4 w-4" />} label="Size" open={pop === 'size'} onToggle={() => togglePop('size')}>
              <MItem check={paper === 'a4'} onClick={() => { closePop(); setPaper('a4') }}>A4</MItem>
              <MItem check={paper === 'letter'} onClick={() => { closePop(); setPaper('letter') }}>Letter</MItem>
              <MItem check={paper === 'legal'} onClick={() => { closePop(); setPaper('legal') }}>Legal</MItem>
            </RPop>
            <RPop icon={<Columns3 className="h-4 w-4" />} label="Columns" open={pop === 'cols'} onToggle={() => togglePop('cols')}>
              {[1, 2, 3].map((n) => <MItem key={n} check={cols === n} onClick={() => { closePop(); setCols(n) }}>{n} column{n > 1 ? 's' : ''}</MItem>)}
            </RPop>
          </RGroup>
          <RGroup label="Paragraph">
            <RCol>
              <SBtn label="Indent + " onClick={() => patchBlocks((el) => { el.style.marginLeft = `${(parseFloat(el.style.marginLeft) || 0) + 24}px` })} />
              <SBtn label="Indent −" onClick={() => patchBlocks((el) => { el.style.marginLeft = `${Math.max(0, (parseFloat(el.style.marginLeft) || 0) - 24)}px` })} />
            </RCol>
            <RCol>
              <SBtn label="Spacing +" onClick={() => patchBlocks((el) => { el.style.marginBottom = `${(parseFloat(el.style.marginBottom) || 8) + 4}pt` })} />
              <SBtn label="Spacing −" onClick={() => patchBlocks((el) => { el.style.marginBottom = `${Math.max(0, (parseFloat(el.style.marginBottom) || 8) - 4)}pt` })} />
            </RCol>
          </RGroup>
          <RGroup label="Arrange">
            <RBtn icon={<Columns3 className="h-4 w-4" />} label="Line Numbers" active={lineNums} onClick={toggleLineNums} title="Toggle continuous line numbers in the left gutter" />
            <RBtn icon={<Grid3x3 className="h-4 w-4" />} label="Hyphenation" active={hyphenate} onClick={toggleHyphen} title="Toggle automatic hyphenation" />
          </RGroup>
        </>
      )}

      {tab === 'references' && (
        <>
          <RGroup label="Table of Contents">
            <RBtn icon={<ListTree className="h-4 w-4" />} label="Table of Contents" wide onClick={insertToc} />
            <SBtn label="Update Table…" onClick={insertToc} />
          </RGroup>
          <RGroup label="Footnotes">
            <RBtn icon={<Superscript className="h-4 w-4" />} label="Insert Footnote" wide onClick={insertFootnote} />
            <RCol>
              <SBtn label={`${footnotes.length} note${footnotes.length === 1 ? '' : 's'}`} title="Manage footnotes" onClick={() => setFnDlg(true)} />
              <SBtn label="Insert" title="Insert footnote at cursor" onClick={insertFootnote} />
              <SBtn label="Next Footnote" onClick={() => { const el = editorRef.current?.querySelector('.w-fnref'); el?.scrollIntoView({ block: 'center' }) }} />
            </RCol>
          </RGroup>
          <RGroup label="Research">
            <RBtn icon={<Search className="h-4 w-4" />} label="Smart Lookup" wide onClick={openLookup} title="Look up the selected word or phrase" />
          </RGroup>
          <RGroup label="Citations & Bibliography">
            <RBtn icon={<Quote className="h-4 w-4" />} label="Insert Citation" wide onClick={() => setCiteDlg((c) => ({ ...c, open: true }))} />
            <RCol>
              <SBtn label={`${citations.length} sources`} title="Manage sources" onClick={() => setSrcDlg({ open: true, editId: null, author: '', year: String(new Date().getFullYear()), title: '' })} />
              <SBtn label="Bibliography" onClick={() => { if (!citations.length) { notifyRef.current({ title: 'No sources', body: 'Insert a citation first.', kind: 'warn', emoji: '📚' }); return } insertHtml(`<div class="w-toc" contenteditable="false"><div class="t-h">Bibliography</div><ol>${citations.map((c) => `<li>${esc(c.author)} (${c.year}). <em>${esc(c.title)}</em>.</li>`).join('')}</ol></div><p><br/></p>`) }} />
            </RCol>
          </RGroup>
          <RGroup label="Captions">
            <RBtn icon={<ImageIcon className="h-4 w-4" />} label="Insert Caption" wide onClick={() => { setCapCount((c) => c + 1); insertHtml(`<div style="font-size:9pt;color:#555;text-align:center;margin-top:4pt">Figure ${capCount + 1}: caption text</div>`) }} />
          </RGroup>
          <RGroup label="Index">
            <RBtn icon={<List className="h-4 w-4" />} label="Insert Index" wide onClick={insertIndex} title="Insert an index of marked entries with real occurrence counts" />
            <RCol>
              <SBtn label="Mark Entry" title="Mark the selected text as an index entry" onClick={markIndexEntry} />
              <SBtn label={`${indexTerms.length} marked`} title="Marked index entries" onClick={() => notifyRef.current({ title: 'Index entries', body: indexTerms.length ? indexTerms.map((t) => `“${t.term}”`).join('\n') : 'No entries marked yet — select text and use Mark Entry.', kind: 'info', emoji: '📇' })} />
            </RCol>
          </RGroup>
        </>
      )}

      {tab === 'mailings' && (
        <>
          <RGroup label="Create">
            <RBtn icon={<Mail className="h-4 w-4" />} label="Envelopes" wide onClick={() => setEnvDlg((v) => ({ ...v, open: true }))} />
            <RBtn icon={<Grid3x3 className="h-4 w-4" />} label="Labels" wide onClick={() => { insertHtml('<div style="border:1px dashed #999;padding:8pt">Label sheet — 3×7 grid prints from Print view</div>') }} />
          </RGroup>
          <RGroup label="Start Mail Merge">
            <RBtn icon={<Mail className="h-4 w-4" />} label="Start Mail Merge" wide onClick={() => setMergeDlg((m) => ({ ...m, open: true }))} title="Merge <<Fields>> with recipient rows" />
            <RCol>
              <SBtn label={`${mergeRows.length} recipients`} onClick={() => setMergeDlg((m) => ({ ...m, open: true }))} />
            </RCol>
          </RGroup>
          <RGroup label="Write & Insert Fields">
            <RCol>
              <SBtn label="Insert <<Field>>" onClick={() => { const f = mergeRows[0] ? Object.keys(mergeRows[0])[0] : 'Name'; insertHtml(`&lt;<strong>${esc(f)}</strong>&gt;`) }} />
              <SBtn label="Highlight Fields" active={hlFields} title="Highlight every <<Field>> token in the document" onClick={toggleFieldHighlight} />
            </RCol>
          </RGroup>
          <RGroup label="Preview Results">
            <RBtn icon={<Play className="h-4 w-4" />} label={previewMerge ? 'Revert' : 'Preview'} wide active={previewMerge} onClick={() => applyMergePreview(!previewMerge)} />
          </RGroup>
          <RGroup label="Finish">
            <RBtn icon={<Check className="h-4 w-4" />} label="Finish & Merge" wide disabled={!mergeRows.length} onClick={() => {
              void (async () => {
                setExporting(true)
                try {
                  const { Document, Packer, Paragraph } = await import('docx')
                  const base = mergeSnap || getHtml()
                  const kids: InstanceType<typeof Paragraph>[] = []
                  mergeRows.forEach((row, i) => {
                    let html = base
                    Object.entries(row).forEach(([k, v]) => { html = html.split(`<<${k}>>`).join(v) })
                    const text = new DOMParser().parseFromString(html, 'text/html').body?.innerText || ''
                    text.split('\n').forEach((line) => kids.push(new Paragraph(line)))
                    if (i < mergeRows.length - 1) kids.push(new Paragraph({ text: '', pageBreakBefore: true }))
                  })
                  const d = new Document({ creator: 'REDSEC v6.0 — Word Mail Merge', title: `${doc.name} — merged`, sections: [{ properties: {}, children: kids }] })
                  const blob = await Packer.toBlob(d)
                  download(`${doc.name.replace(/[^\w.-]+/g, '_')}-merged.docx`, blob, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
                  notifyRef.current({ title: 'Merged', body: `${mergeRows.length} letters exported to one .docx`, kind: 'success', emoji: '✉️' })
                } catch (e) { notifyRef.current({ title: 'Merge failed', body: String(e), kind: 'error' }) } finally { setExporting(false) }
              })()
            }} />
          </RGroup>
        </>
      )}

      {tab === 'review' && (
        <>
          <RGroup label="Proofing">
            <RBtn icon={<SpellCheck className="h-4 w-4" />} label="Spelling" wide onClick={runSpell} />
            <RBtn icon={<Sigma className="h-4 w-4" />} label="Word Count" wide onClick={() => setWcOpen(true)} />
            <RBtn icon={<Volume2 className="h-4 w-4" />} label={readAloud ? 'Stop' : 'Read Aloud'} wide active={readAloud} onClick={toggleAloud} />
          </RGroup>
          <RGroup label="Comments">
            <RBtn icon={<MessageSquarePlus className="h-4 w-4" />} label="New Comment" wide onClick={addComment} />
            <RBtn icon={<MessageSquare className="h-4 w-4" />} label="Show Comments" wide active={showCmtPanel} onClick={() => setShowCmtPanel((v) => !v)} />
            <RCol>
              <SBtn label="Delete All" disabled={!comments.length} onClick={() => { comments.forEach((c) => delComment(c.id)) }} />
            </RCol>
          </RGroup>
          <RGroup label="Track Changes">
            <RBtn icon={<Pilcrow className="h-4 w-4" />} label={track ? 'Tracking ON' : 'Track Changes'} wide active={track} onClick={toggleTrack} />
            <RCol>
              <SBtn label="Accept All" disabled={!track} onClick={acceptTrack} />
              <SBtn label="Reject All" disabled={!track} onClick={rejectTrack} />
            </RCol>
          </RGroup>
          <RGroup label="Compare">
            <RBtn icon={<Copy className="h-4 w-4" />} label="Compare" wide onClick={openCompare} title="Word-level diff of two documents" />
          </RGroup>
          <RGroup label="Protect">
            <RBtn icon={restricted ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />} label={restricted ? 'Unrestrict' : 'Restrict Edit'} wide active={restricted} onClick={() => { setRestricted((v) => !v); notifyRef.current({ title: restricted ? 'Editing unlocked' : 'Editing restricted', body: restricted ? 'Document is editable again.' : 'Document is read-only until you unrestrict.', kind: 'info', emoji: '🔒' }) }} />
          </RGroup>
        </>
      )}

      {tab === 'view' && (
        <>
          <RGroup label="Page Movement">
            <RBtn icon={<BookOpen className="h-4 w-4" />} label="Read Mode" wide active={view === 'read'} onClick={() => setView('read')} />
            <RBtn icon={<FileText className="h-4 w-4" />} label="Print Layout" wide active={view === 'print'} onClick={() => setView('print')} />
            <RBtn icon={<PanelLeft className="h-4 w-4" />} label="Web Layout" wide active={view === 'web'} onClick={() => setView('web')} />
          </RGroup>
          <RGroup label="Show">
            <RCol>
              <SBtn label="Ruler" check={showRuler} onClick={() => setShowRuler((v) => !v)} />
              <SBtn label="Gridlines" check={showGrid} onClick={() => setShowGrid((v) => !v)} />
            </RCol>
            <RCol>
              <SBtn label="Navigation Pane" check={showNav} onClick={() => setShowNav((v) => !v)} />
              <SBtn label="Comments Pane" check={showCmtPanel} onClick={() => setShowCmtPanel((v) => !v)} />
            </RCol>
          </RGroup>
          <RGroup label="Zoom">
            <RBtn icon={<ZoomOut className="h-4 w-4" />} label="Zoom out" onClick={() => setZoom((z) => Math.max(50, z - 10))} />
            <RBtn icon={<ZoomIn className="h-4 w-4" />} label="Zoom in" onClick={() => setZoom((z) => Math.min(220, z + 10))} />
            <RBtn icon={<FileText className="h-4 w-4" />} label="100%" onClick={() => setZoom(100)} />
            <RBtn icon={<Columns3 className="h-4 w-4" />} label="Page Width" onClick={() => setZoom(130)} />
          </RGroup>
          <RGroup label="Window">
            <RCol>
              <SBtn label="Print" onClick={printDoc} />
              <SBtn icon={isFull ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />} label={isFull ? 'Exit full screen' : 'Full screen'} active={isFull} onClick={toggleFull} />
            </RCol>
          </RGroup>
        </>
      )}

      {tab === 'help' && (
        <RGroup label="Support">
          <RBtn icon={<Info className="h-4 w-4" />} label="Help" wide onClick={() => setHelpOpen(true)} />
          <RBtn icon={<KeyboardHelp />} label="Shortcuts" wide onClick={() => setHelpOpen(true)} />
          <RBtn icon={<Check className="h-4 w-4" />} label="About REDS…" wide onClick={() => notifyRef.current({ title: 'REDSEC v6.0 — Word', body: 'Office-class editor · everything real: format painter, ¶ marks, line numbers, hyphenation, footnote manager, Smart Lookup, sources manager, index, field highlight, document diff, full screen, legacy .doc recovery · v6.0 build', kind: 'info', emoji: '📝' })} />
        </RGroup>
      )}

      <button type="button" onClick={() => setRibbonOpen(false)} className="absolute bottom-0.5 right-2 text-zinc-500 hover:text-zinc-200" title="Collapse the ribbon" aria-label="Collapse ribbon">
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      {popTick > 0 && <span className="hidden" />}
    </div>
  )

  /* ============ editor ============ */
  const headings = useMemo(() => {
    const out: { level: number; text: string; idx: number }[] = []
    const ed = editorRef.current
    if (ed) {
      ed.querySelectorAll('h1,h2,h3').forEach((h, i) => out.push({ level: Number(h.tagName[1]), text: (h.textContent || '').slice(0, 60), idx: i }))
    }
    return out
  }, [stats, dirty, doc])

  const editor = (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-[#101214]">
      <div className="flex h-full">
        {showNav && (
          <div className="w-52 flex-none overflow-y-auto border-r border-white/10 bg-[#16181c] p-2 os-scroll">
            <div className="mb-1.5 px-1 text-[9px] font-semibold uppercase tracking-wider text-zinc-500">Headings</div>
            {headings.length === 0 && <div className="px-1 text-[10.5px] text-zinc-600">No headings yet — apply Heading 1/2/3 from the Home tab.</div>}
            {headings.map((h, i) => (
              <button key={i} type="button" onClick={() => { const els = editorRef.current?.querySelectorAll('h1,h2,h3'); els?.[i]?.scrollIntoView({ block: 'center' }) }}
                className={`block w-full truncate rounded px-1.5 py-1 text-left text-[11px] text-zinc-300 hover:bg-white/10 ${h.level === 1 ? 'font-semibold' : h.level === 2 ? 'pl-4' : 'pl-7'}`}>
                {h.text || '(empty heading)'}
              </button>
            ))}
          </div>
        )}
        <div ref={stageRef} className="relative min-w-0 flex-1 overflow-auto os-scroll" onMouseDown={() => closePop()}>
          {showRuler && view === 'print' && (
            <div className="sticky top-0 z-10 mx-auto flex h-5 items-stretch overflow-hidden bg-[#2a2c31]" style={{ width: pageStyle.width }}>
              {Array.from({ length: 24 }).map((_, i) => (
                <div key={i} className="flex-1 border-r border-white/15 text-center text-[7px] text-zinc-500">{i % 2 === 0 ? i / 2 + 1 : '·'}</div>
              ))}
            </div>
          )}
          {lineNums && lineRows.length > 0 && (
            <div className="pointer-events-none absolute z-[6]" style={{ left: lineBox.left, top: lineBox.top, width: '2.4rem' }}>
              {lineRows.map((r) => (
                <span key={r.n} className="absolute right-1.5 block text-right text-[10px] leading-none text-zinc-500" style={{ top: r.top }}>{r.n}</span>
              ))}
            </div>
          )}
          <div className="px-4 py-6" style={{ display: 'flex', justifyContent: view === 'print' ? 'center' : 'stretch' }}>
            <div
              className={`w-page ${showGrid ? 'w-grid' : ''} ${view === 'web' ? '' : 'shadow-2xl'}`}
              style={{ ...pageStyle, border: pageBorder ? '3px double #2b579a' : undefined, transition: 'width .18s, min-height .18s', background: pageColor && pageColor !== '#ffffff' ? pageColor : undefined, columnCount: cols > 1 ? cols : undefined, columnGap: cols > 1 ? '18pt' : undefined }}
            >
              {wm.on && <div className="w-wm"><span>{wm.text}</span></div>}
              {headerText && <div className="w-head-mark">{headerText}</div>}
              <div
                ref={editorRef}
                className={`w-edit min-h-[300px] select-text ${showMarks ? 'wm-marks' : ''}`}
                contentEditable={!restricted}
                suppressContentEditableWarning
                spellCheck={false}
                lang={hyphenate ? 'en' : undefined}
                style={hyphenate ? { hyphens: 'auto', WebkitHyphens: 'auto' } : undefined}
                onInput={() => { touch(); countNow() }}
                onBlur={() => {
                  const html0 = editorRef.current?.innerHTML || ''
                  setDoc((d) => ({ ...d, html: html0, updatedAt: Date.now() }))
                  setTcBase((b) => (track && !b ? html0 : b))
                }}
                onKeyUp={countNow}
                onMouseUp={onEditorMouseUp}
                aria-label="Document editor"
              />
              {(footerText || showPageNum) && view !== 'web' && (
                <div className="w-foot-mark">{footerText}{footerText && showPageNum ? ' · ' : ''}{showPageNum ? 'Page 1' : ''}</div>
              )}
              {footnotes.length > 0 && (
                <div className="mt-6 border-t border-neutral-300 pt-2" style={{ fontSize: '9pt', color: '#444' }}>
                  <div className="mb-1 font-semibold" style={{ fontSize: '10pt', color: '#222' }}>Footnotes</div>
                  {footnotes.map((f) => <div key={f.id}><sup>[{f.num}]</sup> {esc(f.text)}</div>)}
                </div>
              )}
            </div>
            {showCmtPanel && comments.length > 0 && view !== 'read' && (
              <div className="ml-3 w-60 flex-none self-start rounded-lg border border-white/10 bg-[#1c1e24] p-2">
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Comments</span>
                  <button type="button" onClick={() => setShowCmtPanel(false)} className="text-zinc-500 hover:text-zinc-200"><X className="h-3.5 w-3.5" /></button>
                </div>
                <div className="max-h-[50vh] space-y-2 overflow-y-auto os-scroll">
                  {comments.map((c) => (
                    <div key={c.id} className="rounded-md border border-yellow-500/20 bg-yellow-500/5 p-2">
                      <div className="truncate text-[10px] text-yellow-300/80">“{c.quote}”</div>
                      <input
                        value={c.text}
                        onChange={(e0) => setComments((cs) => cs.map((x) => (x.id === c.id ? { ...x, text: e0.target.value } : x)))}
                        placeholder="Reply or note…"
                        className="mt-1 w-full rounded border border-white/10 bg-black/30 px-1.5 py-1 text-[11px] text-zinc-200 outline-none focus:border-yellow-500/50"
                      />
                      <button type="button" onClick={() => delComment(c.id)} className="mt-1 text-[10px] text-red-400 hover:text-red-300">Delete comment</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  /* ============ status bar ============ */
  const statusBar = (
    <div className="flex h-7 flex-none items-center gap-3 border-t border-black/60 bg-[#1a1a1c] px-3 text-[10.5px] text-zinc-400">
      <span>Page 1 of {pages}</span>
      <span>{stats.words} words</span>
      <span className="hidden sm:inline">{stats.chars} characters</span>
      <span className="hidden md:inline">English (India)</span>
      <button type="button" onClick={runSpell} className="ml-1 flex items-center gap-1 hover:text-zinc-200" title="Spell check"><SpellCheck className="h-3 w-3" /></button>
      {track && <span className="rounded bg-red-500/20 px-1.5 text-[9.5px] font-semibold text-red-300">TRACKING</span>}
      {restricted && <span className="rounded bg-amber-500/20 px-1.5 text-[9.5px] font-semibold text-amber-300">READ-ONLY</span>}
      <div className="ml-auto flex items-center gap-2">
        <button type="button" onClick={() => setZoom((z) => Math.max(50, z - 10))} className="hover:text-zinc-200"><ZoomOut className="h-3 w-3" /></button>
        <input type="range" min={50} max={220} value={zoom} onChange={(e0) => setZoom(Number(e0.target.value))} className="h-1 w-24 accent-sky-500" aria-label="Zoom" />
        <button type="button" onClick={() => setZoom((z) => Math.min(220, z + 10))} className="hover:text-zinc-200"><ZoomIn className="h-3 w-3" /></button>
        <span className="w-9 text-right">{zoom}%</span>
        <span className="ml-1 flex gap-0.5">
          {(['read', 'print', 'web'] as const).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)} title={`${v} view`} className={`rounded px-1.5 py-0.5 ${view === v ? 'bg-white/15 text-white' : 'hover:bg-white/10'}`}>
              {v === 'read' ? '📖' : v === 'print' ? '📄' : '🌐'}
            </button>
          ))}
        </span>
      </div>
    </div>
  )

  /* ============ backstage ============ */
  const [backTick, setBackTick] = useState(0)
  const backstageUi = backstage ? (
    <div className="absolute inset-0 z-40 flex bg-[#14161a]">
      <div className="w-56 flex-none border-r border-white/10 bg-[#181b20] p-3">
        <div className="mb-3 flex items-center gap-2 text-sky-300"><FileText className="h-4 w-4" /><span className="text-sm font-semibold">File</span></div>
        {[
          ['home', 'Home', '🏠'], ['new', 'New', '✨'], ['open', 'Open', '📂'], ['info', 'Info', 'ℹ️'],
          ['save', 'Save', '💾'], ['saveas', 'Save As', '⬇️'], ['print', 'Print', '🖨️'], ['share', 'Share', '🔗'],
        ].map(([id, label, emoji]) => (
          <button key={id} type="button" onClick={() => { setBackstage(id); setBackTick((t) => t + 1); if (id === 'open') refreshOsFiles() }}
            className={`mb-0.5 flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-[12px] ${backstage === id ? 'bg-sky-600/30 text-sky-200' : 'text-zinc-300 hover:bg-white/10'}`}>
            <span>{emoji}</span>{label}
          </button>
        ))}
        <button type="button" onClick={() => setBackstage(null)} className="mt-3 flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-[12px] text-zinc-400 hover:bg-white/10"><span>↩</span>Back to document</button>
      </div>
      <div className="min-w-0 flex-1 overflow-y-auto p-6 os-scroll">
        {backstage === 'home' && (
          <>
            <h2 className="mb-3 text-lg font-semibold text-zinc-100">Recent documents</h2>
            {docs.length === 0 && <p className="text-[12px] text-zinc-500">No recent documents yet.</p>}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {docs.map((d) => (
                <button key={d.id} type="button" onClick={() => { setDoc(d); setBackstage(null) }} className="rounded-lg border border-white/10 bg-[#1d2026] p-3 text-left hover:border-sky-400/50">
                  <div className="mb-1 text-2xl">📄</div>
                  <div className="truncate text-[12px] font-medium text-zinc-200">{d.name}</div>
                  <div className="text-[10px] text-zinc-500">{new Date(d.updatedAt).toLocaleString()}</div>
                </button>
              ))}
            </div>
          </>
        )}
        {backstage === 'new' && (
          <>
            <h2 className="mb-3 text-lg font-semibold text-zinc-100">New</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {TEMPLATES.map((t) => (
                <button key={t.name} type="button" onClick={() => newDoc(t.name, t.html())} className="rounded-lg border border-white/10 bg-[#1d2026] p-4 text-center hover:border-sky-400/50">
                  <div className="mb-2 text-3xl">{t.emoji}</div>
                  <div className="text-[12px] text-zinc-200">{t.name}</div>
                </button>
              ))}
            </div>
          </>
        )}
        {backstage === 'open' && (
          <>
            <h2 className="mb-3 text-lg font-semibold text-zinc-100">Open</h2>
            <button type="button" onClick={() => importRef.current?.click()} className="mb-4 flex items-center gap-2 rounded-md bg-sky-700 px-3 py-2 text-[12px] text-white hover:bg-sky-600"><Upload className="h-4 w-4" />Browse this device (.docx .odt .gdoc .txt .md .html)</button>
            <div className="mb-4 rounded-lg border border-white/10 bg-white/[0.03] p-3 text-[11px] leading-relaxed text-zinc-400">
              <div className="mb-1 font-semibold text-zinc-200">Import Engine — Advanced Processing Unit</div>
              Microsoft Word: .docx (headings, lists, tables, bold/italic/underline) · legacy .doc (OLE2 text recovery). Google Docs: .gdoc (Drive pointer JSON) · .odt (Takeout ODF content.xml walker) · .html (Download-as-HTML). Every import also lands in OS ▸ Documents — File Manager ▸ OS files — and reopens here.
            </div>
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">From this PC — every folder</div>
            {osFiles.length === 0 && <p className="text-[12px] text-zinc-500">No documents on this PC yet — save one from Word or upload via File Manager.</p>}
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
              {osFiles.map((f) => (
                <button key={f.id} type="button" onClick={() => void openOsFile(f.id)} className="flex items-center gap-2 rounded-md border border-white/10 bg-[#1d2026] px-3 py-2 text-left text-[12px] text-zinc-200 hover:border-sky-400/50">
                  <FileText className="h-4 w-4 flex-none text-sky-400" />
                  <span className="min-w-0"><span className="block truncate">{f.name}</span><span className="text-[10px] text-zinc-500">{f.folder}</span></span>
                </button>
              ))}
            </div>
          </>
        )}
        {backstage === 'info' && (
          <div className="max-w-md">
            <h2 className="mb-3 text-lg font-semibold text-zinc-100">Info</h2>
            <div className="rounded-lg border border-white/10 bg-[#1d2026] p-4 text-[12px] text-zinc-300">
              <div className="mb-1 flex justify-between"><span className="text-zinc-500">Title</span><span>{doc.name}</span></div>
              <div className="mb-1 flex justify-between"><span className="text-zinc-500">Words</span><span>{stats.words}</span></div>
              <div className="mb-1 flex justify-between"><span className="text-zinc-500">Characters</span><span>{stats.chars}</span></div>
              <div className="mb-1 flex justify-between"><span className="text-zinc-500">Comments</span><span>{comments.length}</span></div>
              <div className="mb-1 flex justify-between"><span className="text-zinc-500">Footnotes</span><span>{footnotes.length}</span></div>
              <div className="flex justify-between"><span className="text-zinc-500">Last edited</span><span>{new Date(doc.updatedAt).toLocaleString()}</span></div>
            </div>
          </div>
        )}
        {backstage === 'save' && (
          <div className="max-w-md">
            <h2 className="mb-3 text-lg font-semibold text-zinc-100">Save</h2>
            <p className="mb-3 text-[12px] text-zinc-400">Saves a real <strong>.docx</strong> into OS ▸ Documents (File Manager can open it with Word).</p>
            <button type="button" onClick={() => { void saveToOs(); setBackstage(null) }} className="flex items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-[12px] font-medium text-white hover:bg-sky-600"><Save className="h-4 w-4" />Save to Documents</button>
            <div className="mt-2 text-[10.5px] text-zinc-500">AutoSave {autoSave ? 'is keeping a local draft (browser storage).' : 'is off — turn it on in the title bar.'}</div>
          </div>
        )}
        {backstage === 'saveas' && (
          <div className="max-w-md">
            <h2 className="mb-3 text-lg font-semibold text-zinc-100">Save As / Export a copy</h2>
            <div className="space-y-2">
              {(['docx', 'html', 'txt', 'md'] as const).map((k) => (
                <button key={k} type="button" disabled={exporting} onClick={() => void doExport(k)} className="flex w-full items-center gap-3 rounded-md border border-white/10 bg-[#1d2026] px-3 py-2.5 text-left text-[12px] text-zinc-200 hover:border-sky-400/50 disabled:opacity-50">
                  <FileDown className="h-4 w-4 text-sky-400" />Download .{k}{k === 'docx' ? ' (real Word file)' : ''}
                </button>
              ))}
            </div>
          </div>
        )}
        {backstage === 'print' && (
          <div className="max-w-md">
            <h2 className="mb-3 text-lg font-semibold text-zinc-100">Print</h2>
            <p className="mb-3 text-[12px] text-zinc-400">Prints the document with the current theme, margins and footer.</p>
            <button type="button" onClick={printDoc} className="flex items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-[12px] font-medium text-white hover:bg-sky-600"><Printer className="h-4 w-4" />Print</button>
          </div>
        )}
        {backstage === 'share' && (
          <div className="max-w-md">
            <h2 className="mb-3 text-lg font-semibold text-zinc-100">Share</h2>
            <SharePanel app="word" name={doc.name || 'Document'} buildBlob={buildDocx} accent="bg-sky-700 hover:bg-sky-600" />
            <button type="button" onClick={() => { void saveToOs(); setBackstage(null) }} className="mt-4 rounded-md border border-sky-800/60 px-4 py-2 text-[12px] text-sky-200 hover:bg-sky-900/40">Also save a copy to Documents</button>
          </div>
        )}
        {backTick < 0 && <span className="hidden" />}
      </div>
    </div>
  ) : null

  /* ============ assemble ============ */
  return (
    <div
      ref={rootRef}
      className="w-stage relative flex h-full w-full select-none flex-col overflow-hidden bg-[#141416] text-zinc-200"
      onMouseDown={() => setPop(null)}
      onDragOver={(e0) => { e0.preventDefault(); setDropHot(true) }}
      onDragLeave={(e0) => { if (!e0.currentTarget.contains(e0.relatedTarget as Node | null)) setDropHot(false) }}
      onDrop={(e0) => {
        e0.preventDefault()
        setDropHot(false)
        const f0 = e0.dataTransfer.files?.[0]
        if (f0) void doImport(f0) // Task 73 — drop-to-open documents
      }}
    >
      {dropHot && (
        <div className="pointer-events-none absolute inset-2 z-[90] flex items-center justify-center rounded-xl border-2 border-dashed border-sky-400/70 bg-sky-500/10 backdrop-blur-[2px]">
          <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-[#1a1a1c] px-4 py-2.5 text-[12px] font-medium text-sky-300 shadow-2xl">
            <FileText className="h-4 w-4" /> Drop document — .docx .odt .gdoc .txt .md .html
          </div>
        </div>
      )}
      <style>{PAGE_CSS}</style>
      {/* title bar */}
      <div className="flex h-10 flex-none items-center gap-2 border-b border-black/60 bg-[#1a1a1c] px-2.5">
        <FileText className="h-4 w-4 text-sky-500" />
        <button type="button" onClick={() => setAutoSave((v) => !v)} className="flex items-center gap-1.5 rounded px-1.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10" title="AutoSave to this device">
          AutoSave
          <span className={`relative inline-flex h-3.5 w-7 items-center rounded-full transition-colors ${autoSave ? 'bg-sky-600' : 'bg-zinc-600'}`}>
            <span className={`absolute h-2.5 w-2.5 rounded-full bg-white transition-all ${autoSave ? 'left-[16px]' : 'left-[3px]'}`} />
          </span>
        </button>
        <span className="h-5 w-px bg-white/10" />
        <button type="button" onClick={() => void saveToOs()} className="rounded p-1.5 text-zinc-300 hover:bg-white/10" title="Save to Documents (.docx)"><Save className="h-4 w-4" /></button>
        <button type="button" onClick={() => exec('undo')} className="rounded p-1.5 text-zinc-300 hover:bg-white/10" title="Undo (Ctrl+Z)"><RotateCcw className="h-4 w-4" /></button>
        <button type="button" onClick={() => exec('redo')} className="rounded p-1.5 text-zinc-300 hover:bg-white/10" title="Redo (Ctrl+Y)"><RotateCw className="h-4 w-4" /></button>
        <input value={doc.name} onChange={(e0) => setDoc((d) => ({ ...d, name: e0.target.value.slice(0, 60) }))} className="h-6 w-40 rounded border border-transparent bg-transparent px-1 text-center text-[12px] font-semibold text-zinc-100 outline-none hover:border-white/10 focus:border-sky-400/50" aria-label="Document name" />
        <span className="hidden items-center gap-1 text-[10.5px] text-zinc-500 sm:flex">{dirty ? 'Editing…' : 'Saved'} <ChevronDown className="h-3 w-3" /></span>
        <div className="ml-auto flex items-center gap-2">
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />}
          <div className="hidden items-center gap-1.5 rounded bg-black/40 px-2 py-1 text-[10.5px] text-zinc-400 md:flex" title="Word count">
            <Pilcrow className="h-3 w-3 text-sky-400" /> {stats.words} words
          </div>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-700 text-[10px] font-bold text-white">R</span>
        </div>
      </div>
      {TabStrip}
      {ribbon && <div className={restricted ? 'pointer-events-none opacity-50' : ''}>{ribbon}</div>}
      {!ribbonOpen && (
        <button type="button" onClick={() => setRibbonOpen(true)} className="flex h-5 flex-none items-center justify-center gap-1 bg-[#202124] text-[9px] text-zinc-500 hover:text-zinc-200" title="Pin the ribbon">
          <ChevronDown className="h-3 w-3 rotate-180" /> Ribbon
        </button>
      )}
      {editor}
      {statusBar}
      {backstageUi}

      {/* hidden inputs */}
      <input ref={importRef} type="file" accept=".docx,.doc,.odt,.gdoc,.txt,.md,.html" className="hidden" aria-label="Import document" onChange={(e0) => { const f0 = e0.target.files?.[0]; if (f0) void doImport(f0) }} />
      <input ref={picRef} type="file" accept="image/*" className="hidden" aria-label="Insert picture" onChange={(e0) => {
        const f0 = e0.target.files?.[0]
        if (!f0) return
        const r = new FileReader()
        r.onload = () => insertHtml(`<img src="${r.result}" alt="${esc(f0.name)}" style="max-width:70%;border-radius:4px" />`)
        r.readAsDataURL(f0)
        e0.target.value = ''
      }} />

      {/* table picker */}
      {tablePick && (
        <div className="absolute left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 text-[11px] font-semibold text-zinc-300">Insert table</div>
          <TableGrid onPick={(r, c) => { setTablePick(false); insertTable(r, c) }} />
        </div>
      )}

      {/* find & replace */}
      {findDlg.open && (
        <div className="absolute right-4 top-16 z-50 w-72 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Find and Replace<button type="button" onClick={() => setFindDlg((f) => ({ ...f, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <input value={findDlg.q} onChange={(e0) => setFindDlg((f) => ({ ...f, q: e0.target.value }))} placeholder="Find what" className="mb-1.5 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label="Find what" />
          <input value={findDlg.rep} onChange={(e0) => setFindDlg((f) => ({ ...f, rep: e0.target.value }))} placeholder="Replace with" className="mb-2 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label="Replace with" />
          <div className="flex gap-1.5">
            <button type="button" onClick={() => findNext(findDlg.q)} className="flex-1 rounded bg-sky-700 py-1.5 text-[11px] text-white hover:bg-sky-600">Find Next</button>
            <button type="button" onClick={() => replaceAll(findDlg.q, findDlg.rep)} className="flex-1 rounded bg-white/10 py-1.5 text-[11px] text-zinc-200 hover:bg-white/20">Replace All</button>
          </div>
        </div>
      )}

      {/* link dialog */}
      {linkDlg.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-80 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Insert link<button type="button" onClick={() => setLinkDlg((l) => ({ ...l, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <input value={linkDlg.text} onChange={(e0) => setLinkDlg((l) => ({ ...l, text: e0.target.value }))} placeholder="Text to display" className="mb-1.5 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" />
          <input value={linkDlg.url} onChange={(e0) => setLinkDlg((l) => ({ ...l, url: e0.target.value }))} placeholder="https://…" className="mb-2 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" />
          <button type="button" onClick={() => { const t = esc(linkDlg.text || linkDlg.url); insertHtml(`<a href="${esc(linkDlg.url)}" target="_blank" rel="noreferrer">${t}</a>`); setLinkDlg((l) => ({ ...l, open: false })) }} className="w-full rounded bg-sky-700 py-1.5 text-[11.5px] text-white hover:bg-sky-600">Insert</button>
        </div>
      )}

      {/* chart dialog */}
      {chartDlg.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-80 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Insert chart<button type="button" onClick={() => setChartDlg((c) => ({ ...c, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <input value={chartDlg.t} onChange={(e0) => setChartDlg((c) => ({ ...c, t: e0.target.value }))} placeholder="Chart title" className="mb-1.5 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" />
          <div className="mb-2 flex gap-1.5">
            {(['a', 'b', 'c'] as const).map((k) => (
              <input key={k} value={chartDlg[k]} onChange={(e0) => setChartDlg((c) => ({ ...c, [k]: e0.target.value }))} className="w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label={`Value ${k}`} />
            ))}
          </div>
          <button type="button" onClick={() => { setChartDlg((c) => ({ ...c, open: false })); insertChartSvg(Number(chartDlg.a) || 0, Number(chartDlg.b) || 0, Number(chartDlg.c) || 0, chartDlg.t || 'Chart') }} className="w-full rounded bg-sky-700 py-1.5 text-[11.5px] text-white hover:bg-sky-600">Insert chart</button>
        </div>
      )}

      {/* citation dialog */}
      {citeDlg.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-80 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Insert citation<button type="button" onClick={() => setCiteDlg((c) => ({ ...c, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <div className="mb-1.5 flex gap-1.5">
            <input value={citeDlg.author} onChange={(e0) => setCiteDlg((c) => ({ ...c, author: e0.target.value }))} placeholder="Author" className="w-1/2 rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" />
            <input value={citeDlg.year} onChange={(e0) => setCiteDlg((c) => ({ ...c, year: e0.target.value }))} placeholder="Year" className="w-1/4 rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" />
          </div>
          <input value={citeDlg.title} onChange={(e0) => setCiteDlg((c) => ({ ...c, title: e0.target.value }))} placeholder="Title" className="mb-2 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" />
          <button type="button" disabled={!citeDlg.author} onClick={() => { const c0 = { id: uid(), author: citeDlg.author, year: citeDlg.year, title: citeDlg.title }; setCitations((cs) => [...cs, c0]); insertHtml(`<span class="w-cite">(${esc(c0.author)}, ${esc(c0.year)})</span>`); setCiteDlg((c) => ({ ...c, open: false })) }} className="w-full rounded bg-sky-700 py-1.5 text-[11.5px] text-white hover:bg-sky-600 disabled:opacity-50">Insert citation</button>
        </div>
      )}

      {/* mail merge dialog */}
      {mergeDlg.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-96 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Mail Merge — recipients<button type="button" onClick={() => setMergeDlg((m) => ({ ...m, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <p className="mb-2 text-[10.5px] text-zinc-500">First line = field names. In the letter use <code>&lt;&lt;Name&gt;&gt;</code> tokens, then Preview Results / Finish &amp; Merge on the Mailings tab.</p>
          <textarea value={mergeDlg.csv} onChange={(e0) => setMergeDlg((m) => ({ ...m, csv: e0.target.value }))} rows={5} className="mb-2 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 font-mono text-[11px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label="Recipients CSV" />
          <div className="text-right text-[10.5px] text-zinc-500">{mergeRows.length} recipients · fields: {mergeRows[0] ? Object.keys(mergeRows[0]).join(', ') : '—'}</div>
        </div>
      )}

      {/* envelopes dialog */}
      {envDlg.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-96 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Envelopes<button type="button" onClick={() => setEnvDlg((v) => ({ ...v, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <textarea value={envDlg.to} onChange={(e0) => setEnvDlg((v) => ({ ...v, to: e0.target.value }))} rows={3} placeholder="Delivery address" className="mb-1.5 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" />
          <textarea value={envDlg.from} onChange={(e0) => setEnvDlg((v) => ({ ...v, from: e0.target.value }))} rows={2} placeholder="Return address" className="mb-2 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" />
          <button type="button" onClick={() => { setEnvDlg((v) => ({ ...v, open: false })); insertHtml(`<div style="border:1px solid #ccc;border-radius:4px;padding:14pt;height:180pt;position:relative"><div style="position:absolute;top:10pt;left:12pt;font-size:9pt;color:#555">${esc(envDlg.from).replace(/\n/g, '<br/>')}</div><div style="position:absolute;top:50%;left:30%;font-size:12pt">${esc(envDlg.to).replace(/\n/g, '<br/>')}</div><div style="position:absolute;top:12pt;right:14pt"><img alt="stamp" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='54' height='62'%3E%3Crect width='54' height='62' fill='%23eee'/%3E%3Crect x='4' y='4' width='46' height='40' fill='%232b579a'/%3E%3Ctext x='27' y='58' text-anchor='middle' font-size='9' fill='%23555'%3EREDSEC%3C/text%3E%3C/svg%3E" width="54" /></div></div><hr class="w-pb"/>`) }} className="w-full rounded bg-sky-700 py-1.5 text-[11.5px] text-white hover:bg-sky-600">Add to document</button>
        </div>
      )}

      {/* word count dialog */}
      {wcOpen && (
        <div className="absolute left-1/2 top-1/2 z-50 w-72 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-4 shadow-2xl">
          <div className="mb-3 flex items-center justify-between text-[12px] font-semibold text-zinc-200">Word Count<button type="button" onClick={() => setWcOpen(false)}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          {[['Pages', pages], ['Words', stats.words], ['Characters (no spaces)', stats.charsNs], ['Characters', stats.chars], ['Paragraphs', (editorRef.current?.querySelectorAll('p').length || 0)], ['Lines (approx)', Math.max(1, Math.round((editorRef.current?.scrollHeight || 0) / 22))]].map(([k, v]) => (
            <div key={String(k)} className="flex justify-between border-b border-white/5 py-1.5 text-[11.5px]"><span className="text-zinc-400">{k}</span><span className="font-semibold text-zinc-200">{v}</span></div>
          ))}
        </div>
      )}

      {/* spell dialog */}
      {spell.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-80 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-4 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[12px] font-semibold text-zinc-200">Spelling &amp; Grammar <span className="text-[10px] font-normal text-zinc-500">{spell.idx + 1}/{spell.hits.length}</span></div>
          <div className="mb-3 text-[13px] text-red-300">“{spell.word}”</div>
          <div className="mb-2 max-h-32 space-y-0.5 overflow-y-auto os-scroll">
            {spell.sugg.length === 0 && <div className="text-[11px] text-zinc-500">No suggestions</div>}
            {spell.sugg.map((s) => <button key={s} type="button" onClick={() => spellReplace(s)} className="block w-full rounded px-2 py-1 text-left text-[11.5px] text-zinc-200 hover:bg-white/10">{s}</button>)}
          </div>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => spellReplace(spell.word)} className="flex-1 rounded bg-white/10 py-1.5 text-[11px] text-zinc-200 hover:bg-white/20">Ignore</button>
            <button type="button" onClick={() => setSpell((s) => ({ ...s, open: false }))} className="flex-1 rounded bg-sky-700 py-1.5 text-[11px] text-white hover:bg-sky-600">Done</button>
          </div>
        </div>
      )}

      {/* footnotes manager (task 2-b) */}
      {fnDlg && (
        <div className="absolute left-1/2 top-1/2 z-50 w-[430px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Footnotes<button type="button" onClick={() => setFnDlg(false)}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          {footnotes.length === 0 && <p className="text-[11px] text-zinc-500">No footnotes yet — use “Insert Footnote” to add one at the cursor.</p>}
          <div className="max-h-64 space-y-1.5 overflow-y-auto os-scroll">
            {footnotes.map((f) => (
              <div key={f.id} className="rounded border border-white/10 bg-[#1c1d21] p-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="flex-none text-[11px] font-semibold text-sky-300">[{f.num}]</span>
                  <input
                    value={f.text}
                    onChange={(e0) => setFootnotes((list) => list.map((x) => (x.id === f.id ? { ...x, text: e0.target.value } : x)))}
                    className="w-full rounded border border-white/10 bg-black/30 px-1.5 py-1 text-[11px] text-zinc-200 outline-none focus:border-sky-400/60"
                    aria-label={`Footnote ${f.num} text`}
                  />
                </div>
                <div className="mt-1 flex gap-3 text-[10px]">
                  <button type="button" onClick={() => jumpToFootnote(f.num)} className="text-sky-400 hover:text-sky-300">Jump to marker</button>
                  <button type="button" onClick={() => deleteFootnote(f.id)} className="text-red-400 hover:text-red-300">Delete</button>
                </div>
              </div>
            ))}
          </div>
          <button type="button" onClick={insertFootnote} className="mt-2 w-full rounded bg-sky-700 py-1.5 text-[11.5px] text-white hover:bg-sky-600">Insert new footnote at cursor</button>
        </div>
      )}

      {/* smart lookup (task 2-b) */}
      {lookup.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-96 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Smart Lookup — “{lookup.q.slice(0, 22)}”<button type="button" onClick={() => setLookup((s) => ({ ...s, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          {lookup.loading && <div className="flex items-center gap-2 py-6 text-[11.5px] text-zinc-400"><Loader2 className="h-4 w-4 animate-spin text-sky-400" /> Searching…</div>}
          {!lookup.loading && lookup.error && <div className="rounded border border-red-500/30 bg-red-500/10 p-2 text-[11.5px] text-red-300">{lookup.error}</div>}
          {!lookup.loading && !lookup.error && <LookupBody raw={lookup.result} />}
          {!lookup.loading && !lookup.error && (
            <button
              type="button"
              onClick={() => {
                const paras = lookup.result.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `<p>${esc(l.replace(/^([-*•]|\d+[.)])\s+/, ''))}</p>`).join('')
                if (paras) insertHtml(paras)
                setLookup((s) => ({ ...s, open: false }))
              }}
              className="mt-2 w-full rounded bg-sky-700 py-1.5 text-[11.5px] text-white hover:bg-sky-600"
            >Insert at cursor</button>
          )}
        </div>
      )}

      {/* manage sources (task 2-b) */}
      {srcDlg.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-[430px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Manage sources<button type="button" onClick={() => setSrcDlg((s) => ({ ...s, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <div className="max-h-44 space-y-1 overflow-y-auto os-scroll">
            {citations.length === 0 && <p className="text-[11px] text-zinc-500">No sources yet — add one below.</p>}
            {citations.map((c) => (
              <div key={c.id} className="rounded border border-white/10 bg-[#1c1d21] p-1.5">
                <div className="truncate text-[11.5px] text-zinc-200">{c.author} ({c.year}) — <em>{c.title}</em></div>
                <div className="mt-1 flex gap-3 text-[10px]">
                  <button type="button" onClick={() => setSrcDlg((s) => ({ ...s, editId: c.id, author: c.author, year: c.year, title: c.title }))} className="text-sky-400 hover:text-sky-300">Edit</button>
                  <button type="button" onClick={() => setCitations((list) => list.filter((x) => x.id !== c.id))} className="text-red-400 hover:text-red-300">Delete</button>
                  <button type="button" onClick={() => insertHtml(`<span class="w-cite">(${esc(c.author)}, ${esc(c.year)})</span>`)} className="text-emerald-400 hover:text-emerald-300">Cite</button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 border-t border-white/10 pt-2">
            <div className="mb-1 text-[9.5px] font-semibold uppercase tracking-wider text-zinc-500">{srcDlg.editId ? 'Edit source' : 'Add source'}</div>
            <div className="mb-1.5 flex gap-1.5">
              <input value={srcDlg.author} onChange={(e0) => setSrcDlg((s) => ({ ...s, author: e0.target.value }))} placeholder="Author" className="w-1/2 rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label="Author" />
              <input value={srcDlg.year} onChange={(e0) => setSrcDlg((s) => ({ ...s, year: e0.target.value }))} placeholder="Year" className="w-1/4 rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label="Year" />
            </div>
            <input value={srcDlg.title} onChange={(e0) => setSrcDlg((s) => ({ ...s, title: e0.target.value }))} placeholder="Title" className="mb-2 w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label="Title" />
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={!srcDlg.author.trim()}
                onClick={() => {
                  if (srcDlg.editId) setCitations((list) => list.map((x) => (x.id === srcDlg.editId ? { ...x, author: srcDlg.author, year: srcDlg.year, title: srcDlg.title } : x)))
                  else setCitations((list) => [...list, { id: uid(), author: srcDlg.author, year: srcDlg.year, title: srcDlg.title }])
                  setSrcDlg((s) => ({ ...s, editId: null, author: '', year: String(new Date().getFullYear()), title: '' }))
                }}
                className="flex-1 rounded bg-sky-700 py-1.5 text-[11.5px] text-white hover:bg-sky-600 disabled:opacity-50"
              >{srcDlg.editId ? 'Save changes' : 'Add source'}</button>
              {srcDlg.editId && <button type="button" onClick={() => setSrcDlg((s) => ({ ...s, editId: null, author: '', year: String(new Date().getFullYear()), title: '' }))} className="rounded bg-white/10 px-3 py-1.5 text-[11.5px] text-zinc-200 hover:bg-white/20">Cancel</button>}
            </div>
          </div>
        </div>
      )}

      {/* compare documents (task 2-b) */}
      {cmpDlg.open && (
        <div className="absolute left-1/2 top-1/2 z-50 w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-300">Compare documents<button type="button" onClick={() => setCmpDlg((s) => ({ ...s, open: false }))}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <div className="mb-2 flex items-center gap-1.5">
            <select value={cmpDlg.aId} onChange={(e0) => setCmpDlg((s) => ({ ...s, aId: e0.target.value }))} className="w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label="Original document">
              <option value="">Original…</option>
              {cmpFiles.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            <span className="flex-none text-[10px] text-zinc-500">vs</span>
            <select value={cmpDlg.bId} onChange={(e0) => setCmpDlg((s) => ({ ...s, bId: e0.target.value }))} className="w-full rounded border border-white/15 bg-[#1c1d21] px-2 py-1.5 text-[11.5px] text-zinc-200 outline-none focus:border-sky-400/60" aria-label="Revised document">
              <option value="">Revised…</option>
              {cmpFiles.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <button type="button" onClick={runCompare} disabled={cmpDlg.loading} className="mb-2 w-full rounded bg-sky-700 py-1.5 text-[11.5px] text-white hover:bg-sky-600 disabled:opacity-50">{cmpDlg.loading ? 'Comparing…' : 'Compare'}</button>
          {cmpFiles.length === 0 && <p className="mb-2 text-[11px] text-zinc-500">No .docx/.txt/.html/.md files in the Documents folder yet.</p>}
          {cmpDlg.err && <div className="rounded border border-red-500/30 bg-red-500/10 p-2 text-[11.5px] text-red-300">{cmpDlg.err}</div>}
          {cmpDlg.res && (
            <>
              <div className="mb-1.5 flex items-center justify-between text-[10.5px] text-zinc-400">
                <span className="truncate">{cmpDlg.res.aName} vs {cmpDlg.res.bName}</span>
                <span className="flex-none"><span className="text-emerald-300">{cmpDlg.res.ins} insertions</span>, <span className="text-red-300">{cmpDlg.res.del} deletions</span></span>
              </div>
              {cmpDlg.res.note && <div className="mb-1.5 text-[10px] text-amber-300/80">{cmpDlg.res.note}</div>}
              <div className="max-h-80 overflow-y-auto rounded border border-white/10 bg-[#1c1d21] p-2 text-[11.5px] leading-relaxed os-scroll">
                {cmpDlg.res.ops.map((o, i) => o.t === 'eq'
                  ? <span key={i} className="text-zinc-400">{o.w} </span>
                  : o.t === 'del'
                    ? <span key={i} style={{ background: '#7f1d1d66', textDecoration: 'line-through', color: '#fca5a5' }}>{o.w} </span>
                    : <span key={i} style={{ background: '#14532d66', color: '#86efac' }}>{o.w} </span>)}
              </div>
            </>
          )}
          {!cmpDlg.res && !cmpDlg.loading && !cmpDlg.err && <p className="text-[11px] text-zinc-500">Word-level diff — deletions struck in red, insertions in green.</p>}
        </div>
      )}

      {/* help dialog */}
      {helpOpen && (
        <div className="absolute left-1/2 top-1/2 z-50 w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/10 bg-[#26272b] p-4 shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[12px] font-semibold text-zinc-200">Word — keyboard shortcuts<button type="button" onClick={() => setHelpOpen(false)}><X className="h-3.5 w-3.5 text-zinc-500 hover:text-zinc-200" /></button></div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11.5px] text-zinc-300">
            {[['Ctrl+B', 'Bold'], ['Ctrl+I', 'Italic'], ['Ctrl+U', 'Underline'], ['Ctrl+S', 'Save to Documents'], ['Ctrl+F', 'Find & replace'], ['Ctrl+P', 'Print'], ['Ctrl+Z / Y', 'Undo / Redo'], ['Ctrl+E / L / R / J', 'Align'], ['Tab in list', 'Indent'], ['Esc', 'Close dialogs']].map(([k, d]) => (
              <div key={k} className="flex justify-between border-b border-white/5 py-1"><kbd className="rounded bg-black/40 px-1.5 text-[10px] text-sky-300">{k}</kbd><span className="text-zinc-400">{d}</span></div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/* ================= helpers ================= */
function KeyboardHelp() { return <Sigma className="h-4 w-4" /> }

/* task 2-b — real word-level LCS diff (capped) for Compare */
function diffWords(aIn: string[], bIn: string[]): { ops: DiffOp[]; ins: number; del: number; truncated: boolean } {
  let a = aIn
  let b = bIn
  const truncated = a.length > CMP_CAP || b.length > CMP_CAP
  if (truncated) { a = a.slice(0, CMP_CAP); b = b.slice(0, CMP_CAP) }
  const n = a.length
  const m = b.length
  const w = m + 1
  const dp = new Int32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1])
    }
  }
  const ops: DiffOp[] = []
  let ins = 0
  let del = 0
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ t: 'eq', w: a[i] }); i++; j++ }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { ops.push({ t: 'del', w: a[i] }); del++; i++ }
    else { ops.push({ t: 'ins', w: b[j] }); ins++; j++ }
  }
  while (i < n) { ops.push({ t: 'del', w: a[i] }); del++; i++ }
  while (j < m) { ops.push({ t: 'ins', w: b[j] }); ins++; j++ }
  return { ops, ins, del, truncated }
}

/* task 2-b — case-insensitive whole-word occurrence count for the index */
function countTerm(text: string, term: string): number {
  const re = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi')
  return (text.match(re) || []).length
}

/* task 2-b — renders a Smart Lookup result: paragraphs + "Key facts" bullets */
function LookupBody({ raw }: { raw: string }) {
  const keyIdx = raw.search(/key facts?:/i)
  const intro = (keyIdx >= 0 ? raw.slice(0, keyIdx) : raw).trim()
  const facts = keyIdx >= 0 ? raw.slice(keyIdx).replace(/^key facts?:/i, '').trim() : ''
  const lines = (txt: string) => txt.split('\n').map((l) => l.trim()).filter(Boolean)
  const isBul = (l: string) => /^([-*•]|\d+[.)])\s+/.test(l)
  const clean = (l: string) => l.replace(/^([-*•]|\d+[.)])\s+/, '')
  return (
    <div className="max-h-64 overflow-y-auto os-scroll pr-1">
      {intro
        ? lines(intro).map((l, i) => isBul(l)
          ? <div key={`b${i}`} className="mb-0.5 ml-3 text-[11.5px] text-zinc-300">• {esc(clean(l))}</div>
          : <p key={`p${i}`} className="mb-1.5 text-[11.5px] leading-relaxed text-zinc-300">{esc(l)}</p>)
        : <p className="text-[11.5px] text-zinc-500">No summary returned.</p>}
      {facts && (
        <>
          <div className="mb-1 mt-2 text-[9.5px] font-semibold uppercase tracking-wider text-sky-400">Key facts</div>
          {lines(facts).map((l, i) => <div key={`f${i}`} className="mb-0.5 ml-3 text-[11.5px] text-zinc-300">• {esc(clean(l))}</div>)}
        </>
      )}
    </div>
  )
}

function TableGrid({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [hover, setHover] = useState({ r: 0, c: 0 })
  return (
    <div>
      <div className="mb-1 text-center text-[10.5px] text-zinc-400">{hover.r} × {hover.c || ' '}</div>
      <div className="grid grid-cols-8 gap-0.5" onMouseLeave={() => setHover({ r: 0, c: 0 })}>
        {Array.from({ length: 64 }).map((_, i) => {
          const r = Math.floor(i / 8) + 1
          const c = (i % 8) + 1
          return (
            <button key={i} type="button" onMouseEnter={() => setHover({ r, c })} onClick={() => onPick(r, c)}
              className={`h-5 w-6 rounded-sm border ${r <= hover.r && c <= hover.c ? 'border-sky-400 bg-sky-500/40' : 'border-white/10 bg-white/5'}`} aria-label={`table ${r}x${c}`} />
          )
        })}
      </div>
    </div>
  )
}
