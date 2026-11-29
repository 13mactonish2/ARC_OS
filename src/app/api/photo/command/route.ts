// REDSEC 8.0 — Enna E/Dtor AI Studio: conversational photo editing planner.
// POST { image: dataUrl, prompt: string }
// Flow, exactly as designed: the vision model FIRST reads the photo, THEN
// parses the user's typed customization request ("make it warm and crop
// square", "blur the background and boost the colors") and returns a
// clamp-safe plan of whitelisted ops that Enna applies locally through the
// same engine every manual tool uses. Pixels never leave the editor
// unguarded: everything comes back as JSON the engine clamps.
import { NextRequest, NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const maxDuration = 120

/* clamp helper: number | default, coerced into [min, max] */
function clampNum(v: unknown, d: number, min: number, max: number): number {
  const n = Number(v)
  if (!Number.isFinite(n)) return d
  return Math.round(Math.max(min, Math.min(max, n)))
}
function clampF(v: unknown, d: number, min: number, max: number): number {
  const n = Number(v)
  if (!Number.isFinite(n)) return d
  return Math.max(min, Math.min(max, n))
}

/* per-op numeric parameter ranges Enna accepts (server-side whitelist) */
const NUM_RANGES: Record<string, Record<string, [number, number]>> = {
  tune: {
    brightness: [-100, 100], contrast: [-100, 100], saturation: [-100, 100],
    ambiance: [-100, 100], highlights: [-100, 100], shadows: [-100, 100], warmth: [-100, 100],
  },
  details: { structure: [-100, 100], sharpening: [0, 100] },
  curves: { sh: [-100, 100], mid: [-100, 100], hi: [-100, 100], ch: [0, 3] },
  whitebalance: { temp: [-100, 100], tint: [-100, 100] },
  tonalcontrast: { highlights: [-100, 100], midtones: [-100, 100], shadows: [-100, 100] },
  vignette: { strength: [0, 100] },
  glow: { glow: [0, 100], saturation: [-100, 100] },
  lensblur: { blur: [0, 100], fx: [0, 100], fy: [0, 100], fr: [5, 100] },
  hdr: { strength: [0, 100], brightness: [-100, 100], saturation: [-100, 100] },
  bw: { preset: [0, 5] },
  noir: { filter: [0, 4], strength: [0, 100], grain: [0, 100], vignette: [0, 100] },
  vintage: { style: [0, 11], strength: [0, 100], grain: [-1, 100], brightness: [-100, 100], saturation: [-100, 100], vignette: [-1, 100] },
  portrait: { smooth: [0, 100], clarity: [0, 60] },
  tiltshift: { blur: [0, 100], fy: [0, 100], band: [5, 100], boost: [0, 100] },
  autolevels: { strength: [0, 100] },
  crop: {}, rotate: {}, flip: {}, frame: { style: [0, 7], width: [8, 220] },
}

/* discrete params validated as enums */
const CROP_ASPECTS = ['free', '1:1', '4:3', '3:2', '16:9', '9:16', '3:4']
const CROP_ANCHORS = ['center', 'top', 'bottom', 'left', 'right']
const FLIP_AXES = ['h', 'v']

let zaiPromise: Promise<Awaited<ReturnType<typeof import('z-ai-web-dev-sdk').default.create>>> | null = null
async function getZAI() {
  if (!zaiPromise) {
    const ZAI = (await import('z-ai-web-dev-sdk')).default
    zaiPromise = ZAI.create()
  }
  return zaiPromise
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { image?: string; prompt?: string }
    const dataUrl = String(body.image || '')
    const prompt = String(body.prompt || '').trim().slice(0, 500)
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,/.test(dataUrl)) {
      return NextResponse.json({ error: 'image must be a base64 data URL' }, { status: 400 })
    }
    if (dataUrl.length > 6_500_000) {
      return NextResponse.json({ error: 'image too large — downscale first' }, { status: 413 })
    }
    if (!prompt) {
      return NextResponse.json({ error: 'prompt required — type the edit you want' }, { status: 400 })
    }
    const zai = await getZAI()

    const system =
      'You are the AI Studio of a professional photo editor. You FIRST study the photo, THEN read the user\'s typed customization request and translate it into a short plan of concrete edit steps. ' +
      'Respond with STRICT JSON only — no markdown fences, no prose outside the JSON object. Shape: {"analysis":"1-2 sentences: what you see in the photo (subject, light, colors)","plan":"1 sentence: what you will do to fulfill the request","steps":[{"op":"<id>","params":{...}}]}. ' +
      'Allowed ops and params (ALL numeric values are integers inside the given range; omit params that stay neutral):\n' +
      '- tune: brightness, contrast, saturation, ambiance, highlights, shadows, warmth (each -100..100)\n' +
      '- details: structure (-100..100), sharpening (0..100)\n' +
      '- curves: sh, mid, hi (-100..100), ch (0=all,1=red,2=green,3=blue)\n' +
      '- whitebalance: temp, tint (-100..100)\n' +
      '- tonalcontrast: highlights, midtones, shadows (-100..100)\n' +
      '- vignette: strength (0..100)\n' +
      '- glow: glow (0..100), saturation (-100..100)\n' +
      '- lensblur: blur (0..100), fx, fy focus point percent (0..100), fr focus radius (5..100)\n' +
      '- hdr: strength (0..100), brightness, saturation (-100..100)\n' +
      '- bw: preset (0..5)\n' +
      '- noir: filter (0..4), strength (0..100), grain (0..100), vignette (0..100)\n' +
      '- vintage: style (0..11), strength (0..100), optional grain, brightness, saturation, vignette\n' +
      '- portrait: smooth (0..100), clarity (0..60)\n' +
      '- tiltshift: blur (0..100), fy horizon percent (0..100), band (5..100), boost (0..100)\n' +
      '- autolevels: strength (0..100)\n' +
      '- crop: aspect ("1:1","4:3","3:2","16:9","9:16","3:4"), anchor ("center","top","bottom","left","right") — only when the user asks for cropping/aspect\n' +
      '- rotate: deg (-180..180) — only when the user asks for rotation\n' +
      '- flip: axis ("h" or "v") — only when the user asks for mirroring\n' +
      '- frame: style (0..7), width (8..220) — only when the user asks for a border/frame\n' +
      'Rules: maximum 5 steps; keep values modest (rarely beyond ±45); combine ops sensibly (e.g. crop only once); if the request is vague or creative ("make it better", "movie vibe"), choose the steps that best flatter THIS photo; if the photo already fulfills the request, return an empty steps array and say so in "plan". No emoji anywhere.'

    const completion = await zai.chat.completions.createVision({
      messages: [
        { role: 'assistant', content: system },
        {
          role: 'user',
          content: [
            { type: 'text', text: `My photo is attached. Study it first, then apply this customization request: "${prompt}"` },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    })

    const raw = String(completion?.choices?.[0]?.message?.content ?? '').trim()
    if (!raw) throw new Error('empty reply from the vision model')

    /* extract the JSON object even if the model wrapped it in prose/fences */
    const m = raw.match(/\{[\s\S]*\}/)
    if (!m) throw new Error('model returned no edit plan')
    const parsed = JSON.parse(m[0]) as {
      analysis?: unknown; plan?: unknown; steps?: unknown
    }

    const analysis = String(parsed.analysis || '').slice(0, 400)
    const plan = String(parsed.plan || '').slice(0, 300)

    /* whitelist + clamp every step; cap at 5; later duplicate ops win */
    const rawSteps = Array.isArray(parsed.steps) ? (parsed.steps as Array<Record<string, unknown>>) : []
    const byOp = new Map<string, Record<string, unknown>>()
    for (const s of rawSteps.slice(0, 12)) {
      const op = String(s?.op || '').toLowerCase()
      if (!(op in NUM_RANGES)) continue
      byOp.set(op, (s?.params || {}) as Record<string, unknown>)
    }

    const steps: Array<{ op: string; params: Record<string, number | string> }> = []
    for (const [op, rp] of byOp) {
      const ranges = NUM_RANGES[op]
      const out: Record<string, number | string> = {}
      for (const [k, [min, max]] of Object.entries(ranges)) {
        const v = (rp as Record<string, unknown>)[k]
        if (v === undefined || v === null || v === '') continue
        const n = Number(v)
        if (!Number.isFinite(n)) continue
        out[k] = Number.isInteger(min) ? clampNum(n, 0, min, max) : clampF(n, 0, min, max)
      }
      if (op === 'crop') {
        const aspect = String((rp as Record<string, unknown>).aspect || 'free').toLowerCase()
        const anchor = String((rp as Record<string, unknown>).anchor || 'center').toLowerCase()
        out.aspect = (CROP_ASPECTS as string[]).includes(aspect) ? aspect : 'free'
        out.anchor = (CROP_ANCHORS as string[]).includes(anchor) ? anchor : 'center'
        if (out.aspect === 'free') continue
      }
      if (op === 'rotate') {
        const deg = clampNum((rp as Record<string, unknown>).deg, 0, -180, 180)
        if (Math.abs(deg) < 1) continue
        out.deg = deg
      }
      if (op === 'flip') {
        const axis = String((rp as Record<string, unknown>).axis || 'h').toLowerCase()
        out.axis = (FLIP_AXES as string[]).includes(axis) ? axis : 'h'
      }
      if (op === 'tune' || op === 'details' || op === 'glow' || op === 'hdr' || op === 'noir' || op === 'vintage' || op === 'tiltshift' || op === 'whitebalance' || op === 'tonalcontrast' || op === 'curves') {
        /* drop all-neutral steps so the client never applies no-ops */
        const vals = Object.values(out).filter((v) => typeof v === 'number' && Math.abs(v) >= 1)
        if (vals.length === 0) continue
      }
      if (Object.keys(out).length === 0) continue
      steps.push({ op, params: out })
      if (steps.length >= 5) break
    }

    if (steps.length === 0) {
      return NextResponse.json({
        analysis, plan: plan || 'The photo already fulfills the request — no edits needed.',
        steps: [], note: 'No changes suggested.',
      })
    }
    return NextResponse.json({ analysis, plan, steps })
  } catch (err) {
    console.error('photo command route error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'AI Studio failed' },
      { status: 500 },
    )
  }
}
