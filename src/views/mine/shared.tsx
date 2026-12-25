/**
 * mine/shared — 我的分区各页共用的小组件 (SettingsCards.kt 1:1)。
 * 从 MineView.tsx 拆出: 被 ≥2 个页面使用的展示型组件集中在此, 单页专用组件留在各页文件。
 * 仅呈现 (ExpandVisibility 只持有动画态); 各页通过 props 传入数据与回调。
 */

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { IconArrowBack, IconCheck, IconChevronRight, IconExpandMore } from '../../components/icons'
import { SegmentedSwitcher } from '../../components/SegmentedSwitcher'
import '../../components/IntRangeSlider.css'
import {useGlassLens} from '../../components/glass/useGlassLens'
import {haptic} from '../../components/glass/physics'

// AnimatedVisibility 默认 expandVertically/fadeIn = spring(StiffnessMediumLow) 临界阻尼 ≈330ms 收束
const EXPAND_MS = 330
const EXPAND_EASE = 'cubic-bezier(0.2, 0, 0, 1)'

/** 行内错误提示 — 错误色 + role="alert" */
export function InlineError({ children }: { children: ReactNode }) {
  return <p role="alert" className="m3-body-medium" style={{ color: 'var(--md-error)', margin: 0 }}>{children}</p>
}

/** AnimatedVisibility(expandVertically + fadeIn / shrinkVertically + fadeOut): 退场动画结束后才卸载内容 */
export function ExpandVisibility({ visible, children }: { visible: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(visible)
  const [open, setOpen] = useState(visible)
  useLayoutEffect(() => {
    if (visible) {
      setMounted(true)
      return
    }
    setOpen(false)
    const id = window.setTimeout(() => setMounted(false), EXPAND_MS)
    return () => window.clearTimeout(id)
  }, [visible])
  useLayoutEffect(() => {
    if (!visible || !mounted || open) return
    // 先强制按 0fr 排版一次, 再切 1fr 才会走过渡
    void ref.current?.offsetHeight
    setOpen(true)
  }, [visible, mounted, open])
  if (!mounted) return null
  return (
    <div
      ref={ref}
      style={{
        display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0,
        transition: `grid-template-rows ${EXPAND_MS}ms ${EXPAND_EASE}, opacity ${EXPAND_MS}ms ${EXPAND_EASE}`,
      }}
    >
      <div style={{ minHeight: 0, overflow: 'hidden' }}>{children}</div>
    </div>
  )
}

export function onActivateKey(e: KeyboardEvent, action: () => void) {
  if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  action()
}

/**
 * SettingsCard 折叠卡 — r16 surfaceContainer, 内边距 16, 整卡可点切换; 标题 titleSmall SemiBold onSurface
 * + ExpandMore 20 onSurfaceVariant 随展开转 180°; 内容 AnimatedVisibility, 与标题行间距 4 + Spacer 4。
 * 平台差异: Android 内容区未被子项消费的点击也会收起卡片; web 静态内容同样冒泡, 交互控件自身点击不触发卡片。
 */
export function SettingsCard({ title, expanded, onToggle, embedded = false, children }: { title: string; expanded: boolean; onToggle: () => void; embedded?: boolean; children: ReactNode }) {
  return (
    <div
      onClick={(event) => {
        const target = event.target
        if (target instanceof Element && target.closest('a, button, input, select, textarea, [role="button"], [role="switch"], [role="radio"], [role="checkbox"], [data-settings-card-action]')) return
        onToggle()
      }}
      style={{ padding: embedded ? '16px 0' : 16, borderRadius: 16, background: embedded ? 'transparent' : 'var(--md-surface-container)', color: 'var(--md-on-surface)', cursor: 'pointer' }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(e) => onActivateKey(e, onToggle)}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
      >
        <span className="m3-card-title" style={{ flex: 1, minWidth: 0 }}>{title}</span>
        <span
          style={{
            display: 'inline-flex', color: 'var(--md-on-surface-variant)',
            transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 170ms cubic-bezier(0.2, 0, 0, 1)',
          }}
        >
          <IconExpandMore size={20} />
        </span>
      </div>
      <ExpandVisibility visible={expanded}>
        <div style={{ display: 'flex', flexDirection: 'column', paddingTop: 8, cursor: 'auto' }}>
          {children}
        </div>
      </ExpandVisibility>
    </div>
  )
}

/** DisplayModeOption — 行高至少 52, 上下 12, 选项名 bodyMedium (选中 primary), 可选说明 bodySmall (间 4), 选中尾随 Check 20 primary */
export function DisplayModeOption({ label, subtitle, selected, onClick }: { label: string; subtitle?: string; selected: boolean; onClick: () => void }) {
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => onActivateKey(e, onClick)}
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, boxSizing: 'border-box', padding: '12px 0', cursor: 'pointer' }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="m3-body-medium" style={{ color: selected ? 'var(--md-primary)' : 'var(--md-on-surface)' }}>{label}</div>
        {subtitle ? <div className="m3-body-small" style={{ marginTop: 4, color: 'var(--md-on-surface-variant)' }}>{subtitle}</div> : null}
      </div>
      {selected && <CheckIcon />}
    </div>
  )
}

