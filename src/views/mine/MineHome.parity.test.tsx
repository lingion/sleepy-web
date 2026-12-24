import 'fake-indexeddb/auto'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { initI18n } from '../../i18n'
import { MineHome } from './MineHome'

vi.mock('../../domain/update/updateChecker', () => ({
  maybeCheckOnStart: vi.fn().mockResolvedValue(null),
  getCachedUpdate: () => null,
}))

beforeAll(() => initI18n('zh-CN'))
afterEach(cleanup)

function callbacks() {
  return {
    onOpenGeneral: vi.fn(), onOpenHoliday: vi.fn(), onOpenBackup: vi.fn(), onOpenWidgets: vi.fn(),
    onOpenAppearance: vi.fn(), onOpenScheduleDisplay: vi.fn(), onOpenAllTables: vi.fn(),
    onOpenPeriodTables: vi.fn(), onOpenAbout: vi.fn(), onOpenReminder: vi.fn(), onOpenCourseList: vi.fn(),
  }
}

/** 行内摘要跟在名称后, 取名称节点比较 */
const labelOf = (button: HTMLElement) => button.querySelector('.mine-home-item-label')!.textContent
const row = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}`) })

it('按 Android 顺序显示三个分组标题、四张独立设置卡和八个入口', () => {
  render(<MineHome {...callbacks()} />)
  expect(screen.getAllByRole('heading').map(el => el.textContent)).toEqual(['我的', '外观与显示', '提醒与日程', '通用与数据'])
  const groups = screen.getAllByRole('group')
  expect(groups.map(group => within(group).getAllByRole('button').map(labelOf))).toEqual([
    ['外观与主题', '课表设置'],
    ['提醒', '节假日与调休', '小组件'],
    ['通用', '备份与恢复'],
    ['关于'],
  ])
  const nodes = [screen.getByRole('heading', { name: '外观与显示' }), groups[0],
    screen.getByRole('heading', { name: '提醒与日程' }), groups[1],
    screen.getByRole('heading', { name: '通用与数据' }), groups[2], groups[3]]
  for (let i = 1; i < nodes.length; i++) {
    expect(nodes[i - 1].compareDocumentPosition(nodes[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
  for (const button of screen.getAllByRole('button')) expect(button.hasAttribute('data-glass-plain')).toBe(true)
  expect(row('节假日与调休').querySelector('[data-icon="DateRange"]')).toBeTruthy()
  expect(row('小组件').querySelector('[data-icon="Widgets"]')).toBeTruthy()
  expect(row('备份与恢复').querySelector('[data-icon="SaveAlt"]')).toBeTruthy()
  expect(row('提醒').querySelector('.mine-home-item-detail')!.textContent).toMatch(/^已(开启|关闭)$/)
  expect(row('通用').querySelector('.mine-home-item-detail')!.textContent).toBe('简体中文')
  expect(row('关于').querySelector('.mine-home-item-detail')!.textContent).toMatch(/^v\d/)
})

it('八个设置入口和三个统计格各自保留原导航', () => {
  const props = callbacks()
  render(<MineHome {...props} />)
  for (const [label, callback] of [
    ['外观与主题', props.onOpenAppearance], ['课表设置', props.onOpenScheduleDisplay],
    ['提醒', props.onOpenReminder], ['节假日与调休', props.onOpenHoliday],
    ['小组件', props.onOpenWidgets], ['通用', props.onOpenGeneral],
    ['备份与恢复', props.onOpenBackup], ['关于', props.onOpenAbout],
  ] as const) {
    fireEvent.click(row(label))
    expect(callback).toHaveBeenCalledTimes(1)
  }
  const stats = screen.getByRole('region', { name: '管理你的课表与设置' })
  within(stats).getAllByRole('button').forEach(button => fireEvent.click(button))
  expect(props.onOpenAllTables).toHaveBeenCalledTimes(1)
  expect(props.onOpenCourseList).toHaveBeenCalledTimes(1)
  expect(props.onOpenPeriodTables).toHaveBeenCalledTimes(1)
})
