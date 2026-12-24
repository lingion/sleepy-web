import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { initI18n } from '../i18n'
import { TabletNavRail } from './TabletNavRail'

beforeAll(() => initI18n('en'))
afterAll(() => { cleanup(); initI18n('zh-CN') })

it('translates the rail labels', () => {
  render(<TabletNavRail current="manage" labels={{ today: 'Today', manage: 'Manage', mine: 'Mine' }} onSelect={vi.fn()} />)
  expect(screen.getByRole('complementary', { name: 'Navigation' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Timetable · Manage' })).toBeTruthy()
})
