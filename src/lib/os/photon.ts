// ============================================================================
// photon.ts — Enna E/Dtor "Photo Lab" pixel engine
// ============================================================================
// A complete in-browser pro photo-editing engine that mirrors the classic
// mobile darkroom workflow: tune / details / curves / white balance / tonal
// contrast / crop / rotate / perspective / expand / heal / selective control
// points / adjust brushes / vignette / text / frames / lens blur / glamour
// glow / HDR / grunge / B&W / noir / vintage / double exposure / portrait.
//
// Everything is real math on typed arrays + canvas transforms — no external
// services. Color ops take/return ImageData; geometry ops take/return canvas.
// All ops are designed to run on a downscaled proxy for live preview and at
// full resolution on apply.
// ============================================================================

/* ---------------------------------------------------------------- helpers */

export function clamp8(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v
}

export function lumOf(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

function ctxOf(c: HTMLCanvasElement): CanvasRenderingContext2D {
  return c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D
}

export function canvasFromImageData(img: ImageData): HTMLCanvasElement {
  const c = makeCanvas(img.width, img.height)
  ctxOf(c).putImageData(img, 0, 0)
  return c
}

export function imageDataOf(c: HTMLCanvasElement): ImageData {
  return ctxOf(c).getImageData(0, 0, c.width, c.height)
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a || 1)))
  return t * t * (3 - 2 * t)
}

/** Fast smooth blur via high-quality downscale/upscale (+ ctx.filter for tiny radii). */
export function blurCanvas(src: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  const out = makeCanvas(src.width, src.height)
  const x = ctxOf(out)
  const r = Math.max(0.5, radius)
  if (r <= 4) {
    x.filter = `blur(${r}px)`
    x.drawImage(src, 0, 0)
    x.filter = 'none'
    return out
  }
  const f = Math.min(10, Math.max(2, Math.round(r / 2.2)))
  const sw = Math.max(1, Math.round(src.width / f))
  const sh = Math.max(1, Math.round(src.height / f))
  const small = makeCanvas(sw, sh)
  const sx = ctxOf(small)
  sx.imageSmoothingEnabled = true
  sx.imageSmoothingQuality = 'high'
  sx.drawImage(src, 0, 0, sw, sh)
  x.imageSmoothingEnabled = true
  x.imageSmoothingQuality = 'high'
  x.drawImage(small, 0, 0, sw, sh, 0, 0, src.width, src.height)
  return out
}

function blurredLuma(img: ImageData, radius: number): Float32Array {
  const blurred = imageDataOf(blurCanvas(canvasFromImageData(img), radius))
  const d = blurred.data
  const n = img.width * img.height
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = lumOf(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])
  return out
}

function drawScaled(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  const c = makeCanvas(w, h)
  const x = ctxOf(c)
  x.imageSmoothingEnabled = true
  x.imageSmoothingQuality = 'high'
  x.drawImage(src, 0, 0, w, h)
  return c
}

function roundedRectPath(x: CanvasRenderingContext2D, rx: number, ry: number, rw: number, rh: number, r: number) {
  const rr = Math.min(r, rw / 2, rh / 2)
  x.beginPath()
  x.moveTo(rx + rr, ry)
  x.lineTo(rx + rw - rr, ry)
  x.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rr)
  x.lineTo(rx + rw, ry + rh - rr)
  x.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rr, ry + rh)
  x.lineTo(rx + rr, ry + rh)
  x.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rr)
  x.lineTo(rx, ry + rr)
  x.quadraticCurveTo(rx, ry, rx + rr, ry)
  x.closePath()
}

/* ------------------------------------------------------------ tune image */

export interface TuneP {
  brightness?: number // -100..100
  contrast?: number // -100..100
  saturation?: number // -100..100
  ambiance?: number // -100..100 adaptive midtone contrast
  highlights?: number // -100..100
  shadows?: number // -100..100
  warmth?: number // -100..100
}

export function opTune(img: ImageData, p: TuneP): ImageData {
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  const bright = (p.brightness ?? 0) * 1.28
  const contrast = (p.contrast ?? 0) / 100
  const sat = (p.saturation ?? 0) / 100
  const amb = (p.ambiance ?? 0) / 100
  const hi = (p.highlights ?? 0) / 100
  const sh = (p.shadows ?? 0) / 100
  const warm = (p.warmth ?? 0) * 0.55
  const base = amb !== 0 ? blurredLuma(img, Math.max(6, Math.round(Math.min(img.width, img.height) / 48))) : null
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i]
    let g = d[i + 1]
    let b = d[i + 2]
    if (bright !== 0) { r += bright; g += bright; b += bright }
    if (contrast !== 0) {
      const k = 1 + contrast
      r = (r - 128) * k + 128
      g = (g - 128) * k + 128
      b = (b - 128) * k + 128
    }
    if (base) {
      const l = lumOf(r, g, b)
      const bl = base[i >> 2]
      const nl = bl + (l - bl) * (1 + amb * 0.75) + (bl - 128) * amb * 0.35
      if (l > 1) {
        const s = Math.max(0, nl / l)
        r = clamp8(r * s)
        g = clamp8(g * s)
        b = clamp8(b * s)
      }
    }
    if (sh !== 0) {
      const l = lumOf(r, g, b) / 255
      const w = Math.pow(1 - l, 1.6) * sh * 96
      r += w; g += w; b += w
    }
    if (hi !== 0) {
      const l = lumOf(r, g, b) / 255
      const w = Math.pow(l, 1.6) * hi * 96
      r += w; g += w; b += w
    }
    if (sat !== 0) {
      const l = lumOf(r, g, b)
      const k = 1 + sat
      r = l + (r - l) * k
      g = l + (g - l) * k
      b = l + (b - l) * k
    }
    if (warm !== 0) { r += warm; b -= warm }
    o[i] = clamp8(r)
    o[i + 1] = clamp8(g)
    o[i + 2] = clamp8(b)
  }
  return out
}

/* --------------------------------------------------------------- details */

export function opDetails(img: ImageData, p: { structure?: number; sharpening?: number }): ImageData {
  let cur = img
  const structure = p.structure ?? 0
  const sharpening = p.sharpening ?? 0
  if (structure !== 0) {
    const a = (structure / 100) * 1.5
    const radius = Math.max(4, Math.round(Math.min(img.width, img.height) / 90))
    const baseImg = imageDataOf(blurCanvas(canvasFromImageData(cur), radius))
    const d = cur.data
    const b = baseImg.data
    const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
    const o = out.data
    for (let i = 0; i < o.length; i += 4) {
      o[i] = clamp8(o[i] + (o[i] - b[i]) * a)
      o[i + 1] = clamp8(o[i + 1] + (o[i + 1] - b[i + 1]) * a)
      o[i + 2] = clamp8(o[i + 2] + (o[i + 2] - b[i + 2]) * a)
    }
    cur = out
  }
  if (sharpening !== 0) {
    const a = (sharpening / 100) * 1.9
    const baseImg = imageDataOf(blurCanvas(canvasFromImageData(cur), 2))
    const d = cur.data
    const b = baseImg.data
    const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
    const o = out.data
    for (let i = 0; i < o.length; i += 4) {
      o[i] = clamp8(o[i] + (o[i] - b[i]) * a)
      o[i + 1] = clamp8(o[i + 1] + (o[i + 1] - b[i + 1]) * a)
      o[i + 2] = clamp8(o[i + 2] + (o[i + 2] - b[i + 2]) * a)
    }
    cur = out
  }
  return cur
}

/* ---------------------------------------------------------- white balance */

export function opWhiteBalance(img: ImageData, p: { temp?: number; tint?: number }): ImageData {
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  const temp = ((p.temp ?? 0) / 100) * 36
  const tint = ((p.tint ?? 0) / 100) * 26
  for (let i = 0; i < d.length; i += 4) {
    o[i] = clamp8(d[i] + temp)
    o[i + 1] = clamp8(d[i + 1] - tint * 0.4)
    o[i + 2] = clamp8(d[i + 2] - temp + tint)
  }
  return out
}

/* --------------------------------------------------------- tonal contrast */

export function opTonalContrast(img: ImageData, p: { highlights?: number; midtones?: number; shadows?: number }): ImageData {
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  const wH = (p.highlights ?? 0) / 100
  const wM = (p.midtones ?? 0) / 100
  const wS = (p.shadows ?? 0) / 100
  for (let i = 0; i < d.length; i += 4) {
    const l = lumOf(d[i], d[i + 1], d[i + 2])
    const kS = Math.pow(1 - smoothstep(0, 170, l), 1.3) * wS
    const kM = (1 - Math.abs(l - 128) / 128) * wM
    const kH = Math.pow(smoothstep(85, 255, l), 1.3) * wH
    const k = 1 + (kS + kM + kH) * 0.9
    o[i] = clamp8(128 + (d[i] - 128) * k)
    o[i + 1] = clamp8(128 + (d[i + 1] - 128) * k)
    o[i + 2] = clamp8(128 + (d[i + 2] - 128) * k)
  }
  return out
}

/* --------------------------------------------------------------- curves */

/** Catmull-Rom LUT through anchors (0,0) (64,64+sh) (128,128+mid) (192,192+hi) (255,255). */
export function buildCurveLut(sh: number, mid: number, hi: number): Uint8ClampedArray {
  const pts: Array<[number, number]> = [
    [0, 0],
    [64, clamp8(64 + sh)],
    [128, clamp8(128 + mid)],
    [192, clamp8(192 + hi)],
    [255, 255],
  ]
  const lut = new Uint8ClampedArray(256)
  for (let x = 0; x < 256; x++) {
    // find segment
    let seg = 0
    while (seg < pts.length - 2 && x > pts[seg + 1][0]) seg++
    const p1 = pts[Math.max(0, seg - 1)]
    const p2 = pts[seg]
    const p3 = pts[seg + 1]
    const p4 = pts[Math.min(pts.length - 1, seg + 2)]
    const t = (x - p2[0]) / (p3[0] - p2[0] || 1)
    const t2 = t * t
    const t3 = t2 * t
    const v =
      0.5 *
      (2 * p2[1] +
        (-p1[1] + p3[1]) * t +
        (2 * p1[1] - 5 * p2[1] + 4 * p3[1] - p4[1]) * t2 +
        (-p1[1] + 3 * p2[1] - 3 * p3[1] + p4[1]) * t3)
    lut[x] = clamp8(v)
  }
  return lut
}

export function opCurves(img: ImageData, luts: { r?: Uint8ClampedArray; g?: Uint8ClampedArray; b?: Uint8ClampedArray; all?: Uint8ClampedArray }): ImageData {
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  const lr = luts.all || luts.r
  const lg = luts.all || luts.g
  const lb = luts.all || luts.b
  if (!lr && !lg && !lb) return img
  for (let i = 0; i < d.length; i += 4) {
    if (lr) o[i] = lr[d[i]]
    if (lg) o[i + 1] = lg[d[i + 1]]
    if (lb) o[i + 2] = lb[d[i + 2]]
  }
  return out
}

/* --------------------------------------------------------------- vignette */

export function opVignette(img: ImageData, p: { strength?: number }): ImageData {
  const s = (p.strength ?? 0) / 100
  if (s === 0) return img
  const w = img.width
  const h = img.height
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), w, h)
  const o = out.data
  const cx = w / 2
  const cy = h / 2
  const maxR = Math.hypot(w, h) / 2
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = Math.min(1, Math.hypot(x - cx, y - cy) / maxR)
      const f = Math.pow(t, 2.2)
      const i = (y * w + x) * 4
      if (s > 0) {
        const k = 1 - s * f
        o[i] = clamp8(d[i] * k)
        o[i + 1] = clamp8(d[i + 1] * k)
        o[i + 2] = clamp8(d[i + 2] * k)
      } else {
        const add = -s * f * 76
        o[i] = clamp8(d[i] + add)
        o[i + 1] = clamp8(d[i + 1] + add)
        o[i + 2] = clamp8(d[i + 2] + add)
      }
    }
  }
  return out
}

/* ------------------------------------------------------------------ grain */

export function opGrain(img: ImageData, p: { amount?: number; seed?: number }): ImageData {
  const amt = (p.amount ?? 0) / 100
  if (amt === 0) return img
  const rnd = mulberry32(p.seed ?? 7)
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  for (let i = 0; i < d.length; i += 4) {
    const l = lumOf(d[i], d[i + 1], d[i + 2])
    const k = 0.55 + 0.45 * (1 - Math.abs(l - 128) / 128)
    const n = (rnd() - 0.5) * amt * 110 * k
    o[i] = clamp8(d[i] + n)
    o[i + 1] = clamp8(d[i + 1] + n)
    o[i + 2] = clamp8(d[i + 2] + n)
  }
  return out
}

/* ------------------------------------------------------------- split tone */

export function opSplitTone(img: ImageData, p: { shadow?: [number, number, number]; highlight?: [number, number, number]; strength?: number }): ImageData {
  const s = (p.strength ?? 0) / 100
  if (s === 0) return img
  const sh = p.shadow ?? [40, 34, 84]
  const hl = p.highlight ?? [255, 224, 178]
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  for (let i = 0; i < d.length; i += 4) {
    const l = lumOf(d[i], d[i + 1], d[i + 2]) / 255
    const wS = Math.pow(1 - l, 1.7) * s
    const wH = Math.pow(l, 1.7) * s
    o[i] = clamp8(d[i] * (1 - wS) + sh[0] * wS + (d[i] * (1 - wH) + hl[0] * wH))
    o[i + 1] = clamp8(d[i + 1] * (1 - wS) + sh[1] * wS + (d[i + 1] * (1 - wH) + hl[1] * wH))
    o[i + 2] = clamp8(d[i + 2] * (1 - wS) + sh[2] * wS + (d[i + 2] * (1 - wH) + hl[2] * wH))
  }
  return out
}

/* ------------------------------------------------------------ black & white */

export interface BwP {
  mixR?: number
  mixG?: number
  mixB?: number
  contrast?: number // -100..100
  brightness?: number // -100..100
  gamma?: number // 0.5..2
}

const BW_PRESETS: Record<string, BwP> = {
  neutral: { contrast: 8, brightness: 2 },
  contrast: { contrast: 34, brightness: 0 },
  dark: { contrast: 16, brightness: -26 },
  bright: { contrast: 6, brightness: 26 },
  hard: { contrast: 58, brightness: -6 },
  film: { contrast: 22, brightness: 8, gamma: 0.92 },
}

