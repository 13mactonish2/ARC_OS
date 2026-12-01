// REDSEC 7.0 “Black Sea” — PROPRIETARY system identity
// Central constants: os-release, kernel, boot loader, init, PKG package database.
// REDSEC is a fully PROPRIETARY desktop OS owned by REDSEC Systems — built 100%
// from REDSEC source (the REDSEC native kernel & userland) with the pre-built
// Velikan 7.0 anti-virus (AI heuristics engine + spyware formula + SIG-SHIELD
// signature blocker). No third-party base, no Linux, no BSD, no GNU, no
// open-source components — every file, driver, daemon and app is proprietary
// REDSEC technology.

import { K } from './keys'

export const REDSEC = {
  distro: 'REDSEC',
  version: 'v7.0',
  verNum: '7.0',
  build: '7.0.2400',
  baseName: 'REDSEC Native',
  baseVersion: '7.0-NATIVE',
  qnxVersion: '7.0',
  codename: 'Black Sea',
  kernel: 'redsec7.0-native',
  arch: 'x86_64',
  hostname: 'redsec',
  /* v40 — boot chain upgraded: GRUB-class EFI boot manager 3.0 → 4.0
   * (RED4 stub · sha3-512 keyring r2 · measured boot PCR[0..9] · rollback
   * protection). Same 3-second menu, same entries — re-signed. */
  loader: '4.0',
  sh: '5.2.15',
  de: 'RedSecShell',
  wm: 'BlackSeaWM',
  channel: 'insider',
  pkgSources: ['https://pkg.redsec.os/stable', 'https://pkg.redsec.os/security'],
} as const

/** human display name used across boot screens, About pages, terminal banners… */
export const DISTRO_DISPLAY = `${REDSEC.distro} ${REDSEC.version}`

/** anti-virus identity (Velikan 7.0 ships pre-built with the OS) */
export const AV = {
  product: 'Velikan',
  engine: '7.0.0',
  defs: '2026.10.14.7',
  service: 'velikan.service',
}

/** REDSEC 7.0 “Black Sea” — what's new (shown in setup, start menu, changelog) */
export const V7_CHANGELOG = [
  'REDSEC 7.0 “Black Sea” — the security-fortress upgrade: every guard, seal, daemon and app re-forged on the 7.0-native kernel',
  'NEW SIG-SHIELD daemon — the hacker-code blocker: a REAL signature engine that flags hostile payloads written in PHP, C, C++, C#, Node.js, shell and kernel stanzas before they can run',
  'SIG-SHIELD stealth — the signature table is XOR-sealed in memory and compiled on boot, so payloads cannot fingerprint the scanner: undetectable protection, zero scanner strings to find',
  'NEW Anti-Tamper daemon at EXTREME level — every /etc, /boot and /usr/bin file is sealed at boot; any byte that drifts raises a CRITICAL incident and is auto-restored from the sealed snapshot (self-heal)',
  'Anti-Tamper boot-chain seal + cross-tab write guard — foreign tab writes to redsec.* keys and violent settings truncation are logged as tamper attempts',
  'Kernel Guard now runs EIGHT daemons: anti-cheat, anti-hack, anti-breach, anti-lag, anti-spyware, anti-glitch + anti-tamper, sig-shield — still 100% audit-only (zero notifications)',
  'The panel is PERMANENT (user mandate) — autohide ships OFF and the panel stays visible even over maximized windows; the ChromeOS launcher bubble is the new start menu',
  'Start menu right-click — any app can now create a DESKTOP SHORTCUT straight from the launcher (plus pin/unpin and app info)',
  'NEW DevKit — the OS development kit: live Theme Studio (window buttons, colors, wallpapers), a real server-side Node.js runtime, an API connectivity hub and full OS-state JSON import/export',
  'NEW DeepClean — the memory cleaner: real RAM + browser-storage + OS-disk meters, staged Clean-All that purges temp, trims logs, wipes clipboard orphans and closes background windows',
  'NeoChat — the Discord era is over: the OS messenger is now the KDE NeoChat experience with secure text, photos, video, audio and files — everything saved forever',
  'Velikan 7.0 — the engine now pairs AI heuristics with the SIG-SHIELD signature table (32 sealed signatures) and reports straight into the Security Core feed',
  'Black Sea shell identity — BlackSeaWM compositor, refreshed Carbon Blue accents, and the About/neofetch ring now reports 7.0.2400-insider',
]

