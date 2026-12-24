/**
 * 备份导入直接写 Dexie 与 localStorage, 绕过了各 store 的内存镜像。
 * 不重读的话, 下一次改设置会拿导入前的内存值整组写回, 盖掉刚恢复的内容。
 */

import { reloadHolidayLocalState } from './holidayStore'
import { usePrefsStore } from './prefsStore'
import { loadReminderPrefs, useReminderStore } from './reminderStore'

export async function reloadAfterImport(): Promise<void> {
  useReminderStore.setState({ prefs: loadReminderPrefs() })
  reloadHolidayLocalState()
  await usePrefsStore.getState().load()
}
