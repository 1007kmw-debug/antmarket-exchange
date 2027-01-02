import { useEffect, useRef, useState } from 'react'
import type { CoinDef } from './coins'
import { CURRENCY_UNIT, formatBean, formatPriceBean, formatPriceValue, formatSignedPercent } from './currency'
import { AlertTriangleIcon, WaveBoltIcon } from './Icons'
import { TIMEFRAMES, aggregateCandles, type TimeframeSec } from './chartTimeframe'
import {
  DEFAULT_VISIBLE_CANDLES,
  MAX_VISIBLE_CANDLES,
  MIN_VISIBLE_CANDLES,
  computeCandleViewport,
  computeVisualVolumeBars,
  formatKstClock,
  resolveCandleWallTimeMs,
  getRoomLivePrice
} from './chartUtils'
import { COUNTDOWN_SEC, type Candle, type Position, type RoomState } from './engine'

import type { LivePlayback } from './livePlayback'

export type ChartTheme = 'dark' | 'light'

type Props = {
  room: RoomState
  coin: CoinDef
  position?: Position
  nowSec: number
  timeframeSec: TimeframeSec
  onTimeframeChange: (tf: TimeframeSec) => void
  theme: ChartTheme
  showTopTimeframeBar?: boolean
  playback?: LivePlayback
  serverOffsetMs?: number
}

const UP_COLOR = '#f04452'
const DOWN_COLOR = '#3182f6'

const DARK_PALETTE = {
  bg: '#0f1218',
  bgDelisted: '#0c0f15',
  vGrid: 'rgba(140, 152, 173, 0.06)',
  hGrid: 'rgba(140, 152, 173, 0.13)',
  axisLine: '#293242',
  axisLabel: '#8c98ad',

  ohlcLabel: '#8c98ad',
  ohlcUp: '#ff6b77',
  ohlcDown: '#60a5fa',
  volUp: 'rgba(240, 68, 82, 0.20)',
  volDown: 'rgba(49, 130, 246, 0.20)',
  volUpSpike: 'rgba(240, 68, 82, 0.36)',
  volDownSpike: 'rgba(49, 130, 246, 0.36)',
  pnlUpFill: 'rgba(240, 68, 82, 0.09)',
  pnlDownFill: 'rgba(49, 130, 246, 0.09)',
  avgLine: '#f5b83d',
  avgTagFg: '#11161f',
  avgPillBg: 'rgba(34, 25, 8, 0.92)',
  avgPillFg: '#f5b83d',
  tpLine: '#12b886',
  tpTagFg: '#062119',
  tpPillBg: 'rgba(6, 30, 22, 0.92)',
  tpPillFg: '#63e6be',
  slLine: '#f97316',
  slTagFg: '#1f0d02',
  slPillBg: 'rgba(34, 15, 6, 0.92)',
  slPillFg: '#fdba74',
  liqLine: '#f59e0b',
  liqDangerLine: '#f04452',
  liqZoneFill: 'rgba(245, 158, 11, 0.08)',
  liqZoneDangerFill: 'rgba(240, 68, 82, 0.14)',
  waveUpWash: 'rgba(240, 68, 82, 0.07)',
  waveDownWash: 'rgba(49, 130, 246, 0.07)',
  liqTagFg: '#11161f',
  liqPillBg: 'rgba(30, 20, 6, 0.92)',
  liqPillFg: '#fcd34d',
  liveOutUpBg: 'rgba(60, 14, 20, 0.92)',
  liveOutUpFg: '#fecdd3',
  liveOutDownBg: 'rgba(12, 28, 56, 0.92)',
  liveOutDownFg: '#bfdbfe',
  timeLabel: '#8c98ad',
  markerHalo: '#0f1218',
  markerProfit: '#12b886',
  markerLoss: '#3182f6'
}

const LIGHT_PALETTE = {
  bg: '#ffffff',
  bgDelisted: '#f8fafc',
  vGrid: 'rgba(24, 32, 44, 0.04)',
  hGrid: '#e2e7ee',
  axisLine: '#e2e7ee',
  axisLabel: '#667285',

  ohlcLabel: '#667285',
  ohlcUp: '#e11d48',
  ohlcDown: '#2563eb',
  volUp: 'rgba(240, 68, 82, 0.18)',
  volDown: 'rgba(49, 130, 246, 0.18)',
  volUpSpike: 'rgba(240, 68, 82, 0.34)',
  volDownSpike: 'rgba(49, 130, 246, 0.34)',
  pnlUpFill: 'rgba(240, 68, 82, 0.08)',
  pnlDownFill: 'rgba(49, 130, 246, 0.08)',
  avgLine: '#c78200',
  avgTagFg: '#ffffff',
  avgPillBg: 'rgba(255, 250, 235, 0.96)',
  avgPillFg: '#9a6300',
  tpLine: '#0ca678',
  tpTagFg: '#ffffff',
  tpPillBg: 'rgba(235, 251, 245, 0.96)',
  tpPillFg: '#087f5b',
  slLine: '#ea580c',
  slTagFg: '#ffffff',
  slPillBg: 'rgba(255, 247, 237, 0.96)',
  slPillFg: '#c2410c',
  liqLine: '#c78200',
  liqDangerLine: '#e0313f',
  liqZoneFill: 'rgba(199, 130, 0, 0.07)',
  liqZoneDangerFill: 'rgba(240, 68, 82, 0.11)',
  waveUpWash: 'rgba(240, 68, 82, 0.06)',
  waveDownWash: 'rgba(49, 130, 246, 0.06)',
  liqTagFg: '#ffffff',
  liqPillBg: 'rgba(254, 243, 199, 0.96)',
  liqPillFg: '#92400e',
  liveOutUpBg: 'rgba(255, 241, 242, 0.96)',
  liveOutUpFg: '#be123c',
  liveOutDownBg: 'rgba(239, 246, 255, 0.96)',
  liveOutDownFg: '#1d4ed8',
  timeLabel: '#667285',
  markerHalo: '#ffffff',
  markerProfit: '#0ca678',
  markerLoss: '#1f6feb'
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  fill: string,
  stroke: string,
  color: string,
  alignRight = false
) {
  ctx.font = '700 9.5px -apple-system, BlinkMacSystemFont, sans-serif'
  const tw = ctx.measureText(text).width + 10
  const px = alignRight ? x - tw : x
  drawRoundedRect(ctx, px, y, tw, 15, 4)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = stroke
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, px + 5, y + 7.5)
}

