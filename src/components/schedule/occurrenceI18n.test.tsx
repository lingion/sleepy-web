import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import i18next from 'i18next'
import { OccurrenceEditor } from './useOccurrenceActions'
import { initI18n } from '../../i18n'
import type { Course, Table } from '../../data/types'

beforeAll(() => initI18n('en'))
afterAll(async () => { cleanup(); await i18next.changeLanguage('zh-CN') })

it('shows the single-class editor in the current language', () => {
  const course = { courseName: 'Math', room: 'A', startNode: 1, step: 1, ownTime: true, isIrregularTime: true, isIrregularNode: false, startTime: '08:00', endTime: '08:45' } as Course
  const timeJson = JSON.stringify([{ node: 1, start: '08:00', end: '08:45' }])
  render(<OccurrenceEditor startInEdit
    occurrence={{ course, sourceDate: '2026-09-07', displayDate: '2026-09-07' }}
    table={{ startDate: '2026-09-07', maxWeek: 20, timeJson } as Table}
    onDismiss={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()} />)
  expect(document.body.textContent).toContain('Save this class')
  expect(document.body.textContent).not.toMatch(/[\u4e00-\u9fff]/)
})