export function bwPreset(name: string): BwP {
  return { ...BW_PRESETS[name] }
}

export function opBw(img: ImageData, p: BwP): ImageData {
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  const mR = p.mixR ?? 0.299
  const mG = p.mixG ?? 0.587
  const mB = p.mixB ?? 0.114
  const contrast = (p.contrast ?? 0) / 100
  const bright = (p.brightness ?? 0) * 1.28
  const gamma = p.gamma ?? 1
  for (let i = 0; i < d.length; i += 4) {
    let v = d[i] * mR + d[i + 1] * mG + d[i + 2] * mB
    if (gamma !== 1) v = 255 * Math.pow(Math.max(0, v) / 255, gamma)
    if (contrast !== 0) v = (v - 128) * (1 + contrast) + 128
    if (bright !== 0) v += bright
    o[i] = clamp8(v)
    o[i + 1] = clamp8(v)
    o[i + 2] = clamp8(v)
  }
  return out
}

/* ------------------------------------------------------------------- noir */

const NOIR_FILTERS: Record<string, BwP> = {
  red: { mixR: 0.62, mixG: 0.28, mixB: 0.1, contrast: 44, brightness: -4 },
  yellow: { mixR: 0.5, mixG: 0.42, mixB: 0.08, contrast: 40, brightness: 2 },
  green: { mixR: 0.28, mixG: 0.6, mixB: 0.12, contrast: 42, brightness: -2 },
  blue: { mixR: 0.18, mixG: 0.3, mixB: 0.52, contrast: 46, brightness: -10 },
  teal: { mixR: 0.2, mixG: 0.44, mixB: 0.36, contrast: 38, brightness: -4 },
}

export function noirPreset(name: string): BwP {
  return { ...NOIR_FILTERS[name] }
}

export function opNoir(img: ImageData, p: { filter?: string; strength?: number; grain?: number; vignette?: number }): ImageData {
  const base = noirPreset(p.filter ?? 'red')
  let cur = opBw(img, base)
  const strength = (p.strength ?? 60) / 100
  if (strength > 0) {
    // punch the S-curve further
    const lut = new Uint8ClampedArray(256)
    for (let x = 0; x < 256; x++) {
      const t = x / 255
      const v = t <= 0.5 ? 2 * t * t * (1 - strength * 0.35) : 1 - 2 * (1 - t) * (1 - t) * (1 - strength * 0.35)
      lut[x] = clamp8(v * 255)
    }
    cur = opCurves(cur, { all: lut })
  }
  if ((p.grain ?? 0) > 0) cur = opGrain(cur, { amount: p.grain, seed: 31 })
  if ((p.vignette ?? 0) > 0) cur = opVignette(cur, { strength: p.vignette })
  return cur
}

/* ---------------------------------------------------------------- vintage */

export interface VintageStyle {
  warm: number
  sat: number
  fade: number
  grain: number
  vig: number
  splitSh: [number, number, number]
  splitHi: [number, number, number]
}

export const VINTAGE_STYLES: VintageStyle[] = [
  { warm: 22, sat: -28, fade: 30, grain: 16, vig: 30, splitSh: [58, 44, 84], splitHi: [255, 226, 188] },
  { warm: -14, sat: -34, fade: 36, grain: 20, vig: 26, splitSh: [44, 58, 82], splitHi: [224, 236, 255] },
  { warm: 30, sat: -18, fade: 22, grain: 24, vig: 34, splitSh: [84, 52, 40], splitHi: [255, 214, 156] },
  { warm: 10, sat: -42, fade: 44, grain: 14, vig: 22, splitSh: [70, 62, 56], splitHi: [242, 238, 228] },
  { warm: -6, sat: -24, fade: 26, grain: 30, vig: 38, splitSh: [36, 48, 66], splitHi: [255, 240, 214] },
  { warm: 26, sat: -12, fade: 18, grain: 12, vig: 20, splitSh: [92, 46, 60], splitHi: [255, 210, 170] },
  { warm: -20, sat: -30, fade: 32, grain: 18, vig: 28, splitSh: [30, 44, 58], splitHi: [210, 255, 240] },
  { warm: 16, sat: -36, fade: 40, grain: 22, vig: 24, splitSh: [66, 50, 74], splitHi: [255, 232, 200] },
  { warm: 8, sat: -20, fade: 24, grain: 26, vig: 40, splitSh: [52, 40, 30], splitHi: [255, 244, 214] },
  { warm: -10, sat: -26, fade: 30, grain: 16, vig: 30, splitSh: [40, 40, 48], splitHi: [232, 226, 255] },
  { warm: 34, sat: -22, fade: 20, grain: 14, vig: 26, splitSh: [96, 58, 34], splitHi: [255, 222, 160] },
  { warm: 0, sat: -46, fade: 48, grain: 10, vig: 18, splitSh: [58, 58, 58], splitHi: [240, 240, 240] },
]

export function opVintage(img: ImageData, styleIdx: number, p: { grain?: number; brightness?: number; saturation?: number; vignette?: number; strength?: number }): ImageData {
  const st = VINTAGE_STYLES[Math.max(0, Math.min(VINTAGE_STYLES.length - 1, styleIdx))]
  const strength = (p.strength ?? 100) / 100
  let cur = opTune(img, {
    warmth: st.warm * strength + (p.brightness ?? 0) * 0.2,
    saturation: st.sat * strength + (p.saturation ?? 0),
    brightness: p.brightness ?? 0,
    contrast: -8 * strength,
  })
  // fade = lifted blacks / lowered whites
  const fade = (st.fade * strength) / 100
  if (fade > 0) {
    const lut = new Uint8ClampedArray(256)
    for (let x = 0; x < 256; x++) lut[x] = clamp8(x * (1 - fade * 0.22) + fade * 46)
    cur = opCurves(cur, { all: lut })
  }
  cur = opSplitTone(cur, { shadow: st.splitSh, highlight: st.splitHi, strength: 0.5 * strength })
  const grain = (p.grain ?? st.grain) * strength
  if (grain > 0) cur = opGrain(cur, { amount: grain, seed: 99 + styleIdx * 7 })
  const vig = (p.vignette ?? st.vig) * strength
  if (vig > 0) cur = opVignette(cur, { strength: vig })
  return cur
}

/* ---------------------------------------------------------- glamour glow */

export function opGlowCanvas(src: HTMLCanvasElement, p: { glow?: number; saturation?: number }): HTMLCanvasElement {
  const glow = (p.glow ?? 0) / 100
  const sat = (p.saturation ?? 0) / 100
  const out = makeCanvas(src.width, src.height)
  const x = ctxOf(out)
  x.drawImage(src, 0, 0)
  if (glow <= 0 && sat === 0) return out
  const bright = makeCanvas(src.width, src.height)
  const bx = ctxOf(bright)
  bx.filter = `brightness(${1.25 + glow * 0.2}) saturate(${1 + sat * 0.5})`
  bx.drawImage(src, 0, 0)
  bx.filter = 'none'
  const soft = blurCanvas(bright, Math.max(6, Math.min(src.width, src.height) / 14))
  x.globalAlpha = Math.min(0.92, glow * 0.85 + 0.1)
  x.globalCompositeOperation = 'screen'
  x.drawImage(soft, 0, 0)
  x.globalCompositeOperation = 'source-over'
  x.globalAlpha = 1
  return out
}

/* -------------------------------------------------------------- lens blur */

export function opLensBlurCanvas(src: HTMLCanvasElement, p: { blur?: number; focusX?: number; focusY?: number; focusR?: number }): HTMLCanvasElement {
  const blur = Math.max(2, p.blur ?? 40)
  const fx = (p.focusX ?? 50) / 100
  const fy = (p.focusY ?? 50) / 100
  const focusR = Math.max(0.05, (p.focusR ?? 35) / 100)
  const out = makeCanvas(src.width, src.height)
  const x = ctxOf(out)
  x.drawImage(src, 0, 0)
  const blurred = blurCanvas(src, blur * (Math.min(src.width, src.height) / 500 + 0.6))
  const masked = makeCanvas(src.width, src.height)
  const mx = ctxOf(masked)
  mx.drawImage(blurred, 0, 0)
  const cx = fx * src.width
  const cy = fy * src.height
  const innerR = Math.min(src.width, src.height) * focusR * 0.45
  const outerR = innerR + Math.min(src.width, src.height) * 0.55
  const g = mx.createRadialGradient(cx, cy, Math.max(1, innerR), cx, cy, outerR)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, 'rgba(0,0,0,1)')
  mx.globalCompositeOperation = 'destination-in'
  mx.fillStyle = g
  mx.fillRect(0, 0, src.width, src.height)
  mx.globalCompositeOperation = 'source-over'
  x.drawImage(masked, 0, 0)
  return out
}

/* -------------------------------------------------------------- HDR scape */

export function opHdrCanvas(src: HTMLCanvasElement, p: { strength?: number; brightness?: number; saturation?: number }): HTMLCanvasElement {
  const a = (p.strength ?? 0) / 100
  if (a === 0) {
    const same = makeCanvas(src.width, src.height)
    ctxOf(same).drawImage(src, 0, 0)
    return same
  }
  const w = src.width
  const h = src.height
  const img = imageDataOf(src)
  const d = img.data
  // local base: quarter-res blurred luminance, upscaled
  const quarter = drawScaled(src, Math.max(2, Math.round(w / 4)), Math.max(2, Math.round(h / 4)))
  const baseFull = drawScaled(blurCanvas(quarter, 6), w, h)
  const bd = imageDataOf(baseFull).data
  const out = new ImageData(new Uint8ClampedArray(d), w, h)
  const o = out.data
  const bright = (p.brightness ?? 0) * 1.28
  const satK = 1 + (p.saturation ?? 0) / 100
  for (let i = 0; i < o.length; i += 4) {
    const l = lumOf(d[i], d[i + 1], d[i + 2])
    const bl = lumOf(bd[i], bd[i + 1], bd[i + 2])
    const nl = bl + (l - bl) * (1 + a * 1.7) + (bl - 128) * a * 0.5
    let r = d[i]
    let g = d[i + 1]
    let b = d[i + 2]
    if (l > 1) {
      const s = Math.max(0, Math.min(2.4, nl / l))
      r *= s; g *= s; b *= s
    }
    // gentle global S for the HDR bite
    r = (r - 128) * (1 + a * 0.22) + 128
    g = (g - 128) * (1 + a * 0.22) + 128
    b = (b - 128) * (1 + a * 0.22) + 128
    if (bright !== 0) { r += bright; g += bright; b += bright }
    if (satK !== 1) {
      const l2 = lumOf(r, g, b)
      r = l2 + (r - l2) * satK
      g = l2 + (g - l2) * satK
      b = l2 + (b - l2) * satK
    }
    o[i] = clamp8(r)
    o[i + 1] = clamp8(g)
    o[i + 2] = clamp8(b)
  }
  return canvasFromImageData(out)
}

/* ---------------------------------------------------------------- grunge */

export function opGrungeCanvas(src: HTMLCanvasElement, p: { style?: number; strength?: number; randomness?: number; seed?: number }): HTMLCanvasElement {
  const style = p.style ?? 0
  const strength = Math.max(0.05, (p.strength ?? 40) / 100)
  const rand = (p.randomness ?? 50) / 100
  const rnd = mulberry32((p.seed ?? 3) + style * 101)
  const w = src.width
  const h = src.height
  const tex = makeCanvas(w, h)
  const t = ctxOf(tex)
  if (style === 0) {
    // scratches
    const n = Math.round(90 + rand * 260)
    for (let i = 0; i < n; i++) {
      const x0 = rnd() * w
      const y0 = rnd() * h
      const len = (20 + rnd() * 180) * (0.5 + rand)
      const ang = rnd() * Math.PI * 2
      t.strokeStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},${0.05 + rnd() * 0.16 * (0.4 + rand)})`
      t.lineWidth = 0.6 + rnd() * 1.8
      t.beginPath()
      t.moveTo(x0, y0)
      t.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len)
      t.stroke()
    }
  } else if (style === 1) {
    // blotches
    const n = Math.round(24 + rand * 60)
    for (let i = 0; i < n; i++) {
      const cx = rnd() * w
      const cy = rnd() * h
      const r = (30 + rnd() * 160) * (0.5 + rand)
      const g = t.createRadialGradient(cx, cy, 0, cx, cy, r)
      const dark = rnd() > 0.45
      g.addColorStop(0, dark ? `rgba(10,8,6,${0.12 + rnd() * 0.3})` : `rgba(240,230,214,${0.08 + rnd() * 0.22})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      t.fillStyle = g
      t.beginPath()
      t.arc(cx, cy, r, 0, Math.PI * 2)
      t.fill()
    }
  } else if (style === 2) {
    // crackle webs
    const n = Math.round(14 + rand * 30)
    t.strokeStyle = `rgba(16,12,10,${0.14 + rand * 0.25})`
    for (let i = 0; i < n; i++) {
      let x = rnd() * w
      let y = rnd() * h
      const ang = rnd() * Math.PI * 2
      t.lineWidth = 0.5 + rnd() * 1.4
      t.beginPath()
      t.moveTo(x, y)
      for (let s = 0; s < 7; s++) {
        const step = 14 + rnd() * 60
        const na = ang + (rnd() - 0.5) * 1.5
        x += Math.cos(na) * step
        y += Math.sin(na) * step
        t.lineTo(x, y)
      }
      t.stroke()
    }
  } else {
    // dust + specks
    const n = Math.round(1200 + rand * 4200)
    for (let i = 0; i < n; i++) {
      const bright = rnd() > 0.4
      t.fillStyle = bright ? `rgba(255,250,240,${0.06 + rnd() * 0.3})` : `rgba(12,10,8,${0.06 + rnd() * 0.3})`
      const s = rnd() < 0.94 ? 1 : 2 + rnd() * 2
      t.fillRect(rnd() * w, rnd() * h, s, s)
    }
  }
  const out = makeCanvas(w, h)
  const x = ctxOf(out)
  x.drawImage(src, 0, 0)
  x.globalCompositeOperation = 'overlay'
  x.globalAlpha = strength
  x.drawImage(tex, 0, 0)
  x.globalCompositeOperation = 'source-over'
  x.globalAlpha = 1
  return out
}

/* ---------------------------------------------------------------- portrait */

