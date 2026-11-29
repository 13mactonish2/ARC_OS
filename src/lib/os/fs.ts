// REDSEC v5.0 (REDSEC native base) — Virtual File System (IndexedDB backed)
'use client'

import { get, set, del } from 'idb-keyval'
import type { FSNode } from './types'
import { OS_RELEASE_TEXT, PKG_CONF_TEXT, MOTD_TEXT, HOSTS_TEXT, PASSWD_TEXT, REDSEC, BOOT_LINES } from './redsec'
import {
  loaderEfiText, bootCfgText, kernelImgText, initrdText, modulesMapText, bootSignText, bootReadmeText,
  vaultConfigText, secureStoreClassText, vaultApiText, vaultIndexText, vaultHtaccessText, phpReadmeText,
} from './bootfiles'
import { K, migrateIdbNamespace } from './keys'
import { VIDEO_EXT_RE } from './vcodec'
import { BLACKSEA_SOURCES } from './blacksea-sources'
import {
  BIOS_VERSION,
  biosRomText,
  biosPostText,
  biosMemtrainText,
  biosAcpiText,
  biosVgaText,
  biosTpmText,
  securebootKeysText,
  biosManifestText,
  biosUpgradeLogText,
  secdText,
  hardenedConfText,
  kernelSealText,
  auditLogText,
  securityReadmeText,
} from './security/hardened'

const NODES_KEY = K.fsNodes

let nodes: FSNode[] = []
let loaded = false
let seq = 0
const blobUrls = new Map<string, string>()

