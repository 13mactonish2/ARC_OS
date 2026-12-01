// REDSEC 8.0 — Enna E/Dtor: the OS photo editing studio.
// The old "web inside the app" (iPiccy iframe) is GONE FOREVER. Enna E/Dtor is
// a real Krita-class canvas engine built into the OS:
//   · 6 BRUSH ENGINES — Pixel, Soft, Chalk, Spray, Ribbon, Shape — each with
//     size / opacity / stabilizer controls, exactly like Krita's engines.
//   · BRUSH STABILIZER — weighted smoothing for clean line art and inking.
//   · SYMMETRY & MIRRORING — horizontal, vertical, quad and radial modes.
//   · POP-UP PALETTE — right-click the canvas for the circular quick wheel:
//     favorite colors, brush size, engine and symmetry without leaving the art.
//   · LAYER MANAGEMENT — non-destructive layers with opacity, blend modes,
//     reorder, duplicate, merge-down and per-layer visibility.
//   · FILTERS — brightness, contrast, saturation, hue, blur, sharpen,
//     grayscale, invert, sepia, pixelate — live-previewed before apply.
//   · CONCEPT LAB — the new-generation photo concepts, all real engines:
//     Datamosh (pixel sort / block mosh / melt), Blob Tracking (CV HUD),
//     Flash Light (torch beam), Receipt Ticket (thermal print), CRT Screen,
//     One-Bit Dither (Floyd–Steinberg / Atkinson / Bayer / halftone) and
//     Pink Phosphor (rose monochrome monitor).
//   · TRANSFORMS — rotate 90, flip H/V, canvas resize.
//   · AI STUDIO — conversational editing: the vision model first READS the
//     photo, then the user types any customization they want (tones, looks,
//     filters, crops, blurs, frames) and the plan is applied locally through
//     the same clamped engine as every manual tool. Fully undoable.
//   · FILE SUPPORT — opens PNG/JPG/WEBP/GIF/BMP straight from the OS File
//     Manager ("Open with Enna E/Dtor") and saves back into the OS vault.
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Brush, Eraser, Minus, Plus, MinusSquare, Undo2, Redo2, Save, FolderOpen,
  Trash2, Copy, Eye, EyeOff, ChevronUp, ChevronDown, Layers, Pipette,
  Type as TypeIcon, Crop, Move, Slash, Square, Circle as CircleIcon, PaintBucket,
  Sparkles, FlipHorizontal, FlipVertical, RotateCw, X, Loader2, Wand2, Maximize,
  Aperture, SlidersHorizontal, Focus, Spline, Thermometer, Activity, Contrast,
  Moon, Camera, PersonStanding, Grip, Zap, Frame, Expand, Move3d, Bandage,
  Crosshair, Blend, Waves, Scan, Flashlight, Receipt, Tv, Binary, Flower2,
  Palette, BarChart3, Orbit, Bot, Send, RotateCcw,
} from 'lucide-react'
import { AppShell, Toolbar, TBtn } from './_shared'
import { LogoEnna } from '../Logos'
import { useOS } from '@/lib/os/store'
import { fs, fsLoad } from '@/lib/os/fs'
import type { FSNode } from '@/lib/os/fs'
import {
  opTune, opDetails, opWhiteBalance, opTonalContrast, opVignette,
  opCurves, buildCurveLut, opBw, bwPreset, opNoir, opVintage,
  opGlowCanvas, opLensBlurCanvas, opHdrCanvas, opGrungeCanvas, opSkinSmooth,
  healSpot, applyAdjustMask, applySelective,
  opDatamoshCanvas, opBlobCanvas, opFlashCanvas, opReceiptCanvas,
  opCrtCanvas, opDitherCanvas, opPhosphorCanvas,
  type AdjustKind, type SelectivePoint,
  rotateFineCanvas, perspectiveCanvas, colorExpandCanvas, mirrorExpandCanvas,
  frameOverlayCanvas, framePadFor, FRAME_STYLES, blendCoverCanvas, BLEND_MODES,
  LOOKS, applyLookCanvas, canvasFromImageData, imageDataOf,
  opColorMix, opAutoLevels, opTiltShiftCanvas, type ColorMixRange,
} from '@/lib/os/photon'

/* ================================================================ */
/* types + engine constants                                         */
/* ================================================================ */

type ToolId = 'brush' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'fill' | 'picker' | 'text' | 'crop' | 'pan'
type EngineId = 'pixel' | 'soft' | 'chalk' | 'spray' | 'ribbon' | 'shape'
type SymmetryMode = 'none' | 'h' | 'v' | 'quad' | 'radial'
type BlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity'

interface Layer {
  id: string
  name: string
  visible: boolean
  opacity: number
  blend: BlendMode
  canvas: HTMLCanvasElement
}

interface FilterState {
  brightness: number // 100 = neutral
  contrast: number
  saturation: number
  hue: number // deg
  blur: number // px
}

const NEUTRAL_FILTER: FilterState = { brightness: 100, contrast: 100, saturation: 100, hue: 0, blur: 0 }

const ENGINE_LABEL: Record<EngineId, string> = {
  pixel: 'Pixel — hard anti-aliased ink',
  soft: 'Soft — airbrushed gradients',
  chalk: 'Chalk — grainy textured strokes',
  spray: 'Spray — scattered paint dots',
  ribbon: 'Ribbon — velocity calligraphy',
  shape: 'Shape — filled brush dabs',
}

const SYM_LABEL: Record<SymmetryMode, string> = {
  none: 'Off',
  h: 'Horizontal mirror',
  v: 'Vertical mirror',
  quad: 'Quad (mandala)',
  radial: 'Radial ×6',
}

const PALETTE_COLORS = [
  '#0f0f10', '#ffffff', '#ef4444', '#f97316', '#facc15', '#22c55e',
  '#14b8a6', '#8b5cf6', '#ec4899', '#78716c', '#f43f5e', '#84cc16',
]

const TOOL_ITEMS: Array<{ id: ToolId; icon: React.ReactNode; label: string; key: string }> = [
  { id: 'brush', icon: <Brush className="h-4 w-4" />, label: 'Brush engines', key: 'B' },
  { id: 'eraser', icon: <Eraser className="h-4 w-4" />, label: 'Eraser', key: 'E' },
  { id: 'fill', icon: <PaintBucket className="h-4 w-4" />, label: 'Fill bucket', key: 'G' },
  { id: 'picker', icon: <Pipette className="h-4 w-4" />, label: 'Color picker', key: 'I' },
  { id: 'line', icon: <Slash className="h-4 w-4" />, label: 'Line', key: 'L' },
  { id: 'rect', icon: <Square className="h-4 w-4" />, label: 'Rectangle', key: 'R' },
  { id: 'ellipse', icon: <CircleIcon className="h-4 w-4" />, label: 'Ellipse', key: 'O' },
  { id: 'text', icon: <TypeIcon className="h-4 w-4" />, label: 'Text', key: 'T' },
  { id: 'crop', icon: <Crop className="h-4 w-4" />, label: 'Crop', key: 'C' },
  { id: 'pan', icon: <Move className="h-4 w-4" />, label: 'Pan view', key: 'H' },
]

/* ================================================================ */
/* Photo Lab — pro photo engine (tune / details / curves / HDR …)   */
/* ================================================================ */

type LabToolId =
  | 'tune' | 'details' | 'curves' | 'whitebalance' | 'tonalcontrast'
  | 'crop' | 'rotate' | 'perspective' | 'expand' | 'heal' | 'selective' | 'adjustbrush'
  | 'vignette' | 'textstyles' | 'frames' | 'lensblur' | 'glow' | 'hdr' | 'grunge'
  | 'bw' | 'noir' | 'vintage' | 'doubleexposure' | 'portrait'
  | 'datamosh' | 'blobtrack' | 'flashlight' | 'receipt' | 'crt' | 'dither' | 'phosphor'
  | 'colormix' | 'tiltshift' | 'autolevels'

type TextFamily = 'sans' | 'serif' | 'mono' | 'display'

const LAB_LABEL: Record<LabToolId, string> = {
  tune: 'Tune Image',
  details: 'Details',
  curves: 'Curves',
  whitebalance: 'White Balance',
  tonalcontrast: 'Tonal Contrast',
  crop: 'Crop',
  rotate: 'Rotate & Straighten',
  perspective: 'Perspective',
  expand: 'Expand',
  heal: 'Heal',
  selective: 'Selective',
  adjustbrush: 'Adjust Brush',
  vignette: 'Vignette',
  textstyles: 'Text',
  frames: 'Frames',
  lensblur: 'Lens Blur',
  glow: 'Glamour Glow',
  hdr: 'HDR Scape',
  grunge: 'Grunge',
  bw: 'Black & White',
  noir: 'Noir',
  vintage: 'Vintage',
  doubleexposure: 'Double Exposure',
  portrait: 'Portrait',
  datamosh: 'Datamosh',
  blobtrack: 'Blob Tracking',
  flashlight: 'Flash Light',
  receipt: 'Receipt Ticket',
  crt: 'CRT Screen',
  dither: 'One-Bit Dither',
  phosphor: 'Pink Phosphor',
  colormix: 'Color Mix',
  tiltshift: 'Tilt-Shift',
  autolevels: 'Auto Levels',
}

const LAB_TOOLS: Array<{ id: LabToolId; icon: React.ReactNode; label: string }> = [
  { id: 'tune', icon: <SlidersHorizontal className="h-4 w-4" />, label: 'Tune Image' },
  { id: 'details', icon: <Focus className="h-4 w-4" />, label: 'Details' },
  { id: 'curves', icon: <Spline className="h-4 w-4" />, label: 'Curves' },
  { id: 'whitebalance', icon: <Thermometer className="h-4 w-4" />, label: 'White Balance' },
  { id: 'tonalcontrast', icon: <Activity className="h-4 w-4" />, label: 'Tonal Contrast' },
  { id: 'crop', icon: <Crop className="h-4 w-4" />, label: 'Crop' },
  { id: 'rotate', icon: <RotateCw className="h-4 w-4" />, label: 'Rotate' },
  { id: 'perspective', icon: <Move3d className="h-4 w-4" />, label: 'Perspective' },
  { id: 'expand', icon: <Expand className="h-4 w-4" />, label: 'Expand' },
  { id: 'heal', icon: <Bandage className="h-4 w-4" />, label: 'Heal' },
  { id: 'selective', icon: <Crosshair className="h-4 w-4" />, label: 'Selective' },
  { id: 'adjustbrush', icon: <Brush className="h-4 w-4" />, label: 'Adjust Brush' },
  { id: 'vignette', icon: <CircleIcon className="h-4 w-4" />, label: 'Vignette' },
  { id: 'textstyles', icon: <TypeIcon className="h-4 w-4" />, label: 'Text' },
  { id: 'frames', icon: <Frame className="h-4 w-4" />, label: 'Frames' },
  { id: 'lensblur', icon: <Aperture className="h-4 w-4" />, label: 'Lens Blur' },
  { id: 'glow', icon: <Sparkles className="h-4 w-4" />, label: 'Glamour Glow' },
  { id: 'hdr', icon: <Zap className="h-4 w-4" />, label: 'HDR Scape' },
  { id: 'grunge', icon: <Grip className="h-4 w-4" />, label: 'Grunge' },
  { id: 'bw', icon: <Contrast className="h-4 w-4" />, label: 'B & W' },
  { id: 'noir', icon: <Moon className="h-4 w-4" />, label: 'Noir' },
  { id: 'vintage', icon: <Camera className="h-4 w-4" />, label: 'Vintage' },
  { id: 'doubleexposure', icon: <Blend className="h-4 w-4" />, label: 'Double Exp.' },
  { id: 'portrait', icon: <PersonStanding className="h-4 w-4" />, label: 'Portrait' },
  { id: 'datamosh', icon: <Waves className="h-4 w-4" />, label: 'Datamosh' },
  { id: 'blobtrack', icon: <Scan className="h-4 w-4" />, label: 'Blob Track' },
  { id: 'flashlight', icon: <Flashlight className="h-4 w-4" />, label: 'Flash Light' },
  { id: 'receipt', icon: <Receipt className="h-4 w-4" />, label: 'Receipt' },
  { id: 'crt', icon: <Tv className="h-4 w-4" />, label: 'CRT' },
  { id: 'dither', icon: <Binary className="h-4 w-4" />, label: '1-Bit Dither' },
  { id: 'phosphor', icon: <Flower2 className="h-4 w-4" />, label: 'Pink Phosphor' },
  { id: 'colormix', icon: <Palette className="h-4 w-4" />, label: 'Color Mix' },
  { id: 'tiltshift', icon: <Orbit className="h-4 w-4" />, label: 'Tilt-Shift' },
  { id: 'autolevels', icon: <BarChart3 className="h-4 w-4" />, label: 'Auto Levels' },
]

const LAB_DEFAULTS: Record<LabToolId, Record<string, number>> = {
  tune: { brightness: 0, contrast: 0, saturation: 0, ambiance: 0, highlights: 0, shadows: 0, warmth: 0 },
  details: { structure: 0, sharpening: 0 },
  curves: { ch: 3, sh: 0, mid: 0, hi: 0 },
  whitebalance: { temp: 0, tint: 0 },
  tonalcontrast: { highlights: 0, midtones: 0, shadows: 0 },
  crop: {},
  rotate: { deg: 0 },
  perspective: { vertical: 0, horizontal: 0 },
  expand: { pad: 80, mode: 0 },
  heal: { radius: 26 },
  selective: { radius: 180 },
  adjustbrush: { strength: 35, size: 48 },
  vignette: { strength: 35 },
  textstyles: {},
  frames: { style: 0, width: 48 },
  lensblur: { blur: 45, fx: 50, fy: 50, fr: 35 },
  glow: { glow: 40, saturation: 0 },
  hdr: { strength: 55, brightness: 0, saturation: 10 },
  grunge: { style: 0, strength: 40, randomness: 50 },
  bw: { preset: 0 },
  noir: { filter: 0, strength: 60, grain: 14, vignette: 22 },
  vintage: { style: 0, strength: 100, grain: -1, brightness: 0, saturation: 0, vignette: -1 },
  doubleexposure: { mode: 0, opacity: 60 },
  portrait: { smooth: 45, clarity: 10 },
  datamosh: { style: 0, intensity: 55, threshold: 62, seed: 7 },
  blobtrack: { sensitivity: 62, minsize: 4, hud: 0 },
  flashlight: { fx: 50, fy: 42, size: 34, intensity: 70 },
  receipt: { style: 0, dots: 5, fade: 30, gaps: 55 },
  crt: { curvature: 45, scan: 60, grille: 45, glow: 35, noise: 12 },
  dither: { algo: 0, tone: 0, block: 3, gain: 30 },
  phosphor: { style: 0, glow: 45, scan: 55, noise: 10 },
  colormix: { cmSel: 0, cmh0: 0, cmh1: 0, cmh2: 0, cmh3: 0, cmh4: 0, cmh5: 0, cms0: 0, cms1: 0, cms2: 0, cms3: 0, cms4: 0, cms5: 0, cml0: 0, cml1: 0, cml2: 0, cml3: 0, cml4: 0, cml5: 0 },
  tiltshift: { blur: 45, fy: 50, band: 30, boost: 25 },
  autolevels: { strength: 80 },
}

const LAB_INTERACT_TOOLS = new Set<LabToolId>(['heal', 'selective', 'adjustbrush'])
const LAB_DONE_TOOLS = new Set<LabToolId>(['heal', 'adjustbrush'])
const LAB_DOCWIDE_TOOLS = new Set<LabToolId>(['rotate', 'perspective', 'expand', 'frames'])

const CROP_ASPECTS: Array<{ label: string; r: number | null }> = [
  { label: 'Free', r: null },
  { label: '1:1', r: 1 },
  { label: '4:3', r: 4 / 3 },
  { label: '3:2', r: 3 / 2 },
  { label: '16:9', r: 16 / 9 },
  { label: '9:16', r: 9 / 16 },
  { label: '3:4', r: 3 / 4 },
]

const BW_KEYS = ['neutral', 'contrast', 'dark', 'bright', 'hard', 'film']
const BW_LABELS = ['Neutral', 'Contrast', 'Dark', 'Bright', 'Hard', 'Film']
const NOIR_KEYS = ['red', 'yellow', 'green', 'blue', 'teal']
const NOIR_LABELS = ['Red', 'Yellow', 'Green', 'Blue', 'Teal']
const VINTAGE_NAMES = ['Retro', 'Frost', 'Amber', 'Ghost', 'Dusk', 'Rose', 'Mint', 'Dream', 'Dust', 'Indigo', 'Sunset', 'Silver']
const CURVE_PRESETS: Array<{ label: string; sh: number; mid: number; hi: number }> = [
  { label: 'Auto', sh: -10, mid: 8, hi: 6 },
  { label: 'Film', sh: 26, mid: 0, hi: -16 },
  { label: 'Punch', sh: -18, mid: 14, hi: 12 },
]
const TEXT_FAMILIES: Record<TextFamily, string> = {
  sans: 'ui-sans-serif, system-ui, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'Consolas, "JetBrains Mono", monospace',
  display: '"Arial Black", Impact, sans-serif',
}

function makeLayerCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = makeLayerCanvas(src.width, src.height)
  c.getContext('2d')!.drawImage(src, 0, 0)
  return c
}

function uid(): string {
  return `l${Date.now()}${Math.random().toString(36).slice(2, 5)}`
}

function checkerDataUrl(): string {
  const c = makeLayerCanvas(16, 16)
  const x = c.getContext('2d')!
  x.fillStyle = '#2a2a2e'
  x.fillRect(0, 0, 16, 16)
  x.fillStyle = '#232327'
  x.fillRect(0, 0, 8, 8)
  x.fillRect(8, 8, 8, 8)
  return c.toDataURL()
}

/* flat labParams → the six Color Mix ranges (cmh0..5 / cms0..5 / cml0..5) */
function colorMixRanges(p: Record<string, number>): ColorMixRange[] {
  return [0, 1, 2, 3, 4, 5].map((i) => ({ h: p[`cmh${i}`] ?? 0, s: p[`cms${i}`] ?? 0, l: p[`cml${i}`] ?? 0 }))
}

/* ================================================================ */
/* main app                                                         */
/* ================================================================ */

