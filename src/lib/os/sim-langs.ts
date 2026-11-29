/* REDSEC v5.0 — OpenCode mini language engines (Task 26)
 * Built-in simulators for languages without a local toolchain or cloud runner:
 * R · Common Lisp · Racket · Erlang · Elixir · Scala · Verilog · NASM assembly.
 * Each implements an honest, documented subset — templates are written for it,
 * and anything outside the subset returns a clear "subset" notice, never a crash.
 */

/* ================================================================ R */
export function runR(code: string): { stdout: string; stderr: string } {
  const out: string[] = []
  const gEnv = new Map<string, unknown>()
  type Vec = number[] | string[]
  const isVec = (v: unknown): v is Vec => Array.isArray(v)
  const show = (v: unknown): string => {
    if (isVec(v)) return v.map((x) => String(x)).join(' ')
    if (typeof v === 'function') return '<function>'
    return String(v)
  }
  const num = (v: unknown): number => (typeof v === 'number' ? v : isVec(v) ? Number(v[0]) : NaN)

  const callFn = (name: string, args: unknown[], env: Map<string, unknown>): unknown => {
    const fn = env.get(name)
    if (typeof fn === 'function') return (fn as (...a: unknown[]) => unknown)(...args)
    switch (name) {
      case 'sum':
        return (args[0] as number[]).reduce((a, b) => a + Number(b), 0)
      case 'mean':
        return (args[0] as number[]).reduce((a, b) => a + Number(b), 0) / (args[0] as number[]).length
      case 'length':
        return isVec(args[0]) ? args[0].length : 1
      case 'min':
        return Math.min(...(args[0] as number[]).map(Number))
      case 'max':
        return Math.max(...(args[0] as number[]).map(Number))
      case 'sort':
        return [...(args[0] as number[])].sort((a, b) => Number(a) - Number(b))
      case 'rev':
        return [...(args[0] as number[])].reverse()
      case 'sqrt':
        return Math.sqrt(num(args[0]))
      case 'abs':
        return Math.abs(num(args[0]))
      case 'round':
        return Math.round(num(args[0]))
      case 'paste':
        return args.map(show).join(' ')
      case 'seq': {
        const a = num(args[0])
        const b = num(args[1])
        return Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + Math.sign(b - a) * i)
      }
      case 'sapply': {
        const v = isVec(args[0]) ? args[0] : [args[0]]
        const f = args[1] as (x: unknown) => unknown
        return v.map((x) => f(x))
      }
      default:
        throw new Error(`unknown function '${name}'`)
    }
  }

  class Parser {
    toks: string[]
    pos = 0
    env: Map<string, unknown>
    constructor(toks: string[], env: Map<string, unknown>) {
      this.toks = toks
      this.env = env
    }
    peek(): string | undefined {
      return this.toks[this.pos]
    }
    next(): string {
      return this.toks[this.pos++]
    }
    parseExpr(): unknown {
      let left = this.parseTerm()
      while (this.peek() === '+' || this.peek() === '-') {
        const op = this.next()
        const right = this.parseTerm()
        const l = isVec(left) ? left : [left]
        const r = isVec(right) ? right : [right]
        left = l.map((x, i) => (op === '+' ? Number(x) + Number(r[i % r.length]) : Number(x) - Number(r[i % r.length])))
      }
      return left
    }
    parseTerm(): unknown {
      let left = this.parseAtom()
      while (this.peek() === '*' || this.peek() === '/' || this.peek() === ':') {
        const op = this.next()
        const right = this.parseAtom()
        if (op === ':') {
          const a = num(left)
          const b = num(right)
          left = Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + Math.sign(b - a) * i)
        } else {
          const l = isVec(left) ? left : [left]
          const r = isVec(right) ? right : [right]
          left = l.map((x, i) => (op === '*' ? Number(x) * Number(r[i % r.length]) : Number(x) / Number(r[i % r.length])))
        }
      }
      return left
    }
    parseAtom(): unknown {
      const t = this.next()
      if (t === '(') {
        const e = this.parseExpr()
        if (this.peek() === ')') this.next()
        return e
      }
      if (t === '-') return -Number(this.parseAtom())
      if (t === 'c') {
        if (this.peek() === '(') {
          this.next()
          const items: unknown[] = []
          while (this.peek() !== ')') {
            items.push(this.parseExpr())
            if (this.peek() === ',') this.next()
          }
          this.next()
          const flat = items.flatMap((x) => (isVec(x) ? [...x] : [x]))
          return flat.every((x) => typeof x === 'number') ? (flat as number[]) : flat.map(String)
        }
        return t
      }
      if (t === 'function') {
        if (this.peek() === '(') {
          this.next()
          const params: string[] = []
          while (this.peek() !== ')') {
            params.push(this.next())
            if (this.peek() === ',') this.next()
          }
          this.next()
          const start = this.pos
          this.parseExpr()
          const bodyToks = this.toks.slice(start, this.pos)
          const defEnv = this.env
          return (...args: unknown[]) => {
            const local = new Map(defEnv)
            params.forEach((p, i) => local.set(p, args[i]))
            const bp = new Parser(bodyToks, local)
            return bp.parseExpr()
          }
        }
        return t
      }
      if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t)
      if (/^["']/.test(t)) return t.slice(1, -1).replace(/\\n/g, '\n').replace(/\\t/g, '\t')
      if (/^[A-Za-z.][\w.]*$/.test(t)) {
        if (this.peek() === '(') {
          this.next()
          const args: unknown[] = []
          while (this.peek() !== ')') {
            args.push(this.parseExpr())
            if (this.peek() === ',') this.next()
          }
          this.next()
          return callFn(t, args, this.env)
        }
        return this.env.has(t) ? this.env.get(t) : t
      }
      throw new Error(`unexpected token '${t}'`)
    }
  }

  const tokenize = (s: string): string[] => s.match(/"[^"]*"|'[^']*'|[\w.]+|<-|[-+*/(),:<>]|\S/g) ?? []

  try {
    const lines: string[] = []
    let buf = ''
    for (const raw of code.replace(/#[^\n]*/g, '').split('\n')) {
      buf += (buf ? ' ' : '') + raw.trim()
      const depth = (buf.match(/([([{])/g)?.length ?? 0) - (buf.match(/[)\]}]/g)?.length ?? 0)
      if (depth <= 0 && buf.trim()) {
        lines.push(buf.trim())
        buf = ''
      }
    }
    if (buf.trim()) lines.push(buf.trim())
    for (const line of lines) {
      const m = line.match(/^([\w.]+)\s*<-\s*([\s\S]+)$/)
      if (m) {
        const p = new Parser(tokenize(m[2]), gEnv)
        gEnv.set(m[1], p.parseExpr())
        continue
      }
      const p = new Parser(tokenize(line), gEnv)
      while (p.pos < p.toks.length) {
        const t = p.next()
        if (t === 'cat' || t === 'print') {
          if (p.peek() === '(') {
            p.next()
            const args: unknown[] = []
            while (p.peek() !== ')') {
              args.push(p.parseExpr())
              if (p.peek() === ',') p.next()
            }
            p.next()
            out.push(args.map((a) => (t === 'print' ? `[1] ${show(a)}` : show(a))).join(' '))
          }
        } else if (t) {
          p.pos--
          p.parseExpr()
        }
      }
    }
    return { stdout: out.join('\n'), stderr: '' }
  } catch (e) {
    return {
      stdout: out.join('\n'),
      stderr:
        `OpenCode R engine: ${e instanceof Error ? e.message : String(e)}\n` +
        `(supported subset: <- assignment, c(), a:b, sapply, function(x) expr, sum/mean/sort/length/min/max/rev/sqrt/abs/round/paste/seq, cat/print)\n`,
    }
  }
}