/** REDSEC 6.0 “BlueStringRay” — what shipped in 6.0 (kept for the full changelog) */
export const V6_CHANGELOG = [
  'REDSEC 6.0 “BlueStringRay” — the biggest upgrade yet: every app, icon, driver and guard refreshed on the 6.0-native kernel',
  'Carbon Blue shell — the taskbar/panel, Start menu, window accents and the whole theme move to the new Carbon Blue identity',
  'NEW Neural Core (BlueStringRay-N1) — neural code activation ships enabled: the shell learns which apps you use and re-ranks Start, recents and search in real time',
  'Velikan 6.0 — anti-virus formula upgraded to 32 signatures with the new spyware-beacon heuristic engine',
  'NEW anti-spyware daemon — audits Permissions API grants, counts foreign beacon transmissions and fingerprints sensor surface in real time',
  'NEW anti-glitch daemon (GlitchShield) — measures frame jitter, stuck overlays and DOM overflow, and auto-repairs rendering glitches before you see them',
  'Kernel Guard now runs SIX daemons: anti-cheat, anti-hack, anti-breach, anti-lag + anti-spyware, anti-glitch — still 100% audit-only (zero notifications)',
  'Hardware support matrix 6.0 — Wi-Fi 7, Bluetooth 6.0, USB4 v2 (80 Gb/s), Thunderbolt 4, NVMe 2.0, eSIM, VRR/HDR displays, WebGPU & AV1 decode',
  'Insider channel — this build reports as 6.0.2400-insider; About and neofetch show the ring',
  'Fresh Carbon Blue wallpaper pack — new stock imagery seeds plus a dedicated BlueStringRay desktop backdrop',
  'Split-screen engine (Task 51) — right-edge & corner snapping, paired divider resize, dock-aware tiling that re-fits live',
  'Terminal AI chat (Task 53) — type AI and the BlueStringRay-N1 neural core activates in 10 s, then answers ANY question in the terminal',
  'AI Suite (Task 53) — the AI gets its own Open Suite packs: 1 / 2 / 6 / 12 months free, activated by QR + 6-digit handshake with REDSEC Mobile',
  'NEW Cone Player (Task 53) — VLC-class player for every video/audio format with playlist, speed, shuffle & loop; converts any text file into a playable stream',
  'Every stock app re-verified on the 6.0 kernel: YouTube watch page, Sheet/Word/Presentation ribbons, GLONASS, WDT, Kalkulator, Booster, OpenCode…',
  '100% PROPRIETARY — every third-party file, package list, boot path and license text was purged; the OS now runs exclusively on REDSEC-owned code (Task 54)',
  'NEW Developer Options (Task 55) — Settings › Developer options: scan the QR with REDSEC Mobile, confirm “Yes, I’m”, type the 6-digit code and the OS unlocks — screen lock, OS files, text editing and the Velikan Owner Console',
  'NEW Cone Player network streams (Task 57) — copy-paste ANY music link straight into Cone Player: direct MP3/FLAC/MP4 streams, YouTube music links on the remote engine, and an automatic REDSEC relay when a host refuses direct play',
  'Velikan (Task 63) — the old anti-virus name is retired forever: the pre-built threat-operations console is now VELIKAN (same engine, same protection, new name)',
  'Task 66 — the desktop gets its new identity: App Store → Open Store, Terminal → Term X, Web Browser → FasterNet, Songs → Audio Fly (full-length streaming — real complete songs, never 30-second previews)',
  'Task 66 — zero scare on the desktop: the boot-time "threats detected" alerts are gone for good (Velikan keeps protecting silently, audit-only)',
  'Task 66 — Boot Loader Studio: Settings ▸ Boot Loader — write up to 50 of your own boot lines, name the machine, pick the [ DONE ] / [ .. ] / text / accent colors, live preview, saved forever (the real boot files live in File Manager ▸ OS ▸ boot/)',
  'Task 66 — the PHP SecureStore ships in File Manager ▸ OS ▸ php-secure/ — AES-256-GCM at rest, sha3-256 integrity, signed tokens; every OS file stored encrypted',
  'Task 68 — Audio Fly is now powered by YouTube Music in real time: live search, Quick picks feed, artist pages and FULL-length songs through the built-in player — never 30-second previews',
  'Task 68 — verified artists land in Audio Fly: the blue "Official Artist Channel" checkmark (real YouTube badge data) on artists, songs and the player bar, with subscriber counts',
  'Task 66 — Web Games land in the Gaming Hub: full PC ports (DOOM, Wolfenstein 3D, Prince of Persia, Lemmings…) and console classics (Sonic, Tetris, Dig Dug, Galaga…) playable right inside the OS — every source verified, guarded frames, zero page errors',
  'Task 66 — Term X ▸ `mobile`: scan the QR and run the OS terminal from your phone or tablet — saved forever, real command execution on the PC, `mobile off` disables it, `mobile new` starts a fresh pairing',
  'Task 66 — live Performance widget on the desktop: real FPS, CPU/GPU meters, RAM and the GPU name; no-network screens for every web app when WiFi is off',
]