export default function PhotoEditorApp({ args }: { winId: string; args?: Record<string, unknown> }) {
  const notify = useOS((s) => s.notify)

  /* ---------- document state ---------- */
  const [docW, setDocW] = useState(1280)
  const [docH, setDocH] = useState(800)
  const [layers, setLayers] = useState<Layer[]>([])
  const [activeId, setActiveId] = useState('')
  const [docName, setDocName] = useState('Untitled artwork')

  /* ---------- tool state ---------- */
  const [tool, setTool] = useState<ToolId>('brush')
  const [engine, setEngine] = useState<EngineId>('soft')
  const [color, setColor] = useState('#f43f5e')
  const [recentColors, setRecentColors] = useState<string[]>(PALETTE_COLORS.slice(0, 6))
  const [brushSize, setBrushSize] = useState(18)
  const [brushOpacity, setBrushOpacity] = useState(1)
  const [stabilizer, setStabilizer] = useState(true)
  const [stabilizerStrength, setStabilizerStrength] = useState(0.55)
  const [symmetry, setSymmetry] = useState<SymmetryMode>('none')
  const [fontSize, setFontSize] = useState(48)

  /* ---------- filters (live preview on active layer) ---------- */
  const [filter, setFilter] = useState<FilterState>(NEUTRAL_FILTER)
  const [showFilters, setShowFilters] = useState(false)

  /* ---------- view state ---------- */
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null)
  const [paletteOpen, setPaletteOpen] = useState<{ x: number; y: number } | null>(null)

  /* ---------- history ---------- */
  const undoStack = useRef<Array<{ layerId: string; data: ImageData }>>([])
  const redoStack = useRef<Array<{ layerId: string; data: ImageData }>>([])
  const [histTick, setHistTick] = useState(0)

  /* ---------- io ---------- */
  const [busy, setBusy] = useState('')
  const [openDialog, setOpenDialog] = useState(false)
  const [osImages, setOsImages] = useState<FSNode[]>([])
  const [exportKind, setExportKind] = useState<'png' | 'jpeg' | 'webp'>('png')

  /* ---------- text tool ---------- */
  const [textInput, setTextInput] = useState<{ x: number; y: number; value: string } | null>(null)

  /* ---------- crop ---------- */
  const cropStart = useRef<{ x: number; y: number } | null>(null)
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [cropAspect, setCropAspect] = useState<number | null>(null)

  /* ---------- Photo Lab (pro photo engine) ---------- */
  const [labOpen, setLabOpen] = useState(false)
  const [labTool, setLabTool] = useState<LabToolId | null>(null)
  const [labParams, setLabParams] = useState<Record<string, number>>({})
  const [editStack, setEditStack] = useState<string[]>([])
  const [selPoints, setSelPoints] = useState<SelectivePoint[]>([])
  const [selActive, setSelActive] = useState(-1)
  const [labInteract, setLabInteract] = useState<null | 'heal' | 'selective' | 'brush'>(null)
  const [adjKind, setAdjKind] = useState<AdjustKind>('dodge')
  const [showHist, setShowHist] = useState(false)
  const [compareOn, setCompareOn] = useState(false)
  const [expandColor, setExpandColor] = useState('#101014')
  const [frameColor, setFrameColor] = useState('#f5f2ea')
  const [overImgCanvas, setOverImgCanvas] = useState<HTMLCanvasElement | null>(null)
  const [textStyle, setTextStyle] = useState<{ family: TextFamily; outline: boolean; shadow: boolean }>({ family: 'sans', outline: false, shadow: true })
  const labCanvasRef = useRef<HTMLCanvasElement>(null)
  const curveCanvasRef = useRef<HTMLCanvasElement>(null)
  const histCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const healImgRef = useRef<ImageData | null>(null)
  const healHover = useRef<{ x: number; y: number } | null>(null)
  const labBaseRef = useRef<{ w: number; h: number; layers: Layer[] } | null>(null)
  const panning = useRef(false)
  const selDrag = useRef(-1)

  /* ---------- AI Studio (conversational photo editing) ---------- */
  type AiStep = { op: string; params: Record<string, number | string> }
  interface AiLogEntry { prompt: string; plan: string; steps: string[]; at: number }
  const [aiStudioOpen, setAiStudioOpen] = useState(false)
  const [aiPhase, setAiPhase] = useState<'idle' | 'reading' | 'ready' | 'working'>('idle')
  const [aiRead, setAiRead] = useState('')
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiPlan, setAiPlan] = useState('')
  const [aiSteps, setAiSteps] = useState<string[]>([])
  const [aiLog, setAiLog] = useState<AiLogEntry[]>([])
  const [aiError, setAiError] = useState('')
  const [aiHasBase, setAiHasBase] = useState(false)
  const aiBaseRef = useRef<{ w: number; h: number; layers: Layer[] } | null>(null)

  /* ---------- stroke engine refs ---------- */
  const viewRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const drawing = useRef(false)
  const lastPt = useRef<{ x: number; y: number; t: number } | null>(null)
  const smoothPt = useRef<{ x: number; y: number } | null>(null)
  const shapeStart = useRef<{ x: number; y: number } | null>(null)
  const spaceDown = useRef(false)
  const [checker, setChecker] = useState('')

  const activeLayer = useMemo(() => layers.find((l) => l.id === activeId) || null, [layers, activeId])
  const filterCss = useMemo(() => {
    const f = filter
    const parts: string[] = []
    if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`)
    if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`)
    if (f.saturation !== 100) parts.push(`saturate(${f.saturation}%)`)
    if (f.hue !== 0) parts.push(`hue-rotate(${f.hue}deg)`)
    if (f.blur > 0) parts.push(`blur(${f.blur}px)`)
    return parts.join(' ') || 'none'
  }, [filter])

  /* ---------- init / open-from-file-manager ---------- */
  /** every document-scoped state resets here so nothing leaks across docs */
  const resetDocScopedState = useCallback(() => {
    setFilter(NEUTRAL_FILTER)
    setShowFilters(false)
    setLabOpen(false)
    setLabTool(null)
    setLabInteract(null)
    setSelPoints([])
    setSelActive(-1)
    setOverImgCanvas(null)
    setCropRect(null)
    setCropAspect(null)
    setTextInput(null)
    setPaletteOpen(null)
    maskCanvasRef.current = null
    healImgRef.current = null
    cropStart.current = null
    shapeStart.current = null
    selDrag.current = -1
    panning.current = false
    setAiStudioOpen(false)
    setAiPhase('idle')
    setAiRead('')
    setAiPrompt('')
    setAiPlan('')
    setAiSteps([])
    setAiLog([])
    setAiError('')
    setAiHasBase(false)
    aiBaseRef.current = null
  }, [])

  const newDoc = useCallback((w: number, h: number, fill?: string) => {
    const base = makeLayerCanvas(w, h)
    if (fill) {
      const x = base.getContext('2d')!
      x.fillStyle = fill
      x.fillRect(0, 0, w, h)
    }
    const layer: Layer = { id: uid(), name: fill ? 'Background' : 'Paint layer', visible: true, opacity: 1, blend: 'source-over', canvas: base }
    resetDocScopedState()
    setLayers([layer])
    setActiveId(layer.id)
    setDocW(w)
    setDocH(h)
    undoStack.current = []
    redoStack.current = []
    setHistTick((t) => t + 1)
    labBaseRef.current = { w, h, layers: [{ ...layer, canvas: cloneCanvas(base) }] }
    setEditStack([])
    setPan({ x: 0, y: 0 })
    fitZoom(w, h)
  }, [resetDocScopedState])

  const fitZoom = useCallback((w: number, h: number) => {
    const stage = stageRef.current
    if (!stage) return
    const zw = (stage.clientWidth - 80) / w
    const zh = (stage.clientHeight - 80) / h
    setZoom(Math.max(0.05, Math.min(4, Math.min(zw, zh))))
    setPan({ x: 0, y: 0 })
  }, [])

  const loadBlob = useCallback(async (blob: Blob, name: string) => {
    setBusy('Opening image…')
    try {
      const url = URL.createObjectURL(blob)
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const i = new Image()
        i.onload = () => res(i)
        i.onerror = () => rej(new Error('decode failed'))
        i.src = url
      })
      // proportional downscale — never distort the aspect ratio
      const k = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight))
      const w = Math.max(1, Math.round(img.naturalWidth * k))
      const h = Math.max(1, Math.round(img.naturalHeight * k))
      const base = makeLayerCanvas(w, h)
      base.getContext('2d')!.drawImage(img, 0, 0, w, h)
      const layer: Layer = { id: uid(), name: name.slice(0, 24), visible: true, opacity: 1, blend: 'source-over', canvas: base }
      resetDocScopedState()
      setLayers([layer])
      setActiveId(layer.id)
      setDocW(w)
      setDocH(h)
      setDocName(name.replace(/\.[a-z0-9]+$/i, '') || 'Artwork')
      undoStack.current = []
      redoStack.current = []
      setHistTick((t) => t + 1)
      labBaseRef.current = { w, h, layers: [{ ...layer, canvas: cloneCanvas(base) }] }
      setEditStack([])
      setPan({ x: 0, y: 0 })
      URL.revokeObjectURL(url)
      setTimeout(() => fitZoom(w, h), 30)
      notify({ title: 'Opened in Enna E/Dtor', body: name, kind: 'success', emoji: '🎨' })
    } catch {
      notify({ title: 'Could not open image', body: name, kind: 'error' })
    } finally {
      setBusy('')
    }
  }, [notify, resetDocScopedState, fitZoom])

  useEffect(() => {
    setChecker(checkerDataUrl())
    void fsLoad().then(() => {
      // pull images from the OS vault
      try {
        const imgs = fs.all().filter((n) => n.kind === 'file' && (fs.isImage(n)))
        setOsImages(imgs.slice(0, 60))
      } catch { /* vault not ready */ }
    })
    const nodeId = args?.nodeId as string | undefined
    if (nodeId) {
      void (async () => {
        try {
          await fsLoad()
          const node = fs.get(nodeId)
          const blob = node ? await fs.getBlob(nodeId) : null
          if (node && blob) void loadBlob(blob, node.name)
          else newDoc(1280, 800, '#ffffff') // missing vault node → still give a live canvas
        } catch {
          newDoc(1280, 800, '#ffffff')
        }
      })()
    } else {
      newDoc(1280, 800, '#ffffff')
    }
  }, [])

  /* ---------- compositing ---------- */
  const composite = useCallback(() => {
    const view = viewRef.current
    if (!view) return
    if (view.width !== docW || view.height !== docH) {
      view.width = docW
      view.height = docH
    }
    const x = view.getContext('2d')!
    x.clearRect(0, 0, docW, docH)
    x.imageSmoothingEnabled = true
    for (const l of layers) {
      if (!l.visible) continue
      x.save()
      x.globalAlpha = l.opacity
      x.globalCompositeOperation = l.id === activeId && filterCss !== 'none' ? 'source-over' : l.blend
      if (l.id === activeId && filterCss !== 'none') {
        x.filter = filterCss
      }
      x.drawImage(l.canvas, 0, 0)
      x.restore()
    }
  }, [layers, docW, docH, activeId, filterCss])

  useEffect(() => {
    composite()
  }, [composite, histTick])

  /* overlay (shape preview / crop marquee) */
  const drawOverlay = useCallback(() => {
    const ov = overlayRef.current
    if (!ov) return
    if (ov.width !== docW || ov.height !== docH) {
      ov.width = docW
      ov.height = docH
    }
    const x = ov.getContext('2d')!
    x.clearRect(0, 0, docW, docH)
    if (shapeStart.current && (tool === 'line' || tool === 'rect' || tool === 'ellipse')) {
      const s = shapeStart.current
      const e = lastPt.current || s
      x.strokeStyle = color
      x.lineWidth = Math.max(1.5, brushSize / 3)
      x.setLineDash([6, 5])
      x.beginPath()
      if (tool === 'line') {
        x.moveTo(s.x, s.y)
        x.lineTo(e.x, e.y)
      } else if (tool === 'rect') {
        x.rect(Math.min(s.x, e.x), Math.min(s.y, e.y), Math.abs(e.x - s.x), Math.abs(e.y - s.y))
      } else {
        x.ellipse((s.x + e.x) / 2, (s.y + e.y) / 2, Math.abs(e.x - s.x) / 2, Math.abs(e.y - s.y) / 2, 0, 0, Math.PI * 2)
      }
      x.stroke()
    }
    if (labInteract === 'heal' && healHover.current) {
      const hr = Math.max(6, labParams.radius ?? 26)
      x.strokeStyle = '#34d399'
      x.lineWidth = 1.6 / Math.max(zoom, 0.05)
      x.beginPath()
      x.arc(healHover.current.x, healHover.current.y, hr, 0, Math.PI * 2)
      x.stroke()
    }
    if (labInteract === 'brush' && maskCanvasRef.current) {
      x.globalAlpha = 0.5
      x.drawImage(maskCanvasRef.current, 0, 0)
      x.globalAlpha = 1
    }
    if (selPoints.length) {
      const R = Math.max(60, labParams.radius ?? 180)
      for (let i = 0; i < selPoints.length; i++) {
        const sp = selPoints[i]
        const sel = i === selActive
        const z = Math.max(zoom, 0.05)
        x.strokeStyle = sel ? '#f0abfc' : 'rgba(240,171,252,0.45)'
        x.globalAlpha = 0.28
        x.lineWidth = 1.4 / z
        x.beginPath()
        x.arc(sp.x, sp.y, R, 0, Math.PI * 2)
        x.stroke()
        x.globalAlpha = 1
        x.lineWidth = (sel ? 2.4 : 1.5) / z
        x.beginPath()
        x.arc(sp.x, sp.y, 11 / z, 0, Math.PI * 2)
        x.stroke()
        x.beginPath()
        x.moveTo(sp.x - 5 / z, sp.y)
        x.lineTo(sp.x + 5 / z, sp.y)
        x.moveTo(sp.x, sp.y - 5 / z)
        x.lineTo(sp.x, sp.y + 5 / z)
        x.stroke()
      }
    }
    if (cropRect) {
      x.strokeStyle = '#f0abfc'
      x.setLineDash([8, 6])
      x.lineWidth = 2 / Math.max(zoom, 0.05)
      x.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h)
      x.fillStyle = 'rgba(0,0,0,0.45)'
      x.fillRect(0, 0, docW, cropRect.y)
      x.fillRect(0, cropRect.y + cropRect.h, docW, docH - cropRect.y - cropRect.h)
      x.fillRect(0, cropRect.y, cropRect.x, cropRect.h)
      x.fillRect(cropRect.x + cropRect.w, cropRect.y, docW - cropRect.x - cropRect.w, cropRect.h)
    }
  }, [docW, docH, tool, color, brushSize, cropRect, zoom, labInteract, labParams, selPoints, selActive])

  useEffect(() => {
    drawOverlay()
  }, [drawOverlay])

  /* ---------- history ---------- */
  const pushUndo = useCallback((layerId: string) => {
    const l = layers.find((v) => v.id === layerId)
    if (!l) return
    const ctx = l.canvas.getContext('2d')!
    undoStack.current.push({ layerId, data: ctx.getImageData(0, 0, l.canvas.width, l.canvas.height) })
    if (undoStack.current.length > 30) undoStack.current.shift()
    redoStack.current = []
    setHistTick((t) => t + 1)
  }, [layers])

  const doUndo = useCallback(() => {
    const entry = undoStack.current.pop()
    if (!entry) return
    const l = layers.find((v) => v.id === entry.layerId)
    if (!l) return
    const ctx = l.canvas.getContext('2d')!
    redoStack.current.push({ layerId: entry.layerId, data: ctx.getImageData(0, 0, l.canvas.width, l.canvas.height) })
    ctx.putImageData(entry.data, 0, 0)
    setHistTick((t) => t + 1)
  }, [layers])

  const doRedo = useCallback(() => {
    const entry = redoStack.current.pop()
    if (!entry) return
    const l = layers.find((v) => v.id === entry.layerId)
    if (!l) return
    const ctx = l.canvas.getContext('2d')!
    undoStack.current.push({ layerId: entry.layerId, data: ctx.getImageData(0, 0, l.canvas.width, l.canvas.height) })
    ctx.putImageData(entry.data, 0, 0)
    setHistTick((t) => t + 1)
  }, [layers])

  /* ---------- symmetry point set ---------- */
  const symmetryPoints = useCallback((p: { x: number; y: number }): Array<{ x: number; y: number }> => {
    switch (symmetry) {
      case 'h':
        return [p, { x: docW - p.x, y: p.y }]
      case 'v':
        return [p, { x: p.x, y: docH - p.y }]
      case 'quad':
        return [p, { x: docW - p.x, y: p.y }, { x: p.x, y: docH - p.y }, { x: docW - p.x, y: docH - p.y }]
      case 'radial': {
        const cx = docW / 2
        const cy = docH / 2
        const dx = p.x - cx
        const dy = p.y - cy
        const out = [{ x: p.x, y: p.y }]
        for (let a = 1; a < 6; a++) {
          const ang = (Math.PI * 2 * a) / 6
          out.push({ x: cx + dx * Math.cos(ang) - dy * Math.sin(ang), y: cy + dx * Math.sin(ang) + dy * Math.cos(ang) })
        }
        return out
      }
      default:
        return [p]
    }
  }, [symmetry, docW, docH])

  /* ---------- brush dab ---------- */
  const dab = useCallback((ctx: CanvasRenderingContext2D, p: { x: number; y: number }, pressure: number) => {
    const size = Math.max(1, brushSize * (0.35 + 0.65 * pressure))
    switch (engine) {
      case 'pixel': {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(p.x, p.y, size / 2, 0, Math.PI * 2)
        ctx.fill()
        break
      }
      case 'soft': {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, size / 2)
        g.addColorStop(0, color)
        g.addColorStop(0.55, `${color}66`)
        g.addColorStop(1, `${color}00`)
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(p.x, p.y, size / 2, 0, Math.PI * 2)
        ctx.fill()
        break
      }
      case 'chalk': {
        ctx.fillStyle = color
        const dots = Math.max(6, Math.round(size * 0.9))
        for (let i = 0; i < dots; i++) {
          const a = Math.random() * Math.PI * 2
          const r = Math.random() * size * 0.5
          ctx.globalAlpha = 0.35 + Math.random() * 0.4
          ctx.fillRect(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, 1.6, 1.6)
        }
        ctx.globalAlpha = 1
        break
      }
      case 'spray': {
        ctx.fillStyle = color
        for (let i = 0; i < Math.max(10, size); i++) {
          const a = Math.random() * Math.PI * 2
          const r = Math.pow(Math.random(), 0.5) * size * 0.8
          ctx.globalAlpha = 0.12 + Math.random() * 0.2
          ctx.beginPath()
          ctx.arc(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, 1.1, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = 1
        break
      }
      case 'ribbon': {
        ctx.strokeStyle = color
        ctx.lineCap = 'round'
        ctx.lineWidth = size * (0.25 + 0.75 * pressure)
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(p.x + 0.01, p.y + 0.01)
        ctx.stroke()
        break
      }
      case 'shape': {
        ctx.fillStyle = color
        ctx.strokeStyle = color
        ctx.lineWidth = size / 4
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(p.x - size / 2, p.y)
        ctx.lineTo(p.x + size / 2, p.y)
        ctx.stroke()
        break
      }
    }
  }, [engine, color, brushSize])

  /* ---------- stroke to layer (with eraser + symmetry) ---------- */
  const strokeTo = useCallback((from: { x: number; y: number } | null, to: { x: number; y: number }, pressure: number) => {
    const l = activeLayer
    if (!l) return
    const ctx = l.canvas.getContext('2d')!
    ctx.save()
    if (tool === 'eraser') ctx.globalCompositeOperation = 'destination-out'
    ctx.globalAlpha = tool === 'eraser' ? brushOpacity : brushOpacity
    if (from && engine !== 'spray' && engine !== 'chalk') {
      // interpolate between points for smooth lines
      const dist = Math.hypot(to.x - from.x, to.y - from.y)
      const steps = Math.max(1, Math.ceil(dist / Math.max(1.5, brushSize / 4)))
      for (let i = 1; i <= steps; i++) {
        const px = from.x + ((to.x - from.x) * i) / steps
        const py = from.y + ((to.y - from.y) * i) / steps
        for (const sp of symmetryPoints({ x: px, y: py })) dab(ctx, sp, pressure)
      }
    } else {
      for (const sp of symmetryPoints(to)) dab(ctx, sp, pressure)
    }
    ctx.restore()
  }, [activeLayer, tool, brushOpacity, engine, dab, symmetryPoints])

  /* ---------- pointer plumbing ---------- */
  const canvasPoint = useCallback((e: React.PointerEvent | React.MouseEvent | React.WheelEvent): { x: number; y: number } | null => {
    const c = viewRef.current
    if (!c) return null
    const r = c.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * docW
    const y = ((e.clientY - r.top) / r.height) * docH
    if (x < 0 || y < 0 || x > docW || y > docH) return null
    return { x, y }
  }, [docW, docH])

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (paletteOpen) {
      setPaletteOpen(null)
      return
    }
    if (textInput) return
    const p = canvasPoint(e)
    if (!p) return
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)

    // Photo Lab interactive tools take priority over painting tools
    if (labInteract === 'heal') {
      if (!activeLayer) return
      drawing.current = true
      if (editStack.length === 0) captureLabBase()
      pushUndo(activeLayer.id)
      const ctx = activeLayer.canvas.getContext('2d')!
      healImgRef.current = ctx.getImageData(0, 0, docW, docH)
      const hr = Math.max(6, labParams.radius ?? 26)
      healSpot(healImgRef.current, p.x, p.y, hr)
      const r = Math.ceil(hr) + 2
      const rx = Math.max(0, Math.floor(p.x - r))
      const ry = Math.max(0, Math.floor(p.y - r))
      ctx.putImageData(healImgRef.current, 0, 0, rx, ry, Math.min(docW - rx, r * 2 + 4), Math.min(docH - ry, r * 2 + 4))
      setHistTick((t) => t + 1)
      return
    }
    if (labInteract === 'selective') {
      // tap an existing control point to drag it, otherwise drop a new one
      const hitR = 26 / Math.max(zoom, 0.05)
      let hit = -1
      for (let i = selPoints.length - 1; i >= 0; i--) {
        const sp = selPoints[i]
        if (Math.hypot(sp.x - p.x, sp.y - p.y) <= Math.max(hitR, 14)) { hit = i; break }
      }
      if (hit >= 0) {
        setSelActive(hit)
        selDrag.current = hit
      } else {
        setSelPoints((pts) => [...pts, { x: p.x, y: p.y, b: 0, c: 0, s: 0, st: 0 }])
        setSelActive(selPoints.length)
        selDrag.current = -1
      }
      return
    }
    if (labInteract === 'brush') {
      if (!activeLayer) return
      drawing.current = true
      if (editStack.length === 0) captureLabBase()
      pushUndo(activeLayer.id)
      const mc = maskCanvasRef.current && maskCanvasRef.current.width === docW && maskCanvasRef.current.height === docH
        ? maskCanvasRef.current
        : makeLayerCanvas(docW, docH)
      maskCanvasRef.current = mc
      dabMask(mc.getContext('2d')!, p)
      lastPt.current = { x: p.x, y: p.y, t: performance.now() }
      drawOverlay()
      return
    }

    if (tool === 'pan' || spaceDown.current || e.button === 1) {
      drawing.current = false
      panning.current = true
      lastPt.current = { x: e.clientX, y: e.clientY, t: 0 } // reuse as pan origin (client coords)
      return
    }
    if (tool === 'picker') {
      const view = viewRef.current
      if (view) {
        const d = view.getContext('2d')!.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data
        if (d[3] > 0) {
          const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`
          setColor(hex)
          setRecentColors((rc) => [hex, ...rc.filter((c) => c !== hex)].slice(0, 10))
        }
      }
      return
    }
    if (tool === 'text') {
      setTextInput({ x: p.x, y: p.y, value: '' })
      return
    }
    if (tool === 'fill') {
      if (!activeLayer) return
      pushUndo(activeLayer.id)
      floodFill(activeLayer.canvas, p.x, p.y, color)
      setHistTick((t) => t + 1)
      return
    }
    if (tool === 'line' || tool === 'rect' || tool === 'ellipse') {
      shapeStart.current = p
      lastPt.current = { x: p.x, y: p.y, t: 0 }
      return
    }
    if (tool === 'crop') {
      cropStart.current = p
      setCropRect({ x: p.x, y: p.y, w: 0, h: 0 })
      return
    }
    // brush / eraser
    if (!activeLayer) return
    drawing.current = true
    pushUndo(activeLayer.id)
    smoothPt.current = p
    lastPt.current = { x: p.x, y: p.y, t: performance.now() }
    strokeTo(null, p, e.pressure || 0.6)
    setHistTick((t) => t + 1)
  }, [tool, paletteOpen, textInput, canvasPoint, activeLayer, pushUndo, strokeTo, labInteract, labParams, editStack, docW, docH, selPoints, zoom, drawOverlay])

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    const p = canvasPoint(e)
    setCursorPos(p)
    // panning
    if (!drawing.current && panning.current && lastPt.current) {
      const dx = e.clientX - lastPt.current.x
      const dy = e.clientY - lastPt.current.y
      lastPt.current = { x: e.clientX, y: e.clientY, t: 0 }
      setPan((v) => ({ x: v.x + dx, y: v.y + dy }))
      return
    }
    // Photo Lab: heal brush (live) + hover ring
    if (labInteract === 'heal') {
      healHover.current = p
      drawOverlay()
      if (drawing.current && p && healImgRef.current && activeLayer) {
        const hr = Math.max(6, labParams.radius ?? 26)
        healSpot(healImgRef.current, p.x, p.y, hr)
        const ctx = activeLayer.canvas.getContext('2d')!
        const r = Math.ceil(hr) + 2
        const rx = Math.max(0, Math.floor(p.x - r))
        const ry = Math.max(0, Math.floor(p.y - r))
        ctx.putImageData(healImgRef.current, 0, 0, rx, ry, Math.min(docW - rx, r * 2 + 4), Math.min(docH - ry, r * 2 + 4))
        setHistTick((t) => t + 1)
      }
      return
    }
    // Photo Lab: selective control-point dragging
    if (labInteract === 'selective') {
      if (selDrag.current >= 0 && p) {
        const idx = selDrag.current
        const cx = Math.max(0, Math.min(docW, p.x))
        const cy = Math.max(0, Math.min(docH, p.y))
        setSelPoints((pts) => pts.map((v, i) => (i === idx ? { ...v, x: cx, y: cy } : v)))
      }
      return
    }
    if (!p) return
    // Photo Lab: adjust-brush mask stroke
    if (labInteract === 'brush' && drawing.current && maskCanvasRef.current && lastPt.current) {
      const mctx = maskCanvasRef.current.getContext('2d')!
      const from = { x: lastPt.current.x, y: lastPt.current.y }
      const dist = Math.hypot(p.x - from.x, p.y - from.y)
      const steps = Math.max(1, Math.ceil(dist / Math.max(2, (labParams.size ?? 48) / 3)))
      for (let i = 1; i <= steps; i++) {
        dabMask(mctx, { x: from.x + ((p.x - from.x) * i) / steps, y: from.y + ((p.y - from.y) * i) / steps })
      }
      lastPt.current = { x: p.x, y: p.y, t: performance.now() }
      drawOverlay()
      return
    }
    if (tool === 'line' || tool === 'rect' || tool === 'ellipse') {
      lastPt.current = { x: p.x, y: p.y, t: 0 }
      drawOverlay()
      return
    }
    if (tool === 'crop' && cropStart.current) {
      const s = cropStart.current
      let w0 = Math.abs(p.x - s.x)
      let h0 = Math.abs(p.y - s.y)
      if (cropAspect) {
        if (w0 / cropAspect >= h0) h0 = w0 / cropAspect
        else w0 = h0 * cropAspect
      }
      const cx0 = Math.max(0, Math.min(Math.min(s.x, p.x), docW - w0))
      const cy0 = Math.max(0, Math.min(Math.min(s.y, p.y), docH - h0))
      setCropRect({ x: cx0, y: cy0, w: Math.min(w0, docW - cx0), h: Math.min(h0, docH - cy0) })
      return
    }
    if (drawing.current && (tool === 'brush' || tool === 'eraser') && activeLayer) {
      let target = p
      if (stabilizer) {
        const k = Math.min(0.9, Math.max(0.15, stabilizerStrength))
        const sm = smoothPt.current || p
        target = { x: sm.x + (p.x - sm.x) * (1 - k) * 2, y: sm.y + (p.y - sm.y) * (1 - k) * 2 }
        smoothPt.current = target
      }
      const from = lastPt.current ? { x: lastPt.current.x, y: lastPt.current.y } : null
      strokeTo(from, target, e.pressure || 0.6)
      lastPt.current = { x: target.x, y: target.y, t: performance.now() }
      setHistTick((t) => t + 1)
    }
  }, [canvasPoint, tool, drawOverlay, stabilizer, stabilizerStrength, strokeTo, activeLayer, labInteract, labParams, cropAspect, docW, docH])

  const onPointerUp = useCallback(() => {
    drawing.current = false
    panning.current = false
    selDrag.current = -1
    smoothPt.current = null
    if (labInteract === 'heal') {
      healImgRef.current = null
      healHover.current = null
      lastPt.current = null
      drawOverlay()
      pushEditStack('Heal')
      setHistTick((t) => t + 1)
      return
    }
    if (labInteract === 'brush') {
      const l = activeLayer
      const mc = maskCanvasRef.current
      if (l && mc) {
        const ctx = l.canvas.getContext('2d')!
        const out = applyAdjustMask(ctx.getImageData(0, 0, docW, docH), mc.getContext('2d')!.getImageData(0, 0, docW, docH), adjKind, labParams.strength ?? 35)
        ctx.putImageData(out, 0, 0)
        pushEditStack(`Brush · ${adjKind}`)
      }
      maskCanvasRef.current = null
      lastPt.current = null
      drawOverlay()
      setHistTick((t) => t + 1)
      return
    }
    if ((tool === 'line' || tool === 'rect' || tool === 'ellipse') && shapeStart.current && activeLayer) {
      const s = shapeStart.current
      const e2 = lastPt.current || s
      pushUndo(activeLayer.id)
      const ctx = activeLayer.canvas.getContext('2d')!
      ctx.save()
      ctx.strokeStyle = color
      ctx.fillStyle = color
      ctx.lineWidth = Math.max(1.5, brushSize / 3)
      ctx.lineCap = 'round'
      ctx.beginPath()
      if (tool === 'line') {
        ctx.moveTo(s.x, s.y)
        ctx.lineTo(e2.x, e2.y)
      } else if (tool === 'rect') {
        ctx.rect(Math.min(s.x, e2.x), Math.min(s.y, e2.y), Math.abs(e2.x - s.x), Math.abs(e2.y - s.y))
      } else {
        ctx.ellipse((s.x + e2.x) / 2, (s.y + e2.y) / 2, Math.abs(e2.x - s.x) / 2, Math.abs(e2.y - s.y) / 2, 0, 0, Math.PI * 2)
      }
      if (tool === 'line') ctx.stroke()
      else ctx.fill()
      ctx.restore()
      shapeStart.current = null
      lastPt.current = null
      drawOverlay()
      setHistTick((t) => t + 1)
      return
    }
    if (tool === 'crop') {
      cropStart.current = null
      return
    }
    lastPt.current = null
  }, [tool, activeLayer, color, brushSize, pushUndo, drawOverlay, labInteract, adjKind, labParams, docW, docH])

  /* flood fill */
  function floodFill(canvas: HTMLCanvasElement, sx: number, sy: number, fillHex: string) {
    const ctx = canvas.getContext('2d')!
    const w = canvas.width
    const h = canvas.height
    const img = ctx.getImageData(0, 0, w, h)
    const data = img.data
    const x0 = Math.floor(sx)
    const y0 = Math.floor(sy)
    if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h) return
    const idx = (y0 * w + x0) * 4
    const target = [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]]
    const fr = parseInt(fillHex.slice(1, 3), 16)
    const fg = parseInt(fillHex.slice(3, 5), 16)
    const fb = parseInt(fillHex.slice(5, 7), 16)
    if (target[0] === fr && target[1] === fg && target[2] === fb && target[3] === 255) return
    const tol = 32
    const match = (i: number) =>
      Math.abs(data[i] - target[0]) <= tol &&
      Math.abs(data[i + 1] - target[1]) <= tol &&
      Math.abs(data[i + 2] - target[2]) <= tol &&
      Math.abs(data[i + 3] - target[3]) <= tol
    const stack = [[x0, y0]]
    const seen = new Uint8Array(w * h)
    while (stack.length) {
      const [cx, cy] = stack.pop()!
      if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue
      const si = cy * w + cx
      if (seen[si]) continue
      seen[si] = 1
      const di = si * 4
      if (!match(di)) continue
      data[di] = fr
      data[di + 1] = fg
      data[di + 2] = fb
      data[di + 3] = 255
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1])
    }
    ctx.putImageData(img, 0, 0)
  }

  /* ---------- layers ops ---------- */
  const addLayer = () => {
    const l: Layer = { id: `l${Date.now()}${Math.random().toString(36).slice(2, 5)}`, name: `Layer ${layers.length + 1}`, visible: true, opacity: 1, blend: 'source-over', canvas: makeLayerCanvas(docW, docH) }
    setLayers((ls) => [...ls, l])
    setActiveId(l.id)
  }
  const duplicateLayer = () => {
    if (!activeLayer) return
    const l: Layer = { ...activeLayer, id: `l${Date.now()}${Math.random().toString(36).slice(2, 5)}`, name: `${activeLayer.name} copy`, canvas: cloneCanvas(activeLayer.canvas) }
    const idx = layers.findIndex((v) => v.id === activeLayer.id)
    const next = [...layers]
    next.splice(idx + 1, 0, l)
    setLayers(next)
    setActiveId(l.id)
  }
  const removeLayer = () => {
    if (!activeLayer || layers.length <= 1) return
    const next = layers.filter((v) => v.id !== activeLayer.id)
    setLayers(next)
    setActiveId(next[next.length - 1].id)
  }
  const moveLayer = (dir: -1 | 1) => {
    if (!activeLayer) return
    const idx = layers.findIndex((v) => v.id === activeLayer.id)
    const to = idx + dir
    if (to < 0 || to >= layers.length) return
    const next = [...layers]
    ;[next[idx], next[to]] = [next[to], next[idx]]
    setLayers(next)
  }
  const mergeDown = () => {
    if (!activeLayer) return
    const idx = layers.findIndex((v) => v.id === activeLayer.id)
    if (idx <= 0) return
    const below = layers[idx - 1]
    const bctx = below.canvas.getContext('2d')!
    bctx.save()
    bctx.globalAlpha = activeLayer.opacity
    bctx.globalCompositeOperation = activeLayer.blend
    bctx.drawImage(activeLayer.canvas, 0, 0)
    bctx.restore()
    setLayers(layers.filter((v) => v.id !== activeLayer.id))
    setActiveId(below.id)
    notify({ title: 'Layers merged', body: `${activeLayer.name} → ${below.name}`, kind: 'success' })
  }
  const patchLayer = (id: string, patch: Partial<Layer>) => {
    setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  }

  /* ---------- filters / transforms ---------- */
  const applyFilterToActive = () => {
    if (!activeLayer) return
    if (filterCss === 'none') return
    pushUndo(activeLayer.id)
    const src = cloneCanvas(activeLayer.canvas)
    const ctx = activeLayer.canvas.getContext('2d')!
    ctx.save()
    ctx.clearRect(0, 0, docW, docH)
    ctx.filter = filterCss
    ctx.drawImage(src, 0, 0)
    ctx.restore()
    setFilter(NEUTRAL_FILTER)
    setHistTick((t) => t + 1)
    notify({ title: 'Filter applied', body: `Layer "${activeLayer.name}"`, kind: 'success' })
  }

  const quickFilter = (css: string, label: string) => {
    if (!activeLayer) return
    pushUndo(activeLayer.id)
    const src = cloneCanvas(activeLayer.canvas)
    const ctx = activeLayer.canvas.getContext('2d')!
    ctx.save()
    ctx.clearRect(0, 0, docW, docH)
    ctx.filter = css
    ctx.drawImage(src, 0, 0)
    ctx.restore()
    setHistTick((t) => t + 1)
    notify({ title: label, body: `Applied to "${activeLayer.name}"`, kind: 'success' })
  }

  const sharpenActive = () => {
    if (!activeLayer) return
    pushUndo(activeLayer.id)
    const ctx = activeLayer.canvas.getContext('2d')!
    const src = ctx.getImageData(0, 0, docW, docH)
    const out = ctx.createImageData(docW, docH)
    const k = [0, -0.6, 0, -0.6, 3.4, -0.6, 0, -0.6, 0]
    for (let y = 1; y < docH - 1; y++) {
      for (let x = 1; x < docW - 1; x++) {
        const oi = (y * docW + x) * 4
        for (let c = 0; c < 3; c++) {
          let sum = 0
          let ki = 0
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              sum += src.data[((y + dy) * docW + (x + dx)) * 4 + c] * k[ki++]
            }
          }
          out.data[oi + c] = Math.max(0, Math.min(255, sum))
        }
        out.data[oi + 3] = src.data[oi + 3]
      }
    }
    ctx.putImageData(out, 0, 0)
    setHistTick((t) => t + 1)
    notify({ title: 'Sharpened', body: `Layer "${activeLayer.name}"`, kind: 'success' })
  }

  const pixelateActive = () => {
    if (!activeLayer) return
    pushUndo(activeLayer.id)
    const ctx = activeLayer.canvas.getContext('2d')!
    const px = Math.max(6, Math.round(Math.min(docW, docH) / 60))
    const small = makeLayerCanvas(Math.ceil(docW / px), Math.ceil(docH / px))
    small.getContext('2d')!.drawImage(activeLayer.canvas, 0, 0, small.width, small.height)
    ctx.save()
    ctx.clearRect(0, 0, docW, docH)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(small, 0, 0, small.width, small.height, 0, 0, docW, docH)
    ctx.restore()
    setHistTick((t) => t + 1)
    notify({ title: 'Pixelated', body: `Layer "${activeLayer.name}"`, kind: 'success' })
  }

  const transformDoc = (kind: 'rot90' | 'flipH' | 'flipV') => {
    undoStack.current = []
    redoStack.current = []
    if (kind === 'rot90') {
      const nw = docH
      const nh = docW
      for (const l of layers) {
        const c = makeLayerCanvas(nw, nh)
        const x = c.getContext('2d')!
        x.translate(nw / 2, nh / 2)
        x.rotate(Math.PI / 2)
        x.drawImage(l.canvas, -docW / 2, -docH / 2)
        l.canvas = c
      }
      setDocW(nw)
      setDocH(nh)
    } else {
      for (const l of layers) {
        const c = cloneCanvas(l.canvas)
        const x = l.canvas.getContext('2d')!
        x.save()
        x.clearRect(0, 0, docW, docH)
        x.translate(kind === 'flipH' ? docW : 0, kind === 'flipV' ? docH : 0)
        x.scale(kind === 'flipH' ? -1 : 1, kind === 'flipV' ? -1 : 1)
        x.drawImage(c, 0, 0)
        x.restore()
      }
    }
    setLayers((ls) => [...ls])
    setTimeout(() => fitZoom(kind === 'rot90' ? docH : docW, kind === 'rot90' ? docW : docH), 40)
    setHistTick((t) => t + 1)
  }

  const applyCrop = () => {
    if (!cropRect || cropRect.w < 8 || cropRect.h < 8) {
      notify({ title: 'Crop too small', body: 'Drag a bigger region on the canvas first.', kind: 'warn' })
      return
    }
    const { x, y, w, h } = cropRect
    const ix = Math.max(0, Math.round(x))
    const iy = Math.max(0, Math.round(y))
    const iw = Math.min(docW - ix, Math.round(w))
    const ih = Math.min(docH - iy, Math.round(h))
    for (const l of layers) {
      const c = makeLayerCanvas(iw, ih)
      c.getContext('2d')!.drawImage(l.canvas, ix, iy, iw, ih, 0, 0, iw, ih)
      l.canvas = c
    }
    setDocW(iw)
    setDocH(ih)
    setCropRect(null)
    setLayers((ls) => [...ls])
    setTimeout(() => fitZoom(iw, ih), 40)
    setHistTick((t) => t + 1)
    notify({ title: 'Cropped', body: `${iw} × ${ih}`, kind: 'success' })
  }

  const resizeDoc = () => {
    const nw = Math.max(16, Math.round(docW / 2))
    const nh = Math.max(16, Math.round(docH / 2))
    for (const l of layers) {
      const c = makeLayerCanvas(nw, nh)
      const x = c.getContext('2d')!
      x.imageSmoothingQuality = 'high'
      x.drawImage(l.canvas, 0, 0, nw, nh)
      l.canvas = c
    }
    setDocW(nw)
    setDocH(nh)
    setLayers((ls) => [...ls])
    setTimeout(() => fitZoom(nw, nh), 40)
    setHistTick((t) => t + 1)
    notify({ title: 'Canvas halved', body: `${nw} × ${nh} — use File ▸ Open if you need the original`, kind: 'info' })
  }

  /* ================================================================ */
  /* Photo Lab engine — preview pipeline, apply, stack, looks          */
  /* ================================================================ */

  const flattenClean = useCallback((): HTMLCanvasElement => {
    const out = makeLayerCanvas(docW, docH)
    const x = out.getContext('2d')!
    for (const l of layers) {
      if (!l.visible) continue
      x.save()
      x.globalAlpha = l.opacity
      x.globalCompositeOperation = l.blend
      x.drawImage(l.canvas, 0, 0)
      x.restore()
    }
    return out
  }, [layers, docW, docH])

  const scaledCanvas = (src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement => {
    const c = makeLayerCanvas(w, h)
    const x = c.getContext('2d')!
    x.imageSmoothingEnabled = true
    x.imageSmoothingQuality = 'high'
    x.drawImage(src, 0, 0, w, h)
    return c
  }

  const clearLabPreview = useCallback(() => {
    const c = labCanvasRef.current
    if (c) c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
  }, [])

  const runLabPreview = useCallback(() => {
    const target = labCanvasRef.current
    if (!target || !labTool) return
    if (LAB_INTERACT_TOOLS.has(labTool) && labTool !== 'selective') { clearLabPreview(); return }
    try {
      const src = flattenClean()
      const k = Math.min(1, 840 / Math.max(src.width, src.height))
      const proxy = k < 1 ? scaledCanvas(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))) : src
      const p = labParams
      let result: HTMLCanvasElement | null = null
      switch (labTool) {
        case 'tune':
          result = canvasFromImageData(opTune(imageDataOf(proxy), { brightness: p.brightness, contrast: p.contrast, saturation: p.saturation, ambiance: p.ambiance, highlights: p.highlights, shadows: p.shadows, warmth: p.warmth }))
          break
        case 'details':
          result = canvasFromImageData(opDetails(imageDataOf(proxy), { structure: p.structure, sharpening: p.sharpening }))
          break
        case 'curves': {
          const ch = Math.round(p.ch ?? 3)
          const lut = buildCurveLut(p.sh ?? 0, p.mid ?? 0, p.hi ?? 0)
          result = canvasFromImageData(opCurves(imageDataOf(proxy), ch === 0 ? { r: lut } : ch === 1 ? { g: lut } : ch === 2 ? { b: lut } : { all: lut }))
          break
        }
        case 'whitebalance':
          result = canvasFromImageData(opWhiteBalance(imageDataOf(proxy), { temp: p.temp, tint: p.tint }))
          break
        case 'tonalcontrast':
          result = canvasFromImageData(opTonalContrast(imageDataOf(proxy), { highlights: p.highlights, midtones: p.midtones, shadows: p.shadows }))
          break
        case 'vignette':
          result = canvasFromImageData(opVignette(imageDataOf(proxy), { strength: p.strength }))
          break
        case 'bw':
          result = canvasFromImageData(opBw(imageDataOf(proxy), bwPreset(BW_KEYS[Math.round(p.preset || 0)] ?? 'neutral')))
          break
        case 'noir':
          result = canvasFromImageData(opNoir(imageDataOf(proxy), { filter: NOIR_KEYS[Math.round(p.filter || 0)] ?? 'red', strength: p.strength ?? 60, grain: p.grain ?? 14, vignette: p.vignette ?? 22 }))
          break
        case 'vintage':
          result = canvasFromImageData(opVintage(imageDataOf(proxy), Math.round(p.style || 0), { strength: p.strength ?? 100, grain: p.grain ?? -1, brightness: p.brightness ?? 0, saturation: p.saturation ?? 0, vignette: p.vignette ?? -1 }))
          break
        case 'portrait':
          result = canvasFromImageData(opSkinSmooth(imageDataOf(proxy), { smooth: p.smooth ?? 45, clarity: p.clarity ?? 10 }))
          break
        case 'glow':
          result = opGlowCanvas(proxy, { glow: p.glow ?? 40, saturation: p.saturation ?? 0 })
          break
        case 'lensblur':
          result = opLensBlurCanvas(proxy, { blur: p.blur ?? 45, focusX: p.fx ?? 50, focusY: p.fy ?? 50, focusR: p.fr ?? 35 })
          break
        case 'hdr':
          result = opHdrCanvas(proxy, { strength: p.strength ?? 55, brightness: p.brightness ?? 0, saturation: p.saturation ?? 10 })
          break
        case 'grunge':
          result = opGrungeCanvas(proxy, { style: Math.round(p.style || 0), strength: p.strength ?? 40, randomness: p.randomness ?? 50, seed: 11 })
          break
        case 'datamosh':
          result = opDatamoshCanvas(proxy, { style: Math.round(p.style || 0), intensity: p.intensity ?? 55, threshold: p.threshold ?? 62, seed: Math.round(p.seed ?? 7) })
          break
        case 'blobtrack':
          result = opBlobCanvas(proxy, { sensitivity: p.sensitivity ?? 62, minsize: p.minsize ?? 4, hud: Math.round(p.hud || 0) })
          break
        case 'flashlight':
          result = opFlashCanvas(proxy, { fx: p.fx ?? 50, fy: p.fy ?? 42, size: p.size ?? 34, intensity: p.intensity ?? 70 })
          break
        case 'receipt':
          result = opReceiptCanvas(proxy, { style: Math.round(p.style || 0), dots: Math.round(p.dots || 5), fade: p.fade ?? 30, gaps: p.gaps ?? 55 })
          break
        case 'crt':
          result = opCrtCanvas(proxy, { curvature: p.curvature ?? 45, scan: p.scan ?? 60, grille: p.grille ?? 45, glow: p.glow ?? 35, noise: p.noise ?? 12 })
          break
        case 'dither':
          result = opDitherCanvas(proxy, { algo: Math.round(p.algo || 0), tone: Math.round(p.tone || 0), block: Math.round(p.block || 3), gain: p.gain ?? 30 })
          break
        case 'phosphor':
          result = opPhosphorCanvas(proxy, { style: Math.round(p.style || 0), glow: p.glow ?? 45, scan: p.scan ?? 55, noise: p.noise ?? 10 })
          break
        case 'colormix': {
          const per = colorMixRanges(p)
          if (per.some((r) => r.h !== 0 || r.s !== 0 || r.l !== 0)) {
            result = canvasFromImageData(opColorMix(imageDataOf(proxy), per))
          }
          break
        }
        case 'tiltshift':
          result = opTiltShiftCanvas(proxy, { blur: p.blur ?? 45, fy: p.fy ?? 50, band: p.band ?? 30, boost: p.boost ?? 25 })
          break
        case 'autolevels':
          result = canvasFromImageData(opAutoLevels(imageDataOf(proxy), p.strength ?? 80))
          break
        case 'doubleexposure':
          result = overImgCanvas ? blendCoverCanvas(proxy, overImgCanvas, { mode: (BLEND_MODES as readonly string[])[Math.round(p.mode || 0)], opacity: p.opacity ?? 60 }) : null
          break
        case 'selective':
          result = selPoints.length
            ? canvasFromImageData(applySelective(imageDataOf(proxy), selPoints, Math.max(24, (p.radius ?? 180) * (proxy.width / docW))))
            : null
          break
        case 'rotate':
          result = Math.abs(p.deg ?? 0) >= 0.2 ? rotateFineCanvas(proxy, p.deg ?? 0) : null
          break
        case 'perspective':
          result = Math.abs(p.vertical ?? 0) >= 1 || Math.abs(p.horizontal ?? 0) >= 1 ? perspectiveCanvas(proxy, { vertical: p.vertical ?? 0, horizontal: p.horizontal ?? 0 }) : null
          break
        case 'expand': {
          const pad = Math.max(0, Math.round(p.pad ?? 0))
          if (pad <= 0) break
          const padP = { left: pad, right: pad, top: pad, bottom: pad }
          result = p.mode === 1 ? mirrorExpandCanvas(proxy, padP) : colorExpandCanvas(proxy, padP, expandColor)
          break
        }
        case 'frames': {
          const fp = { style: (FRAME_STYLES as readonly string[])[Math.round(p.style || 0)] || 'solid', width: p.width || 48, color: frameColor }
          const ov = frameOverlayCanvas(proxy.width, proxy.height, fp)
          const off = framePadFor(fp)
          const res = makeLayerCanvas(ov.width, ov.height)
          const rx = res.getContext('2d')!
          rx.drawImage(proxy, off.x, off.y)
          rx.drawImage(ov, 0, 0)
          result = res
          break
        }
        default:
          break
      }
      const x = target.getContext('2d')!
      x.clearRect(0, 0, target.width, target.height)
      if (result) {
        const s = Math.min(target.width / result.width, target.height / result.height)
        const dw = result.width * s
        const dh = result.height * s
        x.imageSmoothingEnabled = true
        x.imageSmoothingQuality = 'high'
        x.drawImage(result, (target.width - dw) / 2, (target.height - dh) / 2, dw, dh)
      }
    } catch { /* preview is best-effort */ }
  }, [labTool, labParams, flattenClean, clearLabPreview, selPoints, overImgCanvas, docW, expandColor, frameColor])

  useEffect(() => {
    if (!labTool) {
      clearLabPreview()
      return
    }
    const t = window.setTimeout(() => runLabPreview(), 130)
    return () => window.clearTimeout(t)
  }, [labTool, labParams, selPoints, overImgCanvas, flattenClean, runLabPreview, clearLabPreview, histTick])

  /* curves mini visualization */
  useEffect(() => {
    if (labTool !== 'curves' || !curveCanvasRef.current) return
    const c = curveCanvasRef.current
    c.width = 232
    c.height = 120
    const x = c.getContext('2d')!
    x.clearRect(0, 0, 232, 120)
    x.strokeStyle = 'rgba(255,255,255,0.08)'
    for (let i = 1; i < 4; i++) {
      x.beginPath(); x.moveTo(i * 58, 0); x.lineTo(i * 58, 120); x.stroke()
      x.beginPath(); x.moveTo(0, i * 30); x.lineTo(232, i * 30); x.stroke()
    }
    const ch = Math.round(labParams.ch ?? 3)
    const colors = ch === 0 ? ['#f87171'] : ch === 1 ? ['#4ade80'] : ch === 2 ? ['#60a5fa'] : ['#f87171', '#4ade80', '#60a5fa']
    const lut = buildCurveLut(labParams.sh ?? 0, labParams.mid ?? 0, labParams.hi ?? 0)
    for (const col of colors) {
      x.strokeStyle = col
      x.lineWidth = 1.6
      x.beginPath()
      for (let v = 0; v < 256; v++) {
        const px = (v / 255) * 232
        const py = 120 - (lut[v] / 255) * 120
        if (v === 0) x.moveTo(px, py)
        else x.lineTo(px, py)
      }
      x.stroke()
    }
  }, [labTool, labParams])

  /* soft dab used by the adjust-brush mask */
  const dabMask = (mctx: CanvasRenderingContext2D, pt: { x: number; y: number }) => {
    const r = Math.max(4, labParams.size ?? 48)
    const g = mctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r)
    g.addColorStop(0, 'rgba(255,255,255,0.85)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    mctx.fillStyle = g
    mctx.beginPath()
    mctx.arc(pt.x, pt.y, r, 0, Math.PI * 2)
    mctx.fill()
  }

  const captureLabBase = () => {
    labBaseRef.current = { w: docW, h: docH, layers: layers.map((l) => ({ ...l, canvas: cloneCanvas(l.canvas) })) }
  }

  const pushEditStack = (label: string) => {
    setEditStack((s) => [...s, label].slice(-40))
  }

  const handleLabCancel = useCallback(() => {
    setLabTool(null)
    setLabInteract(null)
    setSelPoints([])
    setSelActive(-1)
    maskCanvasRef.current = null
    healImgRef.current = null
    clearLabPreview()
  }, [clearLabPreview])

  /* hold-to-compare: clear the preview overlay to reveal the untouched photo */
  const startCompare = () => {
    setCompareOn(true)
    clearLabPreview()
  }
  const stopCompare = () => {
    setCompareOn(false)
    runLabPreview()
  }

  /* live RGB histogram of the composited photo (64 bins, additive channels) */
  useEffect(() => {
    if (!showHist || !labOpen) return
    const t = window.setTimeout(() => {
      const c = histCanvasRef.current
      if (!c) return
      try {
        const src = flattenClean()
        const k = Math.min(1, 220 / Math.max(src.width, src.height))
        const small = k < 1 ? scaledCanvas(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))) : src
        const img = imageDataOf(small)
        const bins = 64
        const r = new Float32Array(bins)
        const g = new Float32Array(bins)
        const b = new Float32Array(bins)
        const d = img.data
        for (let i = 0; i < img.width * img.height; i++) {
          r[(d[i * 4] / 4) | 0]++
          g[(d[i * 4 + 1] / 4) | 0]++
          b[(d[i * 4 + 2] / 4) | 0]++
        }
        c.width = 260
        c.height = 56
        const x = c.getContext('2d')!
        x.clearRect(0, 0, c.width, c.height)
        let max = 1
        for (let i = 0; i < bins; i++) max = Math.max(max, r[i], g[i], b[i])
        const drawCh = (arr: Float32Array, col: string) => {
          x.beginPath()
          x.moveTo(0, c.height)
          for (let i = 0; i < bins; i++) {
            const px = (i / (bins - 1)) * c.width
            const py = c.height - (arr[i] / max) * (c.height - 2)
            x.lineTo(px, py)
          }
          x.lineTo(c.width, c.height)
          x.closePath()
          x.fillStyle = col
          x.fill()
        }
        x.globalCompositeOperation = 'lighter'
        drawCh(r, 'rgba(248,113,113,0.55)')
        drawCh(g, 'rgba(74,222,128,0.55)')
        drawCh(b, 'rgba(96,165,250,0.55)')
        x.globalCompositeOperation = 'source-over'
      } catch { /* histogram is best-effort */ }
    }, 180)
    return () => window.clearTimeout(t)
  }, [showHist, labOpen, labParams, labTool, flattenClean, histTick])

  /* ---------- native non-passive wheel zoom (React onWheel is passive →
     preventDefault there throws console interventions; this one doesn't) ---- */
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const dir = e.deltaY < 0 ? 1.1 : 0.9
      setZoom((z) => Math.max(0.05, Math.min(8, z * dir)))
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [])

  /* keyboard: space pan, shortcuts, escape */
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = true
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) doRedo()
        else doUndo()
      }
      if (e.key === 'Escape') {
        setPaletteOpen(null)
        setTextInput(null)
        setCropRect(null)
        cropStart.current = null
        handleLabCancel()
      }
    }
    const ku = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = false
    }
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    return () => {
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
    }
  }, [doUndo, doRedo, handleLabCancel])

  const openLabTool = (id: LabToolId) => {
    if (id === 'crop') {
      handleLabCancel()
      setTool('crop')
      return
    }
    if (id === 'textstyles') {
      handleLabCancel()
      setTool('text')
      return
    }
    setLabTool(id)
    setLabParams({ ...LAB_DEFAULTS[id] })
    setLabInteract(LAB_INTERACT_TOOLS.has(id) ? (id as 'heal' | 'selective' | 'brush') : null)
    setSelPoints([])
    setSelActive(-1)
    maskCanvasRef.current = null
  }

  const applyLook = async (lookId: string) => {
    if (!activeLayer) return
    if (editStack.length === 0) captureLabBase()
    const look = LOOKS.find((l) => l.id === lookId)
    setBusy('Applying look…')
    await new Promise((r) => setTimeout(r, 30))
    try {
      pushUndo(activeLayer.id)
      const res = applyLookCanvas(activeLayer.canvas, lookId)
      const ctx = activeLayer.canvas.getContext('2d')!
      ctx.clearRect(0, 0, activeLayer.canvas.width, activeLayer.canvas.height)
      ctx.drawImage(res, 0, 0)
      pushEditStack(look?.name || lookId)
      setHistTick((t) => t + 1)
      notify({ title: 'Look applied', body: look?.name || lookId, kind: 'success', emoji: '🪄' })
    } catch (err) {
      notify({ title: 'Look failed', body: String((err as Error)?.message || err), kind: 'error' })
    } finally {
      setBusy('')
    }
  }

  /* Magic AI — one tap: the vision model picks a look + tune nudge, Enna bakes
     it locally through the same clamped engine every other tool uses */
  const runMagicAI = useCallback(async () => {
    if (!activeLayer || busy) return
    setBusy('Photo AI is studying your photo…')
    await new Promise((r) => setTimeout(r, 30))
    try {
      const src = flattenClean()
      const k = Math.min(1, 768 / Math.max(src.width, src.height))
      const small = k < 1 ? scaledCanvas(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))) : src
      const dataUrl = small.toDataURL('image/jpeg', 0.82)
      const res = await fetch('/api/photo/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl }),
      })
      const j = (await res.json()) as { look?: string; tune?: Record<string, number>; caption?: string; error?: string }
      if (!res.ok || j.error) throw new Error(j.error || 'Magic failed')
      if (j.look && j.look !== 'auto' && LOOKS.some((l) => l.id === j.look)) {
        await applyLook(j.look)
      }
      const tune = j.tune || {}
      if (Object.values(tune).some((v) => Math.abs(v) >= 1) && activeLayer) {
        pushUndo(activeLayer.id)
        const ctx = activeLayer.canvas.getContext('2d')!
        const img = ctx.getImageData(0, 0, activeLayer.canvas.width, activeLayer.canvas.height)
        let out = opTune(img, tune)
        if ((tune.structure ?? 0) !== 0 || (tune.sharpening ?? 0) !== 0) {
          out = opDetails(out, { structure: tune.structure, sharpening: tune.sharpening })
        }
        ctx.putImageData(out, 0, 0)
        pushEditStack('Magic AI tune')
        setHistTick((t) => t + 1)
      }
      notify({ title: 'Magic AI', body: j.caption || 'Suggestion applied', kind: 'success', emoji: '🪄' })
    } catch (err) {
      notify({ title: 'Magic AI failed', body: String((err as Error)?.message || err), kind: 'error' })
    } finally {
      setBusy('')
    }
  }, [activeLayer, busy, flattenClean, applyLook, pushUndo, notify])

  /* ================================================================ */
  /* AI Studio — the AI first READS the photo, then the user types     */
  /* the customization they want (filters, crops, tones, anything)     */
  /* and the plan is applied locally through the same clamped engine   */
  /* every manual tool uses. Fully undoable.                           */
  /* ================================================================ */

  const AI_CHIPS = [
    'Golden hour warmth',
    'Dramatic black & white',
    'Blur the background',
    'Square crop, centered',
    'Vintage film look',
    'Vivid pop colors',
    'Fix a dull flat photo',
    'Moody cinematic tone',
  ]

  /* downscaled JPEG of the composited photo for the vision model */
  const aiDataUrl = useCallback((): string | null => {
    if (layers.length === 0) return null
    const src = flattenClean()
    const k = Math.min(1, 768 / Math.max(src.width, src.height))
    const small = k < 1 ? scaledCanvas(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))) : src
    return small.toDataURL('image/jpeg', 0.82)
  }, [flattenClean, layers.length])

  /* STEP 1 — the vision model studies the photo and reports what it sees */
  const readAiImage = async () => {
    if (busy || aiPhase === 'reading') return
    setAiPhase('reading')
    setAiError('')
    await new Promise((r) => setTimeout(r, 30))
    try {
      const dataUrl = aiDataUrl()
      if (!dataUrl) throw new Error('no photo on the canvas — open an image first')
      const res = await fetch('/api/photo/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl, mode: 'describe' }),
      })
      const j = (await res.json()) as { description?: string; error?: string }
      if (!res.ok || j.error) throw new Error(j.error || 'AI read failed')
      setAiRead(j.description || '')
      setAiPhase('ready')
    } catch (err) {
      setAiError(String((err as Error)?.message || err))
      setAiPhase('ready')
    }
  }

  const openAiStudio = () => {
    if (aiStudioOpen) {
      setAiStudioOpen(false)
      return
    }
    setAiStudioOpen(true)
    setAiError('')
    if (!aiRead && aiPhase !== 'reading') void readAiImage()
  }

  const aiStepLabel = (op: string, p: Record<string, number | string>): string => {
    const n = (k: string, d = 0) => {
      const v = Number(p[k])
      return Number.isFinite(v) ? v : d
    }
    switch (op) {
      case 'tune': {
        const parts = Object.entries(p)
          .filter(([k, v]) => k !== 'note' && Math.abs(Number(v)) >= 1)
          .map(([k, v]) => `${k} ${Number(v) > 0 ? '+' : ''}${Math.round(Number(v))}`)
        return `Tune image${parts.length ? ` · ${parts.join(', ')}` : ''}`
      }
      case 'details': return `Details · structure ${n('structure')}, sharpen ${n('sharpening')}`
      case 'curves': return 'Curves'
      case 'whitebalance': return `White balance · temp ${n('temp')}`
      case 'tonalcontrast': return 'Tonal contrast'
      case 'vignette': return `Vignette ${n('strength')}`
      case 'glow': return `Glamour glow ${n('glow')}`
      case 'lensblur': return `Lens blur ${n('blur')}`
      case 'hdr': return `HDR scape ${n('strength')}`
      case 'bw': return `Black & white · ${BW_LABELS[Math.round(n('preset'))] ?? 'Neutral'}`
      case 'noir': return `Noir · ${NOIR_LABELS[Math.round(n('filter'))] ?? 'Red'}`
      case 'vintage': return `Vintage · ${VINTAGE_NAMES[Math.round(n('style'))] ?? 'Retro'}`
      case 'portrait': return `Portrait · smooth ${n('smooth')}`
      case 'tiltshift': return 'Tilt-shift'
      case 'autolevels': return 'Auto levels'
      case 'crop': return `Crop ${String(p.aspect || 'free')} · ${String(p.anchor || 'center')}`
      case 'rotate': return `Rotate ${n('deg') > 0 ? '+' : ''}${Math.round(n('deg'))}°`
      case 'flip': return `Flip ${String(p.axis || 'h').toUpperCase()}`
      case 'frame': return 'Frame'
      default: return op
    }
  }

  /* executes the AI plan on the document — pixel ops push undo snapshots
     (reversible with the Undo button / Ctrl+Z), doc-level transforms follow
     the same rules as their manual tool counterparts */
  const applyAiSteps = async (steps: AiStep[]): Promise<string[]> => {
    const applied: string[] = []
    const layer = activeLayer
    if (!layer) return applied
    /* per-step params, re-pointed at each loop iteration */
    let p_curr: Record<string, number | string> = {}
    const num = (k: string, d = 0) => {
      const v = Number(p_curr[k])
      return Number.isFinite(v) ? v : d
    }
    for (const step of steps) {
      const op = String(step?.op || '')
      p_curr = (step?.params || {}) as Record<string, number | string>
      if (op === 'crop') {
        const aspect = String(p_curr.aspect || 'free')
        const R: Record<string, number> = { '1:1': 1, '4:3': 4 / 3, '3:2': 3 / 2, '16:9': 16 / 9, '9:16': 9 / 16, '3:4': 3 / 4 }
        const r = R[aspect]
        if (!r) continue
        let iw = docW
        let ih = Math.round(docW / r)
        if (ih > docH) {
          ih = docH
          iw = Math.round(docH * r)
        }
        iw = Math.max(8, Math.min(docW, iw))
        ih = Math.max(8, Math.min(docH, ih))
        const anchor = String(p_curr.anchor || 'center')
        const ix = anchor === 'left' ? 0 : anchor === 'right' ? docW - iw : Math.round((docW - iw) / 2)
        const iy = anchor === 'top' ? 0 : anchor === 'bottom' ? docH - ih : Math.round((docH - ih) / 2)
        for (const l of layers) {
          const c = makeLayerCanvas(iw, ih)
          c.getContext('2d')!.drawImage(l.canvas, ix, iy, iw, ih, 0, 0, iw, ih)
          l.canvas = c
        }
        setDocW(iw)
        setDocH(ih)
        undoStack.current = []
        redoStack.current = []
        setTimeout(() => fitZoom(iw, ih), 40)
        applied.push(aiStepLabel('crop', p_curr as Record<string, number | string>))
        continue
      }
      if (op === 'rotate') {
        const deg = num('deg')
        if (Math.abs(deg) < 1) continue
        for (const l of layers) l.canvas = rotateFineCanvas(l.canvas, deg)
        const nw = layers[0].canvas.width
        const nh = layers[0].canvas.height
        setDocW(nw)
        setDocH(nh)
        undoStack.current = []
        redoStack.current = []
        setTimeout(() => fitZoom(nw, nh), 40)
        applied.push(aiStepLabel('rotate', p_curr as Record<string, number | string>))
        continue
      }
      if (op === 'flip') {
        const axis = String(p_curr.axis || 'h') === 'v' ? 'v' : 'h'
        for (const l of layers) {
          const c = makeLayerCanvas(l.canvas.width, l.canvas.height)
          const x = c.getContext('2d')!
          if (axis === 'h') {
            x.translate(l.canvas.width, 0)
            x.scale(-1, 1)
          } else {
            x.translate(0, l.canvas.height)
            x.scale(1, -1)
          }
          x.drawImage(l.canvas, 0, 0)
          l.canvas = c
        }
        setLayers((ls) => [...ls])
        undoStack.current = []
        redoStack.current = []
        applied.push(aiStepLabel('flip', p_curr as Record<string, number | string>))
        continue
      }
      if (op === 'frame') {
        const fp = { style: (FRAME_STYLES as readonly string[])[Math.round(num('style'))] || 'solid', width: num('width', 48), color: frameColor }
        const overlay = frameOverlayCanvas(docW, docH, fp)
        const off = framePadFor(fp)
        for (const l of layers) {
          const c = makeLayerCanvas(overlay.width, overlay.height)
          c.getContext('2d')!.drawImage(l.canvas, off.x, off.y)
          l.canvas = c
        }
        const frameLayer: Layer = { id: `l${Date.now()}aifr`, name: 'AI Frame', visible: true, opacity: 1, blend: 'source-over', canvas: overlay }
        setLayers((ls) => [...ls, frameLayer])
        setDocW(overlay.width)
        setDocH(overlay.height)
        undoStack.current = []
        redoStack.current = []
        setTimeout(() => fitZoom(overlay.width, overlay.height), 40)
        applied.push(aiStepLabel('frame', p_curr as Record<string, number | string>))
        continue
      }
      /* ---- pixel & canvas ops on the active layer, undoable ---- */
      pushUndo(layer.id)
      const ctx = layer.canvas.getContext('2d')!
      const lw = layer.canvas.width
      const lh = layer.canvas.height
      switch (op) {
        case 'tune': {
          const out = opTune(ctx.getImageData(0, 0, lw, lh), { brightness: num('brightness'), contrast: num('contrast'), saturation: num('saturation'), ambiance: num('ambiance'), highlights: num('highlights'), shadows: num('shadows'), warmth: num('warmth') })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'details': {
          const out = opDetails(ctx.getImageData(0, 0, lw, lh), { structure: num('structure'), sharpening: num('sharpening') })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'curves': {
          const ch = Math.round(num('ch', 3))
          const lut = buildCurveLut(num('sh'), num('mid'), num('hi'))
          const out = opCurves(ctx.getImageData(0, 0, lw, lh), ch === 0 ? { r: lut } : ch === 1 ? { g: lut } : ch === 2 ? { b: lut } : { all: lut })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'whitebalance': {
          const out = opWhiteBalance(ctx.getImageData(0, 0, lw, lh), { temp: num('temp'), tint: num('tint') })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'tonalcontrast': {
          const out = opTonalContrast(ctx.getImageData(0, 0, lw, lh), { highlights: num('highlights'), midtones: num('midtones'), shadows: num('shadows') })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'vignette': {
          const out = opVignette(ctx.getImageData(0, 0, lw, lh), { strength: num('strength', 35) })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'bw': {
          const out = opBw(ctx.getImageData(0, 0, lw, lh), bwPreset(BW_KEYS[Math.round(num('preset'))] ?? 'neutral'))
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'noir': {
          const out = opNoir(ctx.getImageData(0, 0, lw, lh), { filter: NOIR_KEYS[Math.round(num('filter'))] ?? 'red', strength: num('strength', 60), grain: num('grain', 14), vignette: num('vignette', 22) })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'vintage': {
          const out = opVintage(ctx.getImageData(0, 0, lw, lh), Math.round(num('style')), { strength: num('strength', 100), grain: num('grain', -1), brightness: num('brightness'), saturation: num('saturation'), vignette: num('vignette', -1) })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'portrait': {
          const out = opSkinSmooth(ctx.getImageData(0, 0, lw, lh), { smooth: num('smooth', 45), clarity: num('clarity', 10) })
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'autolevels': {
          const out = opAutoLevels(ctx.getImageData(0, 0, lw, lh), num('strength', 80))
          ctx.putImageData(out, 0, 0)
          break
        }
        case 'glow': {
          const res = opGlowCanvas(layer.canvas, { glow: num('glow', 40), saturation: num('saturation') })
          ctx.clearRect(0, 0, lw, lh)
          ctx.drawImage(res, 0, 0)
          break
        }
        case 'lensblur': {
          const res = opLensBlurCanvas(layer.canvas, { blur: num('blur', 45), focusX: num('fx', 50), focusY: num('fy', 50), focusR: num('fr', 35) })
          ctx.clearRect(0, 0, lw, lh)
          ctx.drawImage(res, 0, 0)
          break
        }
        case 'hdr': {
          const res = opHdrCanvas(layer.canvas, { strength: num('strength', 55), brightness: num('brightness'), saturation: num('saturation', 10) })
          ctx.clearRect(0, 0, lw, lh)
          ctx.drawImage(res, 0, 0)
          break
        }
        case 'grunge': {
          const res = opGrungeCanvas(layer.canvas, { style: Math.round(num('style')), strength: num('strength', 40), randomness: num('randomness', 50), seed: 11 })
          ctx.clearRect(0, 0, lw, lh)
          ctx.drawImage(res, 0, 0)
          break
        }
        case 'tiltshift': {
          const res = opTiltShiftCanvas(layer.canvas, { blur: num('blur', 45), fy: num('fy', 50), band: num('band', 30), boost: num('boost', 25) })
          ctx.clearRect(0, 0, lw, lh)
          ctx.drawImage(res, 0, 0)
          break
        }
        default:
          undoStack.current.pop()
          continue
      }
      applied.push(aiStepLabel(op, p_curr as Record<string, number | string>))
    }
    setLayers((ls) => [...ls])
    return applied
  }

  /* STEP 2 — user types the customization; the model plans, Enna applies */
  const runAiCommand = async (raw?: string) => {
    const prompt = (raw ?? aiPrompt).trim()
    if (!prompt || !activeLayer || busy || aiPhase === 'working') return
    setAiError('')
    setAiPhase('working')
    if (raw) setAiPrompt(prompt)
    await new Promise((r) => setTimeout(r, 30))
    try {
      const dataUrl = aiDataUrl()
      if (!dataUrl) throw new Error('no photo on the canvas — open an image first')
      const res = await fetch('/api/photo/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl, prompt }),
      })
      const j = (await res.json()) as { analysis?: string; plan?: string; steps?: AiStep[]; note?: string; error?: string }
      if (!res.ok || j.error) throw new Error(j.error || 'AI Studio failed')
      const steps = Array.isArray(j.steps) ? j.steps : []
      if (steps.length === 0) {
        setAiPlan(j.plan || j.note || 'The photo already looks right — no edits suggested.')
        setAiSteps([])
        setAiLog((log) => [{ prompt, plan: j.plan || '', steps: [], at: Date.now() }, ...log].slice(0, 8))
        setAiPhase('ready')
        setAiPrompt('')
        notify({ title: 'AI Studio', body: j.plan || 'No changes needed', kind: 'info', emoji: '🤖' })
        return
      }
      if (editStack.length === 0) captureLabBase()
      if (!aiBaseRef.current) {
        aiBaseRef.current = { w: docW, h: docH, layers: layers.map((l) => ({ ...l, canvas: cloneCanvas(l.canvas) })) }
        setAiHasBase(true)
      }
      setBusy('AI Studio is applying your edit…')
      await new Promise((r) => setTimeout(r, 30))
      const applied = await applyAiSteps(steps)
      setAiPlan(j.plan || '')
      setAiSteps(applied)
      setAiLog((log) => [{ prompt, plan: j.plan || '', steps: applied, at: Date.now() }, ...log].slice(0, 8))
      pushEditStack(`AI Studio · ${prompt.slice(0, 24)}`)
      setHistTick((t) => t + 1)
      notify({ title: 'AI Studio', body: applied.length ? `${applied.length} edit${applied.length === 1 ? '' : 's'} applied — undo with Ctrl+Z` : 'Nothing applied', kind: 'success', emoji: '🤖' })
      setAiPhase('ready')
      setAiPrompt('')
    } catch (err) {
      setAiError(String((err as Error)?.message || err))
      setAiPhase('ready')
    } finally {
      setBusy('')
    }
  }

  /* full rollback of everything AI Studio did this session */
  const revertAiAll = () => {
    const base = aiBaseRef.current
    if (!base) return
    const restored = base.layers.map((l) => ({ ...l, canvas: cloneCanvas(l.canvas) }))
    setLayers(restored)
    setDocW(base.w)
    setDocH(base.h)
    if (!restored.some((l) => l.id === activeId)) setActiveId(restored[restored.length - 1].id)
    aiBaseRef.current = null
    setAiHasBase(false)
    undoStack.current = []
    redoStack.current = []
    setAiSteps([])
    setAiPlan('')
    setTimeout(() => fitZoom(base.w, base.h), 40)
    setHistTick((t) => t + 1)
    notify({ title: 'AI edits reverted', body: 'Back to the photo before AI Studio', kind: 'info' })
  }

  const applyLab = async () => {
    if (!labTool || !activeLayer) return
    const p = labParams
    const layer = activeLayer
    const tLabel = LAB_LABEL[labTool]
    if (editStack.length === 0) captureLabBase()
    setBusy('Applying…')
    await new Promise((r) => setTimeout(r, 30))
    try {
      if (labTool === 'rotate') {
        const deg = p.deg || 0
        if (Math.abs(deg) >= 0.1) {
          for (const l of layers) l.canvas = rotateFineCanvas(l.canvas, deg)
          const nw = layers[0].canvas.width
          const nh = layers[0].canvas.height
          setDocW(nw)
          setDocH(nh)
          setLayers((ls) => [...ls])
          undoStack.current = []
          redoStack.current = []
          pushEditStack(`Rotate ${deg > 0 ? '+' : ''}${deg}°`)
          setTimeout(() => fitZoom(nw, nh), 40)
        }
      } else if (labTool === 'perspective') {
        for (const l of layers) l.canvas = perspectiveCanvas(l.canvas, { vertical: p.vertical ?? 0, horizontal: p.horizontal ?? 0 })
        setLayers((ls) => [...ls])
        undoStack.current = []
        redoStack.current = []
        pushEditStack('Perspective')
      } else if (labTool === 'expand') {
        const pad = Math.max(0, Math.round(p.pad ?? 0))
        if (pad > 0) {
          const padP = { left: pad, right: pad, top: pad, bottom: pad }
          for (const l of layers) l.canvas = p.mode === 1 ? mirrorExpandCanvas(l.canvas, padP) : colorExpandCanvas(l.canvas, padP, expandColor)
          const nw = layers[0].canvas.width
          const nh = layers[0].canvas.height
          setDocW(nw)
          setDocH(nh)
          setLayers((ls) => [...ls])
          undoStack.current = []
          redoStack.current = []
          pushEditStack(`Expand +${pad}px`)
          setTimeout(() => fitZoom(nw, nh), 40)
        }
      } else if (labTool === 'frames') {
        const fp = { style: (FRAME_STYLES as readonly string[])[Math.round(p.style || 0)] || 'solid', width: p.width || 48, color: frameColor }
        const overlay = frameOverlayCanvas(docW, docH, fp)
        const off = framePadFor(fp)
        for (const l of layers) {
          const c = makeLayerCanvas(overlay.width, overlay.height)
          c.getContext('2d')!.drawImage(l.canvas, off.x, off.y)
          l.canvas = c
        }
        const frameLayer: Layer = { id: `l${Date.now()}fr`, name: 'Frame', visible: true, opacity: 1, blend: 'source-over', canvas: overlay }
        setLayers((ls) => [...ls, frameLayer])
        setDocW(overlay.width)
        setDocH(overlay.height)
        undoStack.current = []
        redoStack.current = []
        pushEditStack(`Frame · ${fp.style}`)
        setTimeout(() => fitZoom(overlay.width, overlay.height), 40)
      } else if (labTool === 'selective') {
        if (selPoints.length === 0) {
          notify({ title: 'No control points', body: 'Click on the photo to add points first.', kind: 'warn' })
          setBusy('')
          return
        }
        pushUndo(layer.id)
        const ctx = layer.canvas.getContext('2d')!
        const out = applySelective(ctx.getImageData(0, 0, docW, docH), selPoints, Math.max(60, p.radius ?? 180))
        ctx.putImageData(out, 0, 0)
        setSelPoints([])
        pushEditStack(`Selective ×${selPoints.length}`)
      } else if (labTool === 'doubleexposure') {
        if (!overImgCanvas) {
          notify({ title: 'Pick a second photo', body: 'Choose the photo to blend with first.', kind: 'warn' })
          setBusy('')
          return
        }
        pushUndo(layer.id)
        const res = blendCoverCanvas(layer.canvas, overImgCanvas, { mode: (BLEND_MODES as readonly string[])[Math.round(p.mode || 0)], opacity: p.opacity ?? 60 })
        const ctx = layer.canvas.getContext('2d')!
        ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
        ctx.drawImage(res, 0, 0)
        pushEditStack('Double exposure')
      } else {
        pushUndo(layer.id)
        const ctx = layer.canvas.getContext('2d')!
        const img = ctx.getImageData(0, 0, docW, docH)
        let out: ImageData | null = null
        switch (labTool) {
          case 'tune':
            out = opTune(img, { brightness: p.brightness, contrast: p.contrast, saturation: p.saturation, ambiance: p.ambiance, highlights: p.highlights, shadows: p.shadows, warmth: p.warmth })
            break
          case 'details':
            out = opDetails(img, { structure: p.structure, sharpening: p.sharpening })
            break
          case 'curves': {
            const ch = Math.round(p.ch ?? 3)
            const lut = buildCurveLut(p.sh ?? 0, p.mid ?? 0, p.hi ?? 0)
            out = opCurves(img, ch === 0 ? { r: lut } : ch === 1 ? { g: lut } : ch === 2 ? { b: lut } : { all: lut })
            break
          }
          case 'whitebalance':
            out = opWhiteBalance(img, { temp: p.temp, tint: p.tint })
            break
          case 'tonalcontrast':
            out = opTonalContrast(img, { highlights: p.highlights, midtones: p.midtones, shadows: p.shadows })
            break
          case 'vignette':
            out = opVignette(img, { strength: p.strength })
            break
          case 'bw':
            out = opBw(img, bwPreset(BW_KEYS[Math.round(p.preset || 0)] ?? 'neutral'))
            break
          case 'noir':
            out = opNoir(img, { filter: NOIR_KEYS[Math.round(p.filter || 0)] ?? 'red', strength: p.strength ?? 60, grain: p.grain ?? 14, vignette: p.vignette ?? 22 })
            break
          case 'vintage':
            out = opVintage(img, Math.round(p.style || 0), { strength: p.strength ?? 100, grain: p.grain ?? -1, brightness: p.brightness ?? 0, saturation: p.saturation ?? 0, vignette: p.vignette ?? -1 })
            break
          case 'portrait':
            out = opSkinSmooth(img, { smooth: p.smooth ?? 45, clarity: p.clarity ?? 10 })
            break
          case 'glow': {
            const res = opGlowCanvas(layer.canvas, { glow: p.glow ?? 40, saturation: p.saturation ?? 0 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'lensblur': {
            const res = opLensBlurCanvas(layer.canvas, { blur: p.blur ?? 45, focusX: p.fx ?? 50, focusY: p.fy ?? 50, focusR: p.fr ?? 35 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'hdr': {
            const res = opHdrCanvas(layer.canvas, { strength: p.strength ?? 55, brightness: p.brightness ?? 0, saturation: p.saturation ?? 10 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'grunge': {
            const res = opGrungeCanvas(layer.canvas, { style: Math.round(p.style || 0), strength: p.strength ?? 40, randomness: p.randomness ?? 50, seed: 11 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'datamosh': {
            const res = opDatamoshCanvas(layer.canvas, { style: Math.round(p.style || 0), intensity: p.intensity ?? 55, threshold: p.threshold ?? 62, seed: Math.round(p.seed ?? 7) })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'blobtrack': {
            const res = opBlobCanvas(layer.canvas, { sensitivity: p.sensitivity ?? 62, minsize: p.minsize ?? 4, hud: Math.round(p.hud || 0) })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'flashlight': {
            const res = opFlashCanvas(layer.canvas, { fx: p.fx ?? 50, fy: p.fy ?? 42, size: p.size ?? 34, intensity: p.intensity ?? 70 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'receipt': {
            const res = opReceiptCanvas(layer.canvas, { style: Math.round(p.style || 0), dots: Math.round(p.dots || 5), fade: p.fade ?? 30, gaps: p.gaps ?? 55 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'crt': {
            const res = opCrtCanvas(layer.canvas, { curvature: p.curvature ?? 45, scan: p.scan ?? 60, grille: p.grille ?? 45, glow: p.glow ?? 35, noise: p.noise ?? 12 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'dither': {
            const res = opDitherCanvas(layer.canvas, { algo: Math.round(p.algo || 0), tone: Math.round(p.tone || 0), block: Math.round(p.block || 3), gain: p.gain ?? 30 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'phosphor': {
            const res = opPhosphorCanvas(layer.canvas, { style: Math.round(p.style || 0), glow: p.glow ?? 45, scan: p.scan ?? 55, noise: p.noise ?? 10 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'tiltshift': {
            const res = opTiltShiftCanvas(layer.canvas, { blur: p.blur ?? 45, fy: p.fy ?? 50, band: p.band ?? 30, boost: p.boost ?? 25 })
            ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
            ctx.drawImage(res, 0, 0)
            break
          }
          case 'colormix':
            out = opColorMix(img, colorMixRanges(p))
            break
          case 'autolevels':
            out = opAutoLevels(img, p.strength ?? 80)
            break
          default:
            break
        }
        if (out) ctx.putImageData(out, 0, 0)
        pushEditStack(tLabel)
      }
      setHistTick((t) => t + 1)
      notify({ title: 'Photo Lab', body: `${tLabel} applied`, kind: 'success', emoji: '🪄' })
      handleLabCancel()
    } catch (err) {
      notify({ title: 'Photo Lab error', body: String((err as Error)?.message || err), kind: 'error' })
    } finally {
      setBusy('')
    }
  }

  const revertLabAll = () => {
    const base = labBaseRef.current
    if (!base || editStack.length === 0) return
    const restored = base.layers.map((l) => ({ ...l, canvas: cloneCanvas(l.canvas) }))
    setLayers(restored)
    setDocW(base.w)
    setDocH(base.h)
    if (!restored.some((l) => l.id === activeId)) setActiveId(restored[restored.length - 1].id)
    setEditStack([])
    setSelPoints([])
    setTimeout(() => fitZoom(base.w, base.h), 40)
    setHistTick((t) => t + 1)
    notify({ title: 'Edit stack reverted', body: 'Back to the original photo', kind: 'info' })
  }

  const onOverImagePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const c = makeLayerCanvas(Math.min(img.naturalWidth, 2048), Math.min(img.naturalHeight, 2048))
      const x = c.getContext('2d')!
      x.imageSmoothingQuality = 'high'
      x.drawImage(img, 0, 0, c.width, c.height)
      setOverImgCanvas(c)
      URL.revokeObjectURL(url)
    }
    img.src = url
    e.target.value = ''
  }

  const commitText = () => {
    if (!textInput || !activeLayer || !textInput.value.trim()) {
      setTextInput(null)
      return
    }
    pushUndo(activeLayer.id)
    const ctx = activeLayer.canvas.getContext('2d')!
    ctx.save()
    ctx.fillStyle = color
    ctx.font = `600 ${fontSize}px ${TEXT_FAMILIES[textStyle.family]}`
    ctx.textBaseline = 'top'
    if (textStyle.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.55)'
      ctx.shadowBlur = fontSize / 7
      ctx.shadowOffsetY = 2
    }
    ctx.fillText(textInput.value, textInput.x, textInput.y)
    if (textStyle.outline) {
      ctx.shadowColor = 'transparent'
      const rgb = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
      const l = rgb ? 0.299 * parseInt(rgb[1], 16) + 0.587 * parseInt(rgb[2], 16) + 0.114 * parseInt(rgb[3], 16) : 128
      ctx.strokeStyle = l > 128 ? '#000000' : '#ffffff'
      ctx.lineWidth = Math.max(1.5, fontSize / 11)
      ctx.lineJoin = 'round'
      ctx.strokeText(textInput.value, textInput.x, textInput.y)
    }
    ctx.restore()
    setTextInput(null)
    setHistTick((t) => t + 1)
  }

  /* ---------- io: save / export ---------- */
  const flatten = (): HTMLCanvasElement => {
    const out = makeLayerCanvas(docW, docH)
    const x = out.getContext('2d')!
    for (const l of layers) {
      if (!l.visible) continue
      x.save()
      x.globalAlpha = l.opacity
      x.globalCompositeOperation = l.blend
      if (l.id === activeId && filterCss !== 'none') x.filter = filterCss
      x.drawImage(l.canvas, 0, 0)
      x.restore()
    }
    return out
  }

  const saveToFiles = async () => {
    setBusy('Saving to File Manager…')
    try {
      const blob = await new Promise<Blob | null>((res) => flatten().toBlob(res, 'image/png'))
      if (!blob) throw new Error('encode failed')
      await fsLoad()
      const name = `${docName.replace(/[\\/:*?"<>|]/g, '')} — enna.png`
      await fs.addFile('photos', name, { blob, mime: 'image/png', meta: { kind: 'enna-edtor' } })
      const imgs = fs.all().filter((n) => n.kind === 'file' && fs.isImage(n))
      setOsImages(imgs.slice(0, 60))
      notify({ title: 'Saved to File Manager', body: `${name} → Photos`, kind: 'success', emoji: '💾' })
    } catch {
      notify({ title: 'Could not save', body: 'The OS vault may be busy — try again.', kind: 'error' })
    } finally {
      setBusy('')
    }
  }

  const exportAs = async () => {
    setBusy('Exporting…')
    try {
      const mime = exportKind === 'png' ? 'image/png' : exportKind === 'jpeg' ? 'image/jpeg' : 'image/webp'
      const blob = await new Promise<Blob | null>((res) => flatten().toBlob(res, mime, 0.92))
      if (!blob) throw new Error('encode failed')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${docName}.${exportKind === 'jpeg' ? 'jpg' : exportKind}`
      a.click()
      URL.revokeObjectURL(url)
      notify({ title: 'Exported', body: `${docName}.${exportKind}`, kind: 'success', emoji: '📤' })
    } catch {
      notify({ title: 'Export failed', kind: 'error' })
    } finally {
      setBusy('')
    }
  }

  const openOsImage = async (n: FSNode) => {
    setOpenDialog(false)
    try {
      const blob = await fs.getBlob(n.id)
      if (blob) void loadBlob(blob, n.name)
    } catch { /* ignore */ }
  }

  /* ---------- pop-up palette (Krita-style) ---------- */
  const PaletteWheel = () => {
    if (!paletteOpen) return null
    const size = 190
    return (
      <div
        className="absolute z-30 flex flex-col items-center gap-2 rounded-full border border-white/15 bg-[#181820]/95 p-3 shadow-2xl backdrop-blur"
        style={{
          width: size,
          height: size,
          left: Math.min(paletteOpen.x, (stageRef.current?.clientWidth ?? 600) - size - 8),
          top: Math.min(paletteOpen.y, (stageRef.current?.clientHeight ?? 400) - size - 8),
        }}
        role="dialog"
        aria-label="Pop-up palette"
      >
        <div className="grid grid-cols-6 gap-1">
          {PALETTE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setColor(c)
                setRecentColors((rc) => [c, ...rc.filter((v) => v !== c)].slice(0, 10))
                setPaletteOpen(null)
              }}
              className="h-6 w-6 rounded-full border border-white/20 transition-transform hover:scale-110"
              style={{ background: c }}
              aria-label={`Use color ${c}`}
            />
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <Minus className="h-3 w-3 text-slate-400" />
          <input
            type="range"
            min={1}
            max={120}
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
            className="w-20 accent-fuchsia-400"
            aria-label="Brush size"
          />
          <Plus className="h-3 w-3 text-slate-400" />
        </div>
        <div className="flex items-center gap-1">
          {(['pixel', 'soft', 'chalk', 'spray'] as EngineId[]).map((en) => (
            <button
              key={en}
              type="button"
              onClick={() => {
                setEngine(en)
                setTool('brush')
                setPaletteOpen(null)
              }}
              className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${engine === en ? 'bg-fuchsia-500/30 text-fuchsia-200' : 'bg-white/8 text-slate-300'}`}
            >
              {en}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {(['none', 'h', 'v', 'quad'] as SymmetryMode[]).map((sm) => (
            <button
              key={sm}
              type="button"
              onClick={() => {
                setSymmetry(sm)
                setPaletteOpen(null)
              }}
              className={`rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase ${symmetry === sm ? 'bg-fuchsia-500/30 text-fuchsia-200' : 'bg-white/8 text-slate-300'}`}
            >
              {sm}
            </button>
          ))}
        </div>
        <span className="text-[8.5px] uppercase tracking-widest text-slate-500">pop-up palette · esc to close</span>
      </div>
    )
  }

  /* ---------- Photo Lab UI helpers ---------- */
  const LabSlider = ({ k, label, min, max, step }: { k: string; label: string; min: number; max: number; step?: number }) => (
    <label className="block text-[10px] text-slate-400">
      <span className="flex items-center justify-between">
        <span>{label}</span>
        <span className="tabular-nums text-slate-300">{Math.round(labParams[k] ?? 0)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step ?? 1}
        value={labParams[k] ?? 0}
        onChange={(e) => setLabParams((pp) => ({ ...pp, [k]: Number(e.target.value) }))}
        className="w-full accent-fuchsia-400"
        aria-label={label}
      />
    </label>
  )

  const LabChips = ({ options, value, onChange }: { options: string[]; value: number; onChange: (i: number) => void }) => (
    <div className="flex flex-wrap gap-1">
      {options.map((o, i) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(i)}
          className={`rounded-full px-2 py-0.5 text-[9.5px] font-semibold ${value === i ? 'bg-fuchsia-600/60 text-white' : 'bg-white/8 text-slate-300 hover:bg-white/15'}`}
          aria-pressed={value === i}
        >
          {o}
        </button>
      ))}
    </div>
  )

  const renderLabBody = () => {
    if (!labTool) return null
    switch (labTool) {
      case 'tune':
        return (
          <div className="grid grid-cols-2 gap-x-2 gap-y-1">
            <LabSlider k="brightness" label="Brightness" min={-100} max={100} />
            <LabSlider k="contrast" label="Contrast" min={-100} max={100} />
            <LabSlider k="saturation" label="Saturation" min={-100} max={100} />
            <LabSlider k="ambiance" label="Ambiance" min={-100} max={100} />
            <LabSlider k="highlights" label="Highlights" min={-100} max={100} />
            <LabSlider k="shadows" label="Shadows" min={-100} max={100} />
            <LabSlider k="warmth" label="Warmth" min={-100} max={100} />
          </div>
        )
      case 'details':
        return (
          <>
            <LabSlider k="structure" label="Structure (local contrast)" min={-100} max={100} />
            <LabSlider k="sharpening" label="Sharpening" min={0} max={100} />
          </>
        )
      case 'curves':
        return (
          <>
            <canvas ref={curveCanvasRef} className="mb-2 h-[120px] w-full rounded-md border border-white/10 bg-black/40" aria-label="Curve preview" />
            <LabChips options={['R', 'G', 'B', 'RGB']} value={Math.round(labParams.ch ?? 3)} onChange={(i) => setLabParams((pp) => ({ ...pp, ch: i }))} />
            <div className="mt-2 grid grid-cols-1 gap-1">
              <LabSlider k="sh" label="Shadows" min={-80} max={80} />
              <LabSlider k="mid" label="Midtones" min={-80} max={80} />
              <LabSlider k="hi" label="Highlights" min={-80} max={80} />
            </div>
            <div className="mt-2">
              <LabChips options={CURVE_PRESETS.map((c) => c.label)} value={-1} onChange={(i) => setLabParams((pp) => ({ ...pp, sh: CURVE_PRESETS[i].sh, mid: CURVE_PRESETS[i].mid, hi: CURVE_PRESETS[i].hi }))} />
            </div>
          </>
        )
      case 'whitebalance':
        return (
          <>
            <LabSlider k="temp" label="Temperature" min={-100} max={100} />
            <LabSlider k="tint" label="Tint" min={-100} max={100} />
          </>
        )
      case 'tonalcontrast':
        return (
          <>
            <LabSlider k="shadows" label="Shadows contrast" min={-100} max={100} />
            <LabSlider k="midtones" label="Midtones contrast" min={-100} max={100} />
            <LabSlider k="highlights" label="Highlights contrast" min={-100} max={100} />
          </>
        )
      case 'rotate':
        return (
          <>
            <LabSlider k="deg" label="Straighten angle" min={-45} max={45} step={0.5} />
            <div className="mt-1 flex gap-1">
              <button type="button" onClick={() => setLabParams((pp) => ({ ...pp, deg: 0 }))} className="rounded bg-white/8 px-2 py-1 text-[9.5px] font-semibold text-slate-200 hover:bg-white/15">Reset</button>
              <span className="text-[9px] leading-tight text-slate-500">canvas expands automatically · 90° steps live in Filters ▸ Rotate</span>
            </div>
          </>
        )
      case 'perspective':
        return (
          <>
            <LabSlider k="vertical" label="Vertical" min={-50} max={50} />
            <LabSlider k="horizontal" label="Horizontal" min={-50} max={50} />
          </>
        )
      case 'expand':
        return (
          <>
            <LabSlider k="pad" label="Pad all sides (px)" min={0} max={400} step={4} />
            <div className="mt-2">
              <LabChips options={['Solid color', 'Mirror edges']} value={Math.round(labParams.mode ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, mode: i }))} />
            </div>
            {Math.round(labParams.mode ?? 0) === 0 && (
              <div className="mt-2 flex items-center gap-2">
                <input type="color" value={expandColor} onChange={(e) => setExpandColor(e.target.value)} className="h-8 w-12 cursor-pointer rounded-md border border-white/15 bg-transparent" aria-label="Expand fill color" />
                <span className="text-[10px] text-slate-400">fill color</span>
              </div>
            )}
          </>
        )
      case 'heal':
        return (
          <>
            <LabSlider k="radius" label="Heal size" min={8} max={90} />
            <div className="mt-2 rounded-md bg-emerald-500/10 px-2 py-1.5 text-[10px] text-emerald-200">Click or drag over blemishes on the photo — each spot is blended from its surroundings.</div>
          </>
        )
      case 'selective':
        return (
          <>
            <div className="mb-1 text-[10px] text-slate-400">{selPoints.length} control point{selPoints.length === 1 ? '' : 's'} — click the photo to add more.</div>
            {selPoints.length > 0 && (
              <>
                <div className="mb-2 flex items-center gap-1">
                  {selPoints.map((_, i) => (
                    <button key={i} type="button" onClick={() => setSelActive(i)} className={`h-6 w-6 rounded-full text-[9px] font-bold ${i === selActive ? 'bg-fuchsia-600 text-white' : 'bg-white/10 text-slate-300'}`} aria-label={`Select point ${i + 1}`}>{i + 1}</button>
                  ))}
                  {selActive >= 0 && (
                    <button type="button" onClick={() => { setSelPoints((pts) => pts.filter((_, i) => i !== selActive)); setSelActive(-1) }} className="ml-1 rounded bg-rose-500/20 px-2 py-0.5 text-[9px] font-bold text-rose-200 hover:bg-rose-500/30">Delete point</button>
                  )}
                </div>
                {selActive >= 0 && selPoints[selActive] && (
                  <div className="grid grid-cols-1 gap-1">
                    <LabSlider k="radius" label="Falloff radius" min={60} max={420} step={10} />
                    <label className="block text-[10px] text-slate-400"><span className="flex justify-between"><span>Brightness</span><span className="tabular-nums text-slate-300">{selPoints[selActive].b}</span></span>
                      <input type="range" min={-100} max={100} value={selPoints[selActive].b} onChange={(e) => setSelPoints((pts) => pts.map((v, i) => (i === selActive ? { ...v, b: Number(e.target.value) } : v)))} className="w-full accent-fuchsia-400" aria-label="Point brightness" />
                    </label>
                    <label className="block text-[10px] text-slate-400"><span className="flex justify-between"><span>Contrast</span><span className="tabular-nums text-slate-300">{selPoints[selActive].c}</span></span>
                      <input type="range" min={-100} max={100} value={selPoints[selActive].c} onChange={(e) => setSelPoints((pts) => pts.map((v, i) => (i === selActive ? { ...v, c: Number(e.target.value) } : v)))} className="w-full accent-fuchsia-400" aria-label="Point contrast" />
                    </label>
                    <label className="block text-[10px] text-slate-400"><span className="flex justify-between"><span>Saturation</span><span className="tabular-nums text-slate-300">{selPoints[selActive].s}</span></span>
                      <input type="range" min={-100} max={100} value={selPoints[selActive].s} onChange={(e) => setSelPoints((pts) => pts.map((v, i) => (i === selActive ? { ...v, s: Number(e.target.value) } : v)))} className="w-full accent-fuchsia-400" aria-label="Point saturation" />
                    </label>
                    <label className="block text-[10px] text-slate-400"><span className="flex justify-between"><span>Structure</span><span className="tabular-nums text-slate-300">{selPoints[selActive].st}</span></span>
                      <input type="range" min={-100} max={100} value={selPoints[selActive].st} onChange={(e) => setSelPoints((pts) => pts.map((v, i) => (i === selActive ? { ...v, st: Number(e.target.value) } : v)))} className="w-full accent-fuchsia-400" aria-label="Point structure" />
                    </label>
                  </div>
                )}
              </>
            )}
          </>
        )
      case 'adjustbrush':
        return (
          <>
            <LabChips options={['Dodge', 'Burn', 'Exposure', 'Saturation', 'Temperature']} value={['dodge', 'burn', 'exposure', 'saturation', 'temperature'].indexOf(adjKind)} onChange={(i) => setAdjKind(['dodge', 'burn', 'exposure', 'saturation', 'temperature'][i] as AdjustKind)} />
            <div className="mt-2 grid gap-1">
              <LabSlider k="strength" label="Strength" min={5} max={100} />
              <LabSlider k="size" label="Brush size" min={6} max={200} />
            </div>
            <div className="mt-2 rounded-md bg-fuchsia-500/10 px-2 py-1.5 text-[10px] text-fuchsia-200">Paint directly on the photo — the adjustment is applied only where you brush.</div>
          </>
        )
      case 'vignette':
        return <LabSlider k="strength" label="Strength" min={-100} max={100} />
      case 'frames':
        return (
          <>
            <LabChips options={FRAME_STYLES as unknown as string[]} value={Math.round(labParams.style ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, style: i }))} />
            <div className="mt-2">
              <LabSlider k="width" label="Border width" min={8} max={160} step={2} />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <input type="color" value={frameColor} onChange={(e) => setFrameColor(e.target.value)} className="h-8 w-12 cursor-pointer rounded-md border border-white/15 bg-transparent" aria-label="Frame color" />
              <span className="text-[10px] text-slate-400">frame color</span>
            </div>
          </>
        )
      case 'lensblur':
        return (
          <div className="grid grid-cols-2 gap-x-2 gap-y-1">
            <LabSlider k="blur" label="Blur" min={4} max={100} />
            <LabSlider k="fr" label="Focus size" min={5} max={80} />
            <LabSlider k="fx" label="Focus X" min={0} max={100} />
            <LabSlider k="fy" label="Focus Y" min={0} max={100} />
          </div>
        )
      case 'glow':
        return (
          <>
            <LabSlider k="glow" label="Glow" min={0} max={100} />
            <LabSlider k="saturation" label="Saturation" min={-50} max={80} />
          </>
        )
      case 'hdr':
        return (
          <>
            <LabSlider k="strength" label="Filter strength" min={0} max={100} />
            <LabSlider k="brightness" label="Brightness" min={-50} max={50} />
            <LabSlider k="saturation" label="Saturation" min={-50} max={60} />
          </>
        )
      case 'grunge':
        return (
          <>
            <LabChips options={['Scratches', 'Blotch', 'Cracks', 'Dust']} value={Math.round(labParams.style ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, style: i }))} />
            <div className="mt-2 grid gap-1">
              <LabSlider k="strength" label="Strength" min={5} max={100} />
              <LabSlider k="randomness" label="Randomness" min={0} max={100} />
            </div>
          </>
        )
      case 'bw':
        return <LabChips options={BW_LABELS} value={Math.round(labParams.preset ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, preset: i }))} />
      case 'noir':
        return (
          <>
            <LabChips options={NOIR_LABELS} value={Math.round(labParams.filter ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, filter: i }))} />
            <div className="mt-2 grid gap-1">
              <LabSlider k="strength" label="Strength" min={0} max={100} />
              <LabSlider k="grain" label="Grain" min={0} max={60} />
              <LabSlider k="vignette" label="Vignette" min={0} max={70} />
            </div>
          </>
        )
      case 'vintage':
        return (
          <>
            <LabChips options={VINTAGE_NAMES} value={Math.round(labParams.style ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, style: i }))} />
            <div className="mt-2 grid gap-1">
              <LabSlider k="strength" label="Style strength" min={10} max={100} />
              <LabSlider k="grain" label="Grain (−1 = style)" min={-1} max={60} />
              <LabSlider k="brightness" label="Brightness" min={-50} max={50} />
              <LabSlider k="saturation" label="Saturation" min={-60} max={40} />
              <LabSlider k="vignette" label="Vignette (−1 = style)" min={-1} max={80} />
            </div>
          </>
        )
      case 'doubleexposure':
        return (
          <>
            <label className="mb-2 flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-white/20 bg-black/30 px-3 py-3 text-[11px] text-slate-300 hover:border-fuchsia-400/50">
              <input type="file" accept="image/*" className="hidden" onChange={onOverImagePicked} />
              <Blend className="h-4 w-4" /> {overImgCanvas ? 'Replace second photo' : 'Pick the second photo'}
            </label>
            {overImgCanvas && (
              <div className="mb-2 flex items-center gap-2">
                <img src={overImgCanvas.toDataURL()} alt="Second photo preview" className="h-10 w-16 rounded border border-white/15 object-cover" />
                <button type="button" onClick={() => setOverImgCanvas(null)} className="rounded bg-rose-500/20 px-2 py-0.5 text-[9px] font-bold text-rose-200 hover:bg-rose-500/30">Remove</button>
              </div>
            )}
            <LabChips options={BLEND_MODES as unknown as string[]} value={Math.round(labParams.mode ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, mode: i }))} />
            <div className="mt-2">
              <LabSlider k="opacity" label="Blend opacity" min={5} max={100} />
            </div>
          </>
        )
      case 'portrait':
        return (
          <>
            <LabSlider k="smooth" label="Skin smoothing" min={0} max={100} />
            <LabSlider k="clarity" label="Clarity" min={0} max={100} />
          </>
        )
      case 'datamosh':
        return (
          <>
            <LabChips options={['Pixel Sort H', 'Pixel Sort V', 'Block Mosh', 'Melt']} value={Math.round(labParams.style ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, style: i }))} />
            <div className="mt-2 grid gap-1">
              <LabSlider k="intensity" label="Intensity" min={5} max={100} />
              <LabSlider k="threshold" label="Sort threshold" min={5} max={95} />
              <LabSlider k="seed" label="Seed (variation)" min={1} max={30} />
            </div>
            <div className="mt-2 rounded-md bg-fuchsia-500/10 px-2 py-1.5 text-[10px] text-fuchsia-200">Pixel sorting rewrites bright runs by luminance; Block Mosh & Melt corrupt the frame like a broken codec.</div>
          </>
        )
      case 'blobtrack':
        return (
          <>
            <LabChips options={['Brackets', 'Boxes', 'Reticles']} value={Math.round(labParams.hud ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, hud: i }))} />
            <div className="mt-2 grid gap-1">
              <LabSlider k="sensitivity" label="Detection sensitivity" min={10} max={90} />
              <LabSlider k="minsize" label="Minimum blob size" min={0} max={100} />
            </div>
            <div className="mt-2 rounded-md bg-emerald-500/10 px-2 py-1.5 text-[10px] text-emerald-200">Connected bright regions become tracked targets with IDs, confidence, centroids and motion vectors.</div>
          </>
        )
      case 'flashlight':
        return (
          <div className="grid grid-cols-2 gap-x-2 gap-y-1">
            <LabSlider k="fx" label="Beam X" min={0} max={100} />
            <LabSlider k="fy" label="Beam Y" min={0} max={100} />
            <LabSlider k="size" label="Beam size" min={5} max={90} />
            <LabSlider k="intensity" label="Intensity" min={0} max={100} />
          </div>
        )
      case 'receipt':
        return (
          <>
            <LabChips options={['Thermal', 'Dark Roll', 'Aged Ticket']} value={Math.round(labParams.style ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, style: i }))} />
            <div className="mt-2 grid gap-1">
              <LabSlider k="dots" label="Dot pitch" min={2} max={12} />
              <LabSlider k="fade" label="Ink fade" min={0} max={100} />
              <LabSlider k="gaps" label="Printhead gaps" min={0} max={100} />
            </div>
            <div className="mt-2 rounded-md bg-fuchsia-500/10 px-2 py-1.5 text-[10px] text-fuchsia-200">The photo is re-printed as an 8×8 ordered-dither receipt — jittered thermal dots, pass gaps, torn edges.</div>
          </>
        )
      case 'crt':
        return (
          <div className="grid grid-cols-2 gap-x-2 gap-y-1">
            <LabSlider k="curvature" label="Curvature" min={0} max={100} />
            <LabSlider k="scan" label="Scanlines" min={0} max={100} />
            <LabSlider k="grille" label="RGB grille" min={0} max={100} />
            <LabSlider k="glow" label="Phosphor glow" min={0} max={100} />
            <LabSlider k="noise" label="Static noise" min={0} max={100} />
          </div>
        )
      case 'dither':
        return (
          <>
            <LabChips options={['Floyd-Steinberg', 'Atkinson', 'Bayer 4×4', 'Bayer 8×8', 'Halftone', 'Threshold']} value={Math.round(labParams.algo ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, algo: i }))} />
            <div className="mt-2">
              <LabChips options={['Mono ink', 'Rose ink', 'Sepia ink', 'Blue ink']} value={Math.round(labParams.tone ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, tone: i }))} />
            </div>
            <div className="mt-2 grid gap-1">
              <LabSlider k="block" label="Cell size (px)" min={1} max={8} />
              <LabSlider k="gain" label="Contrast gain" min={0} max={100} />
            </div>
          </>
        )
      case 'phosphor':
        return (
          <>
            <LabChips options={['Pink', 'Rose', 'Magenta', 'Neon']} value={Math.round(labParams.style ?? 0)} onChange={(i) => setLabParams((pp) => ({ ...pp, style: i }))} />
            <div className="mt-2 grid gap-1">
              <LabSlider k="glow" label="Bloom" min={0} max={100} />
              <LabSlider k="scan" label="Scanlines" min={0} max={100} />
              <LabSlider k="noise" label="Grain" min={0} max={100} />
            </div>
            <div className="mt-2 rounded-md bg-fuchsia-500/10 px-2 py-1.5 text-[10px] text-fuchsia-200">Luminance is remapped through a rose-phosphor ramp — a glowing pink monochrome monitor.</div>
          </>
        )
      case 'colormix': {
        const sel = Math.round(labParams.cmSel ?? 0)
        return (
          <>
            <LabChips options={['Reds', 'Yellows', 'Greens', 'Cyans', 'Blues', 'Magentas']} value={sel} onChange={(i) => setLabParams((pp) => ({ ...pp, cmSel: i }))} />
            <div className="mt-2 grid grid-cols-1 gap-1">
              <LabSlider k={`cmh${sel}`} label="Hue shift" min={-100} max={100} />
              <LabSlider k={`cms${sel}`} label="Saturation" min={-100} max={100} />
              <LabSlider k={`cml${sel}`} label="Luminance" min={-100} max={100} />
            </div>
            <div className="mt-2 rounded-md bg-fuchsia-500/10 px-2 py-1.5 text-[10px] text-fuchsia-200">Six editable color ranges with soft falloff — shift hue, saturation and luminance per range like a pro color mixer.</div>
          </>
        )
      }
      case 'tiltshift':
        return (
          <>
            <div className="grid grid-cols-2 gap-x-2 gap-y-1">
              <LabSlider k="blur" label="Blur" min={0} max={100} />
              <LabSlider k="fy" label="Focus Y" min={0} max={100} />
              <LabSlider k="band" label="Sharp band" min={5} max={90} />
              <LabSlider k="boost" label="Color boost" min={0} max={100} />
            </div>
            <div className="mt-2 rounded-md bg-fuchsia-500/10 px-2 py-1.5 text-[10px] text-fuchsia-200">Miniature look: everything outside the horizontal focus band melts into blur while the band pops with saturation.</div>
          </>
        )
      case 'autolevels':
        return (
          <>
            <LabSlider k="strength" label="Strength" min={0} max={100} />
            <div className="mt-2 rounded-md bg-emerald-500/10 px-2 py-1.5 text-[10px] text-emerald-200">Histogram auto-levels: per-channel 0.4% clip detection + full-range stretch. High strength = punchy, low = subtle cleanup.</div>
          </>
        )
      default:
        return null
    }
  }

  /* ---------- render ---------- */
  return (
    <AppShell>
      <Toolbar className="gap-1">
        <LogoEnna size={18} className="mx-1 flex-none" />
        <div className="mr-1 min-w-0">
          <div className="truncate text-xs font-semibold text-slate-100">Enna E/Dtor</div>
          <div className="text-[9.5px] text-slate-500">{docW} × {docH} · {layers.length} layer{layers.length === 1 ? '' : 's'} · {docName}</div>
        </div>

        <TBtn title="Open from File Manager" onClick={() => { void fsLoad(); setOpenDialog(true) }}>
          <FolderOpen className="h-4 w-4" /> <span className="hidden @[900px]:inline">Open</span>
        </TBtn>
        <TBtn title="New blank canvas" onClick={() => newDoc(1280, 800, '#ffffff')}>
          <PlusSquareIcon />
        </TBtn>
        <TBtn title="Undo (Ctrl+Z)" onClick={doUndo} disabled={undoStack.current.length === 0}>
          <Undo2 className="h-4 w-4" />
        </TBtn>
        <TBtn title="Redo (Ctrl+Shift+Z)" onClick={doRedo} disabled={redoStack.current.length === 0}>
          <Redo2 className="h-4 w-4" />
        </TBtn>
        <TBtn title="Filters & adjustments" active={showFilters} onClick={() => setShowFilters((v) => !v)}>
          <Wand2 className="h-4 w-4" /> <span className="hidden @[1000px]:inline">Filters</span>
        </TBtn>
        <TBtn
          title="Photo Lab — pro photo tools: tune, curves, HDR, heal, selective, vintage & more"
          active={labOpen}
          onClick={() => { setLabOpen((v) => !v); if (labOpen) handleLabCancel() }}
        >
          <Aperture className="h-4 w-4" /> <span className="hidden @[1000px]:inline">Photo Lab</span>
        </TBtn>
        <TBtn
          title="AI Studio — the AI reads your photo, then you type the customization you want"
          active={aiStudioOpen}
          onClick={openAiStudio}
        >
          <Bot className="h-4 w-4" /> <span className="hidden @[1000px]:inline">AI Studio</span>
        </TBtn>
        <TBtn title="Save back to the OS File Manager" onClick={() => void saveToFiles()}>
          <Save className="h-4 w-4" /> <span className="hidden @[900px]:inline">Save to Files</span>
        </TBtn>
        <TBtn title="Export as PNG / JPG / WEBP" onClick={() => void exportAs()}>
          <Sparkles className="h-4 w-4" /> <span className="hidden @[1000px]:inline">{exportKind.toUpperCase()}</span>
        </TBtn>
        <select
          value={exportKind}
          onChange={(e) => setExportKind(e.target.value as 'png' | 'jpeg' | 'webp')}
          className="h-8 rounded-md border border-white/10 bg-black/30 px-1.5 text-[10.5px] text-slate-300 outline-none"
          aria-label="Export format"
        >
          <option value="png">PNG</option>
          <option value="jpeg">JPG</option>
          <option value="webp">WEBP</option>
        </select>

        <div className="ml-auto flex items-center gap-1">
          <TBtn title="Zoom out" onClick={() => setZoom((z) => Math.max(0.05, z / 1.25))}>
            <MinusSquare className="h-4 w-4" />
          </TBtn>
          <span className="w-12 text-center text-[10.5px] tabular-nums text-slate-400">{Math.round(zoom * 100)}%</span>
          <TBtn title="Zoom in" onClick={() => setZoom((z) => Math.min(8, z * 1.25))}>
            <Plus className="h-4 w-4" />
          </TBtn>
          <TBtn title="Fit canvas" onClick={() => fitZoom(docW, docH)}>
            <Maximize className="h-4 w-4" />
          </TBtn>
        </div>
      </Toolbar>

      {/* filter bar */}
      {showFilters && (
        <div className="flex flex-none flex-wrap items-center gap-3 border-b border-white/10 bg-[#17141f] px-3 py-2 text-[10.5px]">
          <span className="font-semibold uppercase tracking-wider text-slate-400">Adjust — preview live, apply to layer</span>
          {([
            ['brightness', 0, 250, 'Bright'],
            ['contrast', 0, 250, 'Contrast'],
            ['saturation', 0, 300, 'Saturate'],
            ['hue', -180, 180, 'Hue'],
            ['blur', 0, 24, 'Blur'],
          ] as Array<[keyof FilterState, number, number, string]>).map(([k, min, max, label]) => (
            <label key={k} className="flex items-center gap-1.5 text-slate-300">
              {label}
              <input
                type="range"
                min={min}
                max={max}
                value={filter[k]}
                onChange={(e) => setFilter((f) => ({ ...f, [k]: Number(e.target.value) }))}
                className="w-24 accent-fuchsia-400"
                aria-label={label}
              />
              <span className="w-9 tabular-nums text-slate-500">{filter[k]}</span>
            </label>
          ))}
          <TBtn onClick={applyFilterToActive} disabled={filterCss === 'none'} title="Bake the preview into the layer">
            Apply
          </TBtn>
          <span className="mx-1 h-4 w-px bg-white/10" />
          <TBtn onClick={() => quickFilter('grayscale(1)', 'Grayscale')} title="Desaturate the layer">Gray</TBtn>
          <TBtn onClick={() => quickFilter('invert(1)', 'Inverted')} title="Invert colors">Invert</TBtn>
          <TBtn onClick={() => quickFilter('sepia(0.85)', 'Sepia')} title="Vintage sepia">Sepia</TBtn>
          <TBtn onClick={sharpenActive} title="Convolution sharpen">Sharpen</TBtn>
          <TBtn onClick={pixelateActive} title="Mosaic pixelate">Pixelate</TBtn>
          <span className="mx-1 h-4 w-px bg-white/10" />
          <TBtn onClick={() => transformDoc('rot90')} title="Rotate the whole canvas 90°"><RotateCw className="h-3.5 w-3.5" /> Rotate</TBtn>
          <TBtn onClick={() => transformDoc('flipH')} title="Flip canvas horizontally"><FlipHorizontal className="h-3.5 w-3.5" /></TBtn>
          <TBtn onClick={() => transformDoc('flipV')} title="Flip canvas vertically"><FlipVertical className="h-3.5 w-3.5" /></TBtn>
          <TBtn onClick={resizeDoc} title="Halve the canvas size">½ size</TBtn>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* tool rail */}
        <div className="flex w-11 flex-none flex-col items-center gap-0.5 border-r border-white/10 bg-[#141219] py-1.5">
          {TOOL_ITEMS.map((t) => (
            <button
              key={t.id}
              type="button"
              title={`${t.label} (${t.key})`}
              aria-label={t.label}
              onClick={() => setTool(t.id)}
              className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                tool === t.id ? 'bg-fuchsia-600/70 text-white' : 'text-slate-400 hover:bg-white/10 hover:text-slate-200'
              }`}
            >
              {t.icon}
            </button>
          ))}
          <div className="my-1 h-px w-6 bg-white/10" />
          <button
            type="button"
            title={`Symmetry: ${SYM_LABEL[symmetry]} — click to cycle`}
            onClick={() => {
              const order: SymmetryMode[] = ['none', 'h', 'v', 'quad', 'radial']
              setSymmetry(order[(order.indexOf(symmetry) + 1) % order.length])
            }}
            className={`flex h-8 w-8 items-center justify-center rounded-md ${symmetry !== 'none' ? 'bg-fuchsia-600/50 text-white' : 'text-slate-400 hover:bg-white/10'}`}
            aria-label="Cycle symmetry mode"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 3v18" /><path d="M9 6l-5 6 5 6" /><path d="M15 6l5 6-5 6" />
            </svg>
          </button>
          <div className="mt-auto flex flex-col items-center gap-1 pb-1">
            <div className="h-6 w-6 rounded-md border border-white/25" style={{ background: color }} title={`Current color ${color}`} />
            <span className="text-[8px] text-slate-500">{symmetry === 'none' ? '' : symmetry.toUpperCase()}</span>
          </div>
        </div>

        {/* canvas stage */}
        <div
          ref={stageRef}
          className="relative min-h-0 flex-1 overflow-hidden bg-[#0c0c10]"
          onContextMenu={(e) => {
            e.preventDefault()
            const r = stageRef.current!.getBoundingClientRect()
            setPaletteOpen({ x: e.clientX - r.left, y: e.clientY - r.top })
          }}
        >
          <div
            className="absolute left-1/2 top-1/2"
            style={{ transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px))` }}
          >
            <div
              className="relative shadow-2xl"
              style={{
                width: docW * zoom,
                height: docH * zoom,
                backgroundImage: `url(${checker})`,
                backgroundSize: `${16 * Math.max(1, zoom * 0.5)}px`,
              }}
            >
              <canvas
                ref={viewRef}
                width={docW}
                height={docH}
                className="absolute inset-0 h-full w-full"
                style={{ imageRendering: zoom >= 3 ? 'pixelated' : 'auto' }}
              />
              <canvas
                ref={labCanvasRef}
                width={docW}
                height={docH}
                className="pointer-events-none absolute inset-0 h-full w-full"
                aria-hidden="true"
              />
              <canvas
                ref={overlayRef}
                width={docW}
                height={docH}
                tabIndex={0}
                className={`absolute inset-0 h-full w-full outline-none ${tool === 'pan' || spaceDown.current ? 'cursor-grab' : tool === 'picker' ? 'cursor-crosshair' : 'cursor-crosshair'}`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerLeave={() => setCursorPos(null)}
              />
              {textInput && (
                <div
                  className="absolute z-20 flex items-center gap-1"
                  style={{ left: textInput.x * zoom, top: textInput.y * zoom }}
                >
                  <input
                    autoFocus
                    value={textInput.value}
                    onChange={(e) => setTextInput((t) => (t ? { ...t, value: e.target.value } : t))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitText()
                      if (e.key === 'Escape') setTextInput(null)
                      e.stopPropagation()
                    }}
                    placeholder="Type, then Enter…"
                    className="h-8 w-48 rounded-md border border-fuchsia-400/60 bg-black/85 px-2 text-xs text-white outline-none"
                    style={{ fontSize: Math.max(11, fontSize * zoom * 0.35) }}
                    aria-label="Text to place on canvas"
                  />
                  <button type="button" onClick={commitText} className="h-8 rounded-md bg-fuchsia-600 px-2 text-[10px] font-bold text-white" aria-label="Commit text">✓</button>
                </div>
              )}
              {cropRect && (
                <div className="absolute bottom-2 right-2 z-20 flex gap-1.5">
                  <button type="button" onClick={applyCrop} className="rounded-md bg-fuchsia-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-fuchsia-500">Apply crop</button>
                  <button type="button" onClick={() => setCropRect(null)} className="rounded-md bg-black/70 px-2.5 py-1.5 text-[10px] font-bold text-slate-200 hover:bg-black">Cancel</button>
                </div>
              )}
            </div>
          </div>

          <PaletteWheel />

          {/* Photo Lab looks + tools dock */}
          {labOpen && (
            <div className="absolute inset-x-0 bottom-0 z-20 border-t border-white/10 bg-[#15131c]/97 px-3 pb-2 pt-1.5 backdrop-blur">
              <div className="mb-1 flex items-center justify-between">
                <div className="text-[9.5px] font-bold uppercase tracking-[0.2em] text-fuchsia-300">Photo Lab — pro photo engine</div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={doUndo}
                    disabled={undoStack.current.length === 0}
                    title="Undo (Ctrl+Z)"
                    aria-label="Undo"
                    className={`flex h-6 w-6 items-center justify-center rounded ${undoStack.current.length === 0 ? 'text-slate-600' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={doRedo}
                    disabled={redoStack.current.length === 0}
                    title="Redo (Ctrl+Shift+Z)"
                    aria-label="Redo"
                    className={`flex h-6 w-6 items-center justify-center rounded ${redoStack.current.length === 0 ? 'text-slate-600' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void runMagicAI()}
                    disabled={!!busy}
                    title="Magic AI — pick the best look & tune for this photo"
                    aria-label="Magic AI suggestion"
                    className="flex h-6 items-center gap-1 rounded-full bg-gradient-to-r from-fuchsia-600 to-rose-500 px-2.5 text-[9.5px] font-bold text-white shadow hover:from-fuchsia-500 hover:to-rose-400 disabled:opacity-50"
                  >
                    <Wand2 className="h-3 w-3" /> Magic
                  </button>
                  <button
                    type="button"
                    onClick={openAiStudio}
                    disabled={!!busy}
                    title="AI Studio — the AI reads the photo, then you type the edit you want"
                    aria-label="AI Studio"
                    className="flex h-6 items-center gap-1 rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-500 px-2.5 text-[9.5px] font-bold text-white shadow hover:from-violet-500 hover:to-fuchsia-400 disabled:opacity-50"
                  >
                    <Bot className="h-3 w-3" /> AI
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHist((v) => !v)}
                    title="Toggle RGB histogram"
                    aria-label="Toggle RGB histogram"
                    aria-pressed={showHist}
                    className={`flex h-6 w-6 items-center justify-center rounded ${showHist ? 'bg-fuchsia-600/50 text-white' : 'text-slate-400 hover:bg-white/10 hover:text-white'}`}
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setLabOpen(false); handleLabCancel() }}
                    className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white"
                    aria-label="Close Photo Lab"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {showHist && (
                <canvas ref={histCanvasRef} className="mb-1 h-14 w-full rounded-md border border-white/10 bg-black/50" aria-label="RGB histogram of the photo" />
              )}
              <div className="flex gap-1.5 overflow-x-auto os-scroll pb-1">
                {LOOKS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => void applyLook(l.id)}
                    className="flex h-9 w-16 flex-none flex-col items-center justify-center rounded-md border border-white/10 text-[9px] font-bold text-white/95 shadow-inner transition-transform hover:scale-105"
                    style={{ background: l.css }}
                    aria-label={`Apply ${l.name} look`}
                  >
                    {l.name}
                  </button>
                ))}
              </div>
              <div className="mt-1 grid grid-cols-12 gap-0.5">
                {LAB_TOOLS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openLabTool(t.id)}
                    title={t.label}
                    aria-label={t.label}
                    className={`flex flex-col items-center gap-0 rounded-md px-0.5 py-1 transition-colors ${
                      labTool === t.id ? 'bg-fuchsia-600/50 text-white' : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {t.icon}
                    <span className="w-full truncate text-center text-[7px] leading-tight text-slate-400">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Photo Lab tool dialog */}
          {labTool && (
            <div className="absolute right-3 top-3 z-30 flex max-h-[calc(100%-24px)] w-[280px] flex-col overflow-y-auto os-scroll rounded-xl border border-white/12 bg-[#181820]/97 p-3 shadow-2xl backdrop-blur">
              <div className="mb-2 flex items-center justify-between">
                <div className="text-xs font-bold text-slate-100">{LAB_LABEL[labTool]}</div>
                <button type="button" onClick={handleLabCancel} className="text-slate-400 hover:text-white" aria-label="Close tool">
                  <X className="h-4 w-4" />
                </button>
              </div>
              {renderLabBody()}
              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onPointerDown={startCompare}
                  onPointerUp={stopCompare}
                  onPointerLeave={stopCompare}
                  onPointerCancel={stopCompare}
                  title="Hold to see the photo before this tool"
                  className={`rounded-md px-2.5 py-1.5 text-[10px] font-bold transition-colors ${compareOn ? 'bg-amber-500 text-black' : 'bg-white/8 text-slate-200 hover:bg-white/15'}`}
                >
                  {compareOn ? 'Original' : 'Hold: Compare'}
                </button>
                <div className="flex gap-1.5">
                  <button type="button" onClick={handleLabCancel} className="rounded-md bg-white/8 px-2.5 py-1.5 text-[10px] font-bold text-slate-200 hover:bg-white/15">Cancel</button>
                  {LAB_DONE_TOOLS.has(labTool) ? (
                    <button type="button" onClick={handleLabCancel} className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-emerald-500">Done</button>
                  ) : (
                    <button type="button" onClick={() => void applyLab()} className="rounded-md bg-fuchsia-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-fuchsia-500">Apply</button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* AI Studio — AI reads the photo, then you type the customization */}
          {aiStudioOpen && (
            <div className="absolute right-3 top-3 z-30 flex max-h-[calc(100%-24px)] w-[300px] flex-col overflow-hidden rounded-xl border border-fuchsia-500/25 bg-[#161019]/97 shadow-2xl backdrop-blur">
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-fuchsia-200">
                  <Bot className="h-4 w-4" /> AI Studio
                </div>
                <button type="button" onClick={() => setAiStudioOpen(false)} className="text-slate-400 hover:text-white" aria-label="Close AI Studio">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto os-scroll p-3">
                {/* step 1 — what the AI sees */}
                <div className="mb-2.5 rounded-lg bg-black/40 p-2">
                  <div className="mb-1 flex items-center justify-between">
                    <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-fuchsia-300">Step 1 · AI reads the photo</div>
                    <button
                      type="button"
                      onClick={() => void readAiImage()}
                      disabled={aiPhase === 'reading' || !!busy}
                      className="text-[9px] font-bold text-fuchsia-300 hover:text-fuchsia-200 disabled:opacity-40"
                      aria-label="Re-read the photo with AI"
                    >
                      re-read
                    </button>
                  </div>
                  {aiPhase === 'reading' ? (
                    <div className="flex items-center gap-1.5 text-[10.5px] text-slate-400">
                      <Loader2 className="h-3 w-3 animate-spin" /> Studying your photo…
                    </div>
                  ) : (
                    <p className="text-[10.5px] leading-snug text-slate-300">{aiRead || 'The AI will describe what it sees here.'}</p>
                  )}
                </div>
                {/* step 2 — typed customization */}
                <div className="mb-2.5">
                  <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-fuchsia-300">Step 2 · Type your customization</div>
                  <textarea
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        void runAiCommand()
                      }
                      e.stopPropagation()
                    }}
                    rows={2}
                    placeholder="e.g. make it warm and cinematic, then crop square"
                    className="w-full resize-none rounded-md border border-white/15 bg-black/50 px-2 py-1.5 text-[11px] text-slate-100 outline-none placeholder:text-slate-600 focus:border-fuchsia-400/60"
                    aria-label="Describe the customization you want"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {AI_CHIPS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => void runAiCommand(c)}
                        disabled={aiPhase === 'working' || !!busy}
                        className="rounded-full bg-white/8 px-2 py-0.5 text-[9px] font-semibold text-slate-300 hover:bg-fuchsia-600/40 hover:text-white disabled:opacity-40"
                        aria-label={`AI edit: ${c}`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void runAiCommand()}
                    disabled={aiPhase === 'working' || !!busy || !aiPrompt.trim()}
                    className="mt-2 flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-gradient-to-r from-fuchsia-600 to-rose-500 text-[10.5px] font-bold text-white hover:from-fuchsia-500 hover:to-rose-400 disabled:opacity-40"
                    aria-label="Apply the requested edit with AI"
                  >
                    {aiPhase === 'working' ? (
                      <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Applying…</>
                    ) : (
                      <><Send className="h-3.5 w-3.5" /> Apply with AI</>
                    )}
                  </button>
                </div>
                {aiError && (
                  <div className="mb-2.5 rounded-md bg-rose-500/15 px-2 py-1.5 text-[10px] leading-snug text-rose-200">{aiError}</div>
                )}
                {/* last result */}
                {(aiPlan || aiSteps.length > 0) && (
                  <div className="mb-2.5 rounded-lg bg-black/40 p-2">
                    <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-emerald-300">Last result</div>
                    {aiPlan && <p className="mb-1 text-[10.5px] leading-snug text-slate-300">{aiPlan}</p>}
                    {aiSteps.length > 0 && (
                      <ul className="space-y-0.5">
                        {aiSteps.map((s, i) => (
                          <li key={`${i}-${s}`} className="flex items-start gap-1 text-[10px] leading-snug text-emerald-200">
                            <span className="text-emerald-400">✓</span> {s}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {/* session history */}
                {aiLog.length > 0 && (
                  <div>
                    <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Session history</div>
                    <div className="space-y-1">
                      {aiLog.map((e) => (
                        <div key={e.at} className="rounded-md bg-white/5 px-2 py-1.5">
                          <div className="truncate text-[10px] font-semibold text-slate-200">&ldquo;{e.prompt}&rdquo;</div>
                          <div className="truncate text-[9px] text-slate-500">{e.steps.join(' · ') || e.plan || 'no changes'}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {aiHasBase && (
                <div className="border-t border-white/10 p-2">
                  <button
                    type="button"
                    onClick={revertAiAll}
                    className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-white/8 text-[10px] font-bold text-slate-200 hover:bg-white/15"
                    aria-label="Revert all AI Studio edits"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Revert all AI edits
                  </button>
                  <div className="mt-1 text-center text-[9px] leading-snug text-slate-500">Pixel edits are also reversible with the Undo button (Ctrl+Z)</div>
                </div>
              )}
            </div>
          )}

          {/* crop aspect chips */}
          {tool === 'crop' && (
            <div className="absolute bottom-10 left-1/2 z-20 flex -translate-x-1/2 flex-wrap justify-center gap-1 rounded-lg border border-white/10 bg-black/75 px-2 py-1.5">
              {CROP_ASPECTS.map((a) => (
                <button
                  key={a.label}
                  type="button"
                  onClick={() => setCropAspect(a.r)}
                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${cropAspect === a.r ? 'bg-fuchsia-600 text-white' : 'bg-white/8 text-slate-300 hover:bg-white/15'}`}
                  aria-label={`Crop aspect ${a.label}`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}

          {busy && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60">
              <div className="flex items-center gap-2 rounded-lg bg-[#181820] px-4 py-3 text-xs text-slate-200">
                <Loader2 className="h-4 w-4 animate-spin text-fuchsia-300" /> {busy}
              </div>
            </div>
          )}

          <div className="pointer-events-none absolute bottom-2 left-3 flex items-center gap-3 text-[10px] text-slate-500">
            <span>{tool === 'brush' ? ENGINE_LABEL[engine] : TOOL_ITEMS.find((t) => t.id === tool)?.label}</span>
            {cursorPos && <span className="tabular-nums">{Math.round(cursorPos.x)}, {Math.round(cursorPos.y)}</span>}
            <span>right-click = pop-up palette · space = pan</span>
          </div>
        </div>

        {/* right dock */}
        <div className="flex w-60 flex-none flex-col overflow-y-auto os-scroll border-l border-white/10 bg-[#141219]">
          {/* brush */}
          <div className="border-b border-white/10 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Brush className="h-3.5 w-3.5" /> Brush engine
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(['pixel', 'soft', 'chalk', 'spray', 'ribbon', 'shape'] as EngineId[]).map((en) => (
                <button
                  key={en}
                  type="button"
                  onClick={() => { setEngine(en); setTool('brush') }}
                  className={`rounded-md px-1.5 py-1.5 text-[10px] font-semibold capitalize transition-colors ${engine === en ? 'bg-fuchsia-600/60 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/12'}`}
                >
                  {en}
                </button>
              ))}
            </div>
            <label className="mt-3 block text-[10px] text-slate-400">Size — {brushSize}px</label>
            <input type="range" min={1} max={160} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="w-full accent-fuchsia-400" aria-label="Brush size" />
            <label className="mt-1 block text-[10px] text-slate-400">Opacity — {Math.round(brushOpacity * 100)}%</label>
            <input type="range" min={5} max={100} value={Math.round(brushOpacity * 100)} onChange={(e) => setBrushOpacity(Number(e.target.value) / 100)} className="w-full accent-fuchsia-400" aria-label="Brush opacity" />
            <label className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
              Stabilizer
              <button
                type="button"
                onClick={() => setStabilizer((v) => !v)}
                className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${stabilizer ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/8 text-slate-400'}`}
              >
                {stabilizer ? 'ON' : 'OFF'}
              </button>
            </label>
            {stabilizer && (
              <>
                <input type="range" min={10} max={90} value={Math.round(stabilizerStrength * 100)} onChange={(e) => setStabilizerStrength(Number(e.target.value) / 100)} className="w-full accent-fuchsia-400" aria-label="Stabilizer strength" />
                <span className="text-[9px] text-slate-500">smooths shaky lines for clean ink</span>
              </>
            )}
            <label className="mt-2 block text-[10px] text-slate-400">Symmetry — {SYM_LABEL[symmetry]}</label>
            <select
              value={symmetry}
              onChange={(e) => setSymmetry(e.target.value as SymmetryMode)}
              className="mt-1 h-7 w-full rounded-md border border-white/10 bg-black/30 px-1.5 text-[10.5px] text-slate-200 outline-none"
              aria-label="Symmetry mode"
            >
              {(Object.keys(SYM_LABEL) as SymmetryMode[]).map((k) => (
                <option key={k} value={k}>{SYM_LABEL[k]}</option>
              ))}
            </select>
            {tool === 'text' && (
              <>
                <label className="mt-2 block text-[10px] text-slate-400">Font size — {fontSize}px</label>
                <input type="range" min={10} max={200} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-full accent-fuchsia-400" aria-label="Font size" />
                <label className="mt-2 block text-[10px] text-slate-400">Font family</label>
                <div className="mt-1 flex flex-wrap gap-1">
                  {(['sans', 'serif', 'mono', 'display'] as TextFamily[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTextStyle((ts) => ({ ...ts, family: f }))}
                      className={`rounded-full px-2 py-0.5 text-[9.5px] font-semibold capitalize ${textStyle.family === f ? 'bg-fuchsia-600/60 text-white' : 'bg-white/8 text-slate-300 hover:bg-white/15'}`}
                      aria-pressed={textStyle.family === f}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <label className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                  Outline
                  <button type="button" onClick={() => setTextStyle((ts) => ({ ...ts, outline: !ts.outline }))} className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${textStyle.outline ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/8 text-slate-400'}`} aria-pressed={textStyle.outline}>{textStyle.outline ? 'ON' : 'OFF'}</button>
                </label>
                <label className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                  Drop shadow
                  <button type="button" onClick={() => setTextStyle((ts) => ({ ...ts, shadow: !ts.shadow }))} className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${textStyle.shadow ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/8 text-slate-400'}`} aria-pressed={textStyle.shadow}>{textStyle.shadow ? 'ON' : 'OFF'}</button>
                </label>
              </>
            )}
          </div>

          {/* Photo Lab edit stack */}
          <div className="border-b border-white/10 p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <Aperture className="h-3.5 w-3.5" /> Photo Lab stack
              </div>
              <button
                type="button"
                onClick={revertLabAll}
                disabled={editStack.length === 0}
                title="Restore the original photo (undo every Photo Lab edit)"
                className={`rounded px-2 py-0.5 text-[9px] font-bold ${editStack.length > 0 ? 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30' : 'bg-white/5 text-slate-600'}`}
              >
                Revert all
              </button>
            </div>
            {editStack.length === 0 ? (
              <div className="text-[9.5px] leading-relaxed text-slate-500">
                No pro edits yet — open Photo Lab in the toolbar for one-tap looks, tune, curves, HDR, heal, selective points, the Concept Lab (datamosh, CRT, dither…) and more.
              </div>
            ) : (
              <div className="flex max-h-28 flex-col gap-0.5 overflow-y-auto os-scroll">
                {editStack.slice().reverse().map((s, i) => (
                  <div key={`${i}-${s}`} className="flex items-center justify-between gap-2 rounded bg-white/[0.03] px-1.5 py-1">
                    <span className="truncate text-[10px] text-slate-300">{s}</span>
                    <span className="flex-none text-[9px] tabular-nums text-slate-600">#{editStack.length - i}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* color */}
          <div className="border-b border-white/10 p-3">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Color</div>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-9 w-12 cursor-pointer rounded-md border border-white/15 bg-transparent"
                aria-label="Pick a color"
              />
              <input
                value={color}
                onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && setColor(e.target.value)}
                className="h-9 min-w-0 flex-1 rounded-md border border-white/10 bg-black/30 px-2 font-mono text-[11px] text-slate-200 outline-none"
                aria-label="Color hex"
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {recentColors.map((c, i) => (
                <button
                  key={`${c}-${i}`}
                  type="button"
                  onClick={() => setColor(c)}
                  className="h-5 w-5 rounded-full border border-white/20 transition-transform hover:scale-110"
                  style={{ background: c }}
                  aria-label={`Recent color ${c}`}
                />
              ))}
            </div>
          </div>

          {/* layers */}
          <div className="flex min-h-0 flex-1 flex-col p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <Layers className="h-3.5 w-3.5" /> Layers
              </div>
              <div className="flex gap-0.5">
                <button type="button" title="Add layer" onClick={addLayer} className="flex h-6 w-6 items-center justify-center rounded bg-white/8 text-slate-300 hover:bg-white/15" aria-label="Add layer"><Plus className="h-3 w-3" /></button>
                <button type="button" title="Duplicate layer" onClick={duplicateLayer} className="flex h-6 w-6 items-center justify-center rounded bg-white/8 text-slate-300 hover:bg-white/15" aria-label="Duplicate layer"><Copy className="h-3 w-3" /></button>
                <button type="button" title="Merge down" onClick={mergeDown} className="flex h-6 w-6 items-center justify-center rounded bg-white/8 text-slate-300 hover:bg-white/15" aria-label="Merge layer down"><ChevronDown className="h-3 w-3" /></button>
                <button type="button" title="Delete layer" onClick={removeLayer} className="flex h-6 w-6 items-center justify-center rounded bg-white/8 text-rose-300 hover:bg-rose-500/20" aria-label="Delete layer"><Trash2 className="h-3 w-3" /></button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto os-scroll">
              {[...layers].reverse().map((l) => (
                <div
                  key={l.id}
                  className={`rounded-lg border p-2 transition-colors ${l.id === activeId ? 'border-fuchsia-400/50 bg-fuchsia-500/10' : 'border-white/8 bg-white/[0.03] hover:bg-white/[0.06]'}`}
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => patchLayer(l.id, { visible: !l.visible })}
                      className="flex h-6 w-6 flex-none items-center justify-center rounded text-slate-300 hover:bg-white/10"
                      title={l.visible ? 'Hide layer' : 'Show layer'}
                      aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`}
                    >
                      {l.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-slate-600" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveId(l.id)}
                      className="min-w-0 flex-1 text-left"
                      title="Select layer"
                    >
                      <span className={`block truncate text-[11px] font-semibold ${l.id === activeId ? 'text-fuchsia-200' : 'text-slate-200'}`}>{l.name}</span>
                      <span className="text-[9px] text-slate-500">{Math.round(l.opacity * 100)}% · {l.blend === 'source-over' ? 'normal' : l.blend}</span>
                    </button>
                    <div className="flex flex-none flex-col">
                      <button type="button" onClick={() => moveLayer(1)} className="text-slate-500 hover:text-white" title="Move up" aria-label="Move layer up"><ChevronUp className="h-3 w-3" /></button>
                      <button type="button" onClick={() => moveLayer(-1)} className="text-slate-500 hover:text-white" title="Move down" aria-label="Move layer down"><ChevronDown className="h-3 w-3" /></button>
                    </div>
                  </div>
                  {l.id === activeId && (
                    <div className="mt-1.5 grid gap-1">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(l.opacity * 100)}
                        onChange={(e) => patchLayer(l.id, { opacity: Number(e.target.value) / 100 })}
                        className="w-full accent-fuchsia-400"
                        aria-label="Layer opacity"
                      />
                      <select
                        value={l.blend}
                        onChange={(e) => patchLayer(l.id, { blend: e.target.value as BlendMode })}
                        className="h-6 w-full rounded border border-white/10 bg-black/40 px-1 text-[9.5px] text-slate-300 outline-none"
                        aria-label="Layer blend mode"
                      >
                        {(['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'] as BlendMode[]).map((b) => (
                          <option key={b} value={b}>{b === 'source-over' ? 'normal' : b}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="pt-2 text-[9px] leading-relaxed text-slate-600">
              Krita-class engines · stabilizer · symmetry · pop-up palette · layers · filters · Photo Lab (tune, curves, HDR, heal, selective, vintage) · Concept Lab (datamosh, blob tracking, flash light, receipt ticket, CRT, 1-bit dither, pink phosphor) — saves straight into the OS File Manager.
            </div>
          </div>
        </div>
      </div>

      {/* open-from-files dialog */}
      {openDialog && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-6" role="dialog" aria-label="Open image from File Manager" onClick={() => setOpenDialog(false)}>
          <div className="flex max-h-full w-full max-w-lg flex-col rounded-xl border border-white/10 bg-[#181820] p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <div className="text-sm font-semibold text-slate-100">Open from File Manager</div>
              <button type="button" onClick={() => setOpenDialog(false)} className="text-slate-400 hover:text-white" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            {osImages.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No images in the OS vault yet — take a photo with Camera or upload files in File Manager.
              </div>
            ) : (
              <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto os-scroll pr-1">
                {osImages.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => void openOsImage(n)}
                    className="group flex flex-col items-center gap-1 rounded-lg border border-white/10 bg-black/30 p-2 hover:border-fuchsia-400/50"
                  >
                    <OsThumb nodeId={n.id} name={n.name} />
                    <span className="w-full truncate text-[9.5px] text-slate-400">{n.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="mt-3 flex items-center justify-between text-[10px] text-slate-500">
              <span>Every image in the OS vault can open here — edits save back to Photos.</span>
              <TBtn onClick={() => newDoc(1600, 1000, '#ffffff')} title="Start a fresh canvas">
                <Plus className="h-3.5 w-3.5" /> New canvas
              </TBtn>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}

/* small helpers */
function PlusSquareIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  )
}

function OsThumb({ nodeId, name }: { nodeId: string; name: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let dead = false
    fs.blobUrl(nodeId).then((u) => {
      if (!dead && u) setUrl(u)
    })
    return () => {
      dead = true
    }
  }, [nodeId])
  return url ? (
    <img src={url} alt={name} className="h-16 w-full rounded-md object-cover" loading="lazy" />
  ) : (
    <div className="h-16 w-full rounded-md bg-white/5" />
  )
}