export function opSkinSmooth(img: ImageData, p: { smooth?: number; clarity?: number }): ImageData {
  const smooth = (p.smooth ?? 0) / 100
  const clarity = (p.clarity ?? 0) / 100
  let cur = img
  if (smooth > 0) {
    const radius = Math.max(3, Math.round(Math.min(img.width, img.height) / 150) + 2)
    const baseImg = imageDataOf(blurCanvas(canvasFromImageData(cur), radius))
    const d = cur.data
    const b = baseImg.data
    const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
    const o = out.data
    for (let i = 0; i < o.length; i += 4) {
      const l = lumOf(d[i], d[i + 1], d[i + 2])
      const lb = lumOf(b[i], b[i + 1], b[i + 2])
      const edge = smoothstep(5, 30, Math.abs(l - lb)) // keep real edges
      const amt = smooth * (1 - edge)
      o[i] = clamp8(d[i] * (1 - amt) + b[i] * amt)
      o[i + 1] = clamp8(d[i + 1] * (1 - amt) + b[i + 1] * amt)
      o[i + 2] = clamp8(d[i + 2] * (1 - amt) + b[i + 2] * amt)
    }
    cur = out
  }
  if (clarity > 0) cur = opDetails(cur, { sharpening: clarity * 0.8 })
  return cur
}

/* ------------------------------------------------------------------- heal */

export function healSpot(img: ImageData, cx: number, cy: number, radius: number): void {
  const w = img.width
  const h = img.height
  const d = img.data
  // sample a ring around the spot for the fill color
  let sr = 0
  let sg = 0
  let sb = 0
  let n = 0
  for (let a = 0; a < 48; a++) {
    const ang = (a / 48) * Math.PI * 2
    for (const rr of [radius + 2, radius + 4.5, radius + 7]) {
      const x = Math.round(cx + Math.cos(ang) * rr)
      const y = Math.round(cy + Math.sin(ang) * rr)
      if (x < 0 || y < 0 || x >= w || y >= h) continue
      const i = (y * w + x) * 4
      sr += d[i]; sg += d[i + 1]; sb += d[i + 2]
      n++
    }
  }
  if (n === 0) return
  sr /= n; sg /= n; sb /= n
  const rnd = mulberry32(Math.round(cx * 13 + cy * 7))
  const r0 = Math.ceil(radius)
  for (let dy = -r0; dy <= r0; dy++) {
    for (let dx = -r0; dx <= r0; dx++) {
      const x = Math.round(cx) + dx
      const y = Math.round(cy) + dy
      if (x < 0 || y < 0 || x >= w || y >= h) continue
      const dist = Math.hypot(dx, dy)
      if (dist > radius) continue
      const wgt = Math.pow(1 - dist / radius, 0.75) * 0.94
      const noise = (rnd() - 0.5) * 5
      const i = (y * w + x) * 4
      d[i] = clamp8(d[i] * (1 - wgt) + (sr + noise) * wgt)
      d[i + 1] = clamp8(d[i + 1] * (1 - wgt) + (sg + noise) * wgt)
      d[i + 2] = clamp8(d[i + 2] * (1 - wgt) + (sb + noise) * wgt)
    }
  }
}

/* -------------------------------------------------------- adjust brushes */

export type AdjustKind = 'dodge' | 'burn' | 'exposure' | 'saturation' | 'temperature'

export function applyAdjustMask(img: ImageData, mask: ImageData, kind: AdjustKind, strength: number): ImageData {
  const d = img.data
  const m = mask.data
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  const k = strength / 100
  for (let i = 0; i < d.length; i += 4) {
    const w = (m[i] / 255) * (m[i + 3] / 255)
    if (w <= 0.003) continue
    let r = d[i]
    let g = d[i + 1]
    let b = d[i + 2]
    switch (kind) {
      case 'dodge': {
        r += (255 - r) * w * k * 0.7
        g += (255 - g) * w * k * 0.7
        b += (255 - b) * w * k * 0.7
        break
      }
      case 'burn': {
        r -= r * w * k * 0.7
        g -= g * w * k * 0.7
        b -= b * w * k * 0.7
        break
      }
      case 'exposure': {
        const v = k * 1.4 * w
        r += v; g += v; b += v
        break
      }
      case 'saturation': {
        const l = lumOf(r, g, b)
        const sk = 1 + k * w
        r = l + (r - l) * sk
        g = l + (g - l) * sk
        b = l + (b - l) * sk
        break
      }
      case 'temperature': {
        const v = k * 0.55 * w
        r += v
        b -= v
        break
      }
    }
    o[i] = clamp8(r)
    o[i + 1] = clamp8(g)
    o[i + 2] = clamp8(b)
  }
  return out
}

/* --------------------------------------------------------- selective points */

export interface SelectivePoint {
  x: number
  y: number
  b: number // brightness
  c: number // contrast
  s: number // saturation
  st: number // structure
}

export function applySelective(img: ImageData, points: SelectivePoint[], radiusPx: number): ImageData {
  if (points.length === 0) return img
  const w = img.width
  const h = img.height
  let cur = img
  const sharedBase = points.some((p) => p.st !== 0) ? blurredLuma(cur, Math.max(6, Math.round(Math.min(w, h) / 90))) : null
  for (const pt of points) {
    const src = new ImageData(new Uint8ClampedArray(cur.data), w, h)
    const d = src.data
    const out = new ImageData(new Uint8ClampedArray(cur.data), w, h)
    const o = out.data
    const R = radiusPx
    const x0 = Math.max(0, Math.floor(pt.x - R))
    const x1 = Math.min(w - 1, Math.ceil(pt.x + R))
    const y0 = Math.max(0, Math.floor(pt.y - R))
    const y1 = Math.min(h - 1, Math.ceil(pt.y + R))
    const sigma = R / 2.1
    const inv = 1 / (2 * sigma * sigma)
    const kB = (pt.b / 100) * 1.28
    const kC = (pt.c / 100) * 0.85
    const kS = pt.s / 100
    const kSt = (pt.st / 100) * 1.2
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dist2 = (x - pt.x) * (x - pt.x) + (y - pt.y) * (y - pt.y)
        if (dist2 > R * R) continue
        const wgt = Math.exp(-dist2 * inv)
        if (wgt < 0.01) continue
        const i = (y * w + x) * 4
        let r = d[i]
        let g = d[i + 1]
        let b = d[i + 2]
        if (kB !== 0) { r += kB * wgt; g += kB * wgt; b += kB * wgt }
        if (kC !== 0) {
          const k = 1 + kC * wgt
          r = (r - 128) * k + 128
          g = (g - 128) * k + 128
          b = (b - 128) * k + 128
        }
        if (sharedBase && kSt !== 0) {
          const l = lumOf(r, g, b)
          const bl = sharedBase[y * w + x]
          const delta = (l - bl) * kSt * wgt
          r += delta; g += delta; b += delta
        }
        if (kS !== 0) {
          const l = lumOf(r, g, b)
          const sk = 1 + kS * wgt
          r = l + (r - l) * sk
          g = l + (g - l) * sk
          b = l + (b - l) * sk
        }
        o[i] = clamp8(r)
        o[i + 1] = clamp8(g)
        o[i + 2] = clamp8(b)
      }
    }
    cur = out
  }
  return cur
}

/* ------------------------------------------------------- geometry: rotate */

export function rotateFineCanvas(src: HTMLCanvasElement, deg: number): HTMLCanvasElement {
  const rad = (deg * Math.PI) / 180
  const cos = Math.abs(Math.cos(rad))
  const sin = Math.abs(Math.sin(rad))
  const w = src.width
  const h = src.height
  const nw = Math.ceil(w * cos + h * sin)
  const nh = Math.ceil(w * sin + h * cos)
  const out = makeCanvas(nw, nh)
  const x = ctxOf(out)
  x.imageSmoothingEnabled = true
  x.imageSmoothingQuality = 'high'
  x.translate(nw / 2, nh / 2)
  x.rotate(rad)
  x.drawImage(src, -w / 2, -h / 2)
  return out
}

/* ---------------------------------------------------- geometry: perspective */

export function perspectiveCanvas(src: HTMLCanvasElement, p: { vertical?: number; horizontal?: number }): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const v = (p.vertical ?? 0) / 100
  const ho = (p.horizontal ?? 0) / 100
  const out = makeCanvas(w, h)
  const x = ctxOf(out)
  x.imageSmoothingEnabled = true
  x.imageSmoothingQuality = 'high'
  // content-aware-ish backing: blurred, over-scaled source fills the gaps
  const back = blurCanvas(drawScaled(src, Math.round(w * 1.35), Math.round(h * 1.35)), 18)
  x.drawImage(back, -w * 0.17, -h * 0.17, w * 1.35, h * 1.35)
  const step = 2
  if (v !== 0) {
    for (let sy = 0; sy < h; sy += step) {
      const t = sy / h
      const f = 1 + v * (0.5 - t) * 2 // top widens for v>0
      const dw = w * f
      x.drawImage(src, 0, sy, w, step, (w - dw) / 2, sy, dw, step)
    }
  } else {
    x.drawImage(src, 0, 0)
  }
  if (ho !== 0) {
    const inner = makeCanvas(w, h)
    ctxOf(inner).drawImage(out, 0, 0)
    x.clearRect(0, 0, w, h)
    x.drawImage(back, -w * 0.17, -h * 0.17, w * 1.35, h * 1.35)
    for (let sx = 0; sx < w; sx += step) {
      const t = sx / w
      const f = 1 + ho * (0.5 - t) * 2
      const dh = h * f
      x.drawImage(inner, sx, 0, step, h, sx, (h - dh) / 2, step, dh)
    }
  }
  return out
}

/* -------------------------------------------------------- geometry: expand */

export interface PadP {
  left: number
  right: number
  top: number
  bottom: number
}

export function colorExpandCanvas(src: HTMLCanvasElement, pad: PadP, color: string): HTMLCanvasElement {
  const out = makeCanvas(src.width + pad.left + pad.right, src.height + pad.top + pad.bottom)
  const x = ctxOf(out)
  x.fillStyle = color
  x.fillRect(0, 0, out.width, out.height)
  x.drawImage(src, pad.left, pad.top)
  return out
}

export function mirrorExpandCanvas(src: HTMLCanvasElement, pad: PadP): HTMLCanvasElement {
  const out = makeCanvas(src.width + pad.left + pad.right, src.height + pad.top + pad.bottom)
  const x = ctxOf(out)
  x.imageSmoothingEnabled = true
  const w = src.width
  const h = src.height
  // mirrored reflections on each side (content-aware style fill)
  if (pad.left > 0) {
    x.save()
    x.translate(pad.left, pad.top)
    x.scale(-1, 1)
    const sw = Math.min(w, pad.left)
    x.drawImage(src, 0, 0, sw, h, 0, 0, sw, h)
    if (pad.left > sw) {
      x.scale(-1, 1)
      x.drawImage(src, 0, 0, Math.min(w, pad.left - sw), h, -sw * 2 - Math.min(w, pad.left - sw), 0, Math.min(w, pad.left - sw), h)
    }
    x.restore()
  }
  if (pad.right > 0) {
    x.save()
    x.translate(pad.left + w, pad.top)
    x.scale(-1, 1)
    const sw = Math.min(w, pad.right)
    x.drawImage(src, w - sw, 0, sw, h, 0, 0, sw, h)
    if (pad.right > sw) {
      x.scale(-1, 1)
      const sw2 = Math.min(w, pad.right - sw)
      x.drawImage(src, w - sw2, 0, sw2, h, sw * 2, 0, sw2, h)
    }
    x.restore()
  }
  if (pad.top > 0) {
    x.save()
    x.translate(pad.left, pad.top)
    x.scale(1, -1)
    const sh = Math.min(h, pad.top)
    x.drawImage(src, 0, 0, w, sh, 0, 0, w, sh)
    if (pad.top > sh) {
      x.scale(1, -1)
      const sh2 = Math.min(h, pad.top - sh)
      x.drawImage(src, 0, 0, w, sh2, 0, -sh * 2 - sh2, w, sh2)
    }
    x.restore()
  }
  if (pad.bottom > 0) {
    x.save()
    x.translate(pad.left, pad.top + h)
    x.scale(1, -1)
    const sh = Math.min(h, pad.bottom)
    x.drawImage(src, 0, h - sh, w, sh, 0, 0, w, sh)
    if (pad.bottom > sh) {
      x.scale(1, -1)
      const sh2 = Math.min(h, pad.bottom - sh)
      x.drawImage(src, 0, h - sh2, w, sh2, 0, sh * 2, w, sh2)
    }
    x.restore()
  }
  x.drawImage(src, pad.left, pad.top)
  return out
}

/* ---------------------------------------------------------- frames */

export interface FrameP {
  style: string
  width: number
  color: string
}

export const FRAME_STYLES = ['solid', 'polaroid', 'film', 'gradient', 'shadow', 'double', 'rounded'] as const

/** Returns the frame as a transparent canvas of the FULL framed size; the photo
 *  must be re-offset onto it at (width, width). */
export function frameOverlayCanvas(srcW: number, srcH: number, p: FrameP): HTMLCanvasElement {
  const bw = Math.max(4, Math.round(p.width))
  const bottomExtra = p.style === 'polaroid' ? Math.round(bw * 2.4) : 0
  const out = makeCanvas(srcW + bw * 2, srcH + bw * 2 + bottomExtra)
  const x = ctxOf(out)
  const W = out.width
  const H = out.height
  const inner = { x: bw, y: bw, w: srcW, h: srcH }
  const paintBg = (fill: string | CanvasGradient) => {
    x.fillStyle = fill
    x.fillRect(0, 0, W, H)
    x.clearRect(inner.x, inner.y, inner.w, inner.h)
  }
  switch (p.style) {
    case 'solid':
      paintBg(p.color)
      break
    case 'polaroid':
      paintBg('#f5f2ea')
      x.fillStyle = 'rgba(0,0,0,0.12)'
      x.fillRect(inner.x, inner.y + inner.h, inner.w, 3)
      break
    case 'film': {
      paintBg('#101012')
      const cell = Math.max(8, Math.round(bw * 0.55))
      x.fillStyle = '#e8e8e8'
      for (let sx = cell / 2; sx < W; sx += cell * 1.9) {
        roundedRectPath(x, sx, bw * 0.22, cell, cell * 0.8, 2)
        x.fill()
        roundedRectPath(x, sx, H - bw * 0.22 - cell * 0.8, cell, cell * 0.8, 2)
        x.fill()
      }
      break
    }
    case 'gradient': {
      const g = x.createLinearGradient(0, 0, W, H)
      g.addColorStop(0, p.color)
      g.addColorStop(1, '#121216')
      paintBg(g)
      break
    }
    case 'shadow': {
      x.save()
      x.shadowColor = 'rgba(0,0,0,0.85)'
      x.shadowBlur = bw * 0.9
      x.strokeStyle = 'rgba(0,0,0,0.9)'
      x.lineWidth = Math.max(2, bw * 0.16)
      x.strokeRect(inner.x, inner.y, inner.w, inner.h)
      x.restore()
      x.strokeStyle = p.color
      x.lineWidth = 1.5
      x.strokeRect(inner.x - 1, inner.y - 1, inner.w + 2, inner.h + 2)
      break
    }
    case 'double': {
      x.strokeStyle = p.color
      x.lineWidth = Math.max(3, bw * 0.3)
      x.strokeRect(bw * 0.18, bw * 0.18, W - bw * 0.36, H - bw * 0.36)
      x.lineWidth = Math.max(1.5, bw * 0.12)
      x.strokeRect(inner.x - bw * 0.14, inner.y - bw * 0.14, inner.w + bw * 0.28, inner.h + bw * 0.28)
      break
    }
    case 'rounded': {
      x.fillStyle = p.color
      x.fillRect(0, 0, W, H)
      x.globalCompositeOperation = 'destination-out'
      roundedRectPath(x, inner.x, inner.y, inner.w, inner.h, Math.min(48, bw * 1.2))
      x.fill()
      x.globalCompositeOperation = 'source-over'
      break
    }
  }
  return out
}

