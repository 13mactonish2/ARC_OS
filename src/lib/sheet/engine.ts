/* REDSEC 5.0 — Sheet engine (Task 40). Excel-class formula engine:
 * tokenizer + recursive-descent parser + memoized evaluator, 80 worksheet
 * functions across Math/Statistical/Logical/Text/Date/Lookup/Financial/
 * Information categories, cross-sheet refs, defined names, number-format
 * engine (general/number/currency/accounting/percent/date/time/text),
 * fill-series generator and relative-reference translation.
 * No dependencies — shared by SheetApp and the import/export pipeline. */

/* ================= reference helpers ================= */
export const colName = (c: number): string => {
  let s = ''
  let n = c
  while (n >= 0) { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1 }
  return s
}
export const colIndex = (letters: string): number => {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}
export const refOf = (r: number, c: number): string => colName(c) + r
export const parseRef = (ref: string): [number, number] | null => {
  const m = /^(\$?)([A-Za-z]+)(\$?)(\d+)$/.exec(ref.trim())
  if (!m) return null
  return [parseInt(m[4], 10), colIndex(m[2])]
}
/** "A1:B5" (or "Sheet!A1:B5") → [r1,c1,r2,c2] normalised */
export const parseRange = (s: string): [number, number, number, number] | null => {
  const t = s.includes('!') ? s.slice(s.lastIndexOf('!') + 1) : s
  const parts = t.split(':')
  if (parts.length !== 2) return null
  const a = parseRef(parts[0])
  const b = parseRef(parts[1])
  if (!a || !b) return null
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
}

/* ================= model ================= */
export type NumFmt = 'general' | 'number' | 'currency' | 'accounting' | 'percent' | 'date' | 'time' | 'text'
export interface CellStyle {
  b?: boolean; i?: boolean; u?: boolean; st?: boolean
  bg?: string; color?: string
  font?: string; size?: number
  fmt?: NumFmt; dec?: number
  halign?: 'left' | 'center' | 'right'
  valign?: 'top' | 'middle' | 'bottom'
  wrap?: boolean
  border?: '' | 'all' | 'outer' | 'top' | 'bottom' | 'left' | 'right' | 'none'
  unlock?: boolean
  spark?: { type: 'line' | 'column' | 'winloss'; ref: string }
}
export interface Cell { v: string; s?: CellStyle }
export type Cells = Record<string, Cell> // `${r}:${c}` — 1-based row, 0-based col
export interface Comment { text: string; author: string; at: number }
export interface ChartObj {
  id: string; type: 'column' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut'
  title: string; ref: string
  x: number; y: number; w: number; h: number
}
export interface CFRule {
  id: string; range: string
  kind: 'greater' | 'less' | 'between' | 'equal' | 'contains' | 'colorScale' | 'dataBar' | 'topN'
  a?: number; b?: number; n?: number
  bg?: string; color?: string
}
export interface FilterState { c1: number; c2: number; r1: number }
/* floating objects (Task 2-a) — x/y in px from the grid origin, like ChartObj */
export interface SheetImage { id: string; src: string; x: number; y: number; w: number; h: number; alt?: string }
export interface SheetShape {
  id: string
  kind: 'rect' | 'round' | 'ellipse' | 'triangle' | 'star' | 'arrowR' | 'line'
  x: number; y: number; w: number; h: number
  fill: string; line?: string; text?: string; icon?: string
}
export interface TextBoxObj { id: string; x: number; y: number; w: number; h: number; text: string; color?: string; size?: number; bg?: string }
export interface SlicerObj { id: string; col: number; label: string; active: string[]; all: string[]; dateMode?: boolean; r1?: number }
export interface Sheet {
  name: string
  cells: Cells
  colW: Record<string, number>   // `${c}` → px
  rowH: Record<string, number>   // `${r}` → px
  merges: string[]               // `${r1}:${c1}:${r2}:${c2}`
  filter: FilterState | null
  hidden: Record<string, number[]> // `${c}` → hidden rows while filtering
  rowGroups: { r1: number; r2: number; collapsed: boolean }[]
  charts: ChartObj[]
  cf: CFRule[]
  comments: Record<string, Comment> // `${r}:${c}` → comment
  tab?: string
  images?: SheetImage[]
  shapes?: SheetShape[]
  texts?: TextBoxObj[]
  slicers?: SlicerObj[]
}
export interface Doc {
  id: string; name: string
  sheets: Sheet[]; active: number
  names: Record<string, string> // defined name → range
  page: { orient: 'portrait' | 'landscape'; scale: number; gridV: boolean; gridP: boolean; headV: boolean; headP: boolean; margin: 'normal' | 'narrow' | 'wide' }
  protect: string | null
  ver: 2
  theme?: number
  printTitles?: { rows?: string; cols?: string }
}

export const emptySheet = (name: string): Sheet => ({
  name, cells: {}, colW: {}, rowH: {}, merges: [], filter: null, hidden: {}, rowGroups: [], charts: [], cf: [], comments: {},
  images: [], shapes: [], texts: [], slicers: [],
})
export const newDoc = (name: string): Doc => ({
  id: `d${Date.now()}`, name, sheets: [emptySheet('Sheet1')], active: 0, names: {},
  page: { orient: 'portrait', scale: 100, gridV: true, gridP: true, headV: true, headP: true, margin: 'normal' },
  protect: null, ver: 2,
})

/* ================= values & errors ================= */
export type V = number | string | boolean
export class SheetError extends Error {}
function err(code: string): never { throw new SheetError(code) }
export const isErrVal = (v: V): boolean => typeof v === 'string' && v.startsWith('#') && v.endsWith('!')

/* ================= number formatting ================= */
export const EXCEL_EPOCH = Date.UTC(1899, 11, 30)
export const dateToSerial = (d: Date): number => Math.round((d.getTime() - EXCEL_EPOCH) / 86400000 * 1e6) / 1e6
export const serialToDate = (n: number): Date => new Date(EXCEL_EPOCH + n * 86400000)

const groupInt = (i: string): string => i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
/** Excel-style number display for the given format id + decimal override */
export function fmtNum(n: number, fmt?: NumFmt, dec?: number): string {
  if (!Number.isFinite(n)) return '#NUM!'
  const d = dec ?? (fmt === 'general' || !fmt ? -1 : 2)
  switch (fmt) {
    case 'number': return n < 0 ? '-' + groupInt(Math.abs(n).toFixed(d)) : groupInt(n.toFixed(d))
    case 'currency': {
      const s = groupInt(Math.abs(n).toFixed(d))
      return n < 0 ? '-$' + s : '$' + s
    }
    case 'accounting': {
      const s = '$' + groupInt(Math.abs(n).toFixed(d))
      return n < 0 ? '(' + s + ')' : s
    }
    case 'percent': return (n * 100).toFixed(d) + '%'
    case 'date': return serialToDate(Math.floor(n)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    case 'time': {
      const frac = n - Math.floor(n)
      const total = Math.round(frac * 86400)
      const hh = String(Math.floor(total / 3600) % 24).padStart(2, '0')
      const mm = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
      const ss = String(total % 60).padStart(2, '0')
      return `${hh}:${mm}:${ss}`
    }
    case 'text': return String(n)
    default: { // general
      if (Number.isInteger(n)) return String(n)
      const s = String(Math.round(n * 1e10) / 1e10)
      return s
    }
  }
}
/** format any evaluated value (numbers get the numeric engine, everything else passes through) */
export function fmtVal(v: V, cell?: Cell): string {
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') {
    const f = cell?.s?.fmt
    if (!f || f === 'text' || f === 'general') {
      // general: plain numbers only if the raw text was numeric-ish; formulas return plain
      return fmtNum(v, 'general')
    }
    return fmtNum(v, f, cell?.s?.dec)
  }
  return String(v)
}

