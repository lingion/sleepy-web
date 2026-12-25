import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SegmentedSwitcher } from './SegmentedSwitcher'

afterEach(() => cleanup())

describe('SegmentedSwitcher (SegmentedSwitcher.kt 1:1)', () => {
  it('uses r14 / padding 4 / height 42 on surfaceContainer by default', () => {
    const { container } = render(<SegmentedSwitcher options={['周视图', '网格']} selected={0} onSelect={() => {}} />)
    const root = container.firstElementChild as HTMLElement
    expect(root.style.borderRadius).toBe('14px')
    expect(root.style.padding).toBe('4px')
    expect(root.style.height).toBe('42px')
    expect(root.style.background).toBe('var(--md-surface-container)')
    expect(root.style.width).toBe('100%')
  })

  it('honours containerColor / height and slides a single r12 thumb', () => {
    const { container } = render(
      <SegmentedSwitcher options={['a', 'b', 'c']} selected={2} onSelect={() => {}} height={36} containerColor="var(--md-surface-container-highest)" />,
    )
    const root = container.firstElementChild as HTMLElement
    expect(root.style.height).toBe('36px')
    expect(root.style.background).toBe('var(--md-surface-container-highest)')
    const thumb = root.firstElementChild as HTMLElement
    expect(thumb.style.borderRadius).toBe('12px')
    // The selected segment is the fallback until the physical lens starts moving.
    expect(thumb.style.left).toBe('calc(4px + var(--lens-position,2) * (100% - 8px) / 3)')
  })

  it('marks the selected segment SemiBold and reports clicks by index', () => {
    const onSelect = vi.fn()
    render(<SegmentedSwitcher options={['每周', '单周', '双周']} selected={1} onSelect={onSelect} />)
    const selected = screen.getByRole('button', { name: '单周' })
    expect(selected.getAttribute('aria-pressed')).toBe('true')
    expect(selected.style.fontWeight).toBe('600')
    expect(screen.getByRole('button', { name: '每周' }).style.fontWeight).toBe('500')
    fireEvent.click(screen.getByRole('button', { name: '双周' }))
    expect(onSelect).toHaveBeenCalledWith(2)
  })

  it('放得下时保持横排; jsdom 量不到宽度时按放得下处理', () => {
    const { container } = render(<SegmentedSwitcher options={['节次', '时间']} selected={0} onSelect={() => {}} />)
    const root = container.firstElementChild as HTMLElement
    expect(root.dataset.stacked).toBeUndefined()
    expect(root.style.width).toBe('100%')
  })

  describe('按真实宽度判断', () => {
    const options = ['每周都上课', '只在单周上课', '只在双周上课']
    let width = 0

    beforeEach(() => {
      // jsdom 没有布局: 轨道宽由 width 给出, 每段文字固定量得 100
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => width })
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 100, height: 20, top: 0, left: 0, right: 100, bottom: 20, x: 0, y: 0 } as DOMRect)
    })

    afterEach(() => {
      delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth
      vi.restoreAllMocks()
    })

    it('刚好放得下 (最宽段加 12, 乘段数, 再加 8) 时横排', () => {
      width = 344
      const { container } = render(<SegmentedSwitcher options={options} selected={0} onSelect={() => {}} />)
      expect((container.firstElementChild as HTMLElement).dataset.stacked).toBeUndefined()
    })

    it('放不下时按原顺序上下排成单选行, 文字完整', () => {
      width = 343
      const onSelect = vi.fn()
      render(<SegmentedSwitcher options={options} selected={1} onSelect={onSelect} />)
      const radios = screen.getAllByRole('radio')
      expect(radios.map((radio) => radio.textContent)).toEqual(options)
      expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
      expect(screen.getByRole('radiogroup').style.flexDirection).toBe('column')
      expect(radios[0].style.minHeight).toBe('52px')
      fireEvent.click(radios[2])
      expect(onSelect).toHaveBeenCalledWith(2)
    })

    it('stackable 为 false 时保持横排', () => {
      width = 100
      render(<SegmentedSwitcher options={options} selected={0} onSelect={() => {}} stackable={false} />)
      expect(screen.queryByRole('radiogroup')).toBeNull()
    })
  })
})
