import type { Prefs } from '../../data/types'

/** 语言选项及其本名 — 语言菜单与“我的”页摘要共用 */
export const LANGUAGES: Array<[Prefs['lang'], string]> = [
  ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['en', 'English'], ['ja', '日本語'], ['es', 'Español'],
]