/** REDSEC 5.0 history — kept for the full changelog */
export const V5_CHANGELOG = [
  'REDSEC native kernel 5.0 — the OS now runs entirely on its own proprietary source, no third-party base',
  'NEW Open Suite activation packs — Word, Sheet, Presentation, Kalkulator, PDF, Songs & YouTube in the App Store',
  'Boot sequence rebuilt — RedSec loader + microkernel hand-off (20-second boot)',
  'Velikan 5.0 — AI heuristic scanner, 16 signatures, scheduled daily scans',
  'NEW Web Apps store — install YouTube, GitHub, Reddit, WhatsApp & 20+ sites as real desktop apps',
  'NEW Drivers & Emulation store — web drivers with live dependency checks + retro cores with complete BIOS packs',
  'NEW Personalization — right-click Start / taskbar / any icon to set a custom image, GIF live wallpapers, custom panel & title-bar colors, realtime dark/light theme',
  'Code Studio retired in 5.0.1 — OneCompiler stays as the built-in development app',
  'NEW Clock — world clocks, alarms, stopwatch and timer',
  'NEW Calendar — month view with persisted events and agenda',
  'NEW Booster App — GPU boost, live hardware monitor & task manager in one console',
  'NEW 2048 — the classic tile game, fully offline',
  'NEW Backup Center — one-click full OS backup & restore',
  'Task 37 — Kalkulator: Calculator + Graphic Calc + Sci Converter merged into one math suite (grapher, algebra, integrals, units, electricity, currency)',
  'Task 40 — Sheet rebuilt as Excel-class app: full ribbon (Home/Insert/Draw/Page Layout/Formulas/Data/Review/View), 88 functions, live charts, sparklines, autofilter, freeze panes, conditional formatting, comments, spell check, protect sheet, print preview & real .xlsx round-trip',
  'Task 41 — Word & Presentation rebuilt as real MS Office apps (10/12-tab dark ribbons, A4 editor, styles, TOC, footnotes, citations, mail merge, comments, spell check, track changes, print; slides canvas with themes, transitions, animations, ink, tables, charts, presenter view, real .pptx round-trip) — plus OS hotkey fix so typing in apps never triggers 1/L/P/V/K/M shell shortcuts',
  'Task 42 — Real share links for Word / PowerPoint / Excel: Share → copy the link, paste it in WhatsApp / Telegram / X / Email — it opens the document in the matching app on any REDSEC device',
  'Task 43 — Removed the hardware port probe (USB / HDMI / Ethernet notifications) and the Wide Screen dual-connect feature per user request',
  'Task 45 — Removed the Private App and every QR / 6-digit code gate: setup is now 3 quick steps (continent → username → password) and all storage plans are free',
  'Task 46 — Backup Center moved into Settings ▸ Backup, and the REDSEC Kernel Guard ships: anti-cheat, anti-hack, anti-breach and anti-lag daemons protect the kernel, settings and files in real time',
  'Task 47 — Clock + Calendar merged into WDT (World Date Time): one app with world clocks, the date calendar, alarms, stopwatch and timer — old icons, pins and commands remapped automatically',
  'Task 48 — Map is now GLONASS: rebuilt on the official OpenStreetMap embed (osm.org /export/embed?bbox=…&layer=mapnik) with Nominatim place search, zoom, map layers, a live pin marker, coordinate readout and the classic "View Larger Map" footer link — Google Maps fully retired',
  'Task 49 — YouTube rebuilt as the real desktop watch page: channel avatar + name + verified badge + subscriber count, Subscribe, Like/Dislike with counts, Share, Save, Description & Comments side drawers (post your own), Up Next rail, and a full search-results grid with durations, New badges, verified channels, view counts and ages',
  'Boot loader upgraded — 56 fake boot codes now flash by, BIOS v5.2-EH module chain first, every stage stamped [ DONE ] instead of [ OK ]',
  'Kernel notifications silenced — Kernel Guard incidents now stay in the security log (Settings ▸ Security) and never pop up in the notification center',
  'Task 50 — BIOS module pack upgraded to v5.2-EH (post / memtrain / acpi / vga / tpm, secure-boot keyring, upgrade log) and the kernel locked to the EXTREME HARDENED profile: 10 s seal verification, 20 KB clipboard-exfil threshold, 8-delete ransomware watch, 27 fps anti-lag engagement — every module file browsable in File Manager ▸ OS ▸ BIOS/ and OS ▸ security/, and all guard alerts stay silent (audit log only, zero notifications)',
  'Task 51 — Split-screen engine fixed: dragging to the right screen edge (and every corner) now snaps — Windows-style paired divider resize lets you drag the seam between two tiled windows and both resize together, all snap geometry respects the dock position (top/left/right docks no longer get covered), and tiled layouts instantly re-fit on viewport resize or dock move',
  'Fresh Carbon Red wallpaper pack (18 wallpapers) and refreshed identity',
]

