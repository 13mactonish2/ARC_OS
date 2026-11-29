// REDSEC 8.0 — Enna E/Dtor Photo AI: vision-model photo understanding.
// POST { image: dataUrl, mode: 'enhance' | 'describe' }
//   · enhance  → the VLM reads the photo and returns clamp-safe edit
//     parameters (tune + details knobs) that Enna applies locally, plus a
//     one-line note explaining the reasoning. The pixels never leave the
//     editor unguarded: everything comes back as JSON the engine clamps.
//   · describe → a short natural-language read of the photo, shown in the
//     Photo AI panel (accessibility + captioning).
import { NextRequest, NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const maxDuration = 120

/* knobs Enna's opTune / opDetails accept, all -100..100 */
const ENHANCE_KEYS = [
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
    const body = (await req.json()) as { image?: string; mode?: string }
    const dataUrl = String(body.image || '')
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,/.test(dataUrl)) {
      return NextResponse.json({ error: 'image must be a base64 data URL' }, { status: 400 })
    }
    /* ~5 MB binary ceiling — the client downscales to ≤768px before sending */
    if (dataUrl.length > 6_500_000) {
      return NextResponse.json({ error: 'image too large — downscale first' }, { status: 413 })
    }
    const mode = body.mode === 'describe' ? 'describe' : 'enhance'
    const zai = await getZAI()

    const system =
      mode === 'enhance'
        ? 'You are the Photo AI of a professional photo editor. Study the photo and respond with STRICT JSON only — no markdown fences, no prose outside the JSON object. Shape: {"brightness":-100..100,"contrast":-100..100,"saturation":-100..100,"ambiance":-100..100,"highlights":-100..100,"shadows":-100..100,"warmth":-100..100,"structure":-100..100,"sharpening":0..100,"note":"one short sentence describing what you fixed"}. Only include keys the photo actually needs (omit a key or use 0 for neutral). Keep every value modest: real photos rarely need more than ±40. The "note" must be in plain English, max 140 chars.'
        : 'You are the Photo AI of a professional photo editor. Describe the photo in 2-3 short plain sentences: main subject, setting/light, and one notable color or mood detail. No markdown, no bullet points, no emoji.'

    const completion = await zai.chat.completions.createVision({
      messages: [
        { role: 'assistant', content: system },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: mode === 'enhance' ? 'Analyze this photo and return the JSON enhancement parameters.' : 'Describe this photo briefly.',
            },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    })

    const raw = String(completion?.choices?.[0]?.message?.content ?? '').trim()
    if (!raw) throw new Error('empty reply from the vision model')

    if (mode === 'describe') {
      return NextResponse.json({ description: raw.slice(0, 600) })
    }

    /* extract the JSON object even if the model wrapped it in prose/fences */
    const m = raw.match(/\{[\s\S]*\}/)
    if (!m) throw new Error('model returned no JSON parameters')
    const parsed = JSON.parse(m[0]) as Record<string, unknown>

    const params: Record<string, number> = {}
    for (const k of ENHANCE_KEYS) {
      const v = Number(parsed[k])
      if (Number.isFinite(v) && Math.abs(v) > 0.5) {
        params[k] = Math.round(Math.max(-100, Math.min(100, v)))
      }
    }
    if (params.sharpening !== undefined) params.sharpening = Math.max(0, Math.min(100, params.sharpening))
    const note = String(parsed.note || '').slice(0, 200)
    if (Object.keys(params).length === 0) {
      return NextResponse.json({ params: {}, note: note || 'Photo already looks balanced — no changes suggested.' })
    }
    return NextResponse.json({ params, note })
  } catch (err) {
    console.error('photo ai route error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Photo AI failed' },
      { status: 500 },
    )
  }
}
