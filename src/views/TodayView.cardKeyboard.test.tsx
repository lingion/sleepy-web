import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { initI18n } from '../i18n'
import type { Course } from '../data/types'
import { TodayCourseCard } from './TodayView'

const COURSE = {
  id: 1, groupId: 'g', courseName: '高等数学', teacher: '张三', room: 'A101', alias: '',
  day: 3, startNode: 1, step: 2, ownTime: false, startTime: '', endTime: '', color: '#4085F2', colorMode: 0,
} as unknown as Course

beforeAll(() => {
  initI18n('zh-CN')
  window.matchMedia ??= (q: string) => ({
    matches: false, media: q, onchange: null,
    addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })
})
afterEach(cleanup)

it('opens a today course card from the keyboard', () => {
  const onClick = vi.fn()
  render(<TodayCourseCard course={COURSE} groupRows={[COURSE]} onClick={onClick} />)
  const card = screen.getByRole('button', { name: /高等数学/ })
  expect(card.tabIndex).toBe(0)
  fireEvent.keyDown(card, { key: 'Enter' })
  fireEvent.keyDown(card, { key: ' ' })
  expect(onClick).toHaveBeenCalledTimes(2)
})
