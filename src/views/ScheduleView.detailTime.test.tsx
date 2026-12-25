import 'fake-indexeddb/auto'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { db } from '../data/db'
import type { Course } from '../data/types'
import { initI18n } from '../i18n'
import { useHolidayStore } from '../state/holidayStore'
// 预先载入弹层模块, 避免首次按需转换耗尽 findByRole 的等待时间
import '../components/CourseDetailSheet'
import { ScheduleView } from './ScheduleView'

beforeAll(() => {
  initI18n('zh-CN')
  // jsdom 没有 matchMedia, 课程卡判断深浅色时要用
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  if (!('ResizeObserver' in window)) {
    // @ts-expect-error 测试替身
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  }
})
afterEach(async () => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); await db.delete(); await db.open() })

it('shows the class time in the detail sheet opened from the schedule', async () => {
  // jsdom 没有布局, 宽度恒为 0 时周轨道不会渲染
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(402)
  vi.spyOn(useHolidayStore.getState(), 'load').mockResolvedValue(undefined)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-10T12:00:00'))
  await db.timetables.add({
    id: 1, name: '课表A', isDefault: 1, periodTableId: null,
    timeJson: JSON.stringify([{ node: 1, start: '08:00', end: '08:45' }]),
    smartConfigJson: '', startDate: '2026-09-07', nodeCount: 1, maxWeek: 20, createdAt: 0,
  })
  await db.courses.add({
    id: 1, tableId: 1, groupId: 'g', courseName: '高等数学', teacher: '', room: '', note: '', alias: '', day: 2,
    startNode: 1, step: 1, startWeek: 1, endWeek: 20, type: 0, color: '', colorMode: 0, ownTime: false,
    isIrregularTime: false, isIrregularNode: false, startTime: '', endTime: '', credit: 0, level: 0,
  } as Course)
  const { container } = render(<ScheduleView />)
  // 轨道同时渲染前后三周且每周都有这门课, 只在当前周 (未设 inert 的那一页) 内查找
  const card = await waitFor(() => {
    const current = container.querySelector<HTMLElement>('[data-schedule-week]:not([inert])')
    expect(current).not.toBeNull()
    return within(current!).getByRole('button', { name: /高等数学/ })
  })
  fireEvent.click(card)
  expect(within(await screen.findByRole('dialog')).getByText('08:00-08:45')).toBeTruthy()
})