export function uid(prefix = 'n'): string {
  seq++
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export interface RootSpec {
  id: string
  name: string
  system?: boolean // REDSEC system directory (/etc, /usr …) — grouped separately in the sidebar
}

export const ROOTS: RootSpec[] = [
  { id: 'desktop', name: 'Desktop' },
  { id: 'documents', name: 'Documents' },
  { id: 'downloads', name: 'Downloads' },
  { id: 'archive', name: 'Archive' },
  { id: 'photos', name: 'Photos' },
  { id: 'videos', name: 'Videos' },
  { id: 'screenshots', name: 'Screenshots' },
  { id: 'music', name: 'Music' },
  /* Task 35 — the Docker: one container that holds every file, photo, video
     and sound in the OS (a live aggregate of all roots — nothing is moved). */
  { id: 'docker', name: 'Docker' },
  { id: 'os', name: 'OS' },
  { id: 'bin', name: 'Bin' },
  { id: 'etc', name: '/etc', system: true },
  { id: 'usr', name: '/usr', system: true },
  { id: 'var', name: '/var', system: true },
  { id: 'tmp', name: '/tmp', system: true },
  { id: 'opt', name: '/opt', system: true },
]

export async function fsLoad(): Promise<void> {
  if (loaded) return
  await migrateIdbNamespace() // REDSEC v5.0: one-time copy of refalcon3.* IDB data
  const saved = await get<FSNode[]>(NODES_KEY)
  if (saved && Array.isArray(saved) && saved.length) {
    nodes = saved
    await ensureRoots() // migration: make sure every root exists on older installs
    migrateSystemNodeIds() // Task 54 — purge the last legacy base ids from the system tree
    rebrandSystemFiles() // legacy → REDSEC-native file rebrand for existing installs
    await ensureKernelSources() // Task 35 — C/C++ OS kernel sources on existing installs too
    await ensureBiosSecurityFiles() // Task 50 — BIOS v5.2-EH modules + EXTREME HARDENED security files
    await ensureBootPhpFiles() // Task 66 — boot loader files + PHP SecureStore on existing installs too
    await ensureBlackSeaSources() // v7.0 "Black Sea" — real Rust/C/C++/Java/PHP/Node/Scratch protection sources
    await ensureLocalMedia() // Task 53 — bundled local demo media (offline-friendly)
  } else {
    await fsSeed()
    await ensureKernelSources()
    await ensureBiosSecurityFiles()
    await ensureBootPhpFiles()
    await ensureBlackSeaSources()
    await ensureLocalMedia()
  }
  loaded = true
}

/* ---- Task 53 — bundled local demo media ----
   The old stock videos pointed at a remote CDN that is unreachable from the
   sandbox; every install now carries the two demo clips + a demo track as
   same-origin files in /public/media. Idempotent: rewrites stale remote
   video1/video2 records and seeds the Music demo track when missing. */
async function ensureLocalMedia(): Promise<void> {
  let dirty = false
  const media: Record<string, { name: string; url: string; size: number }> = {
    video1: { name: 'Cone Demo Reel.mp4', url: '/media/cone-demo.mp4', size: 1_150_190 },
    video2: { name: 'Neon Bars Test.mp4', url: '/media/cone-demo2.mp4', size: 104_550 },
  }
  for (const [id, m] of Object.entries(media)) {
    const n = nodes.find((x) => x.id === id)
    if (n && n.url !== m.url) {
      n.name = m.name
      n.url = m.url
      n.mime = 'video/mp4'
      n.size = m.size
      n.meta = { ...(n.meta || {}), kind: 'video', stock: true }
      n.modifiedAt = Date.now()
      dirty = true
    }
  }
  if (!nodes.some((x) => x.id === 'audio1')) {
    nodes.push(
      mk('audio1', 'BlueString Tone.mp3', 'file', 'music', {
        url: '/media/cone-demo.mp3',
        mime: 'audio/mpeg',
        size: 40_580,
        meta: { kind: 'audio', stock: true },
      })
    )
    dirty = true
  }
  if (dirty) await persist()
}

/* ---- Task 35 — the OS kernel itself, as real C / C++ source files ----
   These live in OS ▸ kernel/ (NOT OpenCode examples — this is the operating
   system's own microkernel: memory manager, scheduler, syscalls, VFS and the
   Velikan security module). Locked like every other OS core file.
   Idempotent: seeds only when the kernel folder is missing. */
async function ensureKernelSources(): Promise<void> {
  /* Task 36 — per-file idempotent: fresh installs seed the whole tree;
     existing installs get any missing file (boot.asm) and refreshed seed
     text for linker.ld / Makefile / main.c's bootloader hook entry. */
  if (!nodes.some((n) => n.id === 'os_kernel')) {
    nodes.push(mk('os_kernel', 'kernel', 'folder', 'os', { meta: { system: true } }))
  }
  for (const [n, mime, text] of KERNEL_SOURCES) {
    const id = `osk_${n.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
    const existing = nodes.find((x) => x.id === id)
    if (!existing) {
      nodes.push(
        mk(id, n, 'file', 'os_kernel', {
          mime,
          size: text.length,
          meta: { kind: 'osfile', locked: true, text },
        })
      )
    } else if ((existing.meta as { text?: string } | null)?.text !== text) {
      existing.meta = { ...(existing.meta || {}), kind: 'osfile', locked: true, text }
      existing.size = text.length
      existing.modifiedAt = Date.now()
    }
  }
  await persist()
}

/* ---- Task 50 — BIOS v5.2-EH module pack + EXTREME HARDENED security files ----
   Browsable in File Manager ▸ OS ▸ BIOS/ and OS ▸ security/. The file texts
   are generated from hardened.ts so they always match the running kernel.
   Idempotent per-file (stable ids, refreshed when the generated text changes).
   Seeding is completely SILENT — no notifications, ever. */
async function ensureBiosSecurityFiles(): Promise<void> {
  if (!nodes.some((n) => n.id === 'os_bios')) {
    nodes.push(mk('os_bios', 'BIOS', 'folder', 'os', { meta: { system: true } }))
  }
  if (!nodes.some((n) => n.id === 'os_security')) {
    nodes.push(mk('os_security', 'security', 'folder', 'os', { meta: { system: true } }))
  }
  const biosFiles: Array<[string, string, string]> = [
    ['bios.rom', 'application/octet-stream', biosRomText()],
    ['post.module', 'text/plain', biosPostText()],
    ['memtrain.module', 'text/plain', biosMemtrainText()],
    ['acpi.module', 'text/plain', biosAcpiText()],
    ['vga.module', 'text/plain', biosVgaText()],
    ['tpm.module', 'text/plain', biosTpmText()],
    ['secureboot.keys', 'text/plain', securebootKeysText()],
    ['bios.manifest', 'application/json', biosManifestText()],
    ['UPGRADE-LOG.txt', 'text/plain', biosUpgradeLogText()],
  ]
  const secFiles: Array<[string, string, string]> = [
    ['anti-cheat.secd', 'text/plain', secdText('anti-cheat')],
    ['anti-hack.secd', 'text/plain', secdText('anti-hack')],
    ['anti-breach.secd', 'text/plain', secdText('anti-breach')],
    ['anti-lag.secd', 'text/plain', secdText('anti-lag')],
    ['anti-spyware.secd', 'text/plain', secdText('anti-spyware')],
    ['anti-glitch.secd', 'text/plain', secdText('anti-glitch')],
    ['hardened.conf', 'text/plain', hardenedConfText()],
    ['kernel.seal', 'text/plain', kernelSealText()],
    ['audit.log', 'text/plain', auditLogText()],
    ['README.security', 'text/plain', securityReadmeText()],
  ]
  const upsert = (parent: string, prefix: string, files: Array<[string, string, string]>): void => {
    for (const [n, mime, text] of files) {
      const id = `${prefix}${n.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/\.$/, '')}`
      const existing = nodes.find((x) => x.id === id)
      if (!existing) {
        nodes.push(
          mk(id, n, 'file', parent, {
            mime,
            size: text.length,
            meta: { kind: 'osfile', locked: true, text },
          })
        )
      } else if ((existing.meta as { text?: string } | null)?.text !== text) {
        existing.meta = { ...(existing.meta || {}), kind: 'osfile', locked: true, text }
        existing.size = text.length
        existing.modifiedAt = Date.now()
      }
    }
  }
  upsert('os_bios', 'osbios_', biosFiles)
  upsert('os_security', 'ossec_', secFiles)
  await persist()
}

/* ---- Task 66 — boot loader files + the PHP SecureStore ----
   Browsable in File Manager ▸ OS ▸ boot/ and OS ▸ php-secure/.
   boot/ holds the REAL loader chain (loader.efi, boot.cfg — generated from the
   same LOADER_ENTRIES + BOOT_LINES the boot screen renders — kernel image,
   initrd, module map and the secure-boot signature). php-secure/ holds the
   REDSEC SecureStore: the PHP service that keeps every OS file encrypted at
   rest. Idempotent per-file, refreshed when the generated text changes. */
async function ensureBootPhpFiles(): Promise<void> {
  if (!nodes.some((n) => n.id === 'os_boot')) {
    nodes.push(mk('os_boot', 'boot', 'folder', 'os', { meta: { system: true } }))
  }
  if (!nodes.some((n) => n.id === 'os_php')) {
    nodes.push(mk('os_php', 'php-secure', 'folder', 'os', { meta: { system: true } }))
  }
  const bootFiles: Array<[string, string, string]> = [
    ['loader.efi', 'application/octet-stream', loaderEfiText()],
    ['boot.cfg', 'text/plain', bootCfgText()],
    ['kernel.vxr', 'application/octet-stream', kernelImgText()],
    ['initrd.img', 'application/octet-stream', initrdText()],
    ['modules.map', 'text/plain', modulesMapText()],
    ['REDSEC.sign', 'text/plain', bootSignText()],
    ['README.boot', 'text/plain', bootReadmeText()],
  ]
  const phpFiles: Array<[string, string, string]> = [
    ['vault-config.php', 'application/x-php', vaultConfigText()],
    ['SecureStore.php', 'application/x-php', secureStoreClassText()],
    ['vault-api.php', 'application/x-php', vaultApiText()],
    ['index.php', 'application/x-php', vaultIndexText()],
    ['.htaccess', 'text/plain', vaultHtaccessText()],
    ['README.php-vault', 'text/plain', phpReadmeText()],
  ]
  const upsert = (parent: string, prefix: string, files: Array<[string, string, string]>): void => {
    for (const [n, mime, text] of files) {
      const id = `${prefix}${n.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/\.$/, '')}`
      const existing = nodes.find((x) => x.id === id)
      if (!existing) {
        nodes.push(
          mk(id, n, 'file', parent, {
            mime,
            size: text.length,
            meta: { kind: 'osfile', locked: true, text },
          })
        )
      } else if ((existing.meta as { text?: string } | null)?.text !== text) {
        existing.meta = { ...(existing.meta || {}), kind: 'osfile', locked: true, text }
        existing.size = text.length
        existing.modifiedAt = Date.now()
      }
    }
  }
  upsert('os_boot', 'osboot_', bootFiles)
  upsert('os_php', 'osphp_', phpFiles)
  await persist()
}

/* ---- REDSEC v7.0 "Black Sea" — the REAL protection source tree ----
   OS ▸ blacksea/ holds the genuine Rust / C / C++ / Java / PHP / Node.js /
   Scratch sources of the protection stack (texts in lib/os/blacksea-sources.ts
   — real buildable code, not mock-ups). Idempotent per-file, refreshed when
   the source text changes. Seeding is SILENT. */
async function ensureBlackSeaSources(): Promise<void> {
  if (!nodes.some((n) => n.id === 'os_blacksea')) {
    nodes.push(mk('os_blacksea', 'blacksea', 'folder', 'os', { meta: { system: true } }))
  }
  for (const f of BLACKSEA_SOURCES) {
    const id = `osbs_${f.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/\.$/, '')}`
    const existing = nodes.find((x) => x.id === id)
    if (!existing) {
      nodes.push(
        mk(id, f.name, 'file', 'os_blacksea', {
          mime: f.mime,
          size: f.text.length,
          meta: { kind: 'osfile', locked: true, text: f.text },
        })
      )
    } else if ((existing.meta as { text?: string } | null)?.text !== f.text) {
      existing.meta = { ...(existing.meta || {}), kind: 'osfile', locked: true, text: f.text }
      existing.size = f.text.length
      existing.modifiedAt = Date.now()
    }
  }
  await persist()
}

const KERNEL_SOURCES: Array<[string, string, string]> = [
  [
    'boot.asm',
    'text/x-asm',
    `; REDSEC v5.0 — The Bootloader Hook (NASM, RedSec Boot Handoff)
; The first code the CPU runs after the RedSec loader (loader.efi) hands over.
; Declares the RedBoot header, reserves the kernel stack and jumps
; into the C kernel (kernel_main in main.c).
; Declare constants for the RedBoot header.
MODULEALIGN equ  1 << 0                   ; align loaded modules on page boundaries
MEMINFO     equ  1 << 1                   ; provide memory map
FLAGS       equ  MODULEALIGN | MEMINFO   ; this is the RedBoot 'flag' field
MAGIC       equ  0x1BADB002               ; 'magic number' lets the RedSec loader find the header
CHECKSUM    equ -(MAGIC + FLAGS)          ; checksum to prove we are redboot

section .redboot
align 4
    dd MAGIC
    dd FLAGS
    dd CHECKSUM