type AxisTag = {
  id: string
  idealY: number
  y: number
  label: string
  bg: string
  fg: string
}

function resolveTagPositions(tags: AxisTag[], minY: number, maxY: number, tagH: number) {
  if (tags.length === 0) return
  const gap = tagH + 2
  tags.sort((a, b) => a.idealY - b.idealY)
  for (const t of tags) {
    t.y = Math.max(minY, Math.min(maxY - tagH, t.idealY))
  }
  // Forward push-down pass
  for (let i = 1; i < tags.length; i++) {
    if (tags[i].y < tags[i - 1].y + gap) {
      tags[i].y = tags[i - 1].y + gap
    }
  }
  // Clamp bottom and backward pull-up pass
  const last = tags[tags.length - 1]
  if (last.y > maxY - tagH) {
    last.y = maxY - tagH
    for (let i = tags.length - 2; i >= 0; i--) {
      if (tags[i].y > tags[i + 1].y - gap) {
        tags[i].y = Math.max(minY, tags[i + 1].y - gap)
      }
    }
  }
}

export function ChartCanvas({
  room,
  coin,
  position,
  nowSec,
  timeframeSec,
  onTimeframeChange,
  theme,
  playback,
  serverOffsetMs = 0,
  showTopTimeframeBar = false
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef({ room, coin, position, nowSec, timeframeSec, theme, serverOffsetMs })
  propsRef.current = { room, coin, position, nowSec, timeframeSec, theme, serverOffsetMs }
  const epochRef = useRef<{ key: string; epochMs: number } | null>(null)

  const viewRef = useRef({
    visibleCount: DEFAULT_VISIBLE_CANDLES,
    offsetFromEnd: 0,
    lastBucketTime: -1,
    total: 0,
    slotW: 10
  })

  const uiCacheRef = useRef({ isHistorical: false, canZoomIn: true, canZoomOut: true })
  const [viewUi, setViewUi] = useState({ isHistorical: false, canZoomIn: true, canZoomOut: true })

  const gestureRef = useRef<{
    pointers: Map<number, { x: number; y: number }>
    mode: 'none' | 'pan' | 'pinch'
    panStartX: number
    panStartOffset: number
    pinchStartDist: number
    pinchStartCount: number
  }>({
    pointers: new Map(),
    mode: 'none',
    panStartX: 0,
    panStartOffset: 0,
    pinchStartDist: 1,
    pinchStartCount: DEFAULT_VISIBLE_CANDLES
  })

  const syncUi = (offsetFromEnd: number, visibleCount: number) => {
    const isHistorical = offsetFromEnd > 0
    const canZoomIn = visibleCount > MIN_VISIBLE_CANDLES
    const canZoomOut = visibleCount < MAX_VISIBLE_CANDLES
    const c = uiCacheRef.current
    if (c.isHistorical !== isHistorical || c.canZoomIn !== canZoomIn || c.canZoomOut !== canZoomOut) {
      uiCacheRef.current = { isHistorical, canZoomIn, canZoomOut }
      setViewUi({ isHistorical, canZoomIn, canZoomOut })
    }
  }

  // Reset pan & zoom on room change or new season
  useEffect(() => {
    viewRef.current.visibleCount = DEFAULT_VISIBLE_CANDLES
    viewRef.current.offsetFromEnd = 0
    viewRef.current.lastBucketTime = -1
    syncUi(0, DEFAULT_VISIBLE_CANDLES)
  }, [coin.id, room.roundNum])

  // Reset offset (preserve zoom level) on timeframe change
  useEffect(() => {
    viewRef.current.offsetFromEnd = 0
    viewRef.current.lastBucketTime = -1
    syncUi(0, viewRef.current.visibleCount)
  }, [timeframeSec])

  const applyZoom = (nextCount: number) => {
    const clamped = Math.max(MIN_VISIBLE_CANDLES, Math.min(MAX_VISIBLE_CANDLES, Math.round(nextCount)))
    const maxOffset = Math.max(0, viewRef.current.total - clamped)
    viewRef.current.visibleCount = clamped
    viewRef.current.offsetFromEnd = Math.max(0, Math.min(maxOffset, viewRef.current.offsetFromEnd))
    syncUi(viewRef.current.offsetFromEnd, clamped)
  }

  const jumpToLatest = () => {
    viewRef.current.offsetFromEnd = 0
    syncUi(0, viewRef.current.visibleCount)
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {}
    const g = gestureRef.current
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (g.pointers.size === 1) {
      g.mode = 'pan'
      g.panStartX = e.clientX
      g.panStartOffset = viewRef.current.offsetFromEnd
    } else if (g.pointers.size >= 2) {
      const pts = Array.from(g.pointers.values())
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
      g.mode = 'pinch'
      g.pinchStartDist = Math.max(10, dist)
      g.pinchStartCount = viewRef.current.visibleCount
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gestureRef.current
    if (!g.pointers.has(e.pointerId)) return
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (g.mode === 'pan' && g.pointers.size === 1) {
      const dx = e.clientX - g.panStartX
      const deltaCandles = Math.round(dx / Math.max(4, viewRef.current.slotW))
      const maxOffset = Math.max(0, viewRef.current.total - viewRef.current.visibleCount)
      const nextOffset = Math.max(0, Math.min(maxOffset, g.panStartOffset + deltaCandles))
      if (nextOffset !== viewRef.current.offsetFromEnd) {
        viewRef.current.offsetFromEnd = nextOffset
        syncUi(nextOffset, viewRef.current.visibleCount)
      }
    } else if (g.mode === 'pinch' && g.pointers.size >= 2) {
      const pts = Array.from(g.pointers.values())
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
      const ratio = g.pinchStartDist / Math.max(10, dist)
      applyZoom(g.pinchStartCount * ratio)
    }
  }

  const handlePointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gestureRef.current
    g.pointers.delete(e.pointerId)
    if (g.pointers.size === 1) {
      const remaining = Array.from(g.pointers.values())[0]
      g.mode = 'pan'
      g.panStartX = remaining.x
      g.panStartOffset = viewRef.current.offsetFromEnd
    } else {
      g.mode = 'none'
    }
  }

  const animate = room.status === 'active' && room.phase === 'flying'
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 360
    let height = 216
    let frame = 0
    let padR = 0
    // Fixed-width digits keep the right-aligned quotes stable during playback.
    const axisFont = '600 10px ui-monospace, Consolas, monospace'
    const tagFont = '800 10px ui-monospace, Consolas, monospace'

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = rect.width
      height = rect.height
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const step = e.deltaY < 0 ? -4 : 4
      applyZoom(viewRef.current.visibleCount + step)
    }

    const ro = new ResizeObserver(() => {
      resize()
      if (!animate && document.visibilityState === 'visible') render()
    })
    ro.observe(canvas)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    resize()

    const render = () => {
      const { room: r, coin: c, position: pos, nowSec: curNowSec, timeframeSec: tf, theme: curTheme, serverOffsetMs: curServerOffsetMs } = propsRef.current
      const pal = curTheme === 'light' ? LIGHT_PALETTE : DARK_PALETTE
      const isDelisted = r.status === 'delisted' || r.phase === 'rugged'

      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = isDelisted ? pal.bgDelisted : pal.bg
      ctx.fillRect(0, 0, width, height)

      const padL = 10
      const padT = 24
      const padB = 22
      const plotH = Math.max(40, height - padT - padB)
      const volH = Math.max(24, Math.min(56, Math.round(plotH * 0.165)))

      const display = playback?.sample(r, performance.now())
      const currentPrice = display?.price ?? getRoomLivePrice(r, c.basePrice)
      const bars = display?.candles ?? r.candles
      let aggregated: Candle[] = tf === 2 ? bars : aggregateCandles(bars, tf)
      if (aggregated.length === 0 && r.phase !== 'countdown') {
        aggregated = [
          {
            time: 0,
            open: c.basePrice,
            high: Math.max(c.basePrice, currentPrice),
            low: Math.min(c.basePrice, currentPrice),
            close: currentPrice,
            volume: 0
          }
        ]
      }

      // Preserve historical anchor when new aggregated buckets arrive
      const latestBucket = aggregated.length > 0 ? aggregated[aggregated.length - 1].time : -1
      const vState = viewRef.current
      if (latestBucket < vState.lastBucketTime) {
        vState.offsetFromEnd = 0
      } else if (latestBucket > vState.lastBucketTime && vState.lastBucketTime >= 0 && vState.offsetFromEnd > 0) {
        const added = Math.max(1, Math.round((latestBucket - vState.lastBucketTime) / tf))
        vState.offsetFromEnd += added
      }
      vState.lastBucketTime = latestBucket

      const vp = computeCandleViewport(aggregated.length, vState.visibleCount, vState.offsetFromEnd)
      vState.total = aggregated.length
      vState.visibleCount = vp.visibleCount
      vState.offsetFromEnd = vp.offsetFromEnd
      syncUi(vp.offsetFromEnd, vp.visibleCount)

      const visible = aggregated.slice(vp.startIdx, vp.endIdx)

      // Compute Y-axis price bounds strictly from visible window (+ live/pos when tracking latest)
      let baseMin = visible.length > 0 ? visible[0].low : currentPrice
      let baseMax = visible.length > 0 ? visible[0].high : currentPrice
      for (const cd of visible) {
        if (cd.low < baseMin) baseMin = cd.low
        if (cd.high > baseMax) baseMax = cd.high
      }

      const liqPrice = pos?.liquidationPrice ?? null
      const tpPrice = pos?.takeProfitPrice ?? null
      const slPrice = pos?.stopLossPrice ?? null

      if (vp.offsetFromEnd === 0) {
        if (currentPrice < baseMin) baseMin = currentPrice
        if (currentPrice > baseMax) baseMax = currentPrice
        if (pos) {
          if (pos.avgEntryPrice < baseMin) baseMin = pos.avgEntryPrice
          if (pos.avgEntryPrice > baseMax) baseMax = pos.avgEntryPrice
        }
        const fitLo = baseMin * 0.65
        const fitHi = baseMax * 1.35
        for (const p of [tpPrice, slPrice, liqPrice]) {
          if (p !== null && Number.isFinite(p) && p >= fitLo && p <= fitHi) {
            if (p < baseMin) baseMin = p
            if (p > baseMax) baseMax = p
          }
        }
      }

      const rawSpan = Math.max(0, baseMax - baseMin)
      const padPrice = Math.max(c.basePrice * 0.012, rawSpan * 0.18)
      const minPrice = Math.max(0, baseMin - padPrice)
      const maxPrice = baseMax + padPrice
      const priceSpan = Math.max(0.01, maxPrice - minPrice)

      const yOf = (price: number) => {
        const clamped = Math.max(minPrice, Math.min(maxPrice, price))
        return padT + plotH * (1 - (clamped - minPrice) / priceSpan)
      }
      const inRange = (price: number) => price >= minPrice && price <= maxPrice

      const liveInRange = r.phase !== 'countdown' && inRange(currentPrice)
      const avgInRange = !!pos && inRange(pos.avgEntryPrice)
      const tpInRange = tpPrice !== null && Number.isFinite(tpPrice) && inRange(tpPrice)
      const slInRange = slPrice !== null && Number.isFinite(slPrice) && inRange(slPrice)
      const liqInRange = liqPrice !== null && Number.isFinite(liqPrice) && inRange(liqPrice)

      // Determine latest candle direction for live price highlight
      const lastVisible = visible[visible.length - 1]
      const latestOverall = aggregated[aggregated.length - 1]
      const liveBull = latestOverall ? latestOverall.close >= latestOverall.open : r.mult >= 1
      const liveColor = isDelisted ? DOWN_COLOR : liveBull ? UP_COLOR : DOWN_COLOR

      // Collect & resolve right-axis tag vertical spacing
      const tagH = 15
      const axisTags: AxisTag[] = []
      if (liveInRange || r.phase === 'countdown') {
        axisTags.push({
          id: 'live',
          idealY: yOf(currentPrice) - tagH / 2,
          y: 0,
          label: formatPriceValue(currentPrice),
          bg: liveColor,
          fg: '#ffffff'
        })
      }
      if (avgInRange && pos) {
        axisTags.push({
          id: 'avg',
          idealY: yOf(pos.avgEntryPrice) - tagH / 2,
          y: 0,
          label: formatPriceValue(pos.avgEntryPrice),
          bg: pal.avgLine,
          fg: pal.avgTagFg
        })
      }
      if (tpInRange && tpPrice !== null) {
        axisTags.push({
          id: 'tp',
          idealY: yOf(tpPrice) - tagH / 2,
          y: 0,
          label: formatPriceValue(tpPrice),
          bg: pal.tpLine,
          fg: pal.tpTagFg
        })
      }
      if (slInRange && slPrice !== null) {
        axisTags.push({
          id: 'sl',
          idealY: yOf(slPrice) - tagH / 2,
          y: 0,
          label: formatPriceValue(slPrice),
          bg: pal.slLine,
          fg: pal.slTagFg
        })
      }
      if (liqInRange && liqPrice !== null && pos) {
        axisTags.push({
          id: 'liq',
          idealY: yOf(liqPrice) - tagH / 2,
          y: 0,
          label: formatPriceValue(liqPrice),
          bg: pos.inDanger ? pal.liqDangerLine : pal.liqLine,
          fg: pos.inDanger ? '#ffffff' : pal.liqTagFg
        })
      }
      resolveTagPositions(axisTags, padT, padT + plotH, tagH)

      const ticks = Array.from({ length: 5 }, (_, i) => {
        const price = minPrice + (priceSpan * i) / 4
        const yy = Math.round(yOf(price)) + 0.5
        const hidden = axisTags.some(t => Math.abs(yy - (t.y + tagH / 2)) < 14)
        return { yy, label: hidden ? '' : formatPriceValue(price) }
      })
      ctx.font = axisFont
      let widest = 0
      for (const tick of ticks) {
        if (tick.label) widest = Math.max(widest, ctx.measureText(tick.label).width)
      }
      ctx.font = tagFont
      for (const tag of axisTags) widest = Math.max(widest, ctx.measureText(tag.label).width)
      const needed = Math.max(44, Math.min(62, Math.ceil(widest) + 12))
      // Avoid shifting the plot as a tick briefly disappears behind a badge.
      if (needed > padR || needed < padR - 6) {
        padR = needed
        canvas.parentElement?.style.setProperty('--axis-width', padR + 'px')
      }
      const plotW = Math.max(40, width - padL - padR)
      const axisX = padL + plotW
      const labelX = axisX + padR - 6
      const labelWidth = padR - 12
      const slotW = plotW / (vp.visibleCount + 2)
      vState.slotW = slotW
      const bodyW = Math.max(2, Math.min(14, Math.floor(slotW * 0.68)))

      // Subtle vertical grid dividers
      ctx.strokeStyle = pal.vGrid
      ctx.lineWidth = 1
      const vStep = Math.max(4, Math.round(vp.visibleCount / 5))
      for (let slot = vStep; slot < vp.visibleCount + 2; slot += vStep) {
        const vx = Math.round(padL + slot * slotW) + 0.5
        ctx.beginPath()
        ctx.moveTo(vx, padT)
        ctx.lineTo(vx, padT + plotH)
        ctx.stroke()
      }

      // Horizontal grid lines + non-overlapping right-axis tick labels
      ctx.font = axisFont
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      for (const { yy, label } of ticks) {
        ctx.strokeStyle = pal.hGrid
        ctx.beginPath()
        ctx.moveTo(padL, yy)
        ctx.lineTo(axisX, yy)
        ctx.stroke()

        if (label) {
          ctx.fillStyle = pal.axisLabel
          ctx.fillText(label, labelX, yy, labelWidth)
        }
      }

      // Axis separator line
      ctx.strokeStyle = pal.axisLine
      ctx.beginPath()
      ctx.moveTo(Math.round(axisX) + 0.5, padT - 4)
      ctx.lineTo(Math.round(axisX) + 0.5, padT + plotH + 4)
      ctx.stroke()

      // Active market wave subtle wash (behind candles, describes printed impulse only)
      if (r.activeWave && !isDelisted && curNowSec - r.activeWave.startedAt <= r.activeWave.durationSec) {
        ctx.fillStyle = r.activeWave.kind === 'shortSqueeze' ? pal.waveUpWash : pal.waveDownWash
        ctx.fillRect(padL, padT, plotW, plotH)
      }

      // Position liquidation danger zone shading (behind candles, never draws fake 0 line)
      if (pos && liqPrice !== null && !isDelisted && r.phase !== 'countdown' && vp.offsetFromEnd === 0 && liqInRange) {
        const yLiq = yOf(liqPrice)
        ctx.fillStyle = pos.inDanger ? pal.liqZoneDangerFill : pal.liqZoneFill
        if (pos.side === 'long') {
          ctx.fillRect(padL, yLiq, plotW, Math.max(0, padT + plotH - yLiq))
        } else {
          ctx.fillRect(padL, padT, plotW, Math.max(0, yLiq - padT))
        }
      }

      // Position P/L shading behind candles
      const yCur = yOf(currentPrice)
      if (pos && r.phase !== 'countdown' && (vp.offsetFromEnd === 0 || avgInRange || liveInRange)) {
        const yAvg = yOf(pos.avgEntryPrice)
        const isProfit =
          pos.side === 'long' ? currentPrice >= pos.avgEntryPrice : currentPrice <= pos.avgEntryPrice
        const topY = Math.min(yAvg, yCur)
        const h = Math.max(1, Math.abs(yCur - yAvg))
        ctx.fillStyle = isProfit ? pal.pnlUpFill : pal.pnlDownFill
        ctx.fillRect(padL, topY, plotW, h)
      }

      // Bottom translucent volume bars (deterministic OHLC baseline + real user turnover emphasis)
      const volBars = computeVisualVolumeBars(visible)
      volBars.forEach((bar, idx) => {
        const cx = padL + (idx + 0.5) * slotW
        const barH = Math.max(2, Math.round(bar.ratio * volH))
        ctx.fillStyle = bar.bull
          ? (bar.hasUserVolume ? pal.volUpSpike : pal.volUp)
          : (bar.hasUserVolume ? pal.volDownSpike : pal.volDown)
        ctx.fillRect(Math.round(cx - bodyW / 2), padT + plotH - barH, bodyW, barH)
      })

      // OHLC Candlesticks (capped bodyW prevents oversized bars early in 1m/5m)
      visible.forEach((cd, idx) => {
        const bull = cd.close >= cd.open
        const color = bull ? UP_COLOR : DOWN_COLOR
        const cx = padL + (idx + 0.5) * slotW
        const wickX = Math.round(cx) + 0.5
        const yHigh = yOf(cd.high)
        const yLow = yOf(cd.low)
        const yOpen = yOf(cd.open)
        const yClose = yOf(cd.close)

        ctx.strokeStyle = color
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(wickX, yHigh)
        ctx.lineTo(wickX, yLow)
        ctx.stroke()

        const bodyTop = Math.min(yOpen, yClose)
        const bodyH = Math.max(2, Math.abs(yClose - yOpen))
        ctx.fillStyle = color
        ctx.fillRect(Math.round(cx - bodyW / 2), bodyTop, bodyW, bodyH)
      })

      // Trade fill markers (projected onto visible aggregated candles)
      if (r.markers.length > 0 && visible.length > 0) {
        const visibleByTime = new Map<number, { idx: number; cd: Candle }>()
        visible.forEach((cd, idx) => visibleByTime.set(cd.time, { idx, cd }))

        const belowMap = new Map<number, { idx: number; cd: Candle; kind: 'entry' | 'scale'; side: 'long' | 'short' }>()
        const aboveMap = new Map<number, { idx: number; cd: Candle; kind: 'profit' | 'loss'; side: 'long' | 'short' }>()

        for (const mk of r.markers) {
          const bucketTime = Math.floor((mk.time + 1e-9) / tf) * tf
          const hit = visibleByTime.get(bucketTime)
          if (!hit) continue
          if (mk.kind === 'entry' || mk.kind === 'scale') {
            belowMap.set(hit.idx, { idx: hit.idx, cd: hit.cd, kind: mk.kind, side: mk.side })
          } else {
            aboveMap.set(hit.idx, { idx: hit.idx, cd: hit.cd, kind: mk.kind, side: mk.side })
          }
        }

        const drawMarkerLabel = (text: string, x: number, y: number, fill: string) => {
          ctx.font = '800 8.5px -apple-system, BlinkMacSystemFont, "Malgun Gothic", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.strokeStyle = pal.markerHalo
          ctx.lineWidth = 2.5
          ctx.lineJoin = 'round'
          ctx.strokeText(text, x, y)
          ctx.fillStyle = fill
          ctx.fillText(text, x, y)
        }

        belowMap.forEach(entry => {
          const cx = padL + (entry.idx + 0.5) * slotW
          const tipY = Math.min(padT + plotH - 16, yOf(entry.cd.low) + 3)
          const color = entry.side === 'long' ? UP_COLOR : DOWN_COLOR
          ctx.fillStyle = color
          ctx.beginPath()
          ctx.moveTo(cx, tipY)
          ctx.lineTo(cx - 3.8, tipY + 5.5)
          ctx.lineTo(cx + 3.8, tipY + 5.5)
          ctx.closePath()
          ctx.fill()
          if (slotW >= 8.5) {
            const label = entry.kind === 'scale' ? '추가' : entry.side === 'short' ? '숏' : '진입'
            drawMarkerLabel(label, cx, tipY + 12, color)
          }
        })

        aboveMap.forEach(exit => {
          const cx = padL + (exit.idx + 0.5) * slotW
          const tipY = Math.max(padT + 14, yOf(exit.cd.high) - 3)
          const color = exit.kind === 'profit' ? pal.markerProfit : pal.markerLoss
          ctx.fillStyle = color
          ctx.beginPath()
          ctx.moveTo(cx, tipY)
          ctx.lineTo(cx - 3.8, tipY - 5.5)
          ctx.lineTo(cx + 3.8, tipY - 5.5)
          ctx.closePath()
          ctx.fill()
          if (slotW >= 8.5) {
            drawMarkerLabel(exit.kind === 'profit' ? '익절' : '손절', cx, tipY - 10.5, color)
          }
        })
      }

      // Dotted live price line (when in range)
      if (liveInRange) {
        ctx.save()
        ctx.setLineDash([2, 3])
        ctx.strokeStyle = liveBull ? 'rgba(240, 68, 82, 0.72)' : 'rgba(49, 130, 246, 0.72)'
        ctx.lineWidth = 1.1
        const yy = Math.round(yCur) + 0.5
        ctx.beginPath()
        ctx.moveTo(padL, yy)
        ctx.lineTo(axisX, yy)
        ctx.stroke()
        ctx.restore()
      }

      // Helper for horizontal order / reference lines
      const drawRefLine = (
        price: number,
        stroke: string,
        dash: number[],
        lineWidth: number,
        label: string,
        pillBg: string,
        pillFg: string,
        pillOffset = 0
      ) => {
        const yy = yOf(price)
        ctx.save()
        ctx.setLineDash(dash)
        ctx.strokeStyle = stroke
        ctx.lineWidth = lineWidth
        ctx.beginPath()
        ctx.moveTo(padL, Math.round(yy) + 0.5)
        ctx.lineTo(axisX, Math.round(yy) + 0.5)
        ctx.stroke()
        ctx.restore()

        const placeAbove = yy - 18 >= padT
        const py = Math.max(padT + 2, Math.min(padT + plotH - 17, placeAbove ? yy - 17 : yy + 3))
        drawBadgePill(ctx, padL + 2 + pillOffset, py, label, pillBg, stroke, pillFg)
      }

      if (liqInRange && liqPrice !== null && pos) {
        const liqDistPct = currentPrice > 0 ? ((liqPrice - currentPrice) / currentPrice) * 100 : 0
        const liqStroke = pos.inDanger ? pal.liqDangerLine : pal.liqLine
        const liqFg = pos.inDanger ? '#ff6b77' : pal.liqPillFg
        const liqBg = pos.inDanger ? pal.liveOutUpBg : pal.liqPillBg
        const liqLabel = `청산 ${pos.leverage}배 ${formatPriceBean(liqPrice)} (${formatSignedPercent(liqDistPct, 1)})`
        drawRefLine(liqPrice, liqStroke, [4, 3], pos.inDanger ? 1.65 : 1.35, liqLabel, liqBg, curTheme === 'light' && pos.inDanger ? '#be123c' : liqFg)
      }
      if (tpInRange && tpPrice !== null) {
        drawRefLine(tpPrice, pal.tpLine, [5, 3], 1.35, `익절 ${formatPriceBean(tpPrice)}`, pal.tpPillBg, pal.tpPillFg)
      }
      if (slInRange && slPrice !== null) {
        drawRefLine(slPrice, pal.slLine, [5, 3], 1.35, `손절 ${formatPriceBean(slPrice)}`, pal.slPillBg, pal.slPillFg)
      }
      if (avgInRange && pos) {
        drawRefLine(pos.avgEntryPrice, pal.avgLine, [5, 4], 1.5, `평단 ${formatPriceBean(pos.avgEntryPrice)}`, pal.avgPillBg, pal.avgPillFg)
      }

      // Right-axis resolved tags (non-overlapping)
      for (const tag of axisTags) {
        drawRoundedRect(ctx, axisX + 2, tag.y, padR - 5, tagH, 3)
        ctx.fillStyle = tag.bg
        ctx.fill()
        ctx.fillStyle = tag.fg
        ctx.font = tagFont
        ctx.textAlign = 'right'
        ctx.textBaseline = 'middle'
        ctx.fillText(tag.label, labelX, tag.y + tagH / 2 + 0.5, labelWidth)
      }

      // Out-of-range badges (top-right / bottom-left)
      const topBadges: Array<{ text: string; fill: string; stroke: string; color: string }> = []
      const bottomBadges: Array<{ text: string; fill: string; stroke: string; color: string }> = []
      const pushOut = (price: number, text: string, fill: string, stroke: string, color: string) => {
        const badge = { text: `${price > maxPrice ? '▲' : '▼'} ${text}`, fill, stroke, color }
        if (price > maxPrice) topBadges.push(badge)
        else bottomBadges.push(badge)
      }

      if (liqPrice !== null && Number.isFinite(liqPrice) && !liqInRange && pos) {
        const liqDistPct = currentPrice > 0 ? ((liqPrice - currentPrice) / currentPrice) * 100 : 0
        const liqStroke = pos.inDanger ? pal.liqDangerLine : pal.liqLine
        const liqLabel = `청산 ${pos.leverage}배 ${formatPriceValue(liqPrice)} (${formatSignedPercent(liqDistPct, 1)})`
        pushOut(liqPrice, liqLabel, pal.liqPillBg, liqStroke, pal.liqPillFg)
      }
      if (tpPrice !== null && Number.isFinite(tpPrice) && !tpInRange) {
        pushOut(tpPrice, `익절 ${formatPriceValue(tpPrice)}`, pal.tpPillBg, pal.tpLine, pal.tpPillFg)
      }
      if (slPrice !== null && Number.isFinite(slPrice) && !slInRange) {
        pushOut(slPrice, `손절 ${formatPriceValue(slPrice)}`, pal.slPillBg, pal.slLine, pal.slPillFg)
      }
      if (pos && !avgInRange) {
        pushOut(pos.avgEntryPrice, `평단 ${formatPriceValue(pos.avgEntryPrice)}`, pal.avgPillBg, pal.avgLine, pal.avgPillFg)
      }
      if (r.phase !== 'countdown' && !liveInRange) {
        pushOut(
          currentPrice,
          `현재 ${formatPriceValue(currentPrice)}`,
          liveBull ? pal.liveOutUpBg : pal.liveOutDownBg,
          liveColor,
          liveBull ? pal.liveOutUpFg : pal.liveOutDownFg
        )
      }

      topBadges.forEach((b, idx) => {
        drawBadgePill(ctx, axisX - 4, padT + 2 + idx * 17, b.text, b.fill, b.stroke, b.color, true)
      })
      bottomBadges.forEach((b, idx) => {
        drawBadgePill(ctx, padL + 2, padT + plotH - 17 - idx * 17, b.text, b.fill, b.stroke, b.color, false)
      })

      // Top-left single-line OHLC readout for the active visible bar
      if (lastVisible) {
        const dirColor = lastVisible.close >= lastVisible.open ? pal.ohlcUp : pal.ohlcDown
        ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Malgun Gothic", sans-serif'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        const items: [string, string][] = [
          ['시', formatPriceValue(lastVisible.open)],
          ['고', formatPriceValue(lastVisible.high)],
          ['저', formatPriceValue(lastVisible.low)],
          ['종', formatPriceValue(lastVisible.close)]
        ]
        let cursorX = padL
        for (const [label, val] of items) {
          ctx.fillStyle = pal.ohlcLabel
          ctx.fillText(label, cursorX, 12)
          cursorX += ctx.measureText(label).width + 2
          ctx.fillStyle = dirColor
          ctx.fillText(val, cursorX, 12)
          cursorX += ctx.measureText(val).width + 7
        }
      } else {
        ctx.font = '700 10.5px -apple-system, BlinkMacSystemFont, sans-serif'
        ctx.fillStyle = pal.ohlcLabel
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(`기준가 ${formatPriceBean(c.basePrice)}`, padL, 12)
      }

      // Bottom time axis along plot edge (KST wall clock)
      if (visible.length >= 2) {
        const nowWallMs = Date.now() + curServerOffsetMs
        const latestSec = latestOverall ? latestOverall.time : r.phaseElapsed
        const rawEpochMs =
          isDelisted && r.delistedAt != null
            ? nowWallMs + (r.delistedAt - curNowSec) * 1000 - latestSec * 1000
            : nowWallMs - Math.max(r.phaseElapsed, latestSec) * 1000
        const epochKey = `${c.id}:${r.roundNum}:${isDelisted ? 1 : 0}:${r.phase === 'countdown' ? 1 : 0}`
        if (
          !epochRef.current ||
          epochRef.current.key !== epochKey ||
          Math.abs(rawEpochMs - epochRef.current.epochMs) > 3500
        ) {
          epochRef.current = { key: epochKey, epochMs: Math.round(rawEpochMs / 1000) * 1000 }
        }
        const roomEpochMs = epochRef.current.epochMs

        ctx.font = '600 9.5px -apple-system, BlinkMacSystemFont, sans-serif'
        ctx.fillStyle = pal.timeLabel
        ctx.textBaseline = 'middle'
        const firstCd = visible[0]
        const midIdx = Math.floor((visible.length - 1) / 2)
        const midCd = visible[midIdx]
        const firstX = padL
        const midX = padL + (midIdx + 0.5) * slotW
        const lastX = padL + (visible.length - 0.5) * slotW
        const minGap = tf >= 60 ? 40 : 52
        const firstLabel = formatKstClock(resolveCandleWallTimeMs(firstCd.time, roomEpochMs), tf)
        const midLabel = formatKstClock(resolveCandleWallTimeMs(midCd.time, roomEpochMs), tf)
        const lastLabel = formatKstClock(resolveCandleWallTimeMs(lastVisible.time, roomEpochMs), tf)
        ctx.textAlign = 'left'
        ctx.fillText(firstLabel, firstX, padT + plotH + 11)
        if (visible.length >= 6 && midX - firstX >= minGap && lastX - midX >= minGap) {
          ctx.textAlign = 'center'
          ctx.fillText(midLabel, midX, padT + plotH + 11)
        }
        if (lastX - firstX >= minGap) {
          ctx.textAlign = 'right'
          ctx.fillText(lastLabel, lastX, padT + plotH + 11)
        }
      }

      if (animate && document.visibilityState === 'visible') frame = requestAnimationFrame(render)
    }

    const resume = () => {
      cancelAnimationFrame(frame)
      if (document.visibilityState === 'visible') render()
    }
    document.addEventListener('visibilitychange', resume)
    resume()
    return () => {
      document.removeEventListener('visibilitychange', resume)
      cancelAnimationFrame(frame)
      ro.disconnect()
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [animate, playback, coin.id, room.roundNum, theme, timeframeSec])

  // Non-obstructive top-right Liquid Glass pills (max 3, deduplicated liquidation relay + secondary alerts)
  type ChartToastTone = 'liq' | 'whale' | 'gold' | 'profit' | 'loss' | 'neutral'
  type ChartToastItem = {
    id: string
    tone: ChartToastTone
    lead: string
    tag?: string
    accent: string
    meta?: string
  }
  const stripLeadEmoji = (text: string) => text.replace(/^[💥🐋🐍⚡⚠🔥🪂]+\s*/u, '').trim()

  const toastItems: ChartToastItem[] = []
  const seenLiqIds = new Set<string>()
  const recentLiqs = room.liquidations.filter(l => {
    if (nowSec - l.at > 4.5 || seenLiqIds.has(l.id)) return false
    seenLiqIds.add(l.id)
    return true
  })
  recentLiqs.slice(0, 2).forEach(liq => {
    toastItems.push({
      id: liq.id,
      tone: 'liq',
      lead: liq.name,
      tag: `${liq.leverage}배 ${liq.side === 'long' ? '롱' : '공매도'}`,
      accent: '청산',
      meta: formatBean(liq.stake)
    })
  })
  if (recentLiqs.length > 2) {
    toastItems.push({
      id: `liq-more-${recentLiqs[2].id}`,
      tone: 'liq',
      lead: '연쇄 청산',
      accent: `+${recentLiqs.length - 2}건`
    })
  }
  for (const f of room.feed) {
    if (toastItems.length >= 3) break
    if ((f.kind === 'whale' || f.kind === 'betrayal') && nowSec - f.at <= 2.6) {
      const cleaned = stripLeadEmoji(f.text)
      if (f.kind === 'betrayal') {
        const m = cleaned.match(/^([^,]+),\s*(.+)$/)
        toastItems.push({
          id: f.id,
          tone: 'gold',
          lead: m ? m[1] : cleaned,
          tag: '이탈',
          accent: m ? m[2] : ''
        })
      } else {
        const m = cleaned.match(/^(.*?)\s*(익절 탈출|반익절|부분청산|전량 매도|롱 진입|숏 진입|롱\s+\S+|숏\s+\S+)!?$/)
        const action = m ? m[2] : ''
        const tone: ChartToastTone = /익절|롱/.test(action) ? 'profit' : /숏|손절/.test(action) ? 'loss' : 'whale'
        toastItems.push({
          id: f.id,
          tone,
          lead: m ? m[1] : cleaned,
          tag: '큰손',
          accent: action
        })
      }
    }
  }
  for (const p of room.parachutes) {
    if (toastItems.length >= 3) break
    if (nowSec - p.createdAt <= 2.4) {
      const actionLabel = p.pct > 0 ? '익절' : p.pct < 0 ? '손절' : '탈출'
      toastItems.push({
        id: p.id,
        tone: p.isBetrayer ? 'gold' : p.pct > 0 ? 'profit' : p.pct < 0 ? 'loss' : 'neutral',
        lead: p.name,
        tag: p.isBetrayer ? '이탈' : p.isWhale ? '큰손' : undefined,
        accent: `${formatSignedPercent(p.pct, 0)} ${actionLabel}`
      })
    }
  }

  const isDelisted = room.status === 'delisted' || room.phase === 'rugged'
  const activeWave =
    room.activeWave && !isDelisted && nowSec - room.activeWave.startedAt <= room.activeWave.durationSec
      ? room.activeWave
      : null
  const inDanger = !!position?.inDanger && !isDelisted && position.liquidationPrice != null
  const livePriceNow = getRoomLivePrice(room, coin.basePrice)
  const dangerDistPct =
    inDanger && position?.liquidationPrice != null && livePriceNow > 0
      ? Math.abs((livePriceNow - position.liquidationPrice) / livePriceNow) * 100
      : 0

  return (
    <>
      {showTopTimeframeBar && (
        <div className="chart-tf-bar" role="tablist" aria-label="차트 봉 주기">
          {TIMEFRAMES.map(tf => (
            <button
              key={tf.sec}
              type="button"
              role="tab"
              aria-selected={timeframeSec === tf.sec}
              className={`chart-tf-btn${timeframeSec === tf.sec ? ' active' : ''}`}
              onClick={() => onTimeframeChange(tf.sec)}
            >
              {tf.label}
            </button>
          ))}
        </div>
      )}

      <div className={`chart-canvas-wrap${inDanger ? ' in-danger' : ''}`}>
        <canvas
          ref={canvasRef}
          className="chart-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        />

        {activeWave && (
          <div className={`chart-wave-banner ${activeWave.kind === 'shortSqueeze' ? 'up' : 'down'}`} aria-live="polite">
            <WaveBoltIcon size={12} />
            <span>
              {activeWave.kind === 'shortSqueeze' ? '숏 스퀴즈' : '롱 투매'} · {formatSignedPercent(activeWave.movePct, 1)} 충격
            </span>
          </div>
        )}

        {inDanger && (
          <div className="chart-danger-chip tabular" aria-live="polite">
            <AlertTriangleIcon size={12} />
            <span>청산 임박 · 거리 {dangerDistPct.toFixed(1)}%</span>
          </div>
        )}

        {toastItems.length > 0 && !isDelisted && !viewUi.isHistorical && (
          <div className={`chart-toasts${activeWave ? ' below-wave' : ''}`} aria-hidden="true">
            {toastItems.map(item => (
              <div key={item.id} className={`chart-toast glass-pill tone-${item.tone}`}>
                <span className="glass-dot" aria-hidden="true" />
                {item.lead && <span className="glass-lead">{item.lead}</span>}
                {item.tag && <span className="glass-tag">{item.tag}</span>}
                {item.accent && <span className="glass-accent tabular">{item.accent}</span>}
                {item.meta && <span className="glass-meta tabular">{item.meta}</span>}
              </div>
            ))}
          </div>
        )}

        <div className="chart-controls" onPointerDown={e => e.stopPropagation()}>
          {viewUi.isHistorical && (
            <button type="button" className="chart-ctrl-btn latest" onClick={jumpToLatest}>
              최신 →
            </button>
          )}
          <button
            type="button"
            className="chart-ctrl-btn"
            aria-label="차트 축소"
            disabled={!viewUi.canZoomOut}
            onClick={() => applyZoom(viewRef.current.visibleCount + 6)}
          >
            −
          </button>
          <button
            type="button"
            className="chart-ctrl-btn"
            aria-label="차트 확대"
            disabled={!viewUi.canZoomIn}
            onClick={() => applyZoom(viewRef.current.visibleCount - 6)}
          >
            +
          </button>
        </div>

        {room.phase === 'countdown' && !isDelisted && (
          <div className="chart-overlay-center">
            <div className="chart-countdown-num tabular">
              상장 {Math.max(0, COUNTDOWN_SEC - room.phaseElapsed).toFixed(1)}s
            </div>
            <div className="chart-countdown-rumor">
              {coin.emoji} {room.rumor}
            </div>
          </div>
        )}

        {isDelisted && (
          <div className="chart-overlay-center">
            <div className="chart-delist-card">
              <div className="delist-eyebrow">
                <span className="delist-dot" aria-hidden="true" />
                <span>거래 종료 · 상장폐지</span>
              </div>
              <div className="chart-rug-reason">{room.rugReason}</div>
              <div className="chart-rug-meta tabular">
                <span>최고가 {formatPriceBean(coin.basePrice * room.peakMult)}</span>
                <span className="delist-arrow">→</span>
                <strong className="delist-zero">0{CURRENCY_UNIT}</strong>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