/* ================= evaluator ================= */
export interface EvalCtx { sheet: string; r: number; c: number }
/** a syntactic range keeps its shape so lookup/index functions know the width */
export interface RangeArg { __rg: true; vals: V[]; w: number; h: number }
/** deferred evaluation error captured while parsing a function argument */
export interface ErrArg { code: string }
export type Arg = V | V[] | RangeArg | ErrArg
const isRg = (a: Arg): a is RangeArg => (a as RangeArg).__rg === true
const mkErrArg = (code: string): ErrArg => ({ code })
const isErrArg = (a: unknown): a is ErrArg => typeof a === 'object' && a !== null && 'code' in (a as Record<string, unknown>) && !('__rg' in (a as Record<string, unknown>))
export const asArr = (a: Arg): V[] => (isRg(a) ? a.vals : Array.isArray(a) ? a : [a as V])
export const colsOf = (a: Arg): number => (isRg(a) ? a.w : Array.isArray(a) ? Math.max(1, a.length) : 1)
export const rowsOf = (a: Arg): number => (isRg(a) ? a.h : Array.isArray(a) ? 1 : 1)
const one = (a: Arg): V => (isRg(a) ? (a.vals[0] ?? '') : Array.isArray(a) ? (a[0] ?? '') : (a as V))

const FN_NAMES = new Set<string>()
export function registerFnNames(names: string[]) { names.forEach((n) => FN_NAMES.add(n.toUpperCase())) }

export class Evaluator {
  private cache = new Map<string, V>()
  private seen = new Set<string>()
  constructor(public doc: Doc, private tick = 0) { void tick }

  sheetByName(name: string): Sheet | undefined {
    const lower = name.toLowerCase()
    return this.doc.sheets.find((s) => s.name.toLowerCase() === lower)
  }

  /** evaluated, formatted display string of a cell */
  display(sheetName: string, r: number, c: number): string {
    const sh = this.sheetByName(sheetName)
    const cell = sh?.cells[`${r}:${c}`]
    const v = this.cell(sheetName, r, c)
    if (isErrVal(v)) return v as string
    return fmtVal(v, cell)
  }

  /** evaluated value of a cell (memoized per recalc pass) */
  cell(sheetName: string, r: number, c: number): V {
    const k = `${sheetName.toUpperCase()}!${r}:${c}`
    const hit = this.cache.get(k)
    if (hit !== undefined) return hit
    const sh = this.sheetByName(sheetName)
    if (!sh) return err('#REF!')
    const cell = sh.cells[`${r}:${c}`]
    let out: V = ''
    if (cell && cell.v !== '') {
      if (cell.v.startsWith('=')) {
        if (this.seen.has(k)) return '#CIRC!'
        this.seen.add(k)
        try { out = this.run(cell.v.slice(1), { sheet: sheetName, r, c }) } catch (e) { out = e instanceof SheetError ? e.message : '#ERROR!' }
        this.seen.delete(k)
      } else {
        out = parseLiteral(cell.v)
      }
    }
    this.cache.set(k, out)
    return out
  }

  /** force full recompute (Calculate Now): clear memo cache */
  recalc() { this.cache.clear() }

  /** evaluate a raw formula body (no leading '=') in a context */
  run(src: string, ctx: EvalCtx): V {
    const p = new Parser(src, this, ctx)
    const v = p.parseFull()
    return v
  }
}

/** raw grid text → typed literal (numbers, %, $, TRUE/FALSE, dates) */
export function parseLiteral(raw: string): V {
  const t = raw.trim()
  if (t === '') return ''
  if (/^(TRUE|FALSE)$/i.test(t)) return /^true$/i.test(t)
  if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return parseFloat(t)
  if (/^-?[$]\d[\d,]*(\.\d+)?$/.test(t)) return parseFloat(t.replace(/[$,]/g, ''))
  if (/^-?\d[\d,]*(\.\d+)?%$/.test(t)) return parseFloat(t.replace(/[%,]/g, '')) / 100
  if (/^-?\d[\d,]*(\.\d+)?$/.test(t)) return parseFloat(t.replace(/,/g, ''))
  if (/^\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}$/.test(t)) {
    const [a, b, c] = t.split(/[\/-]/).map(Number)
    const yr = c < 100 ? 2000 + c : c
    const d = new Date(Date.UTC(yr, a - 1, b)) // dd/mm/yyyy (Indian locale default)
    if (!Number.isNaN(d.getTime()) && a <= 12 && b <= 31) {
      const d2 = a <= 12 && b <= 12 ? new Date(Date.UTC(yr, b - 1, a)) : d
      return dateToSerial(d2)
    }
  }
  return raw
}

/* ================= parser ================= */
const ERR_LITERALS = ['#DIV/0!', '#REF!', '#VALUE!', '#NAME?', '#N/A', '#CIRC!', '#NUM!', '#NULL!']

class Parser {
  pos = 0
  constructor(private src: string, private ev: Evaluator, private ctx: EvalCtx) {}

  private ws() { while (this.pos < this.src.length && (this.src[this.pos] === ' ' || this.src[this.pos] === '\t')) this.pos++ }
  private peek(): string { this.ws(); return this.src[this.pos] ?? '' }

  parseFull(): V {
    const v = this.parseCompare()
    this.ws()
    if (this.pos < this.src.length) err('#NAME?')
    return one(v)
  }

  private parseCompare(): Arg {
    let l = this.parseConcat()
    for (;;) {
      const op = this.peek()
      if (op === '=' && this.src[this.pos + 1] === '=') { this.pos += 2; l = cmp(one(l), one(this.parseConcat()), (r) => r === 0) }
      else if (op === '<' && this.src[this.pos + 1] === '>') { this.pos += 2; l = cmp(one(l), one(this.parseConcat()), (r) => r !== 0) }
      else if (op === '<' && this.src[this.pos + 1] === '=') { this.pos += 2; l = cmp(one(l), one(this.parseConcat()), (r) => r <= 0) }
      else if (op === '>' && this.src[this.pos + 1] === '=') { this.pos += 2; l = cmp(one(l), one(this.parseConcat()), (r) => r >= 0) }
      else if (op === '<') { this.pos += 1; l = cmp(one(l), one(this.parseConcat()), (r) => r < 0) }
      else if (op === '>') { this.pos += 1; l = cmp(one(l), one(this.parseConcat()), (r) => r > 0) }
      else return l
    }
  }
  private parseConcat(): Arg {
    let l = this.parseAdd()
    for (;;) {
      if (this.peek() === '&') { this.pos++; l = scalar(one(l)) + scalar(one(this.parseAdd())) } else return l
    }
  }
  private parseAdd(): Arg {
    let l = this.parseMul()
    for (;;) {
      const op = this.peek()
      if (op === '+') { this.pos++; l = num(l) + num(this.parseMul()) }
      else if (op === '-') { this.pos++; l = num(l) - num(this.parseMul()) }
      else return l
    }
  }
  private parseMul(): Arg {
    let l = this.parsePow()
    for (;;) {
      const op = this.peek()
      if (op === '*') { this.pos++; l = num(l) * num(this.parsePow()) }
      else if (op === '/') { this.pos++; const d = num(this.parsePow()); if (d === 0) err('#DIV/0!'); l = num(l) / d }
      else return l
    }
  }
  private parsePow(): Arg {
    const base = this.parseUnary()
    if (this.peek() === '^') { this.pos++; return Math.pow(num(base), num(this.parsePow())) }
    return base
  }
  private parseUnary(): Arg {
    if (this.peek() === '-') { this.pos++; return -num(this.parseUnary()) }
    if (this.peek() === '+') { this.pos++; return num(this.parseUnary()) }
    return this.parsePostfix()
  }
  private parsePostfix(): Arg {
    let v = this.parseAtom()
    for (;;) {
      this.ws()
      if (this.src[this.pos] === '%') { this.pos++; v = num(v) / 100 } else return v
    }
  }