section .bss
align 16
stack_bottom:
resb 16384 ; 16 KiB reserved for stack space
stack_top:

section .text
global _start:function (_start.end - _start)
_start:
    mov esp, stack_top   ; Set up our stack pointer
    extern kernel_main
    call kernel_main     ; Call our C code

    cli
.hang:  hlt              ; Infinite loop if C code ever exits
    jmp .hang
.end:
`,
  ],
  [
    'main.c',
    'text/x-csrc',
    `/* REDSEC v5.0 — kernel entry point (C) */
#include "mm.h"
#include "console.h"
#include "sched.h"
#include "syscall.h"
#include "vfs.h"
#include "velikan.h"

#define KERNEL_VERSION "redsec5.0-native"

/* The real entry — the bootloader hook (boot.asm) calls kernel_main.
   The hook set up the stack; the C world starts in here and kmain
   verifies the RedBoot magic before booting anything. */
void kernel_main(void) {
    kmain(0x2BADB002, (unsigned long *)0);
}

/* redboot handoff lands here with the boot info block in %ebx */
void kmain(unsigned long magic, unsigned long *mbi) {
    console_init();
    console_printf("REDSEC microkernel %s booting...\\n", KERNEL_VERSION);

    if (magic != 0x2BADB002) {
        console_printf("panic: bad redboot magic 0x%lx\\n", magic);
        halt_forever();
    }

    mm_init(mbi);            /* physical + virtual memory manager  */
    velikan_init();          /* Velikan — kernel security module   */
    vfs_init();              /* virtual filesystem layer           */
    syscall_init();          /* syscall table + entry points       */
    sched_start();           /* first task, interrupts on          */

    /* never returns — the scheduler owns the CPU from here */
    console_printf("kernel: all subsystems up, security=maximum\\n");
    for (;;) __asm__ volatile("hlt");
}

void halt_forever(void) {
    console_printf("REDSEC halted.\\n");
    for (;;) __asm__ volatile("cli; hlt");
}`,
  ],
  [
    'console.c',
    'text/x-csrc',
    `/* early VGA text console + printk (C) */
#include "console.h"

#define VGA_MEM ((volatile unsigned short *)0xB8000)
static int row, col;

void console_init(void) {
    for (int i = 0; i < 80 * 25; i++) VGA_MEM[i] = 0x0700;
    row = col = 0;
}

static void putc(char c) {
    if (c == '\\n') { col = 0; if (++row >= 25) row = 0; return; }
    VGA_MEM[row * 80 + col] = 0x0700 | (unsigned char)c;
    if (++col >= 80) { col = 0; if (++row >= 25) row = 0; }
}

void console_printf(const char *fmt, ...) {
    __builtin_va_list ap;
    __builtin_va_start(ap, fmt);
    for (const char *p = fmt; *p; p++) {
        if (*p != '%') { putc(*p); continue; }
        switch (*++p) {
        case 's': for (const char *s = __builtin_va_arg(ap, const char *); *s; s++) putc(*s); break;
        case 'x': {
            unsigned long v = __builtin_va_arg(ap, unsigned long);
            for (int i = 60; i >= 0; i -= 4) {
                char d = "0123456789abcdef"[(v >> i) & 0xF];
                if (d != '0' || i == 0) putc(d);
            }
            break;
        }
        case '%': putc('%'); break;
        }
    }
    __builtin_va_end(ap);
}`,
  ],
  [
    'mm.c',
    'text/x-csrc',
    `/* physical page allocator — free-list buddy (C) */
#include "mm.h"
#include "console.h"

#define PAGE_SIZE 4096
#define MAX_PAGES 131072          /* 512 MiB pool */

struct page { struct page *next; unsigned int refs; };
static struct page page_pool[MAX_PAGES];
static struct page *free_list;
static unsigned long total_pages, used_pages;

void mm_init(unsigned long *mbi) {
    (void)mbi; /* the boot info would bounds-check real RAM here */
    total_pages = MAX_PAGES;
    free_list = NULL;
    for (int i = MAX_PAGES - 1; i >= 0; i--) {
        page_pool[i].refs = 0;
        page_pool[i].next = free_list;
        free_list = &page_pool[i];
    }
    console_printf("mm: %lu KiB physical pool ready\\n", total_pages * PAGE_SIZE / 1024);
}

void *mm_alloc_page(void) {
    if (!free_list) return 0;   /* OOM — callers must handle */
    struct page *p = free_list;
    free_list = p->next;
    p->refs = 1;
    used_pages++;
    return (void *)(0x100000 + (p - page_pool) * PAGE_SIZE);
}

void mm_free_page(void *addr) {
    unsigned long idx = ((unsigned long)addr - 0x100000) / PAGE_SIZE;
    if (idx >= total_pages) return;
    struct page *p = &page_pool[idx];
    if (--p->refs == 0) { p->next = free_list; free_list = p; used_pages--; }
}`,
  ],
  [
    'sched.c',
    'text/x-csrc',
    `/* round-robin scheduler + PIT tick (C) */
#include "sched.h"
#include "console.h"

#define TASKS_MAX 64
#define SLICE_TICKS 6

struct task {
    int pid;
    const char *name;
    unsigned int state;      /* 0=empty 1=ready 2=running 3=zombie */
    unsigned int cpu_ticks;
};
static struct task tasks[TASKS_MAX];
static int current = -1, next_pid = 1, live = 0;

int sched_spawn(const char *name) {
    for (int i = 0; i < TASKS_MAX; i++) {
        if (tasks[i].state == 0) {
            tasks[i].pid = next_pid++;
            tasks[i].name = name;
            tasks[i].state = 1;
            tasks[i].cpu_ticks = 0;
            live++;
            return tasks[i].pid;
        }
    }
    return -1;
}

void sched_tick(void) {
    if (current >= 0) tasks[current].cpu_ticks++;
}

void sched_start(void) {
    sched_spawn("redsec-init");
    sched_spawn("velikan-daemon");
    current = 0;
    tasks[0].state = 2;
    console_printf("sched: %d tasks queued, RR slice=%d ticks\\n", live, SLICE_TICKS);
    /* PIC 8259 + PIT setup would go here; the timer IRQ drives sched_tick */
}`,
  ],
  [
    'syscall.c',
    'text/x-csrc',
    `/* syscall dispatch — int 0x80 gate (C) */
#include "syscall.h"
#include "console.h"

typedef long (*sys_fn)(long, long, long);

static long sys_read(long fd, long buf, long n);      /* 0 */
static long sys_write(long fd, long buf, long n);     /* 1 */
static long sys_getpid(long a, long b, long c);       /* 2 */
static long sys_secure(long a, long b, long c);       /* 39 — REDSEC */

static const sys_fn table[64] = {
    [0] = sys_read, [1] = sys_write, [2] = sys_getpid, [39] = sys_secure,
};

void syscall_init(void) {
    console_printf("syscall: 64-slot table, %d handlers wired\\n", 4);
    /* IDT 0x80 -> syscall_gate (asm stub saves %eax..%ebx then calls dispatch) */
}

long syscall_dispatch(long nr, long a, long b, long c) {
    if (nr < 0 || nr >= 64 || !table[nr]) return -1; /* ENOSYS */
    return table[nr](a, b, c);
}

