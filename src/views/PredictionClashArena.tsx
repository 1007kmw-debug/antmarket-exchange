import { memo, useEffect, useRef } from 'react'
import bullUrl from '../assets/yasu-bull-clash.webp'
import bearUrl from '../assets/yasu-bear-clash.webp'

type Side = 'up' | 'down'
type Props = {
  longPct: number
  participants: number
  userVote?: Side | null
  impactNonce?: number
  impactSide?: Side | null
}

const height = 132
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const streaks = Array.from({ length: 30 }, (_, i) => ({
  y: (i * 47) % height, pace: 0.28 + (i % 7) * 0.11, length: 16 + i * 17 % 69
}))
const sparks = Array.from({ length: 54 }, (_, i) => {
  const angle = i * 2.4
  const speed = 55 + i * 37 % 128
  return { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed, phase: (i * 0.317) % 1 }
})

function renderArena(ctx: CanvasRenderingContext2D, width: number, seam: number, t: number,
  bull: HTMLImageElement, bear: HTMLImageElement, age: number, side: number) {
  const power = Math.max(0, 1 - age / 0.55)
  const push = side * power * Math.sin(Math.min(1, age / 0.38) * Math.PI)
  const shake = age < 0.25 ? (1 - age / 0.25) * Math.sin(age * 122) * 3 : 0
  const x = seam + Math.sin(t * 3) * 1.5 + Math.sin(t * 8) * 0.7 + shake + push * 17
  const skew = 14
  for (const dir of [1, -1]) {
    const left = dir === 1
    const edge = left ? 0 : width
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(edge, 0)
    ctx.lineTo(x + skew, 0)
    ctx.lineTo(x - skew, height)
    ctx.lineTo(edge, height)
    ctx.clip()
    const bg = ctx.createLinearGradient(edge, 0, x, 0)
    bg.addColorStop(0, left ? '#540a20' : '#09133e')
    bg.addColorStop(0.6, left ? '#c7410c' : '#144ec8')
    bg.addColorStop(1, left ? '#ffca48' : '#39edff')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, width, height)
    const span = Math.abs(edge - x) + 100
    for (const [i, line] of streaks.entries()) {
      const offset = (i * 73 + t * line.pace * 190) % span
      const start = edge + dir * (offset - 85)
      ctx.fillStyle = left ? '#ffe994' : '#acfeff'
      ctx.globalAlpha = 0.12 + (i % 5) * 0.07
      ctx.beginPath()
      ctx.moveTo(start, line.y)
      ctx.lineTo(start + dir * line.length, line.y + (60 - line.y) * 0.09)
      ctx.lineTo(start, line.y + 0.65 + i % 3)
      ctx.fill()
    }
    ctx.restore()
  }

  const shade = ctx.createLinearGradient(0, 0, 0, height)
  shade.addColorStop(0, '#10051666')
  shade.addColorStop(0.42, '#10051600')
  shade.addColorStop(1, '#07061dbb')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, width, height)
  ctx.save()
  ctx.translate(x, 0)
  for (const dir of [1, -1]) {
    ctx.fillStyle = '#09061b80'
    ctx.beginPath()
    ctx.ellipse(-dir * 93, 122, 85, 6, 0, 0, Math.PI * 2)
    ctx.fill()
    const img = dir === 1 ? bull : bear
    if (!img.naturalWidth) continue
    const h = dir === 1 ? 122 : 128
    const w = h * img.naturalWidth / img.naturalHeight
    // Anchor the horn and muzzle to the contact point, leaving the flanks free to crop.
    ctx.save()
    ctx.translate(Math.sin(t * 7 + dir) * 1.4 + push * (dir === side ? 6 : 2), 53)
    ctx.rotate(dir * (0.014 * Math.sin(t * 5 + dir) + 0.047 * power))
    ctx.drawImage(img, dir === 1 ? 13 - w : -16, (dir === 1 ? -44 : -49) + Math.sin(t * 4 + dir), w, h)
    ctx.restore()
  }

  ctx.globalCompositeOperation = 'lighter'
  const aura = ctx.createRadialGradient(3, 53, 0, 3, 53, 33 + power * 35)
  aura.addColorStop(0, '#fffeda')
  aura.addColorStop(0.23, '#ffb524aa')
  aura.addColorStop(1, '#ff771000')
  ctx.fillStyle = aura
  ctx.fillRect(-70, -16, 142, 140)
  ctx.beginPath()
  ctx.moveTo(skew, 0)
  ctx.lineTo(-skew, height)
  for (const [lineWidth, color] of [[10, '#ff9d1629'], [4, '#ffbc4077'], [1.5, '#fff7d7']] as const) {
    ctx.strokeStyle = color
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
  ctx.translate(3, 53)
  const wave = power ? 1 - power : t % 1.8 / 1.8
  ctx.globalAlpha = (1 - wave) * (power ? 0.9 : 0.27)
  ctx.strokeStyle = '#ffdd8d'
  ctx.beginPath()
  ctx.arc(0, 0, 8 + wave * (power ? 94 : 40), 0, Math.PI * 2)
  ctx.stroke()
  for (let i = 0; i < (power ? sparks.length : 22); i++) {
    const s = sparks[i]
    const burst = i >= 22
    const u = burst ? age : (t * 0.95 + s.phase) % 1 * 0.49
    ctx.globalAlpha = Math.max(0, 1 - u * 1.8)
    ctx.strokeStyle = i % 3 ? '#ffb522' : '#fffde4'
    ctx.lineWidth = 1 + i % 3 * 0.5
    const speed = burst ? 1.6 : 1
    const dx = s.x * speed, dy = s.y * speed
    ctx.beginPath()
    ctx.moveTo(dx * u, dy * u + 74 * u * u)
    ctx.lineTo(dx * (u + 0.035), dy * (u + 0.035) + 74 * u * u)
    ctx.stroke()
  }
  ctx.restore()
}

