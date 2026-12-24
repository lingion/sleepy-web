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
})
