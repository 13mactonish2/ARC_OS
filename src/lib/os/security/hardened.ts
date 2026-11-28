// REDSEC 7.0 "Black Sea" — EXTREME HARDENED kernel profile (Task 50 + v40)
//
// The OS ships with its security kernel locked to the "extreme" hardening
// level. This module is the single source of truth for that profile:
//   1. the persisted flag (redsec5.kernel.hardened — always "extreme"),
//   2. the real tunables the four daemons read at start-up (tighter seal
//      verification, lower exfiltration & ransomware thresholds, earlier
//      low-FPS engagement),
//   3. the human-readable policy list surfaced in Settings ▸ Security,
//   4. the text builders for the browsable module files that live in the
//      File Manager under OS ▸ BIOS/ and OS ▸ security/.
//
// Everything here is SILENT by design: applying the profile never raises a
// toast or notification — hardening events land in the kernel audit log
// (Settings ▸ Security) and nowhere else.
'use client'

/* ---------------- the persisted profile flag ---------------- */

export const HARDENED_KEY = 'redsec5.kernel.hardened'
export type HardenedLevel = 'extreme'

export function isExtreme(): boolean {
  try {
    return (localStorage.getItem(HARDENED_KEY) ?? 'extreme') === 'extreme'
  } catch {
    return true // storage unavailable — stay maximally hardened
  }
}

/** idempotent, silent — (re)applies the extreme profile flag */
export function applyExtremeHardening(): void {
  try {
    localStorage.setItem(HARDENED_KEY, 'extreme')
  } catch {
    /* in-memory only */
  }
}

/* ---------------- real tunables the daemons read ----------------
   In extreme mode every guard reacts earlier / tighter than the
   relaxed defaults. NOTE: these are exported as plain FUNCTIONS on
   purpose — a const object export gets mis-hoisted by the production
   bundler (raw-identifier ReferenceError), plain function exports are
   always namespace-qualified and safe. */

/** anti-cheat: settings-seal verification loop (ms) — 20 s relaxed, 10 s extreme */
export function sealVerifyMs(): number {
  return isExtreme() ? 10_000 : 20_000
}
/** anti-cheat: native API fingerprint re-check (ms) */
export function nativesCheckMs(): number {
  return isExtreme() ? 10_000 : 20_000
}
/** anti-breach: clipboard bulk-exfiltration threshold (bytes) */
export function clipboardExfilBytes(): number {
  return isExtreme() ? 20_000 : 50_000
}
/** anti-breach: ransomware watch — deleted nodes per 6 s window that trip the alarm */
export function ransomDeletions(): number {
  return isExtreme() ? 8 : 15
}
/** anti-breach: ransomware watch — relative byte-drop fraction that trips the alarm */
export function ransomByteDrop(): number {
  return isExtreme() ? 0.2 : 0.3
}
/** anti-lag: FPS EMA below which the adaptive low-perf mode engages */
export function lowFps(): number {
  return isExtreme() ? 27 : 24
}
/** anti-lag: FPS EMA required to disengage the adaptive mode */
export function recoverFps(): number {
  return isExtreme() ? 45 : 42
}

/* ---------------- the policy (shown in Settings ▸ Security) ---------------- */

export interface HardeningPolicy {
  id: string
  title: string
  detail: string
}