export function framePadFor(p: FrameP): { x: number; y: number; bottom: number } {
  const bw = Math.max(4, Math.round(p.width))
  return { x: bw, y: bw, bottom: p.style === 'polaroid' ? Math.round(bw * 2.4) : 0 }
}

/* ------------------------------------------------------ double exposure */

export const BLEND_MODES = ['lighten', 'darken', 'screen', 'multiply', 'overlay', 'lighter', 'difference', 'soft-light'] as const

export function blendCoverCanvas(base: HTMLCanvasElement, over: HTMLCanvasElement, p: { mode?: string; opacity?: number }): HTMLCanvasElement {
  const out = makeCanvas(base.width, base.height)
  const x = ctxOf(out)
  x.drawImage(base, 0, 0)
  const scale = Math.max(base.width / over.width, base.height / over.height)
  const dw = over.width * scale
  const dh = over.height * scale
  x.globalAlpha = Math.max(0.05, Math.min(1, (p.opacity ?? 60) / 100))
  x.globalCompositeOperation = (p.mode ?? 'lighten') as GlobalCompositeOperation
  x.imageSmoothingEnabled = true
  x.imageSmoothingQuality = 'high'
  x.drawImage(over, (base.width - dw) / 2, (base.height - dh) / 2, dw, dh)
  x.globalCompositeOperation = 'source-over'
  x.globalAlpha = 1
  return out
}

/* -------------------------------------------------------------- looks */

export interface LookDef {
  id: string
  name: string
  css: string
}

export const LOOKS: LookDef[] = [
  { id: 'auto', name: 'Auto', css: 'linear-gradient(135deg,#f59e0b,#84cc16)' },
  { id: 'portrait', name: 'Portrait', css: 'linear-gradient(135deg,#fda4af,#fecdd3)' },
  { id: 'smooth', name: 'Smooth', css: 'linear-gradient(135deg,#e2e8f0,#94a3b8)' },
  { id: 'detail', name: 'Detail', css: 'linear-gradient(135deg,#38bdf8,#0ea5e9)' },
  { id: 'pop', name: 'Pop', css: 'linear-gradient(135deg,#f472b6,#facc15)' },
  { id: 'drama', name: 'Drama', css: 'linear-gradient(135deg,#334155,#0f172a)' },
  { id: 'silhouette', name: 'Silhouette', css: 'linear-gradient(135deg,#f97316,#1c1917)' },
  { id: 'moody', name: 'Moody', css: 'linear-gradient(135deg,#475569,#1e293b)' },
  { id: 'vivid', name: 'Vivid', css: 'linear-gradient(135deg,#22d3ee,#a3e635)' },
  { id: 'golden', name: 'Golden', css: 'linear-gradient(135deg,#fbbf24,#b45309)' },
  { id: 'mono', name: 'Mono', css: 'linear-gradient(135deg,#e5e5e5,#171717)' },
  { id: 'faded', name: 'Faded', css: 'linear-gradient(135deg,#d6d3d1,#a8a29e)' },
]

/** Apply a one-tap look to a canvas; returns a NEW canvas. */
export function applyLookCanvas(src: HTMLCanvasElement, lookId: string): HTMLCanvasElement {
  const img = imageDataOf(src)
  let cur = img
  switch (lookId) {
    case 'auto':
      cur = opTune(cur, { contrast: 8, saturation: 10, shadows: 10, warmth: 4 })
      cur = opDetails(cur, { sharpening: 35 })
      break
    case 'portrait':
      cur = opSkinSmooth(cur, { smooth: 45 })
      cur = opTune(cur, { brightness: 4, warmth: 8, shadows: 6 })
      cur = opVignette(cur, { strength: 12 })
      break
    case 'smooth':
      cur = opSkinSmooth(cur, { smooth: 62 })
      cur = canvasFromImageData(cur)
      cur = opGlowCanvas(cur, { glow: 16 })
      return cur
    case 'detail':
      cur = opDetails(cur, { structure: 45, sharpening: 55 })
      cur = opTune(cur, { contrast: 6 })
      break
    case 'pop':
      cur = opTune(cur, { saturation: 26, contrast: 14, ambiance: 12 })
      cur = opDetails(cur, { structure: 18 })
      break
    case 'drama':
      cur = canvasFromImageData(cur)
      cur = opHdrCanvas(cur, { strength: 55 })
      cur = opTune(imageDataOf(cur), { saturation: -8, warmth: -6 })
      cur = opVignette(cur, { strength: 18 })
      break
    case 'silhouette':
      cur = opCurves(cur, { all: buildCurveLut(-30, -46, 8) })
      cur = opTune(cur, { contrast: 22, warmth: -10 })
      break
    case 'moody':
      cur = opTune(cur, { brightness: -8, contrast: 14, saturation: -16, warmth: -10 })
      cur = opGrain(cur, { amount: 12, seed: 21 })
      break
    case 'vivid':
      cur = opTune(cur, { saturation: 34, ambiance: 16 })
      cur = canvasFromImageData(cur)
      cur = imageDataOf(opHdrCanvas(cur, { strength: 24, saturation: 12 }))
      break
    case 'golden':
      cur = opTune(cur, { warmth: 24, highlights: -10, saturation: 6 })
      cur = canvasFromImageData(cur)
      cur = opGlowCanvas(cur, { glow: 20 })
      return cur
    case 'mono':
      cur = opBw(cur, bwPreset('contrast'))
      break
    case 'faded':
      cur = opCurves(cur, { all: buildCurveLut(26, 0, -16) })
      cur = opTune(cur, { saturation: -20, contrast: -6 })
      cur = opGrain(cur, { amount: 8, seed: 5 })
      break
    default:
      return src
  }
  return canvasFromImageData(cur)
}

/* ================================================================ */
/* CONCEPT LAB — the new-generation photo concepts:                  */
/*   Datamosh · Blob Tracking · Flash Light · Receipt Ticket ·      */
/*   CRT Screen · One-Bit Dither · Pink Phosphor                    */
/* All engines are deterministic (seeded) and preview-safe.         */
/* ================================================================ */

/* ------------------------------------------------------------ datamosh */

export interface DatamoshP {
  style?: number // 0 pixel-sort H · 1 pixel-sort V · 2 block mosh · 3 melt
  intensity?: number // 0..100
  threshold?: number // 0..100 — luminance gate for sorting runs
  seed?: number
}

/** Pixel-sorting / block-displacement glitch engine. */
export function opDatamoshCanvas(src: HTMLCanvasElement, p: DatamoshP): HTMLCanvasElement {
  const style = Math.max(0, Math.min(3, Math.round(p.style ?? 0)))
  const k = Math.max(0.05, Math.min(1, (p.intensity ?? 55) / 100))
  const thr = Math.max(0.05, Math.min(0.95, p.threshold ?? 62) / 100)
  const rnd = mulberry32((p.seed ?? 7) * 977 + style * 131 + 5)
  const w = src.width
  const h = src.height

  if (style === 0 || style === 1) {
    /* pixel sorting — bright runs are sorted by luminance along one axis */
    const img = imageDataOf(src)
    const d = img.data
    const out = new ImageData(new Uint8ClampedArray(d), w, h)
    const o = out.data
    if (style === 0) {
      for (let y = 0; y < h; y++) {
        if (rnd() > k) continue
        let x = 0
        while (x < w) {
          let li = (y * w + x) * 4
          if (lumOf(d[li], d[li + 1], d[li + 2]) / 255 < thr) { x++; continue }
          const pxs: number[] = []
          const ls: number[] = []
          let x2 = x
          while (x2 < w) {
            li = (y * w + x2) * 4
            const l2 = lumOf(d[li], d[li + 1], d[li + 2]) / 255
            if (l2 < thr) break
            pxs.push(d[li], d[li + 1], d[li + 2], d[li + 3])
            ls.push(l2)
            x2++
          }
          if (pxs.length > 8) {
            const order = ls.map((v, i) => [v, i] as [number, number]).sort((a, b) => a[0] - b[0])
            for (let n = 0; n < order.length; n++) {
              const j = (y * w + x + n) * 4
              const s = order[n][1] * 4
              o[j] = pxs[s]
              o[j + 1] = pxs[s + 1]
              o[j + 2] = pxs[s + 2]
              o[j + 3] = pxs[s + 3]
            }
          }
          x = x2 + 1
        }
      }
    } else {
      for (let x = 0; x < w; x++) {
        if (rnd() > k) continue
        let y = 0
        while (y < h) {
          let li = (y * w + x) * 4
          if (lumOf(d[li], d[li + 1], d[li + 2]) / 255 < thr) { y++; continue }
          const pxs: number[] = []
          const ls: number[] = []
          let y2 = y
          while (y2 < h) {
            li = (y2 * w + x) * 4
            const l2 = lumOf(d[li], d[li + 1], d[li + 2]) / 255
            if (l2 < thr) break
            pxs.push(d[li], d[li + 1], d[li + 2], d[li + 3])
            ls.push(l2)
            y2++
          }
          if (pxs.length > 8) {
            const order = ls.map((v, i) => [v, i] as [number, number]).sort((a, b) => a[0] - b[0])
            for (let n = 0; n < order.length; n++) {
              const j = ((y + n) * w + x) * 4
              const s = order[n][1] * 4
              o[j] = pxs[s]
              o[j + 1] = pxs[s + 1]
              o[j + 2] = pxs[s + 2]
              o[j + 3] = pxs[s + 3]
            }
          }
          y = y2 + 1
        }
      }
    }
    return canvasFromImageData(out)
  }

  const out = makeCanvas(w, h)
  const x = ctxOf(out)

  if (style === 2) {
    /* block mosh — macroblocks are displaced, duplicated and ghosted like a
       broken inter-frame codec */
    x.drawImage(src, 0, 0)
    const bs = Math.max(8, Math.min(48, Math.round(Math.min(w, h) / 18)))
    const cols = Math.ceil(w / bs)
    const rows = Math.ceil(h / bs)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const roll = rnd()
        const bx = c * bs
        const by = r * bs
        if (roll < 0.22 * k) {
          const dx = Math.round((rnd() * 2 - 1) * bs * k * 5)
          x.drawImage(src, bx, by, bs, bs, Math.max(-bs, Math.min(w - 1, bx + dx)), by, bs, bs)
        } else if (roll < 0.34 * k) {
          x.globalAlpha = 0.42
          const dx = Math.round((rnd() * 2 - 1) * bs * k * 7)
          const dy = Math.round((rnd() * 2 - 1) * bs * k * 2)
          x.drawImage(src, bx, by, bs, bs, bx + dx, by + dy, bs, bs)
          x.globalAlpha = 1
        } else if (roll < 0.4 * k) {
          x.drawImage(src, bx, by, bs, bs, bx, by, bs * (1 + k), bs)
        }
      }
    }
    return out
  }

  /* melt — random column smears stretch downward like corrupted scan-out */
  x.drawImage(src, 0, 0)
  const sliceW = Math.max(1, Math.round(w / 420))
  for (let sx = 0; sx < w; sx += sliceW) {
    if (rnd() > k * 0.5) continue
    const y0 = Math.floor(rnd() * h * 0.7)
    const len = Math.max(2, Math.round(rnd() * h * 0.32 * k))
    x.drawImage(src, sx, y0, sliceW, Math.min(3, h - y0), sx, y0, sliceW, len)
  }
  return out
}

/* ------------------------------------------------------- blob tracking */

export interface BlobP {
  sensitivity?: number // 10..90 — higher finds more blobs
  minsize?: number // 0..100 — minimum blob area
  hud?: number // 0 brackets · 1 boxes · 2 reticles
}

interface BlobRec {
  x0: number
  y0: number
  x1: number
  y1: number
  cx: number
  cy: number
  area: number
  brightX: number
  brightY: number
}

/** Computer-vision blob tracker HUD: detects bright connected regions and
 *  draws a targeting overlay (brackets / boxes / reticles + labels). */
