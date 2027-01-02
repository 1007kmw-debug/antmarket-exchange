import { startTransition, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { advance, begin, chapters, placeCard, spotlight, steps, type Box, type GuidePage, type Progress, type Step } from '../guide'
import { BottomSheet } from '../sheets/BottomSheet'
import '../styles/guideTour.css'

const completionKey = 'yasoo.guide.v1'
function completedChapters() {
  try { return Number(localStorage.getItem(completionKey)) & 7 } catch { return 0 }
}

type Props = {
  direct: boolean
  navigate: (page: GuidePage) => void
  close: () => void
  finish: () => void
}

export default function GuideTour({ direct, navigate, close, finish }: Props) {
  const [progress, setProgress] = useState<Progress | null>(() => direct ? begin() : null)
  const [completed, setCompleted] = useState(completedChapters)
  const visit = (next: Progress) => {
    // Measure only after the destination and its coach mark commit together.
    startTransition(() => {
      navigate(steps[next.index].page)
      setProgress(next)
    })
  }
  const move = (direction: 1 | -1) => {
    if (!progress) return
    const result = advance(progress, direction, completed)
    if (result.completed !== completed) {
      setCompleted(result.completed)
      try { localStorage.setItem(completionKey, String(result.completed)) } catch { /* storage may be unavailable */ }
    }
    if (result.next) visit(result.next)
    else finish()
  }
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [close])

  if (!progress) return <BottomSheet label="이용 안내" className="tour-menu" onClose={close}>
    <div className="order-sheet-head">
      <strong>야수증권 둘러보기</strong>
      <button className="order-close-btn" onClick={close}>닫기</button>
    </div>
    <p>빛나는 곳을 눌러 실제 화면을 따라가 보세요.</p>
    <button className="tour-start" onClick={() => visit(begin())}>전체 {steps.length}단계 시작</button>
    {chapters.map((c, i) => <button className="tour-chapter" key={c.start} onClick={() => visit(begin(i))}>
      <b>0{i + 1}</b><strong>{c.name}</strong>
      <span>{completed & (1 << i) ? '✓ 완료' : (c.end - c.start + 1) + '단계 ›'}</span>
    </button>)}
  </BottomSheet>
  return <Coach key={progress.index} progress={progress} step={steps[progress.index]} move={move} close={close}/>
}

type Highlight = Box & { id: string }
const find = (id: string) => document.querySelector<HTMLElement>('[data-tour-id="' + id + '"]')

function Coach({ step, progress, move, close }: {
  step: Step; progress: Progress; move: (direction: 1 | -1) => void; close: () => void
}) {
  const layer = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const [preview, setPreview] = useState(false)
  const [layout, setLayout] = useState<{ boxes: Highlight[]; top: number; maxHeight: number }>()
  const chapter = chapters.find(c => progress.index <= c.end)!

  useLayoutEffect(() => {
    const root = layer.current!
    const header = bar.current!
    const body = content.current!
    root.focus({ preventScroll: true })
    const main = find(step.targets[0])
    const center = () => main?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
    center()
    let frame = 0
    const measure = () => {
      const bounds = root.getBoundingClientRect()
      const top = header.getBoundingClientRect().bottom - bounds.top + 6
      const bottom = bounds.height - parseFloat(getComputedStyle(root).paddingBottom)
      const boxes: Highlight[] = []
      for (const id of step.targets) {
        const target = find(id)
        if (!target) continue
        const rect = target.getBoundingClientRect()
        const box = spotlight({ x: rect.left - bounds.left, y: rect.top - bounds.top,
          width: rect.width, height: rect.height }, bounds.width, top, bottom)
        if (box.width > 0 && box.height > 0) boxes.push({ ...box, id })
      }
      const placement = placeCard(boxes, top, bottom, body.offsetHeight + 2)
      setLayout({ boxes, ...placement })
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    // League data, charts and mission cards can change height after the initial scroll.
    const observer = new ResizeObserver(entries => {
      if (entries.some(e => e.target !== body)) center()
      schedule()
    })
    for (const node of [root, header, body, ...step.targets.map(find)]) if (node) observer.observe(node)
    const scroller = main?.closest('.scroll-area')
    if (scroller) for (const child of scroller.children) observer.observe(child)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      cancelAnimationFrame(frame)
      clearTimeout(timer.current)
    }
  }, [step])

  const touch = (id: string, event: MouseEvent) => {
    if (preview) return
    const target = find(id)
    // Only forward taps to explicitly allowed controls. Never click an order, vote or claim button.
    const allowed = '[data-tour-demo], .segments button'
    const controls = target ? Array.from(target.querySelectorAll<HTMLElement>(allowed)) : []
    const hit = controls.find(el => {
      const r = el.getBoundingClientRect()
      return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom
    })
    // A tap on empty card space advances without activating an unrelated control.
    const demo = target?.matches(allowed) ? target : id === 'chart' ? find('entry') : hit
    if (demo && !demo.matches(':disabled')) {
      demo.click()
      if (demo !== target || id === 'entry') {
        setPreview(true)
        timer.current = window.setTimeout(() => move(1), 1200)
        return
      }
    }
    move(1)
  }

  return <div className="tour-layer" ref={layer} role="dialog" aria-modal="true" aria-label="가이드" tabIndex={-1}
    onKeyDown={e => {
      if (e.key !== 'Tab') return
      const buttons = Array.from(layer.current!.querySelectorAll<HTMLButtonElement>('button:enabled'))
      if (!buttons.length) return
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
      e.preventDefault()
      buttons[(index + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus()
    }}>
    <div className="tour-bar" ref={bar}>
      <b>가이드</b><strong>{chapter.name}</strong><span>{progress.index + 1} / {steps.length}</span>
      <button onClick={close}>그만하기</button>
    </div>
    {!preview && layout && <>
      <svg className="tour-shade" aria-hidden="true">
        <mask id="tour-mask">
          <rect width="100%" height="100%" fill="white"/>
          {layout.boxes.map(({ id, ...box }) => <rect key={id} {...box} rx="15" fill="black"/>)}
        </mask>
        <rect width="100%" height="100%" fill="rgba(15,23,42,.56)" mask="url(#tour-mask)"/>
      </svg>
      {layout.boxes.map(({ id, x, y, width, height }) =>
        <button key={id} className="tour-focus" data-focus={id} aria-label={step.title + ' 체험'}
          style={{ left: x, top: y, width, height }} onClick={e => touch(id, e)}/>)}
    </>}
    <div className="tour-card" hidden={preview} style={{ visibility: layout ? 'visible' : 'hidden',
      top: layout?.top, maxHeight: layout?.maxHeight }}>
      <div ref={content}>
        <h2>{step.title}</h2>
        <p>{step.text}</p>
        <div className="tour-actions">
          <span>표시된 곳을 눌러 보세요</span>
          <button disabled={progress.index === progress.start} onClick={() => move(-1)}>이전</button>
          <button onClick={() => move(1)}>{progress.index === progress.end ? '완료' : '넘어가기'}</button>
        </div>
      </div>
    </div>
  </div>
}