function mountArena(canvas: HTMLCanvasElement, initial: number) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const bull = new Image(), bear = new Image()
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let width = 0, target = initial, ratio = initial, velocity = 0
  let frame = 0, last = 0, t = 0, impact = -Infinity, side = 0
  let visible = false, disposed = false

  function draw(now: number) {
    frame = 0
    if (disposed || !visible || document.hidden) return
    if (!motion.matches && last && now - last < 32) {
      frame = requestAnimationFrame(draw)
      return
    }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0
    last = now
    t += dt
    velocity += ((target - ratio) * 92 - 16 * velocity) * dt
    ratio = clamp(ratio + velocity * dt, 0.18, 0.82)
    renderArena(ctx!, width, width * ratio, t, bull, bear, clamp((now - impact) / 1000, 0, 1), side)
    if (!motion.matches) frame = requestAnimationFrame(draw)
  }

  function sync() {
    cancelAnimationFrame(frame)
    last = 0
    if (disposed || !visible || document.hidden || !width || !bull.complete || !bear.complete) return
    if (motion.matches) {
      ratio = target
      velocity = 0
      impact = -Infinity
      draw(performance.now())
    } else frame = requestAnimationFrame(draw)
  }
  const resize = new ResizeObserver(([entry]) => {
    if (disposed) return
    width = entry.contentRect.width
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    sync()
  })
  const visibility = new IntersectionObserver(([entry]) => {
    if (disposed) return
    visible = entry.isIntersecting
    sync()
  })
  resize.observe(canvas)
  visibility.observe(canvas)
  document.addEventListener('visibilitychange', sync)
  motion.addEventListener('change', sync)
  bull.onload = bear.onload = bull.onerror = bear.onerror = sync
  bull.src = bullUrl
  bear.src = bearUrl
  return {
    update(value: number, hit?: Side | null) {
      target = value
      if (hit && !motion.matches && visible && !document.hidden) {
        impact = performance.now()
        side = hit === 'up' ? 1 : -1
      }
      if (motion.matches) sync()
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      visibility.disconnect()
      document.removeEventListener('visibilitychange', sync)
      motion.removeEventListener('change', sync)
      bull.onload = bear.onload = bull.onerror = bear.onerror = null
    }
  }
}

export const PredictionClashArena = memo(function PredictionClashArena({ longPct, participants, userVote, impactNonce = 0, impactSide }: Props) {
  const pct = participants > 0 && Number.isFinite(longPct) ? clamp(longPct, 0, 100) : 50
  const target = clamp(pct / 100, 0.18, 0.82)
  const canvas = useRef<HTMLCanvasElement>(null)
  const arena = useRef<ReturnType<typeof mountArena>>(undefined)
  const initial = useRef(target)
  const previous = useRef(impactNonce)
  useEffect(() => {
    const controller = mountArena(canvas.current!, initial.current)
    arena.current = controller
    return () => controller?.dispose()
  }, [])
  useEffect(() => {
    arena.current?.update(target, impactNonce > previous.current ? impactSide : null)
    previous.current = impactNonce
  }, [target, impactNonce, impactSide])

  return <div className="clash-arena">
    <div className="clash-score tabular">
      <b data-picked={userVote === 'up'}>황소 · 롱 {pct}%</b>
      <span>{pct === 50 ? '팽팽한 접전' : pct > 50 ? '황소 우세' : '곰 우세'} · {participants.toLocaleString('ko-KR')}명</span>
      <b data-picked={userVote === 'down'}>{100 - pct}% 숏 · 곰</b>
    </div>
    <canvas ref={canvas} aria-hidden="true" />
  </div>
})