export function opBlobCanvas(src: HTMLCanvasElement, p: BlobP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const sens = Math.max(10, Math.min(90, p.sensitivity ?? 62))
  const thr = 0.92 - (sens / 100) * 0.68 // 0.85 .. 0.30
  const minFrac = (p.minsize ?? 4) / 100

  /* detect on a ≤320px analysis grid, map boxes back to full size */
  const gw = Math.max(24, Math.min(320, w))
  const gh = Math.max(24, Math.round((h / w) * gw))
  const grid = imageDataOf(drawScaled(src, gw, gh)).data
  const lab = new Int32Array(gw * gh)
  const blobs: BlobRec[] = []
  const minArea = Math.max(6, Math.round(gw * gh * minFrac * 0.004))
  const stack: number[] = []

  for (let s = 0; s < gw * gh; s++) {
    if (lab[s] !== 0) continue
    const li = s * 4
    if (lumOf(grid[li], grid[li + 1], grid[li + 2]) / 255 < thr) { lab[s] = -1; continue }
    let id = blobs.length + 1
    stack.length = 0
    stack.push(s)
    lab[s] = id
    let x0 = gw, y0 = gh, x1 = 0, y1 = 0, area = 0, sumX = 0, sumY = 0
    let bestL = -1, bX = 0, bY = 0
    while (stack.length) {
      const cur = stack.pop()!
      const cx = cur % gw
      const cy = (cur / gw) | 0
      const ci = cur * 4
      area++
      sumX += cx
      sumY += cy
      if (cx < x0) x0 = cx
      if (cy < y0) y0 = cy
      if (cx > x1) x1 = cx
      if (cy > y1) y1 = cy
      const l = lumOf(grid[ci], grid[ci + 1], grid[ci + 2])
      if (l > bestL) { bestL = l; bX = cx; bY = cy }
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue
          const ni = ny * gw + nx
          if (lab[ni] !== 0) continue
          const nj = ni * 4
          if (lumOf(grid[nj], grid[nj + 1], grid[nj + 2]) / 255 < thr) { lab[ni] = -1; continue }
          lab[ni] = id
          stack.push(ni)
        }
      }
    }
    if (area >= minArea) {
      blobs.push({
        x0: (x0 / gw) * w, y0: (y0 / gh) * h,
        x1: ((x1 + 1) / gw) * w, y1: ((y1 + 1) / gh) * h,
        cx: (sumX / area / gw) * w, cy: (sumY / area / gh) * h,
        area,
        brightX: (bX / gw) * w, brightY: (bY / gh) * h,
      })
    }
  }
  blobs.sort((a, b) => b.area - a.area)
  const top = blobs.slice(0, 14)

  /* paint: slightly darkened image + HUD */
  const out = makeCanvas(w, h)
  const x = ctxOf(out)
  x.drawImage(src, 0, 0)
  x.fillStyle = 'rgba(4,4,8,0.24)'
  x.fillRect(0, 0, w, h)
  const S = Math.max(w, h) / 840 // HUD scale so labels stay readable at any size
  const maxArea = top[0]?.area || 1
  const hud = Math.max(0, Math.min(2, Math.round(p.hud ?? 0)))

  /* tracking links between centroids */
  x.strokeStyle = 'rgba(240,171,252,0.28)'
  x.lineWidth = 1 * S
  for (let i = 1; i < top.length; i++) {
    x.beginPath()
    x.moveTo(top[i - 1].cx, top[i - 1].cy)
    x.lineTo(top[i].cx, top[i].cy)
    x.stroke()
  }

  const PINK = '#f0abfc'
  const GREEN = '#34d399'
  top.forEach((b, i) => {
    const bw = Math.max(6 * S, b.x1 - b.x0)
    const bh = Math.max(6 * S, b.y1 - b.y0)
    const conf = Math.min(0.99, 0.52 + (b.area / maxArea) * 0.46)
    const col = i === 0 ? GREEN : PINK
    x.strokeStyle = col
    x.fillStyle = col
    x.lineWidth = Math.max(1.4, 2 * S)
    if (hud === 0) {
      /* corner brackets */
      const L = Math.min(bw, bh) * 0.28
      const corner = (px: number, py: number, ddx: number, ddy: number) => {
        x.beginPath()
        x.moveTo(px + ddx * L, py)
        x.lineTo(px, py)
        x.lineTo(px, py + ddy * L)
        x.stroke()
      }
      corner(b.x0, b.y0, 1, 1)
      corner(b.x1, b.y0, -1, 1)
      corner(b.x0, b.y1, 1, -1)
      corner(b.x1, b.y1, -1, -1)
    } else if (hud === 1) {
      x.strokeRect(b.x0, b.y0, bw, bh)
      x.globalAlpha = 0.14
      x.fillRect(b.x0, b.y0, bw, bh)
      x.globalAlpha = 1
    } else {
      const r = Math.max(bw, bh) / 2
      x.beginPath()
      x.arc(b.cx, b.cy, r, 0, Math.PI * 2)
      x.stroke()
      x.beginPath()
      x.arc(b.cx, b.cy, r * 1.35, -0.22, 0.22)
      x.stroke()
      x.beginPath()
      x.arc(b.cx, b.cy, r * 1.35, Math.PI - 0.22, Math.PI + 0.22)
      x.stroke()
    }
    /* centroid + motion estimate (toward the brightest pixel inside) */
    x.beginPath()
    x.arc(b.cx, b.cy, 3 * S, 0, Math.PI * 2)
    x.fill()
    const mx = b.brightX - b.cx
    const my = b.brightY - b.cy
    const md = Math.hypot(mx, my)
    if (md > 4 * S) {
      const ux = mx / md
      const uy = my / md
      const al = Math.min(bw, bh) * 0.7
      x.lineWidth = Math.max(1, 1.6 * S)
      x.beginPath()
      x.moveTo(b.cx, b.cy)
      x.lineTo(b.cx + ux * al, b.cy + uy * al)
      x.stroke()
      const hx = b.cx + ux * al
      const hy = b.cy + uy * al
      x.beginPath()
      x.moveTo(hx, hy)
      x.lineTo(hx - ux * 6 * S - uy * 4 * S, hy - uy * 6 * S + ux * 4 * S)
      x.lineTo(hx - ux * 6 * S + uy * 4 * S, hy - uy * 6 * S - ux * 4 * S)
      x.closePath()
      x.fill()
    }
    /* label */
    const fs = Math.max(9, 11 * S)
    x.font = `700 ${fs}px ui-monospace, Consolas, monospace`
    const label = `TGT-${String(i + 1).padStart(2, '0')}  conf ${conf.toFixed(2)}`
    const ty = b.y0 - fs * 1.3 < 2 ? b.y1 + fs * 1.4 : b.y0 - fs * 0.45
    const tw = x.measureText(label).width
    x.fillStyle = 'rgba(6,6,10,0.72)'
    x.fillRect(b.x0 - 1, ty - fs, tw + 8, fs * 1.25)
    x.fillStyle = col
    x.fillText(label, b.x0 + 3, ty)
  })

  /* HUD header */
  const hfs = Math.max(10, 13 * S)
  x.font = `800 ${hfs}px ui-monospace, Consolas, monospace`
  const head = `BLOB TRACKER · ${top.length} TARGET${top.length === 1 ? '' : 'S'} · thr ${thr.toFixed(2)}`
  x.fillStyle = 'rgba(6,6,10,0.78)'
  x.fillRect(8 * S, 8 * S, x.measureText(head).width + 16 * S, hfs * 1.7)
  x.fillStyle = GREEN
  x.fillText(head, 16 * S, 8 * S + hfs * 1.2)
  return out
}

/* ---------------------------------------------------------- flash light */

export interface FlashP {
  fx?: number // 0..100 focus X
  fy?: number // 0..100 focus Y
  size?: number // 5..90 beam radius (% of frame)
  intensity?: number // 0..100
}

/** Torch-beam engine: a warm spotlight brightens the focus area while the
 *  rest of the frame falls off into darkness, with a soft bloom core. */
export function opFlashCanvas(src: HTMLCanvasElement, p: FlashP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const inten = Math.max(0, Math.min(100, p.intensity ?? 70)) / 100
  const cx = ((p.fx ?? 50) / 100) * w
  const cy = ((p.fy ?? 42) / 100) * h
  const R = Math.max(w, h) * (Math.max(5, Math.min(90, p.size ?? 34)) / 100) * 0.62
  const img = imageDataOf(src)
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), w, h)
  const o = out.data
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const t = Math.min(1, Math.hypot(x - cx, y - cy) / R)
      const core = 1 - smoothstep(0.28, 1, t) // 1 at the beam center, 0 outside
      const fall = (1 - core) * inten
      let r = d[i]
      let g = d[i + 1]
      let b = d[i + 2]
      /* warm torch add inside the beam */
      const add = core * inten * 165
      r += add * 1.06
      g += add * 0.99
      b += add * 0.86
      /* darkness outside the beam */
      const dk = 1 - fall * 0.62
      r *= dk
      g *= dk
      b *= dk
      o[i] = clamp8(r)
      o[i + 1] = clamp8(g)
      o[i + 2] = clamp8(b)
    }
  }
  const res = canvasFromImageData(out)
  /* bloom core — a blurred, screened highlight masked to the beam circle */
  const bright = makeCanvas(w, h)
  const bx = ctxOf(bright)
  bx.filter = 'brightness(1.7)'
  bx.drawImage(res, 0, 0)
  bx.filter = 'none'
  const soft = blurCanvas(bright, Math.max(4, Math.min(w, h) / 22))
  const masked = makeCanvas(w, h)
  const mx = ctxOf(masked)
  mx.drawImage(soft, 0, 0)
  const g2 = mx.createRadialGradient(cx, cy, 0, cx, cy, R)
  g2.addColorStop(0, 'rgba(0,0,0,0)')
  g2.addColorStop(0.62, 'rgba(0,0,0,0)')
  g2.addColorStop(1, 'rgba(0,0,0,1)')
  mx.globalCompositeOperation = 'destination-in'
  mx.fillStyle = g2
  mx.fillRect(0, 0, w, h)
  mx.globalCompositeOperation = 'source-over'
  const x2 = ctxOf(res)
  x2.globalCompositeOperation = 'screen'
  x2.globalAlpha = 0.34 * inten
  x2.drawImage(masked, 0, 0)
  x2.globalCompositeOperation = 'source-over'
  x2.globalAlpha = 1
  return res
}

/* ------------------------------------------------------- receipt ticket */

export interface ReceiptP {
  style?: number // 0 thermal paper · 1 dark roll · 2 aged ticket
  dots?: number // 2..12 dot pitch in px
  fade?: number // 0..100 ink fade / aging
  gaps?: number // 0..100 printhead pass gaps
}

/** Thermal-printer engine: the photo becomes a dithered receipt printed on
 *  a paper roll — printhead gap lines, jittered thermal dots, torn edges. */
export function opReceiptCanvas(src: HTMLCanvasElement, p: ReceiptP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const style = Math.max(0, Math.min(2, Math.round(p.style ?? 0)))
  const dots = Math.max(2, Math.min(12, Math.round(p.dots ?? 5)))
  const fade = Math.max(0, Math.min(100, p.fade ?? 30)) / 100
  const gaps = Math.max(0, Math.min(100, p.gaps ?? 55)) / 100

  const paper = style === 1 ? '#101014' : style === 2 ? '#e7dfc8' : '#f4f1e8'
  const ink = style === 1 ? '#e8e6df' : style === 2 ? '#3a3226' : '#1b1b1b'

  /* luma grid at dot resolution */
  const gw = Math.max(8, Math.round(w / dots))
  const gh = Math.max(8, Math.round(h / dots))
  const grid = imageDataOf(drawScaled(src, gw, gh)).data
  const B = new Uint8Array(gw * gh)
  for (let s = 0; s < gw * gh; s++) {
    const li = s * 4
    let l = lumOf(grid[li], grid[li + 1], grid[li + 2])
    l = (l - 128) * 1.45 + 128 // thermal contrast bite
    const th = (BAYER8[s % 8][(s / gw) % 8 | 0] + 0.5) / 64
    B[s] = l / 255 > th ? 1 : 0
  }

  const out = makeCanvas(w, h)
  const x = ctxOf(out)
  x.fillStyle = paper
  x.fillRect(0, 0, w, h)

  /* thermal dots — jittered, slightly imperfect squares (never perfectly
     aligned like a screen, that's what sells the print look) */
  const rnd = mulberry32(97 + style * 31)
  x.fillStyle = ink
  x.globalAlpha = Math.max(0.35, 1 - fade * 0.75)
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      if (!B[gy * gw + gx]) continue
      const jx = (rnd() - 0.5) * dots * 0.24
      const jy = (rnd() - 0.5) * dots * 0.24
      const ds = dots * (0.78 + rnd() * 0.2)
      x.fillRect(gx * dots + jx, gy * dots + jy, ds, ds)
    }
  }
  x.globalAlpha = 1

  /* printhead pass gaps — faint horizontal paper lines across the print */
  if (gaps > 0.02) {
    x.fillStyle = paper
    x.globalAlpha = Math.min(0.9, gaps * 0.9)
    const step = Math.max(4, Math.round(dh2step(dots)))
    for (let yy = step; yy < h; yy += step) x.fillRect(0, yy, w, Math.max(1, dots * 0.45))
    x.globalAlpha = 1
  }

  /* side guide creases */
  x.strokeStyle = style === 1 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)'
  x.lineWidth = Math.max(1, w / 700)
  x.beginPath()
  x.moveTo(w * 0.045, 0); x.lineTo(w * 0.045, h)
  x.moveTo(w * 0.955, 0); x.lineTo(w * 0.955, h)
  x.stroke()

  /* aging — vertical fade + faint blotches on the old-ticket style */
  if (style === 2 || fade > 0.4) {
    const ag = x.createLinearGradient(0, 0, 0, h)
    ag.addColorStop(0, 'rgba(60,44,20,0.20)')
    ag.addColorStop(0.5, 'rgba(60,44,20,0.04)')
    ag.addColorStop(1, 'rgba(60,44,20,0.30)')
    x.fillStyle = ag
    x.fillRect(0, 0, w, h)
    for (let i = 0; i < 5; i++) {
      const bx = rnd() * w
      const by = rnd() * h
      const br = (0.05 + rnd() * 0.14) * Math.min(w, h)
      const gg = x.createRadialGradient(bx, by, 0, bx, by, br)
      gg.addColorStop(0, 'rgba(110,80,40,0.16)')
      gg.addColorStop(1, 'rgba(110,80,40,0)')
      x.fillStyle = gg
      x.fillRect(bx - br, by - br, br * 2, br * 2)
    }
  }

  /* torn top & bottom edges */
  const tz = Math.max(6, Math.min(18, w / 55))
  x.globalCompositeOperation = 'destination-out'
  x.beginPath()
  x.moveTo(0, 0)
  for (let tx = 0; tx <= w; tx += tz) x.lineTo(tx + tz / 2, ((tx / tz) % 2 === 0 ? 0 : tz * 0.7))
  x.lineTo(w, 0)
  x.closePath()
  x.fill()
  x.beginPath()
  x.moveTo(0, h)
  for (let tx = 0; tx <= w; tx += tz) x.lineTo(tx + tz / 2, h - ((tx / tz) % 2 === 0 ? 0 : tz * 0.7))
  x.lineTo(w, h)
  x.closePath()
  x.fill()
  x.globalCompositeOperation = 'source-over'
  return out
}

function dh2step(dots: number): number {
  /* rows between printhead passes — every ~9 printed lines */
  return dots * 9
}

/* ----------------------------------------------------------- CRT screen */

