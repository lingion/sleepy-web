import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { db } from '../../data/db'
import { initI18n } from '../../i18n'
import { AboutPage } from './AboutPage'
import { AllTablesPage } from './AllTablesPage'

beforeAll(() => {
  initI18n('zh-CN')
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
beforeEach(async () => { await db.timetables.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('可点击行的键盘语义', () => {
  it('课表行主体是按钮, 设为当前课表后给出提示', async () => {
    const base = { startDate: '2026-09-07', maxWeek: 20, createdAt: 0, periodTableId: null, timeJson: '' }
    await db.timetables.bulkAdd([
      { ...base, id: 1, name: '课表甲', isDefault: 1 },
      { ...base, id: 2, name: '课表乙', isDefault: 0 },
    ] as unknown as Parameters<typeof db.timetables.bulkAdd>[0])
    render(<AllTablesPage onBack={() => {}} />)
    const row = await screen.findByRole('button', { name: /课表乙/ })
    fireEvent.click(row)
    await waitFor(async () => expect((await db.timetables.get(2))?.isDefault).toBe(1))
    expect((await screen.findByRole('status')).textContent).toBe('已将「课表乙」设为当前课表')
  })

  it('关于页的开源声明行是按钮', () => {
    const open = vi.fn()
    render(<AboutPage onBack={() => {}} onOpenLicense={open} />)
    fireEvent.click(screen.getByRole('button', { name: /开源声明/ }))
    expect(open).toHaveBeenCalledTimes(1)
  })
})