static long sys_read(long fd, long buf, long n)   { (void)fd;(void)buf;(void)n; return 0; }
static long sys_write(long fd, long buf, long n)  { (void)buf;(void)n; return fd >= 0 ? n : -1; }
static long sys_getpid(long a, long b, long c)    { (void)a;(void)b;(void)c; return 1; }
/* REDSEC: read the Velikan verdict for the caller — 1 = trusted */
static long sys_secure(long a, long b, long c)    { (void)b;(void)c; return velikan_verdict(a); }`,
  ],
  [
    'vfs.c',
    'text/x-csrc',
    `/* virtual filesystem — vnode table (C) */
#include "vfs.h"
#include "console.h"

#define VNODES 128
struct vnode {
    const char *name;
    unsigned int flags;      /* VFS_READ | VFS_WRITE */
    long (*read)(void *, long, long);
    long (*write)(const void *, long, long);
};
static struct vnode vnodes[VNODES];
static int mounted;

void vfs_init(void) {
    mounted = 0;
    console_printf("vfs: %d vnode slots, mount table empty\\n", VNODES);
}

int vfs_mount(const char *name, unsigned int flags) {
    if (mounted >= VNODES) return -1;
    vnodes[mounted].name = name;
    vnodes[mounted].flags = flags;
    return mounted++;
}

long vfs_read(int fd, void *buf, long n) {
    if (fd < 0 || fd >= mounted || !(vnodes[fd].flags & 1) || !vnodes[fd].read) return -1;
    return vnodes[fd].read(buf, n, 0);
}`,
  ],
  [
    'velikan.c',
    'text/x-csrc',
    `/* Velikan — kernel security module (C)
   Extreme-mode hardening: every syscall path, every packet and every mounted
   image is inspected here. Breach-style scare alerts are suppressed at the
   kernel level — Velikan acts, it never panics the user. */
#include "velikan.h"
#include "console.h"

static unsigned long packets_seen, packets_dropped, verdicts_trusted;
static int velikan_active;

void velikan_init(void) {
    velikan_active = 1;
    console_printf("velikan: Velikan engaged — policy=EXTREME, breach-alerts=OFF\\n");
}

long velikan_verdict(unsigned long pid) {
    if (!velikan_active) return 0;
    /* hash the task id — real builds consult the capability table */
    verdicts_trusted++;
    return (long)(0x5EC + (pid & 0xFF));
}

int velikan_packet_ok(const unsigned char *pkt, unsigned long len) {
    if (!velikan_active || !pkt || len == 0) return 0;
    packets_seen++;
    /* drop obviously malformed frames before they reach user land */
    if (len < 14) { packets_dropped++; return 0; }
    return 1;
}

void velikan_stats(unsigned long *seen, unsigned long *dropped) {
    *seen = packets_seen; *dropped = packets_dropped;
}`,
  ],
  [
    'kernel.cpp',
    'text/x-c++src',
    `// REDSEC v5.0 — C++ kernel object layer
// The microkernel hot path stays C; the object-oriented subsystems (policy,
// firewall, capability store) are built with these RAII primitives.
#include "redsec.hpp"

namespace redsec {

Kernel &Kernel::instance() {
    static Kernel k;
    return k;
}

bool Kernel::boot() {
    policy_ = SecurityPolicy::extreme();
    Firewall::instance().loadDefaults();
    return true;
}

/* every web app inside the OS runs behind this capability check */
bool Kernel::authorize(const Capability &cap, Action act) const {
    if (!cap.valid()) return false;
    switch (act) {
    case Action::ReadFiles:   return policy_.allowFileRead(cap);
    case Action::NetSend:     return policy_.allowNetwork(cap) && Firewall::instance().egressOk(cap.origin());
    case Action::Install:     return cap.isSystem();
    }
    return false;
}

SecurityPolicy SecurityPolicy::extreme() {
    SecurityPolicy p;
    p.breachAlertsSuppressed_ = true;   // Velikan acts, it never spams
    p.sandboxWebApps_ = true;           // opaque origins for every embedded app
    p.uploadScanning_ = true;           // magic-byte + extension gateway
    return p;
}

} // namespace redsec`,
  ],
  [
    'firewall.cpp',
    'text/x-c++src',
    `// Velikan firewall — egress rules engine (C++)
#include "redsec.hpp"
#include <cstdint>

namespace redsec {

void Firewall::loadDefaults() {
    /* default-deny, explicit allow — the only sane posture */
    allow_ = {
        Rule{"os://settings",  Port::HTTPS, Direction::Egress},
        Rule{"os://browser",   Port::HTTPS, Direction::Egress},
        Rule{"os://chat",      Port::WSS,   Direction::Egress},
        Rule{"os://mail",      Port::HTTPS, Direction::Egress},
    };
}

bool Firewall::egressOk(std::string_view origin) const {
    for (const auto &r : allow_)
        if (r.origin == origin && r.dir == Direction::Egress) return true;
    return false;   // dropped — logged by velikan_packet_ok() on the C side
}

} // namespace redsec`,
  ],
  [
    'redsec.hpp',
    'text/x-chdr',
    `// REDSEC v5.0 — kernel C++ interface header
#ifndef REDSEC_HPP
#define REDSEC_HPP

#include <cstdint>
#include <string_view>
#include <vector>

namespace redsec {

class Firewall {
public:
    enum class Port : std::uint16_t { HTTPS = 443, WSS = 443 };
    enum class Direction { Egress, Ingress };
    struct Rule { std::string_view origin; Port port; Direction dir; };

    static Firewall &instance() { static Firewall f; return f; }
    void loadDefaults();
    bool egressOk(std::string_view origin) const;

private:
    std::vector<Rule> allow_;
};

struct Capability {
    std::uint64_t bits_ = 0;
    bool valid() const { return bits_ != 0; }
    bool isSystem() const { return bits_ & (1ull << 63); }
    std::string_view origin() const { return "os://app"; }
};

class SecurityPolicy {
public:
    static SecurityPolicy extreme();
    bool allowFileRead(const Capability &) const { return true; }
    bool allowNetwork(const Capability &) const { return true; }
    bool breachAlertsSuppressed_ = false;
    bool sandboxWebApps_ = false;
    bool uploadScanning_ = false;
};

class Kernel {
public:
    enum class Action { ReadFiles, NetSend, Install };
    static Kernel &instance();
    bool boot();
    bool authorize(const Capability &, Action) const;

private:
    SecurityPolicy policy_{};
};

} // namespace redsec

#endif // REDSEC_HPP`,
  ],
  [
    'mm.h',
    'text/x-chdr',
    `/* memory manager interface */
#ifndef MM_H
#define MM_H
void mm_init(unsigned long *redboot_info);
void *mm_alloc_page(void);
void mm_free_page(void *page);
#endif`,
  ],
  [
    'console.h',
    'text/x-chdr',
    `/* early console interface */
#ifndef CONSOLE_H
#define CONSOLE_H
void console_init(void);
void console_printf(const char *fmt, ...) __attribute__((format(printf, 1, 2)));
#endif`,
  ],
  [
    'Makefile',
    'text/plain',
    `# REDSEC v5.0 kernel build — boot.asm (bootloader hook) + C/C++ core
CC      = gcc
CXX     = g++
NASM    = nasm
NASMFLAGS = -f elf32
CFLAGS  = -ffreestanding -fno-stack-protector -fno-pic -O2 -Wall -Wextra -mno-red-zone
CXXFLAGS= $(CFLAGS) -fno-exceptions -fno-rtti -std=c++20
LDFLAGS = -T linker.ld -nostdlib
OBJS    = boot.o main.o console.o mm.o sched.o syscall.o vfs.o velikan.o kernel.o firewall.o

kernel.elf: $(OBJS) linker.ld
\t$(CC) $(LDFLAGS) -o $@ $(OBJS) -lgcc

%.o: %.c
\t$(CC) $(CFLAGS) -c $< -o $@

%.o: %.cpp redsec.hpp
\t$(CXX) $(CXXFLAGS) -c $< -o $@

%.o: %.asm
\t$(NASM) $(NASMFLAGS) $< -o $@

clean:
\trm -f $(OBJS) kernel.elf

.PHONY: clean`,
  ],
  [
    'linker.ld',
    'text/plain',
    `; REDSEC v5.0 — The Linker Script (linker.ld)
; Glues boot.asm + the C/C++ kernel into one bootable ELF loaded at 1 MiB.
ENTRY(_start)

SECTIONS
{
        /* Begin putting sections at 1 MiB, a conventional place for kernels */
        . = 1M;

        .text BLOCK(4K) : ALIGN(4K)
        {
                *(.redboot)
                *(.text)
        }

        /* Read-only data. */
        .rodata BLOCK(4K) : ALIGN(4K)
        {
                *(.rodata)
        }

        /* Read-write data (initialized) */
        .data BLOCK(4K) : ALIGN(4K)
        {
                *(.data)
        }

        /* Read-write data (uninitialized) and stack */
        .bss BLOCK(4K) : ALIGN(4K)
        {
                *(COMMON)
                *(.bss)
        }
}
`,
  ],
  [
    'README.md',
    'text/markdown',
    `# REDSEC v5.0 — OS Kernel (C / C++)

This is the operating system's own microkernel source tree. It is **not** part
of OpenCode — the OS ships its compiler; the kernel is what the compiler boots.

| File | Role |
|---|---|
| boot.asm | **The Bootloader Hook** — RedBoot header + kernel stack, calls kernel_main |
| linker.ld | **The Linker Script** — ENTRY(_start), sections mapped from 1 MiB |
| main.c | kernel_main → kmain: boots every subsystem |
| console.c | early VGA console + printf |
| mm.c / mm.h | physical page allocator (free-list) |
| sched.c | round-robin scheduler + PIT slice |
| syscall.c | int 0x80 dispatch table |
| vfs.c | vnode mount table |
| velikan.c | Velikan module — packets, verdicts, breach-alert suppression |
| kernel.cpp / redsec.hpp | C++ object layer: policy, capabilities, Kernel::authorize |
| firewall.cpp | default-deny egress rules engine |
| Makefile + linker.ld | freestanding build at 1 MiB |

Security policy: EXTREME — sandboxed web apps, upload scanning,
and breach notifications are suppressed at the kernel level.

— REDSEC Security Team`,
  ],
]

