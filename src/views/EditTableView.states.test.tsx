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

describe('总周数校验', () => {
  it.each(['', '0', '100000'])('输入「%s」时行内提示并阻止保存', async (value) => {
    await seed()
    const onSaved = vi.fn()
    render(<EditTableView tableId={1} onBack={() => {}} onSaved={onSaved} onDeleted={() => {}} />)
    const input = await screen.findByDisplayValue('20')
    fireEvent.change(input, { target: { value } })
    expect(screen.getByRole('alert').textContent).toBe('总周数须为 1 到 60 的整数')
    const save = screen.getByRole('button', { name: /保存/ }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.click(save)
    expect((await db.timetables.get(1))?.maxWeek).toBe(20)
    expect(onSaved).not.toHaveBeenCalled()
  })
})
