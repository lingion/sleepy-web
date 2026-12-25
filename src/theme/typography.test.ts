import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const styles = readFileSync(resolve(__dirname, 'global.css'), 'utf8')

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = styles.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`缺少样式规则 ${selector}`)
  return match[1]
}

describe('文字类数值 (docs/design/typography-hierarchy.md)', () => {
  it.each([
    ['.m3-title-large', 22, 400],
    ['.m3-title-medium', 16, undefined],
    ['.m3-section-title', 14, 600],
    ['.m3-card-title', 14, 600],
    ['.m3-body-medium', 14, 400],
    ['.m3-body-small', 12, 400],
  ] as const)('%s 字号与字重', (selector, size, weight) => {
    const body = rule(selector)
    expect(body).toMatch(new RegExp(`font-size:\\s*${size}px`))
    if (weight !== undefined) expect(body).toMatch(new RegExp(`font-weight:\\s*${weight}`))
  })

  it('玻璃风格的分组标题用中等字重', () => {
    expect(rule(':root[data-ui-style="liquid_glass"] .m3-section-title')).toMatch(/font-weight:\s*500/)
  })

  it('全局文字类字距一律为 0', () => {
    const values = [...styles.matchAll(/letter-spacing:\s*([^;}]+)/g)].map((match) => match[1].trim())
    expect(values.length).toBeGreaterThan(0)
    expect(values.filter((value) => !/^0(px|em)?$/.test(value))).toEqual([])
  })
})