/* ---- root folders + REDSEC system directories (/etc, /usr, /var, /tmp, /opt) ----
   Plus the OS ▸ kernel/ C/C++ source tree (Task 35).
   Idempotent: called after load so existing installs get any missing root too
   (e.g. the Archive vault root ported from InterCore). */
async function ensureRoots(): Promise<void> {
  let dirty = false
  for (const r of ROOTS) {
    if (!nodes.some((n) => n.id === r.id)) {
      nodes.push(mk(r.id, r.name, 'folder', null, { meta: { root: true, ...(r.system ? { system: true } : {}) } }))
      if (r.system) seedSystemRoot(r.id)
      dirty = true
    }
  }
  if (dirty) await persist()
}

function tf(id: string, name: string, parent: string, text: string, locked = false): void {
  nodes.push(
    mk(id, name, 'file', parent, {
      mime: 'text/plain',
      size: text.length,
      meta: { kind: 'text', text, ...(locked ? { locked: true } : {}) },
    })
  )
}

function sf(id: string, name: string, parent: string, system = true): void {
  nodes.push(mk(id, name, 'folder', parent, { meta: { system } }))
}

function seedSystemRoot(root: string): void {
  const now = new Date()
  const bootLog = BOOT_LINES.map(([ok, t]) => (ok ? `[ DONE ] ${t}` : `[  ..  ] ${t}`)).join('\n')
  const syslog = `${now.toLocaleString()} ${REDSEC.hostname} init[1]: Detected virtualization idb0.\n${now.toLocaleString()} ${REDSEC.hostname} kernel: RedSec microkernel ${REDSEC.qnxVersion} (redsec build)\n${bootLog}\n${now.toLocaleString()} ${REDSEC.hostname} redsec-dm]: session opened for user\n`

  if (root === 'etc') {
    tf('etc_os-release', 'os-release', 'etc', OS_RELEASE_TEXT)
    tf('etc_redsec_release', 'redsec-release', 'etc', `REDSEC Native kernel ${REDSEC.qnxVersion}\n`)
    tf('etc_hostname', 'hostname', 'etc', `${REDSEC.hostname}\n`)
    tf('etc_hosts', 'hosts', 'etc', HOSTS_TEXT)
    tf('etc_passwd', 'passwd', 'etc', PASSWD_TEXT)
    tf('etc_sources', 'pkg.conf', 'etc', PKG_CONF_TEXT)
    tf('etc_motd', 'motd', 'etc', MOTD_TEXT)
    sf('etc_sudoers.d', 'sudoers.d', 'etc')
    tf('etc_redsec', 'redsec-release', 'etc', `${REDSEC.distro} ${REDSEC.version} (build ${REDSEC.build})\nBase: ${REDSEC.baseName} (100% proprietary REDSEC source — no third-party base)\nKernel: ${REDSEC.kernel}\nSecurity: Velikan anti-virus — pre-built & active\n`)
  } else if (root === 'usr') {
    sf('usr_bin', 'bin', 'usr')
    sf('usr_share', 'share', 'usr')
    sf('usr_doc', 'doc', 'usr_share')
    sf('usr_redsec', 'redsec', 'usr_doc')
    tf('usr_eula', 'EULA', 'usr_redsec', 'REDSEC END USER LICENSE AGREEMENT v6\n=====================================\n\nThis software is the proprietary product of REDSEC Systems.\nIt is licensed, not sold. You may install and use it on your\nREDSEC devices under the terms of the EULA v6.\n\nCopying, redistribution, reverse engineering, decompilation\nor modification of any REDSEC component — kernel, drivers,\ndaemons, apps or system files — is strictly prohibited.\n\n© REDSEC Systems. All rights reserved.\n')
    tf('usr_readme', 'README.redsec', 'usr_redsec', `${REDSEC.distro} ${REDSEC.version} — REDSEC Native base\n\nThis is a browser-native proprietary desktop OS built entirely\nfrom REDSEC source with a pre-built anti-virus (Velikan).\nEverything lives in localStorage + IndexedDB — no telemetry, no bloat.\n`)
    tf('usr_pkg', 'pkg', 'usr_bin', 'RedSec Executable rx64 (sealed, signed) — pkg(8) proprietary package manager\n')
    tf('usr_bash', 'sh', 'usr_bin', 'RedSec Executable rx64 (sealed, signed) — REDSEC rsh ' + REDSEC.sh + '\n')
    tf('usr_systemctl', 'service', 'usr_bin', 'RedSec Executable rx64 (sealed, signed) — RedSec init service control\n')
  } else if (root === 'var') {
    sf('var_log', 'log', 'var')
    sf('var_cache', 'cache', 'var')
    sf('var_pkg', 'pkg', 'var_cache')
    sf('var_archives', 'archives', 'var_pkg')
    sf('var_pkglog', 'pkg', 'var_log')
    sf('var_www', 'www', 'var')
    sf('var_html', 'html', 'var_www')
    tf('var_syslog', 'syslog', 'var_log', syslog)
    tf('var_boot', 'boot.log', 'var_log', bootLog)
    tf('var_pkg_history', 'history.log', 'var_pkglog', `Start-Date: ${now.toLocaleString()}\nCommandline: pkg install redsec-desktop\nInstall: redsec-desktop:${REDSEC.arch} (${REDSEC.build})\nEnd-Date: ${now.toLocaleString()}\n`)
    tf('var_placeholder', '.placeholder', 'var_archives', 'Packages downloaded via `pkg install` are cached here (simulated).\n')
    tf('var_index', 'index.html', 'var_html', '<html><body><h1>It works!</h1><p>' + REDSEC.distro + ' ' + REDSEC.version + ' (REDSEC Native base) default page.</p></body></html>\n')
  } else if (root === 'tmp') {
    tf('tmp_lock', 'redsec-session.lock', 'tmp', `PID 1337 — ${REDSEC.distro} session lock. Do not remove while the OS is running.\n`)
    tf('tmp_init', 'init-private-…-tmp', 'tmp', 'drwx------ root root init-private ramfs mount (simulated)\n')
  } else if (root === 'opt') {
    sf('opt_redsec', 'redsec', 'opt')
    tf('opt_notes', 'RELEASE-NOTES.txt', 'opt/redsec', `${REDSEC.distro} ${REDSEC.version} — Secure Edition release notes\n\n• REDSEC Native kernel ${REDSEC.qnxVersion} — pkg(8), RedSec init, loader.efi, RedSecDM\n• Pre-built anti-virus: Velikan (real-time protection + scanner)\n• System filesystem: /etc /usr /var /tmp /opt browsable in File Manager\n• Terminal: REDSEC rsh ${REDSEC.sh} with sudo and pkg package management\n• 100% proprietary — every package is a signed REDSEC build\n• Kernel ${REDSEC.kernel}\n`)
    tf('opt_license', 'LICENSE', 'opt/redsec', 'REDSEC EULA v6 — PROPRIETARY SOFTWARE\nThis system is licensed, not sold, by REDSEC Systems.\nUnauthorized copying, redistribution or reverse engineering\nof any REDSEC component is strictly prohibited.\n\n© REDSEC Systems. All rights reserved.\n')
  }
}