export const PRETTY_NAME = `${DISTRO_DISPLAY} (REDSEC Native kernel ${REDSEC.qnxVersion})`

export const OS_RELEASE_TEXT = `PRETTY_NAME="${PRETTY_NAME}"
NAME="${REDSEC.distro}"
VERSION_ID="${REDSEC.verNum}"
VERSION="${REDSEC.verNum} (${REDSEC.codename})"
VERSION_CODENAME=${REDSEC.codename}
ID=redsec
HOME_URL="https://www.redsec-os.dev/"
SUPPORT_URL="https://www.redsec-os.dev/support"
BUG_REPORT_URL="https://bugs.redsec-os.dev/"
KERNEL="${REDSEC.kernel}"
SOURCE="https://source.redsec-os.dev/"
REDSEC_BUILD="${REDSEC.build}"
SECURITY_SUITE="${AV.product} ${AV.engine}"
LICENSE="PROPRIETARY — REDSEC EULA v6"
`

export const PKG_CONF_TEXT = `# REDSEC package repositories — pkg(8) configuration
Stable: {
  url: "${REDSEC.pkgSources[0]}",
  enabled: yes
}
Security: {
  url: "${REDSEC.pkgSources[1]}",
  enabled: yes
}
# All packages are proprietary REDSEC builds served from the
# built-in OTA store (redsec-ota://local) — signed with the REDSEC keyring.
`

export const MOTD_TEXT = `REDSEC v7.0 “Black Sea” — proprietary software of REDSEC Systems.

This system is licensed exclusively under the REDSEC End User License
Agreement (EULA v7). Unauthorized copying, redistribution, reverse
engineering or modification of any REDSEC component is prohibited.

${REDSEC.distro} ${REDSEC.version} (REDSEC Native base) comes with
ABSOLUTELY NO WARRANTY, to the extent permitted by applicable law.

${AV.product} ${AV.engine} is protecting this system — real-time anti-virus is active.
Black Sea Shield is enforcing EXTREME anti-tamper — breaches are banned forever.
`

export const HOSTS_TEXT = `127.0.0.1\tlocalhost
127.0.1.1\t${REDSEC.hostname}

# REDSEC resolver map — managed by RedSec Network Manager
::1     localhost
`

export const PASSWD_TEXT = `root:x:0:0:System Administrator:/root:/bin/rsh
redsec:x:998:998:REDSEC System Services:/opt/redsec:/bin/rsh
velikan:x:997:997:Velikan Anti-Virus:/var/lib/velikan:/bin/rsh
neural:x:996:996:BlackSea-N1 Neural Core:/var/lib/redsec-neural:/bin/rsh
audit:x:995:995:REDSEC Audit Journal:/var/log/redsec:/bin/rsh
`

/* ---------------- Boot loader menu ---------------- */

export const LOADER_ENTRIES = [
  { label: `${DISTRO_DISPLAY} — Secure Edition (REDSEC native kernel)`, sub: `RedSec microkernel ${REDSEC.qnxVersion}`, primary: true },
  { label: `Advanced options for ${REDSEC.distro}`, sub: 'recovery · RedSec loader' },
  { label: 'Memory test (redsec-memtest.rx64)', sub: '' },
  { label: 'Firmware setup (BIOS/UEFI)', sub: '' },
]

