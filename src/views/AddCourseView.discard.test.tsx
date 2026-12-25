import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { db } from '../data/db'
import { initI18n } from '../i18n'
import { AddCourseView } from './AddCourseView'

beforeAll(() => initI18n('zh-CN'))
beforeEach(async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  await db.timetables.put({ id: 1, name: '当前表', isDefault: 1, startDate: '2026-09-07', maxWeek: 20, nodeCount: 1, timeJson: JSON.stringify([{ node: 1, start: '08:00', end: '08:45' }]), smartConfigJson: '', createdAt: 0 })
})
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await db.delete(); await db.open() })

describe('添加课程页的返回确认', () => {
  it('空白草稿直接返回', () => {
    const onBack = vi.fn()
    render(<AddCourseView onBack={onBack} onSaved={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(onBack).toHaveBeenCalled()
  })

  it('填过课程名后返回先确认, 放弃后才离开', async () => {
    const onBack = vi.fn()
    render(<AddCourseView onBack={onBack} onSaved={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^课程名/), { target: { value: '数学' } })
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(onBack).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: '放弃修改' }))
    expect(onBack).toHaveBeenCalled()
  })
})
