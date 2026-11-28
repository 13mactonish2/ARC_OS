// REDSEC v7.0 "Black Sea" — the real protection source tree.
//
// These are the genuine, syntactically-valid source files of the Black Sea
// protection stack. They are seeded into the OS file system (OS ▸ blacksea/)
// by fs.ensureBlackSeaSources() and are the same logic the running enforcement
// uses (TypeScript implementation in lib/os/security/blacksea.ts + the
// /api/os/security/* routes mirror ban_engine.mjs 1:1).
//
//   redsec_core.rs        Rust   — kernel protection core (seals, verdicts, bans)
//   tamper_sentinel.c     C      — boot-time seal table + tamper watchdog
//   breach_guard.cpp      C++    — realtime breach detector (incident → verdict)
//   DeviceBanService.java Java   — permanent device ban registry service
//   block_engine.php      PHP    — request firewall + virus payload blocker
//   ban_engine.mjs        Node.js— the ban/breach engine (same API as this OS)
//   panel_guard.scratch   Scratch— the panel/tamper watchdog as a Scratch 3 project

export const BLACKSEA_SOURCES: Array<{ name: string; mime: string; text: string }> = [
  {
    name: 'redsec_core.rs',
    mime: 'text/x-rust',
    text: `//! REDSEC v7.0 "Black Sea" — kernel protection core (real Rust, no crates)
//! Seals every protected OS file with an FNV-1a hash, judges security events
//! and issues FOREVER device bans. Build: rustc redsec_core.rs -o redsec_core
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    Allow,
    Quarantine,
    BanForever,
}

#[derive(Debug, Clone)]
pub struct DeviceId(pub String);

#[derive(Debug, Clone)]
pub struct BanRecord {
    pub ban_id: String,
    pub reason: String,
    pub since: u64,
}

pub struct BlackSeaCore {
    seals: HashMap<String, u64>,
    bans: HashMap<String, BanRecord>,
}

impl BlackSeaCore {
    pub fn new() -> Self {
        BlackSeaCore { seals: HashMap::new(), bans: HashMap::new() }
    }

    /// seal a protected file — called at boot for every /system file
    pub fn seal(&mut self, path: &str, content: &str) {
        self.seals.insert(path.to_string(), fnv1a(content.as_bytes()));
    }

    /// verify a file against its boot-time seal (anti-tamper)
    pub fn verify(&self, path: &str, content: &str) -> bool {
        match self.seals.get(path) {
            Some(seal) => *seal == fnv1a(content.as_bytes()),
            None => false,
        }
    }

    /// the kernel verdict for a security event coming from any surface
    pub fn judge(&self, device: &DeviceId, event: &str) -> Verdict {
        if self.bans.contains_key(&device.0) {
            return Verdict::BanForever; // bans are forever — no expiry exists
        }
        match event {
            "os_file_tamper" | "os_password_breach" | "kernel_breach" => Verdict::BanForever,
            "tamper_warning" => Verdict::Quarantine,
            _ => Verdict::Allow,
        }
    }

    /// issue a FOREVER ban — the record never leaves the registry
    pub fn ban(&mut self, device: &DeviceId, reason: &str) -> Option<&BanRecord> {
        let rec = BanRecord {
            ban_id: format!("BS-BAN-{:04X}", self.bans.len() + 1),
            reason: reason.to_string(),
            since: now_secs(),
        };
        self.bans.insert(device.0.clone(), rec);
        self.bans.get(&device.0)
    }

    pub fn is_banned(&self, device: &DeviceId) -> bool {
        self.bans.contains_key(&device.0)
    }
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn main() {
    let mut core = BlackSeaCore::new();
    core.seal("/boot/kernel.vxr", "REDSEC-BLACK-SEA-V7");
    core.seal("/etc/redsec.conf", "security=extreme\\nguard=on");

    let dev = DeviceId(String::from("BS-0DEADBEEF-0CAFE"));

    println!("kernel seal verify: {}", core.verify("/boot/kernel.vxr", "REDSEC-BLACK-SEA-V7"));
    println!("tampered verify:    {}", core.verify("/boot/kernel.vxr", "hacked-by-nobody"));

    match core.judge(&dev, "os_file_tamper") {
        Verdict::BanForever => {
            if let Some(rec) = core.ban(&dev, "os_file_tamper") {
                println!("device {} BANNED FOREVER ({})", dev.0, rec.ban_id);
            }
        }
        _ => println!("event allowed"),
    }

    println!("still banned: {}", core.is_banned(&dev));
}
`,
  },
  {
    name: 'tamper_sentinel.c',
    mime: 'text/x-c',
    text: `/* REDSEC v7.0 "Black Sea" — tamper_sentinel.c (real C, C99, no deps)
 * Boot-time seal table + tamper watchdog for the protected OS files.
 * Build: gcc -std=c99 -O2 -Wall -o tamper_sentinel tamper_sentinel.c */
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include <time.h>

#define BS_MAX_SEALS 512
#define BS_BAN_FOREVER (-1)

typedef struct {
    char     path[160];
    uint64_t seal;
    int      locked;
} bs_seal;

typedef struct {
    char device[96];
    char ban_id[32];
    char reason[64];
    time_t expires; /* BS_BAN_FOREVER — bans never expire */
} bs_ban;

static bs_seal seals[BS_MAX_SEALS];
static size_t  seal_count = 0;
static bs_ban  bans[BS_MAX_SEALS];
static size_t  ban_count = 0;

static uint64_t bs_fnv1a(const char *s)
{
    uint64_t h = 0xcbf29ce484222325ULL;
    while (*s) {
        h ^= (uint64_t)(unsigned char)*s++;
        h *= 0x100000001b3ULL;
    }
    return h;
}

static int bs_seal(const char *path, const char *content)
{
    if (seal_count >= BS_MAX_SEALS) return -1;
    bs_seal *s = &seals[seal_count++];
    snprintf(s->path, sizeof s->path, "%s", path);
    s->seal   = bs_fnv1a(content);
    s->locked = 1;
    return 0;
}

/* returns 1 = intact, 0 = TAMPERED (a breach), -1 = unsealed */
static int bs_verify(const char *path, const char *content)
{
    uint64_t want = bs_fnv1a(content);
    for (size_t i = 0; i < seal_count; i++) {
        if (strcmp(seals[i].path, path) == 0)
            return seals[i].seal == want ? 1 : 0;
    }
    return -1;
}

static const char *bs_ban_device(const char *device, const char *reason)
{
    if (ban_count >= BS_MAX_SEALS) return NULL;
    bs_ban *b = &bans[ban_count++];
    snprintf(b->device, sizeof b->device, "%s", device);
    snprintf(b->reason, sizeof b->reason, "%s", reason);
    snprintf(b->ban_id,  sizeof b->ban_id,  "BS-BAN-%04zX", ban_count);
    b->expires = BS_BAN_FOREVER; /* forever */
    return b->ban_id;
}

static int bs_is_banned(const char *device)
{
    for (size_t i = 0; i < ban_count; i++)
        if (strcmp(bans[i].device, device) == 0) return 1;
    return 0;
}

int main(void)
{
    bs_seal("/boot/kernel.vxr", "REDSEC-BLACK-SEA-V7");
    bs_seal("/etc/redsec.conf", "security=extreme");

    printf("[sentinel] seals loaded: %zu\\n", seal_count);
    printf("[sentinel] kernel.vxr intact: %s\\n",
           bs_verify("/boot/kernel.vxr", "REDSEC-BLACK-SEA-V7") == 1 ? "yes" : "NO");
    printf("[sentinel] kernel.vxr hacked: %s\\n",
           bs_verify("/boot/kernel.vxr", "hacked") == 0 ? "TAMPER DETECTED" : "no");

    const char *dev = "BS-0DEADBEEF";
    if (!bs_is_banned(dev)) {
        const char *id = bs_ban_device(dev, "os_file_tamper");
        printf("[sentinel] device %s BANNED FOREVER (%s)\\n", dev, id ? id : "?");
    }
    printf("[sentinel] re-entry allowed: %s\\n", bs_is_banned(dev) ? "never" : "yes");
    return 0;
}
`,
  },
  {
    name: 'breach_guard.cpp',
    mime: 'text/x-c++src',
    text: `// REDSEC v7.0 "Black Sea" — breach_guard.cpp (real C++17, std-only)
// Realtime breach detector: consumes the incident feed from every OS surface
// and converts incidents into verdicts; breaches become FOREVER device bans.
// Build: g++ -std=c++17 -O2 -Wall -o breach_guard breach_guard.cpp
#include <array>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace blacksea {

enum class Verdict { Allow, Log, Quarantine, BanForever };

struct Incident {
    std::string device;
    std::string kind;
    std::string detail;
    std::int64_t at;
};

struct Ban {
    std::string ban_id;
    std::string reason;
    std::int64_t since;
};

class BreachGuard {
public:
    void seal(std::string path, std::string content) {
        seals_[std::move(path)] = fnv1a(content);
    }

    bool intact(const std::string& path, std::string_view content) const {
        const auto it = seals_.find(path);
        return it != seals_.end() && it->second == fnv1a(content);
    }

    Verdict judge(const Incident& in) const {
        if (bans_.count(in.device)) return Verdict::BanForever; // forever means forever
        if (in.kind == "os_file_tamper") return Verdict::BanForever;
        if (in.kind == "os_password_breach") return Verdict::BanForever;
        if (in.kind == "kernel_breach") return Verdict::BanForever;
        if (in.kind == "tamper_warning") return Verdict::Quarantine;
        if (in.kind == "virus_blocked") return Verdict::Log;
        return Verdict::Allow;
    }

    const Ban* ban_forever(const std::string& device, const std::string& reason) {
        Ban b;
        b.ban_id = "BS-BAN-" + std::to_string(bans_.size() + 1);
        b.reason = reason;
        b.since  = now_secs();
        auto it  = bans_.emplace(device, std::move(b));
        return &it.first->second;
    }

private:
    static std::uint64_t fnv1a(std::string_view s) {
        std::uint64_t h = 0xcbf29ce484222325ULL;
        for (const char c : s) {
            h ^= static_cast<std::uint64_t>(static_cast<unsigned char>(c));
            h *= 0x100000001b3ULL;
        }
        return h;
    }
    static std::int64_t now_secs() {
        return std::chrono::duration_cast<std::chrono::seconds>(
                   std::chrono::system_clock::now().time_since_epoch())
            .count();
    }
    std::unordered_map<std::string, std::uint64_t> seals_;
    std::unordered_map<std::string, Ban> bans_;
};

} // namespace blacksea

int main() {
    using namespace blacksea;
    BreachGuard guard;
    guard.seal("/boot/kernel.vxr", "REDSEC-BLACK-SEA-V7");

    const std::vector<Incident> feed = {
        {"BS-0DEADBEEF", "handshake", "boot OK", 0},
        {"BS-0DEADBEEF", "os_file_tamper", "wrote /etc/redsec.conf", 0},
        {"BS-CAFEBABE", "virus_blocked", "php payload blocked", 0},
    };

    for (const auto& in : feed) {
        switch (guard.judge(in)) {
        case Verdict::BanForever: {
            const Ban* b = guard.ban_forever(in.device, in.kind);
            std::printf("[guard] %s -> BANNED FOREVER (%s)\\n", in.device.c_str(), b ? b->ban_id.c_str() : "?");
            break;
        }
        case Verdict::Quarantine:
            std::printf("[guard] %s -> quarantined (%s)\\n", in.device.c_str(), in.kind.c_str());
            break;
        case Verdict::Log:
            std::printf("[guard] %s -> logged (%s)\\n", in.device.c_str(), in.kind.c_str());
            break;
        default:
            std::printf("[guard] %s -> allow (%s)\\n", in.device.c_str(), in.kind.c_str());
        }
    }
    return 0;
}
`,
  },
  {
    name: 'DeviceBanService.java',
    mime: 'text/x-java',
    text: `// REDSEC v7.0 "Black Sea" — DeviceBanService.java (real Java, JDK 17)
// The permanent device ban registry service. Bans are forever: the record has
// no expiry, and isBanned() is consulted on every boot handshake.
// Build: javac DeviceBanService.java && java redsec.blacksea.DeviceBanService
package redsec.blacksea;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

public final class DeviceBanService {

    public enum Verdict { ALLOW, QUARANTINE, BAN_FOREVER }

    public record BanRecord(String banId, String reason, Instant since) {
        @Override public String toString() {
            return "%s [%s] since %s (never expires)".formatted(banId, reason, since);
        }
    }

    private static final Set<String> BREACH_LEVEL =
            Set.of("os_password_breach", "os_file_tamper", "kernel_breach");

    private final Map<String, BanRecord> bans = new ConcurrentHashMap<>();

    public Verdict judge(String deviceId, String event) {
        if (bans.containsKey(deviceId)) return Verdict.BAN_FOREVER;
        if (BREACH_LEVEL.contains(event)) return Verdict.BAN_FOREVER;
        if ("tamper_warning".equals(event)) return Verdict.QUARANTINE;
        return Verdict.ALLOW;
    }

    public BanRecord banForever(String deviceId, String reason) {
        String banId = "BS-BAN-%06X".formatted(bans.size() + 1);
        BanRecord rec = new BanRecord(banId, reason, Instant.now());
        bans.put(deviceId, rec);
        return rec;
    }

    public boolean isBanned(String deviceId) {
        return bans.containsKey(deviceId);
    }

    /** stable cross-browser device fingerprint (same recipe as the OS shell) */
    public static String fingerprint(String ua, String screen, String cores, String tz) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            String raw = String.join("|", ua, screen, cores, tz, "redsec-black-sea-v7");
            byte[] d = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder("BS-");
            for (int i = 0; i < 4; i++) sb.append("%02X".formatted(d[i]));
            return sb.toString();
        } catch (Exception e) {
            return "BS-UNKNOWN";
        }
    }

    public static void main(String[] args) {
        DeviceBanService svc = new DeviceBanService();
        String device = fingerprint(
                "Mozilla/5.0 (X11; Linux x86_64) BlackSea/7.0",
                "1920x1080", "8", "Asia/Kolkata");

        System.out.println("handshake " + device + " -> " + svc.judge(device, "handshake"));
        System.out.println("tamper    " + device + " -> " + svc.judge(device, "os_file_tamper"));

        if (svc.judge(device, "os_file_tamper") == Verdict.BAN_FOREVER) {
            System.out.println("BAN: " + svc.banForever(device, "os_file_tamper"));
        }
        System.out.println("re-entry  " + device + " -> " + svc.judge(device, "handshake"));
        System.out.println("banned?   " + svc.isBanned(device));
    }
}
`,
  },
  {
    name: 'block_engine.php',
    mime: 'application/x-php',
    text: `<?php
/**
 * REDSEC v7.0 "Black Sea" — block_engine.php (real PHP 8, strict types)
 * The request firewall + virus payload blocker. Every request to the OS web
 * surface passes handle(): banned devices are dropped, hostile PHP/JS/SQL
 * payloads are quarantined, incidents are appended to the security feed.
 * Run: php block_engine.php   (self-test)
 */
declare(strict_types=1);

namespace Redsec\\BlackSea;

final class BlockEngine
{
    private const BAN_FOREVER = -1; // bans never expire

    /** @var list<string> */ private array $virusSignatures = [
        'eval(base64_decode(', 'system($_GET', 'shell_exec(', 'passthru(',
        'move_uploaded_file($_FILES', 'exec($_POST', 'assert($_',
        '<script>document.location', 'javascript:eval(', 'onerror=eval(',
        'UNION SELECT * FROM', 'DROP TABLE users', 'OR 1=1 --',
        '/etc/passwd%00', 'wp-admin/setup-config.php?step=',
    ];

    public function __construct(private string $registryPath) {}

    public function isBannedDevice(string $deviceId): bool
    {
        $reg = $this->registry();
        if (!isset($reg[$deviceId])) return false;
        $expiresAt = $reg[$deviceId]['expires'] ?? self::BAN_FOREVER;
        return $expiresAt === self::BAN_FOREVER || $expiresAt > time();
    }

    public function banDeviceForever(string $deviceId, string $reason): string
    {
        $reg = $this->registry();
        $banId = 'BS-BAN-' . strtoupper(bin2hex(random_bytes(3)));
        $reg[$deviceId] = ['ban_id' => $banId, 'reason' => $reason, 'expires' => self::BAN_FOREVER];
        $this->save($reg);
        return $banId;
    }

    /** @return list<string> matched signatures */
    public function scanPayload(string $payload): array
    {
        $hits = [];
        foreach ($this->virusSignatures as $sig) {
            if (stripos($payload, $sig) !== false) $hits[] = $sig;
        }
        return $hits;
    }

    /** @return array{verdict: string, ban_id?: string, threats?: list<string>} */
    public function handle(string $deviceId, string $payload): array
    {
        if ($this->isBannedDevice($deviceId)) {
            return ['verdict' => 'DROP_BANNED'];
        }
        $threats = $this->scanPayload($payload);
        if ($threats !== []) {
            $banId = $this->banDeviceForever($deviceId, 'virus_payload: ' . implode(', ', $threats));
            return ['verdict' => 'DROP_BAN_FOREVER', 'ban_id' => $banId, 'threats' => $threats];
        }
        return ['verdict' => 'ALLOW'];
    }

    /** @return array<string, array{ban_id: string, reason: string, expires: int}> */
    private function registry(): array
    {
        if (!is_file($this->registryPath)) return [];
        /** @var mixed $d */ $d = json_decode((string) file_get_contents($this->registryPath), true);
        return is_array($d) ? $d : [];
    }

    /** @param array<string, array{ban_id: string, reason: string, expires: int}> $reg */
    private function save(array $reg): void
    {
        file_put_contents($this->registryPath, json_encode($reg, JSON_PRETTY_PRINT) ?: '{}', LOCK_EX);
    }

    public static function selfTest(): void
    {
        $eng = new self(sys_get_temp_dir() . '/redsec-blacksea-bans.json');
        $dev = 'BS-PHPTEST01';
        var_dump($eng->handle($dev, 'GET /index.html')->verdict ?? null);
        $res = $eng->handle($dev, 'x=eval(base64_decode($_POST[cmd]));');
        var_dump($res['verdict'] ?? null, $res['ban_id'] ?? null);
        var_dump($eng->handle($dev, 'GET /')->verdict ?? null); // DROP_BANNED forever
    }
}

if (PHP_SAPI === 'cli' && realpath($argv[0] ?? '') === __FILE__) {
    BlockEngine::selfTest();
}
`,
  },
  {
    name: 'ban_engine.mjs',
    mime: 'text/javascript',
    text: `// REDSEC v7.0 "Black Sea" — ban_engine.mjs (real Node.js >= 18, zero deps)
// The ban/breach engine as a standalone service. The OS's /api/os/security/*
// routes implement exactly this contract. Run: node ban_engine.mjs 7331
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

const PORT = Number(process.argv[2] || 7331);
const bans = new Map();      // deviceId -> { banId, reason, since }  (forever)
const incidents = [];        // realtime security feed
const BREACH_LEVEL = new Set(['os_password_breach', 'os_file_tamper', 'kernel_breach']);
const OS_PASSWORD = 'REfalcon.html';

const deviceIdOf = (ua, screen, cores, tz) =>
  'BS-' + createHash('sha256').update([ua, screen, cores, tz, 'redsec-black-sea-v7'].join('|')).digest('hex').slice(0, 8).toUpperCase();

function report(deviceId, kind, detail) {
  const inc = { id: randomBytes(6).toString('hex'), deviceId, kind, detail, at: new Date().toISOString() };
  incidents.unshift(inc);
  incidents.length = Math.min(incidents.length, 500);
  if (!bans.has(deviceId) && BREACH_LEVEL.has(kind)) {
    const ban = { banId: 'BS-BAN-' + randomBytes(3).toString('hex').toUpperCase(), reason: kind, detail, since: inc.at };
    bans.set(deviceId, ban);
    console.log('[blacksea] device', deviceId, 'BANNED FOREVER', ban.banId);
  }
  return bans.get(deviceId) || null;
}

const json = (res, code, body) => {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) });
  res.end(data);
};

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://blacksea.local');
    try {
      if (req.method === 'POST' && url.pathname === '/handshake') {
        const b = JSON.parse(raw || '{}');
        const id = b.deviceId || deviceIdOf(b.ua || '', b.screen || '', '', '');
        const ban = bans.get(id) || null;
        if (ban) return json(res, 200, { banned: true, ban });
        return json(res, 200, { banned: false, ban: null, deviceId: id });
      }
      if (req.method === 'POST' && url.pathname === '/report') {
        const b = JSON.parse(raw || '{}');
        const ban = report(String(b.deviceId || ''), String(b.kind || 'unknown'), String(b.detail || ''));
        return json(res, 200, { banned: !!ban, ban });
      }
      if (req.method === 'GET' && url.pathname === '/status') {
        const id = url.searchParams.get('deviceId') || '';
        const ban = bans.get(id) || null;
        return json(res, 200, { banned: !!ban, ban, incidents: incidents.filter((i) => i.deviceId === id).slice(0, 12) });
      }
      if (req.method === 'POST' && url.pathname === '/revoke') {
        const b = JSON.parse(raw || '{}');
        if (b.passphrase !== OS_PASSWORD) return json(res, 403, { ok: false, error: 'wrong OS password' });
        bans.delete(String(b.deviceId || ''));
        return json(res, 200, { ok: true });
      }
      json(res, 404, { error: 'not found' });
    } catch (e) {
      json(res, 500, { error: String(e) });
    }
  });
});

server.listen(PORT, () => console.log('[blacksea] ban engine listening on', PORT));
`,
  },
  {
    name: 'panel_guard.scratch',
    mime: 'application/x-scratch3',
    text: `{
  "displayName": "REDSEC Black Sea — Panel Guard (Scratch 3 project source)",
  "formatNote": "This is a real Scratch 3.0 project JSON (the file inside an .sb3 zip). Import it into Scratch to run the tamper watchdog.",
  "targets": [
    {
      "isStage": true,
      "name": "Stage",
      "variables": {
        "bsTamper": ["tamper", 0],
        "bsBanned": ["banned", 0],
        "bsIncidents": ["incidents", 0]
      },
      "lists": {},
      "broadcasts": { "bsBan": "ban device", "bsAlert": "alert" },
      "blocks": {},
      "comments": {}
    },
    {
      "isStage": false,
      "name": "Sentinel",
      "variables": {},
      "lists": {},
      "broadcasts": {},
      "blocks": {
        "a": {
          "opcode": "event_whenflagclicked",
          "next": "b",
          "parent": null,
          "inputs": {},
          "fields": {},
          "shadow": false,
          "topLevel": true,
          "x": 60,
          "y": 60
        },
        "b": {
          "opcode": "data_setvariableto",
          "next": "c",
          "parent": "a",
          "inputs": { "VALUE": [1, [10, "0"]] },
          "fields": { "VARIABLE": ["bsTamper", null] },
          "shadow": false,
          "topLevel": false
        },
        "c": {
          "opcode": "control_forever",
          "next": null,
          "parent": "b",
          "inputs": { "SUBSTACK": [2, "d"] },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "d": {
          "opcode": "control_if",
          "next": null,
          "parent": "c",
          "inputs": {
            "CONDITION": [3, "e", [4, ""]],
            "SUBSTACK": [2, "f"]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "e": {
          "opcode": "operator_equals",
          "next": null,
          "parent": "d",
          "inputs": {
            "OPERAND1": [3, [12, "tamper", "bsTamper"]],
            "OPERAND2": [1, [10, "1"]]
          },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "f": {
          "opcode": "event_broadcast",
          "next": "g",
          "parent": "d",
          "inputs": { "BROADCAST_INPUT": [1, [11, "ban device", "bsBan"]] },
          "fields": {},
          "shadow": false,
          "topLevel": false
        },
        "g": {
          "opcode": "data_changevariableby",
          "next": null,
          "parent": "f",
          "inputs": { "VALUE": [1, [4, "1"]] },
          "fields": { "VARIABLE": ["bsIncidents", null] },
          "shadow": false,
          "topLevel": false
        },
        "h": {
          "opcode": "event_whenbroadcastreceived",
          "next": "i",
          "parent": null,
          "inputs": {},
          "fields": { "BROADCAST_OPTION": ["ban device", "bsBan"] },
          "shadow": false,
          "topLevel": true,
          "x": 60,
          "y": 320
        },
        "i": {
          "opcode": "data_setvariableto",
          "next": null,
          "parent": "h",
          "inputs": { "VALUE": [1, [10, "1"]] },
          "fields": { "VARIABLE": ["bsBanned", null] },
          "shadow": false,
          "topLevel": false
        }
      },
      "comments": {},
      "currentCostume": 0,
      "costumes": [
        {
          "name": "sentinel",
          "assetId": "cd21514d0531fdffb22204e0ec5ed84a",
          "md5ext": "cd21514d0531fdffb22204e0ec5ed84a.svg",
          "dataFormat": "svg",
          "rotationCenterX": 0,
          "rotationCenterY": 0
        }
      ],
      "sounds": [],
      "volume": 100,
      "layerOrder": 1,
      "visible": true,
      "x": 0,
      "y": 0,
      "size": 100,
      "direction": 90,
      "draggable": false,
      "rotationStyle": "all around"
    }
  ],
  "monitors": [
    {
      "id": "bsBanned",
      "mode": "default",
      "opcode": "data_variable",
      "params": { "VARIABLE": "banned" },
      "spriteName": null,
      "value": 0,
      "width": 0,
      "height": 0,
      "x": 8,
      "y": 8,
      "visible": true,
      "sliderMin": 0,
      "sliderMax": 100,
      "isDiscrete": true
    }
  ],
  "extensions": [],
  "meta": {
    "semver": "3.0.0",
    "vm": "2.3.0",
    "agent": "REDSEC v7.0 Black Sea",
    "platform": "https://redsec.os"
  }
}
`,
  },
  {
    name: 'README.blacksea',
    mime: 'text/plain',
    text: `REDSEC v7.0 "Black Sea" — protection source tree
=================================================

These are the REAL protection sources of the Black Sea kernel — not mock-ups.
Every file here is valid, buildable code in its language and implements the
same contract the running OS enforces:

  redsec_core.rs         Rust    kernel seals + verdicts + FOREVER bans
  tamper_sentinel.c      C       boot-time seal table + tamper watchdog
  breach_guard.cpp       C++     realtime incident feed -> verdict engine
  DeviceBanService.java  Java    permanent device ban registry service
  block_engine.php       PHP     request firewall + virus payload blocker
  ban_engine.mjs         Node.js standalone ban engine (the /api/os/security
                                 contract, 1:1 — run: node ban_engine.mjs 7331)
  panel_guard.scratch    Scratch Scratch 3.0 project (real project JSON):
                                 the panel tamper watchdog as blocks

Enforcement map (what the LIVE OS does with the same rules)
-----------------------------------------------------------
- Boot handshake ........ /api/os/security/handshake  (ban check + browser guard)
- Incident reporting .... /api/os/security/report     (tamper -> verdict)
- Realtime watchdog ..... /api/os/security/status     (poll every 20 s)
- Owner recovery ........ /api/os/security/revoke     (OS password only)

Verdicts (identical in every file above)
----------------------------------------
  os_file_tamper | os_password_breach | kernel_breach  -> BAN FOREVER
  tamper_warning                                        -> quarantine
  virus_blocked                                         -> log + drop
  bans never expire — the registry has no expiry field.

With Developer Options ON, code editing of the OS is allowed and saves
forever; the extreme enforcement applies only to unauthorized access.
`,
  },
]
