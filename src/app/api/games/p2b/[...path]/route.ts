/* /api/games/p2b/[...path] — REDSEC Gaming Hub ▸ Ported2Browser passthrough.
 * deploy-refix 5 — THE ALL-GAMES-BLOCKED FIX. The crawler stores 171 flash/
 * arcade titles with RELATIVE embed paths ("/arcade-player/?id=<slug>&game=…")
 * and 2 runtime titles the same way — relative to the ORIGIN. Inside the OS
 * those URLs resolved against OUR domain, where no /arcade-player route
 * existed → every one of those games 404'd in its frame ("all games are
 * blocking"). This route is the same-origin pipe for that origin: it fetches
 * https://ported2browser.sbs/<path> through the system curl binary (the
 * origin's Cloudflare tier 403s the Node/undici TLS fingerprint — curl's
 * OpenSSL handshake + iframe Sec-Fetch headers pass), rewrites the document
 * so every URL lands back here, and streams assets with exact MIME types.
 *
 * deploy-refix 5c — ORIGIN-FLAKE CACHE: the origin's CDN intermittently 403/
 * 404s bursts of asset fetches (bot scoring), which shows up as random
 * "source unreachable" in the frame. So every successful fetch is cached
 * under mirror/flash-cache/<path> (vaulted forever with the mirror snapshot)
 * and every later request is served from disk — first play warms the cache,
 * after that the game is immune to origin outages. Stale cache is served
 * when the origin is unreachable. 3 retries smooth over transient challenges.
 *
 * - HTML: Cloudflare beacon/challenge scripts are stripped (they reference
 *   /cdn-cgi/* and throw in-sandbox), a <base href="/api/games/p2b/<dir>/">
 *   pins relative URLs onto this route, and a fetch/Worker shim re-prefixes
 *   absolute-path runtime fetches ("/runtime/<id>/game.swf") onto the pipe.
 * - JS modules (player.mjs, ruffle.js): the same shim is prepended so
 *   fetch()-built absolute paths resolve through the pipe.
 * - Binaries (.swf/.wasm/…): exact MIME + long-lived cache headers.
 */
import { NextResponse } from 'next/server'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { clientKey, rateLimit, tooMany } from '@/lib/server/security'
import { curlGet, rmRf, CURL_UA } from '@/lib/server/curl'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* failover v2 — THE ALWAYS-ON ORIGIN LADDER. The old single-origin pipe
 * answered "ported2browser source unreachable" (the user's "server down")
 * whenever one CDN hostname wobbled. Now the pipe walks a ladder of mirrors:
 * ported2browser.io (the current canonical host) → ported2browser.sbs (the
 * previous host, still live). The first origin that answers becomes sticky
 * (in-memory, per process) so healthy traffic never re-pays dead-origin
 * timeouts — and the disk cache below means a game fetched once keeps working
 * even if BOTH origins die. */
const ORIGINS = ['https://ported2browser.io', 'https://ported2browser.sbs']
let stickyOriginIdx = 0

/* resolve the REAL project mirror (the standalone tracer can materialize a
 * partial copy next to server.js — never use it) */
const MIRROR_BASE = (() => {
  const cwd = process.cwd()
  if (cwd.includes(`${path.sep}.next${path.sep}standalone`)) {
    const proj = path.resolve(cwd, '..', '..')
    if (fs.existsSync(path.join(proj, 'mirror'))) return proj
  }
  return cwd
})()
const FLASH_CACHE = path.join(MIRROR_BASE, 'mirror', 'flash-cache')

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  js: 'application/javascript; charset=utf-8', mjs: 'application/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  wasm: 'application/wasm',
  json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  xml: 'application/xml; charset=utf-8', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
  mp4: 'video/mp4', webm: 'video/webm',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  swf: 'application/x-shockwave-flash', spl: 'application/futuresplash',
  zip: 'application/zip', data: 'application/octet-stream', bin: 'application/octet-stream',
  dat: 'application/octet-stream', pak: 'application/octet-stream',
}

function extOf(p: string): string {
  const m = /\.([a-z0-9]{1,10})$/i.exec(p)
  return m ? m[1].toLowerCase() : ''
}

function mimeFor(p: string): string {
  return MIME[extOf(p)] || 'application/octet-stream'
}

