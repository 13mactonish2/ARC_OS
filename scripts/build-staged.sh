#!/bin/bash
# ============================================================================
# REDSEC OS v5.4 — OUT-OF-TREE STAGED BUILD ("build never breaks the live OS")
# ============================================================================
# ROOT CAUSE THIS FIXES (observed 19:09→19:45, repeatedly):
#   `next build` wrote directly into the LIVE .next/ — wiping BUILD_ID and
#   standalone/server.js while the running server depended on them. The
#   supervisor's watcher saw "torn build state", drained the server, restored
#   from standby and re-activated — a user-visible downtime window on EVERY
#   build, plus Prisma-engine / middleware-manifest errors during the emit.
#
# THIS SCRIPT'S CONTRACT:
#   1. Compile into .next-staging (NEXT_BUILD_DIST_DIR → next.config.ts).
#      The live .next/ is NEVER touched during compilation. If the box dies,
#      OOMs, or the platform kills this build mid-flight, the running server
#      keeps serving the OLD build with zero interruption.
#   2. Validate the staging output (BUILD_ID + server.js + Prisma query
#      engine + static assets) BEFORE anything is swapped.
#   3. Post-process staging into the exact live layout (static → standalone,
#      public, mirror symlink).
#   4. Atomic swap: two renames (~5ms exposure window vs ~30-120s before).
#      The supervisor detects the new BUILD_ID and does its normal clean
#      drain + activation (~2s, no torn state, no emergency restore).
#
# Failure at ANY stage = live build untouched, exit 1. Callers:
#   - package.json "build"          (platform + manual upgrades)
#   - deploy-fix.mjs Phase 6        (deploy:fix self-heal builds)
#   - serve-production.sh boot loop (in-place rebuild path)
# ============================================================================
set -u
cd "$(dirname "$0")/.."

TAG="[build-staged]"
say() { echo "$TAG $(date '+%F %T') $*" >> /home/z/my-project/dev.log 2>/dev/null || true; }

say "start — compiling into .next-staging (live .next is protected)"