/* ================================================================ Lisp + Racket */
export function runLisp(code: string, dialect: 'lisp' | 'racket'): { stdout: string; stderr: string } {
  const out: string[] = []
  const global = new Map<string, unknown>()
  const tokenizeL = (s: string): string[] => {
    const cleaned = s.replace(/;[^\n]*/g, '').replace(/#lang\s+\w+/, '')
    const toks: string[] = []
    let i = 0
    while (i < cleaned.length) {
      const ch = cleaned[i]
      if (/\s/.test(ch)) {
        i++
        continue
      }
      if (ch === '"') {
        let j = i + 1
        while (j < cleaned.length && cleaned[j] !== '"') j++
        toks.push(cleaned.slice(i, j + 1))
        i = j + 1
        continue
      }
      if (ch === '(' || ch === ')') {
        toks.push(ch)
        i++
        continue
      }
      let j = i
      while (j < cleaned.length && !/\s/.test(cleaned[j]) && cleaned[j] !== '(' && cleaned[j] !== ')' && cleaned[j] !== '"') j++
      toks.push(cleaned.slice(i, j))
      i = j
    }
    return toks
  }
  const parseList = (toks: string[], i: { v: number }): unknown => {
    if (toks[i.v] === '(') {
      i.v++
      const items: unknown[] = []
      while (i.v < toks.length && toks[i.v] !== ')') items.push(parseAtom(toks, i))
      i.v++
      return items
    }
    return parseAtom(toks, i)
  }
  const parseAtom = (toks: string[], i: { v: number }): unknown => {
    const t = toks[i.v]
    if (t === '(') return parseList(toks, i)
    if (t === ')' ) {
      i.v++
      return []
    }
    i.v++
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t)
    if (/^".*"$/.test(t)) return t.slice(1, -1)
    return t
  }
  const ev = (x: unknown, env: Map<string, unknown>): unknown => {
    if (typeof x === 'number' || typeof x === 'string') return x
    if (!Array.isArray(x)) return env.has(x as string) ? env.get(x as string) : x
    const [head, ...rest] = x as unknown[]
    const h = typeof head === 'string' && env.has(head) && typeof env.get(head) === 'function' ? undefined : head
    const sym = typeof head === 'string' ? head : String(head)
    switch (sym) {
      case 'defun':
      case 'define': {
        if (dialect === 'lisp' && sym === 'defun') {
          /* (defun name (params...) body) */
          const name = rest[0] as string
          const params = (rest[1] as string[]) ?? []
          env.set(name, (...args: unknown[]) => {
            const local = new Map(env)
            params.forEach((p, i) => local.set(p, args[i]))
            return ev(rest[2], local)
          })
        } else if (Array.isArray(rest[0])) {
          const [name, ...params] = rest[0] as string[]
          env.set(name, (...args: unknown[]) => {
            const local = new Map(env)
            params.forEach((p, i) => local.set(p, args[i]))
            return ev(rest[1], local)
          })
        } else {
          env.set(rest[0] as string, ev(rest[1], env))
        }
        return null
      }
      case 'if':
        return ev(rest[0], env) ? ev(rest[1], env) : rest.length > 2 ? ev(rest[2], env) : null
      case 'let': {
        const local = new Map(env)
        for (const binding of rest[0] as unknown[]) {
          const [n, v] = binding as [string, unknown]
          local.set(n, ev(v, local))
        }
        return ev(rest[1], local)
      }
      case 'progn':
      case 'begin': {
        let last: unknown = null
        for (const e of rest) last = ev(e, env)
        return last
      }
      case 'loop': {
        /* (loop for i from A to B collect EXPR) */
        const items = rest.map((r) => String(r))
        const from = Number(ev(items[items.indexOf('from') + 1] as unknown, env))
        const to = Number(ev(items[items.indexOf('to') + 1] as unknown, env))
        const varName = items[2]
        const collectIdx = items.indexOf('collect')
        const res: unknown[] = []
        for (let i = from; i <= to; i++) {
          const local = new Map(env)
          local.set(varName, i)
          res.push(ev(rest[collectIdx + 1], local))
        }
        return res
      }
      case 'for/list': {
        /* (for/list ([i (in-range A B)]) EXPR) */
        const binding = rest[0] as unknown[]
        const [varName, rangeExpr] = (Array.isArray(binding[0]) ? binding[0] : binding) as [string, unknown]
        const rangeArgs = Array.isArray(rangeExpr) ? (rangeExpr.slice(1) as unknown[]).map((r) => Number(ev(r, env))) : []
        const [a, b] = rangeArgs.length >= 2 ? rangeArgs : [1, rangeArgs[0] ?? 10]
        const res: unknown[] = []
        for (let i = a; i <= b; i++) {
          const local = new Map(env)
          local.set(varName, i)
          res.push(ev(rest[1], local))
        }
        return res
      }
      case 'displayln':
        out.push(String(ev(rest[0], env)))
        return null
      case 'display':
      case 'princ':
        out.push(String(ev(rest[0], env)))
        return null
      case 'newline':
        out.push('')
        return null
      case 'format': {
        const dest = rest[0]
        const fmt = String(ev(rest[1], env))
        const args = rest.slice(2).map((a) => ev(a, env))
        let rendered = ''
        let ai = 0
        for (let i = 0; i < fmt.length; i++) {
          if (fmt[i] === '~') {
            if (fmt[i + 1] === '%') {
              rendered += '\n'
              i++
            } else if (fmt[i + 1] === '{') {
              /* ~{~A ~} iterates the list arg */
              const innerEnd = fmt.indexOf('~}', i)
              const inner = fmt.slice(i + 2, innerEnd)
              const list = args[ai++] as unknown[]
              for (const item of list) {
                rendered += inner.replace(/~A/gi, () => String(item))
              }
              i = innerEnd + 1
            } else {
              rendered += String(args[ai++])
              i++
            }
          } else rendered += fmt[i]
        }
        if (dest === 't' || dest === 'nil') out.push(rendered.replace(/\n$/, ''))
        return rendered
      }
      case '+':
      case '-':
      case '*':
      case 'quotient':
      case '/': {
        const vals = rest.map((r) => Number(ev(r, env)))
        switch (sym) {
          case '+':
            return vals.reduce((a, b) => a + b, 0)
          case '-':
            return vals.length === 1 ? -vals[0] : vals.reduce((a, b) => a - b)
          case '*':
            return vals.reduce((a, b) => a * b, 1)
          default:
            return Math.trunc(vals.reduce((a, b) => a / b))
        }
      }
      case '<':
        return Number(ev(rest[0], env)) < Number(ev(rest[1], env))
      case '>':
        return Number(ev(rest[0], env)) > Number(ev(rest[1], env))
      case '=':
        return ev(rest[0], env) === ev(rest[1], env)
      case 'list':
        return rest.map((r) => ev(r, env))
      case 'car':
        return (ev(rest[0], env) as unknown[])[0]
      case 'cdr':
        return (ev(rest[0], env) as unknown[]).slice(1)
      case 'cons':
        return [ev(rest[0], env), ...(ev(rest[1], env) as unknown[])]
      case 'length':
        return (ev(rest[0], env) as unknown[]).length
      default: {
        if (typeof h === 'undefined' && env.has(sym) && typeof env.get(sym) === 'function') {
          return (env.get(sym) as (...a: unknown[]) => unknown)(...rest.map((r) => ev(r, env)))
        }
        const fn = env.get(sym)
        if (typeof fn === 'function') return (fn as (...a: unknown[]) => unknown)(...rest.map((r) => ev(r, env)))
        if (Array.isArray(x) && x.length === 1) return ev(x[0], env)
        throw new Error(`unknown form '${sym}'`)
      }
    }
  }
  try {
    const toks = tokenizeL(code)
    const i = { v: 0 }
    while (i.v < toks.length) {
      const form = parseList(toks, i)
      ev(form, global)
    }
    return { stdout: out.join('\n'), stderr: '' }
  } catch (e) {
    return {
      stdout: out.join('\n'),
      stderr:
        `OpenCode ${dialect === 'lisp' ? 'Common Lisp' : 'Racket'} engine: ${e instanceof Error ? e.message : String(e)}\n` +
        `(supported subset: def${dialect === 'lisp' ? 'un' : 'ine'}, if, let, arithmetic, list/car/cdr/cons, ${dialect === 'lisp' ? 'format ~A ~% ~{...} , loop collect' : 'displayln, for/list + in-range'})\n`,
    }
  }
}

