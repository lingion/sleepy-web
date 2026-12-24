import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { db } from './data/db'
import { App } from './App'
import { encodeShareToken } from './domain/share/shareLink'
import { exportSleepyV1RawBody } from './domain/import/sleepyNativeExporter'

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
})

const SAMPLE_COURSES = [
  {
    groupId: 'g1',
    courseName: '临时分享算法课',
    alias: '',
    teacher: '陈老师',
    room: '信息楼302',
    note: '',
    day: 1,
    startNode: 1,
    step: 2,
    startWeek: 1,
    endWeek: 16,
    type: 0,
    color: '#FF6750A4',
    ownTime: false,
    startTime: '',
    endTime: '',
  },
]

afterEach(async () => {
  cleanup()
  window.history.replaceState(null, '', '#/')
  await db.delete()
  await db.open()
})

describe('App temporary share preview (#share=<token>)', () => {
  it('renders temporary shared schedule without writing to IndexedDB and allows saving or exiting', async () => {
    const body = exportSleepyV1RawBody('好友的春季课表', '2026-02-23', 18, 12, '', SAMPLE_COURSES)
    const token = await encodeShareToken(body)
    window.history.replaceState(null, '', `#share=${token}`)

    render(<App />)

    expect(await screen.findByText('好友的春季课表')).toBeTruthy()
    expect(await screen.findByText('临时分享')).toBeTruthy()
    // Zero writes to IndexedDB during temporary preview
    expect(await db.timetables.count()).toBe(0)
    expect(await db.courses.count()).toBe(0)

    // Save into local IndexedDB
    fireEvent.click(screen.getByRole('button', { name: '保存到我的课表' }))
    await waitFor(async () => {
      expect(await db.timetables.count()).toBe(1)
    })
    const saved = await db.timetables.toArray()
    expect(saved[0].name).toBe('好友的春季课表')
    expect(saved[0].isDefault).toBe(1)
    expect(await db.courses.count()).toBe(1)
    expect(decodeURIComponent(window.location.hash)).toBe('#/课表')
  })

  it('shows why saving a shared timetable failed while the preview stays open', async () => {
    const times = '[{"node":1,"start":"08:00","end":"08:45"}]'
    const body = exportSleepyV1RawBody('缺节次时间的课表', '2026-02-23', 18, 12, times, [{ ...SAMPLE_COURSES[0], startNode: 5 }])
    window.history.replaceState(null, '', `#share=${await encodeShareToken(body)}`)
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: '保存到我的课表' }))
    expect(await screen.findByText(/节时间不能为空/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '保存到我的课表' })).toBeTruthy()
    expect(await db.timetables.count()).toBe(0)
  })

  it('shows a clean error card for corrupted share links and exits cleanly', async () => {
    window.history.replaceState(null, '', '#share=corrupted_token_value_1234567890')
    render(<App />)

    expect(await screen.findByText('无法打开分享课表')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '进入我的课表' }))
    await waitFor(() => {
      expect(decodeURIComponent(window.location.hash)).toBe('#/课表')
    })
  })
})