export interface CrtP {
  curvature?: number // 0..100 barrel distortion
  scan?: number // 0..100 scanline depth
  grille?: number // 0..100 RGB aperture grille
  glow?: number // 0..100 phosphor bloom
  noise?: number // 0..100 static / snow
}

/** CRT monitor engine: barrel geometry, RGB aperture grille, scanlines,
 *  phosphor bloom, static noise and a rolling brightness band. */
export function opCrtCanvas(src: HTMLCanvasElement, p: CrtP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const curv = Math.max(0, Math.min(100, p.curvature ?? 45)) / 100
  const scan = Math.max(0, Math.min(100, p.scan ?? 60)) / 100
  const grille = Math.max(0, Math.min(100, p.grille ?? 45)) / 100
  const glow = Math.max(0, Math.min(100, p.glow ?? 35)) / 100
  const noise = Math.max(0, Math.min(100, p.noise ?? 12)) / 100
  const rnd = mulberry32(1983)

  /* barrel warp — two slice passes (horizontal bulge, then vertical) */
  let warped = makeCanvas(w, h)
  const wx = ctxOf(warped)
  const rowStep = 2
  for (let sy = 0; sy < h; sy += rowStep) {
    const t = (sy / h - 0.5) * 2
    const f = 1 + curv * 0.09 * (1 - t * t)
    const dw = w * f
    wx.drawImage(src, 0, sy, w, rowStep, (w - dw) / 2, sy, dw, rowStep)
  }
  if (curv > 0.01) {
    const pass2 = makeCanvas(w, h)
    const p2 = ctxOf(pass2)
    const colStep = 2
    for (let sx = 0; sx < w; sx += colStep) {
      const t = (sx / w - 0.5) * 2
      const f = 1 + curv * 0.09 * (1 - t * t)
      const dh = h * f
      p2.drawImage(warped, sx, 0, colStep, h, sx, (h - dh) / 2, colStep, dh)
    }
    warped = pass2
  }

  const out = makeCanvas(w, h)
  const x = ctxOf(out)
  x.drawImage(warped, 0, 0)

  /* phosphor bloom */
  if (glow > 0.01) {
    const soft = blurCanvas(warped, Math.max(4, Math.min(w, h) / 40))
    x.globalCompositeOperation = 'screen'
    x.globalAlpha = Math.min(0.6, glow * 0.55)
    x.drawImage(soft, 0, 0)
    x.globalCompositeOperation = 'source-over'
    x.globalAlpha = 1
  }

  /* scanlines */
  if (scan > 0.01) {
    x.fillStyle = `rgba(0,0,0,${Math.min(0.5, scan * 0.42)})`
    const gap = Math.max(3, Math.round(h / 260) * 3)
    for (let yy = 0; yy < h; yy += gap) x.fillRect(0, yy, w, Math.max(1, gap / 3))
  }

  /* RGB aperture grille — one triplet per ~3px cell */
  if (grille > 0.01) {
    const a = Math.min(0.16, grille * 0.16)
    const cw = 3
    for (let gx = 0; gx < w; gx += cw * 3) {
      x.fillStyle = `rgba(255,70,70,${a})`
      x.fillRect(gx, 0, cw, h)
      x.fillStyle = `rgba(80,255,110,${a})`
      x.fillRect(gx + cw, 0, cw, h)
      x.fillStyle = `rgba(90,130,255,${a})`
      x.fillRect(gx + cw * 2, 0, cw, h)
    }
  }

  /* static snow */
  if (noise > 0.01) {
    const n = Math.round((w * h) / 220 * noise)
    for (let i = 0; i < n; i++) {
      const px = rnd() * w
      const py = rnd() * h
      const bright = rnd() > 0.5
      x.fillStyle = bright ? `rgba(255,255,255,${0.05 + noise * 0.1})` : `rgba(0,0,0,${0.05 + noise * 0.1})`
      x.fillRect(px, py, 1, 1)
    }
    /* rolling brightness band */
    const bandY = rnd() * h
    const bg = x.createLinearGradient(0, bandY - h * 0.06, 0, bandY + h * 0.06)
    bg.addColorStop(0, 'rgba(255,255,255,0)')
    bg.addColorStop(0.5, `rgba(255,255,255,${0.04 + noise * 0.05})`)
    bg.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = bg
    x.fillRect(0, bandY - h * 0.06, w, h * 0.12)
  }

  /* glass vignette */
  const vg = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.36, w / 2, h / 2, Math.hypot(w, h) * 0.62)
  vg.addColorStop(0, 'rgba(0,0,0,0)')
  vg.addColorStop(1, 'rgba(0,0,0,0.5)')
  x.fillStyle = vg
  x.fillRect(0, 0, w, h)
  return out
}

/* ------------------------------------------------------ one-bit dither */

export interface DitherP {
  algo?: number // 0 Floyd–Steinberg · 1 Atkinson · 2 Bayer 4×4 · 3 Bayer 8×8 · 4 halftone · 5 threshold
  tone?: number // 0 mono · 1 rose ink · 2 sepia ink · 3 blue ink
  block?: number // 1..8 cell size in px
  gain?: number // 0..100 contrast gain before dithering
}

const DITHER_TONES: Array<{ paper: string; ink: string }> = [
  { paper: '#f7f7f2', ink: '#111111' },
  { paper: '#f6eef0', ink: '#b3123e' },
  { paper: '#f3ecd8', ink: '#5b4632' },
  { paper: '#eef2f4', ink: '#123f66' },
]

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
]

const BAYER8 = [
  [0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21],
]

/** 1-bit engine: true Floyd–Steinberg / Atkinson error diffusion, ordered
 *  Bayer matrices, clustered halftone dots or plain threshold — at any cell
 *  size, with classic ink-on-paper tone pairs. */
export function opDitherCanvas(src: HTMLCanvasElement, p: DitherP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const algo = Math.max(0, Math.min(5, Math.round(p.algo ?? 0)))
  const tone = DITHER_TONES[Math.max(0, Math.min(3, Math.round(p.tone ?? 0)))]
  const bs = Math.max(1, Math.min(8, Math.round(p.block ?? 3)))
  const gain = Math.max(0, Math.min(100, p.gain ?? 30)) / 100

  const gw = Math.max(2, Math.ceil(w / bs))
  const gh = Math.max(2, Math.ceil(h / bs))
  const grid = imageDataOf(drawScaled(src, gw, gh)).data
  const L = new Float32Array(gw * gh)
  for (let s = 0; s < gw * gh; s++) {
    const li = s * 4
    let l = lumOf(grid[li], grid[li + 1], grid[li + 2])
    l = (l - 128) * (1 + gain * 1.1) + 128
    L[s] = l
  }

  const B = new Uint8Array(gw * gh)
  const pushErr = (idx: number, err: number) => {
    if (idx < 0 || idx >= gw * gh) return
    L[idx] += err
  }

  if (algo === 0) {
    /* Floyd–Steinberg */
    for (let y = 0; y < gh; y++) {
      for (let x2 = 0; x2 < gw; x2++) {
        const s = y * gw + x2
        const old = L[s]
        const nv = old > 127 ? 255 : 0
        B[s] = nv > 127 ? 1 : 0
        const err = old - nv
        if (x2 + 1 < gw) pushErr(s + 1, (err * 7) / 16)
        if (y + 1 < gh) {
          if (x2 > 0) pushErr(s + gw - 1, (err * 3) / 16)
          pushErr(s + gw, (err * 5) / 16)
          if (x2 + 1 < gw) pushErr(s + gw + 1, err / 16)
        }
      }
    }
  } else if (algo === 1) {
    /* Atkinson — 6× 1/8 diffusion, keeps punchy mid-tones */
    for (let y = 0; y < gh; y++) {
      for (let x2 = 0; x2 < gw; x2++) {
        const s = y * gw + x2
        const old = L[s]
        const nv = old > 127 ? 255 : 0
        B[s] = nv > 127 ? 1 : 0
        const err = (old - nv) / 8
        if (x2 + 1 < gw) pushErr(s + 1, err)
        if (x2 + 2 < gw) pushErr(s + 2, err)
        if (y + 1 < gh) {
          if (x2 > 0) pushErr(s + gw - 1, err)
          pushErr(s + gw, err)
          if (x2 + 1 < gw) pushErr(s + gw + 1, err)
        }
        if (y + 2 < gh) pushErr(s + gw * 2, err)
      }
    }
  } else if (algo === 2 || algo === 3) {
    const m = algo === 2 ? BAYER4 : BAYER8
    const size = algo === 2 ? 4 : 8
    const den = size * size
    for (let y = 0; y < gh; y++) {
      for (let x2 = 0; x2 < gw; x2++) {
        const s = y * gw + x2
        B[s] = L[s] / 255 > (m[y % size][x2 % size] + 0.5) / den ? 1 : 0
      }
    }
  } else if (algo === 5) {
    for (let s = 0; s < gw * gh; s++) B[s] = L[s] > 127 ? 1 : 0
  }

  const out = makeCanvas(w, h)
  const x = ctxOf(out)
  x.fillStyle = tone.paper
  x.fillRect(0, 0, w, h)
  x.fillStyle = tone.ink

  if (algo === 4) {
    /* clustered halftone — ink dot radius carries the tone */
    for (let y = 0; y < gh; y++) {
      for (let x2 = 0; x2 < gw; x2++) {
        const l = Math.max(0, Math.min(1, L[y * gw + x2] / 255))
        const r = (1 - l) * bs * 0.68
        if (r < 0.35) continue
        x.beginPath()
        x.arc(x2 * bs + bs / 2, y * bs + bs / 2, r, 0, Math.PI * 2)
        x.fill()
      }
    }
  } else {
    for (let y = 0; y < gh; y++) {
      for (let x2 = 0; x2 < gw; x2++) {
        if (!B[y * gw + x2]) continue
        x.fillRect(x2 * bs, y * bs, bs, bs)
      }
    }
  }
  return out
}

/* ------------------------------------------------------- pink phosphor */

export interface PhosphorP {
  style?: number // 0 pink · 1 rose · 2 magenta · 3 neon
  glow?: number // 0..100 bloom
  scan?: number // 0..100 scanline depth
  noise?: number // 0..100 grain
}

const PHOSPHOR_RAMPS: Record<number, string[]> = {
  0: ['#120410', '#5a0e3c', '#c02670', '#ff5fa8', '#ffd7ec', '#fff6fb'],
  1: ['#170b0d', '#5c2a2e', '#b05a5e', '#e89a9e', '#ffd2d4', '#fff4f2'],
  2: ['#0e0416', '#3c0e5c', '#8f26c0', '#d95fff', '#ecd7ff', '#fff9fe'],
  3: ['#0d020a', '#4d0a33', '#e0188a', '#ff2f9e', '#ffb8dd', '#fff0f8'],
}

function phosphorLut(stops: string[]): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 3)
  const cols = stops.map((hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ])
  for (let v = 0; v < 256; v++) {
    const t = (v / 255) * (cols.length - 1)
    const i0 = Math.min(cols.length - 1, Math.floor(t))
    const i1 = Math.min(cols.length - 1, i0 + 1)
    const f = t - i0
    lut[v * 3] = cols[i0][0] + (cols[i1][0] - cols[i0][0]) * f
    lut[v * 3 + 1] = cols[i0][1] + (cols[i1][1] - cols[i0][1]) * f
    lut[v * 3 + 2] = cols[i0][2] + (cols[i1][2] - cols[i0][2]) * f
  }
  return lut
}

/** Pink-phosphor monochrome display: luminance is mapped through a
 *  rose-phosphor ramp with bloom, scanlines, grain and glass vignette —
 *  a monitor that never existed, glowing pink in a dark server room. */
export function opPhosphorCanvas(src: HTMLCanvasElement, p: PhosphorP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const style = Math.max(0, Math.min(3, Math.round(p.style ?? 0)))
  const glow = Math.max(0, Math.min(100, p.glow ?? 45)) / 100
  const scan = Math.max(0, Math.min(100, p.scan ?? 55)) / 100
  const noise = Math.max(0, Math.min(100, p.noise ?? 10)) / 100

  const lut = phosphorLut(PHOSPHOR_RAMPS[style] ?? PHOSPHOR_RAMPS[0])
  const img = imageDataOf(src)
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), w, h)
  const o = out.data
  for (let i = 0; i < d.length; i += 4) {
    const l = Math.round(lumOf(d[i], d[i + 1], d[i + 2]))
    o[i] = lut[l * 3]
    o[i + 1] = lut[l * 3 + 1]
    o[i + 2] = lut[l * 3 + 2]
  }
  const res = canvasFromImageData(out)
  const x = ctxOf(res)

  /* bloom */
  if (glow > 0.01) {
    const bright = makeCanvas(w, h)
    const bx = ctxOf(bright)
    bx.filter = 'brightness(1.4) saturate(1.25)'
    bx.drawImage(res, 0, 0)
    bx.filter = 'none'
    const soft = blurCanvas(bright, Math.max(4, Math.min(w, h) / 24))
    x.globalCompositeOperation = 'screen'
    x.globalAlpha = Math.min(0.72, glow * 0.62)
    x.drawImage(soft, 0, 0)
    x.globalCompositeOperation = 'source-over'
    x.globalAlpha = 1
  }

  /* scanlines + subtle chroma ghost */
  if (scan > 0.01) {
    const gap = Math.max(3, Math.round(h / 280) * 3)
    x.fillStyle = `rgba(10,0,8,${Math.min(0.5, scan * 0.38)})`
    for (let yy = 0; yy < h; yy += gap) x.fillRect(0, yy, w, Math.max(1, gap / 3))
    x.globalCompositeOperation = 'screen'
    x.globalAlpha = 0.12
    x.drawImage(res, Math.max(1, w / 900), 0)
    x.globalCompositeOperation = 'source-over'
    x.globalAlpha = 1
  }

  /* grain */
  if (noise > 0.01) {
    const rnd = mulberry32(707 + style)
    const n = Math.round((w * h) / 300 * noise)
    for (let i = 0; i < n; i++) {
      const bright = rnd() > 0.42
      x.fillStyle = bright ? `rgba(255,214,236,${0.05 + noise * 0.09})` : `rgba(12,0,8,${0.05 + noise * 0.09})`
      x.fillRect(rnd() * w, rnd() * h, 1, 1)
    }
  }

  /* glass vignette with a warm pink center lift */
  const vg = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.6)
  vg.addColorStop(0, `rgba(255,120,190,${0.05 * glow})`)
  vg.addColorStop(0.55, 'rgba(0,0,0,0)')
  vg.addColorStop(1, 'rgba(16,0,12,0.44)')
  x.fillStyle = vg
  x.fillRect(0, 0, w, h)
  return res
}