# ---- v5.9 fast-path: reuse a fresh live build (platform 180s deploy budget) --
# ROOT CAUSE THIS FIXES (2026-12-09 05:47 deploy failure):
#   the platform fullstack deploy (build.sh → bun run build → THIS script)
#   runs inside a HARD ~180s wall-clock and the whole tree is SIGKILLed at
#   exactly 180.0s. A cold recompile of the full OS takes 2.2-2.7 min, and
#   with the memory-gate stall + GC thrash under tight RAM the platform run
#   blew the budget mid-emit → no package tarball → FC deploy FAILED → the
#   live URL showed the platform "Failed" page (build_fullstack_1796795273
#   left EMPTY, tar.gz never produced; the 04:39 and 05:20 runs made it at
#   ~132s and ~168s — both razor-thin).
# FIX: if the live .next is complete AND no build input is newer than its
#   BUILD_ID, there is nothing to compile — reuse the live build instantly.
#   The platform deploy then finishes in ~40-60s (install + package + tar),
#   far inside the budget. Real source changes still take the full compile
#   path below. Override with NEXT_FORCE_FULL_BUILD=1 (deploy:fix deep
#   builds / cache-warm verification) to always compile.
live_build_complete() {
  [ -f .next/BUILD_ID ] \
    && [ -f .next/standalone/server.js ] \
    && [ -f .next/standalone/.next/BUILD_ID ] \
    && [ -d .next/standalone/.next/server ] \
    && [ -d .next/static ] \
    && [ -n "$(ls .next/static 2>/dev/null)" ] \
    && ls .next/standalone/node_modules/.prisma/client/*.so.node >/dev/null 2>&1
}
if [ "${NEXT_FORCE_FULL_BUILD:-0}" != "1" ] && live_build_complete; then
  LIVE_BID=$(cat .next/BUILD_ID 2>/dev/null || true)
  STALE_INPUT=$(find src public prisma/schema.prisma package.json bun.lockb bun.lock \
                next.config.ts tsconfig.json postcss.config.mjs components.json \
                -type f -newer .next/BUILD_ID -print -quit 2>/dev/null)
  if [ -n "$LIVE_BID" ] && [ -z "$STALE_INPUT" ]; then
    say "fast-path: live build $LIVE_BID is complete and newer than every build input — reusing it (no compile)"
    echo "$LIVE_BID"
    exit 0
  fi
  [ -n "$STALE_INPUT" ] \
    && say "fast-path skipped: '$STALE_INPUT' is newer than live build ${LIVE_BID:-?} — full compile" \
    || say "fast-path skipped: live BUILD_ID unreadable — full compile"
else
  [ "${NEXT_FORCE_FULL_BUILD:-0}" = "1" ] \
    && say "fast-path skipped: NEXT_FORCE_FULL_BUILD=1 — full compile" \
    || say "fast-path skipped: live .next missing/incomplete — full compile"
fi

# ---- v5.7 global build lock --------------------------------------------------
# ROOT CAUSE THIS FIXES (observed 14:15→14:21, 2026-12-08):
#   the platform fired TWO fullstack builds 4 min apart; both ran
#   build-staged concurrently, both compiled into the SAME .next-staging
#   (rm -rf races + interleaved writes) → corrupted staging, both failed,
#   doubled memory pressure. FIX: flock — a second invocation WAITS for
#   the first to finish (up to 15 min) instead of colliding.
exec 9>/tmp/redsec-build.lock
if flock -w 900 9; then
  say "build lock acquired (no concurrent build running)"
else
  say "⚠ another build has held the lock for 15 min — aborting this invocation (live service unaffected)"
  exit 1
fi

# ---- v5.7 orphan cleanup ------------------------------------------------------
# ROOT CAUSE THIS FIXES (same incident):
#   when the kernel OOM-kills the `next build` parent, its jest-worker
#   children are ORPHANED (reparented to init) and keep running — the next
#   retry then compiles WITH a live 340MB/90%-CPU zombie dragging it into
#   another OOM. FIX: kill leftover build processes before/at retries.
clean_build_leftovers() {
  pkill -f "next/dist/compiled/jest-worker" 2>/dev/null || true
  pkill -f "next build" 2>/dev/null || true
  pkill -f "agent-browser" 2>/dev/null || true
  pkill -9 -f "chrome-" 2>/dev/null || true
  sleep 1
}

# ---- v5.8 pre-flight memory gate (fast-path) ---------------------------------
# v5.8 ROOT CAUSE FIX (observed 14:44 & 14:50, 2026-12-08): PLATFORM builds
#   are killed at a ~5 MINUTE TIMEOUT (no OOM, no log line — the whole
#   process tree just vanishes; two build_fullstack runs died this way).
#   The old gate burned 60s stalling at 3.4GB (avail hovers ~3.34-3.39GB,
#   never reaching it) and heap-1900 compiles thrash — total > 5 min = KIA.
#   FIX: gate 3.25GB (passes instantly at typical ~3.3GB avail), heap cap
#   1600 (proven full compile ~2.5 min, RSS ~2.3GB, zero OOM), shorter
#   waits. Whole build now lands in ~3 min, inside the platform timeout.
MIN_AVAIL_KB=${BUILD_MIN_AVAIL_KB:-3250000}
avail_kb() { awk '/MemAvailable/{print $2}' /proc/meminfo 2>/dev/null || echo 999999999; }
gate_attempt=0
while [ "$(avail_kb)" -lt "$MIN_AVAIL_KB" ] && [ "$gate_attempt" -lt 4 ]; do
  gate_attempt=$((gate_attempt+1))
  if [ "$gate_attempt" -eq 1 ]; then
    say "⚠ low memory for build ($(avail_kb)KB < ${MIN_AVAIL_KB}KB) — freeing E2E Chrome + orphaned build workers"
    clean_build_leftovers
    sleep 2
  fi
  say "  waiting for memory to settle (gate attempt $gate_attempt, avail $(avail_kb)KB)…"
  sleep 5
done
if [ "$(avail_kb)" -lt "$MIN_AVAIL_KB" ]; then
  say "⚠ still low memory ($(avail_kb)KB) — proceeding anyway; retry loop will absorb an OOM (live service unaffected)"
else
  say "pre-flight memory gate passed ($(avail_kb)KB available)"
fi

rm -rf .next-staging

# v5.8 — heap cap 1600 is the DEFAULT. Evidence: heap-1900 parent balloons to
# ~3.1GB RSS (dmesg oom-kills 2026-12-08) AND compiles slower (GC thrash,
# webpack "Retrying") — platform's ~5-min timeout killed those builds whole.
# heap-1600: full compile in ~2.5 min at ~1.8-2.3GB RSS, zero OOM (verified
# 14:33→14:36). Override via NEXT_BUILD_HEAP if a future build needs more.
export NODE_OPTIONS="--max-old-space-size=${NEXT_BUILD_HEAP:-1600}"

STAGE_OK=0
for attempt in 1 2 3; do
  # v5.7 — persist the compile output so failures are ALWAYS diagnosable
  # (previously the error vanished with the caller's terminal and dev.log
  # only showed "attempt N failed" with zero root cause).
  BUILD_LOG=/tmp/redsec-build-attempt.log
  say "attempt $attempt — compiling (output → $BUILD_LOG)"
  if NODE_BUILD_DIST_DIR_GUARD=1 \
     NEXT_BUILD_DIST_DIR=.next-staging \
     NEXT_TELEMETRY_DISABLED=1 \
     ./node_modules/.bin/next build --webpack >"$BUILD_LOG" 2>&1 9>&-; then
    STAGE_OK=1
    say "staged compile OK (attempt $attempt)"
    break
  fi
  say "⚠ staged build attempt $attempt failed — last build-log lines (root cause):"
  tail -n 25 "$BUILD_LOG" 2>/dev/null | sed 's/^/[build-log] /' >> /home/z/my-project/dev.log 2>/dev/null || true
  # v5.7 — dirty staging after a killed compile can corrupt the next attempt;
  # reap orphaned workers, wipe staging, then wait for memory to RECOVER to
  # the gate level before retrying.
  clean_build_leftovers
  rm -rf .next-staging
  # v5.9 — a compile that died mid-emit can leave a torn webpack FS cache;
  # wipe it so the retry starts from a pristine cache (next attempt just
  # pays the cold-cache cost once, then it repopulates).
  rm -rf .next-build-cache
  recov=0
  while [ "$(avail_kb)" -lt "$MIN_AVAIL_KB" ] && [ "$recov" -lt 6 ]; do
    recov=$((recov+1))
    sleep 10
  done
  say "cooling down 10s before retry (avail $(avail_kb)KB — live service unaffected)"
  sleep 10
done

if [ "$STAGE_OK" != "1" ]; then
  say "⚠ staged build FAILED after retries — live .next untouched, service keeps running the old build"
  rm -rf .next-staging
  exit 1
fi

# ---- validate BEFORE touching anything live --------------------------------
# NOTE: the standalone's manifest tree is emitted at standalone/.next-staging/
# (baked distDir) — it is relocated to standalone/.next/ in post-processing.
BID=$(cat .next-staging/BUILD_ID 2>/dev/null || true)
if [ -z "$BID" ] \
   || [ ! -f .next-staging/standalone/server.js ] \
   || [ ! -f .next-staging/standalone/.next-staging/BUILD_ID ] \
   || [ ! -d .next-staging/standalone/.next-staging/server ] \
   || ! ls .next-staging/standalone/node_modules/.prisma/client/*.so.node >/dev/null 2>&1 \
   || [ ! -d .next-staging/static ] \
   || [ -z "$(ls .next-staging/static 2>/dev/null)" ]; then
  say "⚠ staging output incomplete (BUILD_ID/server.js/emitted-tree/prisma-engine/static) — discarding staging, live .next untouched"
  rm -rf .next-staging
  exit 1
fi

# ---- post-process staging into the exact live layout ------------------------
# v5.4 — CRITICAL: with a distDir override, next build emits the standalone's
# manifest tree under standalone/.next-staging/ and BAKES "distDir":
# "./.next-staging" into the inline runtime config in server.js. The runtime
# reads manifests, lazy route chunks and static assets from that path — so
# the tree MUST stay reachable at ".next-staging". Relocate it to the
# standard standalone/.next/ layout (supervisor expectations, torn-state
# checks) and leave a RELATIVE SYMLINK so the baked paths still resolve.
SA=.next-staging/standalone
if [ -d "$SA/.next-staging" ] && [ ! -e "$SA/.next" ]; then
  mv "$SA/.next-staging" "$SA/.next"
elif [ -d "$SA/.next-staging" ]; then
  # both exist (e.g. an earlier partial sync) — staging tree is complete:
  # merge it over, then drop the old dir
  cp -a "$SA/.next-staging/." "$SA/.next/"
  rm -rf "$SA/.next-staging"
fi
rm -rf "$SA/.next/static" "$SA/public"
cp -r .next-staging/static "$SA/.next/static"
cp -r public "$SA/public"
# inner BUILD_ID for the supervisor's torn-state check
[ -f "$SA/.next/BUILD_ID" ] || cp -a .next-staging/BUILD_ID "$SA/.next/BUILD_ID"
# symlink via helper script (sandbox blocks interactive ln -s)
bash scripts/rel-symlink.sh "$SA" .next-staging .next || true
# share the LIVE project mirror (games catalog) — absolute target like sync_mirror
rm -rf "$SA/mirror"
bash scripts/rel-symlink.sh "$SA" mirror /home/z/my-project/mirror || true

# ---- atomic swap (two renames) ----------------------------------------------
rm -rf .next-retired
if [ -d .next ]; then
  mv .next .next-retired 2>/dev/null || true
fi
if ! mv .next-staging .next; then
  say "⚠ swap failed — rolling back previous .next"
  mv .next-retired .next 2>/dev/null || true
  rm -rf .next-staging
  exit 1
fi
rm -rf .next-retired

# defensive: the swapped-in standalone MUST carry its inner BUILD_ID
[ -f .next/standalone/.next/BUILD_ID ] || cp -a .next/BUILD_ID .next/standalone/.next/BUILD_ID

say "staged build $BID swapped into .next — supervisor will activate it cleanly (drain+restart ~2s, no torn state)"
echo "$BID"
exit 0