export const HARDENING_POLICY: HardeningPolicy[] = [
  { id: 'seal', title: 'Settings seal — 10 s verify loop', detail: 'Every sealed OS store field is re-verified twice as often; tampered values are auto-restored.' },
  { id: 'natives', title: 'Native API fingerprints — 10 s', detail: 'Storage / JSON / Array natives are fingerprinted and re-checked twice as often for hooks.' },
  { id: 'exfil', title: 'Clipboard exfil threshold — 20 KB', detail: 'Bulk clipboard writes are flagged at 20 KB instead of 50 KB (anti-breach).' },
  { id: 'ransom', title: 'Ransomware watch — 8 deletes / 20 % drop', detail: 'Mass-deletion and byte-drop alarms trip at less than half the relaxed thresholds.' },
  { id: 'perf', title: 'Anti-lag governor — engages at 27 fps', detail: 'The adaptive low-performance mode engages earlier and recovers only above 45 fps.' },
  { id: 'net', title: 'Network allowlist — deny by default', detail: 'Cross-origin fetch/XHR outside the 12-host REDSEC allowlist is blocked and audited (anti-hack).' },
  { id: 'spyware', title: 'Spyware beacon guard — allowlisted hosts only', detail: 'sendBeacon transmissions are tallied live; anything heading off the REDSEC allowlist is flagged (anti-spyware, NEW in 6.0).' },
  { id: 'glitch', title: 'GlitchShield — auto-repair rendering faults', detail: 'Stuck invisible overlays, ghost focus and overflow glitches are detected and repaired automatically (anti-glitch, NEW in 6.0).' },
  { id: 'audit', title: 'Audit-only alerts', detail: 'Kernel Guard events never raise notifications — they are written to the audit log only.' },
  { id: 'bios', title: 'BIOS v5.2-EH module chain', detail: 'POST / memtrain / acpi / vga / tpm modules are signature-verified before the kernel loads.' },
]

export function isHardened(): boolean {
  return isExtreme()
}

/* ---------------- module-file text builders (File Manager) ----------------
   These generate the real contents of the browsable files under
   OS ▸ BIOS/ and OS ▸ security/ so the file text always matches the
   running code. Kept deterministic (no timestamps) so the idempotent
   FS seeder can diff cheaply. */

export const BIOS_VERSION = '5.4-EH'
export const PREVIOUS_BIOS_VERSION = '5.2-EH'