/* ============================================================= */
/* CREATIVE PACK — the seven new-generation photo effects:        */
/* chromatic aberration, duotone, halftone print, bokeh          */
/* tilt-shift, glitch scan, pencil sketch and cinematic grade.   */
/* ============================================================= */

/* ------------------------------------------------------- chromatic aberration */

export interface ChromaticP {
  shift?: number // px of channel separation at the frame edges
  style?: number // 0 radial (lens) · 1 horizontal (prism)
}

/** Chromatic aberration — the red channel drifts outward, blue drifts
 *  inward, exactly like an uncorrected lens. Radial follows the optical
 *  axis, horizontal simulates a prism split. */
export function opChromaticCanvas(src: HTMLCanvasElement, p: ChromaticP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const shift = Math.max(0, Math.min(30, p.shift ?? 8))
  const style = Math.max(0, Math.min(1, Math.round(p.style ?? 0)))
  if (shift < 0.5) return src
  const d = imageDataOf(src).data
  const out = new ImageData(w, h)
  const o = out.data
  const cx = w / 2
  const cy = h / 2
  const maxR = Math.max(1, Math.hypot(cx, cy))
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      let dx: number
      let dy: number
      if (style === 0) {
        const r = Math.hypot(x - cx, y - cy)
        const k = (r / maxR) * (r / maxR) * shift * 2
        dx = ((x - cx) / maxR) * k
        dy = ((y - cy) / maxR) * k
      } else {
        const k = Math.abs(x - cx) / cx
        dx = shift * k * k * (x >= cx ? 1 : -1)
        dy = 0
      }
      const rx = Math.max(0, Math.min(w - 1, Math.round(x + dx)))
      const ry = Math.max(0, Math.min(h - 1, Math.round(y + dy)))
      const bx = Math.max(0, Math.min(w - 1, Math.round(x - dx)))
      const by = Math.max(0, Math.min(h - 1, Math.round(y - dy)))
      o[i] = d[(ry * w + rx) * 4]
      o[i + 1] = d[i + 1]
      o[i + 2] = d[(by * w + bx) * 4 + 2]
      o[i + 3] = d[i + 3]
    }
  }
  return canvasFromImageData(out)
}

/* ------------------------------------------------------- duotone / gradient map */

export interface DuotoneP {
  preset?: number // index into DUO_RAMPS
  contrast?: number // 0..100 extra luminance contrast before the map
}

const DUO_RAMPS: Array<{ name: string; shadow: string; highlight: string }> = [
  { name: 'Ink & Gold', shadow: '#0b0f1a', highlight: '#f3c13a' },
  { name: 'Plum & Rose', shadow: '#1a0b14', highlight: '#ff8fc7' },
  { name: 'Forest & Mint', shadow: '#04120e', highlight: '#4ade80' },
  { name: 'Ember', shadow: '#12040a', highlight: '#f43f5e' },
  { name: 'Graphite', shadow: '#0e0e12', highlight: '#e2e8f0' },
  { name: 'Deep & Ice', shadow: '#071021', highlight: '#67e8f9' },
  { name: 'Sepia Ember', shadow: '#140a02', highlight: '#fb923c' },
]

export function duotonePresetName(i: number): string {
  return DUO_RAMPS[Math.max(0, Math.min(DUO_RAMPS.length - 1, Math.round(i)))]?.name ?? 'Duotone'
}

/** Duotone — every pixel's luminance is remapped onto a two-color ramp,
 *  with an optional contrast pre-pass. Classic screen-print look. */
export function opDuotoneCanvas(src: HTMLCanvasElement, p: DuotoneP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const ramp = DUO_RAMPS[Math.max(0, Math.min(DUO_RAMPS.length - 1, Math.round(p.preset ?? 0)))] ?? DUO_RAMPS[0]
  const contrast = Math.max(0, Math.min(100, p.contrast ?? 20)) / 100
  const hex = (s: string): [number, number, number] => [
    parseInt(s.slice(1, 3), 16),
    parseInt(s.slice(3, 5), 16),
    parseInt(s.slice(5, 7), 16),
  ]
  const [sr, sg, sb] = hex(ramp.shadow)
  const [hr, hg, hb] = hex(ramp.highlight)
  const d = imageDataOf(src).data
  const out = new ImageData(w, h)
  const o = out.data
  for (let i = 0; i < d.length; i += 4) {
    let l = lumOf(d[i], d[i + 1], d[i + 2])
    l = (l - 128) * (1 + contrast) + 128
    const t = Math.max(0, Math.min(255, l)) / 255
    o[i] = sr + (hr - sr) * t
    o[i + 1] = sg + (hg - sg) * t
    o[i + 2] = sb + (hb - sb) * t
    o[i + 3] = d[i + 3]
  }
  return canvasFromImageData(out)
}

/* ------------------------------------------------------- halftone print */

export interface HalftoneP {
  size?: number // dot cell px
  angle?: number // screen angle degrees
  gain?: number // 0..100 contrast gain
  style?: number // 0 mono ink · 1 CMY process · 2 newsprint
}

/** Halftone press print — a rotated dot lattice where dot radius carries
 *  the tone. Mono ink uses one screen, CMY process uses three screens at
 *  classic print angles, newsprint adds gray paper and ink bleed. */
export function opHalftoneCanvas(src: HTMLCanvasElement, p: HalftoneP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const cell = Math.max(3, Math.min(18, Math.round(p.size ?? 6)))
  const angle = ((Math.max(0, Math.min(90, p.angle ?? 15)) * Math.PI) / 180)
  const gain = Math.max(0, Math.min(100, p.gain ?? 40)) / 100
  const style = Math.max(0, Math.min(2, Math.round(p.style ?? 0)))

  const d = imageDataOf(src).data
  const out = makeCanvas(w, h)
  const x = ctxOf(out)

  if (style === 2) {
    x.fillStyle = '#e8e4d8'
    x.fillRect(0, 0, w, h)
  } else {
    x.fillStyle = '#f4f1ea'
    x.fillRect(0, 0, w, h)
  }

  /* density lookup with an optional rotated draw for one channel */
  const dot = (chan: (idx: number) => number, ink: string, ang: number) => {
    const cos = Math.cos(-ang)
    const sin = Math.sin(-ang)
    const cx = w / 2
    const cy = h / 2
    const range = Math.ceil(Math.hypot(w, h) / cell) + 2
    x.fillStyle = ink
    for (let gy = -range; gy <= range; gy++) {
      for (let gx = -range; gx <= range; gx++) {
        const lx = cx + (gx * cell * cos - gy * cell * sin)
        const ly = cy + (gx * cell * sin + gy * cell * cos)
        if (lx < -cell || ly < -cell || lx > w + cell || ly > h + cell) continue
        const sx = Math.max(0, Math.min(w - 1, Math.round(lx)))
        const sy = Math.max(0, Math.min(h - 1, Math.round(ly)))
        const i = (sy * w + sx) * 4
        let v = Math.max(0, Math.min(255, chan(i)))
        v = (v - 128) * (1 + gain) + 128
        const tone = 1 - Math.max(0, Math.min(255, v)) / 255 // darkness → dot radius
        const r = tone * cell * 0.68
        if (r < 0.4) continue
        x.beginPath()
        x.arc(lx, ly, r, 0, Math.PI * 2)
        x.fill()
      }
    }
  }

  if (style === 0) {
    dot((i) => lumOf(d[i], d[i + 1], d[i + 2]), '#161311', angle)
  } else if (style === 1) {
    /* classic CMY screen angles: C 15°, M 75°, Y 0° (offsets in radians) */
    x.fillStyle = '#ffffff'
    x.fillRect(0, 0, w, h)
    x.globalCompositeOperation = 'multiply'
    dot((i) => 255 - d[i + 2], '#00b7c8', angle) // cyan = 1 - blue
    dot((i) => 255 - d[i], '#d4168c', angle + Math.PI * 0.42) // magenta
    dot((i) => 255 - d[i + 1], '#f5c400', angle + Math.PI * 0.17) // yellow
    x.globalCompositeOperation = 'source-over'
  } else {
    dot((i) => lumOf(d[i], d[i + 1], d[i + 2]), '#2a2622', angle)
    /* ink bleed: soft overprint */
    const soft = blurCanvas(out, Math.max(1, cell / 8))
    x.globalAlpha = 0.35
    x.drawImage(soft, 0, 0)
    x.globalAlpha = 1
  }
  return out
}

/* ------------------------------------------------------- bokeh tilt-shift */

export interface BokehP {
  amount?: number // max blur px outside the focus band
  focus?: number // focus band center (% of height)
  span?: number // focus band half height (%)
  warmth?: number // -50..50 grade tint
  sat?: number // 0..60 saturation lift for the miniature look
}

/** Bokeh tilt-shift — a razor-thin focus band with buttery blur above and
 *  below, saturation lift and a warm grade: the miniature-photography
 *  effect, computed as a masked dual-exposure of sharp and blurred. */