/* 62 fake boot codes — BIOS v5.4-EH module chain first, then the 7.0 kernel,
   neural core and the six guards; every stage completes, printed [ DONE ] */
export const BOOT_LINES: Array<[ok: boolean, text: string]> = [
  [true, `BIOS v5.4-EH — verifying module signatures (post, memtrain, acpi, vga, tpm) …`],
  [true, 'BIOS POST — cpu / memory / spi / ec self-test passed (extreme profile).'],
  [true, 'BIOS memtrain — DDR5 training table applied (tCL 36-38-38-80, ECC on).'],
  [true, 'BIOS acpi — power tables handed over (S0ix idle, S3 mem, S5 soft-off).'],
  [true, 'BIOS vga — VBIOS handoff to vxr-graphics (modeset ok).'],
  [true, 'BIOS tpm — measured boot extended into PCR[0..9] (sha384 bank, r2 policy).'],
  [true, `loader.efi 4.0 — GRUB-class EFI boot manager · secure-boot chain verified (sha3-512 keyring r2) · rollback protection on.`],
  [true, 'Kernel lockdown — EXTREME HARDENED profile active (audit-only alerts).'],
  [true, 'BIOS glitch-bypass preflight — display path verified, 0 stuck overlays.'],
  [true, `Loading RedSec microkernel ${REDSEC.qnxVersion}-redsec (Black Sea) …`],
  [true, 'Loading RedSec kernel modules (redsec-security.ko redsec-net.ko redsec-neural.ko) …'],
  [true, 'Loading redsec memory disk (md0) …'],
  [true, `Started ${AV.product} 7.0 Anti-Virus — real-time protection + AI heuristics (engine ${AV.engine}, defs ${AV.defs}, 32 signatures).`],
  [true, 'Started Velikan Scheduled Scanner — daily quick scan armed.'],
  [true, 'Neural core activation — BlackSea-N1 weights sealed, inference bus online (audit-only).'],
  [true, 'Mounted /home (idb0 virtual filesystem).'],
  [true, 'Mounted /tmp as ramfs.'],
  [true, 'Started RedSec Message-Passing Bus (rmsg).'],
  [true, 'Started PKG Package Daemon (pkg(8)) — proprietary catalogue verified.'],
  [true, 'Started Network Manager (wifi / internet / sharing).'],
  [true, 'Started RedSec Sound Server — drivers: sound, gpu loaded.'],
  [true, 'Started RedSec Window Server (BlueStringWM — Carbon Blue compositor).'],
  [true, 'Started Session Coordinator (RedSec init).'],
  [true, 'Started Login Service (RedSecDM display manager).'],
  [true, 'Reached target Graphical Interface.'],
  [true, 'Verified kernel image signature (redsec-sign v2, sha3-512).'],
  [true, 'Loaded Secure Boot chain — REDSEC-SIGNED keyring trusted.'],
  [true, 'Started Integrity Measurement Architecture (ima-redsec).'],
  [true, 'Activated anti-cheat daemon (redsec-anticheat.socket).'],
  [true, 'Activated anti-hack watcher (redsec-antihack.service).'],
  [true, 'Activated anti-breach sentinel (redsec-antibreach.timer).'],
  [true, 'Activated anti-lag governor (redsec-antilag.service).'],
  [true, 'Activated anti-spyware daemon (redsec-antispyware.service — beacon guard).'],
  [true, 'Activated anti-glitch daemon (redsec-antiglitch.service — GlitchShield).'],
  [true, 'Sealed system settings store (/etc/redsec/settings.idb).'],
  [true, 'Mounted /var/log (redsec audit journal, persistent).'],
  [true, 'Started Audit Kernel Logger (auditd → redsec5.kernel.*).'],
  [true, 'Started Firewall Composer (redfw, profile: balanced).'],
  [true, 'Applied DNS SEC resolvers (9.9.9.9, 149.112.112.112).'],
  [true, 'Brought up loopback (lo) and redsecnet0 bridge.'],
  [true, 'Started DHCP Client Daemon (redsec-dhcp6).'],
  [true, 'Synced system clock via NTP (pool.redsec.time).'],
  [true, 'Probing hardware support matrix 6.0 — wifi7 bt6.0 usb4v2 nvme2.0 vrr hdr webgpu av1 …'],
  [true, 'Started Device Manager — probed usb, pci, hid, block.'],
  [true, 'Loaded GPU driver (vxr-graphics, kms modeset ok).'],
  [true, 'Loaded Audio driver (hd-audio, redsec-audio stack).'],
  [true, 'Started Bluetooth Manager (redsec-bt, adapter ready).'],
  [true, 'Started Print Service (redsec-print, no queues).'],
  [true, 'Started Thumbnail Cache Daemon (thumbsd).'],
  [true, 'Indexed desktop entries (47 apps, 12 folders).'],
  [true, 'Restored user session layout (windows, pins, desks).'],
  [true, 'Started Clipboard Manager (redsec-clip, history on).'],
  [true, 'Started Notification Daemon (redsec-notifyd).'],
  [true, 'Started Screenshot & Screen-Record Service (shotd).'],
  [true, 'Started Virtual Keyboard Service (osk).'],
  [true, 'Started Voice Input Pipeline (voiced — mic armed).'],
  [true, 'Warmed app cache (Sheet, Word, Presentation, GLONASS).'],
  [true, 'Started RedSec Update Agent (unattended security only).'],
  [true, 'Started Crash Reporter (redsec-coredump, rate-limited).'],
  [true, 'Started Power Profiler (battery + thermal zones ok).'],
  [true, 'Reached target Multi-User (runlevel 5, graphical).'],
  [true, 'Reached target RedSec Desktop Session (redsec7.target — Black Sea).'],
]

