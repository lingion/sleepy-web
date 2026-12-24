import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { initI18n, i18next } from '../../i18n'
import { DEFAULT_REMINDER_PREFS, useReminderStore } from '../../state/reminderStore'
import { ReminderPage } from './ReminderPage'

beforeAll(() => {
  initI18n('zh-CN')
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

beforeEach(() => {
  localStorage.clear()
  useReminderStore.setState({
    prefs: { ...DEFAULT_REMINDER_PREFS, masterEnabled: true, beforeClassEnabled: true, bannerEnabled: false, fluidEnabled: true },
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function stubNotification(permission: NotificationPermission, result: NotificationPermission) {
  const requestPermission = vi.fn().mockResolvedValue(result)
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission, requestPermission }))
  return requestPermission
}

describe('ReminderPage 通知权限', () => {
  it('测试按钮遇到权限被拒时不关闭提醒总开关', async () => {
    const requestPermission = stubNotification('default', 'denied')
    render(<ReminderPage onBack={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: i18next.t('reminder_fluid_test_button') }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(i18next.t('reminder_web_notify_denied')))
    expect(requestPermission).toHaveBeenCalled()
    expect(useReminderStore.getState().prefs.masterEnabled).toBe(true)
  })

  it.each(['granted', 'denied'] as const)('权限已是 %s 时不再显示授权按钮, 可靠性区只列通知权限', (permission) => {
    stubNotification(permission, permission)
    render(<ReminderPage onBack={() => {}} />)
    expect(screen.queryByRole('button', { name: i18next.t('reminder_web_notify_allow') })).toBeNull()
    expect(screen.queryByRole('button', { name: i18next.t('reminder_fluid_go_to_settings') })).toBeNull()
    expect(screen.queryByText(i18next.t('reminder_reliability_exact_alarm', { v1: i18next.t('reminder_reliability_not_applicable') }))).toBeNull()
  })

  it('权限未决定时给出授权按钮', () => {
    stubNotification('default', 'granted')
    render(<ReminderPage onBack={() => {}} />)
    expect(screen.getByRole('button', { name: i18next.t('reminder_web_notify_allow') })).toBeTruthy()
  })

  it('提醒课表在本页折叠展开, 不跳子页', async () => {
    stubNotification('granted', 'granted')
    render(<ReminderPage onBack={() => {}} />)
    const header = screen.getByRole('button', { name: i18next.t('settings_table_reminder_scope') })
    expect(header.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(header)
    expect(header.getAttribute('aria-expanded')).toBe('true')
    await waitFor(() => expect(screen.getByText(i18next.t('table_reminder_subtitle'))).toBeTruthy())
  })
})
