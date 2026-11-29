// REDSEC 8.0 — Enna E/Dtor Photo AI: text-to-image texture generation.
// POST { prompt: string, size?: string } → { image: dataUrl }
// Generated art becomes Double-Exposure overlays or brand-new layers
// inside the editor — backgrounds, skies, textures, light leaks.
import { NextRequest, NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const maxDuration = 300

const SIZES = ['1024x1024', '768x1344', '864x1152', '1344x768', '1152x864', '1440x720', '720x1440'] as const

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
    const body = (await req.json()) as { prompt?: string; size?: string }
    const prompt = String(body.prompt || '').trim()
    if (!prompt) {
      return NextResponse.json({ error: 'prompt required' }, { status: 400 })
    }
    const size = (SIZES as readonly string[]).includes(String(body.size)) ? String(body.size) : '1344x768'

    const zai = await getZAI()
    const res = await zai.images.generations.create({
      prompt: prompt.slice(0, 900),
      size: size as (typeof SIZES)[number],
    })
    const b64 = res?.data?.[0]?.base64
    if (!b64) throw new Error('image generation returned no data')

    return NextResponse.json({ image: `data:image/png;base64,${b64}`, size })
  } catch (err) {
    console.error('photo generate route error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'image generation failed' },
      { status: 500 },
    )
  }
}
