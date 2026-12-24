import 'fake-indexeddb/auto'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { db } from '../data/db'
import type { Course } from '../data/types'
import { initI18n } from '../i18n'
import { ScheduleView } from './ScheduleView'

beforeAll(() => {
  initI18n('zh-CN')
  if (!('ResizeObserver' in window)) {
    // @ts-expect-error 测试替身
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  }
})
afterEach(async () => { cleanup(); vi.useRealTimers(); await db.delete(); await db.open() })

it('shows the class time in the detail sheet opened from the schedule', async () => {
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
  render(<ScheduleView />)
  fireEvent.click(await screen.findByRole('button', { name: /高等数学/ }))
  expect(within(await screen.findByRole('dialog')).getByText('08:00-08:45')).toBeTruthy()
})