/* fetch/Worker shim — the arcade player builds absolute-path runtime fetches
 * ("/flash-games/<id>/game.swf", "/runtime/<id>/…") at runtime; they resolve
 * against OUR origin and would 404. The shim prefixes them onto the pipes
 * (p2b passthrough + the /flash-games, /flash-runtime, /runtime routes). */
function pipeShim(): string {
  const base = '/api/games/p2b'
  return `/* REDSEC p2b pipe shim */
if(!globalThis.__rp2bBase){globalThis.__rp2bBase='${base}';
var __of=globalThis.fetch.bind(globalThis);
globalThis.fetch=function(i,init){
try{
var u=(typeof i==='string')?i:((i&&i.url)||'');
if(u&&u.charAt(0)==='/'&&u.indexOf('${base}')!==0&&u.indexOf('/cdn-cgi/')!==0){return __of('${base}'+u,init)}
}catch(e){}
return __of(i,init);
};
if(typeof Worker!=='undefined'){
var __OW=globalThis.Worker;
globalThis.Worker=function(u,o){try{if(typeof u==='string'&&u.charAt(0)==='/'&&u.indexOf('${base}')!==0){u='${base}'+u}}catch(e){}return new __OW(u,o)};
globalThis.Worker.prototype=__OW.prototype;
}}`
}

/* strip Cloudflare-injected scripts + CSP metas that can never work here */
function cleanDoc(html: string): string {
  return html
    .replace(/<script[^>]+static\.cloudflareinsights\.com[^>]*><\/script>/gi, '')
    .replace(/<script>\s*window\.__CF\$cv\$params[\s\S]*?<\/script>/gi, '')
    .replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, '')
    .replace(/https?:\/\/(?:www\.)?ported2browser\.sbs\//g, '/api/games/p2b/')
}

function cachePathFor(rest: string): string {
  return path.join(FLASH_CACHE, rest || '__doc__')
}

/* base-href directory: an extensionless doc IS its own directory
 * (/arcade-player → /arcade-player/) — relative refs resolve inside it */
function dirFor(rest: string): string {
  if (rest && !/\.[a-z0-9]{1,10}$/i.test(rest)) return `${rest}/`
  return rest.includes('/') ? `${rest.slice(0, rest.lastIndexOf('/') + 1)}` : ''
}