/* ================================================================ Erlang / Elixir / Scala (clause interpreter) */
interface Clause {
  params: string[] // '5' literal or name
  guard?: string
  body: string
}

/** split an expression at the rightmost top-level operator (depth & string aware) */
function splitTopOp(s: string, ops: string[]): [string, string, string] | null {
  let depth = 0
  let inStr = false
  for (let i = s.length - 1; i >= 0; i--) {
    const ch = s[i]
    if (ch === '"') inStr = !inStr
    if (inStr) continue
    if (ch === ')' || ch === ']') depth++
    else if (ch === '(' || ch === '[') depth--
    else if (depth === 0 && ops.includes(ch)) {
      if ((ch === '<' || ch === '>') && s[i + 1] === '=') continue
      if (i === 0) continue
      return [s.slice(0, i), ch, s.slice(i + 1)]
    }
  }
  return null
}

export function runErlang(code: string): { stdout: string; stderr: string } {
  const out: string[] = []
  const fns = new Map<string, Clause[]>()
  try {
    const src = code.replace(/%%[^\n]*/g, '').replace(/^-module\([^)]*\)\./, '').replace(/^-export\([^)]*\)\./, '')
    /* split into function definitions: clauses separated by ';' and ended by '.' */
    const defs = src.split(/\n(?=[a-z]\w*\s*\()/)
    for (const def of defs) {
      const nameM = def.match(/^([a-z]\w*)\s*\(/)
      if (!nameM) continue
      const name = nameM[1]
      const clauses: Clause[] = []
      for (const raw of def.split(';')) {
        const c = raw.replace(/\s*\.\s*$/, '').trim()
        if (!c) continue
        const m = c.match(/^[a-z]\w*\s*\(([^)]*)\)\s*(?:when\s+([^>]+?))?->\s*([\s\S]+)$/)
        if (m) {
          clauses.push({
            params: m[1].split(',').map((s) => s.trim()).filter(Boolean),
            guard: m[2]?.trim(),
            body: m[3].trim(),
          })
        }
      }
      if (clauses.length) fns.set(name, clauses)
    }
    const evalE = (expr: string, vars: Map<string, unknown>): unknown => {
      let e = expr.trim()
      /* comma sequences: stmt1, stmt2 (top-level only) */
      {
        let depth = 0
        let inStr = false
        const parts: string[] = []
        let cur = ''
        for (let i = 0; i < e.length; i++) {
          const ch = e[i]
          if (ch === '"') inStr = !inStr
          if (!inStr) {
            if (ch === '[' || ch === '(') depth++
            if (ch === ']' || ch === ')') depth--
            if (ch === ',' && depth === 0) {
              parts.push(cur)
              cur = ''
              continue
            }
          }
          cur += ch
        }
        parts.push(cur)
        if (parts.length > 1) {
          let last: unknown = null
          for (const p of parts) last = evalE(p, vars)
          return last
        }
      }
      /* list comprehension [EXPR || VAR <- LIST] (balanced scan) */
      {
        if (e.startsWith('[')) {
          let depth = 0
          let bar = -1
          let close = -1
          for (let i = 0; i < e.length; i++) {
            const ch = e[i]
            if (ch === '[') depth++
            else if (ch === ']') {
              depth--
              if (depth === 0) {
                close = i
                break
              }
            } else if (depth === 1 && ch === '|' && e[i + 1] === '|' && bar < 0) bar = i
          }
          if (close === e.length - 1 && bar > 0) {
            const expr = e.slice(1, bar).trim()
            const restM = e.slice(bar + 2, close).match(/^\s*([A-Z]\w*)\s*<-\s*([\s\S]+)$/)
            if (restM) {
              const list = evalE(restM[2], vars) as unknown[]
              return (list as unknown[]).map((item) => {
                const local = new Map(vars)
                local.set(restM[1], item)
                return evalE(expr, local)
              })
            }
          }
        }
      }
      if (/^\[[\s\S]*\]$/.test(e)) {
        const inner = e.slice(1, -1).trim()
        if (!inner) return []
        const items: unknown[] = []
        let depth = 0
        let cur = ''
        for (const ch of inner) {
          if (ch === '[' || ch === '(') depth++
          if (ch === ']' || ch === ')') depth--
          if (ch === ',' && depth === 0) {
            items.push(cur)
            cur = ''
          } else cur += ch
        }
        items.push(cur)
        return items.map((x) => evalE(String(x), vars))
      }
      /* single call: first '(' closes at the very end */
      const callMatch = e.match(/^([a-z_]\w*(?::[a-z_]\w*)?)\s*\(([\s\S]*)\)$/)
      if (callMatch) {
        const fp = e.indexOf('(')
        let d = 0
        let closesAtEnd = false
        for (let i = fp; i < e.length; i++) {
          if (e[i] === '(') d++
          else if (e[i] === ')') {
            d--
            if (d === 0) {
              closesAtEnd = i === e.length - 1
              break
            }
          }
        }
        if (closesAtEnd) {
          const args: unknown[] = []
          const inner = callMatch[2].trim()
          if (inner) {
            let dd = 0
            let cur = ''
            const parts: string[] = []
            for (const ch of inner) {
              if (ch === '(' || ch === '[') dd++
              if (ch === ')' || ch === ']') dd--
              if (ch === ',' && dd === 0) {
                parts.push(cur)
                cur = ''
              } else cur += ch
            }
            parts.push(cur)
            args.push(...parts.map((p) => evalE(p, vars)))
          }
          const fname = callMatch[1]
          if (fname === 'io:format') {
            const fmt = String(args[0])
            const fmtVal = (v: unknown): string =>
              Array.isArray(v) ? '[' + v.map((x) => (Array.isArray(x) ? fmtVal(x) : String(x))).join(',') + ']' : String(v)
            const fargs = (args[1] as unknown[]) ?? []
            let ai = 0
            let rendered = ''
            for (let i = 0; i < fmt.length; i++) {
              if (fmt[i] === '~') {
                const c = fmt[i + 1]
                if (c === 'n') rendered += '\n'
                else {
                  rendered += fmtVal(fargs[ai++] ?? '')
                  i++
                }
              } else rendered += fmt[i]
            }
            out.push(rendered.replace(/\n$/, ''))
            return 'ok'
          }
          if (fname === 'lists:seq') return Array.from({ length: Number(args[1]) - Number(args[0]) + 1 }, (_, i) => Number(args[0]) + i)
          if (fns.has(fname.split(':').pop() ?? fname)) {
            return callFn(fname.split(':').pop()!, args, vars)
          }
          throw new Error(`unknown function ${fname}`)
        }
      }
      /* arithmetic left-to-right for + - */
      const arith = splitTopOp(e, ['+', '-'])
      if (arith && !e.startsWith('"')) {
        const a = evalE(arith[0], vars)
        const b = evalE(arith[2], vars)
        return arith[1] === '+' ? Number(a) + Number(b) : Number(a) - Number(b)
      }
      if (/^[A-Z_]\w*$/.test(e)) {
        if (!vars.has(e)) throw new Error(`unbound variable '${e}'`)
        return vars.get(e)
      }
      if (/^\d+$/.test(e)) return Number(e)
      if (/^".*"$/.test(e)) return e.slice(1, -1)
      throw new Error(`cannot evaluate '${e.slice(0, 60)}'`)
    }
    const callFn = (name: string, args: unknown[], _caller: Map<string, unknown>): unknown => {
      const clauses = fns.get(name)
      if (!clauses) throw new Error(`function ${name}/${args.length} undefined`)
      for (const c of clauses) {
        if (c.params.length !== args.length) continue
        const local = new Map<string, unknown>()
        let ok = true
        for (let i = 0; i < args.length; i++) {
          const p = c.params[i]
          if (/^\d+$/.test(p)) {
            if (Number(p) !== Number(args[i])) {
              ok = false
              break
            }
          } else local.set(p, args[i])
        }
        if (ok && c.guard) {
          const [lhs, cmp, rhs] = c.guard.split(/\s+/)
          const a = Number(evalE(lhs, local))
          const b = Number(evalE(rhs, local))
          ok = cmp === '<' ? a < b : cmp === '>' ? a > b : cmp === '>=' ? a >= b : cmp === '=<' ? a <= b : cmp === '==' ? a === b : a !== b
        }
        if (ok) return evalE(c.body.replace(/\n/g, ' '), local)
      }
      throw new Error(`no matching clause for ${name}/${args.length}`)
    }
    const main = fns.get('main')
    if (!main) throw new Error('no main/0 function defined')
    callFn('main', [], new Map())
    return { stdout: out.join('\n'), stderr: '' }
  } catch (e) {
    return {
      stdout: out.join('\n'),
      stderr:
        `OpenCode Erlang engine: ${e instanceof Error ? e.message : String(e)}\n` +
        `(supported subset: function clauses with when guards, recursion, lists, [E || V <- L] comprehensions, lists:seq, io:format with ~w ~p ~n)\n`,
    }
  }
}

