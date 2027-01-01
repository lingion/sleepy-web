/**
 * useWeekPager 手势级测试 — 经真实 DOM 事件驱动, 时钟与定时器全部可控。
 */

import { createElement, useState } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAGER_SETTLE_MS, useWeekPager } from './useWeekSwipe'

const WIDTH = 390
let clock = 1000

function setup(initial = 3, max = 20) {
  const seen = { week: initial, renders: 0, clicks: 0 }
  function Harness() {
    const [week, setWeek] = useState(initial)
    const { attachPager, attachTrack, ...handlers } = useWeekPager(setWeek, max, week, WIDTH)
    seen.week = week
    seen.renders++
    return createElement('div', { 'data-testid': 'scroll', ref: attachPager, ...handlers },
      createElement('div', { 'data-testid': 'track', ref: attachTrack },
        createElement('button', { 'data-testid': 'card', onClick: () => { seen.clicks++ } })))
  }
  const view = render(createElement(Harness))
  const scroll = view.getByTestId('scroll')
  const card = view.getByTestId('card')
  const track = view.getByTestId('track')

  const pointer = (type: string, x: number, { y = 400, id = 1, primary = true } = {}) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1 })
    Object.defineProperties(event, {
      pointerId: { value: id },
      isPrimary: { value: primary },
      pointerType: { value: 'touch' },
      timeStamp: { value: clock },
    })
    act(() => { card.dispatchEvent(event) })
  }
  const wait = (ms: number) => {
    clock += ms
    act(() => { vi.advanceTimersByTime(ms) })
  }
  /** 轻甩: 约 60ms 走完 distance, 抬手坐标等于最后一次 move */
  const flick = (distance: number) => {
    pointer('pointerdown', 300)
    wait(30)
    pointer('pointermove', 300 + distance / 2)
    wait(30)
    pointer('pointermove', 300 + distance)
    wait(2)
    pointer('pointerup', 300 + distance)
  }
  const drag = (distance: number) => {
    pointer('pointerdown', 300)
    wait(200)
    pointer('pointermove', 300 + distance)
    wait(200)
  }
  const wheel = (deltaX: number, deltaY = 0) => {
    const event = new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true })
    act(() => { scroll.dispatchEvent(event) })
    return event
  }
  const offset = () => Number(/(-?[\d.]+)px/.exec(track.style.transform)![1])
  const click = () => act(() => { card.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  return { seen, scroll, track, pointer, wait, flick, drag, wheel, offset, click }
}

beforeEach(() => {
  clock = 1000
  vi.useFakeTimers()
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useWeekPager 拖动与轻甩', () => {
  it('轻甩 40px 翻页', () => {
    const p = setup()
    p.flick(-40)
    expect(p.offset()).toBe(-WIDTH)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(4)
    expect(p.offset()).toBe(0)
  })

  it('慢拖 40px 停住再松 = 回弹', () => {
    const p = setup()
    p.drag(-40)
    p.pointer('pointerup', 260)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(3)
    expect(p.offset()).toBe(0)
  })

  it('拖过半页翻页', () => {
    const p = setup()
    p.drag(210)
    p.pointer('pointerup', 510)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(2)
  })

  it('反向回甩不翻', () => {
    const p = setup()
    p.drag(-250)
    p.pointer('pointermove', 50)
    p.wait(20)
    p.pointer('pointermove', 90)
    p.pointer('pointerup', 90)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(3)
  })

  it('连续三次快速轻甩得到三页', () => {
    const p = setup()
    p.flick(-40)
    p.wait(40)
    p.flick(-40)
    expect(p.seen.week).toBe(4)
    p.wait(40)
    p.flick(-40)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(6)
  })

  it('动画途中按下: 提交待翻页, 并从当前视觉位置继续', () => {
    const p = setup()
    p.flick(-40)
    // 模拟动画走到一半: 第 3 周位于中槽, 轨道绝对位移 = -390 - 200
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ transform: 'matrix(1, 0, 0, 1, -590, 0)' } as CSSStyleDeclaration)
    p.pointer('pointerdown', 300)
    expect(p.seen.week).toBe(4)
    expect(p.offset()).toBe(WIDTH - 200)
    p.pointer('pointerup', 300)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(4)
    expect(p.offset()).toBe(0)
  })

  it('滚轮接管动画并立刻翻页: 停住的位置先生效, 再起新动画', () => {
    const p = setup()
    p.flick(-40)
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ transform: 'matrix(1, 0, 0, 1, -590, 0)' } as CSSStyleDeclaration)
    const committed: [string, number][] = []
    Object.defineProperty(p.track, 'offsetWidth', {
      get: () => { committed.push([p.track.style.transition, p.offset()]); return WIDTH * 3 },
    })
    p.wheel(80)
    expect(committed).toEqual([['none', WIDTH - 200]])
    expect(p.track.style.transition).toContain('transform')
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(5)
  })

  it('第二根手指按下放弃翻页并回弹', () => {
    const p = setup()
    p.drag(-250)
    p.pointer('pointerdown', 100, { id: 2, primary: false })
    expect(p.offset()).toBe(0)
    p.pointer('pointerup', 50)
    p.pointer('pointerup', 100, { id: 2, primary: false })
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(3)
    p.flick(-40)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(4)
  })

  it.each(['pointercancel', 'lostpointercapture'])('%s 回弹', (type) => {
    const p = setup()
    p.drag(-250)
    const event = new MouseEvent(type, { bubbles: true })
    Object.defineProperty(event, 'pointerId', { value: 1 })
    act(() => { p.scroll.dispatchEvent(event) })
    expect(p.offset()).toBe(0)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(3)
  })

  it('子元素交出隐式捕获不打断拖动', () => {
    const p = setup()
    p.drag(-250)
    p.pointer('lostpointercapture', 50)
    p.pointer('pointerup', 50)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(4)
  })

  it('方向锁定后捕获指针', () => {
    const p = setup()
    const capture = vi.fn()
    p.scroll.setPointerCapture = capture
    p.drag(-40)
    expect(capture).toHaveBeenCalledWith(1)
  })

  it.each([[1, 300], [20, -300]])('第 %i 周向外拖不翻, 带阻尼', (week, distance) => {
    const p = setup(week, 20)
    p.drag(distance)
    expect(p.offset()).toBe(distance / 3)
    p.pointer('pointerup', 300 + distance)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(week)
    expect(p.offset()).toBe(0)
  })

  it('横向拖动后的 click 被拦掉, 下一次点按照常', () => {
    const p = setup()
    p.drag(-40)
    p.pointer('pointerup', 260)
    p.click()
    expect(p.seen.clicks).toBe(0)
    p.wait(PAGER_SETTLE_MS)
    p.pointer('pointerdown', 300)
    p.pointer('pointerup', 300)
    p.click()
    expect(p.seen.clicks).toBe(1)
  })

  it('拖动中不重渲染', () => {
    const p = setup()
    const before = p.seen.renders
    p.pointer('pointerdown', 300)
    for (let x = 290; x >= 100; x -= 10) {
      p.wait(16)
      p.pointer('pointermove', x)
    }
    p.wait(16)
    expect(p.offset()).toBe(-200)
    expect(p.seen.renders).toBe(before)
  })
})

describe('useWeekPager 滚轮', () => {
  it('累计期间跟手, 不足阈值静默后回弹', () => {
    const p = setup()
    p.wheel(20)
    p.wait(16)
    p.wheel(20)
    p.wait(16)
    expect(p.offset()).toBe(-40)
    p.wait(150)
    expect(p.offset()).toBe(0)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(3)
  })

  it('长惯性只翻一页', () => {
    const p = setup()
    p.wheel(80)
    for (let i = 0; i < 60; i++) {
      p.wait(16)
      p.wheel(Math.max(1, 70 - i * 2))
    }
    expect(p.seen.week).toBe(4)
  })

  it('冷却后明显增强的事件算新手势', () => {
    const p = setup()
    p.wheel(80)
    for (let i = 0; i < 25; i++) {
      p.wait(16)
      p.wheel(3)
    }
    p.wait(16)
    p.wheel(80)
    p.wait(PAGER_SETTLE_MS)
    expect(p.seen.week).toBe(5)
  })

  it('纵向为主不处理', () => {
    const p = setup()
    expect(p.wheel(30, 90).defaultPrevented).toBe(false)
    expect(p.offset()).toBe(0)
  })
})