export function opBokehCanvas(src: HTMLCanvasElement, p: BokehP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const amount = Math.max(0, Math.min(80, p.amount ?? 34))
  if (amount < 1) return src
  const focus = Math.max(0, Math.min(100, p.focus ?? 50)) / 100
  const span = Math.max(2, Math.min(70, p.span ?? 22)) / 100
  const warmth = Math.max(-50, Math.min(50, p.warmth ?? 10))
  const sat = Math.max(0, Math.min(60, p.sat ?? 18))

  const blurred = blurCanvas(src, amount * Math.max(1, Math.min(w, h) / 640))
  const out = makeCanvas(w, h)
  const x = ctxOf(out)
  x.drawImage(blurred, 0, 0)

  /* sharp band composited through a vertical gradient alpha mask */
  const sharp = makeCanvas(w, h)
  const sx = ctxOf(sharp)
  sx.filter = sat > 0 ? `saturate(${1 + sat / 100})` : 'none'
  sx.drawImage(src, 0, 0)
  sx.filter = 'none'
  const mask = makeCanvas(w, h)
  const mx = ctxOf(mask)
  const c = focus * h
  const half = span * h * 0.5
  const fall = Math.max(12, half * 0.9)
  const g = mx.createLinearGradient(0, c - half - fall, 0, c + half + fall)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(0.42, 'rgba(0,0,0,1)')
  g.addColorStop(0.58, 'rgba(0,0,0,1)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  mx.fillStyle = g
  mx.fillRect(0, 0, w, h)
  mx.globalCompositeOperation = 'destination-in'
  mx.drawImage(sharp, 0, 0)
  x.drawImage(mask, 0, 0)

  /* warm/cool grade + gentle top/bottom falloff */
  if (warmth !== 0) {
    x.globalCompositeOperation = 'soft-light'
    x.globalAlpha = Math.min(0.5, Math.abs(warmth) / 90)
    x.fillStyle = warmth > 0 ? '#ff9a52' : '#7ab6ff'
    x.fillRect(0, 0, w, h)
    x.globalCompositeOperation = 'source-over'
    x.globalAlpha = 1
  }
  const vg = x.createLinearGradient(0, 0, 0, h)
  vg.addColorStop(0, 'rgba(8,4,2,0.22)')
  vg.addColorStop(0.25, 'rgba(0,0,0,0)')
  vg.addColorStop(0.75, 'rgba(0,0,0,0)')
  vg.addColorStop(1, 'rgba(8,4,2,0.22)')
  x.fillStyle = vg
  x.fillRect(0, 0, w, h)
  return out
}

/* ------------------------------------------------------- glitch scan */

export interface GlitchP {
  intensity?: number // 0..100 slice displacement
  slices?: number // 2..40 displaced bands
  seed?: number
  split?: number // 0..100 rgb split px
}

/** Glitch scan — horizontal bands shear sideways like a failing video
 *  decoder, with seeded randomness, RGB ghosting, block corruption and
 *  bright torn scan bars. */
export function opGlitchCanvas(src: HTMLCanvasElement, p: GlitchP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const intensity = Math.max(0, Math.min(100, p.intensity ?? 50)) / 100
  const slices = Math.max(2, Math.min(40, Math.round(p.slices ?? 14)))
  const split = Math.max(0, Math.min(100, p.split ?? 30)) / 100
  const rnd = mulberry32(1337 + Math.round(p.seed ?? 3) * 91)

  const out = makeCanvas(w, h)
  const x = ctxOf(out)

  /* slice shear */
  const band = h / slices
  for (let s = 0; s < slices; s++) {
    const y = Math.floor(s * band)
    const bh = Math.ceil(band) + 1
    const amp = intensity * intensity * w * 0.14
    const dx = Math.round((rnd() - 0.5) * 2 * amp)
    const skw = rnd() > 0.78 ? Math.round((rnd() - 0.5) * amp * 0.9) : 0
    x.drawImage(src, 0, y, w, bh, dx + skw, y, w, bh)
    if (rnd() > 0.86) x.drawImage(src, 0, y, w, Math.max(2, Math.floor(bh / 3)), -dx, y + Math.floor(band / 2), w, Math.max(2, Math.floor(bh / 3)))
  }

  /* RGB ghost split on strong slices */
  if (split > 0.02) {
    const ghosts = Math.max(2, Math.round(slices * 0.5))
    for (let g = 0; g < ghosts; g++) {
      const y = Math.floor(rnd() * h)
      const bh = Math.max(3, Math.floor(rnd() * h * 0.12))
      const off = Math.round((rnd() - 0.5) * 2 * split * w * 0.03)
      x.globalCompositeOperation = 'screen'
      x.globalAlpha = 0.4
      x.fillStyle = rnd() > 0.5 ? '#ff2a6a' : '#2affd5'
      const tmp = makeCanvas(w, bh)
      const tx = ctxOf(tmp)
      tx.drawImage(src, 0, y, w, bh, 0, 0, w, bh)
      tx.globalCompositeOperation = 'source-in'
      tx.fillRect(0, 0, w, bh)
      x.drawImage(tmp, off, y)
      x.globalCompositeOperation = 'source-over'
      x.globalAlpha = 1
    }
  }

  /* block corruption */
  const blocks = Math.round(4 + intensity * 10)
  for (let b = 0; b < blocks; b++) {
    if (rnd() > 0.55) continue
    const bw = Math.max(6, rnd() * w * 0.14)
    const bh = Math.max(3, rnd() * h * 0.03)
    x.globalAlpha = 0.5 + rnd() * 0.4
    x.fillStyle = ['#000', '#fff', '#ff2a6a', '#2affd5', '#ffd12a'][Math.floor(rnd() * 5)]
    x.fillRect(rnd() * w, rnd() * h, bw, bh)
    x.globalAlpha = 1
  }

  /* torn bright scan bars */
  const bars = Math.round(2 + intensity * 5)
  for (let b = 0; b < bars; b++) {
    const y = Math.floor(rnd() * h)
    const bh = Math.max(1, Math.round(rnd() * 3))
    x.fillStyle = `rgba(255,255,255,${0.12 + rnd() * 0.25})`
    x.fillRect(0, y, w, bh)
  }
  return out
}

/* ------------------------------------------------------- pencil sketch */

export interface SketchP {
  strength?: number // 0..100 line darkness
  paper?: number // 0..100 paper texture amount
  style?: number // 0 graphite · 1 ink · 2 blueprint
}

/** Pencil sketch — a 3×3 Sobel operator over luminance finds the edges,
 *  hatching grain gives the paper tooth, and the style switch swaps
 *  graphite, pure ink or drafting-blueprint rendering. */
export function opSketchCanvas(src: HTMLCanvasElement, p: SketchP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const strength = Math.max(5, Math.min(100, p.strength ?? 62)) / 100
  const paper = Math.max(0, Math.min(100, p.paper ?? 30)) / 100
  const style = Math.max(0, Math.min(2, Math.round(p.style ?? 0)))

  const d = imageDataOf(src).data
  const L = new Float32Array(w * h)
  for (let s = 0; s < w * h; s++) L[s] = lumOf(d[s * 4], d[s * 4 + 1], d[s * 4 + 2])

  const out = new ImageData(w, h)
  const o = out.data
  /* paper tones: graphite / ink / blueprint */
  const pr = style === 2 ? 14 : style === 1 ? 250 : 246
  const pg = style === 2 ? 34 : style === 1 ? 248 : 243
  const pb = style === 2 ? 66 : style === 1 ? 244 : 234
  const ir = style === 2 ? 210 : style === 1 ? 12 : 38
  const ig = style === 2 ? 226 : style === 1 ? 10 : 34
  const ib = style === 2 ? 255 : style === 1 ? 14 : 30

  for (let y = 0; y < h; y++) {
    for (let x2 = 0; x2 < w; x2++) {
      const s = y * w + x2
      /* sobel */
      const at = (xx: number, yy: number): number =>
        L[Math.max(0, Math.min(h - 1, yy)) * w + Math.max(0, Math.min(w - 1, xx))]
      const gx =
        -at(x2 - 1, y - 1) - 2 * at(x2 - 1, y) - at(x2 - 1, y + 1) +
        at(x2 + 1, y - 1) + 2 * at(x2 + 1, y) + at(x2 + 1, y + 1)
      const gy =
        -at(x2 - 1, y - 1) - 2 * at(x2, y - 1) - at(x2 + 1, y - 1) +
        at(x2 - 1, y + 1) + 2 * at(x2, y + 1) + at(x2 + 1, y + 1)
      let m = Math.hypot(gx, gy) / 1140 // ~normalize
      m = Math.min(1, m * (0.6 + strength * 1.6))
      /* paper grain: subtle hatch pattern scaled by paper amount */
      const grain = ((x2 + y) % 7 === 0 ? 1 : 0) * paper * 0.05 + ((x2 * 3 + y * 5) % 23 === 0 ? 1 : 0) * paper * 0.04
      const ink = Math.min(1, m + grain)
      const i = s * 4
      o[i] = pr + (ir - pr) * ink
      o[i + 1] = pg + (ig - pg) * ink
      o[i + 2] = pb + (ib - pb) * ink
      o[i + 3] = d[i + 3]
    }
  }
  const res = canvasFromImageData(out)
  /* graphite smudge: ultra-soft low alpha of itself */
  if (style === 0) {
    const soft = blurCanvas(res, 1.4)
    const x = ctxOf(res)
    x.globalAlpha = 0.16
    x.drawImage(soft, 0, 0)
    x.globalAlpha = 1
  }
  return res
}

/* ------------------------------------------------------- cinematic grade */

export interface CinematicP {
  teal?: number // 0..100 shadows teal depth
  orange?: number // 0..100 highlight warmth
  strength?: number // 0..100 grade mix
  bars?: number // 0..20 letterbox bar height %
  glowh?: number // 0..60 highlight bloom
}

/** Cinematic grade — the blockbuster split-tone (teal shadows, orange
 *  skin and highlights) plus a highlight bloom, vignette and optional
 *  letterbox bars, all in one pass. */
export function opCinematicCanvas(src: HTMLCanvasElement, p: CinematicP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const teal = Math.max(0, Math.min(100, p.teal ?? 35)) / 100
  const orange = Math.max(0, Math.min(100, p.orange ?? 45)) / 100
  const strength = Math.max(0, Math.min(100, p.strength ?? 70)) / 100
  const bars = Math.max(0, Math.min(20, p.bars ?? 8)) / 100
  const glowh = Math.max(0, Math.min(60, p.glowh ?? 25)) / 100

  const img = imageDataOf(src)
  const d = img.data
  const out = new ImageData(new Uint8ClampedArray(d), w, h)
  const o = out.data
  for (let i = 0; i < d.length; i += 4) {
    const l = lumOf(d[i], d[i + 1], d[i + 2])
    const t = l / 255
    /* shadows pull toward teal, highlights toward orange */
    const shadowW = Math.max(0, 1 - t * 2) * strength
    const hiW = Math.max(0, t * 2 - 1) * strength
    o[i] = o[i] + (34 - o[i]) * (shadowW * teal) + (251 - o[i]) * (hiW * orange) * 0.6
    o[i + 1] = o[i + 1] + (132 - o[i + 1]) * (shadowW * teal * 0.85) + (176 - o[i + 1]) * (hiW * orange) * 0.5
    o[i + 2] = o[i + 2] + (148 - o[i + 2]) * (shadowW * teal) + (102 - o[i + 2]) * (hiW * orange) * 0.3
  }
  const res = canvasFromImageData(out)
  const x = ctxOf(res)

  /* highlight bloom */
  if (glowh > 0.02) {
    const bright = makeCanvas(w, h)
    const bx = ctxOf(bright)
    bx.filter = 'brightness(1.35) contrast(1.6)'
    bx.drawImage(res, 0, 0)
    bx.filter = 'none'
    const soft = blurCanvas(bright, Math.max(6, Math.min(w, h) / 30))
    x.globalCompositeOperation = 'screen'
    x.globalAlpha = glowh * 0.6
    x.drawImage(soft, 0, 0)
    x.globalCompositeOperation = 'source-over'
    x.globalAlpha = 1
  }

  /* anamorphic vignette */
  const vg = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.hypot(w, h) * 0.62)
  vg.addColorStop(0, 'rgba(0,0,0,0)')
  vg.addColorStop(1, 'rgba(2,6,8,0.42)')
  x.fillStyle = vg
  x.fillRect(0, 0, w, h)

  /* letterbox bars */
  if (bars > 0.005) {
    const bh = Math.round(h * bars)
    x.fillStyle = '#000'
    x.fillRect(0, 0, w, bh)
    x.fillRect(0, h - bh, w, bh)
  }
  return res
}

/* ---------------------------------------------------------- color mixer */

export interface ColorMixRange {
  h?: number // hue shift -100..100 (±40° max)
  s?: number // saturation -100..100
  l?: number // luminance -100..100
}

/* Hue bin centers (deg): red, yellow, green, cyan, blue, magenta. */
const CM_CENTERS = [0, 60, 120, 180, 240, 300]

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const dd = max - min
  const s = l > 0.5 ? dd / (2 - max - min) : dd / (max + min)
  let h: number
  if (max === rn) h = ((gn - bn) / dd + (gn < bn ? 6 : 0)) * 60
  else if (max === gn) h = ((bn - rn) / dd + 2) * 60
  else h = ((rn - gn) / dd + 4) * 60
  return [h, s, l]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = hh / 60
  const xx = c * (1 - Math.abs((hp % 2) - 1))
  let rn = 0, gn = 0, bn = 0
  if (hp < 1) { rn = c; gn = xx } else if (hp < 2) { rn = xx; gn = c } else if (hp < 3) { gn = c; bn = xx } else if (hp < 4) { gn = xx; bn = c } else if (hp < 5) { rn = xx; bn = c } else { rn = c; bn = xx }
  const m = l - c / 2
  return [clamp8((rn + m) * 255), clamp8((gn + m) * 255), clamp8((bn + m) * 255)]
}

/** Lightroom-style Color Mix: per-hue-range hue/saturation/luminance shifts
 *  with soft falloff between the six range centers. */
export function opColorMix(img: ImageData, ranges: ColorMixRange[]): ImageData {
  const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height)
  const d = img.data
  const o = out.data
  const n = img.width * img.height
  const per = ranges.length >= 6 ? ranges.slice(0, 6) : [...ranges, ...new Array(6 - ranges.length).fill({})]
  const active = per.map((r) => ({ h: r?.h ?? 0, s: r?.s ?? 0, l: r?.l ?? 0 }))
  if (!active.some((r) => r.h !== 0 || r.s !== 0 || r.l !== 0)) return out
  for (let i = 0; i < n; i++) {
    const r = d[i * 4]
    const g = d[i * 4 + 1]
    const b = d[i * 4 + 2]
    o[i * 4 + 3] = d[i * 4 + 3]
    const [h0, s0, l0] = rgbToHsl(r, g, b)
    if (s0 < 0.06) continue /* near-grayscale pixels: nothing to mix */
    let dh = 0, ds = 0, dl = 0, wsum = 0
    for (let k = 0; k < 6; k++) {
      const pk = active[k]
      if (pk.h === 0 && pk.s === 0 && pk.l === 0) continue
      let dist = Math.abs(h0 - CM_CENTERS[k])
      if (dist > 180) dist = 360 - dist
      if (dist >= 60) continue /* 120° window, cosine falloff */
      const w = 0.5 + 0.5 * Math.cos((dist / 60) * Math.PI)
      wsum += w
      dh += (pk.h / 100) * 40 * w
      ds += (pk.s / 100) * w
      dl += (pk.l / 100) * w
    }
    if (wsum <= 0) continue
    const h1 = h0 + dh / wsum
    const s1 = Math.max(0, Math.min(1, s0 + ds / wsum))
    const l1 = Math.max(0, Math.min(1, l0 + (dl / wsum) * 0.5))
    const [nr, ng, nb] = hslToRgb(h1, s1, l1)
    o[i * 4] = nr
    o[i * 4 + 1] = ng
    o[i * 4 + 2] = nb
  }
  return out
}

/* --------------------------------------------------------- auto levels */

/** Histogram auto-levels: per-channel 0.4% clip detection + full-range
 *  stretch, blended with the original by `strength` (0..100). */
export function opAutoLevels(img: ImageData, strength = 80): ImageData {
  const d = img.data
  const n = img.width * img.height
  if (n === 0) return img
  const cut = Math.max(1, Math.round(n * 0.004))
  const hists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  for (let i = 0; i < n; i++) {
    hists[0][d[i * 4]]++
    hists[1][d[i * 4 + 1]]++
    hists[2][d[i * 4 + 2]]++
  }
  const bounds: Array<[number, number]> = hists.map((h) => {
    let lo = 0
    let acc = 0
    for (let v = 0; v < 256; v++) { acc += h[v]; if (acc > cut) { lo = v; break } }
    let hi = 255
    acc = 0
    for (let v = 255; v >= 0; v--) { acc += h[v]; if (acc > cut) { hi = v; break } }
    if (hi - lo < 8) { lo = 0; hi = 255 }
    return [lo, hi]
  })
  const st = Math.max(0, Math.min(100, strength)) / 100
  const out = new ImageData(new Uint8ClampedArray(d), img.width, img.height)
  const o = out.data
  for (let i = 0; i < n; i++) {
    o[i * 4 + 3] = d[i * 4 + 3]
    for (let c = 0; c < 3; c++) {
      const [lo, hi] = bounds[c]
      const v = d[i * 4 + c]
      const stretched = ((v - lo) / (hi - lo)) * 255
      o[i * 4 + c] = clamp8(v + (stretched - v) * st)
    }
  }
  return out
}

/* ---------------------------------------------------------- tilt shift */

export interface TiltShiftP {
  blur?: number // 0..100 max blur strength
  fy?: number // focus band center Y, 0..100 (% of height)
  band?: number // sharp band height, 5..90 (% of height)
  boost?: number // saturation boost applied to the sharp band, 0..100
}

/** Tilt-shift / miniature effect: everything outside a horizontal focus band
 *  melts into a smooth blur while the band gets a saturation boost. */
export function opTiltShiftCanvas(src: HTMLCanvasElement, p: TiltShiftP): HTMLCanvasElement {
  const w = src.width
  const h = src.height
  const blur = Math.max(0, Math.min(100, p.blur ?? 45))
  const boost = Math.max(0, Math.min(100, p.boost ?? 25))
  const fy = Math.max(0, Math.min(100, p.fy ?? 50)) / 100
  const band = Math.max(5, Math.min(90, p.band ?? 30)) / 100
  const center = fy * h
  const half = (band * h) / 2
  const feather = Math.max(h * 0.08, 24)

  /* sharp copy, saturation-boosted, masked to the band */
  const sharp = makeCanvas(w, h)
  const sx = ctxOf(sharp)
  if (boost > 0) sx.filter = `saturate(${1 + boost / 100})`
  sx.drawImage(src, 0, 0)
  sx.filter = 'none'
  const grad = sx.createLinearGradient(0, center - half - feather, 0, center + half + feather)
  grad.addColorStop(0, 'rgba(0,0,0,1)')
  grad.addColorStop(0.5, 'rgba(0,0,0,0)')
  grad.addColorStop(1, 'rgba(0,0,0,1)')
  sx.globalCompositeOperation = 'destination-out'
  sx.fillStyle = grad
  sx.fillRect(0, 0, w, h)
  sx.globalCompositeOperation = 'source-over'

  /* blurred base, sharp band composited on top */
  const out = makeCanvas(w, h)
  const x = ctxOf(out)
  if (blur >= 1) x.drawImage(blurCanvas(src, Math.max(1, (blur / 100) * Math.min(w, h) * 0.09)), 0, 0)
  else x.drawImage(src, 0, 0)
  x.drawImage(sharp, 0, 0)
  return out
}