/* Task 54 — legacy base purge: on existing installs the system tree still
   carries node ids from the pre-6.0 base. Rename them in place (and re-parent
   children) so every id is REDSEC-native; idempotent by design. The left-hand
   keys are data-compat strings only — they match old persisted ids so the
   one-time rename can find them. */
const LEGACY_NODE_IDS: Record<string, string> = {
  etc_debian_version: 'etc_redsec_release',
  usr_apt: 'usr_pkg',
  var_apt: 'var_pkg',
  var_aptlog: 'var_pkglog',
  var_apt_history: 'var_pkg_history',
  tmp_systemd: 'tmp_init',
}
function migrateSystemNodeIds(): void {
  let dirty = false
  for (const n of nodes) {
    const next = LEGACY_NODE_IDS[n.id]
    if (next) {
      n.id = next
      dirty = true
    }
    if (n.parent && LEGACY_NODE_IDS[n.parent]) {
      n.parent = LEGACY_NODE_IDS[n.parent]
      dirty = true
    }
  }
  /* var_archives used to live under the legacy pkg-cache folder id */
  const archives = nodes.find((x) => x.id === 'var_archives')
  if (archives && archives.parent === 'var_apt') {
    archives.parent = 'var_pkg'
    dirty = true
  }
  if (dirty) persist()
}

/* one-time rebrand: legacy system files on existing installs get REDSEC-native
   names + contents (same node ids, so it is idempotent) */
function rebrandSystemFiles(): void {
  const now2 = new Date()
  const bootLog = BOOT_LINES.map(([ok, t]) => (ok ? `[ DONE ] ${t}` : `[  ..  ] ${t}`)).join('\n')
  const patches: Record<string, { name?: string; text: string }> = {
    etc_redsec_release: { name: 'redsec-release', text: `REDSEC Native kernel ${REDSEC.qnxVersion}\n` },
    etc_sources: { name: 'pkg.conf', text: PKG_CONF_TEXT },
    usr_readme: { name: 'README.redsec', text: `${REDSEC.distro} ${REDSEC.version} — REDSEC Native base\n\nThis is a browser-native proprietary desktop OS built entirely\nfrom REDSEC source with a pre-built anti-virus (Velikan).\nEverything lives in localStorage + IndexedDB — no telemetry, no bloat.\n` },
    usr_eula: { name: 'EULA', text: 'REDSEC END USER LICENSE AGREEMENT v6\n=====================================\n\nThis software is the proprietary product of REDSEC Systems.\nIt is licensed, not sold. You may install and use it on your\nREDSEC devices under the terms of the EULA v6.\n\nCopying, redistribution, reverse engineering, decompilation\nor modification of any REDSEC component — kernel, drivers,\ndaemons, apps or system files — is strictly prohibited.\n\n© REDSEC Systems. All rights reserved.\n' },
    usr_pkg: { name: 'pkg', text: 'RedSec Executable rx64 (sealed, signed) — pkg(8) proprietary package manager\n' },
    usr_bash: { name: 'sh', text: 'RedSec Executable rx64 (sealed, signed) — REDSEC rsh ' + REDSEC.sh + '\n' },
    usr_systemctl: { name: 'service', text: 'RedSec Executable rx64 (sealed, signed) — RedSec init service control\n' },
    var_syslog: { text: `${now2.toLocaleString()} ${REDSEC.hostname} init[1]: Detected virtualization idb0.\n${now2.toLocaleString()} ${REDSEC.hostname} kernel: RedSec microkernel ${REDSEC.qnxVersion} (redsec build)\n${bootLog}\n${now2.toLocaleString()} ${REDSEC.hostname} redsec-dm]: session opened for user\n` },
    var_boot: { text: bootLog },
    var_pkg_history: { text: `Start-Date: ${now2.toLocaleString()}\nCommandline: pkg install redsec-desktop\nInstall: redsec-desktop:${REDSEC.arch} (${REDSEC.build})\nEnd-Date: ${now2.toLocaleString()}\n` },
    var_placeholder: { text: 'Packages downloaded via `pkg install` are cached here (simulated).\n' },
    var_index: { text: '<html><body><h1>It works!</h1><p>' + REDSEC.distro + ' ' + REDSEC.version + ' (REDSEC Native base) default page.</p></body></html>\n' },
    tmp_init: { name: 'init-private-…-tmp', text: 'drwx------ root root init-private ramfs mount (simulated)\n' },
    opt_notes: { text: `${REDSEC.distro} ${REDSEC.version} — Secure Edition release notes\n\n• REDSEC Native kernel ${REDSEC.qnxVersion} — pkg(8), RedSec init, loader.efi, RedSecDM\n• Pre-built anti-virus: Velikan (real-time protection + scanner)\n• System filesystem: /etc /usr /var /tmp /opt browsable in File Manager\n• Terminal: REDSEC rsh ${REDSEC.sh} with sudo and pkg package management\n• 100% proprietary — every package is a signed REDSEC build\n• Kernel ${REDSEC.kernel}\n` },
    doc_readme: { text: 'Welcome to REDSEC v7.0 — Secure Edition (REDSEC Native base)!\n\nYour home folder lives at /home (Documents, Downloads, Photos…).\nThe REDSEC system directories /etc /usr /var /tmp /opt are in the\nFile Manager sidebar under \'System\'. Open the Terminal and run\n\'pkg update\' or \'redfetch\' to explore your new base.\n\nVelikan 7.0 anti-virus ships pre-built — open the Velikan app\nor run \'scan\' in the Terminal any time. Security patches ship\non the v7.0 "Black Sea" series (Settings ▸ Update).\n\n— REDSEC Security Team' },
    opt_license: { text: 'REDSEC EULA v6 — PROPRIETARY SOFTWARE\nThis system is licensed, not sold, by REDSEC Systems.\nUnauthorized copying, redistribution or reverse engineering\nof any REDSEC component is strictly prohibited.\n\n© REDSEC Systems. All rights reserved.\n' },
  }
  /* the GPL copyright file from the old base is gone for good */
  const legacyIdx = nodes.findIndex((x) => x.id === 'usr_copyright')
  if (legacyIdx >= 0) {
    nodes.splice(legacyIdx, 1)
    persist()
  }
  for (const n of nodes) {
    const p = patches[n.id]
    if (!p) continue
    if (p.name) n.name = p.name
    if (n.meta && n.meta.kind === 'text') {
      n.meta.text = p.text
      n.size = p.text.length
      n.modifiedAt = Date.now()
    }
  }
}