/* ---------------- PKG package database (100% proprietary REDSEC builds) ---------------- */

export interface Pkg {
  name: string
  ver: string
  mb: number // download size
  desc: string
  app?: string // OS app to open after install (installs it visually too)
}

/* base package count — the already-installed REDSEC 6.0 system */
export const PKG_BASE = 1912

export const RPKGS: Pkg[] = [
  { name: 'redsec-aurora', ver: '6.0.2400-1', mb: 63, desc: 'REDSEC Aurora web browser — sandboxed, shield-integrated', app: 'browser' },
  { name: 'redsec-webkit', ver: '6.0.1-1', mb: 41, desc: 'proprietary web engine that powers REDSEC Aurora', app: 'browser' },
  { name: 'redsec-pixelstudio', ver: '6.0.0-1', mb: 22, desc: 'REDSEC Pixel Studio image editor', app: 'photoeditor' },
  { name: 'redsec-paintpro', ver: '2.0.0-1', mb: 41, desc: 'REDSEC Paint Pro digital painting suite', app: 'paint' },
  { name: 'redsec-cone', ver: '6.0.0-1', mb: 8, desc: 'REDSEC Cone Player — plays every video & audio format on the 6.0 kernel', app: 'songs' },
  { name: 'redsec-writer', ver: '5.0.0-1', mb: 29, desc: 'Open Suite word processor', app: 'word' },
  { name: 'redsec-sheet', ver: '5.0.0-1', mb: 31, desc: 'Open Suite spreadsheet', app: 'sheet' },
  { name: 'redsec-slides', ver: '5.0.0-1', mb: 27, desc: 'Open Suite presentation app', app: 'presentation' },
  { name: 'redsec-code', ver: '4.95.0-1', mb: 55, desc: 'REDSEC code editor & online compiler', app: 'onecompiler' },
  { name: 'redsec-docs', ver: '6.0.0-1', mb: 6, desc: 'REDSEC document viewer (PDF & papers)', app: 'pdfviewer' },
  { name: 'redsec-videofetch', ver: '6.0.0-1', mb: 3, desc: 'media downloader for REDSEC Tube and other sites', app: 'youtube' },
  { name: 'redsec-mapsuite', ver: '6.0.0-1', mb: 14, desc: 'GLONASS map toolkit & offline tile packer', app: 'maps' },
  { name: 'redsec-casts', ver: '6.0.0-1', mb: 5, desc: 'REDSEC Casts podcast client', app: 'news' },
  { name: 'redsec-procmon', ver: '6.0.0-1', mb: 1, desc: 'interactive process & GPU monitor', app: 'gpu' },
  { name: 'velikan', ver: '6.0.0-1', mb: 4, desc: 'Velikan 6.0 anti-virus — real-time protection + spyware formula', app: 'shield' },
  { name: 'velikan-engine', ver: '6.0.0-1', mb: 12, desc: 'signature engine backend used by Velikan' },
  { name: 'redfetch', ver: '6.0.0-4', mb: 0, desc: 'Shows REDSEC system information with the Carbon Blue logo' },
  { name: 'redfetch-lite', ver: '6.0.0-1', mb: 1, desc: 'like redfetch, but much faster' },
  { name: 'redsec-mascot', ver: '6.0.0-8', mb: 0, desc: 'the REDSEC stingray mascot says whatever you type' },
  { name: 'redsec-slide', ver: '6.0.0-1', mb: 0, desc: 'corrects you if you type "sl" by mistake' },
  { name: 'redsec-rain', ver: '6.0.0-2', mb: 0, desc: 'blue code-rain screensaver for the terminal' },
  { name: 'redsec-vcs', ver: '6.0.0-0', mb: 9, desc: 'REDSEC distributed version control system' },
  { name: 'redsec-transfer', ver: '6.0.0-2', mb: 1, desc: 'command line data transfer tool for REDSEC URLs' },
  { name: 'redsec-get', ver: '6.0.0-1', mb: 1, desc: 'retrieves files from the web' },
  { name: 'redsec-script', ver: '3.11.0-1', mb: 13, desc: 'REDSEC Script — high-level object language (default runtime)' },
  { name: 'redsec-toolchain', ver: '6.0.0', mb: 1, desc: 'informational list of REDSEC build tools' },
  { name: 'redsec-cc', ver: '6.0.0-14', mb: 21, desc: 'REDSEC C compiler (rscc) with the proprietary optimizer' },
  { name: 'redsec-containers', ver: '6.0.0-1', mb: 70, desc: 'REDSEC container runtime (sealed images only)' },
  { name: 'redsec-serve', ver: '6.0.0-9', mb: 2, desc: 'small, powerful, scalable REDSEC web/proxy server' },
  { name: 'redsec-mux', ver: '6.0.0-3', mb: 1, desc: 'terminal multiplexer' },
  { name: 'redsec-edit', ver: '6.0.0-2', mb: 2, desc: 'REDSEC Edit — modal text editor for the terminal' },
  { name: 'redsec-note', ver: '6.0.0-1', mb: 1, desc: 'small, friendly text editor for quick notes' },
  { name: 'redsec-json', ver: '6.0.0-3', mb: 1, desc: 'lightweight and flexible command-line JSON processor' },
  { name: 'redsec-tree', ver: '6.0.0-1', mb: 0, desc: 'displays an indented directory tree, in color' },
  { name: 'redsec-archive', ver: '6.0.0-13', mb: 0, desc: 'Archiver for .rzp archives (REDSEC zip format)' },
  { name: 'redsec-encode', ver: '6.1.1-3', mb: 14, desc: 'Tools for transcoding, streaming and playing of multimedia files' },
  { name: 'redsec-share', ver: '6.0.0-2', mb: 1, desc: 'terminal multiplexer with instant REDSEC-to-REDSEC sharing' },
  { name: 'redsec-procmon-legacy', ver: '1.0-0', mb: 0, desc: '(placeholder) legacy procmon build' },
]

