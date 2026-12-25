import 'fake-indexeddb/auto'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { db } from '../data/db'
import { initI18n } from '../i18n'
import { ImportView } from './ImportView'

beforeAll(() => initI18n('zh-CN'))
afterEach(async () => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); await db.delete(); await db.open() })

it('defaults a missing start date to the local day, not the UTC day', async () => {
  vi.stubEnv('TZ', 'Asia/Shanghai')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-09T00:30:00+08:00'))
  const json = JSON.stringify({ name: '无开学日期', startDate: '', courses: [{ name: '数学', day: 1, startNode: 1, step: 1, startWeek: 1, endWeek: 20, type: 0 }] })
  render(<ImportView onDone={vi.fn()} />)
  await waitFor(() => expect((screen.getByRole('button', { name: '粘贴课表文本' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(screen.getByText('粘贴课表文本'))
  fireEvent.change(screen.getByLabelText('粘贴课表文本'), { target: { value: json } })
  fireEvent.click(screen.getByRole('button', { name: '预览导入' }))
  fireEvent.click(await screen.findByRole('button', { name: '导入为新课表' }))
  const input = within(screen.getByRole('dialog')).getByLabelText('第一周从哪天开始') as HTMLInputElement
  expect(input.value).toBe('2026-11-09')
})
