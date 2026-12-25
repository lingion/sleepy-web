import 'fake-indexeddb/auto'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { db } from '../data/db'
import { initI18n } from '../i18n'
import { ImportView } from './ImportView'

beforeAll(() => initI18n('zh-CN'))
afterEach(async () => { cleanup(); Reflect.deleteProperty(window.navigator, 'clipboard'); await db.delete(); await db.open() })

const enabled = (name: RegExp | string) =>
  waitFor(() => expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(false))

it('new-table mode offers the AI prompt and a blank timetable between paste and file import', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })
  const onCreateBlank = vi.fn()
  render(<ImportView onDone={vi.fn()} onCreateBlank={onCreateBlank} />)
  await enabled('新建空白课表')

  const order = [/^粘贴课表文本/, /^AI 截图转换/, /^新建空白课表/, /^从文件导入/].map(name => screen.getByRole('button', { name }))
  const all = screen.getAllByRole('button')
  const positions = order.map(button => all.indexOf(button))
  expect(positions).toEqual([...positions].sort((a, b) => a - b))

  fireEvent.click(screen.getByRole('button', { name: /^AI 截图转换/ }))
  expect((await screen.findByRole('status')).textContent).toContain('提示词已复制')
  expect(writeText.mock.calls[0][0]).toContain('sleepy')

  fireEvent.click(screen.getByRole('button', { name: '新建空白课表' }))
  expect(onCreateBlank).toHaveBeenCalledTimes(1)
})
