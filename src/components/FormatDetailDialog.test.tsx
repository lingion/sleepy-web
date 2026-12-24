/**
 * FormatDetailDialog 渲染契约 — 验证 i18next 真的能把 @ 前缀 string-array 取出来,
 * 以及"纯文本独有 AI Prompt 区"这条 Android 分支在 web 上成立。
 */

import 'fake-indexeddb/auto'
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react'
import { FormatDetailDialog } from './FormatDetailDialog'
import { SUPPORTED_LANGS, i18next, initI18n, type Lang } from '../i18n'
import { parseSchedule } from '../domain/import/scheduleParser'

beforeAll(() => {
  initI18n('zh-CN')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('FormatDetailDialog', () => {
  it('ICS: 标题 + 识别要求逐条渲染 + 示例已还原换行', () => {
    render(<FormatDetailDialog format="ICS" onDismiss={() => {}} />)

    expect(screen.getByRole('dialog', { name: 'ICS 日历' })).toBeTruthy()
    expect(screen.getByText('识别要求')).toBeTruthy()
    // @format_ics_spec 第一条 (returnObjects 取数组成功才会出现独立 li)
    expect(screen.getByText(/文本必须以 BEGIN:VCALENDAR 开头/)).toBeTruthy()
    expect(screen.getByText('示例')).toBeTruthy()
    expect(screen.getByText(/BEGIN:VEVENT/).textContent).toContain('\n')
    expect(screen.queryByText('复制 Prompt')).toBeNull()
  })

  it('纯文本: 额外渲染 AI 截图转换区与复制按钮', () => {
    render(<FormatDetailDialog format="PLAIN" onDismiss={() => {}} />)

    expect(screen.getByText('让 AI 帮你转换截图（Sleepy 原生格式）')).toBeTruthy()
    expect(screen.getByText(/把下面的 Prompt 复制给豆包/)).toBeTruthy()
    expect(screen.getByText('复制 Prompt')).toBeTruthy()
  })

  it('复制按钮写入剪贴板并回弹"已复制"', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

    render(<FormatDetailDialog format="PLAIN" onDismiss={() => {}} />)
    await act(async () => {
      fireEvent.click(screen.getByText('复制 Prompt'))
    })

    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = writeText.mock.calls[0][0] as string
    expect(copied).toContain('#sleepy-v1')
    expect(copied).toContain('\n')
    expect(screen.getByText('已复制')).toBeTruthy()
  })

  it('遮罩点击与"知道了"都关闭', () => {
    const onDismiss = vi.fn()
    const { unmount } = render(<FormatDetailDialog format="CSV" onDismiss={onDismiss} />)
    fireEvent.click(screen.getByText('知道了'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    unmount()

    const second = vi.fn()
    render(<FormatDetailDialog format="CSV" onDismiss={second} />)
    fireEvent.click(screen.getByRole('dialog').parentElement as HTMLElement)
    expect(second).toHaveBeenCalledTimes(1)
  })
})

it('剪贴板拒绝时保留复制按钮并显示失败', async () => {
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn(async()=>{throw Error('denied')})}})
  render(<FormatDetailDialog format="PLAIN" onDismiss={()=>{}} />)
  await act(async()=>{fireEvent.click(screen.getByText('复制 Prompt'))})
  expect(screen.queryByText('已复制')).toBeNull()
  expect(screen.getByRole('alert').textContent).toContain('复制失败')
})

describe('AI 提示词 — 用户实际复制到的文字', () => {
  const PHRASE: Record<Lang, string> = {
    'zh-CN': '把接下来发给你的课表',
    'zh-TW': '把接下來傳給你的課表',
    en: 'convert the timetable I send next',
    'en-GB': 'convert the timetable I send next',
    ja: 'これから送る時間割',
    es: 'convierte el horario que te enviaré',
  }

  afterEach(() => initI18n('zh-CN'))

  it.each(SUPPORTED_LANGS)('%s: 展示与复制相同, 且示例可完整导入', async (lang) => {
    initI18n(lang)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { container } = render(<FormatDetailDialog format="PLAIN" onDismiss={() => {}} />)
    await act(async () => {
      fireEvent.click(screen.getByText(i18next.t('copy_prompt')))
    })
    const copied = writeText.mock.calls[0][0] as string

    expect([...container.querySelectorAll('pre')].at(-1)?.textContent).toBe(copied)
    expect(copied).not.toMatch(/&(lt|gt|amp);/)
    expect(copied).not.toMatch(/\\[nt]/)
    expect(copied).toContain('\\|')
    expect(copied).toContain(PHRASE[lang])

    const parsed = parseSchedule(copied.slice(copied.lastIndexOf('#sleepy-v1')), 1)
    if (!parsed.ok) throw parsed.error
    const { courses, droppedLines, warnings } = parsed.value
    expect(courses).toHaveLength(6)
    expect(droppedLines).toEqual([])
    expect(warnings).toEqual([])
    expect(courses[3].selectedWeeks).toBe('3,5,7,8,9,12')
  })
})
