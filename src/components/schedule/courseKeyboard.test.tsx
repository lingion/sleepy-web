import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CourseOverlayCard } from './CardsGridView'
import { LessonRow } from './FullWeekView'
import { initI18n } from '../../i18n'
import { usePrefsStore } from '../../state/prefsStore'
import type { Course } from '../../data/types'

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

it.each([
  ['grid card', (onClick: () => void) =>
    <CourseOverlayCard course={COURSE} groupRows={[COURSE]} isGrey={false} scale={1} cornerRatio={1} onClick={onClick} x={0} y={0} w={60} h={80} />],
  ['week row', (onClick: () => void) =>
    <LessonRow course={COURSE} displayMode="node" timeJson="" scale={1} cornerRatio={1} groupRows={[COURSE]} useAlias={false} onClick={onClick} />],
])('%s opens from the keyboard and names itself', (_, view) => {
  const onClick = vi.fn()
  render(view(onClick))
  const button = screen.getByRole('button', { name: /高等数学.*1-2节/ })
  expect(button.tabIndex).toBe(0)
  fireEvent.keyDown(button, { key: 'Enter' })
  fireEvent.keyDown(button, { key: ' ' })
  expect(onClick).toHaveBeenCalledTimes(2)
})

it('strikes through holiday courses only when the preference asks for it', () => {
  const struck = (holidayStyle: 'grey' | 'strikethrough') => {
    usePrefsStore.setState({ prefs: { ...usePrefsStore.getState().prefs, holidayStyle } })
    const { container } = render(<LessonRow course={COURSE} displayMode="node" timeJson="" isGrey scale={1} cornerRatio={1} groupRows={[COURSE]} useAlias={false} />)
    const value = container.innerHTML.includes('line-through')
    cleanup()
    return value
  }
  expect(struck('grey')).toBe(false)
  expect(struck('strikethrough')).toBe(true)
})