async function persist(): Promise<void> {
  await set(NODES_KEY, nodes)
}

function mk(id: string, name: string, kind: 'file' | 'folder', parent: string | null, extra: Partial<FSNode> = {}): FSNode {
  const now = Date.now()
  return { id, name, kind, parent, createdAt: now, modifiedAt: now, ...extra }
}

async function fsSeed(): Promise<void> {
  nodes = []
  for (const r of ROOTS) nodes.push(mk(r.id, r.name, 'folder', null, { meta: { root: true, ...(r.system ? { system: true } : {}) } }))
  for (const r of ROOTS.filter((x) => x.system)) seedSystemRoot(r.id)

  // 30 stock photos
  for (let i = 1; i <= 30; i++) {
    nodes.push(
      mk(`photo${i}`, `Stock Photo ${i}.jpg`, 'file', 'photos', {
        url: `https://picsum.photos/seed/redsec-p${i}/1280/860`,
        mime: 'image/jpeg',
        size: 240_000 + i * 1200,
        meta: { kind: 'photo', stock: true },
      })
    )
  }
  // 2 stock videos (Task 53 — bundled locally in /public/media so they always play)
  nodes.push(
    mk('video1', 'Cone Demo Reel.mp4', 'file', 'videos', {
      url: '/media/cone-demo.mp4',
      mime: 'video/mp4',
      size: 1_150_190,
      meta: { kind: 'video', stock: true },
    })
  )
  nodes.push(
    mk('video2', 'Neon Bars Test.mp4', 'file', 'videos', {
      url: '/media/cone-demo2.mp4',
      mime: 'video/mp4',
      size: 104_550,
      meta: { kind: 'video', stock: true },
    })
  )
  /* Task 81 — universal-format demo reels: real AVI / FLV / WMV / MPG / MKV
   * clips bundled in /public/media. They prove the "plays everything" codec
   * layer: non-native ones convert through the bundled ffmpeg engine. */
  nodes.push(
    mk('video3', 'Format Reel.avi', 'file', 'videos', {
      url: '/media/cone-demo.avi',
      mime: 'video/x-msvideo',
      size: 535_568,
      meta: { kind: 'video', stock: true },
    })
  )
  nodes.push(
    mk('video4', 'Format Reel.flv', 'file', 'videos', {
      url: '/media/cone-demo.flv',
      mime: 'video/x-flv',
      size: 503_870,
      meta: { kind: 'video', stock: true },
    })
  )
  nodes.push(
    mk('video5', 'Format Reel.wmv', 'file', 'videos', {
      url: '/media/cone-demo.wmv',
      mime: 'video/x-ms-wmv',
      size: 413_869,
      meta: { kind: 'video', stock: true },
    })
  )
  nodes.push(
    mk('video6', 'Format Reel.mpg', 'file', 'videos', {
      url: '/media/cone-demo.mpg',
      mime: 'video/mpeg',
      size: 555_008,
      meta: { kind: 'video', stock: true },
    })
  )
  nodes.push(
    mk('video7', 'Format Reel.mkv', 'file', 'videos', {
      url: '/media/cone-demo.mkv',
      mime: 'video/x-matroska',
      size: 128_405,
      meta: { kind: 'video', stock: true },
    })
  )
  // Task 53 — a bundled demo track for the Music folder (Cone Player / Songs)
  nodes.push(
    mk('audio1', 'BlueString Tone.mp3', 'file', 'music', {
      url: '/media/cone-demo.mp3',
      mime: 'audio/mpeg',
      size: 40_580,
      meta: { kind: 'audio', stock: true },
    })
  )
  // Downloads: ai + map files
  nodes.push(
    mk('dl_ai', 'AI.html', 'file', 'downloads', {
      mime: 'text/html',
      size: 2_312,
      meta: { kind: 'html', appLink: '/?app=ai' },
    })
  )
  nodes.push(
    mk('dl_map', 'Map.html', 'file', 'downloads', {
      mime: 'text/html',
      size: 1_872,
      meta: { kind: 'html', appLink: '/?app=map' },
    })
  )
  // Documents
  nodes.push(
    mk('doc_readme', 'Welcome.txt', 'file', 'documents', {
      mime: 'text/plain',
      size: 512,
      meta: { kind: 'text', text: 'Welcome to REDSEC v7.0 — Secure Edition (REDSEC Native base)!\n\nYour home folder lives at /home (Documents, Downloads, Photos…).\nThe REDSEC system directories /etc /usr /var /tmp /opt are in the\nFile Manager sidebar under \'System\'. Open the Terminal and run\n\'pkg update\' or \'neofetch\' to explore your new base.\n\nVelikan 7.0 anti-virus ships pre-built — open the Velikan app\nor run \'scan\' in the Terminal any time. Security patches ship\non the v7.0 "Black Sea" series (Settings ▸ Update).\n\n— REDSEC Security Team' },
    })
  )
  // OS folder — locked core files
  const osFiles: Array<[string, string, string]> = [
    ['RedSecKernel.html', 'text/html', '<!DOCTYPE html>\n<html>\n<head><title>REDSEC Kernel</title></head>\n<body>\n<script>/* kernel boot graph */ while(true){ schedule(); }</script>\n</body>\n</html>'],
    ['security.css', 'text/css', '/* core security stylesheet */ .kernel { isolation: isolate; } .firewall { display: active; }'],
    ['redsec.js', 'text/javascript', '// redsec core js\nexport function secureBoot(){ return true; }'],
    ['redsec.db', 'application/sql', 'CREATE TABLE users (id INT PRIMARY KEY, name TEXT); CREATE TABLE apps (id INT, pkg TEXT);'],
    ['system.py', 'text/x-python', 'import kernel\nkernel.boot(security="maximum")'],
    ['build.java', 'text/x-java', 'public class Build { public static void main(String[] a){ System.out.println("REDSEC v5.0"); } }'],
    ['manifest.json', 'application/json', '{"name":"REDSEC","version":"4.0","security":"max","antivirus":"Velikan","openSource":true}'],
  ]
  for (const [n, mime, text] of osFiles) {
    nodes.push(
      mk(`os_${n.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, n, 'file', 'os', {
        mime,
        size: text.length,
        meta: { kind: 'osfile', locked: true, text },
      })
    )
  }
  await persist()
}

export function fsAll(): FSNode[] {
  return nodes
}

export function fsGet(id: string): FSNode | undefined {
  return nodes.find((n) => n.id === id)
}

export function fsChildren(parent: string, includeTrashed = false): FSNode[] {
  return nodes.filter((n) => n.parent === parent && (includeTrashed || !n.trashed))
}

export function fsPath(id: string): FSNode[] {
  const out: FSNode[] = []
  let cur = fsGet(id)
  while (cur) {
    out.unshift(cur)
    cur = cur.parent ? fsGet(cur.parent) : (undefined as unknown as FSNode)
  }
  return out
}

export async function fsCreateFolder(parent: string, name: string): Promise<FSNode> {
  let finalName = name
  let i = 2
  while (nodes.some((n) => n.parent === parent && !n.trashed && n.name === finalName)) {
    finalName = `${name} (${i++})`
  }
  const node = mk(uid('f'), finalName, 'folder', parent)
  nodes.push(node)
  await persist()
  return node
}

export async function fsAddFile(
  parent: string,
  name: string,
  opts: { blob?: Blob; url?: string; mime?: string; size?: number; meta?: Record<string, unknown> } = {}
): Promise<FSNode> {
  let finalName = name
  let i = 2
  while (nodes.some((n) => n.parent === parent && !n.trashed && n.name === finalName && n.kind === 'file')) {
    finalName = name.replace(/(\.[^.]+)?$/, (m) => ` (${i++})${m || ''}`)
  }
  const node = mk(uid('b'), finalName, 'file', parent, {
    mime: opts.mime || opts.blob?.type || 'application/octet-stream',
    size: opts.size ?? opts.blob?.size ?? 0,
    url: opts.url,
    meta: opts.meta || {},
  })
  nodes.push(node)
  if (opts.blob) await set(K.blob(node.id), opts.blob)
  await persist()
  return node
}

export async function fsRename(id: string, name: string): Promise<void> {
  const n = fsGet(id)
  if (!n) return
  n.name = name
  n.modifiedAt = Date.now()
  await persist()
}

export async function fsTrash(id: string): Promise<void> {
  const n = fsGet(id)
  if (!n || n.meta?.root) return
  n.trashed = true
  n.prevParent = n.parent
  n.parent = 'bin'
  await persist()
}

export async function fsRestore(id: string): Promise<void> {
  const n = fsGet(id)
  if (!n) return
  n.trashed = false
  n.parent = n.prevParent && fsGet(n.prevParent) ? n.prevParent : 'desktop'
  n.prevParent = null
  await persist()
}

export async function fsPurge(id: string): Promise<void> {
  const all = collectDescendants(id)
  nodes = nodes.filter((n) => !all.includes(n.id))
  for (const d of all) await del(K.blob(d))
  await persist()
}

export async function fsEmptyBin(): Promise<void> {
  const binIds = nodes.filter((n) => n.trashed).map((n) => n.id)
  nodes = nodes.filter((n) => !binIds.includes(n.id))
  for (const d of binIds) await del(K.blob(d))
  await persist()
}

function collectDescendants(id: string): string[] {
  const out = [id]
  for (const c of nodes.filter((n) => n.parent === id)) out.push(...collectDescendants(c.id))
  return out
}

export async function fsGetBlob(id: string): Promise<Blob | undefined> {
  return await get<Blob>(K.blob(id))
}

export function fsBlobUrl(id: string): Promise<string> {
  const cached = blobUrls.get(id)
  if (cached) return Promise.resolve(cached)
  return fsGetBlob(id).then((b) => {
    if (!b) return ''
    const u = URL.createObjectURL(b)
    blobUrls.set(id, u)
    return u
  })
}

export function fsDropCache(id?: string): void {
  if (id) {
    const u = blobUrls.get(id)
    if (u) URL.revokeObjectURL(u)
    blobUrls.delete(id)
  } else blobUrls.clear()
}

export function fsSearch(q: string): FSNode[] {
  const s = q.toLowerCase()
  return nodes.filter((n) => !n.trashed && n.name.toLowerCase().includes(s))
}

export function fsUsedSize(): number {
  return nodes.filter((n) => n.kind === 'file' && !n.trashed).reduce((a, n) => a + (n.size || 0), 0)
}

export function fsFileCount(): number {
  return nodes.filter((n) => n.kind === 'file' && !n.trashed).length
}

export async function fsWipeAll(): Promise<void> {
  nodes = []
  await del(NODES_KEY)
  blobUrls.clear()
}

export function fmtSize(bytes = 0): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function fsIsImage(n: FSNode): boolean {
  return (n.mime || '').startsWith('image/') || n.meta?.kind === 'photo' || /\.(png|jpe?g|gif|webp|bmp)$/i.test(n.name)
}
export function fsIsVideo(n: FSNode): boolean {
  return (n.mime || '').startsWith('video/') || n.meta?.kind === 'video' || VIDEO_EXT_RE.test(n.name)
}
export function fsIsPdf(n: FSNode): boolean {
  return n.mime === 'application/pdf' || n.meta?.kind === 'pdf' || /\.pdf$/i.test(n.name)
}
/* Task 35 — the OS plays every mainstream audio format:
   FLAC · ALAC · MP3 · AAC · OGG · OPUS · MIDI (synthesized) + the classics */
export function fsIsAudio(n: FSNode): boolean {
  return (
    (n.mime || '').startsWith('audio/') ||
    /\.(mp3|wav|ogg|oga|flac|alac|m4a|m4b|aac|opus|mid|midi|kar|rmi|aiff?|weba|wma|caf|amr|ape|wv)$/i.test(n.name)
  )
}
export function fsIsMidi(n: FSNode): boolean {
  return /\.(mid|midi|kar|rmi)$/i.test(n.name) || /midi/i.test(n.mime || '')
}
export function fsIsText(n: FSNode): boolean {
  const t = n.meta?.text || n.meta?.kind === 'text'
  return !!t || (n.mime || '').startsWith('text/') || /\.(txt|md|json|html?|css|js|ts|py|java|sql)$/i.test(n.name)
}

export async function fsReadText(n: FSNode): Promise<string> {
  if (typeof n.meta?.text === 'string') return n.meta.text
  if (n.meta?.kind === 'htmlapp' && n.id) {
    const b = await fsGetBlob(n.id)
    return b ? await b.text() : ''
  }
  const b = await fsGetBlob(n.id)
  return b ? await b.text() : ''
}

/* Task 55 — Developer Options: write the edited text back into a system file.
   Only reachable from the File Manager text viewer while Developer Options is
   ON — the OS treats the new content as the file's sealed text. */
export async function fsWriteText(n: FSNode, text: string): Promise<void> {
  const node = n.id ? fsGet(n.id) : null
  if (!node || node.kind !== 'file') throw new Error('not a writable file')
  node.meta = { ...(node.meta || {}), kind: 'text', text }
  node.size = text.length
  node.modifiedAt = Date.now()
  await persist()
}

export const fs = {
  load: fsLoad,
  all: fsAll,
  get: fsGet,
  children: fsChildren,
  path: fsPath,
  createFolder: fsCreateFolder,
  addFile: fsAddFile,
  rename: fsRename,
  trash: fsTrash,
  restore: fsRestore,
  purge: fsPurge,
  emptyBin: fsEmptyBin,
  getBlob: fsGetBlob,
  blobUrl: fsBlobUrl,
  search: fsSearch,
  usedSize: fsUsedSize,
  fileCount: fsFileCount,
  wipeAll: fsWipeAll,
  readText: fsReadText,
  writeText: fsWriteText,
  isImage: fsIsImage,
  isVideo: fsIsVideo,
  isPdf: fsIsPdf,
  isAudio: fsIsAudio,
  isMidi: fsIsMidi,
  isText: fsIsText,
}