  /** a range or single ref, optionally sheet-qualified */
  private readRef(qualified?: string): string | null {
    const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![\w(.])/.exec(this.src.slice(this.pos))
    if (!m) return null
    this.pos += m[0].length
    return qualified ? `${qualified}!${m[0]}` : m[0]
  }
  private sheetQual(): string | null {
    const q = /^'([^']{1,31})'!/.exec(this.src.slice(this.pos))
    if (q) { this.pos += q[0].length; return q[1] }
    const p = /^([A-Za-z_][A-Za-z0-9_.]{0,30})!/.exec(this.src.slice(this.pos))
    if (p) { this.pos += p[0].length; return p[1] }
    return null
  }

  private rangeArg(sheet: string, a: string, b: string): Arg {
    const pa = parseRef(a)
    const pb = parseRef(b)
    if (!pa || !pb) err('#REF!')
    const r1 = Math.min(pa[0], pb[0])
    const c1 = Math.min(pa[1], pb[1])
    const r2 = Math.max(pa[0], pb[0])
    const c2 = Math.max(pa[1], pb[1])
    if (r2 - r1 > 100000 || c2 - c1 > 500) err('#REF!')
    const vals: V[] = []
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) vals.push(this.ev.cell(sheet, r, c))
    return { __rg: true, vals, w: c2 - c1 + 1, h: r2 - r1 + 1 }
  }

  private parseAtom(): Arg {
    this.ws()
    const rest = this.src.slice(this.pos)

    if (this.src[this.pos] === '(') { this.pos++; const v = this.parseCompare(); if (this.peek() === ')') this.pos++; return v }
    if (this.src[this.pos] === '"') {
      const m = /^"((?:[^"]|"")*)"/.exec(rest)
      if (!m) err('#VALUE!')
      this.pos += m[0].length
      return m[1].replace(/""/g, '"')
    }
    const el = ERR_LITERALS.find((e) => rest.toUpperCase().startsWith(e))
    if (el) { this.pos += el.length; return el }

    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest)
    if (num) { this.pos += num[0].length; return parseFloat(num[0]) }

    const sheet = this.sheetQual()
    const refA = this.readRef()
    if (refA) {
      if (this.peek() === ':') {
        const save = this.pos
        this.pos++
        const refB = this.readRef()
        if (refB) {
          const aPart = refA.includes('!') ? refA.slice(refA.lastIndexOf('!') + 1) : refA
          return this.rangeArg(sheet ?? this.ctx.sheet, aPart, refB)
        }
        this.pos = save
      }
      const shName = sheet ?? this.ctx.sheet
      const p = parseRef(refA)
      if (!p) err('#REF!')
      return this.ev.cell(shName, p[0], p[1])
    }
    if (sheet) err('#REF!')

    const fn = /^([A-Za-z_][A-Za-z0-9_.]{0,30})\s*\(/.exec(rest)
    if (fn) {
      this.pos += fn[0].length
      const name = fn[1].toUpperCase()
      const args: Arg[] = []
      const raws: string[] = []
      if (this.peek() !== ')') {
        for (;;) {
          const s0 = this.pos
          let v: Arg
          try { v = this.parseCompare() } catch (e) { if (e instanceof SheetError) v = mkErrArg(e.message); else throw e }
          const seg = this.src.slice(s0, this.pos)
          raws.push(seg)
          args.push(v)
          if (this.peek() === ',') { this.pos++; continue }
          break
        }
      }
      if (this.peek() === ')') this.pos++
      else err('#NAME?')
      return callFn(name, args, raws, this.ev, this.ctx)
    }

    const bool = /^(TRUE|FALSE)\b/i.exec(rest)
    if (bool) { this.pos += bool[0].length; return /^true/i.test(bool[0]) }

    const named = /^[A-Za-z_][A-Za-z0-9_.]{0,30}/.exec(rest)
    if (named) {
      const nm = this.ev.doc.names[named[0]]
      if (nm) {
        this.pos += named[0].length
        const rng = parseRange(nm)
        if (!rng) err('#REF!')
        const [r1, c1, r2, c2] = rng
        const vals: V[] = []
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) vals.push(this.ev.cell(this.ctx.sheet, r, c))
        if (r1 === r2 && c1 === c2) return vals[0] ?? ''
        return { __rg: true, vals, w: c2 - c1 + 1, h: r2 - r1 + 1 }
      }
    }
    err('#NAME?')
  }
}

