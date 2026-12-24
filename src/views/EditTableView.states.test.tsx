import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { db } from '../data/db'
import { initI18n } from '../i18n'
import { EditTableView } from './EditTableView'

beforeAll(() => initI18n('zh-CN'))
afterEach(async () => { cleanup(); await db.delete(); await db.open() })

async function seed() {
  await db.timetables.put({ id: 1, name: '学期课表', isDefault: 1, startDate: '2026-09-07', maxWeek: 20, nodeCount: 1, smartConfigJson: '', timeJson: '[{"node":1,"start":"08:00","end":"08:45"}]', createdAt: 0 })
}

describe('编辑课表页的加载与未找到状态', () => {
  it('课表不存在时仍有顶栏, 可以返回', async () => {
    await seed()
    const onBack = vi.fn()
    render(<EditTableView tableId={99} onBack={onBack} onSaved={() => {}} onDeleted={() => {}} />)
    await screen.findByText('课表数据未找到')
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(onBack).toHaveBeenCalled()
  })

  it('加载中显示文字与返回按钮', () => {
    render(<EditTableView tableId={1} onBack={() => {}} onSaved={() => {}} onDeleted={() => {}} />)
    expect(screen.getByText('加载中…')).toBeTruthy()
    expect(screen.getByRole('button', { name: '返回' })).toBeTruthy()
  })
})
