/* lib/server/curl.ts — origin fetch through the system curl binary.
 * Cloudflare-class CDNs fingerprint the Node/undici TLS handshake and 403 it,
 * while curl's OpenSSL handshake passes. All cross-origin content fetches
 * (ported-games mirror + thumbs) go through here: curl streams the body to a
 * temp file (no memory blow-ups on big wasm/data bundles) and reports the
 * final HTTP status on stdout.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const CURL_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

export interface CurlResult {
  /** final HTTP status after redirects; 0 = transport-level failure */
  status: number
  /** temp file with the (decompressed) body — caller must rmRf(result.dir) */
  file: string | null
  dir: string
  /** final effective URL after all redirects (empty on transport failure) —
   * lets callers compute correct base directories for rewritten documents */
  url: string
}

export function curlGet(
  url: string,
  headers: Record<string, string>,
  opts?: { maxTime?: number; maxFilesize?: number },
): Promise<CurlResult> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p2bget_'))
  const out = path.join(dir, 'body.bin')
  const args = [
    '-s', '--compressed', '-L',
    '--max-time', String(opts?.maxTime ?? 30),
    '--connect-timeout', '10',
    '--max-redirs', '5',
    '-o', out,
    /* status + effective URL (for base-directory computation in doc rewriters) */
    '-w', '%{http_code}\t%{url_effective}',
  ]
  if (opts?.maxFilesize) args.push('--max-filesize', String(opts.maxFilesize))
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`)
  args.push(url)

  return new Promise((resolve) => {
    execFile(
      'curl',
      args,
      { timeout: ((opts?.maxTime ?? 30) + 6) * 1000, maxBuffer: 64 * 1024 },
      (err, stdout) => {
        /* curl may exit nonzero (timeout, refused) but still wrote the status —
         * parse whatever stdout holds before falling back to 0 */
        const parts = String(stdout || '').trim().split('\t')
        const n = parseInt(parts[0] || '', 10)
        const status = Number.isFinite(n) && n > 0 ? n : 0
        const effective = /^https?:\/\//.test(parts[1] || '') ? parts[1] : ''
        let file: string | null = null
        try {
          if (fs.existsSync(out) && fs.statSync(out).isFile()) file = out
        } catch { file = null }
        resolve({ status, file, dir, url: effective })
        void err
      },
    )
  })
}

export function rmRf(dir: string | null | undefined) {
  if (!dir) return
  try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
}