const scalar = (v: V): string => (typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v))
const num = (v: Arg): number => {
  const s = one(v)
  if (typeof s === 'number') return s
  if (typeof s === 'boolean') return s ? 1 : 0
  if (isErrVal(s)) err(s)
  const t = String(s).trim()
  if (t === '') return 0
  const pct = t.endsWith('%')
  const n = parseFloat(t.replace(/[$,%\s]/g, '').replace(/,(?=\d{3}\b)/g, ''))
  if (Number.isNaN(n)) err('#VALUE!')
  return pct ? n / 100 : n
}
const txt = (v: Arg): string => scalar(one(v))
const bool = (v: Arg): boolean => {
  const s = one(v)
  if (typeof s === 'number') return s !== 0
  if (typeof s === 'boolean') return s
  const t = String(s).trim().toUpperCase()
  if (t === 'TRUE') return true
  if (t === 'FALSE' || t === '') return false
  err('#VALUE!')
}
const numsOf = (args: Arg[]): number[] => {
  const out: number[] = []
  for (const a of args) {
    for (const v of asArr(a)) {
      if (isErrVal(v)) err(String(v))
      if (typeof v === 'number') out.push(v)
      else if (typeof v === 'boolean') out.push(v ? 1 : 0)
      else if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v.replace(/[$,]/g, '')))) out.push(Number(v.replace(/[$,]/g, '')))
    }
  }
  return out
}
const flatStrs = (args: Arg[]): string[] => args.flatMap((a) => asArr(a).map(scalar)).filter((s) => s !== '')
const cmp = (a: V, b: V, rel: (r: number) => boolean): number => {
  const na = typeof a === 'number' || (typeof a === 'string' && a !== '' && !Number.isNaN(Number(a.replace(/[$,%]/g, ''))))
  const nb = typeof b === 'number' || (typeof b === 'string' && b !== '' && !Number.isNaN(Number(b.replace(/[$,%]/g, ''))))
  let r: number
  if (na && nb) r = num(a) - num(b)
  else if (typeof a === 'boolean' || typeof b === 'boolean') r = (bool(a) ? 1 : 0) - (bool(b) ? 1 : 0)
  else r = scalar(a).localeCompare(scalar(b))
  return rel(r) ? 1 : 0
}
const parseCrit = (crit: Arg): (v: V) => boolean => {
  const c = one(crit)
  if (typeof c === 'number') return (v) => num(v) === c
  if (typeof c === 'boolean') return (v) => bool(v) === c
  const s = String(c).trim()
  const m = /^(>=|<=|<>|>|<|=)\s*(.*)$/.exec(s)
  if (m) {
    const [, op, rest] = m
    const target = rest === '' ? '' : Number.isNaN(Number(rest.replace(/[$,]/g, ''))) ? rest.replace(/^"|"$/g, '') : Number(rest.replace(/[$,]/g, ''))
    return (v) => {
      const r = typeof target === 'number' && typeof v !== 'object' ? num(v) - (target as number) : scalar(v).localeCompare(String(target))
      switch (op) {
        case '>': return r > 0
        case '<': return r < 0
        case '>=': return r >= 0
        case '<=': return r <= 0
        case '<>': return r !== 0
        default: return r === 0
      }
    }
  }
  if (s.startsWith('"') && s.endsWith('"') && s.includes('*')) {
    const re = new RegExp('^' + s.slice(1, -1).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i')
    return (v) => re.test(scalar(v))
  }
  const target = Number.isNaN(Number(s.replace(/[$,]/g, ''))) ? s : Number(s.replace(/[$,]/g, ''))
  return (v) => (typeof target === 'number' ? num(v) === target : scalar(v).toLowerCase() === String(target).toLowerCase())
}

/* ================= function library ================= */
export type FnCat = 'Math & Trig' | 'Statistical' | 'Logical' | 'Text' | 'Date & Time' | 'Lookup & Reference' | 'Financial' | 'Information'
export interface FnMeta { name: string; cat: FnCat; args: string; desc: string }
export const FN_META: FnMeta[] = [
  { name: 'SUM', cat: 'Math & Trig', args: 'number1, [number2], …', desc: 'Adds all the numbers in a range of cells.' },
  { name: 'SUMIF', cat: 'Math & Trig', args: 'range, criteria, [sum_range]', desc: 'Adds the cells specified by a given criteria.' },
  { name: 'PRODUCT', cat: 'Math & Trig', args: 'number1, [number2], …', desc: 'Multiplies all the numbers given as arguments.' },
  { name: 'ABS', cat: 'Math & Trig', args: 'number', desc: 'Returns the absolute value of a number.' },
  { name: 'SQRT', cat: 'Math & Trig', args: 'number', desc: 'Returns a positive square root.' },
  { name: 'POWER', cat: 'Math & Trig', args: 'number, power', desc: 'Raises a number to a power.' },
  { name: 'EXP', cat: 'Math & Trig', args: 'number', desc: 'Returns e raised to the power of a number.' },
  { name: 'LN', cat: 'Math & Trig', args: 'number', desc: 'Returns the natural logarithm of a number.' },
  { name: 'LOG', cat: 'Math & Trig', args: 'number, [base]', desc: 'Returns the logarithm of a number to a base.' },
  { name: 'LOG10', cat: 'Math & Trig', args: 'number', desc: 'Returns the base-10 logarithm.' },
  { name: 'MOD', cat: 'Math & Trig', args: 'number, divisor', desc: 'Returns the remainder after division.' },
  { name: 'INT', cat: 'Math & Trig', args: 'number', desc: 'Rounds a number down to the nearest integer.' },
  { name: 'TRUNC', cat: 'Math & Trig', args: 'number, [digits]', desc: 'Truncates a number toward zero.' },
  { name: 'ROUND', cat: 'Math & Trig', args: 'number, digits', desc: 'Rounds a number to a given number of digits.' },
  { name: 'ROUNDUP', cat: 'Math & Trig', args: 'number, digits', desc: 'Rounds a number away from zero.' },
  { name: 'ROUNDDOWN', cat: 'Math & Trig', args: 'number, digits', desc: 'Rounds a number toward zero.' },
  { name: 'SIGN', cat: 'Math & Trig', args: 'number', desc: 'Returns the sign of a number.' },
  { name: 'PI', cat: 'Math & Trig', args: '', desc: 'Returns the value of pi.' },
  { name: 'FACT', cat: 'Math & Trig', args: 'number', desc: 'Returns the factorial of a number.' },
  { name: 'RAND', cat: 'Math & Trig', args: '', desc: 'Returns a random number between 0 and 1.' },
  { name: 'RANDBETWEEN', cat: 'Math & Trig', args: 'bottom, top', desc: 'A random integer between bottom and top.' },
  { name: 'DEGREES', cat: 'Math & Trig', args: 'radians', desc: 'Converts radians to degrees.' },
  { name: 'RADIANS', cat: 'Math & Trig', args: 'degrees', desc: 'Converts degrees to radians.' },
  { name: 'AVERAGE', cat: 'Statistical', args: 'number1, [number2], …', desc: 'Arithmetic mean of the arguments.' },
  { name: 'AVERAGEIF', cat: 'Statistical', args: 'range, criteria, [avg_range]', desc: 'Average of cells that match criteria.' },
  { name: 'MEDIAN', cat: 'Statistical', args: 'number1, …', desc: 'The median of the given numbers.' },
  { name: 'MIN', cat: 'Statistical', args: 'number1, …', desc: 'Smallest value in the arguments.' },
  { name: 'MAX', cat: 'Statistical', args: 'number1, …', desc: 'Largest value in the arguments.' },
  { name: 'COUNT', cat: 'Statistical', args: 'value1, …', desc: 'Counts cells that contain numbers.' },
  { name: 'COUNTA', cat: 'Statistical', args: 'value1, …', desc: 'Counts cells that are not empty.' },
  { name: 'COUNTBLANK', cat: 'Statistical', args: 'range', desc: 'Counts empty cells in a range.' },
  { name: 'COUNTIF', cat: 'Statistical', args: 'range, criteria', desc: 'Counts cells that match criteria.' },
  { name: 'LARGE', cat: 'Statistical', args: 'array, k', desc: 'k-th largest value in a data set.' },
  { name: 'SMALL', cat: 'Statistical', args: 'array, k', desc: 'k-th smallest value in a data set.' },
  { name: 'RANK', cat: 'Statistical', args: 'number, ref, [order]', desc: 'Rank of a number in a list of numbers.' },
  { name: 'STDEV', cat: 'Statistical', args: 'number1, …', desc: 'Sample standard deviation.' },
  { name: 'STDEVP', cat: 'Statistical', args: 'number1, …', desc: 'Population standard deviation.' },
  { name: 'VAR', cat: 'Statistical', args: 'number1, …', desc: 'Sample variance.' },
  { name: 'IF', cat: 'Logical', args: 'test, value_if_true, [value_if_false]', desc: 'Checks whether a condition is met.' },
  { name: 'IFS', cat: 'Logical', args: 'test1, value1, …', desc: 'Checks conditions in order, returns first match.' },
  { name: 'AND', cat: 'Logical', args: 'logical1, …', desc: 'TRUE if every argument is TRUE.' },
  { name: 'OR', cat: 'Logical', args: 'logical1, …', desc: 'TRUE if any argument is TRUE.' },
  { name: 'XOR', cat: 'Logical', args: 'logical1, …', desc: 'TRUE if an odd number of arguments are TRUE.' },
  { name: 'NOT', cat: 'Logical', args: 'logical', desc: 'Reverses the logic of its argument.' },
  { name: 'IFERROR', cat: 'Logical', args: 'value, value_if_error', desc: 'Alternate value when the first is an error.' },
  { name: 'TRUE', cat: 'Logical', args: '', desc: 'The logical value TRUE.' },
  { name: 'FALSE', cat: 'Logical', args: '', desc: 'The logical value FALSE.' },
  { name: 'LEN', cat: 'Text', args: 'text', desc: 'Number of characters in a string.' },
  { name: 'LEFT', cat: 'Text', args: 'text, [chars]', desc: 'Left-most characters of a string.' },
  { name: 'RIGHT', cat: 'Text', args: 'text, [chars]', desc: 'Right-most characters of a string.' },
  { name: 'MID', cat: 'Text', args: 'text, start, chars', desc: 'Characters from the middle of a string.' },
  { name: 'UPPER', cat: 'Text', args: 'text', desc: 'Converts text to uppercase.' },
  { name: 'LOWER', cat: 'Text', args: 'text', desc: 'Converts text to lowercase.' },
  { name: 'PROPER', cat: 'Text', args: 'text', desc: 'Capitalises the first letter of each word.' },
  { name: 'TRIM', cat: 'Text', args: 'text', desc: 'Removes extra spaces from text.' },
  { name: 'CONCAT', cat: 'Text', args: 'text1, …', desc: 'Joins several texts into one.' },
  { name: 'CONCATENATE', cat: 'Text', args: 'text1, …', desc: 'Joins several texts into one.' },
  { name: 'TEXTJOIN', cat: 'Text', args: 'delimiter, ignore_empty, text1, …', desc: 'Joins texts with a delimiter.' },
  { name: 'SUBSTITUTE', cat: 'Text', args: 'text, old, new', desc: 'Replaces occurrences of a substring.' },
  { name: 'REPT', cat: 'Text', args: 'text, times', desc: 'Repeats text a given number of times.' },
  { name: 'FIND', cat: 'Text', args: 'find, within, [start]', desc: '1-based position of one text inside another.' },
  { name: 'EXACT', cat: 'Text', args: 'text1, text2', desc: 'TRUE if two strings are identical.' },
  { name: 'TEXT', cat: 'Text', args: 'value, format', desc: 'Formats a number using a format pattern.' },
  { name: 'VALUE', cat: 'Text', args: 'text', desc: 'Converts a text number to a real number.' },
  { name: 'TODAY', cat: 'Date & Time', args: '', desc: 'Current date as a serial number.' },
  { name: 'NOW', cat: 'Date & Time', args: '', desc: 'Current date and time.' },
  { name: 'DATE', cat: 'Date & Time', args: 'year, month, day', desc: 'Builds a date serial from parts.' },
  { name: 'YEAR', cat: 'Date & Time', args: 'serial', desc: 'Year of a date serial.' },
  { name: 'MONTH', cat: 'Date & Time', args: 'serial', desc: 'Month of a date serial.' },
  { name: 'DAY', cat: 'Date & Time', args: 'serial', desc: 'Day of a date serial.' },
  { name: 'HOUR', cat: 'Date & Time', args: 'serial', desc: 'Hour of a time serial.' },
  { name: 'MINUTE', cat: 'Date & Time', args: 'serial', desc: 'Minute of a time serial.' },
  { name: 'SECOND', cat: 'Date & Time', args: 'serial', desc: 'Second of a time serial.' },
  { name: 'WEEKDAY', cat: 'Date & Time', args: 'serial', desc: 'Day of week (1 = Sunday).' },
  { name: 'DAYS', cat: 'Date & Time', args: 'end, start', desc: 'Days between two dates.' },
  { name: 'VLOOKUP', cat: 'Lookup & Reference', args: 'value, table, col, [range_lookup]', desc: 'Looks up a value in the first column.' },
  { name: 'HLOOKUP', cat: 'Lookup & Reference', args: 'value, table, row, [range_lookup]', desc: 'Looks up a value in the first row.' },
  { name: 'INDEX', cat: 'Lookup & Reference', args: 'array, row, [column]', desc: 'Value at a position inside a range.' },
  { name: 'MATCH', cat: 'Lookup & Reference', args: 'value, array, [match_type]', desc: 'Position of a value inside a range.' },
  { name: 'CHOOSE', cat: 'Lookup & Reference', args: 'index, value1, …', desc: 'Picks a value from a list by index.' },
  { name: 'ROW', cat: 'Lookup & Reference', args: '[ref]', desc: 'Row number of the current cell.' },
  { name: 'COLUMN', cat: 'Lookup & Reference', args: '[ref]', desc: 'Column number of the current cell.' },
  { name: 'ROWS', cat: 'Lookup & Reference', args: 'array', desc: 'Number of rows in a range.' },
  { name: 'COLUMNS', cat: 'Lookup & Reference', args: 'array', desc: 'Number of columns in a range.' },
  { name: 'PMT', cat: 'Financial', args: 'rate, nper, pv', desc: 'Payment for an annuity loan.' },
  { name: 'FV', cat: 'Financial', args: 'rate, nper, pmt, [pv]', desc: 'Future value of an investment.' },
  { name: 'PV', cat: 'Financial', args: 'rate, nper, pmt', desc: 'Present value of an investment.' },
  { name: 'NPV', cat: 'Financial', args: 'rate, value1, …', desc: 'Net present value of cash flows.' },
  { name: 'ISNUMBER', cat: 'Information', args: 'value', desc: 'TRUE if the value is a number.' },
  { name: 'ISTEXT', cat: 'Information', args: 'value', desc: 'TRUE if the value is text.' },
  { name: 'ISBLANK', cat: 'Information', args: 'value', desc: 'TRUE if the cell is empty.' },
  { name: 'ISERROR', cat: 'Information', args: 'value', desc: 'TRUE if the value is any error.' },
  { name: 'NA', cat: 'Information', args: '', desc: 'The error value #N/A.' },
]
registerFnNames(FN_META.map((f) => f.name))

function textFmt(v: number, pattern: string): string {
  const p = pattern.trim()
  if (p === '0') return String(Math.round(v))
  if (p === '0.00') return v.toFixed(2)
  if (p === '#,##0') return groupInt(String(Math.round(v)))
  if (p === '#,##0.00') return groupInt(v.toFixed(2))
  if (p === '0%') return Math.round(v * 100) + '%'
  if (p === '0.0%') return (v * 100).toFixed(1) + '%'
  if (p === '0.00%') return (v * 100).toFixed(2) + '%'
  if (p === '$#,##0.00') return '$' + groupInt(v.toFixed(2))
  if (/^dd\/mm\/yyyy$/i.test(p)) { const d = serialToDate(v); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}` }
  if (/^yyyy-mm-dd$/i.test(p)) { const d = serialToDate(v); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}` }
  return String(v)
}