/* ---------------- PKG state (persisted in localStorage) ---------------- */

export interface PkgState {
  updatedAt: number
  installed: Record<string, string> // name → version
  history: { cmd: string; at: number }[]
  bloatSeeded?: boolean // one-time migration: stock bloatware merged into installed
}

/* Packages the stock REDSEC image ships with but a slim system doesn't need.
   "Remove bloatware" (Settings › System specs) and `pkg autoremove` clear them. */
export const BLOAT_PKGS: string[] = [
  'redsec-containers',
  'redsec-serve',
  'redsec-toolchain',
  'redsec-paintpro',
  'redsec-mapsuite',
  'redsec-casts',
  'redsec-share',
  'redsec-procmon-legacy',
]

/** bloat packages currently installed */
export function bloatInstalled(): string[] {
  const a = pkgLoad()
  return BLOAT_PKGS.filter((n) => a.installed[n])
}

/** MB that can be freed by removing installed bloat */
export function bloatMb(): number {
  return bloatInstalled().reduce((t, n) => t + (pkgFind(n)?.mb || 0), 0)
}

const PKG_KEY = K.pkg
/* one-time carry-over: the package database previously lived under a legacy
   slot name — existing installs keep their installed packages seamlessly */
const LEGACY_PKG_SLOT = 'redsec5.apt.v1'
/* pre-6.0 package names → proprietary REDSEC equivalents (same packages,
   rebuilt from REDSEC source and renamed for the proprietary catalogue) */
