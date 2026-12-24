import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { db } from '../../data/db'
import { initI18n } from '../../i18n'
import { usePrefsStore } from '../../state/prefsStore'
import { DisplayOptions } from './DisplayOptions'

beforeAll(() => {
  initI18n('zh-CN')
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
beforeEach(async () => { await db.prefs.clear(); await usePrefsStore.getState().load() })
afterEach(cleanup)

describe('显示选项文案', () => {
  it('两栏显示的模式卡与开关不同名', async () => {
    await usePrefsStore.getState().update({ weekTwoColumn: true })
    render(<DisplayOptions section="week" />)
    expect(screen.getAllByText('周视图两栏显示')).toHaveLength(1)
    expect(screen.getByText('分栏方式')).toBeTruthy()
  })

  it('补班日开关与节假日页同名同说明', () => {
    render(<DisplayOptions section="holiday" />)
    expect(screen.getByText('忽略补班日')).toBeTruthy()
    expect(screen.queryByText('补班日不灰显')).toBeNull()
  })
})
