// REDSEC OS — server update channel (auto-deploy discovery).
// GET  ?deviceBuild=7.0.2400
//   → runs the auto-deploy engine (any OS modification on the server is
//     deployed AUTOMATICALLY here, without errors) and returns the latest
//     deployment + whether this device is up to date.
// POST { deviceBuild }
//   → apply acknowledgement from a device; returns the confirmed build so the
//     client can persist it. The server records the ack in its security log.
import { NextRequest, NextResponse } from 'next/server'
import { runAutoDeploy } from '@/lib/os/autodeploy'
import { REDSEC } from '@/lib/os/redsec'
import { clientKey, rateLimit, tooMany, logSec } from '@/lib/server/security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function cleanBuild(v: unknown): string {
  return typeof v === 'string' ? v.replace(/[^0-9A-Za-z.\-]/g, '').slice(0, 40) : ''
}

export async function GET(req: NextRequest) {
  const gate = rateLimit(clientKey(req, 'os-updates'), 60, 60_000)
  if (!gate.ok) return tooMany(gate.retryAfter)

  const deviceBuild = cleanBuild(new URL(req.url).searchParams.get('deviceBuild')) || REDSEC.build
  const res = await runAutoDeploy()

  if (!res.deployment) {
    /* degraded (scan/db hiccup) — report the running build so the OS keeps working */
    return NextResponse.json({
      ok: true,
      degraded: true,
      error: res.error || '',
      build: REDSEC.build,
      dimension: 'os',
      note: '',
      features: [],
      deployedAt: new Date().toISOString(),
      upToDate: true,
    })
  }

  const dep = res.deployment
  return NextResponse.json({
    ok: true,
    degraded: false,
    build: dep.build,
    dimension: dep.dimension,
    note: dep.note,
    features: dep.features,
    deployedAt: dep.deployedAt,
    upToDate: deviceBuild === dep.build,
  })
}

export async function POST(req: NextRequest) {
  const gate = rateLimit(clientKey(req, 'os-updates-apply'), 30, 60_000)
  if (!gate.ok) return tooMany(gate.retryAfter)

  let body: { deviceBuild?: string } = {}
  try {
    body = (await req.json()) as { deviceBuild?: string }
  } catch {
    /* empty body allowed */
  }
  const deviceBuild = cleanBuild(body.deviceBuild) || REDSEC.build

  const res = await runAutoDeploy()
  const dep = res.deployment
  if (dep && deviceBuild === dep.build) {
    logSec('allow', 'os', `device applied server update ${dep.build} (${dep.dimension}) — fleet is current`)
  }
  return NextResponse.json({
    ok: true,
    applied: !!dep && deviceBuild === dep.build,
    build: dep ? dep.build : REDSEC.build,
    features: dep ? dep.features : [],
  })
}
