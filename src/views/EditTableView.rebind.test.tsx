import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { db } from '../data/db'
import { initI18n } from '../i18n'
import { EditTableView } from './EditTableView'

const clocks = (start: string, end: string) => JSON.stringify([{ node: 1, start, end }])
const table = { isDefault: 0, startDate: '2026-09-07', maxWeek: 20, nodeCount: 1, smartConfigJson: '', createdAt: 0 }

beforeAll(() => initI18n('zh-CN'))
beforeEach(async () => {
  await db.periodTables.bulkPut([
    { id: 2, name: '下午作息', nodesPerDay: 1, timeJson: clocks('14:00', '14:30'), smartConfigJson: '', createdAt: 0, updatedAt: 0 },
    { id: 3, name: '晚间作息', nodesPerDay: 1, timeJson: clocks('19:00', '19:30'), smartConfigJson: '', createdAt: 0, updatedAt: 0 },
  ])
  await db.timetables.bulkPut([
    { ...table, id: 1, name: '本表', isDefault: 1, periodTableId: 2, timeJson: clocks('14:00', '14:30') },
    { ...table, id: 2, name: '他表', periodTableId: 3, timeJson: clocks('19:00', '19:30') },
  ])
})
afterEach(async () => { cleanup(); await db.delete(); await db.open() })

async function rebindAndEdit(onSaved: () => void) {
  render(<EditTableView tableId={1} onBack={() => {}} onSaved={onSaved} onDeleted={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /^作息表.*节/ }))
  fireEvent.click(screen.getByRole('button', { name: '作息表' }))
  fireEvent.click(screen.getByRole('button', { name: /晚间作息/ }))
  fireEvent.click(screen.getByRole('button', { name: '手动模式' }))
  fireEvent.change(await screen.findByDisplayValue('19:00'), { target: { value: '18:50' } })
  fireEvent.click(screen.getByRole('button', { name: /保存/ }))
  const confirm = await screen.findByRole('dialog')
  fireEvent.click(within(confirm).getByRole('button', { name: '确认保存' }))
}

describe('换绑同时改节次', () => {
  it('目标作息表另有课表使用时先问, 选定前不改库', async () => {
    const onSaved = vi.fn()
    await rebindAndEdit(onSaved)
    await screen.findByRole('button', { name: /同步/ })
    expect((await db.periodTables.get(3))?.timeJson).toBe(clocks('19:00', '19:30'))
    expect((await db.timetables.get(1))?.periodTableId).toBe(2)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('选同步后换绑并写回目标作息表与绑定课表', async () => {
    const onSaved = vi.fn()
    await rebindAndEdit(onSaved)
    fireEvent.click(await screen.findByRole('button', { name: /同步/ }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect((await db.timetables.get(1))?.periodTableId).toBe(3)
    expect((await db.periodTables.get(3))?.timeJson).toContain('18:50')
    expect((await db.timetables.get(2))?.timeJson).toContain('18:50')
  })
})
