import 'fake-indexeddb/auto'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { db } from '../data/db'
import { initI18n } from '../i18n'
import { ImportView } from './ImportView'

beforeAll(() => initI18n('zh-CN'))
afterEach(async () => { cleanup(); await db.delete(); await db.open() })

// GBK 编码的 "课程名,星期,节次,周次 / 高等数学,1,1-2,1-16"
const GBK_CSV = new Uint8Array([191,206,179,204,195,251,44,208,199,198,218,44,189,218,180,206,44,214,220,180,206,10,184,223,181,200,202,253,209,167,44,49,44,49,45,50,44,49,45,49,54,10])

it('imports a GBK encoded CSV file', async () => {
  const { container } = render(<ImportView onDone={vi.fn()} />)
  await waitFor(() => expect((screen.getByRole('button', { name: '从文件导入' }) as HTMLButtonElement).disabled).toBe(false))
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
  fireEvent.change(input, { target: { files: [new File([GBK_CSV], '课表.csv', { type: 'text/csv' })] } })
  fireEvent.click(await screen.findByRole('button', { name: '导入为新课表' }))
  fireEvent.click(screen.getByRole('button', { name: '确认导入' }))
  await waitFor(async () => expect((await db.courses.toArray()).map(c => c.courseName)).toEqual(['高等数学']))
})
