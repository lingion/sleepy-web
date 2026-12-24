import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

describe('库里已超过上限的总周数', () => {
  it('原值保留时可以改名保存, 再调大仍被拦下', async () => {
    await seed()
    await db.timetables.update(1, { maxWeek: 64 })
    const onSaved = vi.fn()
    render(<EditTableView tableId={1} onBack={() => {}} onSaved={onSaved} onDeleted={() => {}} />)
    const input = await screen.findByDisplayValue('64')
    fireEvent.change(input, { target: { value: '65' } })
    expect(screen.getByRole('alert').textContent).toBe('总周数须为 1 到 64 的整数')
    fireEvent.change(input, { target: { value: '64' } })
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.change(screen.getByDisplayValue('学期课表'), { target: { value: '新名字' } })
    fireEvent.click(screen.getByRole('button', { name: /保存/ }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(await db.timetables.get(1)).toMatchObject({ name: '新名字', maxWeek: 64 })
  })
})

describe('保存失败与保存中', () => {
  it('写库失败时提示并保留草稿, 保存中按钮禁用', async () => {
    await seed()
    const onSaved = vi.fn()
    render(<EditTableView tableId={1} onBack={() => {}} onSaved={onSaved} onDeleted={() => {}} />)
    fireEvent.change(await screen.findByDisplayValue('学期课表'), { target: { value: '新名字' } })
    let fail!: (reason: Error) => void
    const put = vi.spyOn(db.timetables, 'put').mockImplementation((() => new Promise((_, reject) => { fail = reject })) as never)
    const save = screen.getByRole('button', { name: /保存/ }) as HTMLButtonElement
    fireEvent.click(save)
    await waitFor(() => expect(save.disabled).toBe(true))
    await waitFor(() => expect(put).toHaveBeenCalled())
    fail(new Error('quota'))
    await screen.findByText('保存失败，请重试')
    put.mockRestore()
    expect(screen.getByDisplayValue('新名字')).toBeTruthy()
    expect(save.disabled).toBe(false)
    expect(onSaved).not.toHaveBeenCalled()
  })
})

describe('未保存草稿的返回确认', () => {
  async function renderSeeded() {
    await seed()
    const onBack = vi.fn()
    render(<EditTableView tableId={1} onBack={onBack} onSaved={() => {}} onDeleted={() => {}} />)
    await screen.findByDisplayValue('学期课表')
    return onBack
  }

  it('没有改动直接返回', async () => {
    const onBack = await renderSeeded()
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(onBack).toHaveBeenCalled()
  })

  it('改过名称后顶栏返回与浏览器返回都先确认', async () => {
    const onBack = await renderSeeded()
    fireEvent.change(screen.getByDisplayValue('学期课表'), { target: { value: '新名字' } })
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.popState(window)
    fireEvent.click(await screen.findByRole('button', { name: '放弃修改' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
