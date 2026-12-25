import { afterEach, expect, it, vi } from 'vitest'
import { bootstrapText } from './bootstrapText'

afterEach(() => vi.restoreAllMocks())

it.each([['zh-HK', '存取金鑰'], ['ja-JP', 'アクセスキー'], ['en-US', 'Access key'], ['zh-CN', '访问密钥']])('uses %s before i18next is ready', (lang, label) => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(lang)
  expect(bootstrapText().accessKey).toBe(label)
})