export function runElixir(code: string): { stdout: string; stderr: string } {
  const out: string[] = []
  const fns = new Map<string, Array<{ params: string[]; body: string }>>()
  try {
    const src = code.replace(/#[^\n]*/g, '')
    const modM = src.match(/defmodule\s+[\w.]+\s+do([\s\S]+)end/)
    if (!modM) throw new Error('no defmodule found')
    const bodySrc = modM[1]
    /* split defs */
    const defRe = /def\s+(\w+)\s*\(([^)]*)\)\s*,\s*do:\s*([\s\S]+?)(?=\n\s*def\s|\n\s*end|$)/g
    let m: RegExpExecArray | null
    while ((m = defRe.exec(bodySrc))) {
      const name = m[1]
      if (!fns.has(name)) fns.set(name, [])
      fns.get(name)!.push({ params: m[2].split(',').map((s) => s.trim()).filter(Boolean), body: m[3].trim() })
    }
    /* multi-line defs: def name do ... end */
    const blockRe = /def\s+(\w+)\s+do([\s\S]*?)\bend\b/g
    while ((m = blockRe.exec(bodySrc))) {
      if (!fns.has(m[1])) fns.set(m[1], [])
      fns.get(m[1])!.push({ params: [], body: m[2].trim() })
    }
    const evalX = (expr: string, vars: Map<string, unknown>): unknown => {
      let e = expr.trim().replace(/^do:\s*/, '')
      /* multi-statement bodies: split on newlines at top level */
      if (e.includes('\n')) {
        const stmts = e.split('\n').map((s) => s.trim()).filter(Boolean)
        if (stmts.length > 1) {
          let last: unknown = null
          for (const s of stmts) last = evalX(s, vars)
          return last
        }
        e = stmts[0]
      }
      const range = e.match(/^(\d+)\.\.(\d+)$/)
      if (range) return Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => Number(range[1]) + i)
      const map = e.match(/^Enum\.map\(\s*([\s\S]+?)\s*,\s*&(\w+)\/(\d+)\s*\)$/)
      if (map) {
        const list = evalX(map[1], vars) as unknown[]
        return list.map((x) => callFn(map[2], [x]))
      }
      const puts = e.match(/^IO\.puts\s+("(?:[^"\\]|\\.)*"|[\w.]+)$/)
      if (puts) {
        const v = evalX(puts[1], vars)
        out.push(typeof v === 'string' ? v : JSON.stringify(v))
        return null
      }
      const inspectM = e.match(/^IO\.inspect\s*\(([\s\S]+)\)$/) ?? e.match(/^IO\.inspect\s+([\s\S]+)$/)
      if (inspectM) {
        const v = evalX(inspectM[1], vars)
        out.push(JSON.stringify(v))
        return v
      }
      const arithM = splitTopOp(e, ['+', '-'])
      if (arithM && !e.startsWith('"')) {
        const a = evalX(arithM[0], vars)
        const b = evalX(arithM[2], vars)
        return arithM[1] === '+' ? Number(a) + Number(b) : Number(a) - Number(b)
      }
      /* single call: first '(' closes at the very end */
      const callMatch = e.match(/^(\w+)\s*\(([\s\S]*)\)$/)
      if (callMatch && fns.has(callMatch[1])) {
        const fp = e.indexOf('(')
        let d = 0
        let closesAtEnd = false
        for (let i = fp; i < e.length; i++) {
          if (e[i] === '(') d++
          else if (e[i] === ')') {
            d--
            if (d === 0) {
              closesAtEnd = i === e.length - 1
              break
            }
          }
        }
        if (closesAtEnd) {
          const args: unknown[] = []
          const inner = callMatch[2].trim()
          if (inner) {
            let dd = 0
            let cur = ''
            const parts: string[] = []
            for (const ch of inner) {
              if (ch === '(' || ch === '[') dd++
              if (ch === ')' || ch === ']') dd--
              if (ch === ',' && dd === 0) {
                parts.push(cur)
                cur = ''
              } else cur += ch
            }
            parts.push(cur)
            args.push(...parts.map((p) => evalX(p, vars)))
          }
          return callFn(callMatch[1], args)
        }
      }
      if (/^\d+$/.test(e)) return Number(e)
      if (/^".*"$/.test(e)) return e.slice(1, -1)
      if (/^[a-z_]\w*$/.test(e)) {
        if (!vars.has(e)) throw new Error(`undefined variable '${e}'`)
        return vars.get(e)
      }
      throw new Error(`cannot evaluate '${e.slice(0, 60)}'`)
    }
    const callFn = (name: string, args: unknown[]): unknown => {
      const clauses = fns.get(name)
      if (!clauses) throw new Error(`function ${name} undefined`)
      for (const c of clauses) {
        if (c.params.length !== args.length) continue
        const local = new Map<string, unknown>()
        let ok = true
        for (let i = 0; i < args.length; i++) {
          const p = c.params[i]
          if (/^\d+$/.test(p)) {
            if (Number(p) !== Number(args[i])) {
              ok = false
              break
            }
          } else local.set(p, args[i])
        }
        if (ok) return evalX(c.body, local)
      }
      throw new Error(`no function clause matching ${name}(${args.map((a) => String(a)).join(', ')})`)
    }
    /* run top-level call after the module (e.g. Main.run()) */
    const tail = src.replace(modM[0], '').trim()
    const tailCall = tail.match(/(\w+)\.(\w+)\s*\(\s*\)/)
    if (tailCall) callFn(tailCall[2], [])
    else {
      const run = fns.get('run') ?? fns.get('main')
      if (run) callFn(run === fns.get('main') ? 'main' : 'run', [])
    }
    return { stdout: out.join('\n'), stderr: '' }
  } catch (e) {
    return {
      stdout: out.join('\n'),
      stderr:
        `OpenCode Elixir engine: ${e instanceof Error ? e.message : String(e)}\n` +
        `(supported subset: defmodule, def with literal/var clauses, do:, recursion, IO.puts/IO.inspect, Enum.map(range, &f/1), 1..10 ranges)\n`,
    }
  }
}

