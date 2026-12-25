/**
 * SegmentedSwitcher — ui/component/SegmentedSwitcher.kt 1:1。
 * 容器 高 42 (调用方 height 覆盖) r14 内边距 4, 底色默认 surfaceContainer (嵌 surfaceContainer 卡时传
 * containerColor=surfaceContainerHighest 降一级); 单个 thumb (secondaryContainer r12) 在轨道上滑动
 * (SleepyThumbSpring NoBouncy/StiffnessHigh ≈150ms 收束); 字 labelLarge, 选中 SemiBold onSecondaryContainer,
 * 其余 Medium onSurfaceVariant, thumb 越过段中点即换色 (thumbXState 取整同语义)。
 * 宽: 撑满且各段等宽。最宽段 (SemiBold 实测 +12) × n + 8 超过实际可用宽时, 整组按原顺序改为上下排的单选行,
 * 不缩字号、不截断 (同位 SettingsChoiceControl)。测不到宽度时按放得下处理。
 */

import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

import {useGlassLens} from './glass/useGlassLens'
import {haptic} from './glass/physics'
import {LensLabels} from './glass/LensLabels'

const THUMB_TRANSITION = '150ms cubic-bezier(0.2, 0, 0, 1)'

export function SegmentedSwitcher({
  options, selected, onSelect, containerColor, height = 42, onPage = false, stackable = true, style,
}: {
  options: string[]
  selected: number
  onSelect: (index: number) => void
  containerColor?: string
  height?: number
  /** 直接铺在页面上 (不在卡片内): 改单选行时自带分组底色 */
  onPage?: boolean
  /** 顶部工具栏等固定高度处传 false, 保持横排 */
  stackable?: boolean
  style?: CSSProperties
}) {
  const [held, setHeld] = useState(false)
  const lastSelected=useRef(selected)
  lastSelected.current=selected
  const dragSelect = (x: number) => { const r = rootRef.current?.getBoundingClientRect(); if (r && r.width > 0) {const next=Math.max(0, Math.min(options.length-1,Math.floor((x-r.left)/r.width*options.length)));if(next!==lastSelected.current){lastSelected.current=next;haptic();onSelect(next)}} }
  const count = Math.max(1, options.length)
  const index = Math.min(Math.max(0, selected), count - 1)
  const rootRef = useRef<HTMLDivElement>(null)
  const stacked = !useSegmentsFit(rootRef, stackable ? options : null)
  const lens=useGlassLens(rootRef,{enabled:!stacked,kind:'segment',index,count,inset:4,onSelect})

  if (stacked) {
    return (
      <div
        ref={rootRef}
        role="radiogroup"
        data-stacked="true"
        style={{
          width: '100%', flexShrink: 0, boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
          ...(onPage ? { padding: '0 16px', borderRadius: 16, background: 'var(--md-surface-container)' } : null),
          ...style,
          height: 'auto',
        }}
      >
        {options.map((label, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={i === index}
            onClick={() => { haptic(); onSelect(i) }}
            className="m3-body-medium"
            style={{
              display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 52,
              padding: '12px 0', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer',
              background: 'transparent', border: 'none',
              borderTop: i > 0 ? '1px solid var(--md-outline-variant)' : 'none',
              color: i === index ? 'var(--md-primary)' : 'var(--md-on-surface)',
            }}
          >
            <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
            <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0, visibility: i === index ? 'visible' : 'hidden' }}>
              <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
            </svg>
          </button>
        ))}
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      className="segmented-track" data-glass-motion="off"
      data-held={held}
      onPointerDown={(e) => { if (e.button !== 0) return; setHeld(true);lens.press(e.clientX,e.clientY); e.currentTarget.setPointerCapture?.(e.pointerId); if(document.documentElement.dataset.uiStyle!=='liquid_glass')dragSelect(e.clientX) }}
      onPointerMove={(e) => { if (held) {if(document.documentElement.dataset.uiStyle!=='liquid_glass')dragSelect(e.clientX);lens.move(e.clientX,e.clientY)} }}
      onPointerUp={() => {setHeld(false);lens.release()}} onPointerCancel={() => {setHeld(false);lens.release(true)}}
      style={{
        '--segment-backing':containerColor,
        position: 'relative', display: 'grid', gridAutoFlow: 'column', gridAutoColumns: '1fr',
        width: '100%', height, flexShrink: 0, boxSizing: 'border-box', padding: 4, borderRadius: 14,
        background: containerColor ?? 'var(--md-surface-container)',
        ...style,
      } as CSSProperties}
    >
        <div
        aria-hidden
        className="segment-lens"
        style={{
          position: 'absolute', top: 4, bottom: 4, borderRadius: 12, background: 'var(--md-secondary-container)',
          left: `calc(4px + var(--lens-position,${index}) * (100% - 8px) / ${count})`, width: `calc((100% - 8px) / ${count})`,
          transition: `left ${THUMB_TRANSITION}`,
        }}
      />
      {options.map((label, i) => {
        const sel = i === index
        return (
          <button
            key={i}
            type="button"
            aria-pressed={sel}
            onClick={() => lens.click(i)}
            className="m3-label-large segment-button"
            style={{
              position: 'relative', minWidth: 0, padding: 0,
              border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
              whiteSpace: 'nowrap',
              fontWeight: sel ? 600 : 500,
              color: sel ? 'var(--md-on-secondary-container)' : 'var(--md-on-surface-variant)',
              transition: `color ${THUMB_TRANSITION}`,
            }}
          >
            <span className="semantic-destination">{label}</span>
          </button>
        )
      })}
      <LensLabels>{options.map((label,i)=><span key={i} className="glass-label-seat glass-label-copy m3-label-large" data-selected={i===index} data-label={label}/>)}</LensLabels>
    </div>
  )
}

/** TextMeasurer 同位: SemiBold labelLarge 实测最宽段 (+12), 与轨道实际宽比较; 尺寸变化时重测; 测不到 (无布局) 视为放得下 */
function useSegmentsFit(rootRef: RefObject<HTMLDivElement | null>, labels: string[] | null): boolean {
  const [fits, setFits] = useState(true)
  const key = labels === null ? null : JSON.stringify(labels)
  useLayoutEffect(() => {
    const root = rootRef.current
    if (key === null || root === null) {
      setFits(true)
      return
    }
    const texts = JSON.parse(key) as string[]
    let cancelled = false
    const measure = () => {
      if (cancelled) return
      const available = root.offsetWidth
      const probe = document.createElement('span')
      probe.className = 'm3-label-large'
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-weight:600;left:0;top:0'
      root.appendChild(probe)
      let max = 0
      for (const text of texts) {
        probe.textContent = text
        max = Math.max(max, probe.getBoundingClientRect().width)
      }
      probe.remove()
      setFits(!available || max <= 0 || (Math.ceil(max) + 12) * texts.length + 8 <= available)
    }
    measure()
    void document.fonts?.ready.then(measure)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(root)
    return () => {
      cancelled = true
      observer?.disconnect()
    }
  }, [rootRef, key])
  return fits
}
