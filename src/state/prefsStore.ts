/**
 * 偏好 store — AppPrefs.kt 22 keys 对应的 Web 状态层
 * Dexie 持久化 + Zustand 内存镜像; setPrefs 即写穿。
 */

import { create } from 'zustand'
import { loadPrefs, patchPrefs } from '../data/db'
import { DEFAULT_PREFS } from '../data/types'
import type { Prefs } from '../data/types'
import { undoManager } from '../data/undoStore'
import { changeLang } from '../i18n'
import { applyTheme } from '../theme/themes'
import { observeCourseHues, refreshCourseHues } from '../data/courseHueStore'
import { prepareGlassRuntime } from '../components/glass/runtime'

interface PrefsState {
  prefs: Prefs
  loaded: boolean
  load: (initialPrefs?: Prefs) => Promise<void>
  update: (patch: Partial<Prefs>) => Promise<void>
  /** 只改内存不落库 — 连续手势进行中用, 结束时再 update() 同一字段 */
  preview: (patch: Partial<Prefs>) => void
}

/** 影响课程配色的字段; 其余改动不需要重读课程表 */
const HUE_KEYS: (keyof Prefs)[] = ['courseColorMode', 'courseColorSeedHue', 'theme', 'themeMode']

let prefsIntent = 0
const fieldIntents = new Map<string, number>()

/** Loads and updates share field ownership, including same-value selections. */
function claimPrefs(patch: Partial<Prefs>): number {
  const intent = ++prefsIntent
  for (const key of Object.keys(patch)) fieldIntents.set(key, intent)
  return intent
}

function currentPatch(patch: Partial<Prefs>, intent: number): Partial<Prefs> {
  return Object.fromEntries(Object.entries(patch).filter(([key]) => (fieldIntents.get(key) ?? intent) === intent))
}

function preparePrefsStyle(style: Prefs['uiStyle'], intent: number): Promise<void> {
  return prepareGlassRuntime(style).catch(error => {
    // A superseded style must not reject or discard still-current non-style fields.
    if (fieldIntents.get('uiStyle') === intent) throw error
  })
}

export const usePrefsStore = create<PrefsState>((set, get) => ({
  prefs: { ...DEFAULT_PREFS },
  loaded: false,

  load: async (initialPrefs) => {
    const intent = claimPrefs(DEFAULT_PREFS)
    const saved = initialPrefs ?? await loadPrefs()
    if (saved.uiStyle === 'liquid_glass') await preparePrefsStyle(saved.uiStyle, intent)
    const remaining = currentPatch(saved, intent)
    if (!Object.keys(remaining).length) return
    const prefs = { ...get().prefs, ...remaining }
    set({ prefs, loaded: true })
    syncSideEffects(prefs)
    await refreshCourseHues(prefs, resolveIsDark(prefs)).catch(() => 0)
    observeCourseHues(() => get().prefs, resolveIsDark, () => set({ prefs: { ...get().prefs } }))
  },

  preview: (patch) => {
    claimPrefs(patch)
    set({ prefs: clampPrefs({ ...get().prefs, ...patch }) })
  },

  update: async (patch) => {
    const intent = claimPrefs(patch)
    if (patch.uiStyle === 'liquid_glass') await preparePrefsStyle(patch.uiStyle, intent)
    const remaining = currentPatch(patch, intent)
    if (Object.keys(patch).length && !Object.keys(remaining).length) return
    // Rebase after preparation so edits made during the download are retained.
    const prefs = clampPrefs({ ...get().prefs, ...remaining })
    set({ prefs })
    syncSideEffects(prefs)
    await patchPrefs(Object.fromEntries(Object.keys(remaining).map(key => [key, prefs[key as keyof Prefs]])))
    // 空补丁 = 课程配色重算后要求刷新
    if (Object.keys(patch).length && !HUE_KEYS.some(key => key in remaining)) return
    await refreshCourseHues(prefs, resolveIsDark(prefs)).catch(() => 0)
    set({ prefs: { ...get().prefs } })
  },
}))

/** update() 值域校验 — AppPrefs.kt setter require 同构 (audit 偏好默认值: 盲合并零校验) */
function clampPrefs(p: Prefs): Prefs {
  const cl = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
  return {
    ...p,
    uiStyle: p.uiStyle === 'liquid_glass' ? 'liquid_glass' : 'classic',
    courseColorMode: [0, 1, 2].includes(p.courseColorMode) ? p.courseColorMode : 0,
    courseColorSeedHue: Number.isFinite(p.courseColorSeedHue) ? cl(p.courseColorSeedHue, -1, 360) : -1,
    gridScale: cl(p.gridScale, 0.7, 1.3),
    gridRowScale: cl(p.gridRowScale, 0.7, 1.8),
    weekScale: cl(p.weekScale, 0.7, 1.3),
    gridCornerRatio: cl(p.gridCornerRatio, 0, 2),
    periodHeaderHanging: cl(p.periodHeaderHanging, -1, 1),
    periodHeaderHideTime: p.periodHeaderHideTime === true,
    conflictStackInset: cl(p.conflictStackInset, 4, 20),
    conflictRailInset: cl(p.conflictRailInset, 4, 20),
    conflictFoldSize: cl(p.conflictFoldSize, 8, 28),
    visibleDays: p.visibleDays.filter((d) => d >= 1 && d <= 7),
  }
}

/** 副作用: 主题/语言/撤回深度即时应用 (Android side-effect 同) */
function syncSideEffects(prefs: Prefs): void {
  document.documentElement.dataset.uiStyle = prefs.uiStyle
  const isDark = resolveIsDark(prefs)
  applyTheme(prefs.theme, isDark)
  changeLang(prefs.lang)
  // ref sleepy#240: 深度改动即时生效 (Android GeneralSettingsScreen 同款 setUndoDepth+applyMaxDepth)
  undoManager.applyMaxDepth(prefs.undoDepth)
}

export function resolveIsDark(prefs: Prefs): boolean {
  if (prefs.themeMode === 'dark') return true
  if (prefs.themeMode === 'light') return false
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

// themeMode=system 实时跟随 — resolveIsDark 仅 load/update 时读一次 matchMedia, 无监听
// 则系统深浅切换后不刷新 (audit 偏好默认值 medium)。模块级注册一次, 进程生命周期同。
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  mq.addEventListener('change', () => {
    const prefs = usePrefsStore.getState().prefs
    if (prefs.themeMode === 'system') {
      syncSideEffects(prefs)
      void refreshCourseHues(prefs, resolveIsDark(prefs)).then(() => usePrefsStore.setState({ prefs: { ...usePrefsStore.getState().prefs } })).catch(() => {})
      usePrefsStore.setState({ prefs: { ...prefs } })
    }
  })
}