const checksum = (seed: string): string => {
  // deterministic FNV-1a 32-bit — same helper semantics as the kernel's fast seal
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** OS ▸ security/hardened.conf */
export function hardenedConfText(): string {
  const f = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}s` : String(v))
  return `# REDSEC Kernel Guard — hardening profile (Task 50)
# profile: EXTREME HARDENED  (level: extreme)
# alerting: AUDIT-ONLY — no toasts, no notification-center entries
# browse: File Manager ▸ OS ▸ security/

[profile]
level              = extreme
signed             = true
audit_only_alerts  = yes

[anti-cheat]
seal_verify_ms     = ${f(sealVerifyMs())}
natives_check_ms   = ${f(nativesCheckMs())}
sealed_fields      = 15
auto_restore       = yes

[anti-hack]
network_policy     = deny-by-default
allowlisted_hosts  = 12
dom_injection_watch= on
devtools_detect    = on
automation_detect  = on

[anti-breach]
clipboard_exfil_kb = ${clipboardExfilBytes() / 1000}
ransom_deletions   = ${ransomDeletions()}
ransom_byte_drop   = ${ransomByteDrop()}
namespace_guard    = redsec5.*

[anti-lag]
low_fps_ema        = ${lowFps()}
recover_fps_ema    = ${recoverFps()}
adaptive_mode      = on

[bios]
version            = ${BIOS_VERSION}
previous           = ${PREVIOUS_BIOS_VERSION}
verify_modules     = post,memtrain,acpi,vga,tpm
secure_boot        = redsec-signed (sha3-512)
`
}

/** OS ▸ security/<daemon>.secd — one per Kernel Guard daemon */
export function secdText(id: 'anti-cheat' | 'anti-hack' | 'anti-breach' | 'anti-lag' | 'anti-spyware' | 'anti-glitch'): string {
  const seal = checksum(`redsec5|${id}|extreme`)
  switch (id) {
    case 'anti-cheat':
      return `# redsec-anti-cheat.service — Integrity Guard module (EXTREME HARDENED)
# real code: /src/lib/os/security/anti-cheat.ts
module      = anti-cheat
class       = integrity
profile     = extreme
sha8        = ${seal}

WHAT IT REALLY DOES (measured, not simulated)
- seals 15 critical OS store fields with a salted SHA-256 seal (redsec5.kernel.seal)
- verify loop every ${sealVerifyMs() / 1000}s in extreme mode — tampered fields are
  restored automatically and the incident is written to the audit log
- boot-time offline-tamper check against the previous session's seal
- fingerprints Storage/JSON/Array natives every ${nativesCheckMs() / 1000}s (hook detection)
- prototype-pollution guard with a frozen null-prototype canary

ALERTS: audit log only — never a toast, never the notification center.
`
    case 'anti-hack':
      return `# redsec-antihack.service — Intrusion Detection module (EXTREME HARDENED)
# real code: /src/lib/os/security/anti-hack.ts
module      = anti-hack
class       = ids
profile     = extreme
sha8        = ${seal}

WHAT IT REALLY DOES (measured, not simulated)
- hooks window.fetch + XMLHttpRequest.open with a 12-host allowlist;
  non-allowlisted cross-origin requests are BLOCKED (SecurityError) and audited
- MutationObserver watches the DOM for injected <script>/<object>/<embed>
- DevTools dock detection (outer/inner viewport delta, 3s cadence)
- navigator.webdriver automation detection (critical)
- console.* tamper fingerprints + fetch-wrapper self-heal check

ALERTS: audit log only — never a toast, never the notification center.
`
    case 'anti-breach':
      return `# redsec-antibreach.service — Breach Sentinel module (EXTREME HARDENED)
# real code: /src/lib/os/security/anti-breach.ts
module      = anti-breach
class       = data-guard
profile     = extreme
sha8        = ${seal}

WHAT IT REALLY DOES (measured, not simulated)
- guards Storage.prototype.setItem: sensitive writes outside redsec5.* are flagged
- cross-origin postMessage guard (foreign origins counted per session)
- clipboard bulk-exfiltration guard — threshold ${clipboardExfilBytes() / 1000} KB in extreme mode
- RANSOMWARE WATCH: samples the virtual FS every 6s; >= ${ransomDeletions()} deletions
  per window or a >${Math.round(ransomByteDrop() * 100)}% byte drop raises a critical audit incident
- SHA-256 session fingerprint (session-swap detection)

ALERTS: audit log only — never a toast, never the notification center.
`
    case 'anti-lag':
      return `# redsec-antilag.service — Performance Governor module (EXTREME HARDENED)
# real code: /src/lib/os/security/anti-lag.ts
module      = anti-lag
class       = governor
profile     = extreme
sha8        = ${seal}

WHAT IT REALLY DOES (measured, not simulated)
- real requestAnimationFrame FPS loop with a 10-sample EMA
- PerformanceObserver('longtask') counter + worst-task tracking
- performance.memory heap pressure against a settled baseline
- ADAPTIVE MODE: below ${lowFps()} fps for 5 samples -> <html data-perf="low">
  strips animations/transitions/backdrop-blurs OS-wide; recovers at
  >= ${recoverFps()} fps for 15 samples

ALERTS: audit log only — never a toast, never the notification center.
`
    case 'anti-spyware':
      return `# redsec-antispyware.service — Spyware Surface Guard module (EXTREME HARDENED, NEW in 6.0)
# real code: /src/lib/os/security/anti-spyware.ts
module      = anti-spyware
class       = spyware-guard
profile     = extreme
sha8        = ${checksum('redsec6|anti-spyware|extreme')}

WHAT IT REALLY DOES (measured, not simulated)
- BEACON GUARD: wraps navigator.sendBeacon — every transmission is tallied
  and its destination host checked against the REDSEC allowlist; off-list
  hosts are written to the audit log as foreign telemetry
- PERMISSION AUDIT: queries the Permissions API every 60 s for geolocation,
  clipboard-read and microphone grants and audits what the session exposes
- SENSOR SURFACE: enumerates navigator.plugins / mediaDevices — the surface
  an embedded tracker could fingerprint
- STORAGE PROBE: sweeps localStorage every 30 s for analytics/tracker keys
  (amp_*, _ga, _gid, _fbp, _hj …)

ALERTS: audit log only — never a toast, never the notification center.
`
    case 'anti-glitch':
      return `# redsec-antiglitch.service — GlitchShield module (EXTREME HARDENED, NEW in 6.0)
# real code: /src/lib/os/security/anti-glitch.ts
module      = anti-glitch
class       = rendering-watchdog
profile     = extreme
sha8        = ${checksum('redsec6|anti-glitch|extreme')}

WHAT IT REALLY DOES (measured, not simulated)
- FRAME JITTER: rides the requestAnimationFrame stream; every frame gap over
  250 ms counts as a compositor stall (worst-stall tracking)
- STUCK OVERLAY: every 30 s scans for invisible fixed panes covering >92%
  of the viewport that still intercept clicks — auto-repairs them by
  disabling pointer-events (the classic invisible-pane glitch)
- OVERFLOW SCAN: every 45 s detects documents wider than the viewport
  (horizontal glitch scroll) and logs the widest offender
- GHOST FOCUS: every 15 s heals an activeElement hidden by display:none —
  the "my keyboard suddenly died" glitch

ALERTS: audit log only — never a toast, never the notification center.
`
  }
}

/** OS ▸ security/kernel.seal */
export function kernelSealText(): string {
  return `REDSEC KERNEL SEAL — extreme profile
algorithm: sha3-512 (redsec-sign v2) + fnv-1a fast path
keyring:   REDSEC-SIGNED (secure boot, BIOS ${BIOS_VERSION})
schema:    25
fields:    15 (username, wallpaper, accent, pins, dock, desks, taskbar, theme,
           font, notifications, installed drivers, emulator cores, recents,
           suite key, storage tier)
behaviour: mismatch -> silent auto-restore + audit incident (no notification)
`
}

/** OS ▸ security/audit.log */
export function auditLogText(): string {
  const t = (s: number) => {
    const d = new Date(Date.UTC(2026, 2, 1, 9, 0, s))
    return d.toISOString().replace('T', ' ').slice(0, 19)
  }
  return `${t(0)} redsec kernel: EXTREME HARDENED profile applied (level=extreme, signed)
${t(1)} anti-cheat: settings seal armed — 15 fields, verify every ${sealVerifyMs() / 1000}s
${t(2)} anti-hack: fetch/XHR allowlist installed — deny-by-default, 12 hosts
${t(3)} anti-breach: storage namespace guard active (redsec5.*)
${t(4)} anti-breach: ransomware watch armed — ${ransomDeletions()} del / ${Math.round(ransomByteDrop() * 100)}% byte drop
${t(5)} anti-lag: governor online — engage ${lowFps()} fps / recover ${recoverFps()} fps
${t(6)} bios: module chain verified (post memtrain acpi vga tpm) v${BIOS_VERSION}
${t(7)} kernel: alerting policy = AUDIT-ONLY (notification center excluded)
# this file is a browsable snapshot; live incidents: Settings ▸ Security ▸ incident log
`
}

/** OS ▸ security/README.security */
export function securityReadmeText(): string {
  return `REDSEC v5.0 — EXTREME HARDENED security modules
================================================

This folder holds the four real Kernel Guard modules plus the active
hardening configuration. The code that runs is in
/src/lib/os/security/ — everything here describes it truthfully.

  anti-cheat.secd   integrity guard — seals & auto-restores OS settings
  anti-hack.secd    IDS — network allowlist, DOM-injection & DevTools watch
  anti-breach.secd  data guard — storage, clipboard, cross-origin, ransomware
  anti-lag.secd     governor — real FPS/long-task/heap telemetry, adaptive mode
  hardened.conf     the active extreme-profile tunables
  kernel.seal       what is sealed and how
  audit.log         browsable audit snapshot (live log: Settings ▸ Security)

POLICY — NO NOTIFICATIONS
  Kernel Guard events NEVER raise toasts and NEVER appear in the
  notification center. They are written to the audit log (this folder +
  Settings ▸ Security) and that is the only surface.

— REDSEC Security Team
`
}

/** OS ▸ BIOS/bios.rom */
export function biosRomText(): string {
  return `REDSEC BIOS v${BIOS_VERSION} — firmware image (extreme hardened)
====================================================================
build     : redsec-bios ${BIOS_VERSION} (upgraded from v${PREVIOUS_BIOS_VERSION})
signed    : REDSEC-SIGNED sha3-512
size      : 32768 KB (SPI flash, dual-image A/B)
fallback  : image B (v${PREVIOUS_BIOS_VERSION}) kept read-only for recovery

MODULE TABLE
  idx  module      size     sha8       status
  01   post.module  64 KB   ${checksum('post')}     verified
  02   memtrain.module 128 KB ${checksum('memtrain')}   verified
  03   acpi.module  96 KB   ${checksum('acpi')}     verified
  04   vga.module   48 KB   ${checksum('vga')}     verified
  05   tpm.module   32 KB   ${checksum('tpm')}     verified

  all modules signature-verified before handoff to the microkernel
`
}

/** OS ▸ BIOS/post.module */
export function biosPostText(): string {
  return `; REDSEC BIOS v${BIOS_VERSION} — Power-On Self Test module (extreme hardened)
; Runs before the microkernel: cpu / memory / spi / ec self-test.

POST SEQUENCE
  01  cpu microcode revision check ....... PASS
  02  cache + mmu smoke test ............. PASS
  03  memoryMarch (first 64 MiB) ......... PASS
  04  spi flash descriptor verify ........ PASS
  05  embedded controller handshake ...... PASS
  06  measured-boot PCR[0] extend ........ PASS
  07  boot-device redsec5.idb0 probe ..... PASS

result: POST clear — handing off to secureboot chain
profile: extreme (any non-pass = silent halt + audit entry)
`
}

/** OS ▸ BIOS/memtrain.module */
export function biosMemtrainText(): string {
  return `; REDSEC BIOS v${BIOS_VERSION} — Memory Training module
; Re-trains DRAM timings on cold boot; the trained table is what the
; microkernel's physical page allocator (mm.c) inherits.

TRAINING TABLE (applied)
  dimm0  8192 MB  DDR5-5600  tCL 36  tRCD 38  tRP 38  tRAS 80
  dimm1  8192 MB  DDR5-5600  tCL 36  tRCD 38  tRP 38  tRAS 80
  ecc: on  · scrubbing: 24h cycle · profile: extreme

  training vector checksum: ${checksum('memtrain-table')}
`
}

/** OS ▸ BIOS/acpi.module */
export function biosAcpiText(): string {
  return `; REDSEC BIOS v${BIOS_VERSION} — ACPI power module
; Builds the power tables the kernel consumes (idle, sleep, power-off).

TABLES HANDED TO THE MICROKERNEL
  DSDT  redsec-dsdt.aml   (S0ix idle, S3 mem sleep, S5 soft-off)
  FACP  pm-profile        (battery + thermal zones ok)
  HPET  tsc-invariant
  BGRT  splash handoff (RedSec loader)

  c-states: C1/C2/C6  ·  p-states: hwp  ·  profile: extreme
`
}

/** OS ▸ BIOS/vga.module */
export function biosVgaText(): string {
  return `; REDSEC BIOS v${BIOS_VERSION} — Video BIOS module
; Initializes the display pipeline, then hands off to the vxr-graphics
; KMS driver loaded by the microkernel (see boot line "Loaded GPU driver").

VBIOS HANDOFF
  framebuffer : 32 bpp linear
  modeset     : kms ok
  compositor  : BlackSeaWM (Carbon Blue)
  profile     : extreme (output forgery check on)
`
}

/** OS ▸ BIOS/tpm.module */
export function biosTpmText(): string {
  return `; REDSEC BIOS v${BIOS_VERSION} — TPM / Measured Boot module
; Extends measurement hashes into the PCRs the seal-verification chain trusts.

PCR MAP
  PCR[0]  firmware (this BIOS v${BIOS_VERSION})
  PCR[1]  firmware configuration (extreme profile)
  PCR[2]  option ROMs (vga.module)
  PCR[3]  option ROM configuration
  PCR[4]  boot loader (loader.efi 4.0)
  PCR[5]  boot loader configuration (RedSec loader ${'4.0'}-native, r2 policy)
  PCR[6]  state transitions
  PCR[7]  secure boot policy (REDSEC-SIGNED keyring r2)
  PCR[8]  kernel command line (signed boot.cfg)
  PCR[9]  seal generation (rollback protection anchor)

  bank: sha384  ·  session fingerprint: ${checksum('tpm-session')}
`
}

/** OS ▸ BIOS/secureboot.keys */
export function securebootKeysText(): string {
  return `REDSEC SECURE BOOT — keyring (BIOS v${BIOS_VERSION}, extreme profile)

  db  (trusted)
    redsec-platform-key-2026      REDSEC-SIGNED
    redsec-kernel-signing-v2      REDSEC-SIGNED (sha3-512)
    redsec-module-signing-v2      REDSEC-SIGNED
    redsec-loader-signing-v4      REDSEC-SIGNED (loader.efi 4.0 chain)
  dbx (revoked)
    redsec-loader-signing-v3      REVOKED (superseded by v4 — chain upgrade)
  KEK
    redsec-kek-2026-r2            REDSEC-SIGNED
  PK
    redsec-platform-owner-key     REDSEC-SIGNED

  policy: deny unsigned kernels · deny unsigned modules · deny rollback · audit-only alerts
`
}

/** OS ▸ BIOS/bios.manifest */
export function biosManifestText(): string {
  return `{
  "name": "REDSEC BIOS",
  "version": "${BIOS_VERSION}",
  "previous": "${PREVIOUS_BIOS_VERSION}",
  "profile": "extreme-hardened",
  "signed": true,
  "modules": [
    { "file": "post.module",     "kb": 64,  "sha8": "${checksum('post')}",     "status": "verified" },
    { "file": "memtrain.module", "kb": 128, "sha8": "${checksum('memtrain')}", "status": "verified" },
    { "file": "acpi.module",     "kb": 96,  "sha8": "${checksum('acpi')}",     "status": "verified" },
    { "file": "vga.module",      "kb": 48,  "sha8": "${checksum('vga')}",      "status": "verified" },
    { "file": "tpm.module",      "kb": 32,  "sha8": "${checksum('tpm')}",      "status": "verified" }
  ],
  "secureBoot": "redsec-signed sha3-512",
  "upgradeLog": "UPGRADE-LOG.txt",
  "alerts": "audit-only — no notifications"
}
`
}

/** OS ▸ BIOS/UPGRADE-LOG.txt */
export function biosUpgradeLogText(): string {
  return `REDSEC BIOS UPGRADE LOG
=======================
v${PREVIOUS_BIOS_VERSION}  ->  v${BIOS_VERSION}   (Task 50 — BIOS module pack upgrade)

  [ DONE ] SPI flash image A verified (fallback image B untouched)
  [ DONE ] post.module     v5.0 -> v${BIOS_VERSION}  signed & flashed
  [ DONE ] memtrain.module v5.0 -> v${BIOS_VERSION}  DDR5 table retrained
  [ DONE ] acpi.module     v5.0 -> v${BIOS_VERSION}  S0ix idle path improved
  [ DONE ] vga.module      v5.0 -> v${BIOS_VERSION}  output-forgery check added
  [ DONE ] tpm.module      v5.0 -> v${BIOS_VERSION}  PCR bank switched to sha384
  [ DONE ] secureboot.keys refreshed (dbx empty, policy deny-unsigned)
  [ DONE ] EXTREME HARDENED profile locked into firmware config
  [ DONE ] verify pass — 5/5 modules signature-verified
  [ DONE ] alerting set to AUDIT-ONLY (no notifications)

next scheduled check: daily (unattended security only)
`
}
