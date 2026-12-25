import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { db } from '../data/db'
import { resolveReminderTableScope } from '../domain/reminders/tableScope'
import { initI18n } from '../i18n'
import { EditTableView } from './EditTableView'

beforeAll(() => initI18n('zh-CN'))
beforeEach(async () => {
  for (const id of [1, 2]) {
    await db.timetables.put({ id, name: `课表${id}`, isDefault: id === 1 ? 1 : 0, reminderEnabled: 1, startDate: '2026-09-07', maxWeek: 20, nodeCount: 1, smartConfigJson: '', timeJson: '[{"node":1,"start":"08:00","end":"08:45"}]', createdAt: 0 })
  }
})
afterEach(async () => { cleanup(); await db.delete(); await db.open() })

const scope = async () => resolveReminderTableScope(await db.timetables.orderBy('id').toArray()).map(t => t.reminderEnabled)

describe('编辑页的每表提醒开关', () => {
  it('显示生效状态, 打开并保存后提醒范围随之改变', async () => {
    const onSaved = vi.fn()
    render(<EditTableView tableId={2} onBack={() => {}} onSaved={onSaved} onDeleted={() => {}} />)
    const toggle = await screen.findByRole('switch')
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'))

    fireEvent.click(toggle)
    fireEvent.click(screen.getByRole('button', { name: /保存/ }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(await scope()).toEqual([1, 1])
  })

  it('未拨动开关时保存不冻结提醒范围', async () => {
    const onSaved = vi.fn()
    render(<EditTableView tableId={2} onBack={() => {}} onSaved={onSaved} onDeleted={() => {}} />)
    await screen.findByRole('switch')

    fireEvent.click(screen.getByRole('button', { name: /保存/ }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect((await db.timetables.toArray()).every(t => t.reminderOverride == null)).toBe(true)
  })
})
