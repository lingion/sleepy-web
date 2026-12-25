import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { db } from '../../data/db'
import { exportBackup, EXPORTABLE_MODULES } from '../../domain/migration/backupExecutor'
import { initI18n } from '../../i18n'
import { usePrefsStore } from '../../state/prefsStore'
import { useReminderStore } from '../../state/reminderStore'
import { GeneralSettingsPage } from './GeneralSettingsPage'

beforeAll(() => {
  initI18n('zh-CN')
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})
beforeEach(async () => {
  localStorage.clear()
  await db.prefs.clear()
  useReminderStore.getState().reset()
  await usePrefsStore.getState().load()
})
afterEach(cleanup)

async function chooseBackup(bytes: Uint8Array) {
  const { container } = render(<GeneralSettingsPage onBack={() => {}} backupOnly />)
  const file = { arrayBuffer: () => Promise.resolve(bytes.slice().buffer) }
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } })
  await screen.findByRole('button', { name: '覆盖导入' })
}

describe('备份导入确认', () => {
  it('覆盖导入用危险色, 合并导入是主按钮', async () => {
    const { bytes } = await exportBackup(EXPORTABLE_MODULES)
    await chooseBackup(bytes)
    expect(screen.getByRole('button', { name: '覆盖导入' }).style.background).toBe('var(--md-error-container)')
    expect(screen.getByRole('button', { name: '合并导入' }).style.background).toBe('var(--md-primary)')
  })

  it('导入后重读偏好与提醒设置, 之后改设置不会写回旧值', async () => {
    await usePrefsStore.getState().update({ gridScale: 1.2 })
    useReminderStore.getState().update({ beforeClassMinutes: 25 })
    const { bytes } = await exportBackup(EXPORTABLE_MODULES)
    await usePrefsStore.getState().update({ gridScale: 0.8 })
    useReminderStore.getState().update({ beforeClassMinutes: 5 })

    await chooseBackup(bytes)
    fireEvent.click(screen.getByRole('button', { name: '覆盖导入' }))

    await waitFor(() => expect(usePrefsStore.getState().prefs.gridScale).toBe(1.2))
    expect(useReminderStore.getState().prefs.beforeClassMinutes).toBe(25)
    await usePrefsStore.getState().update({ showDate: false })
    useReminderStore.getState().update({ masterEnabled: true })
    await usePrefsStore.getState().load()
    expect(usePrefsStore.getState().prefs.gridScale).toBe(1.2)
    expect(localStorage.getItem('sleepy_before_class_minutes')).toBe('25')
  })
})