export function runScala(code: string): { stdout: string; stderr: string } {
  const out: string[] = []
  const fns = new Map<string, { params: string[]; body: string }>()
  try {
    const src = code.replace(/\/\/[^\n]*/g, '')
    const objM = src.match(/object\s+(\w+)\s*\{([\s\S]+)\}/)
    if (!objM) throw new Error('no object found — define `object Main { ... }`')
    const bodySrc = objM[2]
    const defRe = /def\s+(\w+)\s*\(([^)]*)\)\s*(?::\s*[\w.[\]]+\s*)?=\s*([\s\S]+?)(?=\n\s*def\s|\n?\s*\}$|$)/g
    let m: RegExpExecArray | null
    while ((m = defRe.exec(bodySrc))) {
      fns.set(m[1], { params: m[2].split(',').map((s) => s.trim()).filter(Boolean), body: m[3].trim() })
    }
    const evalS = (expr: string, vars: Map<string, unknown>): unknown => {
      let e = expr.trim()
      /* strip outer braces block → last expression */
      if (e.startsWith('{') && e.endsWith('}')) {
        const inner = e.slice(1, -1)
        const parts: string[] = []
        let depth = 0
        let cur = ''
        for (const ch of inner) {
          if (ch === '{' || ch === '(') depth++
          if (ch === '}' || ch === ')') depth--
          if (ch === '\n' && depth === 0) {
            parts.push(cur)
            cur = ''
          } else cur += ch
        }
        parts.push(cur)
        let last: unknown = null
        for (const p of parts.map((s) => s.trim()).filter(Boolean)) last = evalS(p, vars)
        return last
      }
      const ife = e.match(/^if\s*\(([\s\S]+?)\)\s*([\s\S]+?)\s*else\s*([\s\S]+)$/)
      if (ife) return evalS(ife[1], vars) ? evalS(ife[2], vars) : evalS(ife[3], vars)
      /* depth-aware top-level binary operator split */
      const splitTopOp = (s: string, ops: string[]): [string, string, string] | null => {
        let depth = 0
        let inStr = false
        for (let i = s.length - 1; i >= 0; i--) {
          const ch = s[i]
          if (ch === '"') inStr = !inStr
          if (inStr) continue
          if (ch === ')') depth++
          else if (ch === '(') depth--
          else if (depth === 0 && ops.includes(ch)) {
            if ((ch === '<' || ch === '>') && s[i + 1] === '=') continue
            if (i === 0) continue
            return [s.slice(0, i), ch, s.slice(i + 1)]
          }
        }
        return null
      }
      const cmp = splitTopOp(e, ['<', '>'])
      if (cmp && !e.startsWith('"')) {
        const a = Number(evalS(cmp[0], vars))
        const b = Number(evalS(cmp[2], vars))
        return cmp[1] === '<' ? a < b : a > b
      }
      const println = e.match(/^println\s*\(\s*([\s\S]*?)\s*\)$/)
      if (println) {
        const v = evalS(println[1] || '""', vars)
        out.push(typeof v === 'string' ? v : JSON.stringify(v))
        return null
      }
      const mk = e.match(/^\(\s*([\s\S]+?)\s*\)\.map\s*\(\s*(\w+)\s*\)\.mkString\s*\(\s*"([^"]*)"\s*\)$/)
      if (mk) {
        const range = evalS(mk[1], vars) as unknown[]
        const fn = fns.get(mk[2])
        if (!fn) throw new Error(`function ${mk[2]} not found`)
        return range
          .map((x) => {
            const local = new Map(vars)
            local.set(fn.params[0].split(':')[0].trim(), x)
            return evalS(fn.body, local)
          })
          .join(mk[3])
      }
      const range = e.match(/^(\d+)\s+to\s+(\d+)$/) ?? e.match(/^\(\s*(\d+)\s+to\s+(\d+)\s*\)$/)
      if (range) return Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => Number(range[1]) + i)
      /* single call: first '(' closes at the very end */
      const callMatch = e.match(/^(\w+)\s*\(([\s\S]*)\)$/)
      if (callMatch && fns.has(callMatch[1])) {
        const fp = e.indexOf('(')
        let d = 0
        let closesAtEnd = false
        for (let i = fp; i < e.length; i++) {
          if (e[i] === '(') d++
          else if (e[i] === ')') {
            d--
            if (d === 0) {
              closesAtEnd = i === e.length - 1
              break
            }
          }
        }
        if (closesAtEnd) {
          const fn = fns.get(callMatch[1])!
          const arg = evalS(callMatch[2], vars)
          const local = new Map(vars)
          local.set(fn.params[0].split(':')[0].trim(), arg)
          return evalS(fn.body, local)
        }
      }
      const arithM = splitTopOp(e, ['+', '-'])
      if (arithM && !e.startsWith('"')) {
        const a = evalS(arithM[0], vars)
        const b = evalS(arithM[2], vars)
        return arithM[1] === '+' ? Number(a) + Number(b) : Number(a) - Number(b)
      }
      if (/^\d+$/.test(e)) return Number(e)
      if (/^".*"$/.test(e)) return e.slice(1, -1)
      if (/^[a-z_]\w*$/.test(e)) {
        if (!vars.has(e)) throw new Error(`undefined variable '${e}'`)
        return vars.get(e)
      }
      throw new Error(`cannot evaluate '${e.slice(0, 60)}'`)
    }
    const main = fns.get('main')
    if (!main) throw new Error('no main method defined')
    evalS(main.body, new Map())
    return { stdout: out.join('\n'), stderr: '' }
  } catch (e) {
    return {
      stdout: out.join('\n'),
      stderr:
        `OpenCode Scala engine: ${e instanceof Error ? e.message : String(e)}\n` +
        `(supported subset: object, def with typed params, if/else, recursion, (1 to 10).map(f).mkString(" "), println)\n`,
    }
  }
}

