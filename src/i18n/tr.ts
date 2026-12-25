import i18next from 'i18next'

/** t() 带中文兜底: 供 hook 之外使用, i18next 未初始化 (单测) 时直接用兜底串。 */
export function tr(key: string, fallback: string, vars: Record<string, string | number> = {}): string {
  if (i18next.isInitialized) return i18next.t(key, { ...vars, defaultValue: fallback })
  return fallback.replace(/\{\{(\w+)\}\}/g, (match, name: string) => String(vars[name] ?? match))
}
