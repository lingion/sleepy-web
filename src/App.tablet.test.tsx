/**
 * 平板横屏 Master-Detail 契约 — SleepyNavHost.kt:484-657:
 * ①宽屏横屏 → Rail + 双栏, 底栏消失; ②tab=Schedule 右栏派生 Today;
 * ③全屏覆盖层打开 → 回落单栏 (Android overlay 是 NavHost 全屏目的地盖住双栏);
 * ④课表页弹层族 (fixed 浮层) 不拆栏。
 */

import 'fake-indexeddb/auto'
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App } from './App'
import { initI18n, i18next } from './i18n'
import { usePrefsStore } from './state/prefsStore'
import { useBackStack } from './state/backStack'
import { setViewport } from './testUtils/viewport'

const rail = () => document.querySelector('aside[aria-label="导航栏"]')
const bottomBars = () => document.querySelectorAll('nav')

beforeAll(() => {
  initI18n('zh-CN')
  if (!('ResizeObserver' in window)) {
    // @ts-expect-error 测试替身
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
})

beforeEach(() => {
  setViewport(1280, 800) // 平板横屏
  useBackStack.getState().reset()
  window.location.hash = ''
  usePrefsStore.setState({ prefs: { ...usePrefsStore.getState().prefs, navDock: false }, loaded: true })
})

afterEach(() => {
  cleanup()
  useBackStack.getState().reset()
})

describe('平板横屏 Master-Detail', () => {
  it('宽屏横屏 = Rail 出现且底栏消失', () => {
    render(<App />)
    expect(rail()).not.toBeNull()
    expect(bottomBars()).toHaveLength(0)
  })

  it('默认 tab=Schedule → 右栏派生 Today (胶囊在 今日 槽)', () => {
    const { container } = render(<App />)
    const labels = Array.from(rail()!.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))
    expect(labels).toEqual(['课表·今日', '课表管理', '我的'])
    void container
  })

  it('点 Rail 我的 → 胶囊移到 我的 槽', () => {
    const { container } = render(<App />)
    const mine = Array.from(container.querySelectorAll<HTMLButtonElement>('aside button')).find(
      (b) => b.getAttribute('aria-label') === '我的',
    )!
    act(() => mine.click())
    const labels = Array.from(rail()!.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))
    expect(labels).toEqual(['今日', '课表管理', '课表·我的'])
  })

  it('全屏覆盖层 (通用设置) 打开 → 回落单栏, Rail 消失', () => {
    render(<App />)
    act(() => useBackStack.getState().push('general'))
    expect(rail()).toBeNull()
  })

  it('课表页弹层 (课程详情) 打开 → 双栏保持', () => {
    render(<App />)
    act(() => useBackStack.getState().push('courseDetail'))
    expect(rail()).not.toBeNull()
  })

  it('竖屏视口 → 手机形态 (底栏回来, 无 Rail)', () => {
    setViewport(800, 1280) // 平板竖屏: 宽≥600 但 宽<高 → 不拆栏 (2026-10-27 报修语义)
    render(<App />)
    expect(rail()).toBeNull()
    expect(bottomBars()).toHaveLength(1)
  })
})

/**
 * 子页保留契约: 从任一栏打开子页回落单栏时, 发起子页的视图实例不得卸载重挂
 * (子页开关是视图本地状态, 重挂即丢, 表现为「入口点了打不开」)。
 */
describe('宽屏打开子页', () => {
  const SLOW = { timeout: 5000 }
  const button = (key: string) => screen.findByRole('button', { name: i18next.t(key) }, SLOW)
  const heading = (key: string) => screen.findByRole('heading', { name: i18next.t(key) }, SLOW)
  const railTo = (key: string) => act(() => {
    Array.from(rail()!.querySelectorAll('button'))
      .find((b) => b.getAttribute('aria-label') === i18next.t(key))!
      .click()
  })
  /** 站内返回并等 history.back() 的异步 popstate 落地, 避免串到下一条用例 */
  const goBack = async (hash: string) => {
    fireEvent.click(await button('back'))
    await waitFor(() => expect(decodeURIComponent(window.location.hash)).toBe(hash), SLOW)
    await waitFor(() => expect(rail()).not.toBeNull())
  }

  it('课表管理 → 导入: 子页可见, 返回恢复双栏', async () => {
    render(<App />)
    railTo('tab_manage')
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(i18next.t('manage_import')) }, SLOW))
    expect(await heading('import_title')).toBeTruthy()
    expect(rail()).toBeNull()
    expect(bottomBars()).toHaveLength(0)
    await goBack('#/管理')
    expect(await heading('tab_manage')).toBeTruthy()
  })

  it('左栏课表 → 导入 (rail 停在课表管理): 显示的是课表栏的子页', async () => {
    render(<App />)
    railTo('tab_manage')
    await heading('tab_manage')
    fireEvent.click(await button('schedule_empty_import'))
    expect(await heading('import_title')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: i18next.t('tab_manage') })).toBeNull()
    await goBack('#/管理')
    expect(await heading('tab_manage')).toBeTruthy()
    expect(await button('schedule_empty_import')).toBeTruthy()
  })

  it('我的 → 所有课表: 子页可见, 返回恢复双栏', async () => {
    render(<App />)
    railTo('tab_mine')
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(i18next.t('mine_stat_tables')) }, SLOW))
    expect(await screen.findByText(i18next.t('all_tables_new'), {}, SLOW)).toBeTruthy()
    expect(rail()).toBeNull()
    await goBack('#/我的')
    expect(await heading('tab_mine')).toBeTruthy()
  })

  it('跨断点缩放: 正在填写的子页是同一个节点, 内容不丢', async () => {
    render(<App />)
    railTo('tab_manage')
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(i18next.t('manage_import')) }, SLOW))
    await heading('import_title')
    const paste = await screen.findByRole('button', { name: new RegExp(i18next.t('import_paste')) })
    await waitFor(() => expect(paste.hasAttribute('disabled')).toBe(false), SLOW)
    fireEvent.click(paste)
    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: i18next.t('import_paste') })
    fireEvent.change(box, { target: { value: '填到一半' } })
    for (const [width, height] of [[390, 844], [1280, 800]]) {
      act(() => setViewport(width, height))
      expect(screen.getByRole('textbox', { name: i18next.t('import_paste') })).toBe(box)
      expect(box.value).toBe('填到一半')
    }
    await goBack('#/管理')
  })

  it('缩放跨越断点 (无子页): 当前栏视图实例保留', async () => {
    render(<App />)
    railTo('tab_manage')
    const title = await heading('tab_manage')
    act(() => setViewport(390, 844))
    expect(screen.getByRole('heading', { name: i18next.t('tab_manage') })).toBe(title)
    act(() => setViewport(1280, 800))
    expect(screen.getByRole('heading', { name: i18next.t('tab_manage') })).toBe(title)
  })
})