/* ================================================================ Verilog (mini event simulator) */
export function runVerilog(code: string): { stdout: string; stderr: string } {
  const out: string[] = []
  try {
    const src = code.replace(/\/\/[^\n]*/g, '')
    const regs = new Map<string, { width: number; val: number }>()
    const wires = new Map<string, { width: number; val: number }>()
    const parseNum = (t: string): number => {
      const bin = t.match(/^(\d+)'b([01xz]+)$/i)
      if (bin) return parseInt(bin[2].replace(/x/g, '0'), 2)
      const dec = t.match(/^(\d+)'d(\d+)$/i)
      if (dec) return parseInt(dec[2], 10)
      return parseInt(t, 10)
    }
    const widthOf = (t: string): number => {
      const m = t.match(/^(\d+)'[bd]/i)
      return m ? parseInt(m[1], 10) : 32
    }
    /* module defs */
    const modRe = /module\s+(\w+)\s*(?:\(([^)]*)\))?\s*;([\s\S]*?)endmodule/g
    const modules = new Map<string, { ports: string[]; body: string }>()
    let mm: RegExpExecArray | null
    while ((mm = modRe.exec(src))) modules.set(mm[1], { ports: (mm[2] ?? '').split(',').map((s) => s.trim()).filter(Boolean), body: mm[3] })
    if (modules.size === 0) throw new Error('no module found')
    const tbEntry = [...modules.keys()].find((k) => /^tb|^testbench/i.test(k)) ?? [...modules.keys()][modules.size - 1]
    const dutNames = [...modules.keys()].filter((k) => k !== tbEntry)
    if (dutNames.length === 0) throw new Error('no DUT module found — add a design module besides the testbench')
    /* collect tb regs/wires/inits */
    const tb = modules.get(tbEntry)!
    for (const decl of tb.body.matchAll(/\b(reg|wire)\b\s*(\[\s*(\d+)\s*:\s*(\d+)\s*\])?\s*([\w,\s]+?)(=([\w'\d ]+))?;/g)) {
      const width = decl[3] ? Math.abs(parseInt(decl[3], 10) - parseInt(decl[4], 10)) + 1 : 1
      const names = decl[5].split(',').map((s) => s.trim()).filter(Boolean)
      for (const n of names) {
        const store = decl[1] === 'reg' ? regs : wires
        store.set(n, { width, val: decl[7] ? parseNum(decl[7].trim()) : 0 })
      }
    }
    /* DUT instantiation + wiring */
    const instM = tb.body.match(new RegExp(`(${dutNames.join('|')})\\s+(\\w+)\\s*\\(([^)]*)\\)`))
    if (!instM) throw new Error('no DUT instantiation in the testbench')
    const dut = modules.get(instM[1])!
    const conns = new Map<string, string>() // dut port → tb signal
    for (const c of instM[3].split(',')) {
      const m2 = c.match(/\.(\w+)\s*\(\s*(\w+)\s*\)/)
      if (m2) conns.set(m2[1], m2[2])
    }
    /* dut ports */
    type Port = { name: string; dir: 'input' | 'output'; reg: boolean; width: number }
    const ports: Port[] = []
    for (const p of dut.ports) {
      const pm = p.match(/(input|output)\s+(?:(wire|reg)\s+)?(?:\[\s*(\d+)\s*:\s*(\d+)\s*\])?\s*(\w+)/)
      if (pm) ports.push({ name: pm[5], dir: pm[1] as 'input' | 'output', reg: pm[2] === 'reg', width: pm[3] ? Math.abs(parseInt(pm[3], 10) - parseInt(pm[4], 10)) + 1 : 1 })
    }
    for (const p of ports) {
      if (p.dir === 'output' && p.reg) regs.set(conns.get(p.name) ?? p.name, { width: p.width, val: 0 })
      else if (p.dir === 'output') wires.set(conns.get(p.name) ?? p.name, { width: p.width, val: 0 })
    }
    /* eval an expression against current values */
    const val = (name: string): number => regs.get(name)?.val ?? wires.get(name)?.val ?? 0
    const evalV = (raw: string): number => {
      let e = raw.trim()
      const lit = e.match(/^(\d+)'[bd]([01xz]+)$/i)
      if (lit) return parseNum(e)
      while (e.startsWith('(') && e.endsWith(')')) e = e.slice(1, -1).trim()
      const bin = e.match(/^([\s\S]+?)\s*([&|^])\s*([\s\S]+)$/)
      if (bin && !/^~/.test(e)) {
        const a = evalV(bin[1])
        const b = evalV(bin[3])
        return bin[2] === '&' ? a & b : bin[2] === '|' ? a | b : a ^ b
      }
      const add = e.match(/^([\s\S]+?)\s*([+\-])\s*([\s\S]+)$/)
      if (add) {
        const a = evalV(add[1])
        const b = evalV(add[3])
        return add[2] === '+' ? a + b : a - b
      }
      if (/^~/.test(e)) return ~evalV(e.slice(1))
      if (/^'/.test(e) || /\d*'/.test(e)) return parseNum(e)
      if (/^-?\d+$/.test(e)) return parseInt(e, 10)
      if (/^\w+$/.test(e)) return val(e)
      throw new Error(`cannot evaluate verilog expression '${e.slice(0, 50)}'`)
    }
    /* clock: always #N clk = ~clk; */
    const clockM = tb.body.match(/always\s+#(\d+)\s+(\w+)\s*=\s*~\s*(\w+)\s*;/)
    const clockPeriod = clockM ? parseInt(clockM[1], 10) : 10
    const clockReg = clockM ? clockM[2] : 'clk'
    /* DUT always blocks: always @(posedge X [or posedge Y]) begin ... end */
    const alwaysRe = /always\s*@\s*\(\s*posedge\s+(\w+)(?:\s+or\s+posedge\s+(\w+))?\s*\)\s*(?:begin([\s\S]*?)end|([\s\S]*?);)/g
    const dBlocks: Array<{ trigger: string; rst: string | null; body: string }>[] = dutNames.map((dn) => {
      const d = modules.get(dn)!
      const blocks: Array<{ trigger: string; rst: string | null; body: string }> = []
      let am: RegExpExecArray | null
      while ((am = alwaysRe.exec(d.body))) blocks.push({ trigger: am[1], rst: am[2] ?? null, body: am[3] ?? am[4] ?? '' })
      return blocks
    })
    /* initial block statements */
    const initM = tb.body.match(/initial\s+begin([\s\S]*?)end/)
    const initStmts: Array<{ at: number; text: string }> = []
    if (initM) {
      let t = 0
      for (const rawStmt of initM[1].split(';')) {
        const s = rawStmt.trim()
        if (!s) continue
        const delay = s.match(/^#(\d+)\s*([\s\S]*)$/)
        if (delay) {
          t += parseInt(delay[1], 10)
          if (delay[2].trim()) initStmts.push({ at: t, text: delay[2].trim() })
        } else initStmts.push({ at: t, text: s })
      }
    }
    /* simulate up to maxT time units */
    const maxT = Math.max(2000, ...initStmts.map((s) => s.at + 20))
    let finished = false
    for (let t = 0; t <= maxT && !finished; t++) {
      /* init statements */
      for (const s of initStmts) {
        if (s.at !== t) continue
        const dm = s.text.match(/^\$(display|write)\s*\(([\s\S]*)\)$/)
        if (dm) {
          const parts = dm[2].split(',').map((x) => x.trim())
          const fmt = parts[0].replace(/^"|"$/g, '')
          const args = parts.slice(1).map((p) => val(p))
          let ai = 0
          const rendered = fmt
            .replace(/%0?d/g, () => String(args[ai++]))
            .replace(/%b/g, () => (args[ai++]).toString(2))
            .replace(/%h/g, () => (args[ai++]).toString(16))
            .replace(/%%/g, '%')
          out.push(rendered)
          continue
        }
        if (/^\$finish/.test(s.text)) {
          finished = true
          break
        }
        const assign = s.text.match(/^([\w.]+)\s*=\s*([\s\S]+)$/)
        if (assign) {
          const target = assign[1].split('.').pop()!
          if (regs.has(target)) regs.set(target, { width: regs.get(target)!.width, val: evalV(assign[2]) })
          else if (wires.has(target)) wires.set(target, { width: wires.get(target)!.width, val: evalV(assign[2]) })
        }
      }
      /* clock edge at half-period boundaries */
      if (clockM && t > 0 && t % clockPeriod === 0) {
        const cur = regs.get(clockReg)?.val ?? wires.get(clockReg)?.val ?? 0
        const nv = cur ^ 1
        if (regs.has(clockReg)) regs.set(clockReg, { width: 1, val: nv })
        else if (wires.has(clockReg)) wires.set(clockReg, { width: 1, val: nv })
        if (nv === 1) {
          /* posedge → run DUT blocks */
          for (const blocks of dBlocks) {
            for (const b of blocks) {
              const trig = b.trigger === clockReg ? clockReg : b.trigger
              const trigVal = val(trig)
              const rstActive = b.rst ? val(b.rst) === 1 : false
              /* only react to the clocked trigger */
              if (b.trigger !== clockReg) continue
              if (rstActive) {
                /* if (rst) branch — find first assignment inside the if */
                const ifM = b.body.replace(/;\s*$/, '').match(/if\s*\(\s*(\w+)\s*\)\s*([\s\S]+?)(?:else\s*([\s\S]+))?$/)
                if (ifM && ifM[1] === b.rst) {
                  const a = (ifM[2] ?? '').replace(/;\s*$/, '').match(/(\w+)\s*<=\s*([\s\S]+)/)
                  if (a) regs.set(a[1], { width: regs.get(a[1])?.width ?? 1, val: evalV(a[2]) })
                }
              } else {
                const elseM = b.body.replace(/;\s*$/, '').match(/else\s*([\s\S]+)$/)
                const target = (elseM ? elseM[1] : b.body).replace(/;\s*$/, '').match(/(\w+)\s*<=\s*([\s\S]+)/)
                if (target) {
                  const w = regs.get(target[1])?.width ?? 1
                  const mask = w >= 32 ? 0xffffffff : (1 << w) - 1
                  regs.set(target[1], { width: w, val: evalV(target[2]) & mask })
                }
              }
              void trigVal
            }
          }
        }
      }
    }
    return { stdout: out.join('\n'), stderr: '' }
  } catch (e) {
    return {
      stdout: out.join('\n'),
      stderr:
        `OpenCode Verilog engine: ${e instanceof Error ? e.message : String(e)}\n` +
        `(supported subset: module/testbench, reg/wire with widths, always @(posedge clk or posedge rst), nonblocking <=, #delays, $display %b %0d, $finish)\n`,
    }
  }
}

/* ================================================================ NASM (mini x86-64 sim) */
export function runNasm(code: string): { stdout: string; stderr: string } {
  const out: string[] = []
  const labelPtr = new Map<string, string>()
  let lastCmp = 0
  try {
    const src = code.replace(/;[^\n]*/g, '')
    const data = new Map<string, string>() // label → bytes content
    const dataM = src.match(/section\s+\.data([\s\S]*?)(?=section|$)/)
    if (dataM) {
      for (const line of dataM[1].split('\n')) {
        const s = line.trim()
        const dm = s.match(/^(\w+)\s+db\s+"((?:[^"\\]|\\.)*)"/)
        if (dm) data.set(dm[1], dm[2].replace(/\\n/g, '\n').replace(/\\t/g, '\t'))
        const em = s.match(/^(\w+)\s+equ\s+\$\s*-\s*(\w+)$/)
        if (em) {
          const base = data.get(em[2])
          if (base !== undefined) data.set(em[1], String(base.length)) // len equ $ - hello
        }
      }
    }
    const textM = src.match(/section\s+\.text([\s\S]*)$/)
    if (!textM) throw new Error('no .text section')
    const regs = new Map<string, number>([
      ['rax', 0], ['rdi', 0], ['rsi', 0], ['rdx', 0], ['rbx', 0], ['rcx', 0], ['r8', 0], ['r9', 0], ['r10', 0], ['r12', 0], ['r13', 0], ['r14', 0], ['r15', 0],
    ])
    const lines: Array<{ label?: string; text: string }> = []
    for (const raw of textM[1].split('\n')) {
      const s = raw.trim()
      if (!s || /^global\b/.test(s)) continue
      const lm = s.match(/^(_?\w+):\s*(.*)$/)
      if (lm) {
        lines.push({ label: lm[1], text: lm[2].trim() })
        if (!lm[2].trim()) lines.push({ text: '' })
      } else lines.push({ text: s })
    }
    const labelIdx = new Map<string, number>()
    lines.forEach((l, i) => {
      if (l.label) labelIdx.set(l.label, i)
    })
    let pc = lines.findIndex((l) => l.label === '_start')
    if (pc < 0) throw new Error('no _start label')
    let steps = 0
    let exited = false
    const value = (t: string): number => {
      if (regs.has(t)) return regs.get(t)!
      if (data.has(t) && /^\d+$/.test(data.get(t)!)) return Number(data.get(t))
      if (/^\d+$/.test(t)) return parseInt(t, 10)
      if (/^0x[0-9a-f]+$/i.test(t)) return parseInt(t.slice(2), 16)
      throw new Error(`cannot resolve operand '${t}'`)
    }
    while (pc < lines.length && !exited) {
      const inst = lines[pc].text
      pc++
      if (!inst) continue
      if (++steps > 200000) throw new Error('instruction limit exceeded (infinite loop?)')
      const m = inst.match(/^(\w+)\s*([\s\S]*)$/)
      if (!m) continue
      const op = m[1].toLowerCase()
      const args = m[2].split(',').map((a) => a.trim()).filter(Boolean)
      switch (op) {
        case 'mov':
          if (regs.has(args[0])) {
            const dv = data.get(args[1])
            if (dv !== undefined && /^\d+$/.test(dv)) regs.set(args[0], Number(dv))
            else if (dv !== undefined) {
              /* pointer to a .data label */
              labelPtr.set(args[0], args[1])
              regs.set(args[0], 0)
            } else regs.set(args[0], value(args[1]))
          }
          break
        case 'xor':
          if (args[0] === args[1] && regs.has(args[0])) regs.set(args[0], 0)
          else if (regs.has(args[0]) && regs.has(args[1])) regs.set(args[0], regs.get(args[0])! ^ regs.get(args[1])!)
          break
        case 'add':
          regs.set(args[0], regs.get(args[0])! + value(args[1]))
          break
        case 'sub':
          regs.set(args[0], regs.get(args[0])! - value(args[1]))
          break
        case 'inc':
          regs.set(args[0], regs.get(args[0])! + 1)
          break
        case 'dec':
          regs.set(args[0], regs.get(args[0])! - 1)
          break
        case 'lea': {
          const inner = args[1].match(/\[(\w+)\]/)
          if (inner && data.has(inner[1])) labelPtr.set(args[0], inner[1])
          break
        }
        case 'syscall': {
          const n = regs.get('rax')!
          if (n === 1) {
            /* write */
            const label = labelPtr.get('rsi')
            const len = regs.get('rdx')!
            const content = label && data.has(label) ? data.get(label)! : ''
            out.push(len > 0 ? content.slice(0, len) : content)
          } else if (n === 60) {
            exited = true
          }
          break
        }
        case 'jmp':
          pc = labelIdx.get(args[0]) ?? pc
          break
        case 'cmp':
          lastCmp = value(args[0]) - value(args[1])
          break
        case 'je':
          if (lastCmp === 0) pc = labelIdx.get(args[0]) ?? pc
          break
        case 'jne':
          if (lastCmp !== 0) pc = labelIdx.get(args[0]) ?? pc
          break
        case 'jg':
          if (lastCmp > 0) pc = labelIdx.get(args[0]) ?? pc
          break
        case 'jl':
          if (lastCmp < 0) pc = labelIdx.get(args[0]) ?? pc
          break
        case 'nop':
          break
        default:
          throw new Error(`unsupported instruction '${op}'`)
      }
    }
    return { stdout: out.join('').replace(/\n$/, ''), stderr: '' }
  } catch (e) {
    return {
      stdout: out.join(''),
      stderr:
        `OpenCode NASM engine: ${e instanceof Error ? e.message : String(e)}\n` +
        `(supported subset: .data db/equ, mov/xor/add/sub/inc/dec/lea, syscall write+exit, jmp/cmp/je/jne/jg/jl labels)\n`,
    }
  }
}
