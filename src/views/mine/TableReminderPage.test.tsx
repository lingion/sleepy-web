/**
 * TableReminderPage — 保存失败的提示使用错误色, 且下一次操作时清除。
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { i18next, initI18n } from '../../i18n'
import { db } from '../../data/db'
import { setTableReminderEnabled } from '../../data/repository'
import { TableReminderPage } from './TableReminderPage'

vi.mock('../../data/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/repository')>()),
  setTableReminderEnabled: vi.fn(),
}))

beforeAll(() => initI18n('zh-CN'))
afterEach(async () => {
  cleanup()
  await db.timetables.clear()
})

describe('TableReminderPage 错误提示', () => {
  it('失败后再次切换成功, 旧错误消失', async () => {
    await db.timetables.add({ id: 1, name: '课表甲', reminderEnabled: 1 } as Parameters<typeof db.timetables.add>[0])
    vi.mocked(setTableReminderEnabled).mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined as never)
    render(<TableReminderPage onBack={() => {}} />)
    const toggle = await screen.findByRole('switch')
    fireEvent.click(toggle)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(i18next.t('table_reminder_save_failed'))
    expect(alert.getAttribute('style')).toContain('var(--md-error)')
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})
