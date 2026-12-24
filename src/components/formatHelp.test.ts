/**
 * formatHelp 纯逻辑契约测试 — Android ImportSheet.kt FormatDetailDialog 取值/解码基准。
 *
 * 锁两件事:
 *  1) 六种格式的 i18n 键在 6 语言资源里全部真实存在 (spec 必须是非空数组) —
 *     防止"弹窗开了但某语言一片空白"。
 *  2) 提示词与纯文本示例在资源里就是最终文字, 且其中的示例能被真实解析器完整导入。
 */

import { describe, it, expect } from 'vitest'
import { resources, SUPPORTED_LANGS, type Lang } from '../i18n'
import {
  FORMAT_KEYS,
  IMPORT_FORMATS,
  decodeExampleBlock,
  exampleText,
  hasAiPromptSection,
  toSpecItems,
} from './formatHelp'
import { parseSchedule } from '../domain/import/scheduleParser'

function table(lang: Lang): Record<string, unknown> {
  return resources[lang].translation as Record<string, unknown>
}

describe('FORMAT_KEYS — 与 Android 资源键一一对应', () => {
  it('覆盖且只覆盖 Android ImportFormat 六个枚举值', () => {
    expect([...IMPORT_FORMATS].sort()).toEqual(
      ['CSV', 'HTML', 'ICS', 'PLAIN', 'WAKEUP_JSON', 'WAKEUP_SHARE'].sort(),
    )
    expect(Object.keys(FORMAT_KEYS).sort()).toEqual([...IMPORT_FORMATS].sort())
  })

  it.each(SUPPORTED_LANGS)('%s: 标题/副标题/何时用/示例 全部有真实文案', (lang) => {
    const tr = table(lang)
    for (const fmt of IMPORT_FORMATS) {
      const keys = FORMAT_KEYS[fmt]
      for (const [field, key] of Object.entries(keys)) {
        if (field === 'spec') continue
        expect(typeof tr[key], `${lang}/${fmt}.${field} (${key})`).toBe('string')
        expect((tr[key] as string).trim(), `${lang}/${fmt}.${field} (${key})`).not.toBe('')
      }
    }
  })

  it.each(SUPPORTED_LANGS)('%s: 识别要求是非空字符串数组', (lang) => {
    const tr = table(lang)
    for (const fmt of IMPORT_FORMATS) {
      const items = toSpecItems(tr[FORMAT_KEYS[fmt].spec])
      expect(items.length, `${lang}/${fmt} spec`).toBeGreaterThan(0)
    }
  })

  it('AI Prompt 三键在 6 语言齐备 (纯文本格式弹窗依赖)', () => {
    for (const lang of SUPPORTED_LANGS) {
      const tr = table(lang)
      for (const key of ['ai_prompt_title', 'ai_prompt_hint', 'ai_prompt_text', 'copy_prompt']) {
        expect((tr[key] as string) ?? '', `${lang}/${key}`).toBeTruthy()
      }
      for (const form of ['PDF', 'HTML', 'CSV', 'ICS']) {
        expect(tr.ai_prompt_hint as string, `${lang}/${form}`).toContain(form)
        expect(tr.ai_prompt_text as string, `${lang}/${form}`).toContain(form)
      }
    }
  })

  it('只有纯文本格式带 AI 转换课表区', () => {
    expect(hasAiPromptSection('PLAIN')).toBe(true)
    for (const fmt of IMPORT_FORMATS.filter((f) => f !== 'PLAIN')) {
      expect(hasAiPromptSection(fmt)).toBe(false)
    }
  })
})

describe('解码路径 — Android ImportSheet.kt 逐字符基准', () => {
  it('示例块: 字面 \\n / \\t 还原成真换行与制表符', () => {
    expect(decodeExampleBlock('A\\nB\\tC')).toBe('A\nB\tC')
  })

  it('示例块: 真换行不受影响, 幂等', () => {
    const once = decodeExampleBlock('a\\nb')
    expect(once).toBe('a\nb')
    expect(decodeExampleBlock(once)).toBe(once)
  })

  it('纯文本示例不做解码, 其他格式仍还原', () => {
    expect(exampleText('PLAIN', 'a\\nb\nc')).toBe('a\\nb\nc')
    expect(exampleText('CSV', 'a\\nb')).toBe('a\nb')
  })
})

describe('sleepy-v1 文案 — 资源即最终文字', () => {
  it.each(SUPPORTED_LANGS)('%s: 纯文本示例可完整导入', (lang) => {
    const example = exampleText('PLAIN', table(lang)[FORMAT_KEYS.PLAIN.example] as string)
    const parsed = parseSchedule(example, 1)
    if (!parsed.ok) throw parsed.error
    expect(parsed.value.courses).toHaveLength(6)
    expect(parsed.value.droppedLines).toEqual([])
    expect(parsed.value.warnings).toEqual([])
  })

  it.each(SUPPORTED_LANGS)('%s: 纯文本识别要求共 10 条', (lang) => {
    expect(toSpecItems(table(lang)[FORMAT_KEYS.PLAIN.spec])).toHaveLength(10)
  })

  it.each(['en', 'en-GB'] as const)('%s: 识别要求与示例除周次代码外不含中文', (lang) => {
    const tr = table(lang)
    const text = [...toSpecItems(tr[FORMAT_KEYS.PLAIN.spec]), tr[FORMAT_KEYS.PLAIN.example]].join('\n')
    expect(text.replace(/[单双定]/g, '')).not.toMatch(/[\u4e00-\u9fff]/)
  })
})

describe('toSpecItems — string-array 取值', () => {
  it('数组: 原样保留顺序', () => {
    expect(toSpecItems(['b', 'a'])).toEqual(['b', 'a'])
  })

  it('数组: 丢掉非字符串与空白项', () => {
    expect(toSpecItems(['ok', '', '  ', 3, null, undefined, {}])).toEqual(['ok'])
  })

  it('回落成字符串时按行拆', () => {
    expect(toSpecItems('第一行\n第二行\n')).toEqual(['第一行', '第二行'])
  })

  it('i18next 未命中返回的 key 本身 / 垃圾值 → 空数组 (不渲染假条目)', () => {
    expect(toSpecItems('@format_ics_spec')).toEqual([])
    expect(toSpecItems('[object Object]')).toEqual([])
    expect(toSpecItems(undefined)).toEqual([])
    expect(toSpecItems(null)).toEqual([])
  })
})
