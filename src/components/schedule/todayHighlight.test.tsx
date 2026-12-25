import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { CardsGridView, localizedDay } from './CardsGridView'
import { usePrefsStore } from '../../state/prefsStore'
import { DEFAULT_TIME_JSON } from '../../domain/timeTable'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

it('falls back to the default language when i18n is not initialized', () => {
  expect(localizedDay(1, undefined)).toBe('周一')
})

it('moves the today highlight when the day key changes', () => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const view = (todayKey: string) =>
    <CardsGridView courses={[]} timeJson={DEFAULT_TIME_JSON} startDate="2026-10-12" currentWeek={1} containerWidth={800} todayKey={todayKey} />
  const head = (day: number) => document.querySelector<HTMLElement>(`[data-day-header="${day}"]`)!.style.background

  vi.setSystemTime(new Date(2026, 9, 12, 23, 59))
  const { rerender } = render(view(new Date().toDateString()))
  expect(head(1)).toContain('primary-container')

  vi.setSystemTime(new Date(2026, 9, 13, 0, 1))
  rerender(view(new Date().toDateString()))
  expect(head(1)).not.toContain('primary-container')
  expect(head(2)).toContain('primary-container')
})

it('cancels the browser zoom for ctrl wheel over the grid', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  usePrefsStore.setState({ prefs: { ...usePrefsStore.getState().prefs, gridPinchZoom: true }, update: async () => {} })
  const { container } = render(<CardsGridView courses={[]} timeJson={DEFAULT_TIME_JSON} startDate="" currentWeek={1} containerWidth={800} />)
  const wheel = new WheelEvent('wheel', { ctrlKey: true, deltaY: 40, bubbles: true, cancelable: true })
  container.firstElementChild!.dispatchEvent(wheel)
  expect(wheel.defaultPrevented).toBe(true)
})