const avg = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : err('#DIV/0!'))

function callFn(name: string, a: Arg[], raw: string[], ev: Evaluator, ctx: EvalCtx): Arg {
  const has = (i: number): boolean => i < a.length && !(Array.isArray(a[i]) && (a[i] as V[]).length === 0) && !isErrArg(a[i])
  const N = (i: number): number => num(a[i] ?? 0)
  const T = (i: number): string => txt(a[i] ?? '')
  const pick = (x: Arg): V => { if (isErrArg(x)) err(x.code); return one(x) }
  // lazy-error functions handle captured argument errors themselves
  const lazy = name === 'IFERROR' || name === 'IF' || name === 'IFS' || name === 'ISERROR' || name === 'AND' || name === 'OR'
  if (!lazy) { const bad = a.find(isErrArg); if (bad && isErrArg(bad)) err(bad.code) }
  switch (name) {
    /* math & trig */
    case 'SUM': return numsOf(a).reduce((x, y) => x + y, 0)
    case 'SUMIF': {
      const crit = parseCrit(a[1] ?? '')
      const rng = asArr(a[0] ?? '')
      const sumR = has(2) ? asArr(a[2]) : rng
      let s = 0
      rng.forEach((v, i) => { if (crit(v)) s += num(sumR[i] ?? 0) })
      return s
    }
    case 'PRODUCT': return numsOf(a).reduce((x, y) => x * y, 1)
    case 'ABS': return Math.abs(N(0))
    case 'SQRT': if (N(0) < 0) err('#NUM!'); return Math.sqrt(N(0))
    case 'POWER': return Math.pow(N(0), N(1))
    case 'EXP': return Math.exp(N(0))
    case 'LN': if (N(0) <= 0) err('#NUM!'); return Math.log(N(0))
    case 'LOG': { const b = has(1) ? N(1) : 10; if (b <= 0 || b === 1) err('#NUM!'); if (N(0) <= 0) err('#NUM!'); return Math.log(N(0)) / Math.log(b) }
    case 'LOG10': if (N(0) <= 0) err('#NUM!'); return Math.log10(N(0))
    case 'MOD': { const d = N(1); if (d === 0) err('#DIV/0!'); return N(0) - d * Math.floor(N(0) / d) }
    case 'INT': return Math.floor(N(0))
    case 'TRUNC': { const d = has(1) ? N(1) : 0; const f = Math.pow(10, d); return Math.trunc(N(0) * f) / f }
    case 'ROUND': { const d = has(1) ? N(1) : 0; const f = Math.pow(10, d); return Math.round(N(0) * f) / f }
    case 'ROUNDUP': { const d = has(1) ? N(1) : 0; const f = Math.pow(10, d); return N(0) >= 0 ? Math.ceil(N(0) * f) / f : Math.floor(N(0) * f) / f }
    case 'ROUNDDOWN': { const d = has(1) ? N(1) : 0; const f = Math.pow(10, d); return N(0) >= 0 ? Math.floor(N(0) * f) / f : Math.ceil(N(0) * f) / f }
    case 'SIGN': return Math.sign(N(0))
    case 'PI': return Math.PI
    case 'FACT': { const n = Math.floor(N(0)); if (n < 0) err('#NUM!'); let r = 1; for (let i = 2; i <= n; i++) r *= i; return r }
    case 'RAND': return Math.random()
    case 'RANDBETWEEN': { const lo = N(0), hi = N(1); return Math.floor(Math.random() * (hi - lo + 1)) + lo }
    case 'DEGREES': return (N(0) * 180) / Math.PI
    case 'RADIANS': return (N(0) * Math.PI) / 180
    /* statistical */
    case 'AVERAGE': { const xs = numsOf(a); if (!xs.length) err('#DIV/0!'); return avg(xs) }
    case 'AVERAGEIF': {
      const crit = parseCrit(a[1] ?? '')
      const rng = asArr(a[0] ?? '')
      const avgR = has(2) ? asArr(a[2]) : rng
      const xs: number[] = []
      rng.forEach((v, i) => { if (crit(v)) xs.push(num(avgR[i] ?? 0)) })
      if (!xs.length) err('#DIV/0!')
      return avg(xs)
    }
    case 'MEDIAN': { const xs = numsOf(a).sort((x, y) => x - y); if (!xs.length) err('#NUM!'); return xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2 }
    case 'MIN': { const xs = numsOf(a); return xs.length ? Math.min(...xs) : 0 }
    case 'MAX': { const xs = numsOf(a); return xs.length ? Math.max(...xs) : 0 }
    case 'COUNT': { let n = 0; for (const arg of a) for (const v of asArr(arg)) if (typeof v === 'number') n++; else if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v.replace(/[$,]/g, '')))) n++; return n }
    case 'COUNTA': { let n = 0; for (const arg of a) for (const v of asArr(arg)) if (v !== '' && v !== undefined && v !== null) n++; return n }
    case 'COUNTBLANK': { let n = 0; for (const arg of a) for (const v of asArr(arg)) if (v === '' || v === undefined || v === null) n++; return n }
    case 'COUNTIF': {
      const crit = parseCrit(a[1] ?? '')
      const rng = asArr(a[0] ?? '')
      return rng.filter(crit).length
    }
    case 'LARGE': { const xs = numsOf([a[0] ?? []]).sort((x, y) => y - x); const k = N(1); if (k < 1 || k > xs.length) err('#NUM!'); return xs[k - 1] }
    case 'SMALL': { const xs = numsOf([a[0] ?? []]).sort((x, y) => x - y); const k = N(1); if (k < 1 || k > xs.length) err('#NUM!'); return xs[k - 1] }
    case 'RANK': {
      const xs = numsOf([a[1] ?? []])
      const v = N(0)
      const desc = !has(2) || N(2) === 0
      const sorted = [...xs].sort((x, y) => (desc ? y - x : x - y))
      const idx = sorted.findIndex((x) => x === v)
      if (idx < 0) err('#N/A')
      return idx + 1
    }
    case 'STDEV': case 'STDEVP': {
      const xs = numsOf(a)
      if (xs.length < (name === 'STDEV' ? 2 : 1)) err('#DIV/0!')
      const m = avg(xs)
      const div = name === 'STDEV' ? xs.length - 1 : xs.length
      return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / div)
    }
    case 'VAR': { const xs = numsOf(a); if (xs.length < 2) err('#DIV/0!'); const m = avg(xs); return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) }
    /* logical */
    case 'IF': return bool(a[0] ?? false) ? pick(a[1] ?? true) : (has(2) ? pick(a[2]) : false)
    case 'IFS': {
      for (let i = 0; i + 1 < a.length; i += 2) if (bool(a[i])) return pick(a[i + 1])
      err('#N/A')
    }
    case 'AND': { const xs = flatBool(a); return xs.every((x) => x) }
    case 'OR': { const xs = flatBool(a); return xs.some((x) => x) }
    case 'XOR': { const xs = flatBool(a); return xs.filter((x) => x).length % 2 === 1 }
    case 'NOT': return !bool(a[0] ?? false)
    case 'IFERROR': {
      try { const v = a[0] ?? ''; if (isErrArg(v)) return a[1] ?? ''; const xs = asArr(v); if (xs.some(isErrVal)) return a[1] ?? ''; return xs.length === 1 ? xs[0] : xs } catch { return a[1] ?? '' }
    }
    case 'TRUE': return true
    case 'FALSE': return false
    /* text */
    case 'LEN': return T(0).length
    case 'LEFT': { const n = has(1) ? N(1) : 1; return T(0).slice(0, Math.max(0, n)) }
    case 'RIGHT': { const n = has(1) ? N(1) : 1; return n <= 0 ? '' : T(0).slice(-n) }
    case 'MID': { const s = Math.max(1, N(1)); return T(0).slice(s - 1, s - 1 + Math.max(0, N(2))) }
    case 'UPPER': return T(0).toUpperCase()
    case 'LOWER': return T(0).toLowerCase()
    case 'PROPER': return T(0).replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    case 'TRIM': return T(0).trim().replace(/\s+/g, ' ')
    case 'CONCAT': case 'CONCATENATE': return flatStrs(a).join('')
    case 'TEXTJOIN': { const del = T(0); const skip = bool(a[1] ?? true); const parts = flatStrs(a.slice(2)); return (skip ? parts.filter((p) => p !== '') : parts).join(del) }
    case 'SUBSTITUTE': return T(0).split(T(1)).join(T(2))
    case 'REPT': return T(0).repeat(Math.max(0, Math.min(1000, Math.floor(N(1)))))
    case 'FIND': { const idx = T(1).indexOf(T(0), has(2) ? Math.max(1, N(2)) - 1 : 0); if (idx < 0) err('#VALUE!'); return idx + 1 }
    case 'EXACT': return T(0) === T(1)
    case 'TEXT': return textFmt(num(a[0] ?? 0), T(1))
    case 'VALUE': { const v = num(a[0] ?? 0); return v }
    /* date & time */
    case 'TODAY': return Math.floor(dateToSerial(new Date()))
    case 'NOW': return dateToSerial(new Date())
    case 'DATE': { const d = new Date(Date.UTC(N(0), N(1) - 1, N(2))); return dateToSerial(d) }
    case 'YEAR': return serialToDate(N(0)).getUTCFullYear()
    case 'MONTH': return serialToDate(N(0)).getUTCMonth() + 1
    case 'DAY': return serialToDate(N(0)).getUTCDate()
    case 'HOUR': return serialToDate(N(0)).getUTCHours()
    case 'MINUTE': return serialToDate(N(0)).getUTCMinutes()
    case 'SECOND': return serialToDate(N(0)).getUTCSeconds()
    case 'WEEKDAY': return serialToDate(N(0)).getUTCDay() + 1
    case 'DAYS': return Math.floor(num(a[0] ?? 0)) - Math.floor(num(a[1] ?? 0))
    /* lookup */
    case 'VLOOKUP': {
      const table = asArr(a[1] ?? '')
      const cols = colsOf(a[1] ?? '')
      const target = one(a[0] ?? '')
      const approx = has(3) ? bool(a[3]) : true
      let best = -1
      for (let i = 0; i < table.length; i += cols) {
        const key = table[i]
        if (!approx && eqVal(key, target)) { best = i; break }
        if (approx && typeof key === 'number' && typeof target === 'number' && key <= target) best = i
        if (approx && typeof key === 'string' && typeof target === 'string' && key.toLowerCase() <= target.toLowerCase()) best = i
      }
      if (best < 0) err('#N/A')
      const colIdx = N(2) - 1
      if (colIdx < 0 || colIdx >= cols) err('#REF!')
      return table[best + colIdx] ?? ''
    }
    case 'HLOOKUP': {
      const table = asArr(a[1] ?? '')
      const cols = colsOf(a[1] ?? '')
      const rowsN = table.length / cols
      const target = one(a[0] ?? '')
      const approx = has(3) ? bool(a[3]) : true
      const rowIdx = N(2) - 1
      if (rowIdx < 0 || rowIdx >= rowsN) err('#REF!')
      let best = -1
      for (let c = 0; c < cols; c++) {
        const key = table[c]
        if (!approx && eqVal(key, target)) { best = c; break }
        if (approx && typeof key === 'number' && typeof target === 'number' && key <= target) best = c
        if (approx && typeof key === 'string' && typeof target === 'string' && key.toLowerCase() <= target.toLowerCase()) best = c
      }
      if (best < 0) err('#N/A')
      return table[rowIdx * cols + best] ?? ''
    }
    case 'INDEX': {
      const arr = asArr(a[0] ?? '')
      const cols = colsOf(a[0] ?? '')
      const rowsN = Math.ceil(arr.length / cols)
      const rI = N(1)
      const cI = has(2) ? N(2) : 1
      if (rI < 1 || cI < 1 || rI > rowsN || cI > cols) err('#REF!')
      return arr[(rI - 1) * cols + (cI - 1)] ?? ''
    }
    case 'MATCH': {
      const arr = asArr(a[1] ?? '')
      const target = one(a[0] ?? '')
      const mt = has(2) ? N(2) : 1
      if (mt === 0) {
        const i = arr.findIndex((v) => eqVal(v, target))
        if (i < 0) err('#N/A')
        return i + 1
      }
      if (mt === 1) { let best = -1; arr.forEach((v, i) => { if (num(v) <= num(target)) best = i }); if (best < 0) err('#N/A'); return best + 1 }
      let best = -1
      arr.forEach((v, i) => { if (num(v) >= num(target)) { if (best < 0) best = i } })
      if (best < 0) err('#N/A')
      return best + 1
    }
    case 'CHOOSE': { const i = N(0); if (i < 1 || i >= a.length) err('#VALUE!'); return a[i] ?? '' }
    case 'ROW': return ctx.r
    case 'COLUMN': return ctx.c + 1
    case 'ROWS': return rowsOf(a[0] ?? '')
    case 'COLUMNS': return colsOf(a[0] ?? '')
    /* financial */
    case 'PMT': { const r = N(0), n = N(1), pv = N(2); if (n === 0) err('#DIV/0!'); if (r === 0) return -pv / n; return -(pv * r) / (1 - Math.pow(1 + r, -n)) }
    case 'FV': { const r = N(0), n = N(1), pmt = N(2), pv = has(3) ? N(3) : 0; if (r === 0) return -(pv + pmt * n); return -(pv * Math.pow(1 + r, n) + pmt * (Math.pow(1 + r, n) - 1) / r) }
    case 'PV': { const r = N(0), n = N(1), pmt = N(2); if (r === 0) return -pmt * n; return -pmt * (1 - Math.pow(1 + r, -n)) / r }
    case 'NPV': { const r = N(0); const flows = numsOf(a.slice(1)); return flows.reduce((s, f, i) => s + f / Math.pow(1 + r, i + 1), 0) }
    /* information */
    case 'ISNUMBER': { const v = one(a[0] ?? ''); return typeof v === 'number' }
    case 'ISTEXT': { const v = one(a[0] ?? ''); return typeof v === 'string' && !isErrVal(v) }
    case 'ISBLANK': { const v = one(a[0] ?? ''); return v === '' }
    case 'ISERROR': { const v = a[0] ?? ''; return asArr(v).some(isErrVal) }
    case 'NA': return '#N/A'
    default: {
      void raw
      void ev
      err('#NAME?')
    }
  }
}

