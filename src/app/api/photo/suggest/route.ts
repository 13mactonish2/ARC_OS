// REDSEC 8.0 — Enna E/Dtor Photo AI: Magic suggestion engine.
// POST { image: dataUrl } → { look, caption, tune }
// The vision model studies the photo and returns ONE curated look (from the
// editor's own LOOKS list) plus an optional tune nudge (clamp-safe -100..100)
// and a one-line caption explaining the choice. Enna applies everything
// locally through opTune / opDetails / applyLookCanvas — pixels never leave
// the editor unguarded: everything comes back as JSON the engine clamps.
import { NextRequest, NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const maxDuration = 120

/* the LOOKS list the editor renders as one-tap chips (must stay in sync
   with src/lib/os/photon.ts LOOKS ids) */
const LOOK_IDS = [
  'auto', 'portrait', 'smooth', 'detail', 'pop', 'drama',
  'silhouette', 'moody', 'vivid', 'golden', 'mono', 'faded',
] as const

/* knobs opTune / opDetails accept, all -100..100 */
const TUNE_KEYS = [
  'brightness', 'contrast', 'saturation', 'ambiance', 'highlights',
  'shadows', 'warmth', 'structure', 'sharpening',
] as const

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
    const body = (await req.json()) as { image?: string }
    const dataUrl = String(body.image || '')
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,/.test(dataUrl)) {
      return NextResponse.json({ error: 'image must be a base64 data URL' }, { status: 400 })
    }
    /* ~5 MB binary ceiling — the client downscales to ≤768px before sending */
    if (dataUrl.length > 6_500_000) {
      return NextResponse.json({ error: 'image too large — downscale first' }, { status: 413 })
    }
    const zai = await getZAI()

    const system =
      'You are the Magic AI of a professional photo editor. Study the photo and respond with STRICT JSON only — no markdown fences, no prose outside the JSON object. Shape: {"look":"<one id>","tune":{...},"caption":"one short sentence"}. For "look" pick EXACTLY one id from this list that best fits the photo mood: ' +
      LOOK_IDS.join(', ') +
      '. "tune" may include at most these numeric keys, each -100..100, only when the photo truly needs them (omit keys that are fine): brightness, contrast, saturation, ambiance, highlights, shadows, warmth, structure, sharpening. Keep tune values modest (rarely beyond ±40). The "caption" explains your choice in plain English, max 120 chars, no emoji.'

    const completion = await zai.chat.completions.createVision({
      messages: [
        { role: 'assistant', content: system },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Pick the best look and tuning for this photo and return the JSON suggestion.' },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    })

    const raw = String(completion?.choices?.[0]?.message?.content ?? '').trim()
    if (!raw) throw new Error('empty reply from the vision model')

    /* extract the JSON object even if the model wrapped it in prose/fences */
    const m = raw.match(/\{[\s\S]*\}/)
    if (!m) throw new Error('model returned no JSON suggestion')
    const parsed = JSON.parse(m[0]) as Record<string, unknown>

    const lookRaw = String(parsed.look || '').toLowerCase()
    const look = (LOOK_IDS as readonly string[]).includes(lookRaw) ? lookRaw : 'auto'

    const tune: Record<string, number> = {}
    const pt = (parsed.tune || {}) as Record<string, unknown>
    for (const k of TUNE_KEYS) {
      const v = Number(pt[k])
      if (Number.isFinite(v) && Math.abs(v) > 0.5) {
        tune[k] = Math.round(Math.max(-100, Math.min(100, v)))
      }
    }
    const caption = String(parsed.caption || '').slice(0, 160)

    return NextResponse.json({ look, tune, caption })
  } catch (err) {
    console.error('photo suggest route error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Magic suggestion failed' },
      { status: 500 },
    )
  }
}