const LEGACY_PKG_MAP: Record<string, string> = {
  'docker-io': 'redsec-containers',
  nginx: 'redsec-serve',
  'build-essential': 'redsec-toolchain',
  krita: 'redsec-paintpro',
  josm: 'redsec-mapsuite',
  kasts: 'redsec-casts',
  tmate: 'redsec-share',
  'htop-legacy': 'redsec-procmon-legacy',
  firefox: 'redsec-aurora',
  'firefox-esr': 'redsec-aurora',
  chromium: 'redsec-webkit',
  gimp: 'redsec-pixelstudio',
  vlc: 'redsec-cone',
  clamav: 'velikan-engine',
  neofetch: 'redfetch',
  fastfetch: 'redfetch-lite',
  cowsay: 'redsec-mascot',
  sl: 'redsec-slide',
  cmatrix: 'redsec-rain',
  git: 'redsec-vcs',
  curl: 'redsec-transfer',
  wget: 'redsec-get',
  python3: 'redsec-script',
  gcc: 'redsec-cc',
  'docker-ce': 'redsec-containers',
}

export function pkgLoad(): PkgState {
  try {
    let raw = localStorage.getItem(PKG_KEY)
    if (!raw) {
      const legacy = localStorage.getItem(LEGACY_PKG_SLOT)
      if (legacy) {
        localStorage.setItem(PKG_KEY, legacy)
        localStorage.removeItem(LEGACY_PKG_SLOT)
        raw = legacy
      }
    }
    if (raw) {
      const s = JSON.parse(raw) as PkgState
      if (s && typeof s === 'object' && s.installed) {
        /* one-time migration: rename pre-6.0 package names to their proprietary
           REDSEC equivalents, then drop anything still outside the catalogue */
        let migrated = false
        for (const n of Object.keys(s.installed)) {
          const next = LEGACY_PKG_MAP[n]
          if (next && !s.installed[next]) {
            s.installed[next] = s.installed[n]
          }
          if (LEGACY_PKG_MAP[n] || !RPKGS.some((p) => p.name === n)) {
            delete s.installed[n]
            migrated = true
          }
        }
        if (migrated) s.history.unshift({ cmd: 'pkg migrate --proprietary', at: Date.now() })
        /* one-time: the stock image ships a few bloat packages — merge them in once */
        if (!s.bloatSeeded) {
          BLOAT_PKGS.forEach((n) => {
            if (!s.installed[n]) s.installed[n] = pkgFind(n)?.ver || '1.0'
          })
          s.bloatSeeded = true
          pkgSave(s)
        }
        return s
      }
    }
  } catch {}
  const fresh: PkgState = { updatedAt: 0, installed: {}, history: [], bloatSeeded: true }
  BLOAT_PKGS.forEach((n) => {
    fresh.installed[n] = pkgFind(n)?.ver || '1.0'
  })
  return fresh
}

export function pkgSave(st: PkgState): void {
  try {
    localStorage.setItem(PKG_KEY, JSON.stringify(st))
  } catch {}
}

export function pkgFind(name: string): Pkg | undefined {
  const n = name.toLowerCase().trim()
  return RPKGS.find((p) => p.name === n)
}

export function pkgSearch(q: string): Pkg[] {
  const s = q.toLowerCase().trim()
  if (!s) return []
  return RPKGS.filter((p) => p.name.includes(s) || p.desc.toLowerCase().includes(s))
}

export function pkgCount(): number {
  return PKG_BASE + Object.keys(pkgLoad().installed).length
}

/* ---------------- REDSEC native kernel art (redfetch) ---------------- */

export const SWIRL_ART = [
  '        bbbbbbbbbbbbbbb        ',
  '     bbbbbbbbbbbbbbbbbbbbbb    ',
  '   bbbb   R E D S E C   bbbb  ',
  '  bbb    NATIVE  7.0     bbb  ',
  '  bb   BlackSea-N1       bb  ',
  ' bbb    microkernel 7.0    bbb ',
  ' bbb  (##)──►msg──►(##)   bbb ',
  '  bb    ◉ neural core ◉   bb  ',
  '  bbb      ▲     ▲       bbb  ',
  '   bbbb  shield │ pkg    bbbb ',
  '     bbbbbbb │ bbbbbbbbbbb     ',
  '         REDSEC v6.0          ',
  '    blueStringRay · insider   ',
  '     100% proprietary source  ',
]

/* small inline REDSEC badge accent for UI (Settings → About etc.) — Carbon Blue in 6.0 */
export const REDSEC_BLUE = '#0369a1'
/* server-deploy probe — Auto-Deploy verification */