const eqVal = (a: V, b: V): boolean => {
  if (typeof a === 'number' && typeof b === 'number') return a === b
  return scalar(a).toLowerCase() === scalar(b).toLowerCase()
}
const flatBool = (args: Arg[]): boolean[] => {
  const out: boolean[] = []
  for (const arg of args) {
    for (const v of asArr(arg)) { if (v === '' || v === undefined) continue; out.push(bool(v)) }
  }
  return out
}

/* ================= fill series ================= */
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** generate the value that goes `offset` cells beyond `seed` when filling */
export function fillSeries(seed: string, offset: number, step = 1): string {
  if (offset === 0) return seed
  const t = seed.trim()
  if (t === '') return ''
  const n = Number(t.replace(/,/g, ''))
  if (!Number.isNaN(n) && /^-?[\d,]*\.?\d+%?$/.test(t)) {
    const base = t.endsWith('%') ? n / 100 : n
    const out = base + step * offset
    return t.endsWith('%') ? (out * 100).toFixed(0) + '%' : String(Math.round(out * 1e10) / 1e10)
  }
  const lower = t.toLowerCase()
  const mi = MONTHS.findIndex((m) => m === lower || m.slice(0, 3) === lower.slice(0, 3))
  if (mi >= 0 && lower.length <= 9) return cap(MONTHS[(mi + offset) % 12], t)
  const di = DAYS.findIndex((d) => d === lower || d.slice(0, 3) === lower.slice(0, 3))
  if (di >= 0 && lower.length <= 9) return cap(DAYS[(di + offset) % 7], t)
  if (/^\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}$/.test(t)) {
    const [a, b, c] = t.split(/[\/-]/).map(Number)
    const yr = c < 100 ? 2000 + c : c
    const d = new Date(Date.UTC(yr, b - 1, a))
    d.setUTCDate(d.getUTCDate() + offset)
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
  }
  const m = /^(.*?)(\d+)(\D*)$/.exec(t)
  if (m && m[2]) {
    const width = m[2].length
    const inc = parseInt(m[2], 10) + step * offset
    return m[1] + String(inc).padStart(width, '0') + m[3]
  }
  return t
}
const cap = (s: string, like: string): string => (like[0] === like[0]?.toUpperCase() ? s[0].toUpperCase() + s.slice(1) : s)