/**
 * 子页骨架 — Scaffold(containerColor=background) + 小型 TopAppBar (高 64, 导航钮 48 起始 4dp,
 * ArrowBack 24 onBackground, 标题 titleLarge 起 56) + 内容 PaddingValues(16) / spacedBy(8) (分组间 24 由 SectionHeader 上距补足)。
 * bg: 内容区底色 (TopAppBar 下方, Android Column.background 同位); 内容区撑满剩余高度
 */
export function SettingsScaffold({ title, onBack, children, bg, gap = 8,actions,glassNavigation = true }: { title: string; onBack: () => void; children: ReactNode; bg?: string; gap?: number;actions?:ReactNode;glassNavigation?:boolean }) {
  const { t } = useTranslation()
  const [scrolled, setScrolled] = useState(false)
  return (
    <div
      onScroll={(e) => {
        const next = e.currentTarget.scrollTop > 4
        if (next !== scrolled) setScrolled(next)
      }}
      style={{ height: '100%', overflow: 'auto', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}
    >
      <div
        className="subpage-topbar"
        data-scrolled={scrolled ? 'true' : 'false'}
        style={{
          display: 'flex',
          alignItems: 'center',
          height: 64,
          flexShrink: 0,
          padding: '0 4px',
          background: 'var(--md-background)',
          color: 'var(--md-on-background)',
        }}
      >
        <button
          type="button"
          data-glass-role={glassNavigation ? 'regular' : undefined} data-glass-icon={glassNavigation ? 'true' : undefined}
          onClick={onBack}
          aria-label={t('back')}
          style={{
            width: 48, height: 48, flexShrink: 0, borderRadius: 24, border: 'none', padding: 0, background: 'transparent',
            color: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <IconArrowBack size={24} />
        </button>
        <span
          className="m3-title-large"
          style={{ padding: '0 4px', minWidth: 0, flex:1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {title}
        </span>
        {actions}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap, padding: 16, flexGrow: 1, background: bg }}>
        {children}
      </div>
    </div>
  )
}

/**
 * 进入下一步的入口行, 全站唯一样式: 行标题 bodyMedium + ChevronRight 20, 可带说明。
 * grouped = 放在已有圆角容器内, 自身不画底色和圆角。
 */
export function EntryRow({ title, subtitle, disabled = false, grouped = false, onClick }: {
  title: string
  subtitle?: string
  disabled?: boolean
  grouped?: boolean
  onClick: () => void
}) {
  return (
    <button
      data-glass-plain
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', width: '100%', minHeight: 52, boxSizing: 'border-box', padding: '12px 16px',
        border: 'none', borderRadius: grouped ? 0 : 16, textAlign: 'left', font: 'inherit', cursor: 'pointer',
        background: grouped ? 'transparent' : 'var(--md-surface-container)', color: 'var(--md-on-surface)',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <span style={{ display: 'block', flex: 1, minWidth: 0 }}>
        <span className="m3-body-medium" style={{ display: 'block' }}>{title}</span>
        {subtitle !== undefined && (
          <span className="m3-body-small" style={{ display: 'block', marginTop: 4, color: 'var(--md-on-surface-variant)' }}>{subtitle}</span>
        )}
      </span>
      <span style={{ display: 'inline-flex', color: 'var(--md-on-surface-variant)' }}>
        <IconChevronRight size={20} />
      </span>
    </button>
  )
}

/** SectionHeader: 分组标题 14 次要色 (经典半粗 / 玻璃中等), 左右 16 与卡内文字对齐, 上距 16 (加列间距 8 = 分组间 24); 说明 bodySmall (间 4) */
export function SectionHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div style={{ padding: '16px 16px 0' }}>
      <div className="m3-section-title">{title}</div>
      {subtitle !== undefined && (
        <div className="m3-body-small" style={{ marginTop: 4, color: 'var(--md-on-surface-variant)' }}>{subtitle}</div>
      )}
    </div>
  )
}

/**
 * SettingsFlatCard (options 形态) — r16 surfaceContainer, 内边距 16×12;
 * 顺序固定为标题、说明 (间 4)、切换栏 (间 12, 独占一行撑满, 放不下时改单选行)。
 * embedded = 已在带内边距的卡片内, 自身不再画底色和左右内边距。
 */
export function FlatCard({
  title, subtitle, options, selectedKey, onSelect, embedded = false,
}: {
  title: string
  subtitle?: string
  options: string[]
  selectedKey: number
  onSelect: (i: number) => void
  embedded?: boolean
}) {
  return (
    <div
      style={{
        display: 'flex', flexDirection: 'column', gap: 12, padding: embedded ? '12px 0' : '12px 16px', borderRadius: 16,
        background: embedded ? 'transparent' : 'var(--md-surface-container)', color: 'var(--md-on-surface)',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="m3-body-medium">{title}</span>
        {subtitle !== undefined && (
          <span className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>{subtitle}</span>
        )}
      </div>
      <SegmentedSwitcher
        options={options}
        selected={selectedKey}
        onSelect={onSelect}
        containerColor="var(--md-surface-container-highest)"
      />
    </div>
  )
}

export function SliderRow({
  label, value, min, max, step, formatValue, formatLabel, ariaLabel, onChange, onCommit, showValue = true, labelColor = 'var(--md-on-surface)',
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  formatValue?: (value: number) => string
  formatLabel?: (value: number) => string
  ariaLabel?: string
  onChange?: (value: number) => void
  onCommit?: (value: number) => void
  showValue?: boolean
  labelColor?: string
}) {
  const [draft, setDraft] = useState(value)
  const baseline=useRef(value)
  const slider=useRef<HTMLDivElement>(null)
  const lens=useGlassLens(slider,{kind:'slider',index:(draft-min)/Math.max(step,max-min)})
  useLayoutEffect(() => setDraft(value), [value])
  const commit = (next: number) => {
    setDraft(next)
    onCommit?.(next)
  }
  const displayValue = formatValue ? formatValue(draft) : draft
  const displayLabel = formatLabel ? formatLabel(draft) : showValue ? `${label}  ${displayValue}` : label
  const progress = max === min ? 0 : ((draft - min) / (max - min)) * 100
  return (
    <label style={{ display: 'block' }}>
      <div className="m3-body-medium" style={{ color: labelColor }}>{displayLabel}</div>
      <div className="single-slider" ref={slider} data-glass-motion="off"
        onPointerDown={event=>{if(event.button===0)lens.press(event.clientX,event.clientY)}}
        onPointerMove={event=>lens.move(event.clientX,event.clientY)}
        onPointerUp={()=>lens.release()} onPointerCancel={()=>lens.release(true)}>
      <span aria-hidden className="single-glass-track" style={{background:`linear-gradient(to right,var(--md-primary) ${progress}%,var(--md-secondary-container) ${progress}%)`}} />
      <span aria-hidden className="single-glass-thumb" style={{left:`calc(8px + (100% - 16px) * ${progress / 100})`}} />
      {Number.isFinite(baseline.current) && Math.abs(draft-baseline.current)>step/2 && <span aria-hidden data-slider-ghost className="single-slider-ghost" style={{'--ghost-frac':Math.max(0,Math.min(1,(baseline.current-min)/(max-min)))} as CSSProperties}/>}
      <input
        className="m3-slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={draft}
        aria-label={ariaLabel ?? label}
        aria-valuetext={String(formatValue ? formatValue(draft) : displayValue)}
        onChange={(event) => {
          const next = Number(event.currentTarget.value)
          if(next!==draft)haptic()
          setDraft(next)
          onChange?.(next)
        }}
        onPointerUp={(event) => commit(Number(event.currentTarget.value))}
        onKeyUp={(event) => {
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
            commit(Number(event.currentTarget.value))
          }
        }}
        style={{ '--slider-progress': `${progress}%` } as CSSProperties}
      />
      </div>
    </label>
  )
}

export function ToggleRow({
  label, subtitle, checked, onChange,
}: {
  label: string
  subtitle?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div onClick={(event)=>{ if(!(event.target as Element).closest('button')) onChange(!checked) }} style={{ display: 'flex', alignItems: 'center', gap:12, minHeight: 52, boxSizing: 'border-box', padding: '12px 0',cursor:'pointer' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="m3-body-medium" style={{ color: 'var(--md-on-surface)' }}>{label}</div>
        {subtitle && <div className="m3-body-small" style={{ marginTop: 4, color: 'var(--md-on-surface-variant)' }}>{subtitle}</div>}
      </div>
      <Switch checked={checked} onChange={onChange} label={label} compact />
    </div>
  )
}

/**
 * M3 Switch — material3 1.3.0 (compose-bom 2024.10.00) SwitchTokens 1:1:
 * 轨道 52×32; 未选中 track=surface-container-highest + 2dp outline 描边 (inset ring,
 * 不占布局); thumb 未选中 16dp@8,8=outline / 选中 24dp@4,24=onPrimary;
 * 动画 FastSpatial 300ms emphasized (MotionSchemeKeyTokens.FastSpatial)。
 * 1.3.0 默认无选中 ✓ 图标 (1.4+ expressive 才有), 故此处不画。
 * button 元素 = 键盘可聚焦 (Space/Enter 原生), 与 Android focusable 对齐。
 * 布局高: minimumInteractiveComponentSize 把 Switch 撑到 48 (上下各留 8); compact = heightIn(max = 32)。
 */
export function Switch({
  checked, onChange, uncheckedTrack = 'var(--md-surface-container-highest)', compact = false, label,
}: { checked: boolean; onChange: (v: boolean) => void; uncheckedTrack?: string; compact?: boolean; label?: string }) {
  const track=useRef<HTMLButtonElement>(null)
  const lens=useGlassLens(track,{kind:'switch',index:checked?1:0,count:2,onSelect:index=>onChange(index===1)})
  const [held, setHeld] = useState(false)
  const drag = useRef<{ x: number; changed: boolean } | null>(null)
  return (
    <button
      ref={track} className="switch-track" data-glass-motion="off"
      data-held={held}
      onPointerDown={(e) => { if (e.button !== 0) return; drag.current = { x: e.clientX, changed: false }; setHeld(true);lens.press(e.clientX,e.clientY); e.currentTarget.setPointerCapture?.(e.pointerId) }}
      onPointerMove={(e) => { if(held)lens.move(e.clientX,e.clientY); if (!drag.current || Math.abs(e.clientX - drag.current.x) < 8) return; drag.current.changed = true;if(document.documentElement.dataset.uiStyle!=='liquid_glass'){const next=e.clientX > drag.current.x;if(next!==checked){haptic();onChange(next)}} }}
      onPointerUp={() => {setHeld(false);lens.release()}} onPointerCancel={() => { drag.current = null; setHeld(false);lens.release(true) }}
      type="button"
      onClick={() => { if(document.documentElement.dataset.uiStyle==='liquid_glass')lens.click(checked?0:1);else if (!drag.current?.changed) {haptic();onChange(!checked)}; drag.current = null }}
      role="switch"
      aria-label={label}
      aria-checked={checked}
      style={{
        width: 52, height: 32, margin: compact ? 0 : '8px 0', borderRadius: 16, border: 'none', padding: 0,
        background: checked ? 'var(--md-primary)' : uncheckedTrack,
        // 2dp outline 描边画在轨道内侧 (Android Modifier.border(TrackOutlineWidth)); 选中时透明
        boxShadow: checked ? 'none' : 'inset 0 0 0 2px var(--md-outline)',
        position: 'relative', cursor: 'pointer', flexShrink: 0,
        transition: 'background 300ms cubic-bezier(0.05, 0.7, 0.1, 1), box-shadow 300ms cubic-bezier(0.05, 0.7, 0.1, 1)',
      }}
    >
      <span aria-hidden="true" className="switch-backing" style={{'--switch-off':uncheckedTrack} as CSSProperties}/>
      <div
        className="switch-thumb"
        style={{
          width: checked ? 24 : 16, height: checked ? 24 : 16, borderRadius: 16,
          background: checked ? 'var(--md-on-primary)' : 'var(--md-outline)',
          position: 'absolute',
          top: checked ? 4 : 8,
          left: checked ? 24 : 8,
          transition: 'all 300ms cubic-bezier(0.05, 0.7, 0.1, 1)',
        }}
      />
    </button>
  )
}

export function CheckIcon({ size = 20, label }: { size?: number; label?: string }) {
  // Icons.Outlined.Check 对应 — 矢量图标, tint=primary (禁文本符号); label = contentDescription
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      style={{ color: 'var(--md-primary)', lineHeight: 1, display: 'inline-flex' }}
    >
      <IconCheck size={size} />
    </span>
  )
}

/** 分隔线 — HorizontalDivider hairline alpha */
export function HDiv({ inset = 0 }: { inset?: number }) {
  return (
    <div
      style={{
        height: 1, marginLeft: inset,
        background: 'color-mix(in srgb, var(--md-outline-variant) 30%, transparent)',
      }}
    />
  )
}
