import 'fake-indexeddb/auto'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { db } from '../data/db'
import { initI18n } from '../i18n'
import { ScheduleView } from './ScheduleView'

beforeAll(() => {
  initI18n('zh-CN')
  if (!('ResizeObserver' in window)) {
    // @ts-expect-error 测试替身
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  }
})
afterEach(async () => { cleanup(); await db.delete(); await db.open() })

async function renderEndedSemester() {
  await db.timetables.add({
    id: 1, name: '课表A', isDefault: 1, periodTableId: null,
    timeJson: JSON.stringify([{ node: 1, start: '08:00', end: '08:45' }]),
    smartConfigJson: '', startDate: '2020-01-06', nodeCount: 1, maxWeek: 20, createdAt: 0,
  })
  render(<ScheduleView />)
}

it('opens the week jump menu after the semester has ended', async () => {
  await renderEndedSemester()
  fireEvent.click(await screen.findByRole('button', { name: '第 20 周' }))
  expect(await screen.findByText('跳转到周次')).toBeTruthy()
})

it('offers week items as native buttons and closes the menu with Escape', async () => {
  await renderEndedSemester()
  fireEvent.click(await screen.findByRole('button', { name: '第 20 周' }))
  expect((await screen.findByRole('button', { name: '3' })).tagName).toBe('BUTTON')
  fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByText('跳转到周次')).toBeNull())
})

it('lists tables in the switcher as native buttons', async () => {
  await renderEndedSemester()
  fireEvent.click(await screen.findByTitle('切换课表'))
  expect((await screen.findByRole('button', { name: '课表A' })).tagName).toBe('BUTTON')
})