/* ================= reference translation ================= */
/** shift relative refs in a formula by (dr, dc); $-anchored parts stay fixed */
export function translateRefs(formula: string, dr: number, dc: number): string {
  if (!formula.startsWith('=')) return formula
  const body = formula.slice(1)
  let out = ''
  let i = 0
  while (i < body.length) {
    const ch = body[i]
    if (ch === '"') {
      const end = body.indexOf('"', i + 1)
      out += body.slice(i, end < 0 ? body.length : end + 1)
      i = end < 0 ? body.length : end + 1
      continue
    }
    const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})/.exec(body.slice(i))
    const prev = i === 0 ? '' : body[i - 1]
    const nextCh = body[i + (m?.[0].length ?? 0)] ?? ''
    if (m && !/[A-Za-z0-9_$.!]/.test(prev) && !/[\w(.]/.test(nextCh)) {
      const [, ca, letters, cr, digits] = m
      const c0 = colIndex(letters)
      const r0 = parseInt(digits, 10)
      const cN = ca ? c0 : c0 + dc
      const rN = cr ? r0 : r0 + dr
      if (cN >= 0 && cN < 16384 && rN >= 1) out += `${ca}${colName(cN)}${cr}${rN}`
      else out += m[0]
      i += m[0].length
      continue
    }
    out += ch
    i++
  }
  return '=' + out
}

/* ================= clipboard TSV ================= */
export function toTsv(grid: string[][]): string {
  return grid.map((row) => row.map((v) => (/[",\n\t]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join('\t')).join('\n')
}
export function fromTsv(text: string): string[][] {
  return text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').map((line) => {
    const cells: string[] = []
    let cur = ''
    let q = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
        else if (ch === '"') q = false
        else cur += ch
      } else if (ch === '"') q = true
      else if (ch === '\t') { cells.push(cur); cur = '' }
      else cur += ch
    }
    cells.push(cur)
    return cells
  })
}

/* ================= CSV ================= */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') { row.push(cur); cur = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cur); cur = ''
      if (row.some((v) => v !== '')) rows.push(row)
      row = []
    } else cur += ch
  }
  row.push(cur)
  if (row.some((v) => v !== '')) rows.push(row)
  return rows
}