/* serve a cached/raw file with the right content shape */
function serveFile(file: string, rest: string, isDoc: boolean, effectiveDir: string): Response {
  const ctype = isDoc ? 'text/html; charset=utf-8' : mimeFor(rest)

  if (isDoc) {
    let html = cleanDoc(fs.readFileSync(file, 'utf8'))
    const baseHref = `/api/games/p2b/${effectiveDir}`
    const baseTag = `<base href="${baseHref}">`
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<base[^>]*>/gi, '')
      html = html.replace(/<head(\s[^>]*)?>/i, `<head$1>${baseTag}`)
    } else {
      html = baseTag + html
    }
    const shim = `<script>${pipeShim()}</script>`
    if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, `${shim}</head>`)
    else html = shim + html
    return new Response(html, {
      status: 200,
      headers: { 'Content-Type': ctype, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    })
  }

  if (ctype.includes('javascript')) {
    const text = fs.readFileSync(file, 'utf8')
    const body = text.includes('__rp2bBase') ? text : `${pipeShim()}\n${text}`
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': ctype,
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }

  const stat = fs.statSync(file)
  if (stat.size <= 64 * 1024 * 1024) {
    return new Response(fs.readFileSync(file), {
      status: 200,
      headers: {
        'Content-Type': ctype,
        'Content-Length': String(stat.size),
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }
  /* huge files stream with deferred cleanup (copied first — never stream a
   * file whose only copy lives in a temp dir about to be rm -rf'd) */
  const keep = path.join(os.tmpdir(), `p2bkeep_${Date.now()}_${Math.random().toString(36).slice(2)}`)
  fs.copyFileSync(file, keep)
  const web = Readable.toWeb(fs.createReadStream(keep)) as unknown as ReadableStream
  setTimeout(() => {
    try { fs.rmSync(keep, { force: true }) } catch { /* ignore */ }
  }, 120_000).unref?.()
  return new Response(web, {
    status: 200,
    headers: {
      'Content-Type': ctype,
      'Content-Length': String(stat.size),
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

async function handle(req: Request, segs: string[] | undefined, slugHint: string): Promise<Response> {
  const limited = rateLimit(clientKey(req, 'p2bpipe'), 1500, 60_000)
  if (!limited.ok) return tooMany(limited.retryAfter)

  const rest = (segs || []).join('/')
  for (const p of segs || []) {
    if (!p || p === '..' || p.startsWith('.') || p.includes('\\') || p.includes('\0')) {
      return NextResponse.json({ ok: false, error: 'bad path' }, { status: 400 })
    }
  }

  const ext = extOf(rest)
  const isDoc = !rest || !ext || /^(html|htm)$/i.test(ext)
  const cachePath = cachePathFor(rest)

  /* 1. cache hit — zero origin dependency (deploy-refix 5c) */
  try {
    if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
      return serveFile(cachePath, rest, isDoc, dirFor(rest))
    }
  } catch { /* fall through to origin */ }

  /* 2. origin fetch — walk the origin ladder (sticky winner first), 2 retries
   * per origin to smooth over transient CDN challenges */
  const query = new URL(req.url).search
  const refererFor = (origin: string) => `${origin}/games/${slugHint}/`
  let r: Awaited<ReturnType<typeof curlGet>> | null = null
  const order = [...ORIGINS.slice(stickyOriginIdx), ...ORIGINS.slice(0, stickyOriginIdx)]
  for (const origin of order) {
    for (let attempt = 0; attempt < 2; attempt++) {
      r = await curlGet(`${origin}/${rest}${query}`, {
        'User-Agent': CURL_UA,
        Accept: isDoc
          ? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
          : '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
        'Sec-Fetch-Site': 'same-origin',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': isDoc ? 'iframe' : 'empty',
        ...(isDoc ? { Referer: refererFor(origin) } : {}),
      }, { maxTime: 40 })
      if (r.status === 200 && r.file) break
      if (r.status === 404 && attempt >= 0) break // real miss — don't hammer this origin
      await new Promise((res) => setTimeout(res, 400 + attempt * 1200))
    }
    if (r && r.status === 200 && r.file) {
      if (ORIGINS[stickyOriginIdx] !== origin) stickyOriginIdx = ORIGINS.indexOf(origin)
      break
    }
    r = null // this origin is down — try the next one on the ladder
  }

  try {
    if (!r || r.status !== 200 || !r.file) {
      /* 3. stale-cache fallback beats a broken frame */
      try {
        if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
          return serveFile(cachePath, rest, isDoc, dirFor(rest))
        }
      } catch { /* ignore */ }
      const code = r?.status || 0
      return new Response(JSON.stringify({ ok: false, error: `ported2browser sources unreachable (both mirrors tried, last code ${code}) — cached copy served when one exists` }), {
        status: code === 404 ? 404 : 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      })
    }

    /* 4. success → cache the RAW bytes (vaulted with the mirror), then serve */
    try {
      const effective = (r.url ? r.url.replace(/^https?:\/\/[^/]+\//, '') : rest)
      const dir = effective.includes('/') ? `${effective.slice(0, effective.lastIndexOf('/') + 1)}` : dirFor(rest)
      fs.mkdirSync(path.dirname(cachePath), { recursive: true })
      fs.copyFileSync(r.file, cachePath)
      return serveFile(cachePath, rest, isDoc, dir)
    } catch {
      /* cache write failed — serve straight from the temp file */
      const dir = (r.url ? r.url.replace(/^https?:\/\/[^/]+\//, '') : rest).replace(/[^/]*$/, '')
      return serveFile(r.file, rest, isDoc, dir)
    }
  } finally {
    rmRf(r?.dir)
  }
}

export async function GET(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const { path } = await ctx.params
  /* the catalog always pairs a pipe URL with ?id=<slug> — use it as the
   * per-game Referer hint so the origin's hotlink rules stay satisfied */
  const q = new URL(req.url).searchParams.get('id') || ''
  const slugHint = /^[a-z0-9][a-z0-9_-]{0,80}$/i.test(q) ? q : '2048'
  return handle(req, path, slugHint)
}

export async function HEAD(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const { path } = await ctx.params
  const q = new URL(req.url).searchParams.get('id') || ''
  const r = await handle(req, path, /^[a-z0-9][a-z0-9_-]{0,80}$/i.test(q) ? q : '2048')
  return new Response(null, { status: r.status, headers: r.headers })
}