/* ================= statistics helpers (Task 2-a) ================= */
/** ordinary least squares on (xs, ys): slope, intercept, r² and residual standard error */
export function linreg(xs: number[], ys: number[]): { m: number; b: number; r2: number; stdErr: number } {
  const n = Math.min(xs.length, ys.length)
  if (n < 2) return { m: 0, b: 0, r2: 0, stdErr: 0 }
  let sx = 0
  let sy = 0
  let sxx = 0
  let sxy = 0
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i] }
  const den = n * sxx - sx * sx
  const m = den === 0 ? 0 : (n * sxy - sx * sy) / den
  const b = (sy - m * sx) / n
  const mean = sy / n
  let ssTot = 0
  let ssRes = 0
  for (let i = 0; i < n; i++) {
    const f = m * xs[i] + b
    ssTot += (ys[i] - mean) * (ys[i] - mean)
    ssRes += (ys[i] - f) * (ys[i] - f)
  }
  const r2 = ssTot === 0 ? 1 : Math.max(0, 1 - ssRes / ssTot)
  const stdErr = n > 2 ? Math.sqrt(ssRes / (n - 2)) : 0
  return { m, b, r2, stdErr }
}

const ffWords = (s: string): string[] => s.trim().split(/\s+/).filter(Boolean)
const ffTitle = (s: string): string => s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
/**
 * Flash-Fill pattern mining: given ≥1 (source → target) example pairs, find a
 * deterministic string transform that reproduces EVERY example, and return it
 * (with a human-readable name attached as `__name` for toasts) or null.
 */
export function flashFillRule(srcs: string[], tgts: string[]): ((s: string) => string) | null {
  if (!srcs.length || srcs.length !== tgts.length) return null
  const words = (s: string, n: number): string => ffWords(s)[n - 1] ?? ''
  type Gen = { name: string; f: (s: string) => string }
  const gens: Gen[] = [
    { name: 'whole text', f: (s) => s },
    { name: 'firstWord', f: (s) => words(s, 1) },
    { name: 'lastWord', f: (s) => ffWords(s).length ? ffWords(s)[ffWords(s).length - 1] : '' },
    { name: 'secondWord', f: (s) => words(s, 2) },
    { name: 'thirdWord', f: (s) => words(s, 3) },
    { name: 'fourthWord', f: (s) => words(s, 4) },
    { name: 'initials', f: (s) => ffWords(s).map((w) => (w[0] ?? '').toUpperCase()).join('') },
    { name: 'UPPERCASE', f: (s) => s.toUpperCase() },
    { name: 'lowercase', f: (s) => s.toLowerCase() },
    { name: 'Title Case', f: (s) => ffTitle(s) },
    { name: 'join first-last', f: (s) => { const w = ffWords(s); return w.length >= 2 ? `${w[0]}-${w[w.length - 1]}` : w[0] ?? '' } },
    { name: 'swap first/last', f: (s) => { const w = ffWords(s); return w.length >= 2 ? `${w[w.length - 1]} ${w.slice(1, -1).join(' ')} ${w[0]}`.replace(/\s+/g, ' ').trim() : s } },
    { name: 'digits only', f: (s) => s.replace(/\D+/g, '') },
    { name: 'strip digits', f: (s) => s.replace(/\d+/g, '') },
    { name: 'underscore → space', f: (s) => s.replace(/_/g, ' ') },
    { name: 'hyphen → space', f: (s) => s.replace(/-/g, ' ') },
    { name: 'camelCase split', f: (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2') },
  ]
  for (let n = 1; n <= 6; n++) gens.push({ name: `first ${n} chars`, f: (s) => s.slice(0, n) })
  for (let n = 1; n <= 6; n++) gens.push({ name: `last ${n} chars`, f: (s) => (n >= s.length ? s : s.slice(-n)) })
  for (const g of gens) {
    let ok = true
    for (let i = 0; i < srcs.length; i++) if (g.f(srcs[i]) !== tgts[i]) { ok = false; break }
    if (ok) return Object.assign(g.f, { __name: g.name })
  }
  return null
}

/* ================= spellcheck (Review ▸ Spelling) ================= */
const DICT = new Set(('the,be,to,of,and,a,in,that,have,it,for,not,on,with,he,as,you,do,at,this,but,his,by,from,they,we,say,her,she,or,an,will,my,one,all,would,there,their,what,so,up,out,if,about,who,get,which,go,me,when,make,can,like,time,no,just,him,know,take,person,into,year,your,good,some,could,them,see,other,than,then,now,look,only,come,its,over,think,also,back,after,use,two,how,our,work,first,well,way,even,new,want,because,any,these,give,day,most,us,is,are,was,were,been,being,has,had,did,does,doing,would,should,could,may,might,must,shall,name,names,employee,salary,emp,id,department,dept,designation,manager,office,total,amount,quantity,price,rate,item,items,product,products,sales,revenue,profit,cost,tax,discount,invoice,report,summary,average,sum,count,max,min,range,cell,cells,column,columns,row,rows,sheet,sheets,workbook,formula,formulas,value,values,number,numbers,text,date,dates,month,months,year,years,week,weeks,day,days,total,payment,payments,budget,expense,expenses,income,balance,account,accounts,customer,customers,vendor,vendors,order,orders,stock,inventory,warehouse,city,cities,state,country,countries,address,phone,email,website,status,active,pending,approved,rejected,completed,open,closed,start,end,due,target,actual,plan,budgeted,forecast,quarter,q1,q2,q3,q4,january,february,march,april,may,june,july,august,september,october,november,december,jan,feb,mar,apr,jun,jul,aug,sep,oct,nov,dec,monday,tuesday,wednesday,thursday,friday,saturday,sunday,mon,tue,wed,thu,fri,sat,sun,india,kolkata,mumbai,delhi,chennai,bengaluru,hyderabad,pune,excel,microsoft,office,redsec,data,entry,grade,score,marks,result,results,student,students,class,subject,subjects,attendance,present,absent,leave,bonus,overtime,hours,hour,minutes,wage,wages,note,notes,description,category,type,size,weight,height,width,color,colour,model,brand,version,code,codes,unit,units,per,each,net,gross,basic,hra,da,pf,esi,deduction,deductions,allowance,allowances,loan,advance,arrears,payable,receivable,debit,credit,ledger,journal,voucher,statement,transaction,transactions,deposit,withdraw,interest,principal,tenure,emi,insurance,policy,premium,claim,warranty,purchase,purchases,invoice,receipt,receipts,bill,bills,cash,bank,cheque,upi,card,online,offline,pending,cancelled,returned,shipped,delivered,transit,packed,verified,audit,reviews,review,quality,defect,defects,warranty,repair,service,services,client,clients,project,projects,task,tasks,milestone,deadlines,deadline,priority,high,medium,low,critical,urgent,assigned,team,teams,member,members,lead,supervisor,director,executive,officer,assistant,intern,trainee,consultant,contract,permanent,probation,resigned,retired,salary,payroll,month,monthly,yearly,annual,weekly,daily,hourly,overtime,paid,unpaid,due,total,subtotal,grand,taxable,exempt,gst,vat,cgst,sgst,igst,hsn,sac,unit,units,kg,gram,litre,metre,metre,pcs,box,packet,carton,bag,bottle,piece,pieces,dozen,gross,score').split(/[\n,]/).map((w) => w.trim().toLowerCase()).filter(Boolean))
export function spellCheckWord(w: string): boolean {
  const t = w.toLowerCase().replace(/[^a-z']/g, '')
  if (!t || /^\d+$/.test(t)) return true
  if (t.length < 3) return true
  return DICT.has(t)
}
export function spellSuggest(w: string): string[] {
  const t = w.toLowerCase()
  const best: string[] = []
  for (const d of DICT) {
    if (Math.abs(d.length - t.length) > 2) continue
    let diff = 0
    const [a, b] = d.length >= t.length ? [d, t] : [t, d]
    let i = 0
    let j = 0
    while (i < a.length && j < b.length && diff <= 2) { if (a[i] === b[j]) { i++; j++ } else { diff++; if (a.length > b.length) i++; else { i++; j++ } } }
    diff += a.length - i + b.length - j
    if (diff <= 2) best.push(d)
    if (best.length >= 6) break
  }
  return best
}
